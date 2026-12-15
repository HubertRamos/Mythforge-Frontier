import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { GameEnvironmentConfig } from '../core/environmentConfig';
import {
  AbilityIconId,
  EquipmentKind,
  EquippedAbilityHudView,
  HotbarSlotHudView,
  InventoryHudSnapshot,
  SpecialAttackKey,
  WeaponCategory,
} from '../core/types';
import {
  CraftingStationType,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import {
  buildCraftingIngredientStatuses,
  CraftingRecipeStatusView,
  getCraftingRecipeById,
  isCraftingInfiniteForEnvironment,
  CRAFTING_RECIPES,
} from '../inventory/craftingRecipes';
import {
  EQUIPMENT_SLOT_KEYS,
  EquipmentSlotKey,
  getItemDefinition,
  getMaxStackForItem,
  InventoryStack,
  isItemCompatibleWithEquipmentSlot,
} from '../inventory/itemRegistry';
import {
  getSpecialActivationConfig,
  SPECIAL_ATTACK_SPECS,
  SpecialAttackState,
  WeaponSpecialSet,
} from '../weapons/specialAttacks';
import {
  getEquippedUnarmedSpecialForSlot,
  UnarmedProgressionState,
} from '../combat/unarmedTechniques';
import {
  getWeaponDefinition,
  HUNTER_LONGBOW_DEF,
  IRONBRAND_SWORD_DEF,
  UNARMED_FISTS_DEF,
  WeaponDefinition,
} from '../weapons/weaponRegistry';

export const HOTBAR_SLOT_COUNT = 9;
export const VISIBLE_HOTBAR_SLOT_COUNT = 7;
export const OFFICIAL_HOTBAR_SLOT_COUNT = VISIBLE_HOTBAR_SLOT_COUNT;
export const BACKPACK_SLOT_COUNT = 27;
export const BUILDING_BENCH_SLOT_INDEX = 6; // Slot 7 (1-based)

export function clampOfficialHotbarIndex(slotIndex: number): number {
  if (!Number.isFinite(slotIndex)) return 0;
  const floored = Math.floor(slotIndex);
  if (floored < 0) return 0;
  if (floored >= OFFICIAL_HOTBAR_SLOT_COUNT) return OFFICIAL_HOTBAR_SLOT_COUNT - 1;
  return floored;
}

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
  iconId: string;
  specialAbilities: readonly EquipmentSpecialAbilityDef[];
}

export type InventorySlotLocation =
  | { area: 'backpack'; index: number }
  | { area: 'hotbar'; index: number }
  | { area: 'equipment'; slotKey: EquipmentSlotKey };

export interface EquippedStatSummary {
  attackBonus: number;
  defenseBonus: number;
  maxHpBonus: number;
  critChanceBonus: number;
  moveSpeedBonus: number;
}

export interface CharacterArmorVisualState {
  hasHeadArmor: boolean;
  hasChestArmor: boolean;
  hasGlovesArmor: boolean;
  hasLegsArmor: boolean;
  hasBootsArmor: boolean;
  hasOffHandShield: boolean;
  hasOffHandQuiver: boolean;
  equippedWeaponId: string | null;
}

export interface EquipmentInventoryState {
  slots: (EquipmentItemDef | null)[];
  hotbarStacks: (InventoryStack | null)[];
  backpackSlots: (InventoryStack | null)[];
  equipmentSlots: Record<EquipmentSlotKey, InventoryStack | null>;
  selectedSlotIndex: number;
  environmentInfiniteCrafting: boolean;
  version: number;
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

export function createEquipmentItemDefFromId(itemId: string): EquipmentItemDef | null {
  if (itemId === IRONBRAND_SWORD_ITEM.id) return IRONBRAND_SWORD_ITEM;
  if (itemId === HUNTER_BOW_ITEM.id) return HUNTER_BOW_ITEM;
  if (itemId === BUILDING_BENCH_ITEM.id) return BUILDING_BENCH_ITEM;

  const reg = getItemDefinition(itemId);
  if (!reg) return null;

  if (reg.hotbarKind === 'sword' || reg.weaponCategory === 'melee') {
    return {
      id: reg.id,
      name: reg.name,
      kind: 'sword',
      weaponCategory: 'melee',
      iconId: reg.iconId,
      specialAbilities: [
        createSwordSpecialDef('z'),
        createSwordSpecialDef('x'),
        createSwordSpecialDef('c'),
      ],
    };
  }
  if (reg.hotbarKind === 'bow' || reg.weaponCategory === 'ranged') {
    return {
      id: reg.id,
      name: reg.name,
      kind: 'bow',
      weaponCategory: 'ranged',
      iconId: reg.iconId,
      specialAbilities: [
        createBowSpecialDef('z'),
        createBowSpecialDef('x'),
        createBowSpecialDef('c'),
      ],
    };
  }
  if (reg.hotbarKind === 'consumable' || reg.category === 'consumable') {
    return {
      id: reg.id,
      name: reg.name,
      kind: 'consumable',
      iconId: reg.iconId,
      specialAbilities: [],
    };
  }
  if (reg.category === 'material') {
    return {
      id: reg.id,
      name: reg.name,
      kind: 'material',
      iconId: reg.iconId,
      specialAbilities: [],
    };
  }
  return {
    id: reg.id,
    name: reg.name,
    kind: reg.hotbarKind ?? 'material',
    iconId: reg.iconId,
    specialAbilities: [],
  };
}

function createEmptyEquipmentRecord(): Record<EquipmentSlotKey, InventoryStack | null> {
  return {
    head: null,
    chest: null,
    gloves: null,
    legs: null,
    boots: null,
    mainHand: null,
    offHand: null,
    accessory1: null,
    accessory2: null,
  };
}

function syncHotbarMirrorFromStack(
  inventory: EquipmentInventoryState,
  slotIndex: number,
): void {
  const st = inventory.hotbarStacks[slotIndex];
  if (!st || st.quantity <= 0) {
    inventory.hotbarStacks[slotIndex] = null;
    inventory.slots[slotIndex] = null;
    return;
  }
  inventory.slots[slotIndex] = createEquipmentItemDefFromId(st.itemId);
}

function cloneStack(s: InventoryStack | null): InventoryStack | null {
  if (!s) return null;
  return {
    itemId: s.itemId,
    quantity: s.quantity,
    ...(s.maxDurability !== undefined
      ? {
          durability: s.durability ?? s.maxDurability,
          maxDurability: s.maxDurability,
        }
      : {}),
  };
}

function syncMainHandFromActiveHotbar(inventory: EquipmentInventoryState): void {
  const active = inventory.slots[inventory.selectedSlotIndex];
  if (active && (active.weaponCategory === 'melee' || active.weaponCategory === 'ranged')) {
    const existing = inventory.equipmentSlots.mainHand;
    if (existing && existing.itemId === active.id) {
      return;
    }
    const activeStack = inventory.hotbarStacks[inventory.selectedSlotIndex];
    inventory.equipmentSlots.mainHand = activeStack
      ? cloneStack(activeStack)
      : { itemId: active.id, quantity: 1 };
  }
}

/**
 * Builds the starting hotbar + 27-slot backpack + 9-slot equipment state.
 */
export function createInitialInventory(
  environment?: Pick<
    GameEnvironmentConfig,
    | 'mode'
    | 'freeEquipmentTesting'
    | 'infiniteBuildingResources'
    | 'starterTerraformingKit'
    | 'freeBuildMode'
  >,
): EquipmentInventoryState {
  const slots: (EquipmentItemDef | null)[] = new Array<EquipmentItemDef | null>(
    HOTBAR_SLOT_COUNT,
  ).fill(null);
  const hotbarStacks: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    HOTBAR_SLOT_COUNT,
  ).fill(null);
  const backpackSlots: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    BACKPACK_SLOT_COUNT,
  ).fill(null);
  const equipmentSlots = createEmptyEquipmentRecord();

  const isCampaignEmptyStart =
    environment?.mode === 'campaign' &&
    !environment?.freeEquipmentTesting &&
    !environment?.freeBuildMode;

  if (!isCampaignEmptyStart) {
    slots[0] = IRONBRAND_SWORD_ITEM;
    hotbarStacks[0] = { itemId: IRONBRAND_SWORD_ITEM.id, quantity: 1 };
    equipmentSlots.mainHand = { itemId: IRONBRAND_SWORD_ITEM.id, quantity: 1 };

    if (environment?.freeEquipmentTesting) {
      slots[1] = HUNTER_BOW_ITEM;
      hotbarStacks[1] = { itemId: HUNTER_BOW_ITEM.id, quantity: 1 };

      // Test sandbox starter items in backpack so equipping, stacking, splitting, and crafting can be tested right away
      backpackSlots[0] = { itemId: 'iron_helm', quantity: 1 };
      backpackSlots[1] = { itemId: 'vanguard_chestplate', quantity: 1 };
      backpackSlots[2] = { itemId: 'leather_gloves', quantity: 1 };
      backpackSlots[3] = { itemId: 'iron_greaves', quantity: 1 };
      backpackSlots[4] = { itemId: 'scout_boots', quantity: 1 };
      backpackSlots[5] = { itemId: 'vanguard_buckler', quantity: 1 };
      backpackSlots[6] = { itemId: 'bronze_signet', quantity: 1 };
      backpackSlots[7] = { itemId: 'sky_amulet', quantity: 1 };
      backpackSlots[8] = { itemId: 'healing_draught', quantity: 4 };
      backpackSlots[9] = { itemId: 'hunting_arrows', quantity: 32 };
      backpackSlots[10] = { itemId: 'raw_iron', quantity: 24 };
      backpackSlots[11] = { itemId: 'wood_timber', quantity: 32 };
      backpackSlots[12] = { itemId: 'forged_stone', quantity: 24 };
      backpackSlots[13] = { itemId: 'arcane_shard', quantity: 12 };
      backpackSlots[20] = { itemId: 'healing_potion_test', quantity: 2 };
    }

    if (environment?.starterTerraformingKit) {
      const shovelDef = getItemDefinition('camp_shovel');
      const pickDef = getItemDefinition('iron_pickaxe');
      const levelerDef = getItemDefinition('terrain_leveler');
      const axeDef = getItemDefinition('woodcutter_axe');
      const shovelMax = shovelDef?.maxDurability ?? 140;
      const pickMax = pickDef?.maxDurability ?? 160;
      const levelerMax = levelerDef?.maxDurability ?? 240;
      const axeMax = axeDef?.maxDurability ?? 200;

      const isSandboxOrFreeBuild =
        Boolean(environment?.freeBuildMode) ||
        environment?.mode === 'test_sandbox' ||
        Boolean(environment?.freeEquipmentTesting);

      const pickaxeSlotIndex = !environment?.freeEquipmentTesting ? 1 : 3;

      slots[2] = createEquipmentItemDefFromId('camp_shovel');
      hotbarStacks[2] = {
        itemId: 'camp_shovel',
        quantity: 1,
        durability: shovelMax,
        maxDurability: shovelMax,
      };
      slots[pickaxeSlotIndex] = createEquipmentItemDefFromId('iron_pickaxe');
      hotbarStacks[pickaxeSlotIndex] = {
        itemId: 'iron_pickaxe',
        quantity: 1,
        durability: pickMax,
        maxDurability: pickMax,
      };
      slots[4] = createEquipmentItemDefFromId('terrain_leveler');
      hotbarStacks[4] = {
        itemId: 'terrain_leveler',
        quantity: 1,
        durability: levelerMax,
        maxDurability: levelerMax,
      };

      if (environment?.freeBuildMode || !isSandboxOrFreeBuild) {
        slots[5] = createEquipmentItemDefFromId('woodcutter_axe');
        hotbarStacks[5] = {
          itemId: 'woodcutter_axe',
          quantity: 1,
          durability: axeMax,
          maxDurability: axeMax,
        };
      } else {
        slots[5] = createEquipmentItemDefFromId('blasting_charge');
        hotbarStacks[5] = {
          itemId: 'blasting_charge',
          quantity: 4,
        };
      }

      if (isSandboxOrFreeBuild) {
        backpackSlots[14] = { itemId: 'earth_soil', quantity: 24 };
        backpackSlots[15] = { itemId: 'coastal_sand', quantity: 16 };
        backpackSlots[16] = { itemId: 'river_gravel', quantity: 16 };
        backpackSlots[17] = {
          itemId: 'reinforced_shovel',
          quantity: 1,
          durability: 260,
          maxDurability: 260,
        };
        backpackSlots[18] = {
          itemId: 'runesteel_pickaxe',
          quantity: 1,
          durability: 320,
          maxDurability: 320,
        };
        if (environment?.freeBuildMode) {
          backpackSlots[19] = { itemId: 'blasting_charge', quantity: 4 };
        }
      }
    }
  }

  slots[BUILDING_BENCH_SLOT_INDEX] = BUILDING_BENCH_ITEM;
  hotbarStacks[BUILDING_BENCH_SLOT_INDEX] = { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 };

  return {
    slots,
    hotbarStacks,
    backpackSlots,
    equipmentSlots,
    selectedSlotIndex: 0,
    environmentInfiniteCrafting: Boolean(environment?.infiniteBuildingResources),
    version: 1,
  };
}

export function isTerraformingToolEquipped(inventory: EquipmentInventoryState): boolean {
  const kind = getEquippedItem(inventory)?.kind;
  return (
    kind === 'shovel' ||
    kind === 'pickaxe' ||
    kind === 'axe' ||
    kind === 'knife' ||
    kind === 'leveling_tool' ||
    kind === 'explosive'
  );
}

/**
 * Reduces durability of the currently active terraforming tool in hotbar.
 * Breaks & removes the tool when durability hits 0.
 */
export function damageEquippedTool(
  inventory: EquipmentInventoryState,
  amount = 1,
): { damaged: boolean; broken: boolean; itemName: string | null; remaining: number | null } {
  if (amount <= 0) return { damaged: false, broken: false, itemName: null, remaining: null };
  const idx = inventory.selectedSlotIndex;
  const stack = inventory.hotbarStacks[idx];
  if (!stack) return { damaged: false, broken: false, itemName: null, remaining: null };
  const def = getItemDefinition(stack.itemId);
  const maxDur = stack.maxDurability ?? def?.maxDurability;
  if (!maxDur || maxDur <= 0) {
    return { damaged: false, broken: false, itemName: def?.name ?? null, remaining: null };
  }
  const current = stack.durability ?? maxDur;
  const next = Math.max(0, current - amount);
  stack.maxDurability = maxDur;
  stack.durability = next;
  if (next <= 0) {
    inventory.hotbarStacks[idx] = null;
    inventory.slots[idx] = null;
    inventory.version++;
    return { damaged: true, broken: true, itemName: def?.name ?? stack.itemId, remaining: 0 };
  }
  inventory.version++;
  return { damaged: true, broken: false, itemName: def?.name ?? stack.itemId, remaining: next };
}

/**
 * Consumes 1 unit from the currently selected hotbar stack (used for thrown blasting charges).
 */
export function consumeSelectedHotbarItem(
  inventory: EquipmentInventoryState,
  quantity = 1,
): boolean {
  const idx = inventory.selectedSlotIndex;
  if (idx === BUILDING_BENCH_SLOT_INDEX || quantity <= 0) return false;
  const stack = inventory.hotbarStacks[idx];
  if (!stack || stack.quantity < quantity) return false;
  stack.quantity -= quantity;
  if (stack.quantity <= 0) {
    inventory.hotbarStacks[idx] = null;
    inventory.slots[idx] = null;
  }
  inventory.version++;
  return true;
}

/**
 * Withdraws 1 unit of a crafting material from a specific hotbar slot (0..5) without duplication.
 * Rejects empty slots, slot 7 (Mesa de Construção), and non-material items (weapons, tools, consumables).
 */
export function withdrawOneFromHotbarSlot(
  inventory: EquipmentInventoryState,
  slotIndex: number,
  infiniteResources = false,
): {
  ok: boolean;
  itemId?: string;
  itemName?: string;
  sourceHotbarIndex?: number;
  reason?: string;
} {
  if (slotIndex < 0 || slotIndex >= VISIBLE_HOTBAR_SLOT_COUNT) {
    return { ok: false, reason: 'Espaço da hotbar inválido.' };
  }
  if (slotIndex === BUILDING_BENCH_SLOT_INDEX) {
    return { ok: false, reason: 'O espaço 7 é reservado à Mesa de Construção.' };
  }
  const stack = inventory.hotbarStacks[slotIndex];
  const fallbackId = inventory.slots[slotIndex]?.id ?? null;
  const itemId = stack?.itemId ?? fallbackId;
  if (!itemId || (stack && stack.quantity <= 0)) {
    return { ok: false, reason: 'Espaço selecionado na barra rápida está vazio.' };
  }
  const def = getItemDefinition(itemId);
  if (!def || def.category !== 'material') {
    return {
      ok: false,
      reason: `${def?.name ?? 'Este item'} não é um material de fabricação na bancada.`,
    };
  }
  if (!infiniteResources && stack) {
    stack.quantity -= 1;
    if (stack.quantity <= 0) {
      inventory.hotbarStacks[slotIndex] = null;
      inventory.slots[slotIndex] = null;
    }
    inventory.version++;
  }
  return {
    ok: true,
    itemId: def.id,
    itemName: def.name,
    sourceHotbarIndex: slotIndex,
  };
}

/**
 * Returns 1 unit of an item cleanly back into the preferred original hotbar slot (0..5),
 * any compatible/empty hotbar storage slot, or the backpack if the hotbar was filled.
 */
export function returnOneItemToInventoryPreferHotbar(
  inventory: EquipmentInventoryState,
  itemId: string,
  preferredHotbarIndex?: number | null,
): boolean {
  const def = getItemDefinition(itemId);
  if (!def) return false;
  const maxStack = getMaxStackForItem(itemId);

  const tryHotbarSlot = (idx: number): boolean => {
    if (!isHotbarIndexValidForStorage(idx)) return false;
    const existing = inventory.hotbarStacks[idx];
    if (!existing) {
      inventory.hotbarStacks[idx] = { itemId, quantity: 1 };
      syncHotbarMirrorFromStack(inventory, idx);
      syncMainHandFromActiveHotbar(inventory);
      inventory.version++;
      return true;
    }
    if (existing.itemId === itemId && maxStack > 1 && existing.quantity < maxStack) {
      existing.quantity += 1;
      syncHotbarMirrorFromStack(inventory, idx);
      inventory.version++;
      return true;
    }
    return false;
  };

  if (
    preferredHotbarIndex !== undefined &&
    preferredHotbarIndex !== null &&
    tryHotbarSlot(preferredHotbarIndex)
  ) {
    return true;
  }

  if (maxStack > 1) {
    for (let i = 0; i < VISIBLE_HOTBAR_SLOT_COUNT; i++) {
      if (i === BUILDING_BENCH_SLOT_INDEX) continue;
      const existing = inventory.hotbarStacks[i];
      if (existing && existing.itemId === itemId && existing.quantity < maxStack) {
        if (tryHotbarSlot(i)) return true;
      }
    }
  }

  for (let i = 0; i < VISIBLE_HOTBAR_SLOT_COUNT; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) continue;
    if (!inventory.hotbarStacks[i] && !inventory.slots[i]) {
      if (tryHotbarSlot(i)) return true;
    }
  }

  const bpRes = addItemToBackpack(inventory, itemId, 1);
  return bpRes.added > 0;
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

export function getEffectiveCombatWeaponDefinition(
  inventory: EquipmentInventoryState,
): WeaponDefinition | null {
  const equipped = getEquippedWeaponDefinition(inventory);
  if (equipped) return equipped;
  const item = getEquippedItem(inventory);
  if (!item) {
    return UNARMED_FISTS_DEF;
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
  syncMainHandFromActiveHotbar(inventory);
  inventory.version++;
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
  inventory.hotbarStacks[slotIndex] = item ? { itemId: item.id, quantity: 1 } : null;
  if (slotIndex === inventory.selectedSlotIndex) {
    syncMainHandFromActiveHotbar(inventory);
  }
  inventory.version++;
  return true;
}

export function getStackAtLocation(
  inventory: EquipmentInventoryState,
  loc: InventorySlotLocation,
): InventoryStack | null {
  if (loc.area === 'backpack') {
    return inventory.backpackSlots[loc.index] ?? null;
  }
  if (loc.area === 'hotbar') {
    const stack = inventory.hotbarStacks[loc.index];
    if (stack) return stack;
    const legacy = inventory.slots[loc.index];
    return legacy ? { itemId: legacy.id, quantity: 1 } : null;
  }
  return inventory.equipmentSlots[loc.slotKey] ?? null;
}

function setStackAtLocation(
  inventory: EquipmentInventoryState,
  loc: InventorySlotLocation,
  stack: InventoryStack | null,
): void {
  const clean = stack && stack.quantity > 0 ? { ...stack } : null;
  if (loc.area === 'backpack') {
    inventory.backpackSlots[loc.index] = clean;
    return;
  }
  if (loc.area === 'hotbar') {
    inventory.hotbarStacks[loc.index] = clean;
    syncHotbarMirrorFromStack(inventory, loc.index);
    return;
  }
  inventory.equipmentSlots[loc.slotKey] = clean;
}

function isLocationHotbarLocked(loc: InventorySlotLocation): boolean {
  return loc.area === 'hotbar' && loc.index === BUILDING_BENCH_SLOT_INDEX;
}

function isHotbarIndexValidForStorage(index: number): boolean {
  return index >= 0 && index < VISIBLE_HOTBAR_SLOT_COUNT && index !== BUILDING_BENCH_SLOT_INDEX;
}

export function addItemToBackpack(
  inventory: EquipmentInventoryState,
  itemId: string,
  quantity = 1,
): { added: number; leftover: number } {
  const def = getItemDefinition(itemId);
  if (!def || quantity <= 0) {
    return { added: 0, leftover: quantity };
  }
  const maxStack = getMaxStackForItem(itemId);
  let remaining = quantity;

  // 1. Merge into existing compatible backpack stacks first
  if (maxStack > 1) {
    for (let i = 0; i < inventory.backpackSlots.length && remaining > 0; i++) {
      const slot = inventory.backpackSlots[i];
      if (slot && slot.itemId === itemId && slot.quantity < maxStack) {
        const take = Math.min(remaining, maxStack - slot.quantity);
        slot.quantity += take;
        remaining -= take;
      }
    }
  }

  // 2. Fill empty backpack slots
  for (let i = 0; i < inventory.backpackSlots.length && remaining > 0; i++) {
    if (!inventory.backpackSlots[i]) {
      const put = Math.min(remaining, maxStack);
      const stack: InventoryStack = { itemId, quantity: put };
      if (def.maxDurability && def.maxDurability > 0) {
        stack.durability = def.maxDurability;
        stack.maxDurability = def.maxDurability;
      }
      inventory.backpackSlots[i] = stack;
      remaining -= put;
    }
  }

  const added = quantity - remaining;
  if (added > 0) {
    inventory.version++;
  }
  return { added, leftover: remaining };
}

export function canFitItemInBackpack(
  inventory: EquipmentInventoryState,
  itemId: string,
  quantity = 1,
): boolean {
  const def = getItemDefinition(itemId);
  if (!def || quantity <= 0) return false;
  const maxStack = getMaxStackForItem(itemId);
  let capacity = 0;
  for (let i = 0; i < inventory.backpackSlots.length; i++) {
    const slot = inventory.backpackSlots[i];
    if (!slot) {
      capacity += maxStack;
    } else if (slot.itemId === itemId && slot.quantity < maxStack) {
      capacity += maxStack - slot.quantity;
    }
    if (capacity >= quantity) return true;
  }
  return false;
}

export function moveOrSwapInventorySlots(
  inventory: EquipmentInventoryState,
  from: InventorySlotLocation,
  to: InventorySlotLocation,
): { moved: boolean; reason?: string } {
  if (
    from.area === to.area &&
    ((from.area === 'backpack' && to.area === 'backpack' && from.index === to.index) ||
      (from.area === 'hotbar' && to.area === 'hotbar' && from.index === to.index) ||
      (from.area === 'equipment' && to.area === 'equipment' && from.slotKey === to.slotKey))
  ) {
    return { moved: false, reason: 'Mesmo espaço.' };
  }

  if (isLocationHotbarLocked(from) || isLocationHotbarLocked(to)) {
    return { moved: false, reason: 'O espaço 7 é reservado para a Mesa de Construção.' };
  }
  if (from.area === 'backpack' && (from.index < 0 || from.index >= BACKPACK_SLOT_COUNT)) {
    return { moved: false, reason: 'Espaço de mochila inválido.' };
  }
  if (to.area === 'backpack' && (to.index < 0 || to.index >= BACKPACK_SLOT_COUNT)) {
    return { moved: false, reason: 'Espaço de mochila inválido.' };
  }
  if (from.area === 'hotbar' && !isHotbarIndexValidForStorage(from.index)) {
    return { moved: false, reason: 'Espaço da hotbar inválido.' };
  }
  if (to.area === 'hotbar' && !isHotbarIndexValidForStorage(to.index)) {
    return { moved: false, reason: 'Espaço da hotbar inválido.' };
  }

  const fromStack = getStackAtLocation(inventory, from);
  const toStack = getStackAtLocation(inventory, to);
  if (!fromStack) {
    return { moved: false, reason: 'Espaço de origem vazio.' };
  }

  // Enforce equipment slot compatibility
  if (to.area === 'equipment' && !isItemCompatibleWithEquipmentSlot(fromStack.itemId, to.slotKey)) {
    return { moved: false, reason: 'Item incompatível com este espaço de equipamento.' };
  }
  if (
    toStack &&
    from.area === 'equipment' &&
    !isItemCompatibleWithEquipmentSlot(toStack.itemId, from.slotKey)
  ) {
    return { moved: false, reason: 'Troca incompatível com o espaço de equipamento.' };
  }

  // Hotbar should only hold combat items, consumables, or tools cleanly (allow stacking/swapping compatible items, or materials/ammo too — keeping flexible Minecraft-style hotbar while weapons/consumables activate!)
  // Merge compatible stacks when target holds the same stackable item
  const maxStack = getMaxStackForItem(fromStack.itemId);
  if (
    toStack &&
    toStack.itemId === fromStack.itemId &&
    maxStack > 1 &&
    from.area !== 'equipment' &&
    to.area !== 'equipment'
  ) {
    if (toStack.quantity >= maxStack) {
      return { moved: false, reason: 'Pilha de destino já está cheia.' };
    }
    const moveQty = Math.min(fromStack.quantity, maxStack - toStack.quantity);
    setStackAtLocation(inventory, to, {
      itemId: toStack.itemId,
      quantity: toStack.quantity + moveQty,
    });
    const remaining = fromStack.quantity - moveQty;
    setStackAtLocation(
      inventory,
      from,
      remaining > 0 ? { itemId: fromStack.itemId, quantity: remaining } : null,
    );
    inventory.version++;
    return { moved: true };
  }

  // Standard swap or move into empty slot
  setStackAtLocation(inventory, to, fromStack);
  setStackAtLocation(inventory, from, toStack);

  // Keep MainHand weapon synced with active hotbar weapon
  if (to.area === 'equipment' && to.slotKey === 'mainHand') {
    const syncSlotIdx =
      inventory.selectedSlotIndex !== BUILDING_BENCH_SLOT_INDEX
        ? inventory.selectedSlotIndex
        : 0;
    inventory.hotbarStacks[syncSlotIdx] = { itemId: fromStack.itemId, quantity: 1 };
    syncHotbarMirrorFromStack(inventory, syncSlotIdx);
    inventory.selectedSlotIndex = syncSlotIdx;
  } else if (from.area === 'equipment' && from.slotKey === 'mainHand') {
    const activeItem = inventory.slots[inventory.selectedSlotIndex];
    if (!toStack && activeItem?.id === fromStack.itemId) {
      inventory.hotbarStacks[inventory.selectedSlotIndex] = null;
      syncHotbarMirrorFromStack(inventory, inventory.selectedSlotIndex);
    } else if (toStack) {
      syncMainHandFromActiveHotbar(inventory);
    }
  } else {
    syncMainHandFromActiveHotbar(inventory);
  }

  inventory.version++;
  return { moved: true };
}

export function splitInventoryStack(
  inventory: EquipmentInventoryState,
  from: InventorySlotLocation,
  to?: InventorySlotLocation,
): { split: boolean; movedQuantity: number; reason?: string } {
  if (from.area === 'equipment') {
    return { split: false, movedQuantity: 0, reason: 'Equipamentos não formam pilhas.' };
  }
  const source = getStackAtLocation(inventory, from);
  if (!source || source.quantity <= 1) {
    return { split: false, movedQuantity: 0, reason: 'A pilha precisa ter mais de 1 unidade.' };
  }

  const splitQty = Math.ceil(source.quantity / 2);
  const keepQty = source.quantity - splitQty;
  const maxStack = getMaxStackForItem(source.itemId);

  let targetLoc: InventorySlotLocation | null = to ?? null;
  if (!targetLoc) {
    for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
      if (from.area === 'backpack' && from.index === i) continue;
      if (!inventory.backpackSlots[i]) {
        targetLoc = { area: 'backpack', index: i };
        break;
      }
    }
  }

  if (!targetLoc) {
    return { split: false, movedQuantity: 0, reason: 'Sem espaço livre para dividir a pilha.' };
  }
  if (targetLoc.area === 'equipment' || isLocationHotbarLocked(targetLoc)) {
    return { split: false, movedQuantity: 0, reason: 'Espaço de destino inválido para divisão.' };
  }

  const dest = getStackAtLocation(inventory, targetLoc);
  if (!dest) {
    setStackAtLocation(inventory, targetLoc, { itemId: source.itemId, quantity: splitQty });
    setStackAtLocation(inventory, from, { itemId: source.itemId, quantity: keepQty });
    inventory.version++;
    return { split: true, movedQuantity: splitQty };
  }

  if (dest.itemId === source.itemId && dest.quantity < maxStack) {
    const canAdd = Math.min(splitQty, maxStack - dest.quantity);
    setStackAtLocation(inventory, targetLoc, {
      itemId: source.itemId,
      quantity: dest.quantity + canAdd,
    });
    setStackAtLocation(inventory, from, {
      itemId: source.itemId,
      quantity: source.quantity - canAdd,
    });
    inventory.version++;
    return { split: true, movedQuantity: canAdd };
  }

  return { split: false, movedQuantity: 0, reason: 'Destino incompatível para dividir pilha.' };
}

export function quickTransferInventorySlot(
  inventory: EquipmentInventoryState,
  from: InventorySlotLocation,
): { transferred: boolean; reason?: string } {
  const stack = getStackAtLocation(inventory, from);
  if (!stack) return { transferred: false, reason: 'Espaço vazio.' };

  if (from.area === 'equipment') {
    for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
      if (!inventory.backpackSlots[i]) {
        const res = moveOrSwapInventorySlots(inventory, from, { area: 'backpack', index: i });
        return { transferred: res.moved, reason: res.reason };
      }
    }
    return { transferred: false, reason: 'Mochila cheia.' };
  }

  const def = getItemDefinition(stack.itemId);
  if (from.area === 'backpack') {
    // 1. If armor/accessory/weapon, try matching equipment slot first
    if (def && def.compatibleSlots.length > 0) {
      const emptyCompat = def.compatibleSlots.find((k) => !inventory.equipmentSlots[k]);
      const targetEquipSlot = emptyCompat ?? def.compatibleSlots[0];
      if (targetEquipSlot !== 'mainHand' || !inventory.equipmentSlots.mainHand) {
        const res = moveOrSwapInventorySlots(inventory, from, {
          area: 'equipment',
          slotKey: targetEquipSlot,
        });
        if (res.moved) return { transferred: true };
      }
    }

    // 2. Otherwise transfer into visible hotbar (merging stacks first, then empty slots 0..5)
    const maxStack = getMaxStackForItem(stack.itemId);
    if (maxStack > 1) {
      for (let i = 0; i < VISIBLE_HOTBAR_SLOT_COUNT; i++) {
        if (i === BUILDING_BENCH_SLOT_INDEX) continue;
        const h = inventory.hotbarStacks[i];
        if (h && h.itemId === stack.itemId && h.quantity < maxStack) {
          const res = moveOrSwapInventorySlots(inventory, from, { area: 'hotbar', index: i });
          if (res.moved) return { transferred: true };
        }
      }
    }
    for (let i = 0; i < VISIBLE_HOTBAR_SLOT_COUNT; i++) {
      if (i === BUILDING_BENCH_SLOT_INDEX) continue;
      if (!inventory.hotbarStacks[i] && !inventory.slots[i]) {
        const res = moveOrSwapInventorySlots(inventory, from, { area: 'hotbar', index: i });
        if (res.moved) return { transferred: true };
      }
    }
    return { transferred: false, reason: 'Sem espaço disponível na hotbar.' };
  }

  // From hotbar -> move to backpack (merging first, then empty slot)
  const maxStack = getMaxStackForItem(stack.itemId);
  if (maxStack > 1) {
    for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
      const b = inventory.backpackSlots[i];
      if (b && b.itemId === stack.itemId && b.quantity < maxStack) {
        const res = moveOrSwapInventorySlots(inventory, from, { area: 'backpack', index: i });
        if (res.moved) return { transferred: true };
      }
    }
  }
  for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
    if (!inventory.backpackSlots[i]) {
      const res = moveOrSwapInventorySlots(inventory, from, { area: 'backpack', index: i });
      if (res.moved) return { transferred: true };
    }
  }
  return { transferred: false, reason: 'Mochila cheia.' };
}

export function countItemInInventory(inventory: EquipmentInventoryState, itemId: string): number {
  let total = 0;
  for (let i = 0; i < inventory.backpackSlots.length; i++) {
    const s = inventory.backpackSlots[i];
    if (s && s.itemId === itemId) total += s.quantity;
  }
  const officialCount = Math.min(OFFICIAL_HOTBAR_SLOT_COUNT, inventory.hotbarStacks.length);
  for (let i = 0; i < officialCount; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) continue;
    const s = inventory.hotbarStacks[i];
    if (s && s.itemId === itemId) total += s.quantity;
  }
  return total;
}

export function consumeItemFromInventory(
  inventory: EquipmentInventoryState,
  itemId: string,
  quantity: number,
): boolean {
  if (quantity <= 0) return true;
  if (countItemInInventory(inventory, itemId) < quantity) {
    return false;
  }
  let remaining = quantity;
  for (let i = 0; i < inventory.backpackSlots.length && remaining > 0; i++) {
    const s = inventory.backpackSlots[i];
    if (s && s.itemId === itemId) {
      const take = Math.min(remaining, s.quantity);
      s.quantity -= take;
      remaining -= take;
      if (s.quantity <= 0) inventory.backpackSlots[i] = null;
    }
  }
  const officialCount = Math.min(OFFICIAL_HOTBAR_SLOT_COUNT, inventory.hotbarStacks.length);
  for (let i = 0; i < officialCount && remaining > 0; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) continue;
    const s = inventory.hotbarStacks[i];
    if (s && s.itemId === itemId) {
      const take = Math.min(remaining, s.quantity);
      s.quantity -= take;
      remaining -= take;
      if (s.quantity <= 0) {
        inventory.hotbarStacks[i] = null;
        inventory.slots[i] = null;
      }
    }
  }
  inventory.version++;
  return true;
}

export interface InventoryCraftingStationOptions {
  availableStationTypes?: readonly CraftingStationType[];
  enforceStationRequirement?: boolean;
}

export function getCraftingRecipesStatus(
  inventory: EquipmentInventoryState,
  environment?: Pick<GameEnvironmentConfig, 'infiniteBuildingResources'>,
  options?: InventoryCraftingStationOptions,
): CraftingRecipeStatusView[] {
  const infiniteMaterials =
    environment !== undefined
      ? isCraftingInfiniteForEnvironment(environment)
      : inventory.environmentInfiniteCrafting;
  const availableSet = new Set<CraftingStationType>(options?.availableStationTypes ?? []);
  const enforceStation = Boolean(options?.enforceStationRequirement) && !infiniteMaterials;

  return CRAFTING_RECIPES.map((recipe) => {
    const outDef = getItemDefinition(recipe.outputItemId);
    const ingredients = buildCraftingIngredientStatuses(
      recipe,
      (id) => countItemInInventory(inventory, id),
      infiniteMaterials,
    );
    const hasSpaceForOutput = canFitItemInBackpack(
      inventory,
      recipe.outputItemId,
      recipe.outputQuantity,
    );
    const allSatisfied = ingredients.every((ing) => ing.satisfied);
    const stationSatisfied =
      !enforceStation ||
      Boolean(recipe.craftableByHand) ||
      availableSet.has(recipe.stationType);
    return {
      recipe,
      outputName: outDef?.name ?? recipe.outputItemId,
      outputDescription: outDef?.description ?? '',
      infiniteMaterials,
      canCraft: allSatisfied && hasSpaceForOutput && stationSatisfied,
      hasSpaceForOutput,
      stationSatisfied,
      requiredStationName: recipe.craftableByHand
        ? 'Em Mãos'
        : getCraftingStationDef(recipe.stationType).shortName,
      ingredients,
    };
  });
}

export function craftRecipeInInventory(
  inventory: EquipmentInventoryState,
  recipeId: string,
  environment?: Pick<GameEnvironmentConfig, 'infiniteBuildingResources'>,
  options?: InventoryCraftingStationOptions,
): { crafted: boolean; reason?: string; outputItemId?: string; outputQuantity?: number } {
  const recipe = getCraftingRecipeById(recipeId);
  if (!recipe) {
    return { crafted: false, reason: 'Receita desconhecida.' };
  }

  const infiniteMaterials =
    environment !== undefined
      ? isCraftingInfiniteForEnvironment(environment)
      : inventory.environmentInfiniteCrafting;

  if (!infiniteMaterials && options?.enforceStationRequirement && !recipe.craftableByHand) {
    const hasStation = Boolean(options.availableStationTypes?.includes(recipe.stationType));
    if (!hasStation) {
      const stationDef = getCraftingStationDef(recipe.stationType);
      return {
        crafted: false,
        reason: `Requer aproximação da estação: ${stationDef.name}.`,
      };
    }
  }

  if (!canFitItemInBackpack(inventory, recipe.outputItemId, recipe.outputQuantity)) {
    return { crafted: false, reason: 'Mochila sem espaço para o item fabricado.' };
  }

  if (!infiniteMaterials) {
    for (const ing of recipe.ingredients) {
      if (countItemInInventory(inventory, ing.itemId) < ing.quantity) {
        const ingName = getItemDefinition(ing.itemId)?.name ?? ing.itemId;
        return { crafted: false, reason: `Materiais insuficientes: ${ingName}.` };
      }
    }
    for (const ing of recipe.ingredients) {
      consumeItemFromInventory(inventory, ing.itemId, ing.quantity);
    }
  }

  addItemToBackpack(inventory, recipe.outputItemId, recipe.outputQuantity);
  return {
    crafted: true,
    outputItemId: recipe.outputItemId,
    outputQuantity: recipe.outputQuantity,
  };
}

export function getUsedBackpackSlotCount(inventory: EquipmentInventoryState): number {
  let count = 0;
  for (let i = 0; i < inventory.backpackSlots.length; i++) {
    if (inventory.backpackSlots[i]) count++;
  }
  return count;
}

interface InventoryDerivedCache {
  statsVersion: number;
  stats?: EquippedStatSummary;
  armorVersion: number;
  armor?: CharacterArmorVisualState;
  hotbarVersion: number;
  hotbar?: HotbarSlotHudView[];
  snapshotVersion: number;
  snapshotStationsKey?: string;
  snapshot?: InventoryHudSnapshot;
}

const _inventoryDerivedCache = new WeakMap<EquipmentInventoryState, InventoryDerivedCache>();

function getDerivedCache(inventory: EquipmentInventoryState): InventoryDerivedCache {
  let entry = _inventoryDerivedCache.get(inventory);
  if (!entry) {
    entry = {
      statsVersion: -1,
      armorVersion: -1,
      hotbarVersion: -1,
      snapshotVersion: -1,
      snapshotStationsKey: '',
    };
    _inventoryDerivedCache.set(inventory, entry);
  }
  return entry;
}

export function computeEquippedStatSummary(
  inventory: EquipmentInventoryState,
): EquippedStatSummary {
  const cache = getDerivedCache(inventory);
  if (cache.stats && cache.statsVersion === inventory.version) {
    return cache.stats;
  }

  const totals: EquippedStatSummary = {
    attackBonus: 0,
    defenseBonus: 0,
    maxHpBonus: 0,
    critChanceBonus: 0,
    moveSpeedBonus: 0,
  };

  for (let i = 0; i < EQUIPMENT_SLOT_KEYS.length; i++) {
    const key = EQUIPMENT_SLOT_KEYS[i];
    if (key === 'mainHand') continue; // Main hand weapon stats come from WeaponDefinition directly
    const stack = inventory.equipmentSlots[key];
    if (!stack) continue;
    const def = getItemDefinition(stack.itemId);
    if (!def) continue;
    totals.attackBonus += def.stats.attackBonus ?? 0;
    totals.defenseBonus += def.stats.defenseBonus ?? 0;
    totals.maxHpBonus += def.stats.maxHpBonus ?? 0;
    totals.critChanceBonus += def.stats.critChanceBonus ?? 0;
    totals.moveSpeedBonus += def.stats.moveSpeedBonus ?? 0;
  }

  totals.defenseBonus = Math.min(0.65, Math.max(0, totals.defenseBonus));
  cache.stats = totals;
  cache.statsVersion = inventory.version;
  return totals;
}

export function buildCharacterArmorVisualState(
  inventory: EquipmentInventoryState,
): CharacterArmorVisualState {
  const cache = getDerivedCache(inventory);
  if (cache.armor && cache.armorVersion === inventory.version) {
    return cache.armor;
  }

  const offHandId = inventory.equipmentSlots.offHand?.itemId ?? null;
  const activeSlot = getEquippedItem(inventory);
  const visual: CharacterArmorVisualState = {
    hasHeadArmor: Boolean(inventory.equipmentSlots.head),
    hasChestArmor: Boolean(inventory.equipmentSlots.chest),
    hasGlovesArmor: Boolean(inventory.equipmentSlots.gloves),
    hasLegsArmor: Boolean(inventory.equipmentSlots.legs),
    hasBootsArmor: Boolean(inventory.equipmentSlots.boots),
    hasOffHandShield: offHandId === 'vanguard_buckler',
    hasOffHandQuiver: offHandId === 'hunter_quiver',
    equippedWeaponId:
      activeSlot?.weaponCategory === 'melee' || activeSlot?.weaponCategory === 'ranged'
        ? activeSlot.id
        : null,
  };
  cache.armor = visual;
  cache.armorVersion = inventory.version;
  return visual;
}

export function equippedItemHasSpecial(
  inventory: EquipmentInventoryState,
  key: SpecialAttackKey,
  unarmed?: UnarmedProgressionState,
): boolean {
  const item = getEquippedItem(inventory);
  if (!item) {
    return unarmed ? Boolean(getEquippedUnarmedSpecialForSlot(unarmed, key)) : false;
  }
  return item.specialAbilities.some((ab) => ab.key === key);
}

export function buildHotbarHudView(inventory: EquipmentInventoryState): HotbarSlotHudView[] {
  const cache = getDerivedCache(inventory);
  if (cache.hotbar && cache.hotbarVersion === inventory.version) {
    return cache.hotbar;
  }

  const view = inventory.slots.map((item, slotIndex) => {
    const st = inventory.hotbarStacks[slotIndex];
    const def = item ? getItemDefinition(item.id) : null;
    const maxDur = st?.maxDurability ?? def?.maxDurability;
    return {
      slotIndex,
      itemId: item?.id ?? null,
      itemName: item?.name ?? null,
      iconId: item?.iconId ?? null,
      kind: item?.kind ?? null,
      weaponCategory: item?.weaponCategory ?? null,
      quantity: st?.quantity ?? (item ? 1 : 0),
      durability: maxDur ? (st?.durability ?? maxDur) : undefined,
      maxDurability: maxDur,
    };
  });
  cache.hotbar = view;
  cache.hotbarVersion = inventory.version;
  return view;
}

/**
 * Projects the currently equipped item's special abilities combined with live per-weapon cooldowns
 * and active chargeable-skill preparation ratio into HUD view models.
 */
export function buildEquippedAbilitiesHudView(
  inventory: EquipmentInventoryState,
  specialState: SpecialAttackState,
  unarmed?: UnarmedProgressionState,
): EquippedAbilityHudView[] {
  const item = getEquippedItem(inventory);
  if (!item) {
    if (!unarmed) return [];
    const cooldownMap = specialState.cooldownsByWeapon.unarmed;
    const views: EquippedAbilityHudView[] = [];
    for (const key of ['z', 'x', 'c'] as const) {
      const tech = getEquippedUnarmedSpecialForSlot(unarmed, key);
      if (!tech || !tech.specialSpec) continue;
      const spec = tech.specialSpec;
      const rawRemaining = cooldownMap[key] ?? 0;
      const cooldownRemaining = Math.max(0, Number(rawRemaining.toFixed(1)));
      const maxCooldown = Math.max(0.1, spec.cooldown);
      const cooldownRatio = Math.min(1, Math.max(0, rawRemaining / maxCooldown));
      const activationCfg = getSpecialActivationConfig('unarmed', key, spec);
      const isThisCharging =
        specialState.isExecuting &&
        specialState.isCharging &&
        specialState.weaponSet === 'unarmed' &&
        specialState.activeKey === key;
      const isThisActive =
        specialState.isExecuting &&
        !specialState.isCharging &&
        specialState.weaponSet === 'unarmed' &&
        specialState.activeKey === key;

      views.push({
        id: spec.id,
        key,
        name: spec.name,
        iconId: spec.iconId,
        activationMode: activationCfg.activationMode,
        cooldownRemaining,
        maxCooldown,
        cooldownRatio,
        isReady: rawRemaining <= 0.04 && !isThisCharging,
        isActive: isThisActive,
        isCharging: isThisCharging,
        chargeRatio: isThisCharging ? specialState.chargeRatio : 0,
        isFullCharge: isThisCharging && specialState.isFullCharge,
      });
    }
    return views;
  }

  if (item.specialAbilities.length === 0) {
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
    const activationCfg = getSpecialActivationConfig(weaponSet, ability.key);
    const isThisCharging =
      specialState.isExecuting &&
      specialState.isCharging &&
      specialState.weaponSet === weaponSet &&
      specialState.activeKey === ability.key;
    const isThisActive =
      specialState.isExecuting &&
      !specialState.isCharging &&
      specialState.weaponSet === weaponSet &&
      specialState.activeKey === ability.key;

    return {
      id: ability.id,
      key: ability.key,
      name: ability.name,
      iconId: ability.iconId,
      activationMode: activationCfg.activationMode,
      cooldownRemaining,
      maxCooldown,
      cooldownRatio,
      isReady: rawRemaining <= 0.04 && !isThisCharging,
      isActive: isThisActive,
      isCharging: isThisCharging,
      chargeRatio: isThisCharging ? specialState.chargeRatio : 0,
      isFullCharge: isThisCharging && specialState.isFullCharge,
    };
  });
}

export function buildInventoryHudSnapshot(
  inventory: EquipmentInventoryState,
  nearbyStationTypes?: readonly CraftingStationType[],
): InventoryHudSnapshot {
  const stationsKey = nearbyStationTypes ? [...nearbyStationTypes].sort().join(',') : '__none__';
  const cache = getDerivedCache(inventory);
  if (
    cache.snapshot &&
    cache.snapshotVersion === inventory.version &&
    cache.snapshotStationsKey === stationsKey
  ) {
    return cache.snapshot;
  }

  const cloneStack = (s: InventoryStack | null) =>
    s
      ? {
          itemId: s.itemId,
          quantity: s.quantity,
          ...(s.maxDurability !== undefined
            ? {
                durability: s.durability ?? s.maxDurability,
                maxDurability: s.maxDurability,
              }
            : {}),
        }
      : null;

  const snap: InventoryHudSnapshot = {
    backpackSlots: inventory.backpackSlots.map(cloneStack),
    hotbarStacks: inventory.hotbarStacks.slice(0, VISIBLE_HOTBAR_SLOT_COUNT).map(cloneStack),
    equipmentSlots: {
      head: cloneStack(inventory.equipmentSlots.head),
      chest: cloneStack(inventory.equipmentSlots.chest),
      gloves: cloneStack(inventory.equipmentSlots.gloves),
      legs: cloneStack(inventory.equipmentSlots.legs),
      boots: cloneStack(inventory.equipmentSlots.boots),
      mainHand: cloneStack(inventory.equipmentSlots.mainHand),
      offHand: cloneStack(inventory.equipmentSlots.offHand),
      accessory1: cloneStack(inventory.equipmentSlots.accessory1),
      accessory2: cloneStack(inventory.equipmentSlots.accessory2),
    },
    usedBackpackSlots: getUsedBackpackSlotCount(inventory),
    backpackCapacity: BACKPACK_SLOT_COUNT,
    equippedStats: computeEquippedStatSummary(inventory),
    armorVisual: buildCharacterArmorVisualState(inventory),
    environmentInfiniteCrafting: inventory.environmentInfiniteCrafting,
    ...(nearbyStationTypes !== undefined ? { nearbyStationTypes: [...nearbyStationTypes] } : {}),
  };
  cache.snapshot = snap;
  cache.snapshotVersion = inventory.version;
  cache.snapshotStationsKey = stationsKey;
  return snap;
}

export interface SerializedPlayerInventory {
  hotbarIndex: number;
  hotbarStacks: (InventoryStack | null)[];
  backpackSlots: (InventoryStack | null)[];
  equipmentSlots: Record<EquipmentSlotKey, InventoryStack | null>;
}

export function sanitizeInventoryStack(raw: unknown): InventoryStack | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.itemId !== 'string' || r.itemId.length === 0) return null;
  const def = getItemDefinition(r.itemId);
  if (!def) return null;
  if (typeof r.quantity !== 'number' || !Number.isFinite(r.quantity)) return null;
  const maxStack = getMaxStackForItem(def.id);
  const qty = Math.floor(r.quantity);
  if (qty <= 0) return null;
  const clampedQty = Math.min(maxStack, qty);

  const out: InventoryStack = {
    itemId: def.id,
    quantity: clampedQty,
  };

  const hasSavedMaxDur =
    typeof r.maxDurability === 'number' && Number.isFinite(r.maxDurability) && r.maxDurability > 0;
  const resolvedMaxDur = hasSavedMaxDur
    ? Math.round(r.maxDurability as number)
    : def.maxDurability && def.maxDurability > 0
      ? def.maxDurability
      : undefined;

  if (resolvedMaxDur !== undefined) {
    const rawDur =
      typeof r.durability === 'number' && Number.isFinite(r.durability)
        ? Math.round(r.durability)
        : resolvedMaxDur;
    out.durability = Math.max(1, Math.min(resolvedMaxDur, rawDur));
    out.maxDurability = resolvedMaxDur;
  }

  return out;
}

export function serializePlayerInventory(
  inventory: EquipmentInventoryState,
): SerializedPlayerInventory {
  const hotbarStacks: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    OFFICIAL_HOTBAR_SLOT_COUNT,
  ).fill(null);
  for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) {
      hotbarStacks[i] = { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 };
      continue;
    }
    const st = inventory.hotbarStacks[i] ?? (inventory.slots[i] ? { itemId: inventory.slots[i]!.id, quantity: 1 } : null);
    hotbarStacks[i] = st ? cloneStack(st) : null;
  }

  const backpackSlots: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    BACKPACK_SLOT_COUNT,
  ).fill(null);
  for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
    backpackSlots[i] = cloneStack(inventory.backpackSlots[i] ?? null);
  }

  const equipmentSlots = createEmptyEquipmentRecord();
  for (let i = 0; i < EQUIPMENT_SLOT_KEYS.length; i++) {
    const key = EQUIPMENT_SLOT_KEYS[i];
    equipmentSlots[key] = cloneStack(inventory.equipmentSlots[key] ?? null);
  }

  return {
    hotbarIndex: clampOfficialHotbarIndex(inventory.selectedSlotIndex),
    hotbarStacks,
    backpackSlots,
    equipmentSlots,
  };
}

export function restorePlayerInventoryFromSerialized(
  inventory: EquipmentInventoryState,
  serialized: Partial<SerializedPlayerInventory> | null | undefined,
): void {
  if (!serialized || typeof serialized !== 'object') return;

  for (let i = 0; i < inventory.hotbarStacks.length; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) {
      inventory.hotbarStacks[i] = { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 };
      inventory.slots[i] = BUILDING_BENCH_ITEM;
    } else if (i < OFFICIAL_HOTBAR_SLOT_COUNT && Array.isArray(serialized.hotbarStacks)) {
      const clean = sanitizeInventoryStack(serialized.hotbarStacks[i]);
      inventory.hotbarStacks[i] = clean && clean.itemId !== BUILDING_BENCH_ITEM.id ? clean : null;
      syncHotbarMirrorFromStack(inventory, i);
    } else if (i >= OFFICIAL_HOTBAR_SLOT_COUNT) {
      inventory.hotbarStacks[i] = null;
      inventory.slots[i] = null;
    }
  }

  if (Array.isArray(serialized.backpackSlots)) {
    for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
      const clean = sanitizeInventoryStack(serialized.backpackSlots[i]);
      inventory.backpackSlots[i] = clean && clean.itemId !== BUILDING_BENCH_ITEM.id ? clean : null;
    }
  }

  if (serialized.equipmentSlots && typeof serialized.equipmentSlots === 'object') {
    for (let i = 0; i < EQUIPMENT_SLOT_KEYS.length; i++) {
      const key = EQUIPMENT_SLOT_KEYS[i];
      const clean = sanitizeInventoryStack(
        (serialized.equipmentSlots as Record<string, unknown>)[key],
      );
      inventory.equipmentSlots[key] =
        clean && isItemCompatibleWithEquipmentSlot(clean.itemId, key) ? clean : null;
    }
  }

  if (typeof serialized.hotbarIndex === 'number' && Number.isFinite(serialized.hotbarIndex)) {
    inventory.selectedSlotIndex = clampOfficialHotbarIndex(serialized.hotbarIndex);
  } else {
    inventory.selectedSlotIndex = clampOfficialHotbarIndex(inventory.selectedSlotIndex);
  }

  syncMainHandFromActiveHotbar(inventory);
  inventory.version++;
}

export function setInventorySlotDirect(
  inventory: EquipmentInventoryState,
  loc: InventorySlotLocation,
  stack: InventoryStack | null,
): void {
  if (loc.area === 'hotbar') {
    if (loc.index < 0 || loc.index >= OFFICIAL_HOTBAR_SLOT_COUNT) return;
    if (loc.index === BUILDING_BENCH_SLOT_INDEX) {
      inventory.hotbarStacks[BUILDING_BENCH_SLOT_INDEX] = {
        itemId: BUILDING_BENCH_ITEM.id,
        quantity: 1,
      };
      inventory.slots[BUILDING_BENCH_SLOT_INDEX] = BUILDING_BENCH_ITEM;
      return;
    }
    inventory.hotbarStacks[loc.index] = stack ? cloneStack(stack) : null;
    syncHotbarMirrorFromStack(inventory, loc.index);
    inventory.version++;
    return;
  }
  if (loc.area === 'backpack') {
    if (loc.index < 0 || loc.index >= BACKPACK_SLOT_COUNT) return;
    inventory.backpackSlots[loc.index] = stack ? cloneStack(stack) : null;
    inventory.version++;
    return;
  }
  inventory.equipmentSlots[loc.slotKey] = stack ? cloneStack(stack) : null;
  inventory.version++;
}


