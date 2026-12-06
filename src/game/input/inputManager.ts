import { SpecialAttackKey } from '../core/types';

export interface MoveInputAxes {
  forward: number; // +1 = W, -1 = S
  right: number;   // +1 = D, -1 = A
}

export interface InputCallbacks {
  onCameraRotate: (deltaX: number) => void;
  onAttackPressed: () => void;
  onSpecialPressed: (key: SpecialAttackKey) => void;
  onDefendChanged: (held: boolean) => void;
  onDashPressed: () => void;
  onJumpPressed: () => void;
  onShiftChanged: (held: boolean) => void;
  onInteractPressed: () => void;
  onPauseToggle: () => void;
  onMuteToggle: () => void;
  onZoom: (deltaY: number) => void;
  onTitleStartKey: () => void;
  onPointerLockChanged?: (locked: boolean) => void;
}

const MAX_MOUSE_DELTA_PX = 140;

/**
 * Unified Input & Cursor Capture Manager:
 * - Locks and hides cursor at center of viewport during gameplay (`requestPointerLock`)
 * - Releases cursor cleanly on pause, title, or end screens (`exitPointerLock`)
 * - Prevents initial capture/focus delta spikes on camera rotation
 * - Routes horizontal mouse delta strictly to camera 360-deg orbit
 * - Keeps WASD, LMB, RMB, Q, Space, Shift, Z/X/C cleanly separated
 */
export class InputManager {
  private readonly domElement: HTMLElement;
  private readonly callbacks: InputCallbacks;

  private readonly keysHeld = new Set<string>();
  private isShiftHeld = false;
  private isLeftMouseHeld = false;
  private isRightMouseHeld = false;
  private holdAttackTimer = 0;
  private gameActive = false;
  private titleActive = true;

  private pointerLocked = false;
  private skipDeltaEvents = 0;
  private lastClientX: number | null = null;
  private ignoreNextUnlockPause = false;
  private lastUnlockPauseMs = 0;

  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundFocus: () => void;
  private readonly boundVisibility: () => void;
  private readonly boundPointerLockChange: () => void;
  private readonly boundPointerLockError: () => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;

  constructor(domElement: HTMLElement, callbacks: InputCallbacks) {
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundBlur = () => {
      this.clearHeldInputs();
      this.lastClientX = null;
    };
    this.boundFocus = () => {
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
    };
    this.boundVisibility = () => {
      if (document.hidden) {
        this.clearHeldInputs();
        this.lastClientX = null;
      } else {
        this.skipDeltaEvents = 2;
      }
    };
    this.boundPointerLockChange = this.handlePointerLockChange.bind(this);
    this.boundPointerLockError = () => {
      this.pointerLocked = document.pointerLockElement === this.domElement;
    };
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();

    domElement.addEventListener('pointermove', this.boundPointerMove);
    domElement.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointerup', this.boundPointerUp);
    domElement.addEventListener('wheel', this.boundWheel, { passive: false });
    domElement.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    window.addEventListener('focus', this.boundFocus);
    document.addEventListener('visibilitychange', this.boundVisibility);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    document.addEventListener('pointerlockerror', this.boundPointerLockError);
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public requestPointerLock(): void {
    if (!this.gameActive) return;
    if (document.pointerLockElement === this.domElement) return;
    this.skipDeltaEvents = 2;
    this.lastClientX = null;
    try {
      const maybePromise = this.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Headless or browser gesture restriction fallback: handled cleanly on canvas pointerdown
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      this.ignoreNextUnlockPause = true;
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore if document is no longer active
      }
    }
    this.pointerLocked = false;
    this.domElement.style.cursor = 'default';
  }

  public setPhaseState(titleActive: boolean, gameActive: boolean): void {
    this.titleActive = titleActive;
    this.gameActive = gameActive;
    if (!gameActive) {
      this.clearHeldInputs();
      this.exitPointerLock();
    } else {
      this.domElement.style.cursor = 'none';
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
    }
  }

  public clearHeldInputs(): void {
    this.keysHeld.clear();
    if (this.isShiftHeld) {
      this.isShiftHeld = false;
      this.callbacks.onShiftChanged(false);
    }
    if (this.isRightMouseHeld) {
      this.isRightMouseHeld = false;
      this.callbacks.onDefendChanged(false);
    }
    this.isLeftMouseHeld = false;
    this.holdAttackTimer = 0;
  }

  public getMoveAxes(): MoveInputAxes {
    if (!this.gameActive) {
      return { forward: 0, right: 0 };
    }
    const w = this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') ? 1 : 0;
    const s = this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') ? 1 : 0;
    const d = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0;
    const a = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0;
    return {
      forward: w - s,
      right: d - a,
    };
  }

  private handlePointerLockChange(): void {
    const nowLocked = document.pointerLockElement === this.domElement;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = nowLocked;

    if (nowLocked) {
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
      this.domElement.style.cursor = 'none';
      this.callbacks.onPointerLockChanged?.(true);
      return;
    }

    this.domElement.style.cursor = this.gameActive ? 'none' : 'default';
    this.lastClientX = null;
    this.callbacks.onPointerLockChanged?.(false);

    // If Esc released PointerLock while playing in a focused window, open Pause menu cleanly
    if (wasLocked && this.gameActive) {
      if (this.ignoreNextUnlockPause) {
        this.ignoreNextUnlockPause = false;
      } else if (document.visibilityState === 'visible' && document.hasFocus()) {
        this.lastUnlockPauseMs = performance.now();
        this.callbacks.onPauseToggle();
      }
    }
    this.ignoreNextUnlockPause = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.gameActive) return;

    if (this.skipDeltaEvents > 0) {
      this.skipDeltaEvents--;
      this.lastClientX = e.clientX;
      return;
    }

    let dx = 0;
    if (this.pointerLocked || e.movementX !== 0) {
      dx = e.movementX;
    } else if (this.lastClientX !== null) {
      dx = e.clientX - this.lastClientX;
    }
    this.lastClientX = e.clientX;

    if (dx !== 0) {
      // Clamp sudden synthetic browser delta jumps
      const clampedDx = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, dx));
      this.callbacks.onCameraRotate(clampedDx);
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.gameActive) return;

    if (!this.pointerLocked) {
      this.requestPointerLock();
    }

    if (e.button === 0) {
      this.isLeftMouseHeld = true;
      this.holdAttackTimer = 0.16;
      this.callbacks.onAttackPressed();
    } else if (e.button === 2) {
      e.preventDefault();
      if (!this.isRightMouseHeld) {
        this.isRightMouseHeld = true;
        this.callbacks.onDefendChanged(true);
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.button === 0) {
      this.isLeftMouseHeld = false;
    } else if (e.button === 2) {
      if (this.isRightMouseHeld) {
        this.isRightMouseHeld = false;
        this.callbacks.onDefendChanged(false);
      }
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.gameActive) return;
    e.preventDefault();
    this.callbacks.onZoom(e.deltaY);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.titleActive && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      this.callbacks.onTitleStartKey();
      return;
    }

    if (e.code === 'KeyM' && !e.repeat) {
      this.callbacks.onMuteToggle();
      return;
    }

    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (e.code === 'Escape' && performance.now() - this.lastUnlockPauseMs < 150) {
        return;
      }
      if (this.gameActive || document.body.dataset.state === 'paused') {
        this.callbacks.onPauseToggle();
      }
      return;
    }

    if (!this.gameActive) return;

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    this.keysHeld.add(e.code);

    if ((e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyC') && !e.repeat) {
      const key: SpecialAttackKey =
        e.code === 'KeyZ' ? 'z' : e.code === 'KeyX' ? 'x' : 'c';
      this.callbacks.onSpecialPressed(key);
      return;
    }

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!this.isShiftHeld) {
        this.isShiftHeld = true;
        this.callbacks.onShiftChanged(true);
      }
      return;
    }

    if (e.code === 'KeyQ' && !e.repeat) {
      this.callbacks.onDashPressed();
      return;
    }

    if (e.code === 'Space' && !e.repeat) {
      this.callbacks.onJumpPressed();
      return;
    }

    if (e.code === 'KeyE' && !e.repeat) {
      this.callbacks.onInteractPressed();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysHeld.delete(e.code);

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      const otherShiftHeld =
        this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight');
      if (this.isShiftHeld && !otherShiftHeld) {
        this.isShiftHeld = false;
        this.callbacks.onShiftChanged(false);
      }
    }
  }

  public tickHeldMouse(dt: number): void {
    if (!this.gameActive || !this.isLeftMouseHeld || this.isRightMouseHeld) return;
    this.holdAttackTimer -= dt;
    if (this.holdAttackTimer <= 0) {
      this.holdAttackTimer = 0.16;
      this.callbacks.onAttackPressed();
    }
  }

  public dispose(): void {
    this.exitPointerLock();
    this.domElement.removeEventListener('pointermove', this.boundPointerMove);
    this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.domElement.removeEventListener('wheel', this.boundWheel);
    this.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('focus', this.boundFocus);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    document.removeEventListener('pointerlockerror', this.boundPointerLockError);
  }
}
