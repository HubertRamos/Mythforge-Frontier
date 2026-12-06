import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { isPointInAttackArc, isPointInLinearThrust } from '../core/math';
import { SwordComboStep, Vec2 } from '../core/types';

/**
 * Ironbrand Sword 3-hit combo (backed by COMBAT_BALANCE):
 * 1. Corte horizontal (rápido, lateral, menor recuperação)
 * 2. Corte diagonal (amplo, maior área, recuperação intermediária)
 * 3. Estocada (linear à frente, maior alcance, concentrado, recuperação mais longa)
 */
export const SWORD_COMBO_STEPS: readonly SwordComboStep[] = COMBAT_BALANCE.weapons.sword.steps;

export interface SwordAttackState {
  isAttacking: boolean;
  currentStepIndex: number; // 0, 1, 2
  phase: 'idle' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  hitAppliedThisSwing: boolean;
  /** Per-swing target registry supporting multi-target cleaves while blocking duplicate hits per swing */
  hitEnemyIds: Set<string>;
  comboResetTimer: number;
  nextComboStepIndex: number; // 0..2
  bufferedAttack: boolean;
  bufferTimer: number;
  swingYaw: number;
}

export function createSwordAttackState(): SwordAttackState {
  return {
    isAttacking: false,
    currentStepIndex: 0,
    phase: 'idle',
    phaseElapsed: 0,
    hitAppliedThisSwing: false,
    hitEnemyIds: new Set<string>(),
    comboResetTimer: 0,
    nextComboStepIndex: 0,
    bufferedAttack: false,
    bufferTimer: 0,
    swingYaw: 0,
  };
}

export function getActiveComboStep(state: SwordAttackState): SwordComboStep {
  return SWORD_COMBO_STEPS[state.currentStepIndex] ?? SWORD_COMBO_STEPS[0];
}

export function requestSwordAttack(state: SwordAttackState, aimYaw: number): boolean {
  if (!state.isAttacking) {
    startSwing(state, state.nextComboStepIndex, aimYaw);
    return true;
  }

  // Buffer next combo hit during active/recovery (or late windup) without allowing simultaneous swings
  if (state.phase === 'active' || state.phase === 'recovery' || state.phaseElapsed >= 0.04) {
    state.bufferedAttack = true;
    state.bufferTimer = 0.28;
    state.swingYaw = aimYaw;
  }
  return false;
}

function startSwing(state: SwordAttackState, stepIndex: number, yaw: number): void {
  state.isAttacking = true;
  state.currentStepIndex = stepIndex % SWORD_COMBO_STEPS.length;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.hitAppliedThisSwing = false;
  state.hitEnemyIds.clear();
  state.bufferedAttack = false;
  state.bufferTimer = 0;
  state.swingYaw = yaw;

  const nextIdx = (state.currentStepIndex + 1) % SWORD_COMBO_STEPS.length;
  state.nextComboStepIndex = nextIdx;
  const step = SWORD_COMBO_STEPS[state.currentStepIndex];
  state.comboResetTimer = step.comboWindow > 0 ? step.comboWindow : 0;
}

export function markSwordHitEnemy(state: SwordAttackState, enemyId: string): void {
  state.hitEnemyIds.add(enemyId);
  state.hitAppliedThisSwing = true;
}

export function hasSwordHitEnemy(state: SwordAttackState, enemyId: string): boolean {
  return state.hitEnemyIds.has(enemyId);
}

export function cancelSwordAttack(state: SwordAttackState, resetCombo = false): void {
  state.isAttacking = false;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.hitAppliedThisSwing = false;
  state.hitEnemyIds.clear();
  state.bufferedAttack = false;
  state.bufferTimer = 0;
  if (resetCombo) {
    state.nextComboStepIndex = 0;
    state.comboResetTimer = 0;
  }
}

export interface SwordTickEvents {
  enteredActive: boolean;
  canCheckHit: boolean;
  finishedSwing: boolean;
  startedComboFollowup: boolean;
  step: SwordComboStep;
}

export function stepSwordAttack(
  state: SwordAttackState,
  dt: number,
  latestAimYaw: number | null = null,
): SwordTickEvents {
  const step = getActiveComboStep(state);
  const events: SwordTickEvents = {
    enteredActive: false,
    canCheckHit: false,
    finishedSwing: false,
    startedComboFollowup: false,
    step,
  };

  if (state.bufferTimer > 0) {
    state.bufferTimer = Math.max(0, state.bufferTimer - dt);
    if (state.bufferTimer === 0) {
      state.bufferedAttack = false;
    }
  }

  if (!state.isAttacking) {
    if (state.comboResetTimer > 0) {
      state.comboResetTimer = Math.max(0, state.comboResetTimer - dt);
      if (state.comboResetTimer === 0) {
        state.nextComboStepIndex = 0;
      }
    }
    return events;
  }

  state.phaseElapsed += dt;

  if (state.phase === 'windup') {
    // Allow micro-tracking center aim right before blade enters active frame
    if (latestAimYaw !== null) {
      state.swingYaw = latestAimYaw;
    }
    if (state.phaseElapsed >= step.windup) {
      state.phase = 'active';
      state.phaseElapsed -= step.windup;
      events.enteredActive = true;
    }
  }

  if (state.phase === 'active') {
    events.canCheckHit = true;
    if (state.phaseElapsed >= step.activeDuration) {
      state.phase = 'recovery';
      state.phaseElapsed -= step.activeDuration;
    }
  }

  if (state.phase === 'recovery') {
    // Responsive combo chaining during late recovery while preserving attack-step weight
    const earlyCancelThreshold = step.recovery * 0.65;
    if (state.bufferedAttack && state.phaseElapsed >= earlyCancelThreshold && step.step < 3) {
      const yaw = latestAimYaw ?? state.swingYaw;
      startSwing(state, state.nextComboStepIndex, yaw);
      events.startedComboFollowup = true;
      events.step = getActiveComboStep(state);
      return events;
    }

    if (state.phaseElapsed >= step.recovery) {
      state.isAttacking = false;
      state.phase = 'idle';
      state.phaseElapsed = 0;
      events.finishedSwing = true;

      if (state.bufferedAttack) {
        const nextStep = step.step === 3 ? 0 : state.nextComboStepIndex;
        const yaw = latestAimYaw ?? state.swingYaw;
        startSwing(state, nextStep, yaw);
        events.startedComboFollowup = true;
        events.step = getActiveComboStep(state);
      } else {
        state.comboResetTimer = step.comboWindow;
        if (step.step === 3) {
          state.nextComboStepIndex = 0;
          state.comboResetTimer = 0;
        }
      }
    }
  }

  return events;
}

export function checkSwordContact(
  attackerPos: Vec2,
  attackerYaw: number,
  targetPos: Vec2,
  targetRadius: number,
  step: SwordComboStep,
): boolean {
  if (step.shape === 'thrust') {
    return isPointInLinearThrust(
      attackerPos,
      attackerYaw,
      targetPos,
      targetRadius,
      step.range,
      step.thrustHalfWidth,
    );
  }
  return isPointInAttackArc(
    attackerPos,
    attackerYaw,
    targetPos,
    targetRadius,
    step.range,
    step.halfArcRad,
  );
}
