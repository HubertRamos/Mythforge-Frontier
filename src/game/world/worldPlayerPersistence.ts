import {
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  clampOfficialHotbarIndex,
  OFFICIAL_HOTBAR_SLOT_COUNT,
  sanitizeInventoryStack,
  SerializedPlayerInventory,
} from '../equipment/equipmentSystem';
import {
  EQUIPMENT_SLOT_KEYS,
  EquipmentSlotKey,
  InventoryStack,
  isItemCompatibleWithEquipmentSlot,
} from '../inventory/itemRegistry';
import { MIN_WORLD_Y, WORLD_HALF_SIZE } from './worldConfig';
import {
  migrateLegacy16x9PlayerState,
  WORLD_GEO_LAYOUT_VERSION,
} from './worldGeoMigration';
import {
  sanitizeCoinsValue,
  sanitizeStarterQuestState,
  SerializedStarterQuestState,
} from '../progression/starterProgression';
import {
  sanitizeUnarmedProgressionState,
  SerializedUnarmedProgressionState,
} from '../combat/unarmedTechniques';
import {
  CharacterAppearanceConfig,
  sanitizeCharacterAppearance,
} from '../character/characterAppearance';

export const WORLD_PLAYER_STORAGE_PREFIX = 'mythforge_world_player_v1:';
export const WORLD_PLAYER_SAVE_VERSION = 2;
export const WORLD_PLAYER_LEGACY_V1_VERSION = 1;

export interface WorldPlayerStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type RespawnAnchorKind = 'starter_camp' | 'bed';

export interface SavedRespawnAnchor {
  kind: RespawnAnchorKind;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  bedStructureId?: string;
  label?: string;
}

export interface SavedWorldPlayerState {
  version: typeof WORLD_PLAYER_SAVE_VERSION;
  geoLayoutVersion?: number;
  seed: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cameraAzimuthDeg: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  deathPosition?: { x: number; y: number; z: number } | null;
  hotbarIndex: number;
  inventory?: SerializedPlayerInventory;
  respawnAnchor?: SavedRespawnAnchor | null;
  coins?: number;
  starterQuest?: SerializedStarterQuestState;
  unarmedProgression?: SerializedUnarmedProgressionState;
  appearance?: CharacterAppearanceConfig;
  savedAt: number;
}

export type SaveWorldPlayerInput = Omit<
  SavedWorldPlayerState,
  'version' | 'seed' | 'savedAt' | 'alive'
> & {
  alive?: boolean;
  savedAt?: number;
};

export interface SaveWorldPlayerResult {
  ok: boolean;
  errorKind?: 'unavailable' | 'invalid' | 'write_error';
  errorMessage?: string;
}

export interface LoadWorldPlayerDetailedResult {
  state: SavedWorldPlayerState | null;
  status: 'ok' | 'migrated' | 'missing' | 'corrupted';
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

export function getWorldPlayerStorageKey(
  seed: string,
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): string {
  return `${prefix}${seed}`;
}

function sanitizeDeathPosition(
  raw: unknown,
): { x: number; y: number; z: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.x !== 'number' ||
    !Number.isFinite(r.x) ||
    typeof r.y !== 'number' ||
    !Number.isFinite(r.y) ||
    typeof r.z !== 'number' ||
    !Number.isFinite(r.z)
  ) {
    return null;
  }
  const maxCoord = WORLD_HALF_SIZE - 8;
  if (Math.abs(r.x) > maxCoord || Math.abs(r.z) > maxCoord) return null;
  if (r.y < MIN_WORLD_Y || r.y > 800) return null;
  return {
    x: Number(r.x.toFixed(3)),
    y: Number(r.y.toFixed(3)),
    z: Number(r.z.toFixed(3)),
  };
}

function sanitizeRespawnAnchor(raw: unknown): SavedRespawnAnchor | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== 'starter_camp' && r.kind !== 'bed') return null;
  if (
    typeof r.x !== 'number' ||
    !Number.isFinite(r.x) ||
    typeof r.y !== 'number' ||
    !Number.isFinite(r.y) ||
    typeof r.z !== 'number' ||
    !Number.isFinite(r.z)
  ) {
    return null;
  }
  const maxCoord = WORLD_HALF_SIZE - 8;
  if (Math.abs(r.x) > maxCoord || Math.abs(r.z) > maxCoord) return null;
  if (r.y < MIN_WORLD_Y || r.y > 800) return null;
  return {
    kind: r.kind,
    x: Number(r.x.toFixed(3)),
    y: Number(r.y.toFixed(3)),
    z: Number(r.z.toFixed(3)),
    ...(typeof r.yaw === 'number' && Number.isFinite(r.yaw)
      ? { yaw: Number(r.yaw.toFixed(4)) }
      : {}),
    ...(typeof r.bedStructureId === 'string' && r.bedStructureId.length > 0
      ? { bedStructureId: r.bedStructureId }
      : {}),
    ...(typeof r.label === 'string' && r.label.length > 0 ? { label: r.label } : {}),
  };
}

function sanitizeSerializedInventory(
  raw: unknown,
  fallbackHotbarIndex: number,
): SerializedPlayerInventory | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;

  const hotbarStacks: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    OFFICIAL_HOTBAR_SLOT_COUNT,
  ).fill(null);
  if (Array.isArray(r.hotbarStacks)) {
    for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
      if (i === BUILDING_BENCH_SLOT_INDEX) continue;
      const clean = sanitizeInventoryStack(r.hotbarStacks[i]);
      hotbarStacks[i] = clean && clean.itemId !== BUILDING_BENCH_ITEM.id ? clean : null;
    }
  }
  hotbarStacks[BUILDING_BENCH_SLOT_INDEX] = {
    itemId: BUILDING_BENCH_ITEM.id,
    quantity: 1,
  };

  const backpackSlots: (InventoryStack | null)[] = new Array<InventoryStack | null>(
    BACKPACK_SLOT_COUNT,
  ).fill(null);
  if (Array.isArray(r.backpackSlots)) {
    for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
      const clean = sanitizeInventoryStack(r.backpackSlots[i]);
      backpackSlots[i] = clean && clean.itemId !== BUILDING_BENCH_ITEM.id ? clean : null;
    }
  }

  const equipmentSlots = {
    head: null,
    chest: null,
    gloves: null,
    legs: null,
    boots: null,
    mainHand: null,
    offHand: null,
    accessory1: null,
    accessory2: null,
  } as Record<EquipmentSlotKey, InventoryStack | null>;

  if (r.equipmentSlots && typeof r.equipmentSlots === 'object') {
    const rawEquip = r.equipmentSlots as Record<string, unknown>;
    for (let i = 0; i < EQUIPMENT_SLOT_KEYS.length; i++) {
      const key = EQUIPMENT_SLOT_KEYS[i];
      const clean = sanitizeInventoryStack(rawEquip[key]);
      equipmentSlots[key] =
        clean && isItemCompatibleWithEquipmentSlot(clean.itemId, key) ? clean : null;
    }
  }

  const rawIdx =
    typeof r.hotbarIndex === 'number' && Number.isFinite(r.hotbarIndex)
      ? r.hotbarIndex
      : fallbackHotbarIndex;

  return {
    hotbarIndex: clampOfficialHotbarIndex(rawIdx),
    hotbarStacks,
    backpackSlots,
    equipmentSlots,
  };
}

function hasValidCoreNumbers(r: Record<string, unknown>, allowZeroHpWhenDead: boolean): boolean {
  const numFields = ['x', 'y', 'z', 'yaw', 'cameraAzimuthDeg', 'hp', 'maxHp', 'hotbarIndex'] as const;
  for (let i = 0; i < numFields.length; i++) {
    const v = r[numFields[i]];
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  }

  const maxCoord = WORLD_HALF_SIZE - 8;
  if (Math.abs(r.x as number) > maxCoord || Math.abs(r.z as number) > maxCoord) return false;
  if ((r.y as number) < MIN_WORLD_Y || (r.y as number) > 800) return false;
  if ((r.maxHp as number) <= 0) return false;
  if (allowZeroHpWhenDead) {
    if ((r.hp as number) < 0) return false;
  } else if ((r.hp as number) <= 0) {
    return false;
  }
  if ((r.hotbarIndex as number) < 0 || (r.hotbarIndex as number) > 12) return false;
  return true;
}

export function isValidSavedWorldPlayerState(
  raw: unknown,
  expectedSeed?: string,
): raw is SavedWorldPlayerState {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (r.version !== WORLD_PLAYER_SAVE_VERSION) return false;
  if (typeof r.seed !== 'string' || r.seed.length === 0) return false;
  if (expectedSeed !== undefined && r.seed !== expectedSeed) return false;
  if (typeof r.alive !== 'boolean') return false;
  return hasValidCoreNumbers(r, !r.alive);
}

function normalizeAndMigratePlayerSave(
  raw: unknown,
  expectedSeed?: string,
): { state: SavedWorldPlayerState | null; migratedFromV1: boolean } {
  if (!raw || typeof raw !== 'object') {
    return { state: null, migratedFromV1: false };
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.seed !== 'string' || r.seed.length === 0) {
    return { state: null, migratedFromV1: false };
  }
  if (expectedSeed !== undefined && r.seed !== expectedSeed) {
    return { state: null, migratedFromV1: false };
  }

  if (r.version === WORLD_PLAYER_LEGACY_V1_VERSION) {
    if (!hasValidCoreNumbers(r, false)) {
      return { state: null, migratedFromV1: false };
    }
    const clampedIndex = clampOfficialHotbarIndex(r.hotbarIndex as number);
    const migrated: SavedWorldPlayerState = {
      version: WORLD_PLAYER_SAVE_VERSION,
      geoLayoutVersion:
        typeof r.geoLayoutVersion === 'number' && Number.isFinite(r.geoLayoutVersion)
          ? r.geoLayoutVersion
          : undefined,
      seed: r.seed,
      x: Number((r.x as number).toFixed(3)),
      y: Number((r.y as number).toFixed(3)),
      z: Number((r.z as number).toFixed(3)),
      yaw: Number((r.yaw as number).toFixed(4)),
      cameraAzimuthDeg: Number((r.cameraAzimuthDeg as number).toFixed(2)),
      hp: Number((r.hp as number).toFixed(1)),
      maxHp: Number((r.maxHp as number).toFixed(1)),
      alive: true,
      hotbarIndex: clampedIndex,
      savedAt: typeof r.savedAt === 'number' && Number.isFinite(r.savedAt) ? r.savedAt : Date.now(),
    };
    return { state: migrated, migratedFromV1: true };
  }

  if (r.version === WORLD_PLAYER_SAVE_VERSION) {
    const alive = typeof r.alive === 'boolean' ? r.alive : (r.hp as number) > 0;
    if (!hasValidCoreNumbers(r, !alive)) {
      return { state: null, migratedFromV1: false };
    }
    const hotbarIndex = clampOfficialHotbarIndex(r.hotbarIndex as number);
    const maxHp = Number((r.maxHp as number).toFixed(1));
    const hp = alive ? Math.max(1, Math.min(maxHp, Number((r.hp as number).toFixed(1)))) : 0;
    const state: SavedWorldPlayerState = {
      version: WORLD_PLAYER_SAVE_VERSION,
      geoLayoutVersion:
        typeof r.geoLayoutVersion === 'number' && Number.isFinite(r.geoLayoutVersion)
          ? r.geoLayoutVersion
          : undefined,
      seed: r.seed,
      x: Number((r.x as number).toFixed(3)),
      y: Number((r.y as number).toFixed(3)),
      z: Number((r.z as number).toFixed(3)),
      yaw: Number((r.yaw as number).toFixed(4)),
      cameraAzimuthDeg: Number((r.cameraAzimuthDeg as number).toFixed(2)),
      hp,
      maxHp,
      alive,
      deathPosition: !alive ? sanitizeDeathPosition(r.deathPosition) : null,
      hotbarIndex,
      inventory: sanitizeSerializedInventory(r.inventory, hotbarIndex),
      respawnAnchor: sanitizeRespawnAnchor(r.respawnAnchor),
      coins: sanitizeCoinsValue(r.coins),
      starterQuest: sanitizeStarterQuestState(r.starterQuest),
      unarmedProgression: sanitizeUnarmedProgressionState(r.unarmedProgression),
      ...(r.appearance ? { appearance: sanitizeCharacterAppearance(r.appearance) } : {}),
      savedAt: typeof r.savedAt === 'number' && Number.isFinite(r.savedAt) ? r.savedAt : Date.now(),
    };
    return { state, migratedFromV1: false };
  }

  return { state: null, migratedFromV1: false };
}

export function saveWorldPlayerStateWithResult(
  seed: string,
  state: SaveWorldPlayerInput,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): SaveWorldPlayerResult {
  if (!storage || !seed) {
    return {
      ok: false,
      errorKind: 'unavailable',
      errorMessage: 'Armazenamento local indisponível.',
    };
  }
  if (
    typeof state.x !== 'number' ||
    !Number.isFinite(state.x) ||
    typeof state.y !== 'number' ||
    !Number.isFinite(state.y) ||
    typeof state.z !== 'number' ||
    !Number.isFinite(state.z) ||
    typeof state.yaw !== 'number' ||
    !Number.isFinite(state.yaw) ||
    typeof state.cameraAzimuthDeg !== 'number' ||
    !Number.isFinite(state.cameraAzimuthDeg) ||
    typeof state.hp !== 'number' ||
    !Number.isFinite(state.hp) ||
    typeof state.maxHp !== 'number' ||
    !Number.isFinite(state.maxHp)
  ) {
    return {
      ok: false,
      errorKind: 'invalid',
      errorMessage: 'Dados inválidos de jogador; save anterior preservado.',
    };
  }

  const alive = state.alive ?? state.hp > 0;
  const clampedHotbarIndex = clampOfficialHotbarIndex(state.hotbarIndex);
  const sanitizedInventory = state.inventory
    ? sanitizeSerializedInventory(state.inventory, clampedHotbarIndex)
    : undefined;

  const payload: SavedWorldPlayerState = {
    version: WORLD_PLAYER_SAVE_VERSION,
    geoLayoutVersion: state.geoLayoutVersion ?? WORLD_GEO_LAYOUT_VERSION,
    seed,
    x: Number(state.x.toFixed(3)),
    y: Number(state.y.toFixed(3)),
    z: Number(state.z.toFixed(3)),
    yaw: Number(state.yaw.toFixed(4)),
    cameraAzimuthDeg: Number(state.cameraAzimuthDeg.toFixed(2)),
    hp: alive ? Number(state.hp.toFixed(1)) : 0,
    maxHp: Number(state.maxHp.toFixed(1)),
    alive,
    ...(alive ? {} : { deathPosition: sanitizeDeathPosition(state.deathPosition) ?? {
      x: Number(state.x.toFixed(3)),
      y: Number(state.y.toFixed(3)),
      z: Number(state.z.toFixed(3)),
    } }),
    hotbarIndex: clampedHotbarIndex,
    ...(sanitizedInventory ? { inventory: sanitizedInventory } : {}),
    ...(state.respawnAnchor ? { respawnAnchor: sanitizeRespawnAnchor(state.respawnAnchor) } : {}),
    coins: sanitizeCoinsValue(state.coins),
    ...(state.starterQuest
      ? { starterQuest: sanitizeStarterQuestState(state.starterQuest) }
      : {}),
    ...(state.unarmedProgression
      ? { unarmedProgression: sanitizeUnarmedProgressionState(state.unarmedProgression) }
      : {}),
    ...(state.appearance ? { appearance: sanitizeCharacterAppearance(state.appearance) } : {}),
    savedAt: state.savedAt ?? Date.now(),
  };

  if (!isValidSavedWorldPlayerState(payload, seed)) {
    return {
      ok: false,
      errorKind: 'invalid',
      errorMessage: 'Dados inválidos de jogador; save anterior preservado.',
    };
  }

  try {
    const encoded = JSON.stringify(payload);
    storage.setItem(getWorldPlayerStorageKey(seed, prefix), encoded);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorKind: 'write_error',
      errorMessage:
        err instanceof Error
          ? `Falha ao salvar progresso: ${err.message}`
          : 'Falha de cota ou gravação ao salvar progresso.',
    };
  }
}

export function saveWorldPlayerState(
  seed: string,
  state: SaveWorldPlayerInput,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): boolean {
  return saveWorldPlayerStateWithResult(seed, state, storage, prefix).ok;
}

export function loadWorldPlayerStateDetailed(
  seed: string,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): LoadWorldPlayerDetailedResult {
  if (!storage || !seed) {
    return { state: null, status: 'missing' };
  }
  try {
    const key = getWorldPlayerStorageKey(seed, prefix);
    const rawText = storage.getItem(key);
    if (!rawText) {
      return { state: null, status: 'missing' };
    }
    const parsed: unknown = JSON.parse(rawText);
    const { state: normalized, migratedFromV1 } = normalizeAndMigratePlayerSave(parsed, seed);
    if (!normalized) {
      return {
        state: null,
        status: 'corrupted',
        errorMessage: 'Dados salvos do jogador estavam corrompidos ou incompatíveis.',
      };
    }

    const { state: geoState, migrated: geoMigrated } = migrateLegacy16x9PlayerState(normalized);
    if ((migratedFromV1 || geoMigrated) && isValidSavedWorldPlayerState(geoState, seed)) {
      try {
        storage.setItem(key, JSON.stringify(geoState));
      } catch {
        // Ignore storage writeback errors cleanly
      }
      return { state: geoState, status: 'migrated' };
    }

    return { state: geoState, status: 'ok' };
  } catch {
    return {
      state: null,
      status: 'corrupted',
      errorMessage: 'Falha ao interpretar os dados salvos do jogador.',
    };
  }
}

export function loadWorldPlayerState(
  seed: string,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): SavedWorldPlayerState | null {
  return loadWorldPlayerStateDetailed(seed, storage, prefix).state;
}

export function clearWorldPlayerState(
  seed: string,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): void {
  if (!storage || !seed) return;
  try {
    storage.removeItem(getWorldPlayerStorageKey(seed, prefix));
  } catch {
    // Ignore storage removal errors
  }
}
