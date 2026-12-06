import {
  AbilityIconId,
  EquippedAbilityHudView,
  HotbarSlotHudView,
  SpecialAttackKey,
  WeaponIconId,
} from '../core/types';
import { SPECIAL_ATTACK_SPECS, SpecialAttackState } from '../weapons/specialAttacks';

export const HOTBAR_SLOT_COUNT = 9;

export type EquipmentKind = 'sword' | 'weapon' | 'consumable';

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

/**
 * Default starting weapon equipped in Hotbar Slot 1 (index 0).
 * Special ability names and cooldowns derive directly from SPECIAL_ATTACK_SPECS.
 */
export const IRONBRAND_SWORD_ITEM: EquipmentItemDef = {
  id: 'ironbrand_sword',
  name: 'Ironbrand Sword',
  kind: 'sword',
  iconId: 'ironbrand_sword',
  specialAbilities: [
    createSwordSpecialDef('z'),
    createSwordSpecialDef('x'),
    createSwordSpecialDef('c'),
  ],
};

export function createInitialInventory(): EquipmentInventoryState {
  const slots: (EquipmentItemDef | null)[] = new Array<EquipmentItemDef | null>(
    HOTBAR_SLOT_COUNT,
  ).fill(null);
  slots[0] = IRONBRAND_SWORD_ITEM;
  return {
    slots,
    selectedSlotIndex: 0,
  };
}

export function getEquippedItem(inventory: EquipmentInventoryState): EquipmentItemDef | null {
  return inventory.slots[inventory.selectedSlotIndex] ?? null;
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
  }));
}

/**
 * Projects the currently equipped item's special abilities combined with live cooldowns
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

  return item.specialAbilities.map((ability) => {
    const rawRemaining = specialState.cooldowns[ability.key] ?? 0;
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
      isActive: specialState.activeKey === ability.key,
    };
  });
}
