import {
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  EquipmentInventoryState,
  OFFICIAL_HOTBAR_SLOT_COUNT,
  sanitizeInventoryStack,
  setInventorySlotDirect,
} from '../equipment/equipmentSystem';
import {
  EQUIPMENT_SLOT_KEYS,
  EquipmentSlotKey,
  getItemDefinition,
  getMaxStackForItem,
  InventoryStack,
  isItemCompatibleWithEquipmentSlot,
} from '../inventory/itemRegistry';
import { MIN_WORLD_Y, WORLD_HALF_SIZE } from './worldConfig';
import { migrateLegacy16x9Coord, WORLD_GEO_LAYOUT_VERSION } from './worldGeoMigration';
import { WorldPlayerStorageAdapter } from './worldPlayerPersistence';

export const WORLD_DEATH_PACKS_STORAGE_PREFIX = 'mythforge_world_death_packs_v1:';
export const WORLD_DEATH_PACKS_SAVE_VERSION = 1;

/**
 * Extensible set of item IDs that remain permanently bound to the player on death
 * (e.g. Slot 7 Mesa de Construção).
 */
export const NON_DROPPABLE_ITEM_IDS: ReadonlySet<string> = new Set([BUILDING_BENCH_ITEM.id]);

export function isItemDroppableOnDeath(itemId: string): boolean {
  return !NON_DROPPABLE_ITEM_IDS.has(itemId);
}

export interface DeathBackpackItemEntry {
  itemId: string;
  quantity: number;
  durability?: number;
  maxDurability?: number;
  sourceArea: 'backpack' | 'hotbar' | 'equipment';
  sourceSlotIndex?: number;
  sourceEquipmentKey?: EquipmentSlotKey;
}

export interface DeathBackpackRecord {
  id: string;
  seed: string;
  x: number;
  y: number;
  z: number;
  floatingOnWater?: boolean;
  createdAt: number;
  items: DeathBackpackItemEntry[];
}

export interface SavedDeathBackpackCollection {
  version: typeof WORLD_DEATH_PACKS_SAVE_VERSION;
  geoLayoutVersion: number;
  seed: string;
  nextSeq: number;
  packs: DeathBackpackRecord[];
  savedAt: number;
}

export interface CreateDeathBackpackResult {
  created: boolean;
  pack: DeathBackpackRecord | null;
  droppedEntryCount: number;
}

export interface RecoverDeathBackpackResult {
  recoveredAny: boolean;
  recoveredItemUnits: number;
  recoveredEntries: number;
  remainingEntries: number;
  emptied: boolean;
  partialBecauseFull: boolean;
}

export interface RecoverEntryFromPackResult {
  recoveredAny: boolean;
  recoveredItemUnits: number;
  remainingEntryQuantity: number;
  remainingEntries: number;
  emptied: boolean;
  partialBecauseFull: boolean;
  pack: DeathBackpackRecord | null;
}

function resolveDefaultStorage(): WorldPlayerStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getWorldDeathPacksStorageKey(seed: string): string {
  return `${WORLD_DEATH_PACKS_STORAGE_PREFIX}${seed}`;
}

function cloneEntry(entry: DeathBackpackItemEntry): DeathBackpackItemEntry {
  return {
    itemId: entry.itemId,
    quantity: entry.quantity,
    ...(entry.durability !== undefined ? { durability: entry.durability } : {}),
    ...(entry.maxDurability !== undefined ? { maxDurability: entry.maxDurability } : {}),
    sourceArea: entry.sourceArea,
    ...(entry.sourceSlotIndex !== undefined ? { sourceSlotIndex: entry.sourceSlotIndex } : {}),
    ...(entry.sourceEquipmentKey !== undefined
      ? { sourceEquipmentKey: entry.sourceEquipmentKey }
      : {}),
  };
}

function clonePack(pack: DeathBackpackRecord): DeathBackpackRecord {
  return {
    id: pack.id,
    seed: pack.seed,
    x: Number(pack.x.toFixed(3)),
    y: Number(pack.y.toFixed(3)),
    z: Number(pack.z.toFixed(3)),
    ...(pack.floatingOnWater ? { floatingOnWater: true } : {}),
    createdAt: pack.createdAt,
    items: pack.items.map(cloneEntry),
  };
}

function sanitizeDeathPackItem(raw: unknown): DeathBackpackItemEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const cleanStack = sanitizeInventoryStack(r);
  if (!cleanStack || !isItemDroppableOnDeath(cleanStack.itemId)) return null;

  const area =
    r.sourceArea === 'backpack' || r.sourceArea === 'hotbar' || r.sourceArea === 'equipment'
      ? r.sourceArea
      : 'backpack';
  const entry: DeathBackpackItemEntry = {
    itemId: cleanStack.itemId,
    quantity: cleanStack.quantity,
    ...(cleanStack.durability !== undefined ? { durability: cleanStack.durability } : {}),
    ...(cleanStack.maxDurability !== undefined ? { maxDurability: cleanStack.maxDurability } : {}),
    sourceArea: area,
  };
  if (
    typeof r.sourceSlotIndex === 'number' &&
    Number.isInteger(r.sourceSlotIndex) &&
    r.sourceSlotIndex >= 0
  ) {
    entry.sourceSlotIndex = r.sourceSlotIndex;
  }
  if (
    typeof r.sourceEquipmentKey === 'string' &&
    (EQUIPMENT_SLOT_KEYS as readonly string[]).includes(r.sourceEquipmentKey)
  ) {
    entry.sourceEquipmentKey = r.sourceEquipmentKey as EquipmentSlotKey;
  }
  return entry;
}

function sanitizeDeathPackRecord(
  raw: unknown,
  expectedSeed: string,
  migrateGeo: boolean,
): DeathBackpackRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0) return null;
  if (typeof r.x !== 'number' || !Number.isFinite(r.x)) return null;
  if (typeof r.y !== 'number' || !Number.isFinite(r.y)) return null;
  if (typeof r.z !== 'number' || !Number.isFinite(r.z)) return null;
  if (!Array.isArray(r.items)) return null;

  let px = r.x;
  let pz = r.z;
  if (migrateGeo) {
    const shifted = migrateLegacy16x9Coord(px, pz);
    px = shifted.x;
    pz = shifted.z;
  }

  const maxCoord = WORLD_HALF_SIZE - 4;
  if (Math.abs(px) > maxCoord || Math.abs(pz) > maxCoord) return null;
  if (r.y < MIN_WORLD_Y || r.y > 800) return null;

  const items: DeathBackpackItemEntry[] = [];
  for (let i = 0; i < r.items.length; i++) {
    const clean = sanitizeDeathPackItem(r.items[i]);
    if (clean) items.push(clean);
  }
  if (items.length === 0) return null;

  return {
    id: r.id,
    seed: expectedSeed,
    x: Number(px.toFixed(3)),
    y: Number(r.y.toFixed(3)),
    z: Number(pz.toFixed(3)),
    ...(r.floatingOnWater ? { floatingOnWater: true } : {}),
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    items,
  };
}

/**
 * Computes a safe, reachable world coordinate for dropping a death backpack
 * (floating on the surface when dying in water, or resting on walkable ground).
 */
export function resolveSafeDeathBackpackPosition(
  rawPos: { x: number; y: number; z: number },
  sampleGroundY: (x: number, z: number, refY: number) => number,
  sampleWater?: (x: number, z: number) => { hasWater: boolean; surfaceY: number; bedY: number },
): { x: number; y: number; z: number; floatingOnWater: boolean } {
  const maxCoord = WORLD_HALF_SIZE - 12;
  const x = Math.max(-maxCoord, Math.min(maxCoord, Number.isFinite(rawPos.x) ? rawPos.x : 0));
  const z = Math.max(-maxCoord, Math.min(maxCoord, Number.isFinite(rawPos.z) ? rawPos.z : 0));
  const water = sampleWater ? sampleWater(x, z) : null;
  if (water && water.hasWater && water.surfaceY - water.bedY >= 0.75) {
    return {
      x: Number(x.toFixed(3)),
      y: Number((water.surfaceY - 0.05).toFixed(3)),
      z: Number(z.toFixed(3)),
      floatingOnWater: true,
    };
  }
  const refY = Number.isFinite(rawPos.y) ? rawPos.y + 1.5 : 40;
  const groundY = sampleGroundY(x, z, refY);
  const safeY = Number.isFinite(groundY)
    ? Math.max(MIN_WORLD_Y + 2, groundY)
    : Math.max(MIN_WORLD_Y + 2, Number.isFinite(rawPos.y) ? rawPos.y : 10);
  return {
    x: Number(x.toFixed(3)),
    y: Number(safeY.toFixed(3)),
    z: Number(z.toFixed(3)),
    floatingOnWater: false,
  };
}

/**
 * Transfers all droppable items from backpack, hotbar slots 0..5, and equipment slots
 * into a list of DeathBackpackItemEntry records while preserving Slot 7 (building_bench)
 * and avoiding duplication of mainHand weapons already mirrored in hotbar.
 */
export function extractDroppableItemsOnDeath(
  inventory: EquipmentInventoryState,
): DeathBackpackItemEntry[] {
  const entries: DeathBackpackItemEntry[] = [];
  const hotbarWeaponCounts = new Map<string, number>();

  const officialCount = Math.min(OFFICIAL_HOTBAR_SLOT_COUNT, inventory.hotbarStacks.length);
  for (let i = 0; i < officialCount; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) continue;
    const st = inventory.hotbarStacks[i];
    if (!st || st.quantity <= 0) continue;
    if (!isItemDroppableOnDeath(st.itemId)) continue;
    entries.push({
      itemId: st.itemId,
      quantity: st.quantity,
      ...(st.durability !== undefined ? { durability: st.durability } : {}),
      ...(st.maxDurability !== undefined ? { maxDurability: st.maxDurability } : {}),
      sourceArea: 'hotbar',
      sourceSlotIndex: i,
    });
    const def = getItemDefinition(st.itemId);
    if (def && (def.weaponCategory === 'melee' || def.weaponCategory === 'ranged')) {
      hotbarWeaponCounts.set(st.itemId, (hotbarWeaponCounts.get(st.itemId) ?? 0) + 1);
    }
    setInventorySlotDirect(inventory, { area: 'hotbar', index: i }, null);
  }

  for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
    const st = inventory.backpackSlots[i];
    if (!st || st.quantity <= 0) continue;
    if (!isItemDroppableOnDeath(st.itemId)) continue;
    entries.push({
      itemId: st.itemId,
      quantity: st.quantity,
      ...(st.durability !== undefined ? { durability: st.durability } : {}),
      ...(st.maxDurability !== undefined ? { maxDurability: st.maxDurability } : {}),
      sourceArea: 'backpack',
      sourceSlotIndex: i,
    });
    setInventorySlotDirect(inventory, { area: 'backpack', index: i }, null);
  }

  for (let i = 0; i < EQUIPMENT_SLOT_KEYS.length; i++) {
    const key = EQUIPMENT_SLOT_KEYS[i];
    const st = inventory.equipmentSlots[key];
    if (!st || st.quantity <= 0) continue;
    if (!isItemDroppableOnDeath(st.itemId)) continue;
    // mainHand mirrors the active weapon in hotbarStacks; do not duplicate if already collected from hotbar
    if (key === 'mainHand' && (hotbarWeaponCounts.get(st.itemId) ?? 0) > 0) {
      setInventorySlotDirect(inventory, { area: 'equipment', slotKey: 'mainHand' }, null);
      continue;
    }
    entries.push({
      itemId: st.itemId,
      quantity: st.quantity,
      ...(st.durability !== undefined ? { durability: st.durability } : {}),
      ...(st.maxDurability !== undefined ? { maxDurability: st.maxDurability } : {}),
      sourceArea: 'equipment',
      sourceEquipmentKey: key,
    });
    setInventorySlotDirect(inventory, { area: 'equipment', slotKey: key }, null);
  }

  // Ensure Slot 7 (building_bench) stays intact
  setInventorySlotDirect(
    inventory,
    { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
    { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 },
  );

  return entries;
}

function toInventoryStack(entry: DeathBackpackItemEntry, qty: number): InventoryStack {
  return {
    itemId: entry.itemId,
    quantity: qty,
    ...(entry.durability !== undefined ? { durability: entry.durability } : {}),
    ...(entry.maxDurability !== undefined ? { maxDurability: entry.maxDurability } : {}),
  };
}

function insertStackPreservingProperties(
  inventory: EquipmentInventoryState,
  entry: DeathBackpackItemEntry,
): number {
  const def = getItemDefinition(entry.itemId);
  if (!def || entry.quantity <= 0) return 0;

  const maxStack = getMaxStackForItem(def.id);
  let remaining = entry.quantity;

  // 1. Re-equip directly if it came from an empty compatible equipment slot
  if (
    entry.sourceArea === 'equipment' &&
    entry.sourceEquipmentKey &&
    !inventory.equipmentSlots[entry.sourceEquipmentKey] &&
    isItemCompatibleWithEquipmentSlot(def.id, entry.sourceEquipmentKey)
  ) {
    setInventorySlotDirect(
      inventory,
      { area: 'equipment', slotKey: entry.sourceEquipmentKey },
      toInventoryStack(entry, 1),
    );
    if (entry.sourceEquipmentKey === 'mainHand') {
      // Also try placing mainHand weapon into an empty non-locked hotbar slot if possible
      for (let h = 0; h < OFFICIAL_HOTBAR_SLOT_COUNT; h++) {
        if (h === BUILDING_BENCH_SLOT_INDEX) continue;
        if (!inventory.hotbarStacks[h]) {
          setInventorySlotDirect(
            inventory,
            { area: 'hotbar', index: h },
            toInventoryStack(entry, 1),
          );
          break;
        }
      }
    }
    return 1;
  }

  // 2. If it came from a non-locked hotbar slot 0..5, restore into that slot if empty or mergeable
  if (
    entry.sourceArea === 'hotbar' &&
    entry.sourceSlotIndex !== undefined &&
    entry.sourceSlotIndex >= 0 &&
    entry.sourceSlotIndex < OFFICIAL_HOTBAR_SLOT_COUNT &&
    entry.sourceSlotIndex !== BUILDING_BENCH_SLOT_INDEX
  ) {
    const target = inventory.hotbarStacks[entry.sourceSlotIndex];
    if (!target) {
      const put = Math.min(remaining, maxStack);
      setInventorySlotDirect(
        inventory,
        { area: 'hotbar', index: entry.sourceSlotIndex },
        toInventoryStack(entry, put),
      );
      if (
        entry.sourceSlotIndex === inventory.selectedSlotIndex &&
        (def.weaponCategory === 'melee' || def.weaponCategory === 'ranged') &&
        !inventory.equipmentSlots.mainHand
      ) {
        setInventorySlotDirect(
          inventory,
          { area: 'equipment', slotKey: 'mainHand' },
          toInventoryStack(entry, 1),
        );
      }
      remaining -= put;
    } else if (maxStack > 1 && target.itemId === def.id && target.quantity < maxStack) {
      const add = Math.min(remaining, maxStack - target.quantity);
      target.quantity += add;
      inventory.version++;
      remaining -= add;
    }
  }

  // 3. If it came from a specific empty backpack slot, restore directly there first
  if (
    remaining > 0 &&
    entry.sourceArea === 'backpack' &&
    entry.sourceSlotIndex !== undefined &&
    entry.sourceSlotIndex >= 0 &&
    entry.sourceSlotIndex < BACKPACK_SLOT_COUNT &&
    !inventory.backpackSlots[entry.sourceSlotIndex]
  ) {
    const put = Math.min(remaining, maxStack);
    setInventorySlotDirect(
      inventory,
      { area: 'backpack', index: entry.sourceSlotIndex },
      toInventoryStack(entry, put),
    );
    remaining -= put;
  }

  // 4. Merge into existing compatible backpack stacks (if stackable without custom durability)
  if (remaining > 0 && maxStack > 1) {
    for (let i = 0; i < BACKPACK_SLOT_COUNT && remaining > 0; i++) {
      const slot = inventory.backpackSlots[i];
      if (slot && slot.itemId === def.id && slot.quantity < maxStack) {
        const take = Math.min(remaining, maxStack - slot.quantity);
        slot.quantity += take;
        remaining -= take;
        inventory.version++;
      }
    }
  }

  // 5. Fill any empty backpack slots preserving exact durability
  for (let i = 0; i < BACKPACK_SLOT_COUNT && remaining > 0; i++) {
    if (!inventory.backpackSlots[i]) {
      const put = Math.min(remaining, maxStack);
      setInventorySlotDirect(
        inventory,
        { area: 'backpack', index: i },
        toInventoryStack(entry, put),
      );
      remaining -= put;
    }
  }

  // 6. If item originally belonged in hotbar and backpack is full, merge/place into other free hotbar 0..5
  if (remaining > 0 && entry.sourceArea === 'hotbar') {
    if (maxStack > 1) {
      for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT && remaining > 0; i++) {
        if (i === BUILDING_BENCH_SLOT_INDEX) continue;
        const slot = inventory.hotbarStacks[i];
        if (slot && slot.itemId === def.id && slot.quantity < maxStack) {
          const take = Math.min(remaining, maxStack - slot.quantity);
          slot.quantity += take;
          remaining -= take;
          inventory.version++;
        }
      }
    }
    for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT && remaining > 0; i++) {
      if (i === BUILDING_BENCH_SLOT_INDEX) continue;
      if (!inventory.hotbarStacks[i]) {
        const put = Math.min(remaining, maxStack);
        setInventorySlotDirect(
          inventory,
          { area: 'hotbar', index: i },
          toInventoryStack(entry, put),
        );
        remaining -= put;
      }
    }
  }

  return entry.quantity - remaining;
}

/**
 * Persists and manages recoverable death backpacks per world seed.
 */
export class DeathBackpackStore {
  private seed: string;
  private storage: WorldPlayerStorageAdapter | null;
  private nextSeq = 1;
  private readonly packs: DeathBackpackRecord[] = [];
  private readonly recoveringIds = new Set<string>();

  constructor(
    seed: string,
    storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  ) {
    this.seed = seed;
    this.storage = storage;
    this.reload(seed, storage);
  }

  public reload(
    seed: string,
    storage: WorldPlayerStorageAdapter | null = this.storage,
  ): void {
    this.seed = seed;
    this.storage = storage;
    this.packs.length = 0;
    this.recoveringIds.clear();
    this.nextSeq = 1;
    if (!storage || !seed) return;

    try {
      const rawText = storage.getItem(getWorldDeathPacksStorageKey(seed));
      if (!rawText) return;
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object') return;
      const obj = parsed as Record<string, unknown>;
      if (obj.version !== WORLD_DEATH_PACKS_SAVE_VERSION || obj.seed !== seed) return;
      if (!Array.isArray(obj.packs)) return;

      const geoVer =
        typeof obj.geoLayoutVersion === 'number' && Number.isFinite(obj.geoLayoutVersion)
          ? obj.geoLayoutVersion
          : 1;
      const migrateGeo = geoVer < WORLD_GEO_LAYOUT_VERSION;

      if (typeof obj.nextSeq === 'number' && Number.isInteger(obj.nextSeq) && obj.nextSeq > 1) {
        this.nextSeq = obj.nextSeq;
      }
      const seen = new Set<string>();
      for (let i = 0; i < obj.packs.length; i++) {
        const clean = sanitizeDeathPackRecord(obj.packs[i], seed, migrateGeo);
        if (clean && !seen.has(clean.id)) {
          seen.add(clean.id);
          this.packs.push(clean);
        }
      }
      if (migrateGeo && this.packs.length > 0) {
        this.save();
      }
    } catch {
      // Recover gracefully from corrupted storage without crashing
    }
  }

  public getPacks(): readonly DeathBackpackRecord[] {
    return this.packs;
  }

  public getPackById(id: string): DeathBackpackRecord | null {
    const found = this.packs.find((p) => p.id === id);
    return found ? clonePack(found) : null;
  }

  public createFromPlayerDeath(
    inventory: EquipmentInventoryState,
    position: { x: number; y: number; z: number; floatingOnWater?: boolean },
  ): CreateDeathBackpackResult {
    const entries = extractDroppableItemsOnDeath(inventory);
    if (entries.length === 0) {
      return { created: false, pack: null, droppedEntryCount: 0 };
    }

    const pack: DeathBackpackRecord = {
      id: `deathpack_${this.nextSeq++}_${Date.now()}`,
      seed: this.seed,
      x: Number(position.x.toFixed(3)),
      y: Number(position.y.toFixed(3)),
      z: Number(position.z.toFixed(3)),
      ...(position.floatingOnWater ? { floatingOnWater: true } : {}),
      createdAt: Date.now(),
      items: entries,
    };
    this.packs.push(pack);
    this.save();
    return {
      created: true,
      pack: clonePack(pack),
      droppedEntryCount: entries.length,
    };
  }

  public recoverPackIntoInventory(
    packId: string,
    inventory: EquipmentInventoryState,
  ): RecoverDeathBackpackResult {
    if (this.recoveringIds.has(packId)) {
      return {
        recoveredAny: false,
        recoveredItemUnits: 0,
        recoveredEntries: 0,
        remainingEntries: 0,
        emptied: false,
        partialBecauseFull: false,
      };
    }

    const idx = this.packs.findIndex((p) => p.id === packId);
    if (idx < 0) {
      return {
        recoveredAny: false,
        recoveredItemUnits: 0,
        recoveredEntries: 0,
        remainingEntries: 0,
        emptied: false,
        partialBecauseFull: false,
      };
    }

    this.recoveringIds.add(packId);
    try {
      const pack = this.packs[idx];
      let recoveredUnits = 0;
      let recoveredEntries = 0;
      const remainingItems: DeathBackpackItemEntry[] = [];

      for (let i = 0; i < pack.items.length; i++) {
        const entry = pack.items[i];
        const taken = insertStackPreservingProperties(inventory, entry);
        recoveredUnits += taken;
        if (taken >= entry.quantity) {
          recoveredEntries++;
        } else {
          remainingItems.push({
            ...entry,
            quantity: entry.quantity - taken,
          });
        }
      }

      // Guarantee Slot 7 building bench remains intact
      setInventorySlotDirect(
        inventory,
        { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
        { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 },
      );

      let emptied = false;
      if (remainingItems.length === 0) {
        this.packs.splice(idx, 1);
        emptied = true;
      } else {
        pack.items = remainingItems;
      }

      this.save();
      return {
        recoveredAny: recoveredUnits > 0,
        recoveredItemUnits: recoveredUnits,
        recoveredEntries,
        remainingEntries: remainingItems.length,
        emptied,
        partialBecauseFull: remainingItems.length > 0,
      };
    } finally {
      this.recoveringIds.delete(packId);
    }
  }

  public recoverEntryFromPack(
    packId: string,
    entryIndex: number,
    inventory: EquipmentInventoryState,
    maxQuantity?: number,
  ): RecoverEntryFromPackResult {
    if (this.recoveringIds.has(packId)) {
      return {
        recoveredAny: false,
        recoveredItemUnits: 0,
        remainingEntryQuantity: 0,
        remainingEntries: 0,
        emptied: false,
        partialBecauseFull: false,
        pack: this.getPackById(packId),
      };
    }

    const idx = this.packs.findIndex((p) => p.id === packId);
    if (idx < 0) {
      return {
        recoveredAny: false,
        recoveredItemUnits: 0,
        remainingEntryQuantity: 0,
        remainingEntries: 0,
        emptied: false,
        partialBecauseFull: false,
        pack: null,
      };
    }

    this.recoveringIds.add(packId);
    try {
      const pack = this.packs[idx];
      const entry = pack.items[entryIndex];
      if (!entry || entry.quantity <= 0) {
        return {
          recoveredAny: false,
          recoveredItemUnits: 0,
          remainingEntryQuantity: 0,
          remainingEntries: pack.items.length,
          emptied: false,
          partialBecauseFull: false,
          pack: clonePack(pack),
        };
      }

      const wantQty =
        maxQuantity !== undefined && Number.isFinite(maxQuantity)
          ? Math.max(1, Math.min(entry.quantity, Math.floor(maxQuantity)))
          : entry.quantity;

      const taken = insertStackPreservingProperties(inventory, {
        ...entry,
        quantity: wantQty,
      });

      const nextEntryQty = entry.quantity - taken;
      if (nextEntryQty <= 0) {
        pack.items.splice(entryIndex, 1);
      } else {
        pack.items[entryIndex] = {
          ...entry,
          quantity: nextEntryQty,
        };
      }

      setInventorySlotDirect(
        inventory,
        { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
        { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 },
      );

      let emptied = false;
      let updatedPack: DeathBackpackRecord | null = null;
      if (pack.items.length === 0) {
        this.packs.splice(idx, 1);
        emptied = true;
      } else {
        updatedPack = clonePack(pack);
      }

      this.save();
      return {
        recoveredAny: taken > 0,
        recoveredItemUnits: taken,
        remainingEntryQuantity: Math.max(0, nextEntryQty),
        remainingEntries: updatedPack ? updatedPack.items.length : 0,
        emptied,
        partialBecauseFull: taken < wantQty,
        pack: updatedPack,
      };
    } finally {
      this.recoveringIds.delete(packId);
    }
  }

  public createOverflowDrop(
    items: readonly InventoryStack[],
    position: { x: number; y: number; z: number; floatingOnWater?: boolean },
  ): CreateDeathBackpackResult {
    const entries: DeathBackpackItemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const st = items[i];
      if (!st || st.quantity <= 0 || !isItemDroppableOnDeath(st.itemId)) continue;
      entries.push({
        itemId: st.itemId,
        quantity: st.quantity,
        ...(st.durability !== undefined ? { durability: st.durability } : {}),
        ...(st.maxDurability !== undefined ? { maxDurability: st.maxDurability } : {}),
        sourceArea: 'backpack',
      });
    }
    if (entries.length === 0) {
      return { created: false, pack: null, droppedEntryCount: 0 };
    }
    const pack: DeathBackpackRecord = {
      id: `deathpack_${this.nextSeq++}_${Date.now()}`,
      seed: this.seed,
      x: Number(position.x.toFixed(3)),
      y: Number(position.y.toFixed(3)),
      z: Number(position.z.toFixed(3)),
      ...(position.floatingOnWater ? { floatingOnWater: true } : {}),
      createdAt: Date.now(),
      items: entries,
    };
    this.packs.push(pack);
    this.save();
    return {
      created: true,
      pack: clonePack(pack),
      droppedEntryCount: entries.length,
    };
  }

  public save(): boolean {
    if (!this.storage || !this.seed) return false;
    try {
      if (this.packs.length === 0) {
        this.storage.removeItem(getWorldDeathPacksStorageKey(this.seed));
        return true;
      }
      const payload: SavedDeathBackpackCollection = {
        version: WORLD_DEATH_PACKS_SAVE_VERSION,
        geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
        seed: this.seed,
        nextSeq: this.nextSeq,
        packs: this.packs.map(clonePack),
        savedAt: Date.now(),
      };
      this.storage.setItem(getWorldDeathPacksStorageKey(this.seed), JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public clearAll(): void {
    this.packs.length = 0;
    this.recoveringIds.clear();
    if (!this.storage || !this.seed) return;
    try {
      this.storage.removeItem(getWorldDeathPacksStorageKey(this.seed));
    } catch {
      // Ignore storage removal errors
    }
  }
}
