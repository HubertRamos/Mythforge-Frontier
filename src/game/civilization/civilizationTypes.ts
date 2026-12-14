import {
  BuildingInstance,
  BuildingMaterialTier,
  SettlementArchitecturalModuleId,
} from '../building/buildingTypes';
import { LandformType } from '../world/worldConfig';
import { EcosystemType } from '../world/ecosystemGenerator';

/**
 * Built-in baseline social organization types plus open string extensibility
 * so future content modules can register new polity models without modifying core schemas.
 */
export type BuiltInSocialOrganizationType =
  | 'tribe'
  | 'clan'
  | 'nomadic'
  | 'community'
  | 'city_state'
  | 'kingdom'
  | 'empire'
  | 'confederation';

export type SocialOrganizationType = BuiltInSocialOrganizationType | (string & {});

export type TerritorialStructureMode =
  | 'hearth_band'
  | 'kin_domain'
  | 'seasonal_corridor'
  | 'local_commons'
  | 'urban_hinterland'
  | 'feudal_realm'
  | 'imperial_provinces'
  | 'league_cantons';

export type LeadershipModelType =
  | 'chieftain_council'
  | 'elder_patriarch_matriarch'
  | 'khan_or_caravan_master'
  | 'elected_assembly'
  | 'magistrate_oligarchy'
  | 'monarchy'
  | 'imperial_court'
  | 'federal_diet';

export type SuccessionMode =
  | 'hereditary'
  | 'elective'
  | 'merit'
  | 'council_selection'
  | 'charismatic_claim'
  | 'federated_rotation';

export type TerritoryOccupationType =
  | 'core'
  | 'influence'
  | 'contested'
  | 'temporary_presence';

export type SettlementScale =
  | 'camp'
  | 'village'
  | 'town'
  | 'city'
  | 'fortress'
  | 'administrative_center'
  | 'specialized';

export type SettlementLifecycleState =
  | 'active'
  | 'growing'
  | 'declining'
  | 'abandoned'
  | 'destroyed'
  | 'conquered';

export type FactionOriginKind = 'established' | 'emergent';

export type SocietyStatus =
  | 'active'
  | 'migrating'
  | 'fragmented'
  | 'declined'
  | 'dissolved';

export type InterFactionStance =
  | 'unknown'
  | 'neutral'
  | 'cautious'
  | 'cooperative'
  | 'tense'
  | 'rivalry'
  | 'vassal_tie';

export type LeaderRole =
  | 'supreme_leader'
  | 'council_elder'
  | 'marshal'
  | 'steward'
  | 'lorekeeper'
  | 'governor'
  | 'frontier_envoy';

export type SimulationDetailTier = 'detailed' | 'regional' | 'macro';

export interface SocialOrganizationArchetype {
  id: SocialOrganizationType;
  displayName: string;
  leadershipModel: LeadershipModelType;
  territorialMode: TerritorialStructureMode;
  allowedSettlementScales: readonly SettlementScale[];
  primaryCapitalScale: SettlementScale;
  mobility: number; // 0 = deeply rooted sedentary, 1 = constant seasonal nomadism
  stabilityBaseline: number; // 0..1 baseline cohesion
  centralization: number; // 0..1 decentralized league -> centralized empire
  preferredMinSettlements: number;
  preferredMaxSettlements: number;
  baseTerritoryRadius: number;
  successionModes: readonly SuccessionMode[];
  governanceRules: {
    taxationCapacity: number; // 0..1
    localAutonomy: number; // 0..1
    expansionDrive: number; // 0..1
    defensiveCohesion: number; // 0..1
  };
  habitatPreferences: {
    freshWaterWeight: number;
    fertilityWeight: number;
    coastWeight: number;
    mineralWeight: number;
    defensibilityWeight: number;
    openSteppeBonus: number;
    highlandBonus: number;
  };
}

/**
 * Ancestry/Lineage descriptor kept cleanly separate from Culture and Polity.
 * Configurable & extensible without locking the world into a fixed fantasy lore list.
 */
export interface AncestryProfile {
  id: string;
  label: string;
  physiologicalTraits: readonly string[];
  environmentalAffinities: readonly EcosystemType[];
  climaticRange: { minTemp: number; maxTemp: number };
  preferredLandforms: readonly LandformType[];
  defaultLongevityYears: number;
}

export interface AncestryShare {
  ancestryId: string;
  proportion: number; // 0..1 summing ~1.0 across society demographics
}

/**
 * Cultural identity descriptor kept cleanly decoupled from biological ancestry and political form.
 */
export interface CulturalIdentity {
  id: string;
  name: string;
  languageFamily: string;
  phoneticRoots: readonly string[];
  traditions: readonly string[];
  customs: readonly string[];
  architecturalStyle: string;
  environmentRelation: 'stewardship' | 'extractive' | 'harmonious' | 'maritime' | 'frontier_adaptable';
  valorizedTraits: readonly string[];
  mapColorHex: string;
}

export interface CultureTemplate {
  id: string;
  label: string;
  languageFamily: string;
  phoneticRoots: readonly string[];
  traditionsPool: readonly string[];
  customsPool: readonly string[];
  architecturalStyles: readonly string[];
  environmentRelation: CulturalIdentity['environmentRelation'];
  valorizedTraits: readonly string[];
  colorPalette: readonly string[];
  biomeAffinity: readonly EcosystemType[];
}

export interface ResourceProfile {
  food: number;
  freshWater: number;
  timber: number;
  stone: number;
  metals: number;
  arcaneCrystals: number;
}

export interface LeaderProfile {
  id: string;
  name: string;
  title: string;
  role: LeaderRole;
  age: number;
  tenureYears: number;
  ancestryId: string;
  traits: readonly string[];
  legitimacy: number; // 0..1
  competence: number; // 0..1
  authorityScore: number; // 0..1
}

export interface SuccessionOutcomeModel {
  primaryRule: SuccessionMode;
  fallbackRule: SuccessionMode;
  designatedHeirIds: readonly string[];
  councilInfluence: number; // 0..1
  fragmentationRisk: number; // 0..1 probability weight of schism/emergent splinter on leader death
}

export interface LeadershipHierarchy {
  organizationType: SocialOrganizationType;
  supremeLeaderId: string;
  councilMemberIds: readonly string[];
  governorAssignments: ReadonlyArray<{ leaderId: string; settlementId: string }>;
  succession: SuccessionOutcomeModel;
}

export interface TerritoryEnvironmentalProfile {
  dominantBiome: EcosystemType;
  dominantLandform: LandformType;
  continentIndex: number;
  continentName: string | null;
  meanElevation: number;
  meanTemperature: number;
  meanMoisture: number;
  soilFertility: number;
  hasFreshWater: boolean;
  hasCoastalAccess: boolean;
  subterraneanProximity: boolean;
}

export interface TerritoryZone {
  id: string;
  ownerSocietyId: string;
  name: string;
  occupationType: TerritoryOccupationType;
  continentIndex: number;
  anchorX: number;
  anchorZ: number;
  /** Organic directional contour radii (8 angular sectors around anchor for non-rigid geography-hugging borders) */
  sectorRadii: readonly number[];
  maxRadius: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  settlementIds: string[];
  knownResources: ResourceProfile;
  environment: TerritoryEnvironmentalProfile;
  contestedWithSocietyIds: string[];
  strategicValue: number; // 0..1
  stability: number; // 0..1
}

export interface SettlementStructuresSummary {
  hearthCamps: number;
  granaries: number;
  workshops: number;
  watchtowers: number;
  palisadeOrWallLevel: number; // 0..3
  harborDocks: number;
  minesOrQuarries: number;
  civicHalls: number;
  shrinesOrObservatories: number;
}

export type SettlementBuildingRole =
  | 'dwelling'
  | 'civic_hall'
  | 'granary'
  | 'workshop'
  | 'harbor_dock'
  | 'mine_headframe'
  | 'watchtower'
  | 'wall_segment'
  | 'gatehouse'
  | 'identity_monument'
  | 'plaza_hearth'
  | 'market_stall'
  | 'tavern_guild'
  | 'garden_park'
  | 'castle_keep'
  | 'castle_wing'
  | 'castle_courtyard'
  | 'castle_overlook'
  | 'bridge_crossing';

export interface SettlementObstacleBox {
  idSuffix?: string;
  localOffsetX: number;
  localOffsetZ: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
  baseOffsetY?: number;
}

export interface SettlementWalkableSurface {
  id: string;
  x: number;
  z: number;
  yaw: number;
  halfWidth: number;
  halfDepth: number;
  /** World Y at local z = +halfDepth (entry/front) and local z = -halfDepth (exit/uphill) */
  yStart: number;
  yEnd: number;
  surfaceKind: 'plaza' | 'stair' | 'ramp' | 'bridge' | 'terrace';
}

export interface SettlementArchitecturalProp {
  id: string;
  kind: SettlementArchitecturalModuleId;
  materialTier: BuildingMaterialTier;
  x: number;
  y: number;
  z: number;
  yaw: number;
  accentHex: string;
  /** Optional collision radius for circular props */
  solidRadius?: number;
  solidHeight?: number;
  /** Optional tight rotated box colliders leaving doorways/archways/streets clear */
  boxObstacles?: SettlementObstacleBox[];
  /** When true, generates physics colliders without spawning a duplicate 3D mesh */
  collisionOnly?: boolean;
  /** True for plaza hearths, fountains, and street lanterns to register warm local light */
  hasWarmLight?: boolean;
}

export interface SettlementRoadSegment {
  id: string;
  kind:
    | 'road_cobble'
    | 'cobble_tile'
    | 'road_timber'
    | 'city_stair_stone'
    | 'city_ramp_stone'
    | 'stone_bridge_arch'
    | 'hydronic_conduit';
  materialTier: BuildingMaterialTier;
  x: number;
  y: number;
  z: number;
  yaw: number;
  accentHex: string;
}

export interface SettlementBuildingBlueprint {
  id: string;
  role: SettlementBuildingRole;
  label: string;
  districtId?: string;
  origin: 'initial' | 'evolved' | 'player';
  state: 'active' | 'upgraded' | 'demolished';
  centerX: number;
  centerY: number;
  centerZ: number;
  yaw: number;
  footprintRadius: number;
  structuralPieces: BuildingInstance[];
  architecturalProps: SettlementArchitecturalProp[];
}

export interface SettlementVegetationExclusion {
  x: number;
  z: number;
  radius: number;
  excludeGroundcover?: boolean;
}

export interface SettlementDistrictAnchor {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  description: string;
}

export interface SettlementPhysicalLayout {
  version: number;
  revision: number;
  materialTier: BuildingMaterialTier;
  accentHex: string;
  plazaX: number;
  plazaY: number;
  plazaZ: number;
  plazaRadius: number;
  footprintRadius?: number;
  districts?: SettlementDistrictAnchor[];
  buildings: SettlementBuildingBlueprint[];
  extraPlayerPieces?: BuildingInstance[];
  roads: SettlementRoadSegment[];
  lanterns: SettlementArchitecturalProp[];
  walkableSurfaces?: SettlementWalkableSurface[];
  vegetationExclusions: SettlementVegetationExclusion[];
}

export interface SettlementRecord {
  id: string;
  societyId: string;
  territoryId: string;
  name: string;
  scale: SettlementScale;
  isCapital: boolean;
  lifecycleState: SettlementLifecycleState;
  x: number;
  y: number;
  z: number;
  continentIndex: number;
  biome: EcosystemType;
  landform: LandformType;
  hasRiverOrLake: boolean;
  hasCoast: boolean;
  hasSubterraneanAccess: boolean;
  population: number;
  housingCapacity: number;
  defenseRating: number; // 0..100
  prosperity: number; // 0..1
  localResources: ResourceProfile;
  structures: SettlementStructuresSummary;
  foundedTick: number;
  physicalLayout: SettlementPhysicalLayout;
}

export interface InterFactionRelation {
  targetSocietyId: string;
  stance: InterFactionStance;
  trustScore: number; // -1..1
  borderFriction: number; // 0..1
  reasonSummary: string;
}

export interface WorldHistoricalEvent {
  id: string;
  tick: number;
  year: number;
  type:
    | 'founding'
    | 'settlement_established'
    | 'settlement_growth'
    | 'territorial_claim'
    | 'frontier_dispute'
    | 'emergent_group_formed'
    | 'leader_succession'
    | 'schism_fragmentation'
    | 'diplomatic_shift';
  primarySocietyId: string;
  secondarySocietyId?: string;
  territoryId?: string;
  settlementId?: string;
  x: number;
  z: number;
  summary: string;
}

export interface CivilizationRecord {
  id: string;
  name: string;
  originKind: FactionOriginKind;
  status: SocietyStatus;
  foundedYear: number;
  originSummary: string;
  organizationType: SocialOrganizationType;
  culturalIdentity: CulturalIdentity;
  ancestryComposition: readonly AncestryShare[];
  estimatedPopulation: number;
  cohesion: number; // 0..1
  autonomyDemand: number; // 0..1
  expansionTendency: number; // 0..1
  survivalResources: ResourceProfile;
  technologies: readonly string[];
  arcaneKnowledge: readonly string[];
  leadership: LeadershipHierarchy;
  leaders: LeaderProfile[];
  territoryIds: string[];
  settlementIds: string[];
  relations: InterFactionRelation[];
  detailTier: SimulationDetailTier;
  lastSimulatedTick: number;
  parentSocietyId?: string;
}

export interface CivilizationPointQueryResult {
  x: number;
  z: number;
  controllingSocietyId: string | null;
  isContested: boolean;
  territories: TerritoryZone[];
  societies: CivilizationRecord[];
  nearbySettlements: SettlementRecord[];
}

export interface CivilizationWorldState {
  version: number;
  generatorVersion: number;
  seed: string;
  worldYear: number;
  simulationTick: number;
  societies: CivilizationRecord[];
  territories: TerritoryZone[];
  settlements: SettlementRecord[];
  historicalEvents: WorldHistoricalEvent[];
}

export interface SerializedCivilizationState {
  version: number;
  geoLayoutVersion?: number;
  generatorVersion: number;
  seed: string;
  worldYear: number;
  simulationTick: number;
  nextIdSeq: number;
  societies: CivilizationRecord[];
  territories: TerritoryZone[];
  settlements: SettlementRecord[];
  historicalEvents: WorldHistoricalEvent[];
}
