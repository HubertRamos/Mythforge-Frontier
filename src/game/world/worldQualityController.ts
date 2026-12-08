export type QualityLadderTier = 'low' | 'balanced' | 'high' | 'ultra';

export const QUALITY_LADDER: readonly QualityLadderTier[] = [
  'low',
  'balanced',
  'high',
  'ultra',
];

export interface AdaptiveQualityOptions {
  initialPreset?: QualityLadderTier;
  autoEnabled?: boolean;
  targetFps?: number;
  downgradeDurationSec?: number;
  upgradeDurationSec?: number;
  cooldownSec?: number;
  minTier?: QualityLadderTier;
  maxTier?: QualityLadderTier;
}

export interface AdaptiveQualityStepResult {
  changed: boolean;
  previousPreset: QualityLadderTier;
  activePreset: QualityLadderTier;
  emaFps: number;
  direction: 'down' | 'up' | 'none';
}

export interface AdaptiveQualityStateSnapshot {
  autoEnabled: boolean;
  activePreset: QualityLadderTier;
  emaFps: number;
  targetFps: number;
  belowTargetSec: number;
  aboveTargetSec: number;
  cooldownSecRemaining: number;
}

/**
 * Hysteresis-smoothed adaptive quality controller.
 * Avoids frame-to-frame preset oscillation via:
 * - EMA frame-time filtering
 * - Wide deadband between downgrade (< 78% target FPS) and upgrade (> 112% target FPS)
 * - Sustained observation windows (>= 2.0s down, >= 6.0s up)
 * - Post-transition cooldown (>= 5.0s)
 */
export class AdaptiveQualityController {
  private autoEnabled: boolean;
  private activePreset: QualityLadderTier;
  private targetFps: number;
  private readonly downgradeDurationSec: number;
  private readonly upgradeDurationSec: number;
  private readonly cooldownSec: number;
  private minIndex: number;
  private maxIndex: number;

  private emaFrameMs: number;
  private belowTargetSec = 0;
  private aboveTargetSec = 0;
  private cooldownRemaining = 0;

  private readonly _stepResult: AdaptiveQualityStepResult = {
    changed: false,
    previousPreset: 'high',
    activePreset: 'high',
    emaFps: 60,
    direction: 'none',
  };

  constructor(options: AdaptiveQualityOptions = {}) {
    this.autoEnabled = options.autoEnabled ?? false;
    this.activePreset = options.initialPreset ?? 'high';
    this.targetFps = Math.max(20, options.targetFps ?? 50);
    this.downgradeDurationSec = Math.max(0.5, options.downgradeDurationSec ?? 2.0);
    this.upgradeDurationSec = Math.max(1.0, options.upgradeDurationSec ?? 6.0);
    this.cooldownSec = Math.max(0.5, options.cooldownSec ?? 5.0);

    const minTierIdx = QUALITY_LADDER.indexOf(options.minTier ?? 'low');
    const maxTierIdx = QUALITY_LADDER.indexOf(options.maxTier ?? 'ultra');
    this.minIndex = Math.max(0, minTierIdx);
    this.maxIndex = Math.max(this.minIndex, maxTierIdx >= 0 ? maxTierIdx : QUALITY_LADDER.length - 1);

    this.emaFrameMs = 1000 / this.targetFps;
  }

  public isAutoEnabled(): boolean {
    return this.autoEnabled;
  }

  public getActivePreset(): QualityLadderTier {
    return this.activePreset;
  }

  public getEmaFps(): number {
    return 1000 / Math.max(1, this.emaFrameMs);
  }

  public setManualPreset(preset: QualityLadderTier): void {
    this.autoEnabled = false;
    this.activePreset = preset;
    this.resetHistory();
  }

  public setAutoEnabled(enabled: boolean, preset?: QualityLadderTier): void {
    this.autoEnabled = enabled;
    if (preset !== undefined) {
      this.activePreset = preset;
    }
    this.resetHistory();
  }

  public setBounds(minTier: QualityLadderTier, maxTier: QualityLadderTier): void {
    const minIdx = QUALITY_LADDER.indexOf(minTier);
    const maxIdx = QUALITY_LADDER.indexOf(maxTier);
    if (minIdx >= 0 && maxIdx >= minIdx) {
      this.minIndex = minIdx;
      this.maxIndex = maxIdx;
      const curIdx = QUALITY_LADDER.indexOf(this.activePreset);
      if (curIdx < this.minIndex) this.activePreset = QUALITY_LADDER[this.minIndex];
      if (curIdx > this.maxIndex) this.activePreset = QUALITY_LADDER[this.maxIndex];
    }
  }

  public resetHistory(): void {
    this.belowTargetSec = 0;
    this.aboveTargetSec = 0;
    this.cooldownRemaining = 0;
    this.emaFrameMs = 1000 / this.targetFps;
  }

  public update(frameTimeMs: number, dtSec: number): AdaptiveQualityStepResult {
    const clampedFrameMs = Math.max(1, Math.min(250, frameTimeMs));
    const clampedDt = Math.max(0, Math.min(0.25, dtSec));

    const alpha = 1 - Math.exp(-clampedDt / 0.45);
    this.emaFrameMs = this.emaFrameMs + (clampedFrameMs - this.emaFrameMs) * alpha;
    const emaFps = 1000 / Math.max(1, this.emaFrameMs);

    this._stepResult.changed = false;
    this._stepResult.previousPreset = this.activePreset;
    this._stepResult.activePreset = this.activePreset;
    this._stepResult.emaFps = emaFps;
    this._stepResult.direction = 'none';

    if (!this.autoEnabled || clampedDt <= 0) {
      return this._stepResult;
    }

    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - clampedDt);
      return this._stepResult;
    }

    const lowThresholdFps = this.targetFps * 0.78;
    const highThresholdFps = this.targetFps * 1.12;
    const currentIdx = QUALITY_LADDER.indexOf(this.activePreset);

    if (emaFps < lowThresholdFps && currentIdx > this.minIndex) {
      this.belowTargetSec += clampedDt;
      this.aboveTargetSec = Math.max(0, this.aboveTargetSec - clampedDt * 2);

      if (this.belowTargetSec >= this.downgradeDurationSec) {
        const nextPreset = QUALITY_LADDER[currentIdx - 1];
        this.activePreset = nextPreset;
        this.belowTargetSec = 0;
        this.aboveTargetSec = 0;
        this.cooldownRemaining = this.cooldownSec;
        this._stepResult.changed = true;
        this._stepResult.activePreset = nextPreset;
        this._stepResult.direction = 'down';
      }
    } else if (emaFps > highThresholdFps && currentIdx < this.maxIndex) {
      this.aboveTargetSec += clampedDt;
      this.belowTargetSec = Math.max(0, this.belowTargetSec - clampedDt * 2);

      if (this.aboveTargetSec >= this.upgradeDurationSec) {
        const nextPreset = QUALITY_LADDER[currentIdx + 1];
        this.activePreset = nextPreset;
        this.belowTargetSec = 0;
        this.aboveTargetSec = 0;
        this.cooldownRemaining = this.cooldownSec;
        this._stepResult.changed = true;
        this._stepResult.activePreset = nextPreset;
        this._stepResult.direction = 'up';
      }
    } else {
      this.belowTargetSec = Math.max(0, this.belowTargetSec - clampedDt);
      this.aboveTargetSec = Math.max(0, this.aboveTargetSec - clampedDt);
    }

    return this._stepResult;
  }

  public getSnapshot(): AdaptiveQualityStateSnapshot {
    return {
      autoEnabled: this.autoEnabled,
      activePreset: this.activePreset,
      emaFps: Number(this.getEmaFps().toFixed(1)),
      targetFps: this.targetFps,
      belowTargetSec: Number(this.belowTargetSec.toFixed(2)),
      aboveTargetSec: Number(this.aboveTargetSec.toFixed(2)),
      cooldownSecRemaining: Number(this.cooldownRemaining.toFixed(2)),
    };
  }
}
