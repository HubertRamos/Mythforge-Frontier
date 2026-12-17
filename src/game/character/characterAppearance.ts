import { clamp } from '../core/math';
import {
  getCharacterAssetById,
  listCharacterAssets,
} from './characterAssetRegistry';

export const DEFAULT_BASE_BODY_ID = 'player_player_modelo';
export const DEFAULT_BASE_HAIR_ID = 'cabelo_base';
export const DEFAULT_BASE_FACE_ID = 'rosto_base';

export type CharacterBaseBodyId = string;

/**
 * Default starter attire assigned at character creation.
 * Clothing, armor, helmets, boots, gloves, and accessories are deliberately NOT customizable
 * in the initial creator; the `public/assets/models/characters/player/equipment/` folder is
 * prepared for future merchant/crafting equipment hooks via CharacterRig sockets.
 */
export type CharacterStarterOutfitId = 'wanderer_starter';

export interface CharacterHairConfig {
  styleId: string;
}

export interface CharacterFaceConfig {
  styleId: string;
}

export interface CharacterBodyScaleConfig {
  /** Overall character height scale within safe gameplay bounds [0.88, 1.14]. */
  heightScale: number;
  /** Torso/shoulder/limb X-Z build proportion within safe bounds [0.90, 1.12]. */
  proportionScale: number;
}

/**
 * Decoupled, serializable visual composition shared by Player & NPC rigs.
 * Separates Base Body (.mfs), Face (.mfs on faceSocket), Hair (.mfs on hairSocket),
 * Body Scale, and Starter Outfit.
 */
export interface CharacterAppearanceConfig {
  version: 2;
  baseBodyId: CharacterBaseBodyId;
  hair: CharacterHairConfig;
  face: CharacterFaceConfig;
  bodyScale: CharacterBodyScaleConfig;
  starterOutfitId: CharacterStarterOutfitId;
}

export interface ScaledPlayerMetrics {
  heightScale: number;
  proportionScale: number;
  colliderRadius: number;
  standingHeight: number;
  eyeHeight: number;
  focusHeight: number;
  titleFocusHeight: number;
  visualHeightMeters: number;
}

export const CHARACTER_APPEARANCE_VERSION = 2;
export const BASE_MODEL_HEIGHT_METERS = 1.89;
export const BASE_STANDING_COLLIDER_HEIGHT_METERS = 1.85;
export const BASE_PLAYER_EYE_HEIGHT_METERS = 1.54;
export const BASE_CAMERA_FOCUS_HEIGHT_METERS = 1.0;
export const BASE_TITLE_FOCUS_HEIGHT_METERS = 1.1;

export const MIN_HEIGHT_SCALE = 0.88;
export const MAX_HEIGHT_SCALE = 1.14;
export const MIN_PROPORTION_SCALE = 0.9;
export const MAX_PROPORTION_SCALE = 1.12;

export function createDefaultCharacterAppearance(): CharacterAppearanceConfig {
  const defaultBody = listCharacterAssets('bodies')[0]?.id ?? DEFAULT_BASE_BODY_ID;
  const defaultHair = listCharacterAssets('hair')[0]?.id ?? DEFAULT_BASE_HAIR_ID;
  const defaultFace = listCharacterAssets('face')[0]?.id ?? DEFAULT_BASE_FACE_ID;

  return {
    version: CHARACTER_APPEARANCE_VERSION,
    baseBodyId: defaultBody,
    hair: {
      styleId: defaultHair,
    },
    face: {
      styleId: defaultFace,
    },
    bodyScale: {
      heightScale: 1.0,
      proportionScale: 1.0,
    },
    starterOutfitId: 'wanderer_starter',
  };
}

export function cloneCharacterAppearance(
  config: CharacterAppearanceConfig,
): CharacterAppearanceConfig {
  return {
    version: CHARACTER_APPEARANCE_VERSION,
    baseBodyId: config.baseBodyId,
    hair: { ...config.hair },
    face: { ...config.face },
    bodyScale: { ...config.bodyScale },
    starterOutfitId: config.starterOutfitId,
  };
}

export function sanitizeBodyScale(
  raw: Partial<CharacterBodyScaleConfig> | null | undefined,
): CharacterBodyScaleConfig {
  const rawHeight =
    typeof raw?.heightScale === 'number' && Number.isFinite(raw.heightScale)
      ? raw.heightScale
      : 1.0;
  const rawProp =
    typeof raw?.proportionScale === 'number' && Number.isFinite(raw.proportionScale)
      ? raw.proportionScale
      : 1.0;
  return {
    heightScale: Number(clamp(rawHeight, MIN_HEIGHT_SCALE, MAX_HEIGHT_SCALE).toFixed(2)),
    proportionScale: Number(
      clamp(rawProp, MIN_PROPORTION_SCALE, MAX_PROPORTION_SCALE).toFixed(2),
    ),
  };
}

function resolveRegisteredId(
  category: 'bodies' | 'hair' | 'face',
  candidate: unknown,
  fallbackId: string,
): string {
  if (typeof candidate !== 'string' || !candidate.trim()) {
    return fallbackId;
  }
  const clean = candidate.trim();
  if (category === 'bodies' && clean === 'procedural_fallback') {
    return clean;
  }
  const list = listCharacterAssets(category);
  const found = list.find((entry) => entry.id === clean);
  return found ? found.id : fallbackId;
}

export function sanitizeCharacterAppearance(
  raw: unknown,
): CharacterAppearanceConfig {
  const def = createDefaultCharacterAppearance();
  if (!raw || typeof raw !== 'object') {
    return def;
  }
  const r = raw as Record<string, unknown>;
  const rawHair =
    r.hair && typeof r.hair === 'object' ? (r.hair as Record<string, unknown>) : {};
  const rawFace =
    r.face && typeof r.face === 'object' ? (r.face as Record<string, unknown>) : {};
  const rawScale =
    r.bodyScale && typeof r.bodyScale === 'object'
      ? (r.bodyScale as Partial<CharacterBodyScaleConfig>)
      : undefined;

  return {
    version: CHARACTER_APPEARANCE_VERSION,
    baseBodyId: resolveRegisteredId('bodies', r.baseBodyId, def.baseBodyId),
    hair: {
      styleId: resolveRegisteredId('hair', rawHair.styleId, def.hair.styleId),
    },
    face: {
      styleId: resolveRegisteredId('face', rawFace.styleId, def.face.styleId),
    },
    bodyScale: sanitizeBodyScale(rawScale),
    starterOutfitId: 'wanderer_starter',
  };
}

/**
 * Computes synchronized physics collider, ceiling clearance, and camera eye/focus heights
 * from the active CharacterBodyScaleConfig so scaling never breaks world collisions or 1P/3P camera.
 */
export function computeScaledPlayerMetrics(
  bodyScale: CharacterBodyScaleConfig,
  baseRadius: number,
): ScaledPlayerMetrics {
  const safe = sanitizeBodyScale(bodyScale);
  const radiusScale = clamp(safe.proportionScale, 0.92, 1.12);
  return {
    heightScale: safe.heightScale,
    proportionScale: safe.proportionScale,
    colliderRadius: Number((baseRadius * radiusScale).toFixed(3)),
    standingHeight: Number(
      (BASE_STANDING_COLLIDER_HEIGHT_METERS * safe.heightScale).toFixed(3),
    ),
    eyeHeight: Number((BASE_PLAYER_EYE_HEIGHT_METERS * safe.heightScale).toFixed(3)),
    focusHeight: Number((BASE_CAMERA_FOCUS_HEIGHT_METERS * safe.heightScale).toFixed(3)),
    titleFocusHeight: Number((BASE_TITLE_FOCUS_HEIGHT_METERS * safe.heightScale).toFixed(3)),
    visualHeightMeters: Number((BASE_MODEL_HEIGHT_METERS * safe.heightScale).toFixed(2)),
  };
}

export function serializeCharacterAppearance(
  config: CharacterAppearanceConfig,
): CharacterAppearanceConfig {
  return sanitizeCharacterAppearance(config);
}

export function areCharacterAppearancesEqual(
  a: CharacterAppearanceConfig,
  b: CharacterAppearanceConfig,
): boolean {
  return (
    a.baseBodyId === b.baseBodyId &&
    a.hair.styleId === b.hair.styleId &&
    a.face.styleId === b.face.styleId &&
    a.bodyScale.heightScale === b.bodyScale.heightScale &&
    a.bodyScale.proportionScale === b.bodyScale.proportionScale
  );
}

/**
 * Reusable NPC visual builder helper — produces modular CharacterAppearanceConfig
 * compatible with the same CharacterRig MFS pipeline without coupling to player state.
 */
export function createNpcAppearancePreset(
  archetype: 'villager' | 'guard' | 'artisan' | 'scholar',
  overrides?: Partial<CharacterAppearanceConfig>,
): CharacterAppearanceConfig {
  const base = createDefaultCharacterAppearance();
  const hairEntry = getCharacterAssetById('hair', base.hair.styleId);
  const faceEntry = getCharacterAssetById('face', base.face.styleId);
  if (hairEntry) base.hair.styleId = hairEntry.id;
  if (faceEntry) base.face.styleId = faceEntry.id;

  if (archetype === 'guard') {
    base.bodyScale = { heightScale: 1.06, proportionScale: 1.08 };
  } else if (archetype === 'artisan') {
    base.bodyScale = { heightScale: 0.98, proportionScale: 1.04 };
  } else if (archetype === 'scholar') {
    base.bodyScale = { heightScale: 1.02, proportionScale: 0.94 };
  }

  if (!overrides) return base;
  return sanitizeCharacterAppearance({
    ...base,
    ...overrides,
    hair: { ...base.hair, ...(overrides.hair ?? {}) },
    face: { ...base.face, ...(overrides.face ?? {}) },
    bodyScale: { ...base.bodyScale, ...(overrides.bodyScale ?? {}) },
  });
}
