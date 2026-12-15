import { AbilityIconId, BowComboStep, SpecialAttackKey, SwordComboStep } from '../core/types';

export type EnemyWeightClass = 'light' | 'medium' | 'heavy';

export interface EnemyArchetypeConfig {
  archetypeId: string;
  name: string;
  weightClass: EnemyWeightClass;
  maxHp: number;
  radius: number;
  height: number;
  /** Fraction of incoming damage mitigated by armor (0..0.85) */
  armorMitigation: number;
  /** Threshold of poise damage required to interrupt & stagger */
  maxPoise: number;
  /** Fraction of knockback impulse resisted (0..0.85) */
  knockbackResistance: number;
  /** Visual/physical recoil micro-flinch duration on hits that do not break poise */
  flinchDuration: number;
  /** Full stagger duration on poise break */
  staggerDuration: number;
  /** Post-stagger immunity window preventing infinite stunlock */
  staggerImmunityDuration: number;
  moveSpeed: number;
  detectRange: number;
  leashRange: number;
}

export interface RangedWeaponBalance {
  baseDamage: number;
  critChance: number;
  critMultiplier: number;
  drawDuration: number;
  minDrawDuration: number;
  fullChargeDuration: number;
  releaseDuration: number;
  recoveryDuration: number;
  arrowSpeed: number;
  minArrowSpeed: number;
  maxArrowSpeed: number;
  minDamageScale: number;
  maxDamageScale: number;
  arrowGravity: number;
  maxRange: number;
  projectileRadius: number;
  knockback: number;
  poiseDamage: number;
  moveSpeedScaleDuringDraw: number;
  comboSteps: readonly BowComboStep[];
}

export interface SpecialChargeConfig {
  minChargeTime: number;
  maxChargeTime: number;
  minDamageScale: number;
  maxDamageScale: number;
  minRangeScale: number;
  maxRangeScale: number;
  minAoeScale: number;
  maxAoeScale: number;
  minDurationScale: number;
  maxDurationScale: number;
  speedScale: number;
  moveScaleWhileCharging: number;
  cancelStartsCooldown: boolean;
}

export interface BowSpecialBalanceBase {
  key: SpecialAttackKey;
  id: string;
  name: string;
  iconId: AbilityIconId;
  activationMode: 'instant' | 'chargeable';
  chargeConfig?: SpecialChargeConfig;
  windup: number;
  activeDuration: number;
  recovery: number;
  cooldown: number;
  windupMoveScale: number;
  recoveryMoveScale: number;
}

export interface BowExplosiveSpecialBalance extends BowSpecialBalanceBase {
  key: 'z';
  arrowSpeed: number;
  arrowGravity: number;
  projectileRadius: number;
  maxRange: number;
  directDamage: number;
  explosionDamage: number;
  explosionRadius: number;
  knockback: number;
  poiseDamage: number;
}

export interface BowArrowRainSpecialBalance extends BowSpecialBalanceBase {
  key: 'x';
  maxCastRange: number;
  zoneRadius: number;
  arrowCount: number;
  volleyDuration: number;
  spawnHeight: number;
  arrowSpeed: number;
  arrowGravity: number;
  projectileRadius: number;
  arrowDamage: number;
  knockback: number;
  poiseDamage: number;
}

export interface BowPiercingSpecialBalance extends BowSpecialBalanceBase {
  key: 'c';
  arrowSpeed: number;
  arrowGravity: number;
  projectileRadius: number;
  maxRange: number;
  damage: number;
  pierceCount: number;
  knockback: number;
  poiseDamage: number;
}

export interface SwordWeaponBalance {
  baseDamage: number;
  critChance: number;
  critMultiplier: number;
  steps: readonly SwordComboStep[];
}

export const COMBAT_BALANCE = {
  weapons: {
    sword: {
      baseDamage: 16,
      critChance: 0.12,
      critMultiplier: 1.5,
      steps: [
        {
          step: 1,
          name: 'Corte Horizontal',
          stateName: 'attack1',
          shape: 'arc',
          windup: 0.085,
          activeDuration: 0.115,
          recovery: 0.14,
          comboWindow: 0.46,
          range: 2.35,
          halfArcRad: (84 * Math.PI) / 180,
          thrustHalfWidth: 0,
          damage: 16,
          damageMultiplier: 1.0,
          poiseDamage: 1,
          attackKind: 'light',
          knockback: 2.8,
          lungeSpeed: 2.25,
        },
        {
          step: 2,
          name: 'Corte Diagonal',
          stateName: 'attack2',
          shape: 'arc',
          windup: 0.115,
          activeDuration: 0.135,
          recovery: 0.2,
          comboWindow: 0.46,
          range: 2.68,
          halfArcRad: (96 * Math.PI) / 180,
          thrustHalfWidth: 0,
          damage: 20,
          damageMultiplier: 1.25,
          poiseDamage: 1.25,
          attackKind: 'light',
          knockback: 4.3,
          lungeSpeed: 3.15,
        },
        {
          step: 3,
          name: 'Estocada',
          stateName: 'attack3',
          shape: 'thrust',
          windup: 0.155,
          activeDuration: 0.145,
          recovery: 0.3,
          comboWindow: 0.0,
          range: 3.4,
          halfArcRad: (26 * Math.PI) / 180,
          thrustHalfWidth: 0.64,
          damage: 28,
          damageMultiplier: 1.75,
          poiseDamage: 2.2,
          attackKind: 'heavy',
          knockback: 6.4,
          lungeSpeed: 5.6,
        },
      ],
    } satisfies SwordWeaponBalance,
    unarmed: {
      baseDamage: 9,
      critChance: 0.08,
      critMultiplier: 1.4,
      steps: [
        {
          step: 1,
          name: 'Soco Direito',
          stateName: 'attack1',
          strikeKind: 'punch_right',
          shape: 'arc',
          windup: 0.06,
          activeDuration: 0.09,
          recovery: 0.12,
          comboWindow: 0.45,
          range: 1.62,
          halfArcRad: (68 * Math.PI) / 180,
          thrustHalfWidth: 0,
          damage: 9,
          damageMultiplier: 1.0,
          poiseDamage: 0.65,
          attackKind: 'light',
          knockback: 1.85,
          lungeSpeed: 1.75,
        },
        {
          step: 2,
          name: 'Soco Esquerdo',
          stateName: 'attack2',
          strikeKind: 'punch_left',
          shape: 'arc',
          windup: 0.072,
          activeDuration: 0.095,
          recovery: 0.135,
          comboWindow: 0.45,
          range: 1.72,
          halfArcRad: (74 * Math.PI) / 180,
          thrustHalfWidth: 0,
          damage: 11,
          damageMultiplier: 1.22,
          poiseDamage: 0.8,
          attackKind: 'light',
          knockback: 2.35,
          lungeSpeed: 2.15,
        },
        {
          step: 3,
          name: 'Chute Frontal',
          stateName: 'attack3',
          strikeKind: 'front_kick',
          shape: 'thrust',
          windup: 0.105,
          activeDuration: 0.115,
          recovery: 0.18,
          comboWindow: 0.48,
          range: 2.15,
          halfArcRad: (32 * Math.PI) / 180,
          thrustHalfWidth: 0.52,
          damage: 13,
          damageMultiplier: 1.44,
          poiseDamage: 1.35,
          attackKind: 'heavy',
          knockback: 4.1,
          lungeSpeed: 2.9,
        },
        {
          step: 4,
          name: 'Cotovelada / Gancho',
          stateName: 'attack4',
          strikeKind: 'elbow',
          shape: 'arc',
          windup: 0.085,
          activeDuration: 0.105,
          recovery: 0.15,
          comboWindow: 0.46,
          range: 1.68,
          halfArcRad: (82 * Math.PI) / 180,
          thrustHalfWidth: 0,
          damage: 14,
          damageMultiplier: 1.55,
          poiseDamage: 1.45,
          attackKind: 'light',
          knockback: 2.8,
          lungeSpeed: 2.7,
        },
        {
          step: 5,
          name: 'Chute Lateral Finalizador',
          stateName: 'attack5',
          strikeKind: 'side_kick',
          shape: 'thrust',
          windup: 0.13,
          activeDuration: 0.125,
          recovery: 0.24,
          comboWindow: 0.0,
          range: 2.28,
          halfArcRad: (40 * Math.PI) / 180,
          thrustHalfWidth: 0.58,
          damage: 16,
          damageMultiplier: 1.78,
          poiseDamage: 1.95,
          attackKind: 'heavy',
          knockback: 5.2,
          lungeSpeed: 3.4,
        },
      ],
    } satisfies SwordWeaponBalance,
    bow: {
      baseDamage: 22,
      critChance: 0.16,
      critMultiplier: 1.65,
      drawDuration: 0.2,
      minDrawDuration: 0.06,
      fullChargeDuration: 0.26,
      releaseDuration: 0.06,
      recoveryDuration: 0.22,
      arrowSpeed: 36.0,
      minArrowSpeed: 28.0,
      maxArrowSpeed: 44.0,
      minDamageScale: 0.65,
      maxDamageScale: 0.9,
      arrowGravity: 3.4,
      maxRange: 48.0,
      projectileRadius: 0.22,
      knockback: 2.4,
      poiseDamage: 0.9,
      moveSpeedScaleDuringDraw: 0.74,
      comboSteps: [
        {
          step: 1,
          kind: 'quick',
          name: 'Disparo Rápido',
          minDrawDuration: 0.06,
          fullChargeDuration: 0.26,
          releaseDuration: 0.06,
          recoveryDuration: 0.22,
          comboWindow: 0.58,
          minArrowSpeed: 28.0,
          maxArrowSpeed: 44.0,
          minDamageScale: 0.65,
          maxDamageScale: 0.9,
          arrowCount: 1,
          fanSpreadDeg: 0,
          arrowGravity: 3.4,
          projectileRadius: 0.22,
          knockback: 2.3,
          poiseDamage: 0.85,
          moveSpeedScaleDuringDraw: 0.8,
        },
        {
          step: 2,
          kind: 'charged',
          name: 'Disparo Carregado',
          minDrawDuration: 0.09,
          fullChargeDuration: 0.88,
          releaseDuration: 0.08,
          recoveryDuration: 0.24,
          comboWindow: 0.58,
          minArrowSpeed: 22.0,
          maxArrowSpeed: 54.0,
          minDamageScale: 0.78,
          maxDamageScale: 1.68,
          arrowCount: 1,
          fanSpreadDeg: 0,
          arrowGravity: 2.15,
          projectileRadius: 0.24,
          knockback: 5.4,
          poiseDamage: 2.25,
          moveSpeedScaleDuringDraw: 0.62,
        },
        {
          step: 3,
          kind: 'multi',
          name: 'Disparo Múltiplo',
          minDrawDuration: 0.08,
          fullChargeDuration: 0.42,
          releaseDuration: 0.08,
          recoveryDuration: 0.3,
          comboWindow: 0.0,
          minArrowSpeed: 30.0,
          maxArrowSpeed: 40.0,
          minDamageScale: 0.48,
          maxDamageScale: 0.68,
          arrowCount: 3,
          fanSpreadDeg: 10.5,
          arrowGravity: 3.6,
          projectileRadius: 0.21,
          knockback: 2.6,
          poiseDamage: 0.95,
          moveSpeedScaleDuringDraw: 0.72,
        },
      ],
    } satisfies RangedWeaponBalance,
  },
  bowSpecials: {
    z: {
      key: 'z',
      id: 'bow_special_z',
      name: 'Flecha Explosiva',
      iconId: 'explosive_arrow',
      activationMode: 'instant',
      windup: 0.22,
      activeDuration: 0.08,
      recovery: 0.24,
      cooldown: 4.5,
      windupMoveScale: 0.68,
      recoveryMoveScale: 0.76,
      arrowSpeed: 40.0,
      arrowGravity: 3.0,
      projectileRadius: 0.26,
      maxRange: 48.0,
      directDamage: 14,
      explosionDamage: 36,
      explosionRadius: 3.8,
      knockback: 7.4,
      poiseDamage: 2.8,
    } satisfies BowExplosiveSpecialBalance,
    x: {
      key: 'x',
      id: 'bow_special_x',
      name: 'Chuva de Flechas',
      iconId: 'arrow_rain',
      activationMode: 'instant',
      windup: 0.28,
      activeDuration: 0.14,
      recovery: 0.28,
      cooldown: 7.5,
      windupMoveScale: 0.62,
      recoveryMoveScale: 0.74,
      maxCastRange: 34.0,
      zoneRadius: 4.1,
      arrowCount: 14,
      volleyDuration: 1.55,
      spawnHeight: 15.5,
      arrowSpeed: 28.0,
      arrowGravity: 14.0,
      projectileRadius: 0.24,
      arrowDamage: 11,
      knockback: 1.6,
      poiseDamage: 0.55,
    } satisfies BowArrowRainSpecialBalance,
    c: {
      key: 'c',
      id: 'bow_special_c',
      name: 'Flecha Perfurante',
      iconId: 'piercing_arrow',
      activationMode: 'chargeable',
      chargeConfig: {
        minChargeTime: 0.14,
        maxChargeTime: 1.05,
        minDamageScale: 0.82,
        maxDamageScale: 1.8,
        minRangeScale: 0.92,
        maxRangeScale: 1.35,
        minAoeScale: 1.0,
        maxAoeScale: 1.25,
        minDurationScale: 1.0,
        maxDurationScale: 1.15,
        speedScale: 1.32,
        moveScaleWhileCharging: 0.58,
        cancelStartsCooldown: false,
      },
      windup: 0.22,
      activeDuration: 0.12,
      recovery: 0.32,
      cooldown: 9.0,
      windupMoveScale: 0.55,
      recoveryMoveScale: 0.72,
      arrowSpeed: 62.0,
      arrowGravity: 0.85,
      projectileRadius: 0.32,
      maxRange: 56.0,
      damage: 54,
      pierceCount: 8,
      knockback: 8.6,
      poiseDamage: 3.5,
    } satisfies BowPiercingSpecialBalance,
  },
  specialMultipliers: {
    z: { damageMultiplier: 1.0, critChance: 0.18, critMultiplier: 1.55 },
    x: { damageMultiplier: 1.0, critChance: 0.14, critMultiplier: 1.6 },
    c: { damageMultiplier: 1.0, critChance: 0.16, critMultiplier: 1.65 },
  } as Record<SpecialAttackKey, { damageMultiplier: number; critChance: number; critMultiplier: number }>,
  enemies: {
    sentinel_heavy: {
      archetypeId: 'sentinel_heavy',
      name: 'Forgebane Sentinel',
      weightClass: 'heavy',
      maxHp: 210,
      radius: 0.72,
      height: 2.4,
      armorMitigation: 0.12,
      maxPoise: 3.0,
      knockbackResistance: 0.32,
      flinchDuration: 0.09,
      staggerDuration: 0.26,
      staggerImmunityDuration: 1.65,
      moveSpeed: 3.85,
      detectRange: 11.5,
      leashRange: 22.0,
    } satisfies EnemyArchetypeConfig,
    skirmisher_light: {
      archetypeId: 'skirmisher_light',
      name: 'Ashborn Skirmisher',
      weightClass: 'light',
      maxHp: 95,
      radius: 0.54,
      height: 1.9,
      armorMitigation: 0.0,
      maxPoise: 1.0,
      knockbackResistance: 0.0,
      flinchDuration: 0.14,
      staggerDuration: 0.34,
      staggerImmunityDuration: 0.7,
      moveSpeed: 4.8,
      detectRange: 12.5,
      leashRange: 22.0,
    } satisfies EnemyArchetypeConfig,
  },
} as const;
