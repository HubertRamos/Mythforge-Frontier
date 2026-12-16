import {
  CharacterAppearanceConfig,
  createDefaultCharacterAppearance,
  sanitizeCharacterAppearance,
} from './characterAppearance';

export const CHARACTER_APPEARANCE_STORAGE_PREFIX = 'mythforge_character_appearance_v1:';
export const ACTIVE_CHARACTER_APPEARANCE_KEY = 'mythforge_character_appearance_active_v1';

export interface CharacterAppearanceStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveDefaultStorage(): CharacterAppearanceStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getCharacterAppearanceStorageKey(
  seed: string,
  prefix: string = CHARACTER_APPEARANCE_STORAGE_PREFIX,
): string {
  return `${prefix}${seed}`;
}

export function saveCharacterAppearanceForSeed(
  seed: string,
  appearance: CharacterAppearanceConfig,
  storage: CharacterAppearanceStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = CHARACTER_APPEARANCE_STORAGE_PREFIX,
): boolean {
  if (!storage || !seed) return false;
  try {
    const clean = sanitizeCharacterAppearance(appearance);
    const encoded = JSON.stringify(clean);
    storage.setItem(getCharacterAppearanceStorageKey(seed, prefix), encoded);
    storage.setItem(ACTIVE_CHARACTER_APPEARANCE_KEY, encoded);
    return true;
  } catch {
    return false;
  }
}

export function loadCharacterAppearanceForSeed(
  seed: string,
  storage: CharacterAppearanceStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = CHARACTER_APPEARANCE_STORAGE_PREFIX,
): CharacterAppearanceConfig | null {
  if (!storage || !seed) return null;
  try {
    const rawText = storage.getItem(getCharacterAppearanceStorageKey(seed, prefix));
    if (!rawText) return null;
    const parsed: unknown = JSON.parse(rawText);
    return sanitizeCharacterAppearance(parsed);
  } catch {
    return null;
  }
}

export function hasCharacterAppearanceForSeed(
  seed: string,
  storage: CharacterAppearanceStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = CHARACTER_APPEARANCE_STORAGE_PREFIX,
): boolean {
  return loadCharacterAppearanceForSeed(seed, storage, prefix) !== null;
}

export function clearCharacterAppearanceForSeed(
  seed: string,
  storage: CharacterAppearanceStorageAdapter | null = resolveDefaultStorage(),
  prefix: string = CHARACTER_APPEARANCE_STORAGE_PREFIX,
): void {
  if (!storage || !seed) return;
  try {
    storage.removeItem(getCharacterAppearanceStorageKey(seed, prefix));
  } catch {
    // Ignore storage removal errors
  }
}

export function loadActiveCharacterAppearance(
  storage: CharacterAppearanceStorageAdapter | null = resolveDefaultStorage(),
): CharacterAppearanceConfig {
  if (!storage) return createDefaultCharacterAppearance();
  try {
    const raw = storage.getItem(ACTIVE_CHARACTER_APPEARANCE_KEY);
    if (!raw) return createDefaultCharacterAppearance();
    return sanitizeCharacterAppearance(JSON.parse(raw));
  } catch {
    return createDefaultCharacterAppearance();
  }
}
