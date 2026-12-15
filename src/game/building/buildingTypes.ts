import { Vec3 } from '../core/types';

export type BuildingMaterialTier = 'wood' | 'stone' | 'metal' | 'arcane';

export type BuildingPieceId =
  // 1. Fundações e Estruturas (6: 3 originais + 3 novas)
  | 'foundation'
  | 'foundation_stone'
  | 'foundation_elevated'
  | 'foundation_octagonal'
  | 'foundation_bastion'
  | 'foundation_plaza'
  // 2. Paredes e Fachadas (12)
  | 'wall'
  | 'wall_stone'
  | 'wall_plaster'
  | 'wall_timber_tudor'
  | 'half_wall'
  | 'window_wall'
  | 'window_wall_wide'
  | 'wall_arch_window'
  | 'doorframe'
  | 'doorframe_double'
  | 'wall_gable'
  | 'wall_battlement'
  | 'wall_tall_timber'
  | 'wall_tall_plaster'
  | 'wall_tall_stone'
  | 'window_wall_tall'
  | 'doorframe_tall'
  | 'wall_gable_wide'
  | 'wall_fortress_tall'
  | 'wall_connectable'
  | 'wall_hall_lancet'
  | 'wall_storefront_wide'
  // 3. Portas e Janelas (16)
  | 'door'
  | 'door_ornate'
  | 'door_double'
  | 'door_iron_fortified'
  | 'door_tall'
  | 'gate_double_grand'
  | 'gate_portcullis_grand'
  | 'window_small'
  | 'window_large'
  | 'window_arched'
  | 'window_shuttered'
  | 'window_tall_mullioned'
  | 'gate_portcullis'
  | 'window_lancet'
  | 'window_rose'
  | 'window_rose_grand'
  // 4. Telhados (18)
  | 'roof'
  | 'roof_steep'
  | 'roof_gable'
  | 'roof_corner'
  | 'roof_hip_inner'
  | 'roof_ridge'
  | 'roof_eave'
  | 'roof_conical'
  | 'roof_pyramid'
  | 'roof_octagonal'
  | 'roof_dormer'
  | 'roof_spire'
  | 'roof_gable_wide'
  | 'roof_steep_wide'
  | 'roof_hip_tall'
  | 'roof_corner_tall'
  | 'roof_conical_grand'
  | 'roof_cupola_lantern'
  // 5. Pisos e Pavimentos (7)
  | 'floor'
  | 'floor_stone'
  | 'floor_cobble'
  | 'floor_marble'
  | 'floor_grate'
  | 'floor_trapdoor'
  | 'floor_octagonal'
  // 6. Escadas e Conexões (10)
  | 'stair'
  | 'stair_stone'
  | 'stair_grand'
  | 'stair_spiral'
  | 'stair_tall_hall'
  | 'stair_ceremonial_wide'
  | 'stair_spiral_tall'
  | 'ladder_wood'
  | 'ramp_stone'
  | 'bridge_span'
  // 7. Varandas e Sacadas (6: 2 originais + 4 novas)
  | 'balcony'
  | 'railing'
  | 'balcony_stone'
  | 'gallery_overhang'
  | 'parapet_crenellated'
  | 'machicolation_parapet'
  // 8. Elementos Estruturais (14)
  | 'pillar'
  | 'pillar_stone'
  | 'beam_horizontal'
  | 'structural_corner'
  | 'column_ornate'
  | 'column_marble'
  | 'arch'
  | 'arch_pointed_gothic'
  | 'buttress'
  | 'vault_rib'
  | 'gatehouse_arch_wide'
  | 'colonnade_arch_tall'
  | 'pillar_monumental'
  | 'vault_hammerbeam'
  // 9. Elementos Ornamentais (7: 3 originais + 4 novas)
  | 'cornice'
  | 'facade_ornament'
  | 'chimney'
  | 'banner_standard'
  | 'brazier_standing'
  | 'lantern_post'
  | 'gargoyle_corbel'
  // 10. Componentes Arquitetônicos Especiais (6 existentes + 9 funcionais de base)
  | 'market_stall'
  | 'market_counter'
  | 'shop_awning'
  | 'awning_wide'
  | 'fountain_basin'
  | 'hearth_fireplace'
  | 'chest_storage'
  | 'bed_camp'
  | 'station_workbench'
  | 'station_campfire'
  | 'station_forge'
  | 'station_alchemy'
  | 'station_carpentry'
  | 'station_tailoring'
  | 'station_engineering';

export interface BuildingMaterialCostEntry {
  itemId: string;
  quantity: number;
}

export type BuildingCategory =
  | 'fundacoes'
  | 'paredes'
  | 'muralhas'
  | 'aberturas'
  | 'coberturas'
  | 'pisos'
  | 'escadas'
  | 'varandas'
  | 'estruturais'
  | 'ornamentais'
  | 'especiais';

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
  | 'foundation_stair'
  | 'pillar_top'
  | 'pillar_wall'
  | 'pillar_floor'
  | 'wall_top'
  | 'wall_side'
  | 'wall_floor'
  | 'wall_corner'
  | 'wall_facade'
  | 'door_slot'
  | 'window_slot'
  | 'floor_side'
  | 'floor_edge'
  | 'floor_top'
  | 'floor_corner'
  | 'stair_top_floor'
  | 'stair_top_stair'
  | 'roof_ridge_slot'
  | 'roof_eave_slot'
  | 'roof_side'
  | 'roof_top';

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
  /** Optional local Y-axis rotation relative to the structure yaw (used for octagonal slabs) */
  offsetYaw?: number;
  /** If true, blocks horizontal character/enemy movement only when player feet are below blockThresholdY */
  isStepBlocked?: boolean;
  /** Only active when door is closed */
  onlyWhenClosed?: boolean;
}

export type MultiAnchorLayoutKind =
  | 'edge_linear'
  | 'bay_grid'
  | 'stair_edge'
  | 'facade_linear';

export interface MultiAnchorFootprint {
  /** Modular 3.0m bays spanned along the piece's local X axis */
  cols: number;
  /** Modular 3.0m bays spanned along the piece's local Z axis */
  rows: number;
  /** Local bay anchor offsets around (0, 0, 0) computed from cols × rows × BUILDING_CELL_SIZE */
  anchors: readonly Vec3[];
  /** Structural alignment family used by multi-anchor snapping and validation */
  layoutKind: MultiAnchorLayoutKind;
}

export interface SnapAnchorPointResult {
  worldPos: Vec3;
  matched: boolean;
  hostId: string | null;
  socketId: string | null;
}

export interface SnapAnchorEvaluation {
  requiredCount: number;
  matchedCount: number;
  allMatched: boolean;
  anchors: readonly SnapAnchorPointResult[];
}

export interface BuildingPieceDef {
  id: BuildingPieceId;
  name: string;
  shortName: string;
  category: BuildingCategory;
  categoryLabel: string;
  description: string;
  materialTier: BuildingMaterialTier;
  materialCost?: readonly BuildingMaterialCostEntry[];
  dimensions: {
    width: number;
    height: number;
    depth: number;
  };
  supportRole: BuildingSupportRole;
  canPlaceOnTerrain: boolean;
  rotatesInFreeMode: boolean;
  multiAnchorFootprint?: MultiAnchorFootprint;
  sockets: readonly SnapSocketDef[];
  colliders: readonly BuildingColliderBoxDef[];
}

export type SettlementArchitecturalModuleId =
  | 'plaza_paving'
  | 'road_cobble'
  | 'cobble_tile'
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
  /** Optional multi-axis rotation in radians (Creative / Free Building Mode) */
  pitch?: number;
  roll?: number;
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
  /** Deterministic neighbor-arm topology signature for experimental auto-connecting walls */
  connectableWallSignature?: string;
  /** Exact resources actually paid by the player when placing this piece (used for accurate refunds) */
  paidMaterials?: readonly BuildingMaterialCostEntry[];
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
  anchorEvaluation?: SnapAnchorEvaluation;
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
  anchorEvaluation?: SnapAnchorEvaluation;
}

export interface BuildingPreviewState {
  visible: boolean;
  pieceId: BuildingPieceId | null;
  mode: PlacementMode;
  position: Vec3;
  yaw: number;
  pitch?: number;
  roll?: number;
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
  pitchDeg?: number;
  rollDeg?: number;
  activeRotationAxis?: 'yaw' | 'pitch' | 'roll';
  creativeMode?: boolean;
  isValidPlacement: boolean;
  invalidReason: string | null;
  snappedToName: string | null;
  snapAnchorsRequired?: number;
  snapAnchorsMatched?: number;
  placedCount: number;
  infiniteResources: boolean;
  experimentalConnectableWalls?: boolean;
  environmentLabel: string;
  barSlots: readonly BuildingBarSlotHudView[];
  targetBuilding: BuildingTargetInfo | null;
  statusBanner: string | null;
  selectedPieceCost?: readonly {
    itemId: string;
    itemName: string;
    required: number;
    available: number;
  }[];
}

export const BUILDING_CELL_SIZE = 3.0;
export const BUILDING_WALL_HEIGHT = 2.6;
export const BUILDING_TALL_WALL_HEIGHT = 3.6;
export const BUILDING_MONUMENTAL_WALL_HEIGHT = 5.2;
export const BUILDING_HALF_WALL_HEIGHT = 1.3;
export const BUILDING_FOUNDATION_HEIGHT = 0.65;
export const BUILDING_ELEVATED_FOUNDATION_HEIGHT = 1.3;
export const BUILDING_PLAZA_HEIGHT = 0.28;
export const BUILDING_FLOOR_THICKNESS = 0.22;
export const BUILDING_WALL_THICKNESS = 0.28;
export const BUILDING_PILLAR_SIZE = 0.36;
export const BUILDING_ROOF_HEIGHT = 1.45;
export const BUILDING_STEEP_ROOF_HEIGHT = 2.15;
export const BUILDING_TALL_ROOF_HEIGHT = 2.2;
export const BUILDING_WIDE_ROOF_HEIGHT = 2.4;
export const BUILDING_WIDE_STEEP_ROOF_HEIGHT = 3.2;
export const BUILDING_CONICAL_ROOF_HEIGHT = 2.65;
export const BUILDING_GRAND_CONICAL_ROOF_HEIGHT = 5.2;
export const BUILDING_CUPOLA_ROOF_HEIGHT = 2.8;
export const BUILDING_PYRAMID_ROOF_HEIGHT = 1.85;
export const BUILDING_BATTLEMENT_HEIGHT = 3.2;
export const BUILDING_MACHICOLATION_HEIGHT = 1.45;
export const BUILDING_RAMP_HEIGHT = 1.3;
export const BUILDING_OCTAGON_WALL_APOTHEM = BUILDING_CELL_SIZE / (2 * Math.tan(Math.PI / 8));
export const BUILDING_OCTAGON_VERTEX_RADIUS = BUILDING_CELL_SIZE / (2 * Math.sin(Math.PI / 8));
export const BUILDING_OCTAGON_OUTER_APOTHEM = BUILDING_OCTAGON_WALL_APOTHEM + 0.26;
export const BUILDING_OCTAGON_OUTER_RADIUS = BUILDING_OCTAGON_OUTER_APOTHEM / Math.cos(Math.PI / 8);
export const BUILDING_OCTAGON_ROOF_HEIGHT = 2.95;
export const BUILDING_MAX_REACH = 14.5;
export const BUILDING_SNAP_RADIUS = 2.15;
