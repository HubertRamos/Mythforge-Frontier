import { BUILDING_PIECES } from '../building/buildingCatalog';
import type { BuildingManager } from '../building/buildingManager';
import {
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from '../building/buildingTypes';
import { CHUNK_SIZE_X, MIN_WORLD_Y, WORLD_HALF_SIZE } from './worldConfig';
import { migrateLegacy16x9Coord, WORLD_GEO_LAYOUT_VERSION } from './worldGeoMigration';
import { WorldPlayerStorageAdapter } from './worldPlayerPersistence';

export const WORLD_PLAYER_BUILDINGS_STORAGE_PREFIX = 'mythforge_world_player_buildings_v1:';
export const WORLD_PLAYER_BUILDINGS_SAVE_VERSION = 1;

const VALID_TIERS = new Set<BuildingMaterialTier>(['wood', 'stone', 'metal', 'arcane']);

export interface PersistedWorldBuildingEntry {
  id: string;
  pieceId: BuildingPieceId;
  materialTier: BuildingMaterialTier;
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch?: number;
  roll?: number;
  connections: string[];
  supported: boolean;
  supportDepth: number;
  stability: number;
  isOpen?: boolean;
  culturalAccentHex?: string;
  paidMaterials?: { itemId: string; quantity: number }[];
  chunkKey: string;
}

export interface SavedWorldPlayerBuildings {
  version: typeof WORLD_PLAYER_BUILDINGS_SAVE_VERSION;
  geoLayoutVersion: number;
  seed: string;
  structures: PersistedWorldBuildingEntry[];
  savedAt: number;
}

export interface SaveWorldBuildingsResult {
  ok: boolean;
  errorMessage?: string;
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

export function getWorldPlayerBuildingsStorageKey(seed: string): string {
  return `${WORLD_PLAYER_BUILDINGS_STORAGE_PREFIX}${seed}`;
}

export function computeBuildingChunkKey(x: number, z: number): string {
  const cx = Math.floor(x / CHUNK_SIZE_X);
  const cz = Math.floor(z / CHUNK_SIZE_X);
  return `${cx},${cz}`;
}

function cloneBuildingInstance(src: BuildingInstance): BuildingInstance {
  return {
    id: src.id,
    pieceId: src.pieceId,
    materialTier: src.materialTier,
    position: {
      x: Number(src.position.x.toFixed(3)),
      y: Number(src.position.y.toFixed(3)),
      z: Number(src.position.z.toFixed(3)),
    },
    yaw: Number(src.yaw.toFixed(5)),
    ...(typeof src.pitch === 'number' && src.pitch !== 0 ? { pitch: Number(src.pitch.toFixed(5)) } : {}),
    ...(typeof src.roll === 'number' && src.roll !== 0 ? { roll: Number(src.roll.toFixed(5)) } : {}),
    connections: Array.isArray(src.connections) ? [...src.connections] : [],
    supported: Boolean(src.supported),
    supportDepth: Number.isFinite(src.supportDepth) ? src.supportDepth : 0,
    stability: Number.isFinite(src.stability) ? src.stability : 1,
    ...(src.isOpen !== undefined ? { isOpen: Boolean(src.isOpen) } : {}),
    ...(src.culturalAccentHex ? { culturalAccentHex: src.culturalAccentHex } : {}),
    ...(Array.isArray(src.paidMaterials) && src.paidMaterials.length > 0
      ? {
          paidMaterials: src.paidMaterials
            .filter((m) => m && typeof m.itemId === 'string' && m.quantity > 0)
            .map((m) => ({ itemId: m.itemId, quantity: Math.floor(m.quantity) })),
        }
      : {}),
  };
}

function sanitizePersistedBuildingEntry(
  raw: unknown,
  migrateGeo: boolean,
): BuildingInstance | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0) return null;
  if (typeof r.pieceId !== 'string' || !(r.pieceId in BUILDING_PIECES)) return null;
  const pieceId = r.pieceId as BuildingPieceId;
  const def = BUILDING_PIECES[pieceId];
  const materialTier =
    typeof r.materialTier === 'string' && VALID_TIERS.has(r.materialTier as BuildingMaterialTier)
      ? (r.materialTier as BuildingMaterialTier)
      : def.materialTier;

  const pos = r.position as Record<string, unknown> | undefined;
  if (
    !pos ||
    typeof pos !== 'object' ||
    typeof pos.x !== 'number' ||
    !Number.isFinite(pos.x) ||
    typeof pos.y !== 'number' ||
    !Number.isFinite(pos.y) ||
    typeof pos.z !== 'number' ||
    !Number.isFinite(pos.z)
  ) {
    return null;
  }

  let px = pos.x;
  let pz = pos.z;
  if (migrateGeo) {
    const shifted = migrateLegacy16x9Coord(px, pz);
    px = shifted.x;
    pz = shifted.z;
  }

  const maxCoord = WORLD_HALF_SIZE - 4;
  if (Math.abs(px) > maxCoord || Math.abs(pz) > maxCoord) return null;
  if (pos.y < MIN_WORLD_Y || pos.y > 800) return null;

  const yaw = typeof r.yaw === 'number' && Number.isFinite(r.yaw) ? r.yaw : 0;
  const pitch = typeof r.pitch === 'number' && Number.isFinite(r.pitch) ? r.pitch : 0;
  const roll = typeof r.roll === 'number' && Number.isFinite(r.roll) ? r.roll : 0;
  const connections = Array.isArray(r.connections)
    ? r.connections.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : [];

  return {
    id: r.id,
    pieceId,
    materialTier,
    position: {
      x: Number(px.toFixed(3)),
      y: Number(pos.y.toFixed(3)),
      z: Number(pz.toFixed(3)),
    },
    yaw,
    ...(pitch !== 0 ? { pitch } : {}),
    ...(roll !== 0 ? { roll } : {}),
    connections,
    supported: typeof r.supported === 'boolean' ? r.supported : true,
    supportDepth:
      typeof r.supportDepth === 'number' && Number.isFinite(r.supportDepth) ? r.supportDepth : 0,
    stability:
      typeof r.stability === 'number' && Number.isFinite(r.stability)
        ? Math.max(0, Math.min(1, r.stability))
        : 1,
    ...(typeof r.isOpen === 'boolean' ? { isOpen: r.isOpen } : {}),
    ...(typeof r.culturalAccentHex === 'string' && r.culturalAccentHex.length > 0
      ? { culturalAccentHex: r.culturalAccentHex }
      : {}),
    ...(Array.isArray(r.paidMaterials)
      ? (() => {
          const cleanPaid = r.paidMaterials
            .filter(
              (m): m is { itemId: string; quantity: number } =>
                Boolean(m) &&
                typeof m === 'object' &&
                typeof (m as Record<string, unknown>).itemId === 'string' &&
                ((m as Record<string, unknown>).itemId as string).length > 0 &&
                typeof (m as Record<string, unknown>).quantity === 'number' &&
                Number.isFinite((m as Record<string, unknown>).quantity) &&
                ((m as Record<string, unknown>).quantity as number) > 0,
            )
            .map((m) => ({ itemId: m.itemId, quantity: Math.floor(m.quantity) }));
          return cleanPaid.length > 0 ? { paidMaterials: cleanPaid } : {};
        })()
      : {}),
  };
}

export function loadWorldPlayerBuildings(
  seed: string,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
): BuildingInstance[] {
  if (!storage || !seed) return [];
  try {
    const rawText = storage.getItem(getWorldPlayerBuildingsStorageKey(seed));
    if (!rawText) return [];
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return [];
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== WORLD_PLAYER_BUILDINGS_SAVE_VERSION || obj.seed !== seed) return [];
    if (!Array.isArray(obj.structures)) return [];

    const geoVer =
      typeof obj.geoLayoutVersion === 'number' && Number.isFinite(obj.geoLayoutVersion)
        ? obj.geoLayoutVersion
        : 1;
    const migrateGeo = geoVer < WORLD_GEO_LAYOUT_VERSION;

    const dedup = new Map<string, BuildingInstance>();
    for (let i = 0; i < obj.structures.length; i++) {
      const clean = sanitizePersistedBuildingEntry(obj.structures[i], migrateGeo);
      if (clean && !dedup.has(clean.id)) {
        dedup.set(clean.id, clean);
      }
    }
    const result = Array.from(dedup.values());
    if (migrateGeo && result.length > 0) {
      saveWorldPlayerBuildings(seed, result, storage);
    }
    return result;
  } catch {
    return [];
  }
}

export function saveWorldPlayerBuildings(
  seed: string,
  structures: readonly BuildingInstance[],
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
): SaveWorldBuildingsResult {
  if (!storage || !seed) {
    return { ok: false, errorMessage: 'Armazenamento local indisponível.' };
  }
  const byId = new Map<string, PersistedWorldBuildingEntry>();
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    if (!s || !s.id || s.settlementId) continue;
    if (!(s.pieceId in BUILDING_PIECES)) continue;
    const clean = cloneBuildingInstance(s);
    byId.set(clean.id, {
      id: clean.id,
      pieceId: clean.pieceId,
      materialTier: clean.materialTier,
      position: clean.position,
      yaw: clean.yaw,
      ...(clean.pitch ? { pitch: clean.pitch } : {}),
      ...(clean.roll ? { roll: clean.roll } : {}),
      connections: clean.connections,
      supported: clean.supported,
      supportDepth: clean.supportDepth,
      stability: clean.stability,
      ...(clean.isOpen !== undefined ? { isOpen: clean.isOpen } : {}),
      ...(clean.culturalAccentHex ? { culturalAccentHex: clean.culturalAccentHex } : {}),
      ...(clean.paidMaterials && clean.paidMaterials.length > 0
        ? {
            paidMaterials: clean.paidMaterials.map((m) => ({
              itemId: m.itemId,
              quantity: m.quantity,
            })),
          }
        : {}),
      chunkKey: computeBuildingChunkKey(clean.position.x, clean.position.z),
    });
  }

  const payload: SavedWorldPlayerBuildings = {
    version: WORLD_PLAYER_BUILDINGS_SAVE_VERSION,
    geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
    seed,
    structures: Array.from(byId.values()),
    savedAt: Date.now(),
  };

  try {
    storage.setItem(getWorldPlayerBuildingsStorageKey(seed), JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage:
        err instanceof Error
          ? `Falha ao salvar construções: ${err.message}`
          : 'Falha ao salvar construções no armazenamento local.',
    };
  }
}

/**
 * Manages independent player-placed structures outside settlement territories (>96m or anywhere
 * in the Open World) with seed-scoped persistence and chunk/radius-aware streaming synchronization.
 */
export class OpenWorldBuildingStore {
  private seed: string;
  private storage: WorldPlayerStorageAdapter | null;
  private readonly piecesById = new Map<string, BuildingInstance>();
  private readonly mountedIds = new Set<string>();
  private lastSyncX = Number.NaN;
  private lastSyncZ = Number.NaN;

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
    this.piecesById.clear();
    this.mountedIds.clear();
    this.lastSyncX = Number.NaN;
    this.lastSyncZ = Number.NaN;
    const loaded = loadWorldPlayerBuildings(seed, storage);
    for (let i = 0; i < loaded.length; i++) {
      this.piecesById.set(loaded[i].id, loaded[i]);
    }
  }

  public getCount(): number {
    return this.piecesById.size;
  }

  public getAll(): BuildingInstance[] {
    return Array.from(this.piecesById.values(), cloneBuildingInstance);
  }

  public getById(id: string): BuildingInstance | null {
    const found = this.piecesById.get(id);
    return found ? cloneBuildingInstance(found) : null;
  }

  public getAllIds(): string[] {
    return Array.from(this.piecesById.keys());
  }

  public upsertPiece(piece: BuildingInstance, persist = true): SaveWorldBuildingsResult {
    if (piece.settlementId) {
      return { ok: true };
    }
    this.piecesById.set(piece.id, cloneBuildingInstance(piece));
    this.mountedIds.add(piece.id);
    return persist ? this.save() : { ok: true };
  }

  public removePiecesByIds(ids: readonly string[], persist = true): SaveWorldBuildingsResult {
    let changed = false;
    for (let i = 0; i < ids.length; i++) {
      if (this.piecesById.delete(ids[i])) {
        changed = true;
      }
      this.mountedIds.delete(ids[i]);
    }
    if (!changed) return { ok: true };
    return persist ? this.save() : { ok: true };
  }

  /**
   * Synchronizes independent structure records from live BuildingManager instances
   * (e.g. updated connections/stability after nearby placement or collapse).
   */
  public syncModifiedFromLiveStructures(
    liveStructures: readonly BuildingInstance[],
    persist = true,
  ): SaveWorldBuildingsResult {
    let changed = false;
    for (let i = 0; i < liveStructures.length; i++) {
      const live = liveStructures[i];
      if (!live.settlementId && this.piecesById.has(live.id)) {
        this.piecesById.set(live.id, cloneBuildingInstance(live));
        changed = true;
      }
    }
    if (!changed || !persist) return { ok: true };
    return this.save();
  }

  public save(): SaveWorldBuildingsResult {
    return saveWorldPlayerBuildings(this.seed, Array.from(this.piecesById.values()), this.storage);
  }

  public clearPersisted(): void {
    this.piecesById.clear();
    this.mountedIds.clear();
    if (!this.storage || !this.seed) return;
    try {
      this.storage.removeItem(getWorldPlayerBuildingsStorageKey(this.seed));
    } catch {
      // Ignore storage removal errors
    }
  }

  /**
   * Mounts nearby independent player structures and unmounts distant ones cleanly without
   * duplicating entries or losing persisted pieces when moving across chunks.
   */
  public syncStreamingAround(
    buildingManager: BuildingManager,
    focusX: number,
    focusZ: number,
    streamRadius = 320,
    unloadRadius = 400,
    force = false,
  ): { mounted: number; unmounted: number } {
    buildingManager.syncIdCounterFromIds(this.piecesById.keys());

    if (
      !force &&
      Number.isFinite(this.lastSyncX) &&
      Math.hypot(focusX - this.lastSyncX, focusZ - this.lastSyncZ) < 16
    ) {
      return { mounted: 0, unmounted: 0 };
    }
    this.lastSyncX = focusX;
    this.lastSyncZ = focusZ;

    if (this.piecesById.size === 0) {
      return { mounted: 0, unmounted: 0 };
    }

    const streamSq = streamRadius * streamRadius;
    const unloadSq = unloadRadius * unloadRadius;
    const liveIds = new Set(buildingManager.structures.map((s) => s.id));
    const toMount: BuildingInstance[] = [];
    const toUnmount = new Set<string>();

    for (const [id, piece] of this.piecesById.entries()) {
      const dx = piece.position.x - focusX;
      const dz = piece.position.z - focusZ;
      const distSq = dx * dx + dz * dz;
      const isLive = liveIds.has(id);

      if (distSq <= streamSq) {
        if (!isLive) {
          toMount.push(cloneBuildingInstance(piece));
        }
        this.mountedIds.add(id);
      } else if (distSq > unloadSq && isLive) {
        toUnmount.add(id);
        this.mountedIds.delete(id);
      }
    }

    let unmounted = 0;
    if (toUnmount.size > 0) {
      unmounted = buildingManager.unmountIndependentStructuresByIds(toUnmount);
    }

    let mounted = 0;
    if (toMount.length > 0) {
      mounted = buildingManager.mountExternalStructures(toMount);
    }

    return { mounted, unmounted };
  }
}
