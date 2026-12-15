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
  | 'general';

export const OFFICIAL_ASSET_DIRECTORIES: readonly string[] = [
  'characters',
  'creatures',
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
}

export interface MfsDocument {
  format: string;
  version: string;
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
    materials?: MfsMaterialDef[] | Record<string, MfsMaterialDef>;
    layers?: Array<{
      id: string;
      name: string;
      visible?: boolean;
      locked?: boolean;
    }>;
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
  convertedFormat: 'GLB';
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
