import { clamp } from '../core/math';

export type CharacterBaseBodyId = 'player_teste_modelo' | 'procedural_fallback';

/**
 * Default starter attire assigned at character creation.
 * Clothing, armor, helmets, boots, gloves, and accessories are deliberately NOT customizable
 * in the initial creator; future merchant/crafting equipment hooks attach cleanly via CharacterRig
 * sockets (`headArmorGroup`, `chestArmorGroup`, `glovesArmorGroups`, `legsArmorGroups`, `bootsArmorGroups`).
 */
export type CharacterStarterOutfitId = 'wanderer_starter';

export type CharacterHairStyleId =
  | 'none'
  | 'short_swept'
  | 'spiky_wanderer'
  | 'long_flowing'
  | 'braided_crown'
  | 'cropped_crest';

export type CharacterFaceShapeId =
  | 'balanced'
  | 'square_jaw'
  | 'soft_oval'
  | 'angular_warden';

export type CharacterEyeStyleId = 'determined' | 'calm' | 'sharp' | 'bright';

export type CharacterEyebrowStyleId = 'arched' | 'thick' | 'stern' | 'subtle';

export type CharacterNoseStyleId = 'classic' | 'button' | 'aquiline';

export type CharacterMouthStyleId =
  | 'neutral'
  | 'confident_smirk'
  | 'serious'
  | 'warm_smile';

export type CharacterFacialDetailId = 'none' | 'freckles' | 'scar' | 'war_paint';

export type CharacterSkinToneId =
  | 'dawn_fair'
  | 'classic_warm'
  | 'golden_ochre'
  | 'terracotta_bronze'
  | 'umber_chestnut'
  | 'deep_ebony';

export interface CharacterHairStyleSpec {
  id: CharacterHairStyleId;
  label: string;
  description: string;
  /** Optional future .mfs external hair asset ID exported from MYTHFORGE VOXEL STUDIO. */
  externalAssetId: string | null;
}

export interface CharacterPaletteOption {
  id: string;
  label: string;
  hex: string;
}

export interface CharacterSkinToneSpec {
  id: CharacterSkinToneId;
  label: string;
  baseHex: string;
  shadowHex: string;
  highlightHex: string;
}

export interface CharacterTraitOption<T extends string> {
  id: T;
  label: string;
}

export interface CharacterHairConfig {
  styleId: CharacterHairStyleId;
  colorHex: string;
}

export interface CharacterFaceConfig {
  faceShape: CharacterFaceShapeId;
  eyeStyle: CharacterEyeStyleId;
  eyeColorHex: string;
  eyebrowStyle: CharacterEyebrowStyleId;
  noseStyle: CharacterNoseStyleId;
  mouthStyle: CharacterMouthStyleId;
  facialDetail: CharacterFacialDetailId;
}

export interface CharacterBodyScaleConfig {
  /** Overall character height scale within safe gameplay bounds [0.88, 1.14]. */
  heightScale: number;
  /** Torso/shoulder/limb X-Z build proportion within safe bounds [0.90, 1.12]. */
  proportionScale: number;
}

/**
 * Decoupled, serializable visual composition shared by Player & NPC rigs.
 * Separates Base Body, Skin Tone, Face, Hair (socketed), Body Scale, and Starter Outfit.
 */
export interface CharacterAppearanceConfig {
  version: 1;
  baseBodyId: CharacterBaseBodyId;
  skinToneId: CharacterSkinToneId;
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

export const CHARACTER_APPEARANCE_VERSION = 1;
export const BASE_MODEL_HEIGHT_METERS = 1.89;
export const BASE_STANDING_COLLIDER_HEIGHT_METERS = 1.85;
export const BASE_PLAYER_EYE_HEIGHT_METERS = 1.54;
export const BASE_CAMERA_FOCUS_HEIGHT_METERS = 1.0;
export const BASE_TITLE_FOCUS_HEIGHT_METERS = 1.1;

export const MIN_HEIGHT_SCALE = 0.88;
export const MAX_HEIGHT_SCALE = 1.14;
export const MIN_PROPORTION_SCALE = 0.9;
export const MAX_PROPORTION_SCALE = 1.12;

export const CHARACTER_HAIR_STYLES: readonly CharacterHairStyleSpec[] = [
  {
    id: 'short_swept',
    label: 'Corte Lateral',
    description: 'Franja inclinada com volume clássico de aventureiro.',
    externalAssetId: null,
  },
  {
    id: 'spiky_wanderer',
    label: 'Mechas Rebeldes',
    description: 'Camadas pontiagudas no topo e costeletas marcadas.',
    externalAssetId: null,
  },
  {
    id: 'long_flowing',
    label: 'Cabelo Longo',
    description: 'Fios longos descendo pelas costas e laterais.',
    externalAssetId: null,
  },
  {
    id: 'braided_crown',
    label: 'Trança Nórdica',
    description: 'Coroa trançada presa na nuca com caimento firme.',
    externalAssetId: null,
  },
  {
    id: 'cropped_crest',
    label: 'Crista Curta',
    description: 'Laterais raspadas com faixa central elevada.',
    externalAssetId: null,
  },
  {
    id: 'none',
    label: 'Sem Cabelo',
    description: 'Cabeça lisa sem mechas sobre o crânio.',
    externalAssetId: null,
  },
];

export const CHARACTER_HAIR_COLORS: readonly CharacterPaletteOption[] = [
  { id: 'chestnut', label: 'Castanho Nogueira', hex: '#5c3a23' },
  { id: 'charcoal', label: 'Preto Carvão', hex: '#232026' },
  { id: 'honey_blond', label: 'Loiro Mel', hex: '#c7974a' },
  { id: 'forge_auburn', label: 'Ruivo Forja', hex: '#9b4326' },
  { id: 'nordic_silver', label: 'Prata Nórdica', hex: '#b6c2cf' },
  { id: 'frost_white', label: 'Branco Neve', hex: '#e4e9ef' },
];

export const CHARACTER_SKIN_TONES: readonly CharacterSkinToneSpec[] = [
  {
    id: 'dawn_fair',
    label: 'Claro Alvorada',
    baseHex: '#ead0b8',
    shadowHex: '#d4b49a',
    highlightHex: '#f5dec9',
  },
  {
    id: 'classic_warm',
    label: 'Bege Clássico',
    baseHex: '#d6b394',
    shadowHex: '#c49d7d',
    highlightHex: '#e4c3a4',
  },
  {
    id: 'golden_ochre',
    label: 'Dourado Solar',
    baseHex: '#c5976d',
    shadowHex: '#ab7d55',
    highlightHex: '#d4a77d',
  },
  {
    id: 'terracotta_bronze',
    label: 'Bronze Terracota',
    baseHex: '#ab744e',
    shadowHex: '#925e3b',
    highlightHex: '#bc845d',
  },
  {
    id: 'umber_chestnut',
    label: 'Castanho Quente',
    baseHex: '#84563a',
    shadowHex: '#6c422a',
    highlightHex: '#966547',
  },
  {
    id: 'deep_ebony',
    label: 'Ébano Profundo',
    baseHex: '#563626',
    shadowHex: '#41271a',
    highlightHex: '#674330',
  },
];

export const CHARACTER_EYE_COLORS: readonly CharacterPaletteOption[] = [
  { id: 'amber_brown', label: 'Castanho Âmbar', hex: '#63391f' },
  { id: 'fjord_blue', label: 'Azul Fiorde', hex: '#2b6cb0' },
  { id: 'emerald_green', label: 'Verde Floresta', hex: '#2f7a52' },
  { id: 'steel_gray', label: 'Cinza Aço', hex: '#5a6b7c' },
  { id: 'runic_gold', label: 'Dourado Rúnico', hex: '#c78d28' },
  { id: 'arcane_violet', label: 'Violeta Arcano', hex: '#6b46a8' },
];

export const CHARACTER_FACE_SHAPES: readonly CharacterTraitOption<CharacterFaceShapeId>[] = [
  { id: 'balanced', label: 'Equilibrado' },
  { id: 'square_jaw', label: 'Maxilar Forte' },
  { id: 'soft_oval', label: 'Rosto Suave' },
  { id: 'angular_warden', label: 'Traços Marcantes' },
];

export const CHARACTER_EYE_STYLES: readonly CharacterTraitOption<CharacterEyeStyleId>[] = [
  { id: 'determined', label: 'Determinado' },
  { id: 'calm', label: 'Sereno' },
  { id: 'sharp', label: 'Olhar Firme' },
  { id: 'bright', label: 'Expressivo' },
];

export const CHARACTER_EYEBROW_STYLES: readonly CharacterTraitOption<CharacterEyebrowStyleId>[] = [
  { id: 'arched', label: 'Arqueadas' },
  { id: 'thick', label: 'Espessas' },
  { id: 'stern', label: 'Cerradas' },
  { id: 'subtle', label: 'Discretas' },
];

export const CHARACTER_NOSE_STYLES: readonly CharacterTraitOption<CharacterNoseStyleId>[] = [
  { id: 'classic', label: 'Clássico' },
  { id: 'button', label: 'Curto' },
  { id: 'aquiline', label: 'Alongado' },
];

export const CHARACTER_MOUTH_STYLES: readonly CharacterTraitOption<CharacterMouthStyleId>[] = [
  { id: 'neutral', label: 'Neutra' },
  { id: 'confident_smirk', label: 'Meio Sorriso' },
  { id: 'serious', label: 'Séria' },
  { id: 'warm_smile', label: 'Sorriso Leve' },
];

export const CHARACTER_FACIAL_DETAILS: readonly CharacterTraitOption<CharacterFacialDetailId>[] = [
  { id: 'none', label: 'Nenhum' },
  { id: 'freckles', label: 'Sardas' },
  { id: 'scar', label: 'Cicatriz' },
  { id: 'war_paint', label: 'Pintura Nórdica' },
];

export function createDefaultCharacterAppearance(): CharacterAppearanceConfig {
  return {
    version: CHARACTER_APPEARANCE_VERSION,
    baseBodyId: 'player_teste_modelo',
    skinToneId: 'classic_warm',
    hair: {
      styleId: 'short_swept',
      colorHex: CHARACTER_HAIR_COLORS[0].hex,
    },
    face: {
      faceShape: 'balanced',
      eyeStyle: 'determined',
      eyeColorHex: CHARACTER_EYE_COLORS[1].hex,
      eyebrowStyle: 'arched',
      noseStyle: 'classic',
      mouthStyle: 'neutral',
      facialDetail: 'none',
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
    skinToneId: config.skinToneId,
    hair: { ...config.hair },
    face: { ...config.face },
    bodyScale: { ...config.bodyScale },
    starterOutfitId: config.starterOutfitId,
  };
}

export function getSkinToneSpec(skinToneId: CharacterSkinToneId): CharacterSkinToneSpec {
  return (
    CHARACTER_SKIN_TONES.find((t) => t.id === skinToneId) ?? CHARACTER_SKIN_TONES[1]
  );
}

export function getHairStyleSpec(styleId: CharacterHairStyleId): CharacterHairStyleSpec {
  return (
    CHARACTER_HAIR_STYLES.find((s) => s.id === styleId) ?? CHARACTER_HAIR_STYLES[0]
  );
}

export function sanitizeHexColor(raw: unknown, fallbackHex: string): string {
  if (typeof raw !== 'string') return fallbackHex;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return fallbackHex;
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

function isOneOf<T extends string>(val: unknown, list: readonly { id: T }[]): val is T {
  return typeof val === 'string' && list.some((entry) => entry.id === val);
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
    baseBodyId:
      r.baseBodyId === 'procedural_fallback' ? 'procedural_fallback' : 'player_teste_modelo',
    skinToneId: isOneOf(r.skinToneId, CHARACTER_SKIN_TONES)
      ? r.skinToneId
      : def.skinToneId,
    hair: {
      styleId: isOneOf(rawHair.styleId, CHARACTER_HAIR_STYLES)
        ? rawHair.styleId
        : def.hair.styleId,
      colorHex: sanitizeHexColor(rawHair.colorHex, def.hair.colorHex),
    },
    face: {
      faceShape: isOneOf(rawFace.faceShape, CHARACTER_FACE_SHAPES)
        ? rawFace.faceShape
        : def.face.faceShape,
      eyeStyle: isOneOf(rawFace.eyeStyle, CHARACTER_EYE_STYLES)
        ? rawFace.eyeStyle
        : def.face.eyeStyle,
      eyeColorHex: sanitizeHexColor(rawFace.eyeColorHex, def.face.eyeColorHex),
      eyebrowStyle: isOneOf(rawFace.eyebrowStyle, CHARACTER_EYEBROW_STYLES)
        ? rawFace.eyebrowStyle
        : def.face.eyebrowStyle,
      noseStyle: isOneOf(rawFace.noseStyle, CHARACTER_NOSE_STYLES)
        ? rawFace.noseStyle
        : def.face.noseStyle,
      mouthStyle: isOneOf(rawFace.mouthStyle, CHARACTER_MOUTH_STYLES)
        ? rawFace.mouthStyle
        : def.face.mouthStyle,
      facialDetail: isOneOf(rawFace.facialDetail, CHARACTER_FACIAL_DETAILS)
        ? rawFace.facialDetail
        : def.face.facialDetail,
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
    a.skinToneId === b.skinToneId &&
    a.hair.styleId === b.hair.styleId &&
    a.hair.colorHex === b.hair.colorHex &&
    a.face.faceShape === b.face.faceShape &&
    a.face.eyeStyle === b.face.eyeStyle &&
    a.face.eyeColorHex === b.face.eyeColorHex &&
    a.face.eyebrowStyle === b.face.eyebrowStyle &&
    a.face.noseStyle === b.face.noseStyle &&
    a.face.mouthStyle === b.face.mouthStyle &&
    a.face.facialDetail === b.face.facialDetail &&
    a.bodyScale.heightScale === b.bodyScale.heightScale &&
    a.bodyScale.proportionScale === b.bodyScale.proportionScale
  );
}

/**
 * Reusable NPC visual builder helper — produces modular CharacterAppearanceConfig
 * compatible with the same CharacterRig pipeline without coupling to player state.
 */
export function createNpcAppearancePreset(
  archetype: 'villager' | 'guard' | 'artisan' | 'scholar',
  overrides?: Partial<CharacterAppearanceConfig>,
): CharacterAppearanceConfig {
  const base = createDefaultCharacterAppearance();
  if (archetype === 'guard') {
    base.hair = { styleId: 'cropped_crest', colorHex: CHARACTER_HAIR_COLORS[1].hex };
    base.face.faceShape = 'square_jaw';
    base.face.eyebrowStyle = 'stern';
    base.face.facialDetail = 'scar';
    base.bodyScale = { heightScale: 1.06, proportionScale: 1.08 };
  } else if (archetype === 'artisan') {
    base.hair = { styleId: 'braided_crown', colorHex: CHARACTER_HAIR_COLORS[3].hex };
    base.face.mouthStyle = 'confident_smirk';
    base.skinToneId = 'golden_ochre';
    base.bodyScale = { heightScale: 0.98, proportionScale: 1.04 };
  } else if (archetype === 'scholar') {
    base.hair = { styleId: 'long_flowing', colorHex: CHARACTER_HAIR_COLORS[4].hex };
    base.face.faceShape = 'soft_oval';
    base.face.eyeStyle = 'calm';
    base.face.mouthStyle = 'warm_smile';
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
