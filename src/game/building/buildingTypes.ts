import { Vec3 } from '../core/types';

export type BuildingMaterialTier = 'wood' | 'stone' | 'metal' | 'arcane';

export type BuildingPieceId =
  | 'foundation'
  | 'pillar'
  | 'wall'
  | 'doorframe'
  | 'door'
  | 'floor'
  | 'stair'
  | 'roof';

export type BuildingCategory =
  | 'fundacoes'
  | 'suportes'
  | 'paredes'
  | 'pisos_tetos'
  | 'acesso'
  | 'coberturas';

export type BuildingSupportRole =
  | 'anchor'
  | 'vertical_support'
  | 'span_support'
  | 'dependent'
  | 'attachment';

export type SnapSocketType =
  | 'foundation_side'
  | 'foundation_top_center'
  | 'foundation_edge'
  | 'foundation_corner'
  | 'pillar_top'
  | 'pillar_wall'
  | 'pillar_floor'
  | 'wall_top'
  | 'wall_side'
  | 'wall_floor'
  | 'wall_corner'
  | 'door_slot'
  | 'floor_side'
  | 'floor_edge'
  | 'floor_top'
  | 'floor_corner'
  | 'stair_top_floor'
  | 'stair_top_stair';

export interface SnapSocketDef {
  id: string;
  socketType: SnapSocketType;
  acceptsTypes: readonly BuildingPieceId[];
  localPos: Vec3;
  localYaw: number;
  providesSupport: boolean;
  /** How rotation behaves when snapped to this socket */
  rotationMode: 'quarter' | 'flip180' | 'locked';
}

export interface BuildingColliderBoxDef {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
  /** If true, blocks horizontal character/enemy movement only when player feet are below blockThresholdY */
  isStepBlocked?: boolean;
  /** Only active when door is closed */
  onlyWhenClosed?: boolean;
}

export interface BuildingPieceDef {
  id: BuildingPieceId;
  name: string;
  shortName: string;
  category: BuildingCategory;
  categoryLabel: string;
  description: string;
  materialTier: BuildingMaterialTier;
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
  supportRole: BuildingSupportRole;
  canPlaceOnTerrain: boolean;
  rotatesInFreeMode: boolean;
  sockets: readonly SnapSocketDef[];
  colliders: readonly BuildingColliderBoxDef[];
}

export type SettlementArchitecturalModuleId =
  | 'plaza_paving'
  | 'road_cobble'
  | 'road_timber'
  | 'city_stair_stone'
  | 'city_ramp_stone'
  | 'stone_bridge_arch'
  | 'hydronic_conduit'
  | 'terrace_plinth'
  | 'hearth_fire'
  | 'fountain_plaza'
  | 'lantern_post'
  | 'palisade_wall'
  | 'stone_curtain_wall'
  | 'gate_arch'
  | 'smithy_forge'
  | 'storage_crates'
  | 'nomad_yurt'
  | 'dock_pier'
  | 'mine_headframe'
  | 'shrine_sanctuary'
  | 'celestial_observatory'
  | 'cultural_totem'
  | 'banner_standard'
  | 'house_l_wing'
  | 'townhouse_cantilever'
  | 'house_courtyard_villa'
  | 'house_timber_cottage'
  | 'artisan_loft_house'
  | 'market_stall_awning'
  | 'guildhall_tavern'
  | 'artisan_windmill_forge'
  | 'archive_observatory'
  | 'garden_pergola'
  | 'castle_keep_hall'
  | 'castle_gallery_wing'
  | 'castle_gate_portico'
  | 'castle_overlook_terrace'
  | 'castle_courtyard_fountain';

export interface BuildingInstance {
  id: string;
  pieceId: BuildingPieceId;
  materialTier: BuildingMaterialTier;
  position: Vec3;
  yaw: number;
  connections: string[];
  supported: boolean;
  supportDepth: number;
  stability: number; // 0..1
  /** For doors: open vs closed state */
  isOpen?: boolean;
  /** Optional cultural accent hex color for settlement-built modular structures */
  culturalAccentHex?: string;
  /** Optional owning settlement ID when streamed from CivilizationWorldManager */
  settlementId?: string;
  /** Optional logical building ID within settlement blueprint */
  settlementBuildingId?: string;
}

export interface SnapCandidate {
  hostId: string;
  hostPieceId: BuildingPieceId;
  socketId: string;
  socketType: SnapSocketType;
  position: Vec3;
  yaw: number;
  providesSupport: boolean;
  distanceToCursor: number;
}

export type PlacementMode = 'snap' | 'free';

export interface PlacementValidationResult {
  valid: boolean;
  reason: string | null;
  hasSurface: boolean;
  hasSupport: boolean;
  stability: number;
  supportDepth: number;
  connectedIds: string[];
}

export interface BuildingPreviewState {
  visible: boolean;
  pieceId: BuildingPieceId | null;
  mode: PlacementMode;
  position: Vec3;
  yaw: number;
  heightOffset: number;
  snapCandidate: SnapCandidate | null;
  validation: PlacementValidationResult;
}

export interface BuildingBarSlotHudView {
  slotIndex: number; // 0..8
  pieceId: BuildingPieceId | null;
  name: string | null;
  shortName: string | null;
  category: BuildingCategory | null;
}

export interface BuildingTargetInfo {
  id: string;
  pieceId: BuildingPieceId;
  name: string;
  stability: number;
  isDoor: boolean;
  isDoorOpen: boolean;
}

export interface BuildingHudSnapshot {
  active: boolean;
  catalogOpen: boolean;
  snapEnabled: boolean;
  placementCancelled: boolean;
  placementMode: PlacementMode;
  selectedBarIndex: number;
  selectedPieceId: BuildingPieceId | null;
  selectedPieceName: string | null;
  selectedPieceCategory: string | null;
  heightOffset: number;
  rotationDeg: number;
  isValidPlacement: boolean;
  invalidReason: string | null;
  snappedToName: string | null;
  placedCount: number;
  infiniteResources: boolean;
  environmentLabel: string;
  barSlots: readonly BuildingBarSlotHudView[];
  targetBuilding: BuildingTargetInfo | null;
  statusBanner: string | null;
}

export const BUILDING_CELL_SIZE = 3.0;
export const BUILDING_WALL_HEIGHT = 2.6;
export const BUILDING_FOUNDATION_HEIGHT = 0.65;
export const BUILDING_FLOOR_THICKNESS = 0.22;
export const BUILDING_WALL_THICKNESS = 0.28;
export const BUILDING_PILLAR_SIZE = 0.36;
export const BUILDING_ROOF_HEIGHT = 1.45;
export const BUILDING_MAX_REACH = 14.5;
export const BUILDING_SNAP_RADIUS = 2.15;
