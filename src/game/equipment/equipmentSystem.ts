import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { GameEnvironmentConfig } from '../core/environmentConfig';
import {
  AbilityIconId,
  EquipmentKind,
  EquippedAbilityHudView,
  HotbarSlotHudView,
  SpecialAttackKey,
  WeaponCategory,
  WeaponIconId,
} from '../core/types';
import {
  SPECIAL_ATTACK_SPECS,
  SpecialAttackState,
  WeaponSpecialSet,
} from '../weapons/specialAttacks';
import {
  getWeaponDefinition,
  HUNTER_LONGBOW_DEF,
  IRONBRAND_SWORD_DEF,
  WeaponDefinition,
} from '../weapons/weaponRegistry';

export const HOTBAR_SLOT_COUNT = 9;
export const BUILDING_BENCH_SLOT_INDEX = 6; // Slot 7 (1-based)

export type { EquipmentKind };

export interface EquipmentSpecialAbilityDef {
  id: string;
  key: SpecialAttackKey;
  name: string;
  iconId: AbilityIconId;
  cooldown: number;
}

export interface EquipmentItemDef {
  id: string;
  name: string;
  kind: EquipmentKind;
  weaponCategory?: WeaponCategory;
  iconId: WeaponIconId;
  specialAbilities: readonly EquipmentSpecialAbilityDef[];
}

export interface EquipmentInventoryState {
  slots: (EquipmentItemDef | null)[];
  selectedSlotIndex: number;
}

const ABILITY_ICON_BY_KEY: Record<SpecialAttackKey, AbilityIconId> = {
  z: 'lightning_slash',
  x: 'devastating_cleave',
  c: 'rupture_wave',
};

function createSwordSpecialDef(key: SpecialAttackKey): EquipmentSpecialAbilityDef {
  const spec = SPECIAL_ATTACK_SPECS[key];
  return {
    id: `sword_special_${key}`,
    key: spec.key,
    name: spec.name,
    iconId: ABILITY_ICON_BY_KEY[key],
    cooldown: spec.cooldown,
  };
}

function createBowSpecialDef(key: SpecialAttackKey): EquipmentSpecialAbilityDef {
  const spec = COMBAT_BALANCE.bowSpecials[key];
  return {
    id: spec.id,
    key: spec.key,
    name: spec.name,
    iconId: spec.iconId,
    cooldown: spec.cooldown,
  };
}

/**
 * Default starting melee weapon equipped in Hotbar Slot 1 (index 0).
 */
export const IRONBRAND_SWORD_ITEM: EquipmentItemDef = {
  id: IRONBRAND_SWORD_DEF.id,
  name: IRONBRAND_SWORD_DEF.name,
  kind: IRONBRAND_SWORD_DEF.equipmentKind,
  weaponCategory: IRONBRAND_SWORD_DEF.category,
  iconId: IRONBRAND_SWORD_DEF.iconId,
  specialAbilities: [
    createSwordSpecialDef('z'),
    createSwordSpecialDef('x'),
    createSwordSpecialDef('c'),
  ],
};

/**
 * Ranged Bow weapon with 3-step combo and 3 specialized abilities (Z/X/C).
 * Automatically populated in Slot 2 in Test Sandbox environments.
 */
export const HUNTER_BOW_ITEM: EquipmentItemDef = {
  id: HUNTER_LONGBOW_DEF.id,
  name: HUNTER_LONGBOW_DEF.name,
  kind: HUNTER_LONGBOW_DEF.equipmentKind,
  weaponCategory: HUNTER_LONGBOW_DEF.category,
  iconId: HUNTER_LONGBOW_DEF.iconId,
  specialAbilities: [
    createBowSpecialDef('z'),
    createBowSpecialDef('x'),
    createBowSpecialDef('c'),
  ],
};

/**
 * Modular 3D Construction Tool permanently reserved in Hotbar Slot 7 (index 6).
 */
export const BUILDING_BENCH_ITEM: EquipmentItemDef = {
  id: 'building_bench',
  name: 'Mesa de Construção',
  kind: 'building_tool',
  iconId: 'building_bench',
  specialAbilities: [],
};

/**
 * Builds the starting hotbar inventory.
 * When `environment?.freeEquipmentTesting` is true (Test Arena), Slot 2 also carries the Bow
 * so combat archetypes can be tested side-by-side without normal progression unlocks.
 */
export function createInitialInventory(
  environment?: Pick<GameEnvironmentConfig, 'freeEquipmentTesting'>,
): EquipmentInventoryState {
  const slots: (EquipmentItemDef | null)[] = new Array<EquipmentItemDef | null>(
    HOTBAR_SLOT_COUNT,
  ).fill(null);
  slots[0] = IRONBRAND_SWORD_ITEM;
  if (environment?.freeEquipmentTesting) {
    slots[1] = HUNTER_BOW_ITEM;
  }
  slots[BUILDING_BENCH_SLOT_INDEX] = BUILDING_BENCH_ITEM;
  return {
    slots,
    selectedSlotIndex: 0,
  };
}

export function getEquippedItem(inventory: EquipmentInventoryState): EquipmentItemDef | null {
  return inventory.slots[inventory.selectedSlotIndex] ?? null;
}

export function getEquippedWeaponDefinition(
  inventory: EquipmentInventoryState,
): WeaponDefinition | null {
  const item = getEquippedItem(inventory);
  if (!item) return null;
  const fromRegistry = getWeaponDefinition(item.id);
  if (fromRegistry) return fromRegistry;
  if (item.kind === 'sword' || item.kind === 'weapon') {
    return IRONBRAND_SWORD_DEF;
  }
  if (item.kind === 'bow') {
    return HUNTER_LONGBOW_DEF;
  }
  return null;
}

export function isBuildingToolEquipped(inventory: EquipmentInventoryState): boolean {
  return getEquippedItem(inventory)?.kind === 'building_tool';
}

export function selectHotbarSlot(inventory: EquipmentInventoryState, slotIndex: number): boolean {
  if (slotIndex < 0 || slotIndex >= inventory.slots.length) {
    return false;
  }
  inventory.selectedSlotIndex = slotIndex;
  return true;
}

export function equipItemInSlot(
  inventory: EquipmentInventoryState,
  slotIndex: number,
  item: EquipmentItemDef | null,
): boolean {
  if (slotIndex < 0 || slotIndex >= inventory.slots.length) {
    return false;
  }
  inventory.slots[slotIndex] = item;
  return true;
}

export function equippedItemHasSpecial(
  inventory: EquipmentInventoryState,
  key: SpecialAttackKey,
): boolean {
  const item = getEquippedItem(inventory);
  if (!item) return false;
  return item.specialAbilities.some((ab) => ab.key === key);
}

export function buildHotbarHudView(inventory: EquipmentInventoryState): HotbarSlotHudView[] {
  return inventory.slots.map((item, slotIndex) => ({
    slotIndex,
    itemId: item?.id ?? null,
    itemName: item?.name ?? null,
    iconId: item?.iconId ?? null,
    kind: item?.kind ?? null,
    weaponCategory: item?.weaponCategory ?? null,
  }));
}

/**
 * Projects the currently equipped item's special abilities combined with live per-weapon cooldowns
 * into HUD view models. Returns [] if the equipped slot is empty or has no specials.
 */
export function buildEquippedAbilitiesHudView(
  inventory: EquipmentInventoryState,
  specialState: SpecialAttackState,
): EquippedAbilityHudView[] {
  const item = getEquippedItem(inventory);
  if (!item || item.specialAbilities.length === 0) {
    return [];
  }

  const weaponDef = getEquippedWeaponDefinition(inventory);
  const weaponSet: WeaponSpecialSet = weaponDef?.category === 'ranged' ? 'bow' : 'sword';
  const cooldownMap = specialState.cooldownsByWeapon[weaponSet] ?? specialState.cooldowns;

  return item.specialAbilities.map((ability) => {
    const rawRemaining = cooldownMap[ability.key] ?? 0;
    const cooldownRemaining = Math.max(0, Number(rawRemaining.toFixed(1)));
    const maxCooldown = Math.max(0.1, ability.cooldown);
    const cooldownRatio = Math.min(1, Math.max(0, rawRemaining / maxCooldown));

    return {
      id: ability.id,
      key: ability.key,
      name: ability.name,
      iconId: ability.iconId,
      cooldownRemaining,
      maxCooldown,
      cooldownRatio,
      isReady: rawRemaining <= 0.04,
      isActive: specialState.isExecuting && specialState.weaponSet === weaponSet && specialState.activeKey === ability.key,
    };
  });
}
