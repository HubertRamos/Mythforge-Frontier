export type OfficialAssetCategory =
  | 'characters'
  | 'creatures'
  | 'weapons'
  | 'tools'
  | 'armor'
  | 'items'
  | 'furniture'
  | 'stations'
  | 'buildings'
  | 'environment';

export type OfficialAssetSubcategory =
  | 'consumables'
  | 'resources'
  | 'herbivores'
  | 'predators'
  | 'amphibians'
  | 'birds'
  | 'aquatic'
  | 'extraordinary'
  | 'general';

export const OFFICIAL_ASSET_DIRECTORIES: readonly string[] = [
  'characters',
  'characters/player',
  'characters/player/base/body',
  'characters/player/face',
  'characters/player/hair',
  'characters/player/equipment',
  'creatures',
  'creatures/herbivores',
  'creatures/herbivores/deer',
  'creatures/herbivores/boar',
  'creatures/herbivores/hare',
  'creatures/herbivores/aurochs',
  'creatures/predators',
  'creatures/predators/wolf',
  'creatures/predators/bear',
  'creatures/predators/stalker',
  'creatures/predators/birds',
  'creatures/predators/birds/eagle',
  'creatures/amphibians',
  'creatures/amphibians/toad',
  'creatures/birds',
  'creatures/birds/songbird',
  'creatures/birds/gull',
  'creatures/aquatic',
  'creatures/aquatic/trout',
  'creatures/aquatic/reef-fish',
  'creatures/aquatic/shark',
  'creatures/aquatic/abyssal-ray',
  'creatures/extraordinary',
  'creatures/extraordinary/golem',
  'creatures/extraordinary/wyvern',
  'weapons',
  'tools',
  'armor',
  'items/consumables',
  'items/resources',
  'furniture',
  'stations',
  'buildings',
  'environment',
];

export type AssetIntegrationStatus =
  | 'imported'
  | 'converted'
  | 'integrated'
  | 'deprecated';

export interface MfsVec3 {
  x: number;
  y: number;
  z: number;
}

export interface MfsMaterialDef {
  id: string;
  name?: string;
  roughness: number;
  metalness: number;
  opacity: number;
  emissive: string;
  emissiveIntensity: number;
}

export interface MfsGroupDef {
  id: string;
  name: string;
  parentId: string | null;
  visible?: boolean;
  locked?: boolean;
  role?: string;
  jointComponentId?: string;
}

export interface MfsRotationRange {
  min: number;
  max: number;
}

export interface MfsJointDef {
  id: string;
  name: string;
  parentJointId: string | null;
  componentId?: string;
  pivot: MfsVec3;
  orientation: MfsVec3;
  enabledAxes?: { x: boolean; y: boolean; z: boolean };
  rotationLimits?: {
    x?: MfsRotationRange;
    y?: MfsRotationRange;
    z?: MfsRotationRange;
  };
}

export interface MfsSkeletonDef {
  rootJointId: string | null;
  joints: MfsJointDef[];
}

export interface MfsAnchorDef {
  id: string;
  kind: string;
  label?: string;
  position: MfsVec3;
  rotation: MfsVec3;
  direction: MfsVec3;
  parentComponentId?: string;
}

export interface MfsColliderDef {
  id: string;
  shape: string;
  center: MfsVec3;
  size: MfsVec3;
}

export interface MfsCategoryData {
  rigProfile?: string;
  baseHeightVoxels?: number;
  prepareJoints?: boolean;
  [key: string]: unknown;
}

export interface MfsAnimationClipDef {
  id?: string;
  name: string;
  duration?: number;
  loop?: boolean;
  tracks?: unknown[];
}

export interface MfsVoxelBox {
  id?: string;
  x: number;
  y: number;
  z: number;
  w?: number;
  h?: number;
  d?: number;
  color: string;
  materialId?: string;
  layerId?: string;
  groupId?: string;
  jointComponentId?: string;
  baseBodyId?: string;
  metadata?: Record<string, unknown>;
}

export interface MfsExpandedVoxel {
  x: number;
  y: number;
  z: number;
  colorHex: number;
  colorString: string;
  materialId: string;
  layerId: string;
  groupId?: string;
  jointComponentId?: string;
}

export interface MfsDocument {
  format: string;
  version: string;
  projectId?: string;
  projectName?: string;
  assetType?: string;
  voxelUnit?: number;
  spatialUnit?: {
    baseUnitCm?: number;
    label?: string;
  };
  transform?: {
    origin?: MfsVec3;
    pivot?: MfsVec3;
    orientation?: MfsVec3;
    scale?: number;
  };
  metadata?: {
    targetGame?: string;
    symmetryX?: boolean;
    materials?: MfsMaterialDef[] | Record<string, MfsMaterialDef>;
    layers?: Array<{
      id: string;
      name: string;
      visible?: boolean;
      locked?: boolean;
    }>;
    groups?: MfsGroupDef[];
    joints?: MfsJointDef[];
    skeleton?: MfsSkeletonDef;
    anchors?: MfsAnchorDef[];
    colliders?: MfsColliderDef[];
    animations?: MfsAnimationClipDef[];
    categoryData?: MfsCategoryData;
  };
  voxels: MfsVoxelBox[];
}

export interface ParsedMfsAsset {
  format: string;
  version: string;
  projectName: string;
  assetType: string;
  voxelUnit: number;
  baseUnitCm: number;
  voxelSizeMeters: number;
  transform: {
    origin: MfsVec3;
    pivot: MfsVec3;
    orientation: MfsVec3;
    scale: number;
  };
  materials: Record<string, MfsMaterialDef>;
  sourceBoxCount: number;
  expandedVoxels: MfsExpandedVoxel[];
  boundsVoxels: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    width: number;
    height: number;
    depth: number;
  };
  dimensionsMeters: {
    width: number;
    height: number;
    depth: number;
  };
  paletteHex: string[];
  materialIds: string[];
  groups: MfsGroupDef[];
  joints: MfsJointDef[];
  skeleton: MfsSkeletonDef | null;
  anchors: MfsAnchorDef[];
  colliders: MfsColliderDef[];
  animations: MfsAnimationClipDef[];
  categoryData: MfsCategoryData | null;
}

export interface ExternalAssetDimensions {
  voxels: { width: number; height: number; depth: number };
  meters: { width: number; height: number; depth: number };
  voxelSizeMeters: number;
  baseUnitCm: number;
  unitVoxelCount: number;
  sourceEntryCount: number;
}

export interface ExternalAssetScaleProfile {
  native: number;
  hand: number;
  worldDrop: number;
  preview: number;
}

export interface ExternalAssetRecord {
  id: string;
  name: string;
  category: OfficialAssetCategory;
  subcategory: OfficialAssetSubcategory;
  visualId: string;
  originalPath: string;
  convertedPath: string;
  sourceFormat: 'MYTHFORGE_MFS';
  convertedFormat: 'GLB' | 'MFS_RIG';
  sourceSchemaVersion: string;
  dimensions: ExternalAssetDimensions;
  scale: ExternalAssetScaleProfile;
  orientationDeg: MfsVec3;
  pivotMode: 'bottom-center' | 'custom';
  materials: string[];
  palette: string[];
  importDate: string;
  version: string;
  status: AssetIntegrationStatus;
  notes?: string;
}
