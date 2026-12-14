import {
  BuildingCategory,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from '../building/buildingTypes';
import { Vec2, Vec3 } from '../core/types';

export type WorldProfile = 'exploration' | 'free_build';

export type CreativeToolMode =
  | 'place'
  | 'select'
  | 'move_group'
  | 'inspect'
  | 'pave_street'
  | 'pave_plaza'
  | 'chop_tree'
  | 'place_blueprint';

export type RotationAxis = 'yaw' | 'pitch' | 'roll';

export type StreetHierarchyKind = 'avenida' | 'rua_principal' | 'rua_secundaria' | 'viela';

export type PavingSurfaceKind = 'cobble' | 'stone' | 'earth' | 'timber';

export interface FreeBuildStreetStroke {
  id: string;
  name: string;
  hierarchy: StreetHierarchyKind;
  surfaceKind: PavingSurfaceKind;
  width: number;
  points: Vec2[];
  createdAt: number;
}

export interface FreeBuildPlazaArea {
  id: string;
  name: string;
  surfaceKind: PavingSurfaceKind;
  centerX: number;
  centerZ: number;
  radius: number;
  createdAt: number;
}

export interface FreeBuildPavingData {
  streets: FreeBuildStreetStroke[];
  plazas: FreeBuildPlazaArea[];
}

export type BuildOperationType =
  | 'place_piece'
  | 'remove_piece'
  | 'move_group'
  | 'duplicate_group'
  | 'rotate_pieces'
  | 'connect_pieces'
  | 'structure_formed'
  | 'story_added'
  | 'room_detected'
  | 'roof_added'
  | 'entrance_added'
  | 'pave_street'
  | 'pave_plaza'
  | 'instantiate_blueprint'
  | 'register_knowledge';

export interface BuildOperationDelta {
  pieceIds?: BuildingPieceId[];
  instanceIds?: string[];
  positions?: Vec3[];
  rotations?: { yaw: number; pitch: number; roll: number }[];
  offset?: Vec3;
  storyLevel?: number;
  roomCount?: number;
  streetId?: string;
  plazaId?: string;
  blueprintId?: string;
  knowledgeType?: 'architectural' | 'urbanistic' | 'neighborhood';
  label?: string;
}

export interface BuildOperationEvent {
  id: string;
  seq: number;
  timestamp: number;
  type: BuildOperationType;
  summary: string;
  actor: 'player' | 'system_analyzer';
  clusterId?: string;
  delta: BuildOperationDelta;
}

export type ArchitecturalCategoryTag =
  | 'residencia'
  | 'oficina'
  | 'comercio'
  | 'taverna'
  | 'templo'
  | 'civico'
  | 'fortificacao'
  | 'ponte_infra'
  | 'outro';

export interface BlueprintPieceEntry {
  localId: string;
  pieceId: BuildingPieceId;
  materialTier: BuildingMaterialTier;
  relPos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  connections: string[];
  culturalAccentHex?: string;
  supportDepth: number;
}

export interface BlueprintStructuralMetrics {
  pieceCount: number;
  floorCount: number;
  storyHeights: number[];
  entranceCount: number;
  windowCount: number;
  stairCount: number;
  enclosedRoomCount: number;
  semiEnclosedZoneCount: number;
  roofPieceCount: number;
  hasRoofCoverage: boolean;
  supportAnchorCount: number;
  verticalSupportCount: number;
  footprintWidth: number;
  footprintDepth: number;
  totalHeight: number;
  accessPoints: Vec3[];
}

export interface BlueprintUrbanContext {
  baseElevation: number;
  terrainSlopeDeg: number;
  nearestStreetId: string | null;
  nearestStreetName: string | null;
  nearestStreetHierarchy: StreetHierarchyKind | null;
  distanceToNearestStreet: number | null;
  streetSetbackMeters: number | null;
  facadeAlignmentDeg: number | null;
  nearbyPlazaCount: number;
  nearbyBuildingCount: number;
  nearestNeighborDistance: number | null;
}

export interface LearnedArchitecturalBlueprint {
  id: string;
  version: number;
  name: string;
  category: ArchitecturalCategoryTag;
  functionLabel: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  sourceSeed: string;
  originReference: Vec3;
  pieces: BlueprintPieceEntry[];
  structural: BlueprintStructuralMetrics;
  urbanContext: BlueprintUrbanContext;
  piecePalette: { pieceId: BuildingPieceId; count: number; category: BuildingCategory }[];
}

export interface ArchitecturalPattern {
  id: string;
  signature: string;
  label: string;
  category: ArchitecturalCategoryTag;
  observedCount: number;
  dominantPieces: BuildingPieceId[];
  typicalFloorCount: number;
  commonConnections: { from: BuildingPieceId; to: BuildingPieceId; count: number }[];
  hasRoof: boolean;
  lastObservedAt: number;
}

export interface UrbanStreetKnowledge {
  id: string;
  name: string;
  hierarchy: StreetHierarchyKind;
  surfaceKind: PavingSurfaceKind;
  width: number;
  lengthMeters: number;
  junctionCount: number;
  frontingBuildingCount: number;
  meanSetbackMeters: number | null;
}

export interface UrbanPlazaKnowledge {
  id: string;
  name: string;
  surfaceKind: PavingSurfaceKind;
  centerX: number;
  centerZ: number;
  radius: number;
  areaSqM: number;
  frontingBuildingCount: number;
}

export interface UrbanLotKnowledge {
  id: string;
  blueprintId: string | null;
  label: string;
  category: ArchitecturalCategoryTag;
  centerX: number;
  centerZ: number;
  footprintWidth: number;
  footprintDepth: number;
  areaSqM: number;
  nearestStreetId: string | null;
  setbackMeters: number | null;
  facingAlignedToStreet: boolean;
  nearestNeighborDist: number | null;
  terrainSlopeDeg: number;
}

export interface LearnedNeighborhoodPattern {
  id: string;
  name: string;
  districtRole:
    | 'nucleo_residencial'
    | 'eixo_comercial'
    | 'bairro_artesanal'
    | 'largo_civico'
    | 'posto_fronteira'
    | 'misto';
  notes: string;
  createdAt: number;
  blueprintIds: string[];
  streetIds: string[];
  plazaIds: string[];
  buildingCount: number;
  meanLotAreaSqM: number;
  meanBuildingSpacing: number | null;
  meanStreetSetback: number | null;
  dominantStreetHierarchy: StreetHierarchyKind | null;
  meanTerrainSlopeDeg: number;
  boundsWidth: number;
  boundsDepth: number;
  compatibleCivilizationArchetypes: string[];
}

export interface KnowledgeEvolutionEntry {
  id: string;
  timestamp: number;
  domain: 'architectural' | 'urbanistic';
  action: 'registered' | 'updated' | 'pattern_extracted';
  targetId: string;
  summary: string;
}

export interface ArchitecturalKnowledgeStore {
  version: number;
  blueprints: LearnedArchitecturalBlueprint[];
  patterns: ArchitecturalPattern[];
  connectionFrequencies: Record<string, number>;
  evolutionLog: KnowledgeEvolutionEntry[];
}

export interface UrbanisticKnowledgeStore {
  version: number;
  streets: UrbanStreetKnowledge[];
  plazas: UrbanPlazaKnowledge[];
  lots: UrbanLotKnowledge[];
  neighborhoodPatterns: LearnedNeighborhoodPattern[];
  alleyCorridorCount: number;
  evolutionLog: KnowledgeEvolutionEntry[];
}

export interface FreeBuildWorldSave {
  version: 1;
  geoLayoutVersion?: number;
  seed: string;
  removedVillageIds: string[];
  preservedPlayerPieces: BuildingInstance[];
  structures: BuildingInstance[];
  paving: FreeBuildPavingData;
  operations: BuildOperationEvent[];
  nextOpSeq: number;
  flySpeedMultiplier: number;
  noclip: boolean;
  cameraState?: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    distance: number;
  };
}

export interface PieceInspectionSnapshot {
  id: string;
  pieceId: BuildingPieceId;
  name: string;
  categoryLabel: string;
  materialTier: BuildingMaterialTier;
  position: Vec3;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  dimensions: { width: number; height: number; depth: number };
  stability: number;
  supportDepth: number;
  supported: boolean;
  connectionsCount: number;
  connectedIds: string[];
}

export interface CreativeHudSnapshot {
  enabled: boolean;
  toolMode: CreativeToolMode;
  rotationAxis: RotationAxis;
  allowFloating: boolean;
  snapEnabled: boolean;
  noclip: boolean;
  flySpeedMultiplier: number;
  walkTestMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selectedIds: string[];
  selectedCount: number;
  movingGroup: boolean;
  inspectedPiece: PieceInspectionSnapshot | null;
  activeBlueprintId: string | null;
  activeBlueprintName: string | null;
  streetHierarchy: StreetHierarchyKind;
  pavingSurface: PavingSurfaceKind;
  streetWidth: number;
  plazaRadius: number;
  activeStreetPointsCount: number;
  streetsCount: number;
  plazasCount: number;
  operationsCount: number;
  recentOperations: BuildOperationEvent[];
  learnedBlueprintsCount: number;
  architecturalPatternsCount: number;
  neighborhoodPatternsCount: number;
  knowledgeVersion: number;
  cameraPos: Vec3;
  statusMessage: string | null;
}

export const CREATIVE_MAX_REACH = 75;
export const DEFAULT_FREE_BUILD_SPAWN: Vec3 = { x: -800, y: 17, z: -1744 };
