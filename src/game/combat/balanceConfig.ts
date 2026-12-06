import { SpecialAttackKey, SwordComboStep } from '../core/types';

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
    bow: {
      baseDamage: 22,
      critChance: 0.16,
      critMultiplier: 1.65,
      drawDuration: 0.2,
      minDrawDuration: 0.08,
      fullChargeDuration: 0.65,
      releaseDuration: 0.07,
      recoveryDuration: 0.18,
      arrowSpeed: 36.0,
      minArrowSpeed: 24.0,
      maxArrowSpeed: 44.0,
      minDamageScale: 0.65,
      maxDamageScale: 1.3,
      arrowGravity: 3.4,
      maxRange: 48.0,
      projectileRadius: 0.22,
      knockback: 2.8,
      poiseDamage: 1.0,
      moveSpeedScaleDuringDraw: 0.68,
    } satisfies RangedWeaponBalance,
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
