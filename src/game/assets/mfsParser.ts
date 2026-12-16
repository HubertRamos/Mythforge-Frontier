import {
  MfsAnchorDef,
  MfsAnimationClipDef,
  MfsCategoryData,
  MfsColliderDef,
  MfsDocument,
  MfsExpandedVoxel,
  MfsGroupDef,
  MfsJointDef,
  MfsMaterialDef,
  MfsSkeletonDef,
  MfsVec3,
  ParsedMfsAsset,
} from './assetTypes';

export const MFS_SUPPORTED_FORMAT = 'MYTHFORGE_MFS';

const DEFAULT_MATERIAL: MfsMaterialDef = {
  id: 'mat_default',
  name: 'Padrão',
  roughness: 0.72,
  metalness: 0.04,
  opacity: 1,
  emissive: '#000000',
  emissiveIntensity: 0,
};

export function parseCssHexColor(color: string | undefined, fallbackHex = 0xf1f5f9): number {
  if (!color || typeof color !== 'string') return fallbackHex;
  const cleaned = color.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return Number.parseInt(cleaned, 16);
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0];
    const g = cleaned[1];
    const b = cleaned[2];
    return Number.parseInt(`${r}${r}${g}${g}${b}${b}`, 16);
  }
  return fallbackHex;
}

export function normalizeHexString(colorHex: number): string {
  return `#${(colorHex & 0xffffff).toString(16).padStart(6, '0')}`;
}

function readVec3(raw: Partial<MfsVec3> | undefined, fallback: MfsVec3): MfsVec3 {
  return {
    x: typeof raw?.x === 'number' && Number.isFinite(raw.x) ? raw.x : fallback.x,
    y: typeof raw?.y === 'number' && Number.isFinite(raw.y) ? raw.y : fallback.y,
    z: typeof raw?.z === 'number' && Number.isFinite(raw.z) ? raw.z : fallback.z,
  };
}

function parseJointList(rawJoints: unknown): MfsJointDef[] {
  if (!Array.isArray(rawJoints)) return [];
  const joints: MfsJointDef[] = [];
  for (let i = 0; i < rawJoints.length; i++) {
    const raw = rawJoints[i] as Partial<MfsJointDef> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    joints.push({
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : raw.id,
      parentJointId: typeof raw.parentJointId === 'string' ? raw.parentJointId : null,
      componentId: typeof raw.componentId === 'string' ? raw.componentId : undefined,
      pivot: readVec3(raw.pivot, { x: 0, y: 0, z: 0 }),
      orientation: readVec3(raw.orientation, { x: 0, y: 0, z: 0 }),
      enabledAxes: raw.enabledAxes
        ? {
            x: Boolean(raw.enabledAxes.x),
            y: Boolean(raw.enabledAxes.y),
            z: Boolean(raw.enabledAxes.z),
          }
        : undefined,
      rotationLimits: raw.rotationLimits ? { ...raw.rotationLimits } : undefined,
    });
  }
  return joints;
}

function parseGroupList(rawGroups: unknown): MfsGroupDef[] {
  if (!Array.isArray(rawGroups)) return [];
  const groups: MfsGroupDef[] = [];
  for (let i = 0; i < rawGroups.length; i++) {
    const raw = rawGroups[i] as Partial<MfsGroupDef> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    groups.push({
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : raw.id,
      parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
      visible: typeof raw.visible === 'boolean' ? raw.visible : true,
      locked: typeof raw.locked === 'boolean' ? raw.locked : false,
      role: typeof raw.role === 'string' ? raw.role : undefined,
      jointComponentId:
        typeof raw.jointComponentId === 'string' ? raw.jointComponentId : undefined,
    });
  }
  return groups;
}

function parseAnchorList(rawAnchors: unknown): MfsAnchorDef[] {
  if (!Array.isArray(rawAnchors)) return [];
  const anchors: MfsAnchorDef[] = [];
  for (let i = 0; i < rawAnchors.length; i++) {
    const raw = rawAnchors[i] as Partial<MfsAnchorDef> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    anchors.push({
      id: raw.id,
      kind: typeof raw.kind === 'string' ? raw.kind : 'socket',
      label: typeof raw.label === 'string' ? raw.label : undefined,
      position: readVec3(raw.position, { x: 0, y: 0, z: 0 }),
      rotation: readVec3(raw.rotation, { x: 0, y: 0, z: 0 }),
      direction: readVec3(raw.direction, { x: 0, y: 0, z: 1 }),
      parentComponentId:
        typeof raw.parentComponentId === 'string' ? raw.parentComponentId : undefined,
    });
  }
  return anchors;
}

function parseColliderList(rawColliders: unknown): MfsColliderDef[] {
  if (!Array.isArray(rawColliders)) return [];
  const colliders: MfsColliderDef[] = [];
  for (let i = 0; i < rawColliders.length; i++) {
    const raw = rawColliders[i] as Partial<MfsColliderDef> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    colliders.push({
      id: raw.id,
      shape: typeof raw.shape === 'string' ? raw.shape : 'capsule',
      center: readVec3(raw.center, { x: 0, y: 0, z: 0 }),
      size: readVec3(raw.size, { x: 1, y: 1, z: 1 }),
    });
  }
  return colliders;
}

function parseAnimationList(rawAnims: unknown): MfsAnimationClipDef[] {
  if (!Array.isArray(rawAnims)) return [];
  const clips: MfsAnimationClipDef[] = [];
  for (let i = 0; i < rawAnims.length; i++) {
    const raw = rawAnims[i] as Partial<MfsAnimationClipDef> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string') continue;
    clips.push({
      id: typeof raw.id === 'string' ? raw.id : undefined,
      name: raw.name,
      duration: typeof raw.duration === 'number' ? raw.duration : undefined,
      loop: typeof raw.loop === 'boolean' ? raw.loop : undefined,
      tracks: Array.isArray(raw.tracks) ? raw.tracks : undefined,
    });
  }
  return clips;
}

export function parseMfsDocument(raw: unknown): ParsedMfsAsset {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Documento .mfs inválido: objeto JSON esperado.');
  }
  const doc = raw as Partial<MfsDocument>;
  if (doc.format !== MFS_SUPPORTED_FORMAT) {
    throw new Error(
      `Formato .mfs não suportado: "${String(doc.format ?? 'desconhecido')}". Esperado "${MFS_SUPPORTED_FORMAT}".`,
    );
  }
  if (!Array.isArray(doc.voxels) || doc.voxels.length === 0) {
    throw new Error('Documento .mfs não contém voxels válidos.');
  }

  const voxelUnit =
    typeof doc.voxelUnit === 'number' && Number.isFinite(doc.voxelUnit) && doc.voxelUnit > 0
      ? doc.voxelUnit
      : 1;
  const baseUnitCm =
    typeof doc.spatialUnit?.baseUnitCm === 'number' &&
    Number.isFinite(doc.spatialUnit.baseUnitCm) &&
    doc.spatialUnit.baseUnitCm > 0
      ? doc.spatialUnit.baseUnitCm
      : 0.8;
  const transformScale =
    typeof doc.transform?.scale === 'number' &&
    Number.isFinite(doc.transform.scale) &&
    doc.transform.scale > 0
      ? doc.transform.scale
      : 1;

  const voxelSizeMeters = baseUnitCm * 0.01 * voxelUnit * transformScale;

  const materials: Record<string, MfsMaterialDef> = {};
  const rawMaterials = doc.metadata?.materials ?? {};
  const materialEntries = Array.isArray(rawMaterials)
    ? rawMaterials.map((mat, idx) => [String(mat?.id || idx), mat] as const)
    : Object.entries(rawMaterials);
  for (const [key, mat] of materialEntries) {
    if (!mat || typeof mat !== 'object') continue;
    const resolvedId = mat.id || key;
    materials[resolvedId] = {
      id: resolvedId,
      name: mat.name || resolvedId,
      roughness:
        typeof mat.roughness === 'number' && Number.isFinite(mat.roughness)
          ? Math.max(0, Math.min(1, mat.roughness))
          : 0.72,
      metalness:
        typeof mat.metalness === 'number' && Number.isFinite(mat.metalness)
          ? Math.max(0, Math.min(1, mat.metalness))
          : 0.04,
      opacity:
        typeof mat.opacity === 'number' && Number.isFinite(mat.opacity)
          ? Math.max(0, Math.min(1, mat.opacity))
          : 1,
      emissive: typeof mat.emissive === 'string' ? mat.emissive : '#000000',
      emissiveIntensity:
        typeof mat.emissiveIntensity === 'number' && Number.isFinite(mat.emissiveIntensity)
          ? Math.max(0, mat.emissiveIntensity)
          : 0,
    };
  }

  const groups = parseGroupList(doc.metadata?.groups);
  const groupToComponent = new Map<string, string>();
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.jointComponentId) {
      groupToComponent.set(g.id, g.jointComponentId);
    }
  }

  const joints = parseJointList(doc.metadata?.joints);
  const rawSkeleton = doc.metadata?.skeleton;
  let skeleton: MfsSkeletonDef | null = null;
  if (rawSkeleton && typeof rawSkeleton === 'object') {
    const skelJoints = parseJointList(rawSkeleton.joints);
    skeleton = {
      rootJointId:
        typeof rawSkeleton.rootJointId === 'string' ? rawSkeleton.rootJointId : null,
      joints: skelJoints.length > 0 ? skelJoints : joints,
    };
  } else if (joints.length > 0) {
    const rootJoint = joints.find((j) => !j.parentJointId);
    skeleton = {
      rootJointId: rootJoint?.id ?? joints[0].id,
      joints,
    };
  }

  const anchors = parseAnchorList(doc.metadata?.anchors);
  const colliders = parseColliderList(doc.metadata?.colliders);
  const animations = parseAnimationList(doc.metadata?.animations);
  const categoryData: MfsCategoryData | null =
    doc.metadata?.categoryData && typeof doc.metadata.categoryData === 'object'
      ? { ...doc.metadata.categoryData }
      : null;

  // Expand box primitives (w, h, d) into unit voxel grid cells
  const cellMap = new Map<string, MfsExpandedVoxel>();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const paletteSet = new Set<string>();
  const usedMaterials = new Set<string>();

  for (let i = 0; i < doc.voxels.length; i++) {
    const box = doc.voxels[i] as (typeof doc.voxels)[number] | undefined;
    if (!box || typeof box.x !== 'number' || typeof box.y !== 'number' || typeof box.z !== 'number') {
      continue;
    }
    const bx = Math.round(box.x);
    const by = Math.round(box.y);
    const bz = Math.round(box.z);
    const bw = Math.max(1, Math.round(box.w ?? 1));
    const bh = Math.max(1, Math.round(box.h ?? 1));
    const bd = Math.max(1, Math.round(box.d ?? 1));
    const colorHex = parseCssHexColor(box.color, 0xf1f5f9);
    const colorString = normalizeHexString(colorHex);
    const materialId = box.materialId || 'mat_default';
    const layerId = box.layerId || 'layer_main';
    const groupId = typeof box.groupId === 'string' ? box.groupId : undefined;
    const jointComponentId =
      typeof box.jointComponentId === 'string'
        ? box.jointComponentId
        : groupId
          ? groupToComponent.get(groupId)
          : undefined;
    if (!materials[materialId]) {
      materials[materialId] = { ...DEFAULT_MATERIAL, id: materialId };
    }

    paletteSet.add(colorString);
    usedMaterials.add(materialId);

    for (let dx = 0; dx < bw; dx++) {
      for (let dy = 0; dy < bh; dy++) {
        for (let dz = 0; dz < bd; dz++) {
          const vx = bx + dx;
          const vy = by + dy;
          const vz = bz + dz;
          if (vx < minX) minX = vx;
          if (vx > maxX) maxX = vx;
          if (vy < minY) minY = vy;
          if (vy > maxY) maxY = vy;
          if (vz < minZ) minZ = vz;
          if (vz > maxZ) maxZ = vz;
          cellMap.set(`${vx},${vy},${vz}`, {
            x: vx,
            y: vy,
            z: vz,
            colorHex,
            colorString,
            materialId,
            layerId,
            groupId,
            jointComponentId,
          });
        }
      }
    }
  }

  const expandedVoxels = Array.from(cellMap.values());
  if (expandedVoxels.length === 0) {
    throw new Error('Nenhuma célula voxel unitária encontrada após expansão.');
  }

  const widthVoxels = maxX - minX + 1;
  const heightVoxels = maxY - minY + 1;
  const depthVoxels = maxZ - minZ + 1;

  return {
    format: doc.format,
    version: String(doc.version ?? '1.0.0'),
    projectName: doc.projectName || 'Ativo MFS',
    assetType: doc.assetType || 'item',
    voxelUnit,
    baseUnitCm,
    voxelSizeMeters,
    transform: {
      origin: readVec3(doc.transform?.origin, { x: 0, y: 0, z: 0 }),
      pivot: readVec3(doc.transform?.pivot, { x: 0, y: 0, z: 0 }),
      orientation: readVec3(doc.transform?.orientation, { x: 0, y: 0, z: 0 }),
      scale: transformScale,
    },
    materials,
    sourceBoxCount: doc.voxels.length,
    expandedVoxels,
    boundsVoxels: {
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      width: widthVoxels,
      height: heightVoxels,
      depth: depthVoxels,
    },
    dimensionsMeters: {
      width: Number((widthVoxels * voxelSizeMeters).toFixed(6)),
      height: Number((heightVoxels * voxelSizeMeters).toFixed(6)),
      depth: Number((depthVoxels * voxelSizeMeters).toFixed(6)),
    },
    paletteHex: Array.from(paletteSet),
    materialIds: Array.from(usedMaterials),
    groups,
    joints,
    skeleton,
    anchors,
    colliders,
    animations,
    categoryData,
  };
}

export function parseMfsText(jsonText: string): ParsedMfsAsset {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(
      `Falha ao ler JSON do arquivo .mfs: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return parseMfsDocument(parsed);
}
