import {
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_SLOT_INDEX,
  EquipmentInventoryState,
  getStackAtLocation,
  moveOrSwapInventorySlots,
  OFFICIAL_HOTBAR_SLOT_COUNT,
  sanitizeInventoryStack,
  setInventorySlotDirect,
  splitInventoryStack,
} from '../equipment/equipmentSystem';
import { getMaxStackForItem, InventoryStack } from '../inventory/itemRegistry';
import { WORLD_GEO_LAYOUT_VERSION, migrateLegacy16x9Coord } from './worldGeoMigration';
import { WorldPlayerStorageAdapter } from './worldPlayerPersistence';

export const WORLD_CHESTS_STORAGE_PREFIX = 'mythforge_world_chests_v1:';
export const WORLD_CHESTS_SAVE_VERSION = 1;
export const CHEST_SLOT_COUNT = 20;

export interface WorldChestRecord {
  id: string;
  seed: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  slots: (InventoryStack | null)[];
  createdAt: number;
  updatedAt: number;
}

export interface SavedWorldChestsCollection {
  version: typeof WORLD_CHESTS_SAVE_VERSION;
  geoLayoutVersion: number;
  seed: string;
  chests: WorldChestRecord[];
  savedAt: number;
}

export type ChestTransferLocation =
  | { area: 'chest'; index: number }
  | { area: 'backpack'; index: number }
  | { area: 'hotbar'; index: number };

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

export function getWorldChestsStorageKey(seed: string): string {
  return `${WORLD_CHESTS_STORAGE_PREFIX}${seed}`;
}

function cloneStack(stack: InventoryStack | null): InventoryStack | null {
  if (!stack || stack.quantity <= 0) return null;
  return {
    itemId: stack.itemId,
    quantity: stack.quantity,
    ...(stack.maxDurability !== undefined
      ? {
          durability: stack.durability ?? stack.maxDurability,
          maxDurability: stack.maxDurability,
        }
      : {}),
  };
}

function cloneChest(chest: WorldChestRecord): WorldChestRecord {
  const slots = new Array<InventoryStack | null>(CHEST_SLOT_COUNT).fill(null);
  for (let i = 0; i < CHEST_SLOT_COUNT; i++) {
    slots[i] = cloneStack(chest.slots[i] ?? null);
  }
  return {
    id: chest.id,
    seed: chest.seed,
    label: chest.label,
    x: Number(chest.x.toFixed(3)),
    y: Number(chest.y.toFixed(3)),
    z: Number(chest.z.toFixed(3)),
    yaw: Number(chest.yaw.toFixed(4)),
    slots,
    createdAt: chest.createdAt,
    updatedAt: chest.updatedAt,
  };
}

function sanitizeChestRecord(
  raw: unknown,
  expectedSeed: string,
  migrateGeo: boolean,
): WorldChestRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0) return null;
  if (typeof r.x !== 'number' || !Number.isFinite(r.x)) return null;
  if (typeof r.y !== 'number' || !Number.isFinite(r.y)) return null;
  if (typeof r.z !== 'number' || !Number.isFinite(r.z)) return null;

  let px = r.x;
  let pz = r.z;
  if (migrateGeo) {
    const shifted = migrateLegacy16x9Coord(px, pz);
    px = shifted.x;
    pz = shifted.z;
  }

  const slots = new Array<InventoryStack | null>(CHEST_SLOT_COUNT).fill(null);
  if (Array.isArray(r.slots)) {
    for (let i = 0; i < Math.min(CHEST_SLOT_COUNT, r.slots.length); i++) {
      const clean = sanitizeInventoryStack(r.slots[i]);
      if (clean && clean.itemId !== 'building_bench') {
        slots[i] = clean;
      }
    }
  }

  return {
    id: r.id,
    seed: expectedSeed,
    label: typeof r.label === 'string' && r.label.trim().length > 0 ? r.label : 'Baú de Armazenamento',
    x: Number(px.toFixed(3)),
    y: Number(r.y.toFixed(3)),
    z: Number(pz.toFixed(3)),
    yaw: typeof r.yaw === 'number' && Number.isFinite(r.yaw) ? Number(r.yaw.toFixed(4)) : 0,
    slots,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
  };
}

function canMergeStacks(a: InventoryStack, b: InventoryStack): boolean {
  const maxStack = getMaxStackForItem(a.itemId);
  return (
    maxStack > 1 &&
    a.itemId === b.itemId &&
    a.maxDurability === undefined &&
    b.maxDurability === undefined &&
    b.quantity < maxStack
  );
}

/**
 * Seed-scoped persistence & transactional slot management for player-built storage chests.
 */
export class OpenWorldChestStore {
  private seed: string;
  private storage: WorldPlayerStorageAdapter | null;
  private readonly chests = new Map<string, WorldChestRecord>();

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
    this.chests.clear();
    if (!storage || !seed) return;

    try {
      const rawText = storage.getItem(getWorldChestsStorageKey(seed));
      if (!rawText) return;
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object') return;
      const obj = parsed as Record<string, unknown>;
      if (obj.version !== WORLD_CHESTS_SAVE_VERSION || obj.seed !== seed) return;
      if (!Array.isArray(obj.chests)) return;

      const geoVer =
        typeof obj.geoLayoutVersion === 'number' && Number.isFinite(obj.geoLayoutVersion)
          ? obj.geoLayoutVersion
          : 1;
      const migrateGeo = geoVer < WORLD_GEO_LAYOUT_VERSION;

      for (let i = 0; i < obj.chests.length; i++) {
        const clean = sanitizeChestRecord(obj.chests[i], seed, migrateGeo);
        if (clean && !this.chests.has(clean.id)) {
          this.chests.set(clean.id, clean);
        }
      }
      if (migrateGeo && this.chests.size > 0) {
        this.save();
      }
    } catch {
      // Recover cleanly from corrupted chest storage
    }
  }

  public ensureChest(
    id: string,
    pos: { x: number; y: number; z: number },
    yaw = 0,
    label = 'Baú de Armazenamento',
  ): WorldChestRecord {
    const existing = this.chests.get(id);
    if (existing) {
      existing.x = Number(pos.x.toFixed(3));
      existing.y = Number(pos.y.toFixed(3));
      existing.z = Number(pos.z.toFixed(3));
      existing.yaw = Number(yaw.toFixed(4));
      return cloneChest(existing);
    }
    const now = Date.now();
    const record: WorldChestRecord = {
      id,
      seed: this.seed,
      label,
      x: Number(pos.x.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pos.z.toFixed(3)),
      yaw: Number(yaw.toFixed(4)),
      slots: new Array<InventoryStack | null>(CHEST_SLOT_COUNT).fill(null),
      createdAt: now,
      updatedAt: now,
    };
    this.chests.set(id, record);
    this.save();
    return cloneChest(record);
  }

  public getChest(id: string): WorldChestRecord | null {
    const found = this.chests.get(id);
    return found ? cloneChest(found) : null;
  }

  public getAll(): WorldChestRecord[] {
    return Array.from(this.chests.values()).map(cloneChest);
  }

  public moveOrSwapSlot(
    chestId: string,
    from: ChestTransferLocation,
    to: ChestTransferLocation,
    inventory: EquipmentInventoryState,
  ): { moved: boolean; reason?: string } {
    if (
      from.area === to.area &&
      from.index === to.index
    ) {
      return { moved: false, reason: 'Mesmo espaço.' };
    }

    if (from.area !== 'chest' && to.area !== 'chest') {
      return moveOrSwapInventorySlots(inventory, from, to);
    }

    const chest = this.chests.get(chestId);
    if (!chest) {
      return { moved: false, reason: 'Baú não encontrado.' };
    }

    if (
      (from.area === 'chest' && (from.index < 0 || from.index >= CHEST_SLOT_COUNT)) ||
      (to.area === 'chest' && (to.index < 0 || to.index >= CHEST_SLOT_COUNT))
    ) {
      return { moved: false, reason: 'Espaço do baú inválido.' };
    }
    if (
      (from.area === 'hotbar' &&
        (from.index < 0 ||
          from.index >= OFFICIAL_HOTBAR_SLOT_COUNT ||
          from.index === BUILDING_BENCH_SLOT_INDEX)) ||
      (to.area === 'hotbar' &&
        (to.index < 0 ||
          to.index >= OFFICIAL_HOTBAR_SLOT_COUNT ||
          to.index === BUILDING_BENCH_SLOT_INDEX))
    ) {
      return { moved: false, reason: 'O espaço 7 é reservado à Mesa de Construção.' };
    }
    if (
      (from.area === 'backpack' && (from.index < 0 || from.index >= BACKPACK_SLOT_COUNT)) ||
      (to.area === 'backpack' && (to.index < 0 || to.index >= BACKPACK_SLOT_COUNT))
    ) {
      return { moved: false, reason: 'Espaço da mochila inválido.' };
    }

    const readLoc = (loc: ChestTransferLocation): InventoryStack | null =>
      loc.area === 'chest'
        ? cloneStack(chest.slots[loc.index] ?? null)
        : cloneStack(getStackAtLocation(inventory, loc));

    const writeLoc = (loc: ChestTransferLocation, stack: InventoryStack | null): void => {
      if (loc.area === 'chest') {
        chest.slots[loc.index] = cloneStack(stack);
      } else {
        setInventorySlotDirect(inventory, loc, stack);
      }
    };

    const fromStack = readLoc(from);
    if (!fromStack) {
      return { moved: false, reason: 'Espaço de origem vazio.' };
    }
    if (fromStack.itemId === 'building_bench') {
      return { moved: false, reason: 'A Mesa de Construção não pode ser guardada no baú.' };
    }

    const toStack = readLoc(to);
    if (toStack && canMergeStacks(fromStack, toStack)) {
      const maxStack = getMaxStackForItem(toStack.itemId);
      const take = Math.min(fromStack.quantity, maxStack - toStack.quantity);
      writeLoc(to, { itemId: toStack.itemId, quantity: toStack.quantity + take });
      const rem = fromStack.quantity - take;
      writeLoc(from, rem > 0 ? { itemId: fromStack.itemId, quantity: rem } : null);
    } else {
      writeLoc(to, fromStack);
      writeLoc(from, toStack);
    }

    chest.updatedAt = Date.now();
    this.save();
    return { moved: true };
  }

  public quickTransfer(
    chestId: string,
    from: ChestTransferLocation,
    inventory: EquipmentInventoryState,
  ): { transferred: boolean; reason?: string } {
    const chest = this.chests.get(chestId);
    if (!chest) return { transferred: false, reason: 'Baú não encontrado.' };

    if (from.area === 'chest') {
      const stack = chest.slots[from.index];
      if (!stack) return { transferred: false, reason: 'Espaço vazio.' };
      const maxStack = getMaxStackForItem(stack.itemId);

      // 1. Merge into existing backpack stacks
      if (maxStack > 1) {
        for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
          const bp = inventory.backpackSlots[i];
          if (bp && bp.itemId === stack.itemId && bp.quantity < maxStack) {
            const res = this.moveOrSwapSlot(chestId, from, { area: 'backpack', index: i }, inventory);
            if (!chest.slots[from.index]) return { transferred: true };
            if (!res.moved) break;
          }
        }
      }
      // 2. Empty backpack slots
      for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
        if (!inventory.backpackSlots[i]) {
          const res = this.moveOrSwapSlot(chestId, from, { area: 'backpack', index: i }, inventory);
          if (res.moved) return { transferred: true };
        }
      }
      // 3. Hotbar merge/empty (0..5)
      if (maxStack > 1) {
        for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
          if (i === BUILDING_BENCH_SLOT_INDEX) continue;
          const hb = inventory.hotbarStacks[i];
          if (hb && hb.itemId === stack.itemId && hb.quantity < maxStack) {
            this.moveOrSwapSlot(chestId, from, { area: 'hotbar', index: i }, inventory);
            if (!chest.slots[from.index]) return { transferred: true };
          }
        }
      }
      for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
        if (i === BUILDING_BENCH_SLOT_INDEX) continue;
        if (!inventory.hotbarStacks[i]) {
          const res = this.moveOrSwapSlot(chestId, from, { area: 'hotbar', index: i }, inventory);
          if (res.moved) return { transferred: true };
        }
      }
      return { transferred: false, reason: 'Inventário cheio.' };
    }

    // From backpack or hotbar -> into chest
    if (from.area === 'hotbar' && from.index === BUILDING_BENCH_SLOT_INDEX) {
      return { transferred: false, reason: 'A Mesa de Construção permanece na barra rápida.' };
    }
    const source = getStackAtLocation(inventory, from);
    if (!source) return { transferred: false, reason: 'Espaço vazio.' };
    const maxStack = getMaxStackForItem(source.itemId);

    if (maxStack > 1) {
      for (let i = 0; i < CHEST_SLOT_COUNT; i++) {
        const cur = chest.slots[i];
        if (cur && cur.itemId === source.itemId && cur.quantity < maxStack) {
          this.moveOrSwapSlot(chestId, from, { area: 'chest', index: i }, inventory);
          const nowSource = getStackAtLocation(inventory, from);
          if (!nowSource) return { transferred: true };
        }
      }
    }
    for (let i = 0; i < CHEST_SLOT_COUNT; i++) {
      if (!chest.slots[i]) {
        const res = this.moveOrSwapSlot(chestId, from, { area: 'chest', index: i }, inventory);
        if (res.moved) return { transferred: true };
      }
    }
    return { transferred: false, reason: 'Baú cheio.' };
  }

  public splitStack(
    chestId: string,
    from: ChestTransferLocation,
    to: ChestTransferLocation | undefined,
    inventory: EquipmentInventoryState,
  ): { split: boolean; movedQuantity: number; reason?: string } {
    if (from.area !== 'chest' && (!to || to.area !== 'chest')) {
      return splitInventoryStack(inventory, from, to);
    }

    const chest = this.chests.get(chestId);
    if (!chest) return { split: false, movedQuantity: 0, reason: 'Baú não encontrado.' };

    if (from.area === 'chest') {
      const source = chest.slots[from.index];
      if (!source || source.quantity <= 1) {
        return { split: false, movedQuantity: 0, reason: 'A pilha precisa ter mais de 1 unidade.' };
      }
      const splitQty = Math.ceil(source.quantity / 2);
      const keepQty = source.quantity - splitQty;
      let targetIdx = to && to.area === 'chest' ? to.index : -1;
      if (targetIdx < 0) {
        targetIdx = chest.slots.findIndex((s, idx) => idx !== from.index && !s);
      }
      if (targetIdx < 0 || targetIdx >= CHEST_SLOT_COUNT || targetIdx === from.index) {
        return { split: false, movedQuantity: 0, reason: 'Sem espaço livre no baú.' };
      }
      const dest = chest.slots[targetIdx];
      const maxStack = getMaxStackForItem(source.itemId);
      if (!dest) {
        chest.slots[targetIdx] = { itemId: source.itemId, quantity: splitQty };
        chest.slots[from.index] = { itemId: source.itemId, quantity: keepQty };
        chest.updatedAt = Date.now();
        this.save();
        return { split: true, movedQuantity: splitQty };
      }
      if (dest.itemId === source.itemId && dest.quantity < maxStack) {
        const add = Math.min(splitQty, maxStack - dest.quantity);
        chest.slots[targetIdx] = { itemId: source.itemId, quantity: dest.quantity + add };
        chest.slots[from.index] = { itemId: source.itemId, quantity: source.quantity - add };
        chest.updatedAt = Date.now();
        this.save();
        return { split: true, movedQuantity: add };
      }
      return { split: false, movedQuantity: 0, reason: 'Destino incompatível para dividir pilha.' };
    }

    return { split: false, movedQuantity: 0, reason: 'Divisão inválida.' };
  }

  public removeChestAndExtractItems(chestId: string): InventoryStack[] {
    const chest = this.chests.get(chestId);
    if (!chest) return [];
    const extracted: InventoryStack[] = [];
    for (let i = 0; i < chest.slots.length; i++) {
      const s = cloneStack(chest.slots[i]);
      if (s) extracted.push(s);
    }
    this.chests.delete(chestId);
    this.save();
    return extracted;
  }

  public save(): boolean {
    if (!this.storage || !this.seed) return false;
    try {
      if (this.chests.size === 0) {
        this.storage.removeItem(getWorldChestsStorageKey(this.seed));
        return true;
      }
      const payload: SavedWorldChestsCollection = {
        version: WORLD_CHESTS_SAVE_VERSION,
        geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
        seed: this.seed,
        chests: Array.from(this.chests.values()).map(cloneChest),
        savedAt: Date.now(),
      };
      this.storage.setItem(getWorldChestsStorageKey(this.seed), JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public clearAll(): void {
    this.chests.clear();
    if (!this.storage || !this.seed) return;
    try {
      this.storage.removeItem(getWorldChestsStorageKey(this.seed));
    } catch {
      // Ignore storage errors
    }
  }
}
