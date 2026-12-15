import { clamp } from '../core/math';
import { AttackKind, Vec2 } from '../core/types';

export type HitReactionKind = 'none' | 'flinch' | 'stagger' | 'knockdown';

/**
 * Extensible modifier hooks for future skills, armor sets, runes, and artifacts.
 */
export interface DamageModifierSet {
  flatDamageBonus?: number;
  damageMultiplier?: number;
  critChanceBonus?: number;
  critMultiplierBonus?: number;
  poiseDamageMultiplier?: number;
  knockbackMultiplier?: number;
}

export interface DamageCalculationRequest {
  baseDamage: number;
  attackMultiplier: number;
  attackKind: AttackKind;
  critChance: number;
  critMultiplier: number;
  poiseDamage: number;
  knockback: number;
  attackerPos: Vec2;
  modifiers?: DamageModifierSet;
  /** Optional deterministic RNG roll (0..1) or explicit override for tests */
  rollValue?: number;
  forceCrit?: boolean;
  suppressCrit?: boolean;
  isUnarmed?: boolean;
  interruptOnHit?: boolean;
}

export interface TargetDefenseProfile {
  armorMitigation: number; // 0..0.85
  knockbackResistance: number; // 0..0.85
  damageTakenMultiplier?: number;
  isArmoredState?: boolean;
  unarmedArmorPenalty?: number;
}

export interface DamageResolution {
  rawDamage: number;
  mitigatedDamage: number;
  finalDamage: number;
  isCritical: boolean;
  appliedCritMultiplier: number;
  effectiveKnockback: number;
  effectivePoiseDamage: number;
  attackKind: AttackKind;
  reactionBias: HitReactionKind;
}

/**
 * Centralized damage pipeline separating weapon base power, attack multipliers,
 * skill/gear modifier hooks, critical strikes, target resistance, and impact force.
 */
export function calculateCombatDamage(
  req: DamageCalculationRequest,
  targetDefense: TargetDefenseProfile,
): DamageResolution {
  const mods = req.modifiers;
  const flatBonus = mods?.flatDamageBonus ?? 0;
  const skillMult = Math.max(0.1, mods?.damageMultiplier ?? 1);
  const poiseMult = Math.max(0.1, mods?.poiseDamageMultiplier ?? 1);
  const kbMult = Math.max(0.1, mods?.knockbackMultiplier ?? 1);

  const preCritDamage = Math.max(0, (req.baseDamage * req.attackMultiplier + flatBonus) * skillMult);

  const effectiveCritChance = clamp(req.critChance + (mods?.critChanceBonus ?? 0), 0, 0.95);
  const effectiveCritMult = Math.max(1.0, req.critMultiplier + (mods?.critMultiplierBonus ?? 0));
  const roll = req.rollValue !== undefined ? req.rollValue : Math.random();
  const isCritical =
    !req.suppressCrit && (Boolean(req.forceCrit) || (effectiveCritChance > 0 && roll < effectiveCritChance));

  const appliedCritMultiplier = isCritical ? effectiveCritMult : 1.0;
  const rawDamage = preCritDamage * appliedCritMultiplier;

  const armorMitigation = clamp(targetDefense.armorMitigation, 0, 0.85);
  const takenMult = Math.max(0.1, targetDefense.damageTakenMultiplier ?? 1.0);
  const unarmedPenalty = req.isUnarmed ? clamp(targetDefense.unarmedArmorPenalty ?? 0, 0, 0.65) : 0;
  const mitigatedDamage = rawDamage * (1 - armorMitigation) * (1 - unarmedPenalty) * takenMult;
  const finalDamage = Math.max(1, Math.round(mitigatedDamage));

  const kbResist = clamp(targetDefense.knockbackResistance, 0, 0.85);
  const stateArmorScale = targetDefense.isArmoredState ? 0.35 : 1.0;
  const effectiveKnockback = req.knockback * kbMult * (1 - kbResist) * stateArmorScale;

  const effectivePoiseDamage =
    req.poiseDamage * poiseMult * (isCritical ? 1.2 : 1.0) * (1 - unarmedPenalty * 0.65);

  const reactionBias: HitReactionKind =
    req.attackKind === 'special' || req.attackKind === 'heavy'
      ? 'stagger'
      : 'flinch';

  return {
    rawDamage,
    mitigatedDamage,
    finalDamage,
    isCritical,
    appliedCritMultiplier,
    effectiveKnockback,
    effectivePoiseDamage,
    attackKind: req.attackKind,
    reactionBias,
  };
}
