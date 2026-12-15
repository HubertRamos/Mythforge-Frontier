import {
  consumeItemFromInventory,
  countItemInInventory,
  EquipmentInventoryState,
} from '../equipment/equipmentSystem';
import { ITEM_REGISTRY } from '../inventory/itemRegistry';
import { WorldPlayerStorageAdapter } from './worldPlayerPersistence';

export const WORLD_CAMPFIRES_STORAGE_PREFIX = 'mythforge_world_campfires_v1:';
export const WORLD_CAMPFIRES_SAVE_VERSION = 1;
export const DEFAULT_STARTER_CAMPFIRE_EMBERS_SEC = 120;
export const COOKING_FUEL_COST_SECONDS = 8;

export const CAMPFIRE_FUEL_SECONDS: Record<string, number> = {
  wood_twigs: 12,
  tree_bark: 15,
  wood_timber: 30,
  coal: 60,
};

export const CAMPFIRE_VALID_FUEL_IDS: readonly string[] = [
  'wood_twigs',
  'tree_bark',
  'wood_timber',
  'coal',
];

export interface CampfireRecord {
  id: string;
  fuelSecondsRemaining: number;
  maxFuelSeconds: number;
  lastFuelItemId: string | null;
  lit: boolean;
  updatedAt: number;
}

export interface SavedCampfiresCollection {
  version: typeof WORLD_CAMPFIRES_SAVE_VERSION;
  seed: string;
  campfires: CampfireRecord[];
  savedAt: number;
}

export interface CampfireHudSnapshot {
  stationId: string;
  lit: boolean;
  fuelSecondsRemaining: number;
  maxFuelSeconds: number;
  validFuels: {
    itemId: string;
    name: string;
    burnSeconds: number;
    ownedCount: number;
  }[];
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

export function getWorldCampfiresStorageKey(seed: string): string {
  return `${WORLD_CAMPFIRES_STORAGE_PREFIX}${seed}`;
}

function cloneRecord(rec: CampfireRecord): CampfireRecord {
  return {
    id: rec.id,
    fuelSecondsRemaining: Number(Math.max(0, rec.fuelSecondsRemaining).toFixed(2)),
    maxFuelSeconds: rec.maxFuelSeconds,
    lastFuelItemId: rec.lastFuelItemId,
    lit: rec.fuelSecondsRemaining > 0.05,
    updatedAt: rec.updatedAt,
  };
}

/**
 * Seed-scoped persistence and burn timer simulation for functional campfires (starter + player-built).
 */
export class CampfireStore {
  private seed: string;
  private storage: WorldPlayerStorageAdapter | null;
  private readonly records = new Map<string, CampfireRecord>();
  private tickSaveAccumulator = 0;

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
    this.records.clear();
    this.tickSaveAccumulator = 0;
    if (!storage || !seed) return;

    try {
      const rawText = storage.getItem(getWorldCampfiresStorageKey(seed));
      if (!rawText) return;
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object') return;
      const obj = parsed as Record<string, unknown>;
      if (obj.version !== WORLD_CAMPFIRES_SAVE_VERSION || obj.seed !== seed) return;
      if (!Array.isArray(obj.campfires)) return;

      for (let i = 0; i < obj.campfires.length; i++) {
        const raw = obj.campfires[i];
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        if (typeof r.id !== 'string' || r.id.length === 0) continue;
        const fuel =
          typeof r.fuelSecondsRemaining === 'number' && Number.isFinite(r.fuelSecondsRemaining)
            ? Math.max(0, r.fuelSecondsRemaining)
            : 0;
        const maxFuel =
          typeof r.maxFuelSeconds === 'number' && Number.isFinite(r.maxFuelSeconds) && r.maxFuelSeconds > 0
            ? r.maxFuelSeconds
            : 180;
        this.records.set(r.id, {
          id: r.id,
          fuelSecondsRemaining: fuel,
          maxFuelSeconds: maxFuel,
          lastFuelItemId: typeof r.lastFuelItemId === 'string' ? r.lastFuelItemId : null,
          lit: fuel > 0.05,
          updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
        });
      }
    } catch {
      // Recover gracefully from corrupted storage
    }
  }

  public ensureCampfire(id: string, initialFuelSeconds = 0): CampfireRecord {
    const existing = this.records.get(id);
    if (existing) {
      return cloneRecord(existing);
    }
    const fuel = Math.max(0, initialFuelSeconds);
    const rec: CampfireRecord = {
      id,
      fuelSecondsRemaining: fuel,
      maxFuelSeconds: Math.max(180, fuel),
      lastFuelItemId: null,
      lit: fuel > 0.05,
      updatedAt: Date.now(),
    };
    this.records.set(id, rec);
    this.save();
    return cloneRecord(rec);
  }

  public getState(id: string): CampfireRecord | null {
    const rec = this.records.get(id);
    return rec ? cloneRecord(rec) : null;
  }

  public isLit(id: string): boolean {
    const rec = this.records.get(id);
    return Boolean(rec && rec.fuelSecondsRemaining > 0.05);
  }

  public canCook(id: string): boolean {
    return this.isLit(id);
  }

  public addFuel(
    id: string,
    inventory: EquipmentInventoryState,
    preferredItemId?: string,
    infiniteResources = false,
  ): { added: boolean; itemId?: string; itemName?: string; addedSeconds?: number; reason?: string } {
    const rec = this.records.get(id) ?? this.ensureCampfire(id, 0);
    const stored = this.records.get(id)!;

    let chosenId: string | null = null;
    if (preferredItemId) {
      if (!Object.prototype.hasOwnProperty.call(CAMPFIRE_FUEL_SECONDS, preferredItemId)) {
        return { added: false, reason: 'Item não serve como combustível para fogueira.' };
      }
      if (!infiniteResources && countItemInInventory(inventory, preferredItemId) <= 0) {
        const label = ITEM_REGISTRY[preferredItemId]?.name ?? preferredItemId;
        return { added: false, reason: `Você não possui ${label}.` };
      }
      chosenId = preferredItemId;
    } else {
      for (let i = 0; i < CAMPFIRE_VALID_FUEL_IDS.length; i++) {
        const fid = CAMPFIRE_VALID_FUEL_IDS[i];
        if (infiniteResources || countItemInInventory(inventory, fid) > 0) {
          chosenId = fid;
          break;
        }
      }
      if (!chosenId) {
        return {
          added: false,
          reason: 'Nenhum combustível disponível (Graveto, Casca, Madeira ou Carvão).',
        };
      }
    }

    if (!infiniteResources && !consumeItemFromInventory(inventory, chosenId, 1)) {
      return { added: false, reason: 'Combustível insuficiente no inventário.' };
    }

    const addedSeconds = CAMPFIRE_FUEL_SECONDS[chosenId] ?? 15;
    stored.maxFuelSeconds = Math.max(stored.maxFuelSeconds, 180);
    stored.fuelSecondsRemaining = Math.min(
      stored.maxFuelSeconds,
      rec.fuelSecondsRemaining + addedSeconds,
    );
    stored.lastFuelItemId = chosenId;
    stored.lit = stored.fuelSecondsRemaining > 0.05;
    stored.updatedAt = Date.now();
    this.save();

    return {
      added: true,
      itemId: chosenId,
      itemName: ITEM_REGISTRY[chosenId]?.name ?? chosenId,
      addedSeconds,
    };
  }

  public consumeBurnForCooking(id: string, seconds = COOKING_FUEL_COST_SECONDS): boolean {
    const rec = this.records.get(id);
    if (!rec || rec.fuelSecondsRemaining <= 0.05) {
      return false;
    }
    rec.fuelSecondsRemaining = Math.max(0, rec.fuelSecondsRemaining - Math.max(0, seconds));
    rec.lit = rec.fuelSecondsRemaining > 0.05;
    rec.updatedAt = Date.now();
    this.save();
    return true;
  }

  public tick(dt: number): void {
    if (dt <= 0) return;
    let anyChanged = false;
    let extinguishedNow = false;
    for (const rec of this.records.values()) {
      if (rec.fuelSecondsRemaining <= 0) continue;
      rec.fuelSecondsRemaining = Math.max(0, rec.fuelSecondsRemaining - dt);
      const nextLit = rec.fuelSecondsRemaining > 0.05;
      if (rec.lit && !nextLit) {
        extinguishedNow = true;
      }
      rec.lit = nextLit;
      anyChanged = true;
    }
    if (!anyChanged) return;
    this.tickSaveAccumulator += dt;
    if (extinguishedNow || this.tickSaveAccumulator >= 3.0) {
      this.tickSaveAccumulator = 0;
      this.save();
    }
  }

  public buildHudSnapshot(
    stationId: string,
    inventory: EquipmentInventoryState,
  ): CampfireHudSnapshot {
    const rec = this.records.get(stationId);
    return {
      stationId,
      lit: Boolean(rec && rec.fuelSecondsRemaining > 0.05),
      fuelSecondsRemaining: rec ? Math.max(0, Math.round(rec.fuelSecondsRemaining)) : 0,
      maxFuelSeconds: rec?.maxFuelSeconds ?? 180,
      validFuels: CAMPFIRE_VALID_FUEL_IDS.map((itemId) => ({
        itemId,
        name: ITEM_REGISTRY[itemId]?.name ?? itemId,
        burnSeconds: CAMPFIRE_FUEL_SECONDS[itemId] ?? 15,
        ownedCount: countItemInInventory(inventory, itemId),
      })),
    };
  }

  public removeCampfire(id: string): void {
    if (this.records.delete(id)) {
      this.save();
    }
  }

  public save(): boolean {
    if (!this.storage || !this.seed) return false;
    try {
      const payload: SavedCampfiresCollection = {
        version: WORLD_CAMPFIRES_SAVE_VERSION,
        seed: this.seed,
        campfires: Array.from(this.records.values()).map(cloneRecord),
        savedAt: Date.now(),
      };
      this.storage.setItem(getWorldCampfiresStorageKey(this.seed), JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public clearAll(): void {
    this.records.clear();
    if (!this.storage || !this.seed) return;
    try {
      this.storage.removeItem(getWorldCampfiresStorageKey(this.seed));
    } catch {
      // Ignore storage errors
    }
  }
}
