import {
  EquipmentKind,
  SpecialAttackKey,
  SwordComboStep,
  WeaponCategory,
  WeaponIconId,
} from '../core/types';
import { COMBAT_BALANCE, RangedWeaponBalance } from '../combat/balanceConfig';

/**
 * Shared Weapon Architecture Contract.
 * Unifies weapon identity, category, base damage/crit parameters, defensive capability,
 * and special skill slots without duplicating execution logic across weapons.
 */
export interface WeaponDefinition {
  id: string;
  name: string;
  category: WeaponCategory;
  equipmentKind: EquipmentKind;
  iconId: WeaponIconId;
  baseDamage: number;
  critChance: number;
  critMultiplier: number;
  supportsDefense: boolean;
  specialSet?: 'sword' | 'bow' | 'unarmed';
  meleeCombo?: readonly SwordComboStep[];
  rangedSpec?: RangedWeaponBalance;
  specialKeys: readonly SpecialAttackKey[];
}

export const IRONBRAND_SWORD_DEF: WeaponDefinition = {
  id: 'ironbrand_sword',
  name: 'Ironbrand Sword',
  category: 'melee',
  equipmentKind: 'sword',
  iconId: 'ironbrand_sword',
  baseDamage: COMBAT_BALANCE.weapons.sword.baseDamage,
  critChance: COMBAT_BALANCE.weapons.sword.critChance,
  critMultiplier: COMBAT_BALANCE.weapons.sword.critMultiplier,
  supportsDefense: true,
  specialSet: 'sword',
  meleeCombo: COMBAT_BALANCE.weapons.sword.steps,
  specialKeys: ['z', 'x', 'c'],
};

export const RUNESTEEL_SWORD_DEF: WeaponDefinition = {
  ...IRONBRAND_SWORD_DEF,
  id: 'runesteel_sword',
  name: 'Lâmina Rúnica Temperada',
  baseDamage: COMBAT_BALANCE.weapons.sword.baseDamage + 4,
  critChance: COMBAT_BALANCE.weapons.sword.critChance + 0.05,
};

export const HUNTER_LONGBOW_DEF: WeaponDefinition = {
  id: 'oak_longbow',
  name: 'Arco de Caça',
  category: 'ranged',
  equipmentKind: 'bow',
  iconId: 'oak_longbow',
  baseDamage: COMBAT_BALANCE.weapons.bow.baseDamage,
  critChance: COMBAT_BALANCE.weapons.bow.critChance,
  critMultiplier: COMBAT_BALANCE.weapons.bow.critMultiplier,
  supportsDefense: false,
  specialSet: 'bow',
  rangedSpec: COMBAT_BALANCE.weapons.bow,
  specialKeys: ['z', 'x', 'c'],
};

export const ASHWOOD_BOW_DEF: WeaponDefinition = {
  ...HUNTER_LONGBOW_DEF,
  id: 'ashwood_bow',
  name: 'Arco Composto de Freixo',
  baseDamage: COMBAT_BALANCE.weapons.bow.baseDamage + 5,
  critChance: COMBAT_BALANCE.weapons.bow.critChance + 0.05,
};

export const UNARMED_FISTS_DEF: WeaponDefinition = {
  id: 'unarmed_fists',
  name: 'Punhos',
  category: 'melee',
  equipmentKind: 'weapon',
  iconId: 'ironbrand_sword',
  baseDamage: COMBAT_BALANCE.weapons.unarmed.baseDamage,
  critChance: COMBAT_BALANCE.weapons.unarmed.critChance,
  critMultiplier: COMBAT_BALANCE.weapons.unarmed.critMultiplier,
  supportsDefense: true,
  specialSet: 'unarmed',
  meleeCombo: COMBAT_BALANCE.weapons.unarmed.steps,
  specialKeys: ['z', 'x', 'c'],
};

export const WEAPON_REGISTRY: Record<string, WeaponDefinition> = {
  [IRONBRAND_SWORD_DEF.id]: IRONBRAND_SWORD_DEF,
  [RUNESTEEL_SWORD_DEF.id]: RUNESTEEL_SWORD_DEF,
  [HUNTER_LONGBOW_DEF.id]: HUNTER_LONGBOW_DEF,
  [ASHWOOD_BOW_DEF.id]: ASHWOOD_BOW_DEF,
};

export function getWeaponDefinition(weaponId: string | null | undefined): WeaponDefinition | null {
  if (!weaponId) return null;
  return WEAPON_REGISTRY[weaponId] ?? null;
}
