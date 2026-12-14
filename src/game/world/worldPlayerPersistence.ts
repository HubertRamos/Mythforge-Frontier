import { MIN_WORLD_Y, WORLD_HALF_SIZE } from './worldConfig';
import {
  migrateLegacy16x9PlayerState,
  WORLD_GEO_LAYOUT_VERSION,
} from './worldGeoMigration';

export const WORLD_PLAYER_STORAGE_PREFIX = 'mythforge_world_player_v1:';
export const WORLD_PLAYER_SAVE_VERSION = 1;

export interface WorldPlayerStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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
  hotbarIndex: number;
  savedAt: number;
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

export function isValidSavedWorldPlayerState(
  raw: unknown,
  expectedSeed?: string,
): raw is SavedWorldPlayerState {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (r.version !== WORLD_PLAYER_SAVE_VERSION) return false;
  if (typeof r.seed !== 'string' || r.seed.length === 0) return false;
  if (expectedSeed !== undefined && r.seed !== expectedSeed) return false;

  const numFields = ['x', 'y', 'z', 'yaw', 'cameraAzimuthDeg', 'hp', 'maxHp', 'hotbarIndex'] as const;
  for (let i = 0; i < numFields.length; i++) {
    const v = r[numFields[i]];
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  }

  const maxCoord = WORLD_HALF_SIZE - 8;
  if (Math.abs(r.x as number) > maxCoord || Math.abs(r.z as number) > maxCoord) return false;
  if ((r.y as number) < MIN_WORLD_Y || (r.y as number) > 800) return false;
  if ((r.hp as number) <= 0 || (r.maxHp as number) <= 0) return false;
  if ((r.hotbarIndex as number) < 0 || (r.hotbarIndex as number) > 12) return false;

  return true;
}

export function saveWorldPlayerState(
  seed: string,
  state: Omit<SavedWorldPlayerState, 'version' | 'seed' | 'savedAt'> & { savedAt?: number },
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): boolean {
  if (!storage || !seed) return false;
  const payload: SavedWorldPlayerState = {
    version: WORLD_PLAYER_SAVE_VERSION,
    geoLayoutVersion: state.geoLayoutVersion ?? WORLD_GEO_LAYOUT_VERSION,
    seed,
    x: Number(state.x.toFixed(3)),
    y: Number(state.y.toFixed(3)),
    z: Number(state.z.toFixed(3)),
    yaw: Number(state.yaw.toFixed(4)),
    cameraAzimuthDeg: Number(state.cameraAzimuthDeg.toFixed(2)),
    hp: Number(state.hp.toFixed(1)),
    maxHp: Number(state.maxHp.toFixed(1)),
    hotbarIndex: Math.max(0, Math.floor(state.hotbarIndex)),
    savedAt: state.savedAt ?? Date.now(),
  };
  if (!isValidSavedWorldPlayerState(payload, seed)) return false;
  try {
    storage.setItem(getWorldPlayerStorageKey(seed, prefix), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldPlayerState(
  seed: string,
  storage: WorldPlayerStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = WORLD_PLAYER_STORAGE_PREFIX,
): SavedWorldPlayerState | null {
  if (!storage || !seed) return null;
  try {
    const rawText = storage.getItem(getWorldPlayerStorageKey(seed, prefix));
    if (!rawText) return null;
    const parsed: unknown = JSON.parse(rawText);
    if (!isValidSavedWorldPlayerState(parsed, seed)) return null;
    const { state, migrated } = migrateLegacy16x9PlayerState(parsed);
    if (migrated && isValidSavedWorldPlayerState(state, seed)) {
      try {
        storage.setItem(getWorldPlayerStorageKey(seed, prefix), JSON.stringify(state));
      } catch {
        // Ignore storage writeback errors cleanly
      }
    }
    return state;
  } catch {
    return null;
  }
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
