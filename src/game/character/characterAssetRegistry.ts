import { MfsVec3 } from '../assets/assetTypes';

export type CharacterAssetCategory = 'bodies' | 'hair' | 'face' | 'equipment';
export type CharacterAttachmentSocket = 'hairSocket' | 'faceSocket' | 'headCenter';
export type CharacterAttachmentPivotMode =
  | 'bottom-center'
  | 'bottom-back'
  | 'top-center'
  | 'center'
  | 'mfs-pivot'
  | 'origin';
export type CharacterAttachmentScaleMode = 'studio_to_character' | 'explicit' | 'native';

export interface CharacterAttachmentSpec {
  socket: CharacterAttachmentSocket;
  pivotMode: CharacterAttachmentPivotMode;
  scaleMode: CharacterAttachmentScaleMode;
  scale: number;
  offset: MfsVec3;
  rotationDeg: MfsVec3;
}

export interface CharacterModularAssetEntry {
  id: string;
  name: string;
  description: string;
  category: CharacterAssetCategory;
  path: string;
  format: 'MYTHFORGE_MFS';
  attachment?: CharacterAttachmentSpec;
  status?: string;
}

export interface CharacterAssetManifest {
  schemaVersion: string;
  characterFolder: string;
  headReferenceVoxels: {
    width: number;
    height: number;
    depth: number;
    baseUnitCm: number;
    worldVoxelSizeMeters: number;
  };
  bodies: CharacterModularAssetEntry[];
  hair: CharacterModularAssetEntry[];
  face: CharacterModularAssetEntry[];
  equipment: CharacterModularAssetEntry[];
}

export const CHARACTER_ASSETS_MANIFEST_URL =
  '/assets/models/characters/player/character-assets.json';

export const DEFAULT_HAIR_ATTACHMENT: CharacterAttachmentSpec = {
  socket: 'hairSocket',
  pivotMode: 'bottom-center',
  scaleMode: 'studio_to_character',
  scale: 1,
  offset: { x: 0, y: 0, z: 0 },
  rotationDeg: { x: 0, y: 0, z: 0 },
};

export const DEFAULT_FACE_ATTACHMENT: CharacterAttachmentSpec = {
  socket: 'faceSocket',
  pivotMode: 'bottom-back',
  scaleMode: 'studio_to_character',
  scale: 1,
  offset: { x: 0, y: 0, z: 0 },
  rotationDeg: { x: 0, y: 0, z: 0 },
};

export function createDefaultCharacterAssetManifest(): CharacterAssetManifest {
  return {
    schemaVersion: '1.0.0',
    characterFolder: '/assets/models/characters/player',
    headReferenceVoxels: {
      width: 6,
      height: 6,
      depth: 6,
      baseUnitCm: 0.8,
      worldVoxelSizeMeters: 0.0675,
    },
    bodies: [
      {
        id: 'player_player_modelo',
        name: 'Corpo Base (Novo Humanoide)',
        description: 'Corpo articulado oficial do jogador exportado do MYTHFORGE VOXEL STUDIO.',
        category: 'bodies',
        path: '/assets/models/characters/player/base/body/player_modelo.mfs',
        format: 'MYTHFORGE_MFS',
        status: 'integrated',
      },
    ],
    hair: [
      {
        id: 'cabelo_base',
        name: 'Cabelo Base',
        description:
          'Modelo-base de cabelo (.mfs) com cavidade interna e pivô de encaixe no topo da cabeça.',
        category: 'hair',
        path: '/assets/models/characters/player/hair/cabelo_base.mfs',
        format: 'MYTHFORGE_MFS',
        attachment: {
          ...DEFAULT_HAIR_ATTACHMENT,
          pivotMode: 'mfs-pivot',
        },
      },
    ],
    face: [
      {
        id: 'rosto_base',
        name: 'Rosto Base',
        description:
          'Modelo-base de rosto (.mfs) com sobrancelhas, olhos, nariz e boca alinhados à frente da cabeça.',
        category: 'face',
        path: '/assets/models/characters/player/face/rosto_base.mfs',
        format: 'MYTHFORGE_MFS',
        attachment: { ...DEFAULT_FACE_ATTACHMENT },
      },
    ],
    equipment: [],
  };
}

let activeManifest: CharacterAssetManifest = createDefaultCharacterAssetManifest();
let manifestLoadPromise: Promise<CharacterAssetManifest> | null = null;

function sanitizeVec3(raw: unknown, fallback: MfsVec3): MfsVec3 {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Partial<MfsVec3>;
  return {
    x: typeof r.x === 'number' && Number.isFinite(r.x) ? r.x : fallback.x,
    y: typeof r.y === 'number' && Number.isFinite(r.y) ? r.y : fallback.y,
    z: typeof r.z === 'number' && Number.isFinite(r.z) ? r.z : fallback.z,
  };
}

function sanitizeAttachmentSpec(
  raw: unknown,
  fallback: CharacterAttachmentSpec,
): CharacterAttachmentSpec {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Record<string, unknown>;
  const socket: CharacterAttachmentSocket =
    r.socket === 'hairSocket' || r.socket === 'faceSocket' || r.socket === 'headCenter'
      ? r.socket
      : fallback.socket;
  const pivotMode: CharacterAttachmentPivotMode =
    r.pivotMode === 'bottom-center' ||
    r.pivotMode === 'bottom-back' ||
    r.pivotMode === 'top-center' ||
    r.pivotMode === 'center' ||
    r.pivotMode === 'mfs-pivot' ||
    r.pivotMode === 'origin'
      ? r.pivotMode
      : fallback.pivotMode;
  const scaleMode: CharacterAttachmentScaleMode =
    r.scaleMode === 'studio_to_character' || r.scaleMode === 'explicit' || r.scaleMode === 'native'
      ? r.scaleMode
      : fallback.scaleMode;
  const scale =
    typeof r.scale === 'number' && Number.isFinite(r.scale) && r.scale > 0
      ? r.scale
      : fallback.scale;

  return {
    socket,
    pivotMode,
    scaleMode,
    scale,
    offset: sanitizeVec3(r.offset, fallback.offset),
    rotationDeg: sanitizeVec3(r.rotationDeg, fallback.rotationDeg),
  };
}

function sanitizeCategoryEntries(
  rawList: unknown,
  category: CharacterAssetCategory,
  fallbackList: CharacterModularAssetEntry[],
): CharacterModularAssetEntry[] {
  if (!Array.isArray(rawList)) return fallbackList.map((e) => ({ ...e }));
  const parsed: CharacterModularAssetEntry[] = [];
  const seenIds = new Set<string>();
  const defaultAttachment =
    category === 'hair'
      ? DEFAULT_HAIR_ATTACHMENT
      : category === 'face'
        ? DEFAULT_FACE_ATTACHMENT
        : undefined;

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const filePath = typeof item.path === 'string' ? item.path.trim() : '';
    if (!id || !filePath || seenIds.has(id)) continue;
    seenIds.add(id);
    parsed.push({
      id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id,
      description: typeof item.description === 'string' ? item.description : '',
      category,
      path: filePath,
      format: 'MYTHFORGE_MFS',
      attachment: defaultAttachment
        ? sanitizeAttachmentSpec(item.attachment, defaultAttachment)
        : item.attachment
          ? sanitizeAttachmentSpec(item.attachment, DEFAULT_HAIR_ATTACHMENT)
          : undefined,
      status: typeof item.status === 'string' ? item.status : undefined,
    });
  }

  return parsed.length > 0 || category === 'equipment'
    ? parsed
    : fallbackList.map((e) => ({ ...e }));
}

export function parseCharacterAssetManifest(raw: unknown): CharacterAssetManifest {
  const def = createDefaultCharacterAssetManifest();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const rawHead =
    r.headReferenceVoxels && typeof r.headReferenceVoxels === 'object'
      ? (r.headReferenceVoxels as Record<string, unknown>)
      : {};

  return {
    schemaVersion: typeof r.schemaVersion === 'string' ? r.schemaVersion : def.schemaVersion,
    characterFolder:
      typeof r.characterFolder === 'string' ? r.characterFolder : def.characterFolder,
    headReferenceVoxels: {
      width: typeof rawHead.width === 'number' ? rawHead.width : def.headReferenceVoxels.width,
      height: typeof rawHead.height === 'number' ? rawHead.height : def.headReferenceVoxels.height,
      depth: typeof rawHead.depth === 'number' ? rawHead.depth : def.headReferenceVoxels.depth,
      baseUnitCm:
        typeof rawHead.baseUnitCm === 'number'
          ? rawHead.baseUnitCm
          : def.headReferenceVoxels.baseUnitCm,
      worldVoxelSizeMeters:
        typeof rawHead.worldVoxelSizeMeters === 'number'
          ? rawHead.worldVoxelSizeMeters
          : def.headReferenceVoxels.worldVoxelSizeMeters,
    },
    bodies: sanitizeCategoryEntries(r.bodies, 'bodies', def.bodies),
    hair: sanitizeCategoryEntries(r.hair, 'hair', def.hair),
    face: sanitizeCategoryEntries(r.face, 'face', def.face),
    equipment: sanitizeCategoryEntries(r.equipment, 'equipment', def.equipment),
  };
}

export function getActiveCharacterAssetManifest(): CharacterAssetManifest {
  return activeManifest;
}

export function getCharacterAssetCacheKey(
  category: CharacterAssetCategory,
  id: string,
): string {
  return `char_part::${category}::${id}`;
}

export function listCharacterAssets(
  category: CharacterAssetCategory,
): readonly CharacterModularAssetEntry[] {
  return activeManifest[category];
}

export function getCharacterAssetById(
  category: CharacterAssetCategory,
  id: string | null | undefined,
): CharacterModularAssetEntry | null {
  const list = activeManifest[category];
  if (list.length === 0) return null;
  if (!id) return list[0];
  return list.find((entry) => entry.id === id) ?? list[0];
}

export async function loadCharacterAssetManifest(): Promise<CharacterAssetManifest> {
  if (manifestLoadPromise) return manifestLoadPromise;
  if (typeof fetch !== 'function') {
    return activeManifest;
  }

  manifestLoadPromise = fetch(CHARACTER_ASSETS_MANIFEST_URL, { cache: 'no-store' })
    .then((res) => {
      if (!res.ok) {
        manifestLoadPromise = null;
        return activeManifest;
      }
      return res.json();
    })
    .then((json) => {
      activeManifest = parseCharacterAssetManifest(json);
      return activeManifest;
    })
    .catch(() => {
      manifestLoadPromise = null;
      return activeManifest;
    });

  return manifestLoadPromise;
}

export function setCharacterAssetManifestForTesting(manifest: CharacterAssetManifest): void {
  activeManifest = manifest;
  manifestLoadPromise = Promise.resolve(manifest);
}

export function resetCharacterAssetManifestCache(): void {
  activeManifest = createDefaultCharacterAssetManifest();
  manifestLoadPromise = null;
}
