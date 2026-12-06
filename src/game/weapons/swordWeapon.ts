import { isPointInAttackArc, isPointInLinearThrust } from '../core/math';
import { SwordComboStep, Vec2 } from '../core/types';

/**
 * Ironbrand Sword 3-hit combo:
 * 1. Corte horizontal (rápido, lateral, menor recuperação)
 * 2. Corte diagonal (amplo, maior área, recuperação intermediária)
 * 3. Estocada (linear à frente, maior alcance, concentrado, recuperação mais longa)
 */
export const SWORD_COMBO_STEPS: readonly SwordComboStep[] = [
  {
    step: 1,
    name: 'Corte Horizontal',
    stateName: 'attack1',
    shape: 'arc',
    windup: 0.085,
    activeDuration: 0.11,
    recovery: 0.14,
    comboWindow: 0.44,
    range: 2.3,
    halfArcRad: (82 * Math.PI) / 180,
    thrustHalfWidth: 0,
    damage: 16,
    knockback: 2.8,
    lungeSpeed: 2.2,
  },
  {
    step: 2,
    name: 'Corte Diagonal',
    stateName: 'attack2',
    shape: 'arc',
    windup: 0.12,
    activeDuration: 0.13,
    recovery: 0.2,
    comboWindow: 0.44,
    range: 2.65,
    halfArcRad: (94 * Math.PI) / 180,
    thrustHalfWidth: 0,
    damage: 20,
    knockback: 4.2,
    lungeSpeed: 3.1,
  },
  {
    step: 3,
    name: 'Estocada',
    stateName: 'attack3',
    shape: 'thrust',
    windup: 0.16,
    activeDuration: 0.14,
    recovery: 0.3,
    comboWindow: 0.0,
    range: 3.35,
    halfArcRad: (26 * Math.PI) / 180,
    thrustHalfWidth: 0.62,
    damage: 28,
    knockback: 6.2,
    lungeSpeed: 5.5,
  },
];

export interface SwordAttackState {
  isAttacking: boolean;
  currentStepIndex: number; // 0, 1, 2
  phase: 'idle' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  hitAppliedThisSwing: boolean;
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
    state.bufferTimer = 0.26;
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
  state.bufferedAttack = false;
  state.bufferTimer = 0;
  state.swingYaw = yaw;

  const nextIdx = (state.currentStepIndex + 1) % SWORD_COMBO_STEPS.length;
  state.nextComboStepIndex = nextIdx;
  const step = SWORD_COMBO_STEPS[state.currentStepIndex];
  state.comboResetTimer = step.comboWindow > 0 ? step.comboWindow : 0;
}

export function cancelSwordAttack(state: SwordAttackState, resetCombo = false): void {
  state.isAttacking = false;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.hitAppliedThisSwing = false;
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
    if (state.phaseElapsed >= step.windup) {
      state.phase = 'active';
      state.phaseElapsed -= step.windup;
      events.enteredActive = true;
    }
  }

  if (state.phase === 'active') {
    events.canCheckHit = !state.hitAppliedThisSwing;
    if (state.phaseElapsed >= step.activeDuration) {
      state.phase = 'recovery';
      state.phaseElapsed -= step.activeDuration;
    }
  }

  if (state.phase === 'recovery') {
    // Allow responsive combo chaining during late recovery while preserving attack-step feel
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
