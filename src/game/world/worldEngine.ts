import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from '../audio/soundEngine';
import { BuildingManager } from '../building/buildingManager';
import { BuildingModelLibrary, createBuildingModelLibrary } from '../building/buildingModels';
import {
  BUILDING_PIECES,
  getCraftingStationTypeForPiece,
  isBedPiece,
  isChestPiece,
  isCraftingStationPiece,
} from '../building/buildingCatalog';
import { raycastBuildingAim } from '../building/buildingRaycast';
import { BuildingInstance, BuildingPieceId } from '../building/buildingTypes';
import {
  BuildingInteriorEvaluation,
  ContextualCameraPriorityState,
  createContextualCameraPriorityState,
  evaluateBuildingInteriorState,
  stepContextualCameraPriority,
} from '../building/interiorDetection';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import {
  FreeCameraPose,
  FreeFlightSpatialQuery,
  FreeWorldCameraController,
  WorldCameraScalePreset,
} from '../camera/freeWorldCamera';
import {
  DEFAULT_CAMERA_CONFIG,
  IsometricCameraController,
} from '../camera/isometricCamera';
import { RangedAimCameraController } from '../camera/rangedAimCamera';
import {
  CharacterAppearanceConfig,
  sanitizeCharacterAppearance,
  serializeCharacterAppearance,
} from '../character/characterAppearance';
import {
  loadActiveCharacterAppearance,
  loadCharacterAppearanceForSeed,
  saveCharacterAppearanceForSeed,
} from '../character/characterAppearancePersistence';
import { loadCharacterAssetManifest } from '../character/characterAssetRegistry';
import {
  applyDamageToPlayer,
  applyPlayerAppearance,
  cancelActiveWeaponActions,
  commandAttack,
  commandCancelRangedAim,
  commandCancelSpecialCharge,
  commandDodge,
  commandJump,
  commandReleaseAttack,
  commandSetAimRay,
  commandSetDefending,
  commandSetMoveDirection,
  commandSetSwimBoost,
  commandSetSwimVertical,
  commandShiftRoot,
  commandSpecialPress,
  commandSpecialRelease,
  commandTriggerToolSwing,
  commandUseEquippedConsumable,
  createPlayerCharacter,
  getPlayerProgressionLevel,
  healPlayerCharacter,
  PlayerCharacter,
  syncPlayerEquipmentStats,
} from '../character/playerCharacter';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { stepCombatSimulation } from '../combat/combatSystem';
import { calculateCombatDamage } from '../combat/damageSystem';
import { createProjectileWorld, ProjectileWorld } from '../combat/projectileSystem';
import {
  recordUnarmedPracticeHit,
  sanitizeUnarmedProgressionState,
  serializeUnarmedProgression,
} from '../combat/unarmedTechniques';
import {
  FREE_BUILD_CONFIG,
  GameEnvironmentConfig,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import {
  ArchitecturalCategoryTag,
  CREATIVE_MAX_REACH,
  CreativeHudSnapshot,
  CreativeToolMode,
  DEFAULT_FREE_BUILD_SPAWN,
  FreeBuildPavingData,
  FreeBuildPlazaArea,
  FreeBuildStreetStroke,
  FreeBuildWorldSave,
  LearnedArchitecturalBlueprint,
  LearnedNeighborhoodPattern,
  PavingSurfaceKind,
  PieceInspectionSnapshot,
  RotationAxis,
  StreetHierarchyKind,
  WorldProfile,
} from '../learning/freeBuildTypes';
import {
  FREE_BUILD_MOD_STORAGE_PREFIX,
  FREE_BUILD_PLAYER_STORAGE_PREFIX,
  loadFreeBuildWorldSave,
  PEDRALVA_VILLAGE_SETTLEMENT_ID,
  saveFreeBuildWorldSave,
} from '../learning/freeBuildEnvironment';
import {
  computePlazaWorldBounds,
  computeStreetWorldBounds,
  isPointOnFreeBuildPaving,
} from '../learning/freeBuildPaving';
import { CreativeUndoHistory } from '../learning/undoHistory';
import { ArchitecturalOperationRecorder } from '../learning/architecturalRecorder';
import {
  extractArchitecturalBlueprint,
  instantiateArchitecturalBlueprint,
} from '../learning/architecturalBlueprint';
import {
  analyzeUrbanLayout,
  extractNeighborhoodPattern,
} from '../learning/urbanAnalyzer';
import { CivilizationKnowledgeBase } from '../learning/knowledgeBase';
import {
  advanceFixedAccumulator,
  cameraInputToWorldDir,
  clamp,
  FIXED_SIM_DT,
  intersectRayHorizontalPlane,
  lerp,
} from '../core/math';
import {
  ContextualInteractableSelection,
  ContextualWorldInteractableRef,
  selectContextualInteractable,
} from '../core/contextualInteraction';
import {
  ArenaBounds,
  ChestModalSnapshot,
  DamagePopupHudView,
  DeathBackpackModalSnapshot,
  GamePhase,
  HUDStateSnapshot,
  InventoryArmorVisualView,
  MerchantModalSnapshot,
  ObstacleShape,
  QuestDialogueModalSnapshot,
  RespawnAnchorHudView,
  SpecialAttackKey,
  StarterQuestHudView,
  TerraformingHudSnapshot,
  TerrainZone,
  WorkbenchHudSnapshot,
  WorldQuestMapMarker,
} from '../core/types';
import { CRAFTING_OPERATIONS, getWorkbenchRecipeById } from '../crafting/craftingOperations';
import {
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import {
  createInitialRecipeDiscoveryState,
  loadRecipeDiscoveryState,
  RecipeDiscoveryState,
  saveRecipeDiscoveryState,
  unlockRecipesTriggeredByItem,
} from '../crafting/recipeDiscovery';
import {
  buildStationRecipeBookSnapshot,
  StationRecipeBookSnapshot,
} from '../crafting/stationRecipeBook';
import {
  buildStarterCampStations,
  cancelAndExitWorkbenchSession,
  clearWorkbenchGridSlots,
  collectWorkbenchOutput,
  computeWorkbenchStandPose,
  createInitialWorkbenchSession,
  enterWorkbenchSession,
  getSelectedHotbarCraftMaterial,
  interactWithWorkbenchWorkSlot,
  jumpWorkbenchBookToPage,
  returnGrabbedMaterialToInventory,
  returnMaterialFromWorkbenchSlot,
  selectWorkbenchBookGuideRecipe,
  setWorkbenchRecipeBookOpen,
  startWorkbenchCraftingOperation,
  stepWorkbenchSession,
  toggleWorkbenchRecipeBook,
  turnWorkbenchBookPage,
  withdrawMaterialFromHotbarSlot,
  WorkbenchSessionState,
  WorkbenchStationRecord,
} from '../crafting/workbenchSession';
import { SentinelEnemy } from '../enemies/sentinelEnemy';
import {
  addItemToBackpack,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  buildCharacterArmorVisualState,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  buildInventoryHudSnapshot,
  canFitItemInBackpack,
  clampOfficialHotbarIndex,
  computeEquippedStatSummary,
  consumeItemFromInventory,
  consumeSelectedHotbarItem,
  countItemInInventory,
  craftRecipeInInventory,
  damageEquippedTool,
  getEffectiveCombatWeaponDefinition,
  getEquippedItem,
  getEquippedWeaponDefinition,
  getStackAtLocation,
  InventorySlotLocation,
  isBuildingToolEquipped,
  isTerraformingToolEquipped,
  moveOrSwapInventorySlots,
  OFFICIAL_HOTBAR_SLOT_COUNT,
  quickTransferInventorySlot,
  restorePlayerInventoryFromSerialized,
  selectHotbarSlot,
  serializePlayerInventory,
  setInventorySlotDirect,
  splitInventoryStack,
} from '../equipment/equipmentSystem';
import {
  abandonStarterQuest,
  acceptStarterQuest,
  collectStarterParcel,
  completeStarterQuest,
  createInitialStarterProgressionState,
  getStarterMerchantCatalog,
  getStarterQuestObjectiveText,
  PedralvaProgressionPlacements,
  purchaseStarterMerchantItem,
  resolvePedralvaProgressionPlacements,
  sanitizeStarterProgressionSave,
  STARTER_MERCHANT_ID,
  STARTER_MERCHANT_NAME,
  STARTER_PARCEL_ID,
  STARTER_PARCEL_NAME,
  STARTER_QUEST_GIVER_ID,
  STARTER_QUEST_GIVER_NAME,
  STARTER_QUEST_REWARD_COINS,
  STARTER_QUEST_TITLE,
  StarterProgressionState,
} from '../progression/starterProgression';
import { InputManager } from '../input/inputManager';
import { CRAFTING_RECIPES } from '../inventory/craftingRecipes';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import {
  getItemDefinition,
  ITEM_REGISTRY,
  resolveConsumableHealAmount,
} from '../inventory/itemRegistry';
import { AnimationController } from '../rendering/animationController';
import {
  applyArmorVisualState,
  applyCharacterAppearance,
  buildCharacterRig,
  CharacterRig,
} from '../rendering/characterModel';
import { SelectionOutlineController } from '../rendering/selectionOutline';
import { createProceduralTextures, ProceduralTextureSet } from '../rendering/materials';
import {
  createWorldOceanMaterial,
  WorldOceanMaterialHandle,
  WorldWaterAtmosphereState,
} from '../rendering/worldOceanMaterial';
import { WorldInlandWaterRenderer } from '../rendering/worldInlandWater';
import { QuadtreeTerrainStats, WorldQuadtreeTerrain } from '../rendering/worldTerrainMesh';
import { WorldTerrainAtmosphereState } from '../rendering/worldTerrainMaterial';
import {
  WorldGroundMistRenderer,
  WorldSunShaftRenderer,
} from '../rendering/worldGroundMist';
import { WorldPostProcessingPipeline } from '../rendering/worldPostProcessing';
import {
  VegetationStreamingManager,
  VegetationStreamingStats,
} from '../rendering/vegetationRenderer';
import {
  ActiveExplosiveCharge,
  TerraformingVisualTarget,
  TreeAimVisualTarget,
  WorldTerraformingRenderer,
} from '../rendering/worldTerraformingRenderer';
import { FaunaRenderer, FaunaRenderStats } from '../rendering/faunaRenderer';
import { FaunaManager, FaunaSimulationStats } from '../fauna/faunaAI';
import {
  FAUNA_CATALOG,
  FaunaBehaviorState,
  FaunaSpeciesId,
} from '../fauna/faunaCatalog';
import { FaunaBiologicalNeeds, HabitatSuitability } from '../fauna/faunaEcology';
import { resolveFaunaKillDrops } from '../fauna/faunaDrops';
import { FaunaActor } from '../fauna/faunaPopulation';
import {
  countAvailableFillMaterials,
  detonateExplosiveAt,
  evaluateToolCompatibility,
  GeologicalDropContext,
  getMaterialMiningProfile,
  getTerraformingToolSpec,
  LevelingFillInventoryAccess,
  performExcavationHit,
  performProgressiveLevelStep,
  VoxelDamageTracker,
} from '../terrain/terraformingSystem';
import {
  getTreeAxeSpec,
  getTreeSpeciesLabel,
  TreeDamageTracker,
  TreeRaycastHit,
  WOODCUTTER_AXE_SPEC,
} from '../terrain/treeFellingSystem';
import { WorldDropManager } from '../terrain/worldDropSystem';
import {
  buildBiomeMineralOutcropsForRegion,
  buildStarterMineralOutcrops,
  evaluateFloraForageAttempt,
  evaluateRockNodeHarvestAttempt,
  evaluateTreeHarvestAttempt,
  getRockPropHarvestProfile,
  MineralOutcropNode,
  raycastMineralOutcrops,
  ResourceNodeDamageTracker,
} from '../terrain/resourceNodeSystem';
import { ResourceNodeRenderer } from '../rendering/resourceNodeRenderer';
import { DeathBackpackRenderer } from '../rendering/deathBackpackRenderer';
import { StarterProgressionRenderer } from '../rendering/starterProgressionRenderer';
import {
  applyWorkbenchArmIkToRig,
  computeWorkbenchCameraPose,
  WorkbenchRenderer,
} from '../rendering/workbenchRenderer';
import { VegetationInstanceRecord } from './vegetationPlacement';
import {
  buildBowArrowSpawnRequest,
  computeBowOrigin,
  getActiveBowComboStep,
  getBowComboStepByIndex,
  predictBowTrajectoryImpact,
} from '../weapons/bowWeapon';
import { getActiveComboStep, SWORD_COMBO_STEPS } from '../weapons/swordWeapon';
import {
  computeScaledChargeValues,
  getActiveSpecialSpec,
  resolveArrowRainTargetPoint,
} from '../weapons/specialAttacks';
import { PLAYER_INITIAL_YAW, PLAYER_RADIUS } from './arenaData';
import {
  ChunkMotionHint,
  ChunkStreamingManager,
  ChunkStreamingStats,
  raycastVoxelCollider,
} from './chunkSystem';
import {
  ConservativeVisibilitySystem,
  OcclusionMetricsSnapshot,
} from './visibilityOcclusion';
import { ECOSYSTEM_LABELS, EcosystemType } from './ecosystemGenerator';
import { WaterBodyType } from './hydrologyGenerator';
import { WaterSamplerFn } from '../movement/movementSystem';
import {
  AtmosphereFrameInput,
  AtmosphereQualityPreset,
  AtmosphereStatusSnapshot,
  CelestialEventState,
  WorldAtmosphereController,
} from './worldAtmosphere';
import {
  AdaptiveQualityController,
  QUALITY_LADDER,
  QualityLadderTier,
} from './worldQualityController';
import { LocalLightAnchor, WorldLocalLightManager } from './worldLocalLights';
import {
  findVoxelGroundHeight,
  WorldCharacterAnimState,
} from './worldCharacterPhysics';
import {
  DEFAULT_WORLD_SEED,
  LANDFORM_LABELS,
  LandformType,
  MIN_WORLD_Y,
  SEA_LEVEL,
  VoxelMaterialId,
  WORLD_HALF_SIZE,
} from './worldConfig';
import { WorldGeographicModel } from './worldData';
import {
  MapExplorationStats,
  MapLayerMode,
  MapMarker,
  MapMarkerCategory,
  MapPlayerTelemetry,
  WorldMapSystem,
} from './worldMapSystem';
import {
  buildCivilizationTeleportDestinations,
  CivilizationTeleportDestination,
  computeSafeFlightTeleportPose,
  resolveSettlementCharacterSpawn,
} from '../civilization/civilizationTeleport';
import { SettlementBuildingRole } from '../civilization/civilizationTypes';
import { SettlementStreamingManager } from './settlementStreamer';
import {
  clearWorldPlayerState,
  loadWorldPlayerState,
  SavedRespawnAnchor,
  saveWorldPlayerStateWithResult,
} from './worldPlayerPersistence';
import { OpenWorldBuildingStore } from './worldBuildingPersistence';
import {
  DeathBackpackStore,
  resolveSafeDeathBackpackPosition,
} from './deathBackpack';
import {
  CHEST_SLOT_COUNT,
  ChestTransferLocation,
  OpenWorldChestStore,
} from './worldChestPersistence';
import {
  CampfireStore,
  COOKING_FUEL_COST_SECONDS,
  DEFAULT_STARTER_CAMPFIRE_EMBERS_SEC,
} from './campfireSystem';
import { resolveOpenWorldRespawnPose } from './worldRespawn';

const WATER_BODY_LABELS: Record<WaterBodyType, string> = {
  none: '',
  ocean: 'Oceano',
  sea: 'Mar Costeiro',
  lake: 'Lago',
  river: 'Rio',
  waterfall: 'Cachoeira',
  marsh: 'Pântano',
};

export type WorldExploreMode = 'aerial' | 'character';

export interface WorldEngineOptions {
  worldProfile?: WorldProfile;
  environmentConfig?: GameEnvironmentConfig;
  onCreativeHudUpdate?: (snap: CreativeHudSnapshot) => void;
  playerAppearance?: CharacterAppearanceConfig;
}

export interface WorldContinentHudInfo {
  id: string;
  index: number;
  name: string;
  archetype: string;
  centerX: number;
  centerZ: number;
  baseScale: number;
}

export interface WorldPerfTimingsSnapshot {
  frameMs: number;
  cpuUpdateMs: number;
  cullingCpuMs?: number;
  terrainMs: number;
  chunkGenMs: number;
  meshBuildMs: number;
  vegetationMs: number;
  faunaMs: number;
  waterMs: number;
  atmosphereMs: number;
  renderMs: number;
  gpuMs?: number | null;
}

export interface WorldExplorerPerfHudSnapshot {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  jsHeapMb: number | null;
  renderedVoxelChunks: number;
  renderedVoxelSections: number;
  renderedBuildings?: number;
  occlusion?: OcclusionMetricsSnapshot;
  timings: WorldPerfTimingsSnapshot;
}

export interface FaunaInspectorEntry {
  id: string;
  speciesId: FaunaSpeciesId;
  speciesName: string;
  domain: string;
  state: FaunaBehaviorState;
  manualOverride: FaunaBehaviorState | null;
  distanceMeters: number;
  hp: number;
  maxHp: number;
  perceivedTargetLabel: string | null;
  habitatSuitability: HabitatSuitability;
  needs: FaunaBiologicalNeeds;
  mfsLoaded: boolean;
  mfsVoxels: number;
  mfsTriangles: number;
  isDevSpawn: boolean;
}

export interface WorldExplorerHudSnapshot {
  seed: string;
  exploreMode: WorldExploreMode;
  isModeTransitioning: boolean;
  pointerLocked: boolean;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
  yawDeg: number;
  pitchDeg: number;
  isUnderwater: boolean;
  terrainElevationBelow: number;
  activeContinentName: string | null;
  activeLandform: LandformType;
  activeEcosystem: EcosystemType;
  activeEcosystemLabel: string;
  playerX: number | null;
  playerY: number | null;
  playerZ: number | null;
  playerSpeed: number;
  playerAnimState: WorldCharacterAnimState | null;
  playerIsGrounded: boolean;
  continents: readonly WorldContinentHudInfo[];
  civilizationTeleports: readonly CivilizationTeleportDestination[];
  chunkStats: ChunkStreamingStats;
  quadStats: QuadtreeTerrainStats;
  vegetationStats: VegetationStreamingStats;
  faunaStats: FaunaSimulationStats;
  faunaRenderStats?: FaunaRenderStats;
  fps: number;
  timeOfDay: number;
  atmospherePreset: AtmosphereQualityPreset;
  autoQualityEnabled: boolean;
  diagnosticsVisible: boolean;
  faunaDevOpen: boolean;
  faunaDebugOverlay: boolean;
  recoveryMode: boolean;
  recoveryFallbackReason: string | null;
  debugRenderStage: number | null;
  mapOpen: boolean;
  mapStats: MapExplorationStats;
  mapTelemetry: MapPlayerTelemetry;
  mapMarkers: readonly MapMarker[];
  starterQuest?: StarterQuestHudView | null;
  questMarkers?: readonly WorldQuestMapMarker[];
  perf: WorldExplorerPerfHudSnapshot;
}

export interface WorldEnginePerfMetrics {
  environment: 'software-webgl' | 'hardware-webgl';
  exploreMode: WorldExploreMode;
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  jsHeapMb: number | null;
  activeLeafNodes: number;
  loadedVoxelChunks: number;
  loadedVoxelSections: number;
  renderedVoxelChunks: number;
  renderedVoxelSections: number;
  activeTrees: number;
  activeUnderstory: number;
  activeProps: number;
  activeFauna: number;
  renderedFaunaRigs: number;
  loadedSettlements?: number;
  settlementPieces?: number;
  settlementProps?: number;
  renderedBuildings?: number;
  frustumCulledTotal: number;
  occlusionCulledTotal?: number;
  greedyTrianglesSaved?: number;
  gpuMs?: number | null;
  culling?: OcclusionMetricsSnapshot;
  playerPos: { x: number; y: number; z: number } | null;
  playerAnimState: WorldCharacterAnimState | null;
  playerIsGrounded: boolean | null;
  seed: string;
  timeOfDay?: number;
  atmospherePreset?: AtmosphereQualityPreset;
  autoQualityEnabled?: boolean;
  shadowsEnabled?: boolean;
  csmCascades?: number;
  groundMistActiveWisps?: number;
  activeLocalLights?: number;
  postProcessingEnabled?: boolean;
  ssaoActive?: boolean;
  sunRaysActive?: boolean;
  bloomActive?: boolean;
  recoveryFallbackReason?: string | null;
  debugRenderStage?: number | null;
  distanceFogEnabled?: boolean;
  fogNear?: number;
  fogFar?: number;
  timings?: WorldPerfTimingsSnapshot;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return true;
    const ext = probe.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
    const gpu = String(probe.getParameter(param) ?? '');
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const _projScreenMatrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();

const _aPos = new THREE.Vector3();
const _aLook = new THREE.Vector3();
const _aQuat = new THREE.Quaternion();
const _blendMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);

const _raycaster = new THREE.Raycaster();
const _centerNdc = new THREE.Vector2(0, 0);
const _camRayOrigin = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _bowPlaneVec = new THREE.Vector3();
const _hitsReuse: THREE.Intersection[] = [];

const EMPTY_OBJECT_ARRAY: THREE.Object3D[] = [];
const EMPTY_TERRAIN_ZONES: readonly TerrainZone[] = [];
const EMPTY_OBSTACLES: readonly ObstacleShape[] = [];
const EMPTY_ACTORS: readonly SentinelEnemy[] = [];
const EMPTY_RAIN_ZONES: { x: number; y: number; z: number; radius: number; alpha?: number }[] = [];
const WORLD_PLAYABLE_BOUNDS: ArenaBounds = { radius: WORLD_HALF_SIZE - 8 };

/**
 * Main 3D World Engine for Mythforge Frontier.
 * Preserves aerial/submarine exploration while integrating the complete playable character,
 * dual camera systems, inventory, equipment, crafting, building, and combat systems.
 */
export class WorldEngine {
  private readonly container: HTMLElement;
  private readonly onSnapshot: (snap: WorldExplorerHudSnapshot) => void;
  private readonly onHudUpdate?: (snapshot: HUDStateSnapshot) => void;
  private readonly onCreativeHudUpdate?: (snapshot: CreativeHudSnapshot) => void;
  private readonly worldProfile: WorldProfile = 'exploration';
  private readonly isSoftwareGl: boolean;
  private readonly useSoftwareThrottle: boolean;
  private debugRenderStage: number | null = null;
  private presetBeforeRecovery: AtmosphereQualityPreset;
  private stage1BasicMat: THREE.MeshBasicMaterial | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraController: FreeWorldCameraController;
  private readonly isoCamera: IsometricCameraController;
  private readonly rangedAimCam = new RangedAimCameraController();
  private readonly cameraEnv: SceneCameraEnvironment;
  private readonly textures: ProceduralTextureSet;
  private readonly heroRig: CharacterRig;
  private readonly animController: AnimationController;
  private readonly buildingModels: BuildingModelLibrary;
  private readonly buildingManager: BuildingManager;
  private readonly selectionOutline = new SelectionOutlineController(0x7dd3fc);
  private readonly sound = new SoundEngine();
  private readonly input: InputManager;
  private activeContextualInteractable: ContextualInteractableSelection | null = null;
  private readonly environmentConfig: GameEnvironmentConfig = WORLD_EXPLORATION_CONFIG;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;

  private readonly atmosphere: WorldAtmosphereController;
  private readonly postProcessing: WorldPostProcessingPipeline;

  private world: WorldGeographicModel;
  private oceanMatHandle: WorldOceanMaterialHandle;
  private inlandWater: WorldInlandWaterRenderer;
  private chunkStreamer: ChunkStreamingManager;
  private quadTerrain: WorldQuadtreeTerrain;
  private vegetationStreamer: VegetationStreamingManager;
  private settlementStreamer: SettlementStreamingManager;
  private groundMist: WorldGroundMistRenderer;
  private sunShafts: WorldSunShaftRenderer;
  private localLights: WorldLocalLightManager;
  private faunaManager: FaunaManager;
  private faunaRenderer: FaunaRenderer;

  private titleOrbitMode: boolean;
  private exploreMode: WorldExploreMode = 'aerial';
  private phase: GamePhase = 'playing';
  private modeBlend = 0; // 0 = aerial, 1 = character gameplay camera
  private readonly modeTransitionDuration = 0.68;
  private restoreAerialOnExit = true;
  private preservedAerialPose: FreeCameraPose = {
    x: 0,
    y: 6750,
    z: 4750,
    yawDeg: 0,
    pitchDeg: -59,
  };

  private characterSpawned = false;
  private playerAppearance: CharacterAppearanceConfig;
  private player: PlayerCharacter;
  private projectileWorld: ProjectileWorld = createProjectileWorld();
  private inventoryOpen = false;
  private simAccumulator = 0;
  private hitstopTimer = 0;
  private damageDealt = 0;
  private damageTaken = 0;
  private elapsedSeconds = 0;
  private lastFootstepDist = 0;
  private lastHudPushTime = 0;
  private lastHudDirtyKey = '';
  private hadActiveCooldown = false;
  private hadRainZones = false;
  private lastCombatSlotIndex = 0;
  private rangedAimBlocked = false;
  private rangedPredictedScreenX: number | null = null;
  private rangedPredictedScreenY: number | null = null;
  private rangedTargetDistance: number | null = null;
  private bowChargeMidPlayed = false;
  private specialChargeMidPlayed = false;
  private swimStrokeTimer = 0;
  private bubbleSfxTimer = 0;
  private waterfallSfxTimer = 0;
  private readonly voxelDamageTracker = new VoxelDamageTracker();
  private readonly treeDamageTracker = new TreeDamageTracker();
  private readonly resourceNodeDamageTracker = new ResourceNodeDamageTracker();
  private readonly worldDropManager = new WorldDropManager();
  private readonly terraformingRenderer: WorldTerraformingRenderer;
  private readonly resourceNodeRenderer: ResourceNodeRenderer;
  private readonly workbenchRenderer: WorkbenchRenderer;
  private readonly deathBackpackRenderer: DeathBackpackRenderer;
  private readonly starterProgressionRenderer: StarterProgressionRenderer;
  private openWorldBuildings: OpenWorldBuildingStore;
  private deathBackpackStore: DeathBackpackStore;
  private openWorldChests: OpenWorldChestStore;
  private campfireStore: CampfireStore;
  private progressionState: StarterProgressionState = createInitialStarterProgressionState();
  private progressionPlacements: PedralvaProgressionPlacements | null = null;
  private activeQuestModalOpen = false;
  private questModalStatus: string | null = null;
  private activeMerchantModalOpen = false;
  private merchantModalStatus: string | null = null;
  private activeDeathBackpackModalId: string | null = null;
  private deathBackpackModalStatus: string | null = null;
  private activeChestModalId: string | null = null;
  private chestModalStatus: string | null = null;
  private deathHandledForCurrentLife = false;
  private activeRespawnAnchor: SavedRespawnAnchor | null = null;
  private persistenceWarningMsg: string | null = null;
  private starterOutcrops: MineralOutcropNode[] = [];
  private biomeOutcrops: MineralOutcropNode[] = [];
  private lastOutcropSyncX = Number.NaN;
  private lastOutcropSyncZ = Number.NaN;
  private readonly removedStarterOutcropIds = new Set<string>();
  private starterCampWorkbenches: WorkbenchStationRecord[] = [];
  private workbenchStations: WorkbenchStationRecord[] = [];
  private lastSyncedStationStructureVersion = -1;
  private hiddenBuildingStationId: string | null = null;
  private readonly workbenchSession: WorkbenchSessionState = createInitialWorkbenchSession();
  private recipeDiscoveryState: RecipeDiscoveryState = createInitialRecipeDiscoveryState('initial');
  private readonly contextualCameraState: ContextualCameraPriorityState =
    createContextualCameraPriorityState();
  private lastInteriorEval: BuildingInteriorEvaluation = {
    insideBuilding: false,
    hasOverheadShelter: false,
    enclosedDirections: 0,
    enclosedCardinals: 0,
    nearestCeilingY: null,
    shelterPieceId: null,
  };
  private readonly activeExplosives: ActiveExplosiveCharge[] = [];
  private nextExplosiveId = 1;
  private terraformingCooldown = 0;
  private levelTargetY: number | null = null;
  private terraformingStatusMsg: string | null = null;
  private terraformingStatusTimer = 0;
  private terraformingSaveTimer = 0;
  private activeToolAim: {
    ix: number;
    iy: number;
    iz: number;
    mat: VoxelMaterialId;
    nx: number;
    ny: number;
    nz: number;
  } | null = null;
  private activeTreeAim: TreeRaycastHit | null = null;
  private activeRockPropAim: {
    rec: VegetationInstanceRecord;
    anchorY: number;
    radius: number;
    height: number;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null = null;
  private activeOutcropAim: {
    node: MineralOutcropNode;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null = null;
  private activeForageAim: {
    rec: VegetationInstanceRecord;
    anchorY: number;
    radius: number;
    height: number;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null = null;
  private readonly _wbCamPos = new THREE.Vector3();
  private readonly _wbCamLook = new THREE.Vector3();
  private readonly _tpSavedCamPos = new THREE.Vector3();
  private readonly _tpSavedLook = new THREE.Vector3();
  private readonly _creativeNdcReuse = new THREE.Vector2();
  private lastSceneSyncTime = 0;
  private prevCamPosX = Number.NaN;
  private prevCamPosZ = Number.NaN;
  private readonly _camDirTmp = new THREE.Vector3();
  private readonly _motionHintReuse: ChunkMotionHint = {
    vx: 0,
    vz: 0,
    fwdX: 0,
    fwdZ: -1,
    lookaheadStrength: 1,
  };
  private readonly _terrainAtmoStateReuse: WorldTerrainAtmosphereState = {
    cameraPosition: new THREE.Vector3(),
    sunDirection: new THREE.Vector3(0.4, 0.85, 0.3),
    sunColor: new THREE.Color(0xfff1dc),
    indirectSkyColor: new THREE.Color(0x88b4e6),
    indirectGroundColor: new THREE.Color(0x4d4636),
    groundMistColor: new THREE.Color(0xc8dcf0),
    groundMistIntensity: 0.16,
    groundMistMaxElevation: 12,
    groundMistThickness: 14,
    indirectFillScale: 0.24,
  };
  private readonly _waterAtmoStateReuse: WorldWaterAtmosphereState = {
    cameraPosition: new THREE.Vector3(),
    sunDirection: new THREE.Vector3(0.4, 0.85, 0.3),
    sunColor: new THREE.Color(0xfff1dc),
    skyColor: new THREE.Color(0x8cc4f6),
    horizonColor: new THREE.Color(0xc2e2ff),
    reflectionQuality: 1,
  };
  private readonly worldWaterSampler: WaterSamplerFn = (x, z) =>
    this.world.sampleWaterAt(x, z, this.clock.elapsedTime);
  private activeDamagePopups: {
    id: number;
    worldX: number;
    worldY: number;
    worldZ: number;
    amount: number;
    isCritical: boolean;
    isHeavy: boolean;
    isPlayerHurt: boolean;
    isBlocked: boolean;
    age: number;
    duration: number;
  }[] = [];
  private nextPopupId = 1;

  // Reusable working buffers
  private readonly _projVec = new THREE.Vector3();
  private readonly aimRayTargets: THREE.Object3D[] = [];
  private readonly reusableAimCollisionRoots: THREE.Object3D[] = [];
  private readonly reusableVegActorObstacles: ObstacleShape[] = [];
  private readonly reusableActorObstacles: ObstacleShape[] = [];
  private readonly reusableVegProjectileObstacles: ObstacleShape[] = [];
  private readonly reusableProjectileObstacles: ObstacleShape[] = [];
  private readonly reusableCamSolidObstacles: ObstacleShape[] = [];
  private readonly reusableRainZoneViews: {
    x: number;
    y: number;
    z: number;
    radius: number;
    alpha?: number;
  }[] = [];
  private readonly _camFwdReuse = { x: 0, z: -1 };
  private readonly _playerProbePos = { x: 0, y: 0, z: 0 };
  private readonly _playerFocusPos = { x: 0, y: 0, z: 0 };
  private readonly _pinReuse: { x: number; y?: number; z: number; protectedRadiusChunks: number } = {
    x: 0,
    y: undefined,
    z: 0,
    protectedRadiusChunks: 3,
  };
  private readonly _splitAnchorReuse = { x: 0, y: 0, z: 0 };
  private readonly _renderedCountsReuse = { chunks: 0, sections: 0 };
  private readonly _inlandPlayerPosReuse = { x: 0, y: 0, z: 0 };
  private readonly _aerialFaunaPlayerStub = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };
  private readonly _charFaunaPlayerStub = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };
  private readonly _atmoInputReuse: Omit<AtmosphereFrameInput, 'timeOfDay'> = {
    elapsed: 0,
    camX: 0,
    camY: 0,
    camZ: 0,
    focusX: 0,
    focusY: 0,
    focusZ: 0,
    altitudeAboveTerrain: 0,
    terrainElevation: 0,
    ecosystem: 'temperate_forest',
    moisture: 0.5,
    temperature: 0.5,
    waterProximity: 0,
    underwater: false,
    submersionDepth: 0,
    waterSample: null,
    confinementScore: 0,
    fpBlend: 0,
    isRangedAim: false,
    isCharacterMode: false,
    effectiveVegetationRadius: 0,
    effectiveChunkRadius: 0,
    undergroundFactor: 0,
    workbenchBlend: 0,
  };
  private readonly _timingsEma: WorldPerfTimingsSnapshot = {
    frameMs: 16.6,
    cpuUpdateMs: 0,
    cullingCpuMs: 0,
    terrainMs: 0,
    chunkGenMs: 0,
    meshBuildMs: 0,
    vegetationMs: 0,
    faunaMs: 0,
    waterMs: 0,
    atmosphereMs: 0,
    renderMs: 0,
    gpuMs: null,
  };
  private _stepFaunaCpuMs = 0;
  private readonly visibilitySystem = new ConservativeVisibilitySystem();
  private gpuTimerGl: WebGL2RenderingContext | null = null;
  private gpuTimerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private readonly gpuTimerQueries: WebGLQuery[] = [];
  private readonly gpuTimerPending: WebGLQuery[] = [];
  private gpuActiveQuery: WebGLQuery | null = null;
  private gpuMsEma: number | null = null;
  private readonly _perfPlayerPosReuse = { x: 0, y: 0, z: 0 };
  private readonly _perfMetricsReuse: WorldEnginePerfMetrics = {
    environment: 'hardware-webgl',
    exploreMode: 'aerial',
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    jsHeapMb: null,
    activeLeafNodes: 0,
    loadedVoxelChunks: 0,
    loadedVoxelSections: 0,
    renderedVoxelChunks: 0,
    renderedVoxelSections: 0,
    activeTrees: 0,
    activeUnderstory: 0,
    activeProps: 0,
    activeFauna: 0,
    renderedFaunaRigs: 0,
    renderedBuildings: 0,
    frustumCulledTotal: 0,
    occlusionCulledTotal: 0,
    greedyTrianglesSaved: 0,
    gpuMs: null,
    playerPos: null,
    playerAnimState: null,
    playerIsGrounded: null,
    seed: DEFAULT_WORLD_SEED,
    timings: {
      frameMs: 16.6,
      cpuUpdateMs: 0,
      cullingCpuMs: 0,
      terrainMs: 0,
      chunkGenMs: 0,
      meshBuildMs: 0,
      vegetationMs: 0,
      faunaMs: 0,
      waterMs: 0,
      atmosphereMs: 0,
      renderMs: 0,
      gpuMs: null,
    },
  };
  private readonly reusableNearbyFauna: FaunaActor[] = [];
  private readonly faunaHitThisSwing = new Set<string>();
  private lastFaunaSwingKey = '';
  private lastFaunaAerialElapsed = 0;
  private readonly bodyDatasetCache: Record<string, string> = Object.create(null);

  private readonly qualityController: AdaptiveQualityController;
  private activeLodDistanceScale = 1;
  private initialInspectCave: string | null = null;
  private initialInspectCity: string | null = null;
  private initialAerialStart = false;
  private lastPlayerSaveTime = 0;
  private syncedSettlementLightVersion = -1;
  private syncedSettlementLightIds = new Set<string>();
  private readonly _settlementLightsReuse: LocalLightAnchor[] = [];
  private diagnosticsVisible = false;
  private faunaDevOpen = false;
  private mapSystem: WorldMapSystem;
  private mapOpen = false;
  private lastMapProbeX = Number.NaN;
  private lastMapProbeY = Number.NaN;
  private lastMapProbeZ = Number.NaN;
  private cachedCivTeleportVersion = -1;
  private cachedCivTeleportSeed = '';
  private cachedCivTeleports: CivilizationTeleportDestination[] = [];
  private disposed = false;
  private frameId = 0;
  private lastSnapshotTime = 0;
  private fpsAvg = 60;
  private lastFrameTs = 0;

  // Aerial free-flight input state (active only when exploreMode === 'aerial')
  private readonly keysHeld = new Set<string>();
  private isDragging = false;
  private pointerLocked = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Free Building Mode & Architectural Learning state (scoped to worldProfile === 'free_build')
  private creativeSave: FreeBuildWorldSave | null = null;
  private creativeUndoHistory = new CreativeUndoHistory();
  private operationRecorder = new ArchitecturalOperationRecorder();
  private knowledgeBase: CivilizationKnowledgeBase | null = null;
  private creativeToolMode: CreativeToolMode = 'place';
  private creativeNoclip = false;
  private creativeFlySpeed = 1.0;
  private creativeCursorNdc = { x: 0, y: 0 };
  private pointerDownClientX = 0;
  private pointerDownClientY = 0;
  private pointerDownButton = -1;
  private pointerMovedSinceDown = false;
  private creativeSelectedIds: string[] = [];
  private creativeMovingOrigin: { x: number; y: number; z: number } | null = null;
  private creativeMovingSnapshots: {
    id: string;
    position: { x: number; y: number; z: number };
    yaw: number;
    pitch: number;
    roll: number;
  }[] = [];
  private creativeInspectedPiece: PieceInspectionSnapshot | null = null;
  private creativeActiveBlueprintId: string | null = null;
  private creativeStreetHierarchy: StreetHierarchyKind = 'rua_principal';
  private creativePavingSurface: PavingSurfaceKind = 'cobble';
  private creativeStreetWidth = 4.6;
  private creativePlazaRadius = 9.0;
  private creativeActiveStreetPoints: { x: number; z: number }[] = [];
  private creativeStatusMessage: string | null = null;
  private creativeStatusTimer = 0;
  private creativeSaveTimer = 0;
  private lastCreativeHudDirtyKey = '';
  private streetPreviewLine: THREE.Line | null = null;
  private streetPreviewGeo: THREE.BufferGeometry | null = null;
  private streetPreviewMat: THREE.LineBasicMaterial | null = null;

  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundBeforeUnload: () => void;
  private readonly boundPageHide: () => void;

  private readonly terrainHeightAt = (x: number, z: number, refY: number): number =>
    findVoxelGroundHeight(x, z, refY, 0.36, this.chunkStreamer, 0.65);

  private readonly walkableHeightAt = (x: number, z: number, actorY: number): number => {
    const builtY = this.buildingManager.getWalkableHeightAt(
      x,
      z,
      actorY,
      EMPTY_TERRAIN_ZONES,
      this.terrainHeightAt,
    );
    const cityY = this.settlementStreamer.getWalkableHeightAt(x, z, actorY);
    return cityY !== null && cityY > builtY ? cityY : builtY;
  };

  private readonly aerialSpatialQuery: FreeFlightSpatialQuery = {
    isSolidAt: (x: number, y: number, z: number): boolean => {
      const pad = 0.58;
      return (
        this.chunkStreamer.isSolidVoxel(Math.floor(x), Math.floor(y), Math.floor(z)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x + pad), Math.floor(y), Math.floor(z)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x - pad), Math.floor(y), Math.floor(z)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x), Math.floor(y + pad), Math.floor(z)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x), Math.floor(y - pad), Math.floor(z)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x), Math.floor(y), Math.floor(z + pad)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(x), Math.floor(y), Math.floor(z - pad))
      );
    },
  };

  constructor(
    container: HTMLElement,
    initialSeed: string = DEFAULT_WORLD_SEED,
    titleOrbitMode = false,
    onSnapshot: (snap: WorldExplorerHudSnapshot) => void,
    onHudUpdate?: (snap: HUDStateSnapshot) => void,
    options?: WorldEngineOptions,
  ) {
    this.container = container;
    this.titleOrbitMode = titleOrbitMode;
    this.onSnapshot = onSnapshot;
    this.onHudUpdate = onHudUpdate;
    this.worldProfile = options?.worldProfile ?? 'exploration';
    this.onCreativeHudUpdate = options?.onCreativeHudUpdate;
    this.playerAppearance = sanitizeCharacterAppearance(
      options?.playerAppearance ?? loadCharacterAppearanceForSeed(initialSeed),
    );
    this.environmentConfig =
      options?.environmentConfig ??
      (this.worldProfile === 'free_build' ? FREE_BUILD_CONFIG : WORLD_EXPLORATION_CONFIG);
    const urlParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const forceGpuPipeline = urlParams?.get('forceGpuPipeline') === '1';
    const recoveryParam = urlParams?.get('recovery') === '1';
    const qualityParam = urlParams?.get('quality');
    const todParam = urlParams?.get('tod');
    const debugStageParam = urlParams?.get('debugStage');
    const autoQualityParam = urlParams?.get('autoQuality') === '1';
    const inspectCaveParam = urlParams?.get('inspectCave');
    if (inspectCaveParam) {
      this.initialInspectCave = inspectCaveParam;
    }
    const inspectCityParam = urlParams?.get('inspectCity');
    if (inspectCityParam) {
      this.initialInspectCity = inspectCityParam;
    }
    if (urlParams?.get('explore') === 'aerial') {
      this.initialAerialStart = true;
    }
    const parsedStage = debugStageParam ? Number(debugStageParam) : Number.NaN;
    if (Number.isInteger(parsedStage) && parsedStage >= 1 && parsedStage <= 10) {
      this.debugRenderStage = parsedStage;
    }

    this.useSoftwareThrottle = detectSoftwareWebGL();
    this.isSoftwareGl = forceGpuPipeline ? false : this.useSoftwareThrottle;
    const requestedPreset: AtmosphereQualityPreset =
      recoveryParam || qualityParam === 'recovery'
        ? 'recovery'
        : qualityParam === 'low' ||
            qualityParam === 'balanced' ||
            qualityParam === 'high' ||
            qualityParam === 'ultra' ||
            qualityParam === 'software'
          ? qualityParam
          : this.isSoftwareGl
            ? 'software'
            : 'high';
    this.presetBeforeRecovery =
      requestedPreset === 'recovery'
        ? this.isSoftwareGl
          ? 'software'
          : 'high'
        : requestedPreset;
    const initialLadderTier: QualityLadderTier =
      QUALITY_LADDER.includes(requestedPreset as QualityLadderTier)
        ? (requestedPreset as QualityLadderTier)
        : 'high';
    this.qualityController = new AdaptiveQualityController({
      initialPreset: initialLadderTier,
      autoEnabled: autoQualityParam && !this.isSoftwareGl && requestedPreset !== 'recovery',
      targetFps: 50,
    });

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = titleOrbitMode ? 'default' : 'grab';
    container.appendChild(this.renderer.domElement);

    try {
      const rawGl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && rawGl instanceof WebGL2RenderingContext) {
        const ext = rawGl.getExtension('EXT_disjoint_timer_query_webgl2') as {
          TIME_ELAPSED_EXT: number;
          GPU_DISJOINT_EXT: number;
        } | null;
        if (ext) {
          this.gpuTimerGl = rawGl;
          this.gpuTimerExt = ext;
        }
      }
    } catch {
      this.gpuTimerGl = null;
      this.gpuTimerExt = null;
    }

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    void externalAssetLoader.preloadAll();

    this.cameraController = new FreeWorldCameraController(w / h);
    this.cameraController.snapToPose(this.preservedAerialPose);
    this.cameraController.camera.updateMatrixWorld();
    this.isoCamera = new IsometricCameraController(w / h, DEFAULT_CAMERA_CONFIG, 24000);
    this.cameraEnv = new SceneCameraEnvironment(this.isoCamera.getTargetDistance());

    this.atmosphere = new WorldAtmosphereController(
      this.renderer,
      this.scene,
      this.isSoftwareGl,
      requestedPreset,
      this.cameraController.camera,
    );
    if (todParam !== null) {
      const todNum = Number(todParam);
      if (Number.isFinite(todNum)) {
        this.atmosphere.setTimeOfDay(todNum);
        this.atmosphere.setDayCycleSpeed(0);
      }
    }
    const initialQualityCfg = this.atmosphere.getQualityConfig();
    this.postProcessing = new WorldPostProcessingPipeline(
      this.renderer,
      this.scene,
      this.cameraController.camera,
      initialQualityCfg,
      this.isSoftwareGl,
    );

    const maxAniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    this.world = new WorldGeographicModel(initialSeed, this.worldProfile);
    this.hydrateWorldPersistence();
    this.mapSystem = new WorldMapSystem(this.world);
    this.oceanMatHandle = createWorldOceanMaterial();
    this.inlandWater = new WorldInlandWaterRenderer(this.world, this.scene);
    this.chunkStreamer = new ChunkStreamingManager(this.world, this.scene, maxAniso);
    this.quadTerrain = new WorldQuadtreeTerrain(
      this.world,
      this.scene,
      this.oceanMatHandle,
      this.chunkStreamer,
      maxAniso,
    );

    const initialSpawn =
      this.worldProfile === 'free_build'
        ? { x: DEFAULT_FREE_BUILD_SPAWN.x, z: DEFAULT_FREE_BUILD_SPAWN.z }
        : this.world.findCharacterSpawnPoint();
    this.vegetationStreamer = new VegetationStreamingManager(
      this.world,
      this.scene,
      this.world.vegetationModifications,
      maxAniso,
      { x: initialSpawn.x, z: initialSpawn.z, radius: 4.2 },
      (x, z, layer) =>
        this.world.getCivilizations().isPointExcludedForVegetation(x, z, layer === 'groundcover') ||
        this.isPointNearWorkbenchOrOutcrop(x, z) ||
        (this.worldProfile === 'free_build' &&
          isPointOnFreeBuildPaving(x, z, this.world.getFreeBuildPaving())),
    );
    this.groundMist = new WorldGroundMistRenderer(this.world, this.scene);
    this.sunShafts = new WorldSunShaftRenderer(this.world, this.scene);
    this.localLights = new WorldLocalLightManager(this.world, this.scene);
    this.faunaManager = new FaunaManager(this.world, {
      x: initialSpawn.x,
      z: initialSpawn.z,
      radius: 22,
    });
    this.faunaRenderer = new FaunaRenderer(this.scene);
    void externalAssetLoader.preloadCreatures();
    this.terraformingRenderer = new WorldTerraformingRenderer(this.scene);
    this.resourceNodeRenderer = new ResourceNodeRenderer(this.scene);
    this.workbenchRenderer = new WorkbenchRenderer(this.scene);
    this.deathBackpackRenderer = new DeathBackpackRenderer(this.scene);
    this.starterProgressionRenderer = new StarterProgressionRenderer(this.scene);

    this.heroRig = buildCharacterRig(this.textures.contactShadow, this.textures.metalBrushBump, {
      appearance: this.playerAppearance,
      onMfsModelApplied: (rig) => {
        if (this.atmosphere) {
          this.atmosphere.registerObjectMaterials(rig.root);
        }
        this.renderer.domElement.dataset.playerModelSource = rig.modelSource;
        this.renderer.domElement.dataset.playerModelAsset = rig.modelAssetId ?? '';
      },
      onAppearanceUpdated: (rig) => {
        if (this.atmosphere) {
          this.atmosphere.registerObjectMaterials(rig.root);
        }
      },
    });
    void loadCharacterAssetManifest().then(() => {
      if (!this.disposed) {
        applyCharacterAppearance(this.heroRig, this.playerAppearance);
      }
    });
    this.renderer.domElement.dataset.playerModelSource = this.heroRig.modelSource;
    this.renderer.domElement.dataset.playerModelAsset = this.heroRig.modelAssetId ?? '';
    this.heroRig.root.visible = false;
    this.scene.add(this.heroRig.root);

    this.buildingModels = createBuildingModelLibrary(
      this.textures.stoneAlbedo,
      this.textures.stoneBump,
      maxAniso,
    );
    this.buildingManager = new BuildingManager(this.environmentConfig);
    this.buildingManager.setItemStockReader((itemId) =>
      countItemInInventory(this.player.inventory, itemId),
    );
    this.buildingManager.attachScene(this.scene, this.buildingModels);
    this.settlementStreamer = new SettlementStreamingManager(
      this.world,
      this.scene,
      this.buildingManager,
      this.buildingModels,
    );
    this.openWorldBuildings = new OpenWorldBuildingStore(this.world.getSeed());
    this.deathBackpackStore = new DeathBackpackStore(this.world.getSeed());
    this.openWorldChests = new OpenWorldChestStore(this.world.getSeed());
    this.campfireStore = new CampfireStore(this.world.getSeed());
    this.animController = new AnimationController(this.scene);

    if (this.worldProfile === 'free_build') {
      this.initializeFreeBuildProfile(initialSeed);
    } else {
      this.openWorldBuildings.syncStreamingAround(
        this.buildingManager,
        initialSpawn.x,
        initialSpawn.z,
        320,
        400,
        true,
      );
    }

    this.registerWorldMaterialsWithAtmosphere();
    this.applyQualityToStreamers(initialQualityCfg);
    if (this.debugRenderStage !== null) {
      this.applyDebugRenderStage(this.debugRenderStage);
    }

    // Prepare initial player record cleanly (positioned on real terrain when entering character mode)
    this.player = createPlayerCharacter(
      { x: initialSpawn.x, z: initialSpawn.z },
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      EMPTY_TERRAIN_ZONES,
      this.environmentConfig,
      undefined,
      undefined,
      this.playerAppearance,
    );
    this.syncBuildingMaterialPoolFromInventory();

    if (!this.isSoftwareGl) {
      this.cameraController.camera.updateMatrixWorld();
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    const dom = this.renderer.domElement;

    this.input = new InputManager(dom, {
      onCameraRotate: (deltaX) => {
        if (this.exploreMode === 'character') {
          this.isoCamera.rotateHorizontal(deltaX);
        }
      },
      onCameraLookDelta: (deltaX, deltaY) => {
        if (this.exploreMode === 'character') {
          this.isoCamera.rotateFirstPerson(deltaX, deltaY);
        }
      },
      onLeftClickContextual: () => this.handleLeftClickContextual(),
      onAttackPressed: () => this.handleAttack(),
      onAttackReleased: () => this.handleAttackRelease(),
      onRangedCancelPressed: () => this.handleRangedCancel(),
      onRangedAimDelta: (dx, dy) => this.handleRangedAimDelta(dx, dy),
      onSpecialPressed: (key) => this.handleSpecialPress(key),
      onSpecialReleased: (key) => this.handleSpecialRelease(key),
      onSpecialCancelPressed: () => this.handleSpecialCancel(),
      onDefendChanged: (held) => {
        if (
          this.exploreMode === 'character' &&
          this.phase === 'playing' &&
          !this.buildingManager.active &&
          !this.inventoryOpen
        ) {
          this.sound.unlock();
          if (held && isTerraformingToolEquipped(this.player.inventory)) {
            const activeTool = getEquippedItem(this.player.inventory);
            if (activeTool?.kind === 'leveling_tool') {
              this.resolveTerraformingAim();
              if (this.activeToolAim) {
                this.levelTargetY = this.activeToolAim.iy + 1;
                this.setTerraformingStatus(`Cota alvo fixada em Y = ${this.levelTargetY}`);
              } else {
                this.levelTargetY = Math.round(this.player.movement.y);
                this.setTerraformingStatus(`Cota alvo fixada nos pés (Y = ${this.levelTargetY})`);
              }
              this.sound.playBuildSnap();
              this.scheduleTerraformingPersistence();
              this.emitHud(true);
            }
            commandSetDefending(this.player, false);
            this.syncBodyDataset();
            return;
          }
          if (held) {
            this.updateCenterAim(false);
          }
          commandSetDefending(this.player, held);
          this.syncBodyDataset();
        }
      },
      onDashPressed: () => this.handleDash(),
      onJumpPressed: () => this.handleJump(),
      onShiftChanged: (held) => {
        if (this.exploreMode === 'character') {
          commandShiftRoot(this.player, held);
        }
      },
      onInteractPressed: () => this.handleInteractKey(),
      onPauseToggle: () => {
        if (this.exploreMode === 'character' && !this.titleOrbitMode) {
          this.togglePause();
        }
      },
      onMuteToggle: () => this.toggleMute(),
      onZoom: (dy) => {
        if (this.exploreMode === 'character') {
          this.isoCamera.adjustZoom(dy);
        }
      },
      onTitleStartKey: () => {},
      onPointerLockChanged: (locked) => {
        this.pointerLocked = locked;
        this.syncBodyDataset();
        this.emitSnapshot(true);
      },
      onInventoryToggle: () => this.toggleInventory(),
      onDigitPressed: (slotIndex) => this.handleDigitKey(slotIndex),
      onCatalogToggle: () => this.handleCatalogToggle(),
      onBuildConfirmPressed: () => this.handleBuildConfirm(),
      onBuildCancelPressed: () => this.handleBuildCancel(),
      onBuildRotatePressed: (reverse) => this.handleBuildRotate(reverse),
      onBuildHeightWheel: (dy) => this.handleBuildHeight(dy),
      onBuildSnapToggle: () => this.toggleBuildingSnap(),
      onBuildRemovePressed: () => this.handleBuildRemove(),
      onBuildExitToggle: () => this.handleBuildExitToggle(),
      onMapToggle: () => this.toggleMap(),
      onMapClose: () => this.closeMap(),
      onWorkbenchPrimaryClick: () => this.workbenchHandlePrimaryClick(),
      onWorkbenchRightClick: () => this.workbenchHandleRightClick(),
      onWorkbenchExit: () => this.workbenchExit(false),
      onWorkbenchQuickAction: () => this.workbenchQuickAction(),
      onWorkbenchWithdrawHotbar: () => this.workbenchWithdrawFromHotbar(),
      onWorkbenchRecipeBookToggle: () => this.workbenchToggleRecipeBook(),
      onWorkbenchBookTurn: (dir) => {
        if (this.workbenchSession.book.open) {
          this.workbenchTurnBookPage(dir);
        }
      },
      onWorkbenchBookSelectGuide: () => this.workbenchSelectBookGuide(),
      onCustomModalClose: () => this.closeActiveBaseModals(),
    });
    this.input.setPhaseState(false, false);

    this.boundPointerDown = (e: PointerEvent) => {
      this.updateCreativeCursorNdc(e.clientX, e.clientY);
      if (this.titleOrbitMode || this.exploreMode === 'character' || this.mapOpen) return;
      if (this.isFreeBuildMode()) {
        if (this.buildingManager.catalogOpen) return;
        this.pointerDownClientX = e.clientX;
        this.pointerDownClientY = e.clientY;
        this.pointerDownButton = e.button;
        this.pointerMovedSinceDown = false;
        if (e.button === 2 || e.button === 1) {
          this.isDragging = true;
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          dom.style.cursor = 'grabbing';
          try {
            dom.setPointerCapture?.(e.pointerId);
          } catch {
            // Ignore pointer capture errors from synthetic pointer events
          }
        }
        return;
      }
      if (e.button === 0 || e.button === 2) {
        this.isDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        dom.style.cursor = 'grabbing';
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore pointer capture errors from synthetic pointer events
        }
      }
    };

    this.boundPointerMove = (e: PointerEvent) => {
      this.updateCreativeCursorNdc(e.clientX, e.clientY);
      if (this.titleOrbitMode || this.exploreMode === 'character') return;
      if (!this.isDragging) return;
      if (
        this.isFreeBuildMode() &&
        Math.hypot(e.clientX - this.pointerDownClientX, e.clientY - this.pointerDownClientY) > 4
      ) {
        this.pointerMovedSinceDown = true;
      }
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.cameraController.rotateByPixels(dx, dy);
    };

    this.boundPointerUp = (e: PointerEvent) => {
      this.updateCreativeCursorNdc(e.clientX, e.clientY);
      if (this.exploreMode === 'character') return;
      if (this.isFreeBuildMode() && !this.titleOrbitMode && !this.mapOpen) {
        const dragDist = Math.hypot(
          e.clientX - this.pointerDownClientX,
          e.clientY - this.pointerDownClientY,
        );
        const downBtn = this.pointerDownButton;
        const moved = this.pointerMovedSinceDown;
        this.pointerDownButton = -1;
        this.pointerMovedSinceDown = false;

        if (this.isDragging) {
          this.isDragging = false;
          dom.style.cursor = 'crosshair';
          try {
            if (dom.hasPointerCapture?.(e.pointerId)) {
              dom.releasePointerCapture(e.pointerId);
            }
          } catch {
            // Ignore release errors when pointer is already released
          }
        }

        if (!this.buildingManager.catalogOpen) {
          if (e.button === 0 && downBtn === 0 && dragDist <= 6) {
            this.handleCreativeAerialPrimaryClick(e);
          } else if (e.button === 2 && downBtn === 2 && !moved && dragDist <= 5) {
            this.handleCreativeAerialSecondaryClick();
          }
        }
        return;
      }
      if (this.isDragging) {
        this.isDragging = false;
        dom.style.cursor = this.titleOrbitMode ? 'default' : 'grab';
        try {
          if (dom.hasPointerCapture?.(e.pointerId)) {
            dom.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors when pointer is already released
        }
      }
    };

    this.boundWheel = (e: WheelEvent) => {
      if (this.titleOrbitMode || this.exploreMode === 'character' || this.mapOpen) return;
      if (this.isFreeBuildMode() && this.buildingManager.catalogOpen) return;
      e.preventDefault();
      if (this.isFreeBuildMode() && (e.shiftKey || e.altKey)) {
        this.buildingManager.adjustHeight(e.deltaY);
        this.updateBuildingAim();
        this.emitCreativeHud(true);
        return;
      }
      this.cameraController.zoomByWheel(e.deltaY, this.aerialSpatialQuery, this.creativeNoclip);
    };

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (this.titleOrbitMode) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'F3' && !e.repeat) {
        e.preventDefault();
        this.toggleDiagnostics();
        return;
      }

      if (e.code === 'F4' && !e.repeat) {
        e.preventDefault();
        this.toggleFaunaDevPanel();
        return;
      }

      if (this.isFreeBuildMode() && (e.ctrlKey || e.metaKey) && !e.repeat) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) this.creativeRedo();
          else this.creativeUndo();
          return;
        }
        if (e.code === 'KeyY') {
          e.preventDefault();
          this.creativeRedo();
          return;
        }
        if (e.code === 'KeyD') {
          e.preventDefault();
          this.duplicateCreativeSelection();
          return;
        }
      }

      if (!this.isFreeBuildMode() && e.code === 'KeyM' && !e.repeat) {
        // In Character Mode, InputManager routes KeyM; handle Aerial Mode (and closing) here
        if (this.exploreMode === 'aerial') {
          e.preventDefault();
          this.toggleMap();
        }
        return;
      }

      if (e.code === 'Escape' && !e.repeat && this.mapOpen && this.exploreMode === 'aerial') {
        e.preventDefault();
        this.closeMap();
        return;
      }

      if (this.mapOpen) {
        return;
      }

      if (e.code === 'KeyV' && !e.repeat) {
        if (
          this.exploreMode === 'aerial' ||
          (this.phase === 'playing' && !this.inventoryOpen && !this.buildingManager.catalogOpen)
        ) {
          e.preventDefault();
          this.toggleExploreMode();
        }
        return;
      }

      if (this.isFreeBuildMode() && this.exploreMode === 'aerial') {
        if (e.code === 'Tab' && !e.repeat) {
          e.preventDefault();
          this.toggleBuildingCatalog();
          return;
        }
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          if (this.buildingManager.catalogOpen) {
            this.closeBuildingCatalog();
          } else {
            this.handleCreativeAerialSecondaryClick();
          }
          return;
        }
        if (!this.buildingManager.catalogOpen) {
          if (e.code.startsWith('Digit') && !e.repeat) {
            const d = Number(e.code.slice(5));
            if (d >= 1 && d <= 9) {
              e.preventDefault();
              this.selectBuildingBarSlot(d - 1);
              return;
            }
          }
          if (e.code === 'KeyR' && !e.repeat) {
            e.preventDefault();
            this.rotateCreativeSelectionOrPreview(e.shiftKey);
            return;
          }
          if (e.code === 'KeyX' && !e.repeat) {
            e.preventDefault();
            this.cycleCreativeRotationAxis();
            return;
          }
          if (e.code === 'KeyG' && !e.repeat) {
            e.preventDefault();
            this.toggleBuildingSnap();
            return;
          }
          if (e.code === 'KeyH' && !e.repeat) {
            e.preventDefault();
            this.toggleCreativeAllowFloating();
            return;
          }
          if (e.code === 'KeyN' && !e.repeat) {
            e.preventDefault();
            this.toggleCreativeNoclip();
            return;
          }
          if ((e.code === 'KeyF' || e.code === 'Delete' || e.code === 'Backspace') && !e.repeat) {
            e.preventDefault();
            this.deleteCreativeSelectionOrTarget();
            return;
          }
          if (e.code === 'KeyM' && !e.repeat) {
            e.preventDefault();
            this.startCreativeGroupMove();
            return;
          }
          if (e.code === 'KeyI' && !e.repeat) {
            e.preventDefault();
            this.setCreativeTool('inspect');
            return;
          }
          if (e.code === 'KeyP' && !e.repeat) {
            e.preventDefault();
            this.setCreativeTool('pave_street');
            return;
          }
          if (e.code === 'BracketLeft' && !e.repeat) {
            e.preventDefault();
            this.setCreativeFlySpeed(this.creativeFlySpeed - 0.25);
            return;
          }
          if (e.code === 'BracketRight' && !e.repeat) {
            e.preventDefault();
            this.setCreativeFlySpeed(this.creativeFlySpeed + 0.25);
            return;
          }
          if (
            e.code === 'Enter' &&
            !e.repeat &&
            this.creativeToolMode === 'pave_street' &&
            this.creativeActiveStreetPoints.length >= 2
          ) {
            e.preventDefault();
            this.finishStreetStroke();
            return;
          }
        }
      }

      if (this.exploreMode === 'character') {
        return;
      }

      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      this.keysHeld.add(e.code);
    };

    this.boundKeyUp = (e: KeyboardEvent) => {
      this.keysHeld.delete(e.code);
    };

    this.boundBlur = () => {
      this.keysHeld.clear();
      this.isDragging = false;
      if (this.exploreMode === 'aerial') {
        dom.style.cursor =
          this.titleOrbitMode || this.mapOpen
            ? 'default'
            : this.isFreeBuildMode()
              ? 'crosshair'
              : 'grab';
      }
    };

    this.boundBeforeUnload = () => {
      this.saveWorldPlayerPersistence(true, !this.player.alive);
      if (!this.isFreeBuildMode()) {
        this.openWorldBuildings.save();
        this.deathBackpackStore.save();
        this.openWorldChests.save();
        this.campfireStore.save();
      }
      this.mapSystem.flushPersistence();
      this.world.getCivilizations().flushPersistence();
      this.flushTerraformingPersistence();
      this.flushFreeBuildPersistence();
    };
    this.boundPageHide = () => {
      this.boundBeforeUnload();
    };

    dom.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    dom.addEventListener('wheel', this.boundWheel, { passive: false });
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    window.addEventListener('beforeunload', this.boundBeforeUnload);
    window.addEventListener('pagehide', this.boundPageHide);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (
      this.worldProfile !== 'free_build' &&
      !this.titleOrbitMode &&
      (!this.initialAerialStart || this.initialInspectCave || this.initialInspectCity)
    ) {
      this.setExploreMode('character');
      this.modeBlend = 1;
    }

    this.emitSnapshot(true);
    this.emitHud(true);
    this.emitCreativeHud(true);
    this.clock.start();
    this.tick();
  }

  public setTitleOrbitMode(orbit: boolean): void {
    if (this.titleOrbitMode === orbit) return;
    this.titleOrbitMode = orbit;
    this.keysHeld.clear();
    this.isDragging = false;
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.closeActiveBaseModals();
    if (orbit) {
      if (this.workbenchSession.active) {
        this.workbenchExit(true);
      }
      this.saveWorldPlayerPersistence(true, !this.player.alive);
      if (!this.isFreeBuildMode()) {
        this.openWorldBuildings.save();
        this.deathBackpackStore.save();
        this.openWorldChests.save();
        this.campfireStore.save();
      }
      this.flushFreeBuildPersistence();
      this.mapSystem.flushPersistence();
      this.mapOpen = false;
      this.input.setMapOpen(false);
    }
    this.exitRangedAimMode(false);
    if (this.buildingManager.catalogOpen) {
      this.buildingManager.toggleCatalog(false);
    }
    this.phase = 'playing';
    this.input.setPhaseState(false, false);
    this.syncBuildingInputState();
    this.setBodyDatasetKey('state', orbit ? 'title' : 'world_aerial');

    this.renderer.domElement.style.cursor = orbit
      ? 'default'
      : this.exploreMode === 'character'
        ? 'none'
        : this.isFreeBuildMode()
          ? 'crosshair'
          : 'grab';

    if (orbit) {
      this.exploreMode = 'aerial';
      this.modeBlend = 0;
      this.heroRig.root.visible = false;
    } else if (this.isFreeBuildMode()) {
      this.exploreMode = 'aerial';
      this.modeBlend = 0;
      this.heroRig.root.visible = false;
      this.buildingManager.enterBuildMode();
      this.cameraController.snapToPose(this.preservedAerialPose);
      this.emitSnapshot(true);
      this.emitCreativeHud(true);
    } else if (this.initialAerialStart && !this.initialInspectCave && !this.initialInspectCity) {
      this.exploreMode = 'aerial';
      this.modeBlend = 0;
      this.heroRig.root.visible = false;
      this.cameraController.flyToPose({
        x: 0,
        y: 6750,
        z: 4750,
        yawDeg: 0,
        pitchDeg: -59,
      });
      this.emitSnapshot(true);
    } else {
      this.exploreMode = 'aerial';
      this.modeBlend = 1;
      this.setExploreMode('character', false);
      this.emitSnapshot(true);
    }
  }

  public getExploreMode(): WorldExploreMode {
    return this.exploreMode;
  }

  public toggleExploreMode(): void {
    this.setExploreMode(this.exploreMode === 'aerial' ? 'character' : 'aerial');
  }

  public setExploreMode(nextMode: WorldExploreMode, restoreAerial = true): void {
    if (this.exploreMode === nextMode || this.titleOrbitMode) return;

    this.isDragging = false;
    this.keysHeld.clear();
    this.activeTreeAim = null;
    this.activeToolAim = null;

    if (nextMode === 'character') {
      // Preserve current aerial camera pose untouched so toggling back recovers seamlessly
      const p = this.cameraController.getPosition();
      this.preservedAerialPose = {
        x: p.x,
        y: p.y,
        z: p.z,
        yawDeg: this.cameraController.getYawDeg(),
        pitchDeg: this.cameraController.getPitchDeg(),
      };
      this.cameraController.cancelFlight();
      if (this.isFreeBuildMode()) {
        this.cancelCreativeGroupMove();
        this.buildingManager.exitBuildMode();
      }

      if (!this.characterSpawned) {
        this.spawnCharacterOnValidGround();
      } else {
        this.chunkStreamer.preloadPatchSync(this.player.movement.x, this.player.movement.z, 2);
        this.quadTerrain.refineAroundSync(this.player.movement.x, this.player.movement.z, 44);
        if (!this.isFreeBuildMode()) {
          this.openWorldBuildings.syncStreamingAround(
            this.buildingManager,
            this.player.movement.x,
            this.player.movement.z,
            320,
            400,
            true,
          );
        }
      }

      this.heroRig.root.visible = true;
      this.exploreMode = 'character';
      const isAliveAfterSpawn = this.player.alive;
      this.phase = isAliveAfterSpawn ? 'playing' : 'gameover';
      this.inventoryOpen = false;
      this.input.setInventoryOpen(false);
      this.input.setPhaseState(false, isAliveAfterSpawn);
      this.syncBuildingInputState();
      if (isAliveAfterSpawn) {
        this.input.requestPointerLock();
      }
      this.clock.getDelta();
      this.syncBodyDataset();
      this.emitHud(true);
      this.emitCreativeHud(true);
    } else {
      this.saveWorldPlayerPersistence(true, !this.player.alive);
      this.exitRangedAimMode(false);
      this.inventoryOpen = false;
      this.input.setInventoryOpen(false);
      if (this.workbenchSession.active || this.workbenchSession.phase !== 'idle') {
        this.workbenchExit(true);
      }
      if (this.buildingManager.catalogOpen) {
        this.buildingManager.toggleCatalog(false);
      }
      this.phase = 'playing';
      this.input.setPhaseState(false, false);
      this.syncBuildingInputState();
      this.updateContextualInteractable();
      const charUnderground =
        this.characterSpawned &&
        this.player.movement.y <
          this.world.getElevationAt(this.player.movement.x, this.player.movement.z) - 2.2;
      const detachNearCharacter =
        restoreAerial && (charUnderground || this.preservedAerialPose.y > 4000);
      if (detachNearCharacter && this.characterSpawned) {
        const isoPos = this.isoCamera.camera.position;
        this.cameraController.snapToPose({
          x: isoPos.x,
          y: Math.max(this.player.movement.y + 1.4, isoPos.y),
          z: isoPos.z,
          yawDeg: this.isoCamera.getAzimuthDeg(),
          pitchDeg: -8,
        });
        this.restoreAerialOnExit = false;
      } else {
        this.restoreAerialOnExit = restoreAerial;
      }
      this.exploreMode = 'aerial';
      if (this.isFreeBuildMode()) {
        this.renderer.domElement.style.cursor = 'crosshair';
        this.buildingManager.enterBuildMode();
        this.buildingManager.placementCancelled = this.creativeToolMode !== 'place';
      } else {
        this.renderer.domElement.style.cursor = 'grab';
      }
      this.setBodyDatasetKey('state', 'world_aerial');
      this.setBodyDatasetKey('phase', 'aerial');
      this.emitCreativeHud(true);
    }

    this.emitSnapshot(true);
  }

  private spawnCharacterOnValidGround(ignoreSavedState = false): void {
    let spawnX = 0;
    let spawnZ = 0;
    let spawnY: number | undefined;
    let initialYaw = PLAYER_INITIAL_YAW;
    let cameraAzimuthDeg = 0;
    let restoredSave: ReturnType<typeof loadWorldPlayerState> = null;

    if (this.initialInspectCave) {
      const lm = this.world.getSubterraneanLandmarks();
      const target = this.initialInspectCave;
      if (target === 'entrance') {
        spawnX = lm.surfaceEntrance.outsideX;
        spawnZ = lm.surfaceEntrance.outsideZ;
        spawnY = lm.surfaceEntrance.outsideY;
        const dx = lm.surfaceEntrance.insideX - lm.surfaceEntrance.outsideX;
        const dz = lm.surfaceEntrance.insideZ - lm.surfaceEntrance.outsideZ;
        initialYaw = Math.atan2(dx, dz);
        cameraAzimuthDeg = THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
      } else if (target === 'tunnel') {
        spawnX = lm.superficialTunnel.x;
        spawnY = lm.superficialTunnel.y + 1;
        spawnZ = lm.superficialTunnel.z;
      } else if (target === 'hall') {
        spawnX = lm.grandHall.x - 4;
        spawnY = lm.grandHall.floorY + 1;
        spawnZ = lm.grandHall.z + 4;
        cameraAzimuthDeg = 35;
      } else if (target === 'shaft') {
        spawnX = lm.verticalShaft.x;
        spawnY = lm.verticalShaft.y + 1;
        spawnZ = lm.verticalShaft.z;
        const cx = lm.verticalShaft.centerX ?? spawnX;
        const cz = lm.verticalShaft.centerZ ?? spawnZ;
        const toCoreX = cx - spawnX;
        const toCoreZ = cz - spawnZ;
        if (Math.hypot(toCoreX, toCoreZ) > 0.25) {
          // Character faces inward/tangentially across the open shaft; camera floats slightly inside the hollow shaft behind/beside shoulder
          const radialLen = Math.hypot(toCoreX, toCoreZ);
          const nx = toCoreX / radialLen;
          const nz = toCoreZ / radialLen;
          const tangX = -nz;
          const tangZ = nx;
          const lookX = nx * 0.45 + tangX * 0.89;
          const lookZ = nz * 0.45 + tangZ * 0.89;
          initialYaw = Math.atan2(lookX, lookZ);
          const camOffX = nx * 0.55 - tangX * 0.83;
          const camOffZ = nz * 0.55 - tangZ * 0.83;
          cameraAzimuthDeg = THREE.MathUtils.radToDeg(Math.atan2(camOffX, camOffZ));
        }
      } else if (target === 'rift') {
        spawnX = lm.deepRift.x;
        spawnY = lm.deepRift.topY - 2;
        spawnZ = lm.deepRift.z;
      } else if (target === 'abyssal') {
        spawnX = lm.abyssalVault.x;
        spawnY = lm.abyssalVault.y + 1;
        spawnZ = lm.abyssalVault.z;
      } else {
        const surfSpawn = this.world.findCharacterSpawnPoint();
        spawnX = surfSpawn.x;
        spawnZ = surfSpawn.z;
      }
    } else if (this.initialInspectCity) {
      const pose = resolveSettlementCharacterSpawn(
        this.world,
        'set_pedralva_burgh',
        this.initialInspectCity,
      );
      spawnX = pose.x;
      spawnY = pose.y;
      spawnZ = pose.z;
      initialYaw = pose.yaw;
      cameraAzimuthDeg = pose.cameraAzimuthDeg;
    } else if (this.isFreeBuildMode()) {
      restoredSave = !ignoreSavedState
        ? loadWorldPlayerState(this.world.getSeed(), undefined, FREE_BUILD_PLAYER_STORAGE_PREFIX)
        : null;
      if (restoredSave) {
        spawnX = restoredSave.x;
        const surfElev = this.world.getElevationAt(spawnX, restoredSave.z);
        const isBuried =
          restoredSave.y < surfElev - 1.5 &&
          !this.world.isNearCaveOpening(spawnX, restoredSave.z, 18);
        spawnY = isBuried ? Math.round(surfElev) + 1.2 : restoredSave.y;
        spawnZ = restoredSave.z;
        initialYaw = restoredSave.yaw;
        cameraAzimuthDeg = restoredSave.cameraAzimuthDeg;
      } else {
        const camPos = this.cameraController.getPosition();
        const groundAtCam = this.world.getElevationAt(camPos.x, camPos.z);
        const focus = this.cameraController.getFocusGroundPoint(groundAtCam);
        const useDefault = focus.altitudeAboveTerrain > 260;
        const maxC = WORLD_PLAYABLE_BOUNDS.radius - 16;
        spawnX = clamp(useDefault ? DEFAULT_FREE_BUILD_SPAWN.x : focus.x, -maxC, maxC);
        spawnZ = clamp(useDefault ? DEFAULT_FREE_BUILD_SPAWN.z : focus.z, -maxC, maxC);
        spawnY = this.world.getElevationAt(spawnX, spawnZ) + 0.6;
        initialYaw = THREE.MathUtils.degToRad(this.cameraController.getYawDeg());
        cameraAzimuthDeg = this.cameraController.getYawDeg();
      }
    } else {
      const candidateSave = !ignoreSavedState ? loadWorldPlayerState(this.world.getSeed()) : null;
      const savedGeo = candidateSave ? this.world.sampleAt(candidateSave.x, candidateSave.z) : null;
      const savedWater =
        candidateSave && savedGeo
          ? this.world.sampleWaterAt(candidateSave.x, candidateSave.z, 0, savedGeo.elevation)
          : null;
      const isStaleOceanSave =
        Boolean(candidateSave && savedGeo && savedWater) &&
        candidateSave!.alive !== false &&
        savedGeo!.isOcean &&
        savedWater!.hasWater &&
        savedGeo!.elevation < SEA_LEVEL - 4;
      restoredSave = isStaleOceanSave ? null : candidateSave;

      if (restoredSave) {
        const poseSource =
          restoredSave.alive === false && restoredSave.deathPosition
            ? restoredSave.deathPosition
            : restoredSave;
        spawnX = poseSource.x;
        spawnY = poseSource.y;
        spawnZ = poseSource.z;
        initialYaw = restoredSave.yaw;
        cameraAzimuthDeg = restoredSave.cameraAzimuthDeg;
      } else {
        const starterPose = resolveOpenWorldRespawnPose(this.world);
        spawnX = starterPose.x;
        spawnY = starterPose.y;
        spawnZ = starterPose.z;
        initialYaw = starterPose.yaw;
        cameraAzimuthDeg = starterPose.cameraAzimuthDeg;
      }
    }

    this.vegetationStreamer.setSpawnExclusion({ x: spawnX, z: spawnZ, radius: 4.2 });
    this.chunkStreamer.preloadPatchSync(spawnX, spawnZ, 2, spawnY);
    this.vegetationStreamer.preloadPatchSync(spawnX, spawnZ, 2, true);
    this.settlementStreamer.preloadAroundSync(spawnX, spawnZ, 260);
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.syncStreamingAround(
        this.buildingManager,
        spawnX,
        spawnZ,
        320,
        400,
        true,
      );
    }
    if (spawnY === undefined) {
      const builtOrCityY = this.walkableHeightAt(
        spawnX,
        spawnZ,
        this.world.getElevationAt(spawnX, spawnZ) + 2,
      );
      if (Number.isFinite(builtOrCityY)) {
        spawnY = builtOrCityY;
      }
    }
    const activeAppearance = sanitizeCharacterAppearance(
      restoredSave?.appearance ?? this.playerAppearance,
    );
    this.playerAppearance = activeAppearance;
    this.faunaManager.preloadAround(spawnX, spawnZ, 2);
    this.player = createPlayerCharacter(
      { x: spawnX, z: spawnZ },
      initialYaw,
      PLAYER_RADIUS,
      EMPTY_TERRAIN_ZONES,
      this.environmentConfig,
      this.chunkStreamer,
      spawnY,
      activeAppearance,
    );
    applyCharacterAppearance(this.heroRig, activeAppearance);
    if (this.atmosphere) {
      this.atmosphere.registerObjectMaterials(this.heroRig.root);
    }
    cancelAndExitWorkbenchSession(this.workbenchSession, true);
    this.input.setWorkbenchActive(false);
    this.activeRespawnAnchor = restoredSave?.respawnAnchor ?? null;
    this.deathHandledForCurrentLife = false;
    this.activeQuestModalOpen = false;
    this.questModalStatus = null;
    this.activeMerchantModalOpen = false;
    this.merchantModalStatus = null;
    this.input.setCustomModalOpen(false);
    this.progressionState = restoredSave
      ? sanitizeStarterProgressionSave(restoredSave.coins, restoredSave.starterQuest)
      : createInitialStarterProgressionState();
    if (restoredSave) {
      this.player.unarmed = sanitizeUnarmedProgressionState(restoredSave.unarmedProgression);
      if (restoredSave.inventory) {
        restorePlayerInventoryFromSerialized(
          this.player.inventory,
          restoredSave.inventory,
        );
      } else {
        selectHotbarSlot(
          this.player.inventory,
          clampOfficialHotbarIndex(restoredSave.hotbarIndex),
        );
      }
      syncPlayerEquipmentStats(this.player);
      if (restoredSave.alive === false) {
        this.player.alive = false;
        this.player.hp = 0;
        this.player.state = 'death';
        this.deathHandledForCurrentLife = true;
      } else {
        this.player.alive = true;
        this.player.hp = clamp(restoredSave.hp, 1, this.player.maxHp);
      }
    }
    this.syncBuildingMaterialPoolFromInventory();
    this.activeRockPropAim = null;
    this.activeOutcropAim = null;
    this.activeForageAim = null;
    this.biomeOutcrops = [];
    this.lastOutcropSyncX = Number.NaN;
    this.lastOutcropSyncZ = Number.NaN;
    if (!this.isFreeBuildMode()) {
      const starterPose =
        !this.initialInspectCave && !this.initialInspectCity
          ? resolveOpenWorldRespawnPose(this.world)
          : null;
      const campCenterX = starterPose ? starterPose.x : this.player.movement.x;
      const campCenterZ = starterPose ? starterPose.z : this.player.movement.z;
      const campRefY = starterPose ? starterPose.y : this.player.movement.y;
      const sampleStarterGroundY = (x: number, z: number): number =>
        this.walkableHeightAt(x, z, campRefY + 4);
      const isStarterSpotClear = (cx: number, cz: number, pad: number): boolean => {
        const nearObs: ObstacleShape[] = [];
        this.settlementStreamer.collectObstaclesNear(cx, cz, pad + 3, campRefY, 2.0, nearObs);
        for (let i = 0; i < nearObs.length; i++) {
          const ob = nearObs[i];
          if (ob.kind === 'circle') {
            const dx = cx - ob.x;
            const dz = cz - ob.z;
            if (dx * dx + dz * dz < (ob.radius + pad) * (ob.radius + pad)) return false;
          } else {
            if (
              Math.abs(cx - ob.x) < ob.halfWidth + pad &&
              Math.abs(cz - ob.z) < ob.halfDepth + pad
            ) {
              return false;
            }
          }
        }
        return true;
      };
      this.starterCampWorkbenches = buildStarterCampStations(
        campCenterX,
        campCenterZ,
        sampleStarterGroundY,
        isStarterSpotClear,
      );
      this.rebuildDynamicWorkbenchStations();
      this.starterOutcrops = buildStarterMineralOutcrops(
        campCenterX,
        campCenterZ,
        sampleStarterGroundY,
        this.removedStarterOutcropIds,
      ).filter((node) => isStarterSpotClear(node.x, node.z, node.radius + 0.35));
      this.refreshBiomeOutcropsIfNeeded(this.player.movement.x, this.player.movement.z, true);

      const pedralvaCiv = this.world.getCivilizations().getSettlementById('set_pedralva_burgh');
      const plazaX = pedralvaCiv?.physicalLayout?.plazaX ?? pedralvaCiv?.x ?? campCenterX;
      const plazaZ = pedralvaCiv?.physicalLayout?.plazaZ ?? pedralvaCiv?.z ?? campCenterZ;
      this.progressionPlacements = resolvePedralvaProgressionPlacements({
        spawnX: campCenterX,
        spawnY: campRefY,
        spawnZ: campCenterZ,
        plazaX,
        plazaZ,
        sampleGroundY: sampleStarterGroundY,
        isDryWalkable: (x, z) => {
          const geo = this.world.sampleAt(x, z);
          if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.4) return false;
          const water = this.world.sampleWaterAt(x, z, 0, geo.elevation);
          return !water.hasWater;
        },
        isSpotClear: (cx, cz, pad) => {
          if (Math.hypot(cx - campCenterX, cz - campCenterZ) < 3.2) return false;
          const centerY = sampleStarterGroundY(cx, cz);
          if (!Number.isFinite(centerY)) return false;
          for (let a = 0; a < 8; a++) {
            const ang = (a * Math.PI) / 4;
            const probeY = sampleStarterGroundY(
              cx + Math.cos(ang) * 1.2,
              cz + Math.sin(ang) * 1.2,
            );
            if (!Number.isFinite(probeY) || Math.abs(probeY - centerY) > 0.42) {
              return false;
            }
          }
          const nearObs: ObstacleShape[] = [];
          this.settlementStreamer.collectObstaclesNear(cx, cz, pad + 3.2, centerY, 3.0, nearObs);
          for (let i = 0; i < nearObs.length; i++) {
            const ob = nearObs[i];
            if (ob.kind === 'circle') {
              const dx = cx - ob.x;
              const dz = cz - ob.z;
              if (dx * dx + dz * dz < (ob.radius + pad + 0.5) * (ob.radius + pad + 0.5)) {
                return false;
              }
            } else {
              if (
                Math.abs(cx - ob.x) < ob.halfWidth + pad + 0.5 &&
                Math.abs(cz - ob.z) < ob.halfDepth + pad + 0.5
              ) {
                return false;
              }
            }
          }
          if (!isStarterSpotClear(cx, cz, pad + 0.35)) return false;
          for (let i = 0; i < this.starterCampWorkbenches.length; i++) {
            const wb = this.starterCampWorkbenches[i];
            if (Math.hypot(cx - wb.x, cz - wb.z) < 2.2 + pad) return false;
          }
          for (let i = 0; i < this.starterOutcrops.length; i++) {
            const oc = this.starterOutcrops[i];
            if (Math.hypot(cx - oc.x, cz - oc.z) < oc.radius + pad + 1.0) return false;
          }
          return true;
        },
      });
    } else {
      this.starterCampWorkbenches = [];
      this.workbenchStations = [];
      this.starterOutcrops = [];
      this.biomeOutcrops = [];
      this.progressionPlacements = null;
    }
    this.quadTerrain.refineAroundSync(this.player.movement.x, this.player.movement.z, 44);
    this.simAccumulator = 0;
    this.hitstopTimer = 0;
    this.damageDealt = 0;
    this.damageTaken = 0;
    this.elapsedSeconds = 0;
    this.lastFootstepDist = 0;
    this.hadActiveCooldown = false;
    this.hadRainZones = false;
    this.lastHudDirtyKey = '';
    this.lastCombatSlotIndex = this.player.inventory.selectedSlotIndex;
    this.specialChargeMidPlayed = false;
    this.bowChargeMidPlayed = false;
    this.activeDamagePopups = [];
    this.projectileWorld = createProjectileWorld();
    this.characterSpawned = true;

    this.isoCamera.resetOrientation(cameraAzimuthDeg);
    this.rangedAimCam.reset(cameraAzimuthDeg);
    this.rangedAimBlocked = false;
    this.rangedPredictedScreenX = null;
    this.rangedPredictedScreenY = null;
    this.rangedTargetDistance = null;
    this.cameraEnv.reset(this.isoCamera.getTargetDistance());
    this.syncHeroFirstPersonVisibility(0);
    applyArmorVisualState(
      this.heroRig,
      buildCharacterArmorVisualState(this.player.inventory),
      this.isRangedWeaponEquipped(),
    );
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.05);
    this.animController.updateProjectiles(this.projectileWorld);
    this.animController.updateRainZones([]);
    this.isoCamera.snapToTarget(
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      this.player.focusHeight,
    );
    if (!this.initialInspectCave && !this.initialInspectCity) {
      const isoPos = this.isoCamera.camera.position;
      this.preservedAerialPose = {
        x: isoPos.x,
        y: Math.max(this.player.movement.y + 1.4, isoPos.y),
        z: isoPos.z,
        yawDeg: this.isoCamera.getAzimuthDeg(),
        pitchDeg: -8,
      };
      if (!restoredSave) {
        this.saveWorldPlayerPersistence(true);
      }
    } else {
      const isoPos = this.isoCamera.camera.position;
      this.preservedAerialPose = {
        x: isoPos.x,
        y: Math.max(this.player.movement.y + 1.4, isoPos.y),
        z: isoPos.z,
        yawDeg: this.isoCamera.getAzimuthDeg(),
        pitchDeg: -8,
      };
      this.cameraController.snapToPose(this.preservedAerialPose);
    }
    this.atmosphere.markShadowDirty();
    this.recordMapExplorationNow(
      this.player.movement.x,
      this.player.movement.y,
      this.player.movement.z,
      'character',
      true,
    );
  }

  public respawnAfterDeath(): void {
    if (this.titleOrbitMode || this.phase !== 'gameover') return;
    this.sound.unlock();
    if (this.workbenchSession.active) {
      this.workbenchExit(true);
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.mapOpen = false;
    this.input.setMapOpen(false);
    this.exitRangedAimMode(false);
    this.buildingManager.exitBuildMode();
    cancelActiveWeaponActions(this.player, true);

    if (this.activeRespawnAnchor?.kind === 'bed' && !this.isBedAnchorValid(this.activeRespawnAnchor)) {
      this.activeRespawnAnchor = null;
    }
    const pose = resolveOpenWorldRespawnPose(this.world, {
      savedAnchor: this.activeRespawnAnchor,
      validateBedAnchor: (anchor) => this.isBedAnchorValid(anchor),
    });

    this.chunkStreamer.preloadPatchSync(pose.x, pose.z, 2, pose.y);
    this.vegetationStreamer.preloadPatchSync(pose.x, pose.z, 2, true);
    this.settlementStreamer.preloadAroundSync(pose.x, pose.z, 260);
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.syncStreamingAround(
        this.buildingManager,
        pose.x,
        pose.z,
        320,
        400,
        true,
      );
    }
    this.quadTerrain.refineAroundSync(pose.x, pose.z, 44);
    this.faunaManager.preloadAround(pose.x, pose.z, 2);

    const resolvedY = this.walkableHeightAt(pose.x, pose.z, pose.y + 2);
    const safeY = Number.isFinite(resolvedY) ? resolvedY : pose.y;

    this.player.alive = true;
    this.player.state = 'idle';
    this.player.deathTimer = 0;
    this.player.hurtTimer = 0;
    this.player.hitFlashTimer = 0;
    this.player.blockFlashTimer = 0;
    this.player.knockbackVx = 0;
    this.player.knockbackVz = 0;
    this.player.defendHeld = false;
    this.player.isDefending = false;
    commandSetMoveDirection(this.player, 0, 0);

    const mov = this.player.movement;
    mov.x = pose.x;
    mov.z = pose.z;
    mov.y = safeY;
    mov.visualY = safeY;
    mov.groundY = safeY;
    mov.vx = 0;
    mov.vy = 0;
    mov.vz = 0;
    mov.speed = 0;
    mov.yaw = pose.yaw;
    mov.isGrounded = true;
    mov.isDodging = false;
    mov.isAirDodging = false;
    mov.dodgeElapsed = 0;
    mov.airDashUsedInJump = false;
    mov.water.inWater = false;
    mov.water.isSwimming = false;
    mov.water.isUnderwater = false;
    mov.water.isDiving = false;
    mov.water.submersionDepth = 0;
    mov.water.oxygen = mov.water.maxOxygen;
    mov.water.isRecoveringOxygen = false;
    mov.water.drownDamageCooldown = 0;
    mov.water.pressureDamageCooldown = 0;
    mov.water.pressureHazard = false;

    setInventorySlotDirect(
      this.player.inventory,
      { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
      { itemId: BUILDING_BENCH_ITEM.id, quantity: 1 },
    );
    syncPlayerEquipmentStats(this.player);
    this.player.hp = this.player.maxHp;
    this.syncBuildingMaterialPoolFromInventory();
    applyArmorVisualState(
      this.heroRig,
      buildCharacterArmorVisualState(this.player.inventory),
      this.isRangedWeaponEquipped(),
    );

    this.deathHandledForCurrentLife = false;
    this.activeContextualInteractable = null;
    this.selectionOutline.setTarget(null, null);
    this.activeDamagePopups = [];
    this.projectileWorld = createProjectileWorld();

    this.isoCamera.resetOrientation(pose.cameraAzimuthDeg);
    this.rangedAimCam.reset(pose.cameraAzimuthDeg);
    this.cameraEnv.reset(this.isoCamera.getTargetDistance());
    this.syncHeroFirstPersonVisibility(0);
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.05);
    this.animController.updateProjectiles(this.projectileWorld);
    this.isoCamera.snapToTarget({ x: pose.x, y: safeY, z: pose.z }, this.player.focusHeight);

    this.heroRig.root.visible = true;
    this.exploreMode = 'character';
    this.modeBlend = 1;
    this.phase = 'playing';
    this.input.setPhaseState(false, true);
    this.syncBuildingInputState();
    this.input.requestPointerLock();
    this.saveWorldPlayerPersistence(true);
    this.atmosphere.markShadowDirty();
    this.recordMapExplorationNow(pose.x, safeY, pose.z, 'character', true);
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
  }

  public restartCharacter(): void {
    if (this.titleOrbitMode) return;
    this.sound.unlock();
    if (this.workbenchSession.active) {
      this.workbenchExit(true);
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(false);
    this.settlementStreamer.unloadAll();
    this.buildingManager.resetAll();
    this.activeRespawnAnchor = null;
    clearWorldPlayerState(
      this.world.getSeed(),
      undefined,
      this.isFreeBuildMode() ? FREE_BUILD_PLAYER_STORAGE_PREFIX : undefined,
    );
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.clearPersisted();
      this.deathBackpackStore.clearAll();
      this.openWorldChests.clearAll();
      this.campfireStore.clearAll();
      this.deathBackpackRenderer.sync([], 0);
    }
    this.characterSpawned = false;
    this.spawnCharacterOnValidGround(true);
    this.heroRig.root.visible = true;
    this.exploreMode = 'character';
    this.modeBlend = 1;
    this.phase = 'playing';
    this.input.setPhaseState(false, true);
    this.syncBuildingInputState();
    this.input.requestPointerLock();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
  }

  public setPlayerAppearance(appearance: CharacterAppearanceConfig): void {
    const safe = sanitizeCharacterAppearance(appearance);
    this.playerAppearance = safe;
    applyPlayerAppearance(this.player, safe, PLAYER_RADIUS);
    applyCharacterAppearance(this.heroRig, safe);
    applyArmorVisualState(
      this.heroRig,
      buildCharacterArmorVisualState(this.player.inventory),
      this.isRangedWeaponEquipped(),
    );
    if (this.atmosphere) {
      this.atmosphere.registerObjectMaterials(this.heroRig.root);
    }
    if (!this.isFreeBuildMode()) {
      saveCharacterAppearanceForSeed(this.world.getSeed(), safe);
    }
    this.syncHeroFirstPersonVisibility(0);
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.016);
    this.emitHud(true);
  }

  public startNewAdventure(appearance: CharacterAppearanceConfig): void {
    const safe = sanitizeCharacterAppearance(appearance);
    this.playerAppearance = safe;
    if (!this.isFreeBuildMode()) {
      saveCharacterAppearanceForSeed(this.world.getSeed(), safe);
    }
    this.titleOrbitMode = false;
    this.keysHeld.clear();
    this.isDragging = false;
    this.restartCharacter();
  }

  public regenerateSeed(newSeed: string): void {
    const clean = newSeed.trim() || DEFAULT_WORLD_SEED;
    if (clean === this.world.getSeed()) return;
    this.playerAppearance =
      loadCharacterAppearanceForSeed(clean) ?? loadActiveCharacterAppearance();
    applyPlayerAppearance(this.player, this.playerAppearance, PLAYER_RADIUS);
    applyCharacterAppearance(this.heroRig, this.playerAppearance);

    this.closeActiveBaseModals();
    this.saveWorldPlayerPersistence(true, !this.player.alive);
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.save();
      this.deathBackpackStore.save();
      this.openWorldChests.save();
      this.campfireStore.save();
    }
    this.flushFreeBuildPersistence();
    this.mapSystem.flushPersistence();
    this.world.getCivilizations().flushPersistence();
    this.flushTerraformingPersistence();
    this.setMapOpen(false);
    this.lastMapProbeX = Number.NaN;
    this.lastMapProbeY = Number.NaN;
    this.lastMapProbeZ = Number.NaN;

    this.faunaRenderer.clear();
    this.localLights.dispose();
    this.sunShafts.dispose();
    this.groundMist.dispose();
    this.settlementStreamer.dispose();
    this.vegetationStreamer.dispose();
    this.quadTerrain.dispose();
    this.chunkStreamer.dispose();
    this.buildingManager.resetAll();
    this.deathBackpackRenderer.sync([], 0);
    this.voxelDamageTracker.clear();
    this.treeDamageTracker.clear();
    this.worldDropManager.clear();
    this.activeExplosives.length = 0;
    this.activeToolAim = null;
    this.activeTreeAim = null;
    this.projectileWorld = createProjectileWorld();
    this.activeDamagePopups = [];
    this.progressionState = createInitialStarterProgressionState();
    this.progressionPlacements = null;

    this.world = new WorldGeographicModel(clean, this.worldProfile);
    this.cachedCivTeleportVersion = -1;
    this.syncedSettlementLightVersion = -1;
    this.syncedSettlementLightIds.clear();
    this.hydrateWorldPersistence();
    this.openWorldBuildings.reload(clean);
    this.deathBackpackStore.reload(clean);
    this.openWorldChests.reload(clean);
    this.campfireStore.reload(clean);
    this.mapSystem = new WorldMapSystem(this.world);
    this.inlandWater.rebuild(this.world);
    const nextSpawn = this.isFreeBuildMode()
      ? { x: DEFAULT_FREE_BUILD_SPAWN.x, z: DEFAULT_FREE_BUILD_SPAWN.z }
      : this.world.findCharacterSpawnPoint();
    const maxAniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.chunkStreamer = new ChunkStreamingManager(this.world, this.scene, maxAniso);
    this.quadTerrain = new WorldQuadtreeTerrain(
      this.world,
      this.scene,
      this.oceanMatHandle,
      this.chunkStreamer,
      maxAniso,
    );
    this.vegetationStreamer = new VegetationStreamingManager(
      this.world,
      this.scene,
      this.world.vegetationModifications,
      maxAniso,
      { x: nextSpawn.x, z: nextSpawn.z, radius: 4.2 },
      (x, z, layer) =>
        this.world.getCivilizations().isPointExcludedForVegetation(x, z, layer === 'groundcover') ||
        (this.worldProfile === 'free_build' &&
          isPointOnFreeBuildPaving(x, z, this.world.getFreeBuildPaving())),
    );
    this.settlementStreamer = new SettlementStreamingManager(
      this.world,
      this.scene,
      this.buildingManager,
      this.buildingModels,
    );
    this.groundMist = new WorldGroundMistRenderer(this.world, this.scene);
    this.sunShafts = new WorldSunShaftRenderer(this.world, this.scene);
    this.localLights = new WorldLocalLightManager(this.world, this.scene);
    this.faunaManager = new FaunaManager(this.world, {
      x: nextSpawn.x,
      z: nextSpawn.z,
      radius: 22,
    });

    if (this.isFreeBuildMode()) {
      this.initializeFreeBuildProfile(clean);
    } else {
      this.openWorldBuildings.syncStreamingAround(
        this.buildingManager,
        nextSpawn.x,
        nextSpawn.z,
        320,
        400,
        true,
      );
    }

    this.registerWorldMaterialsWithAtmosphere();
    this.applyQualityToStreamers(this.atmosphere.getQualityConfig());
    if (this.debugRenderStage !== null) {
      this.applyDebugRenderStage(this.debugRenderStage);
    }

    this.characterSpawned = false;

    if (this.exploreMode === 'character') {
      this.spawnCharacterOnValidGround();
      this.heroRig.root.visible = true;
      this.modeBlend = 1;
      this.phase = this.player.alive ? 'playing' : 'gameover';
      this.input.setPhaseState(false, this.player.alive);
      this.syncBuildingInputState();
    } else if (this.isFreeBuildMode()) {
      this.heroRig.root.visible = false;
      this.buildingManager.enterBuildMode();
    } else {
      this.heroRig.root.visible = false;
      this.flyToScale('global');
    }

    this.atmosphere.markShadowDirty();
    this.emitHud(true);
    this.emitCreativeHud(true);
    this.emitSnapshot(true);
  }

  public flyToScale(preset: WorldCameraScalePreset): void {
    if (this.exploreMode === 'character') {
      this.setExploreMode('aerial', false);
    }
    const lm = this.world.getCameraLandmarks();
    const wl = this.world.getWaterLandmarks();
    if (preset === 'global') {
      this.cameraController.flyToPose({
        x: 0,
        y: 6750,
        z: 4750,
        yawDeg: 0,
        pitchDeg: -59,
      });
    } else if (preset === 'continental') {
      this.cameraController.flyToPose({
        x: lm.continentFocus.x,
        y: 1250,
        z: lm.continentFocus.z + 1250,
        yawDeg: 0,
        pitchDeg: -42,
      });
    } else if (preset === 'regional') {
      this.cameraController.flyToPose({
        x: lm.mountainFocus.x + 280,
        y: Math.max(320, lm.mountainFocus.y + 240),
        z: lm.mountainFocus.z + 460,
        yawDeg: 28,
        pitchDeg: -30,
      });
    } else if (preset === 'local') {
      this.cameraController.flyToPose({
        x: lm.localFocus.x,
        y: Math.max(18, lm.localFocus.y + 34),
        z: lm.localFocus.z + 52,
        yawDeg: 18,
        pitchDeg: -28,
      });
    } else if (preset === 'submarine') {
      this.cameraController.flyToPose({
        x: lm.submarineFocus.x,
        y: Math.min(-36, lm.submarineFocus.y + 42),
        z: lm.submarineFocus.z + 170,
        yawDeg: 0,
        pitchDeg: -20,
      });
    } else if (preset === 'river' && wl.riverFocus) {
      const lookYaw = THREE.MathUtils.radToDeg(
        Math.atan2(wl.riverFocus.dirX, wl.riverFocus.dirZ),
      );
      this.cameraController.flyToPose({
        x: wl.riverFocus.x + wl.riverFocus.dirX * 36,
        y: wl.riverFocus.y + 18,
        z: wl.riverFocus.z + wl.riverFocus.dirZ * 36,
        yawDeg: lookYaw,
        pitchDeg: -24,
      });
    } else if (preset === 'lake' && wl.lakeFocus) {
      const dist = Math.max(36, wl.lakeFocus.radius * 0.95);
      this.cameraController.flyToPose({
        x: wl.lakeFocus.x + dist * 0.5,
        y: wl.lakeFocus.y + 20,
        z: wl.lakeFocus.z + dist * 0.86,
        yawDeg: 30,
        pitchDeg: -24,
      });
    } else if (preset === 'waterfall' && wl.waterfallFocus) {
      // Position downstream of plunge pool looking directly upstream at the cascading curtain
      const lookYaw = THREE.MathUtils.radToDeg(
        Math.atan2(wl.waterfallFocus.dirX, wl.waterfallFocus.dirZ),
      );
      this.cameraController.flyToPose({
        x: wl.waterfallFocus.x + wl.waterfallFocus.dirX * 40,
        y: wl.waterfallFocus.y + Math.max(12, wl.waterfallFocus.dropHeight * 0.95),
        z: wl.waterfallFocus.z + wl.waterfallFocus.dirZ * 40,
        yawDeg: lookYaw,
        pitchDeg: -16,
      });
    } else if (preset === 'coast') {
      this.cameraController.flyToPose({
        x: wl.coastFocus.x + 26,
        y: Math.max(12, wl.coastFocus.y + 16),
        z: wl.coastFocus.z + 38,
        yawDeg: 34,
        pitchDeg: -22,
      });
    }
  }

  public focusContinent(index: number): void {
    if (this.exploreMode === 'character') {
      this.setExploreMode('aerial', false);
    }
    const c = this.world.getContinents()[index];
    if (!c) return;
    this.cameraController.flyToPose({
      x: c.centerX,
      y: 1320,
      z: c.centerZ + 1280,
      yawDeg: 0,
      pitchDeg: -43,
    });
  }

  private getLiveCivilizationTeleports(): readonly CivilizationTeleportDestination[] {
    const civMgr = this.world.getCivilizations();
    const version = civMgr.getStateVersion();
    const seed = this.world.getSeed();
    if (version !== this.cachedCivTeleportVersion || seed !== this.cachedCivTeleportSeed) {
      this.cachedCivTeleports = buildCivilizationTeleportDestinations(civMgr);
      this.cachedCivTeleportVersion = version;
      this.cachedCivTeleportSeed = seed;
    }
    return this.cachedCivTeleports;
  }

  /**
   * Flight-mode-only navigation teleport to a generated civilization or settlement.
   * Waits/preloads local voxel terrain, quadtree tiles, vegetation exclusion zones, and physical
   * settlement 3D buildings synchronously before finalizing camera placement so structures
   * are rendered immediately upon arrival.
   */
  public teleportToCivilizationPoint(destinationId: string): boolean {
    if (this.titleOrbitMode || this.exploreMode !== 'aerial') return false;
    const list = this.getLiveCivilizationTeleports();
    const dest = list.find((d) => d.id === destinationId);
    if (!dest) return false;

    this.setBodyDatasetKey('tpReady', 'loading');
    const safePose = computeSafeFlightTeleportPose(this.world, dest);
    this.keysHeld.clear();
    this.isDragging = false;

    // Synchronously preload terrain, voxel chunks, vegetation clearings, and 3D settlement structures
    this.chunkStreamer.preloadPatchSync(dest.x, dest.z, 3);
    this.quadTerrain.refineAroundSync(dest.x, dest.z, 130);
    this.vegetationStreamer.preloadPatchSync(dest.x, dest.z, 3, true);
    this.settlementStreamer.preloadSettlementSync(dest.settlementId);
    this.settlementStreamer.preloadAroundSync(dest.x, dest.z, 260);
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.syncStreamingAround(
        this.buildingManager,
        dest.x,
        dest.z,
        320,
        400,
        true,
      );
    }

    this.cameraController.snapToPose(safePose);
    this.preservedAerialPose = { ...safePose };

    const cam = this.cameraController.camera;
    const groundBelow = this.world.getElevationAt(safePose.x, safePose.z);
    const focus = this.cameraController.getFocusGroundPoint(groundBelow);
    this.syncSceneFrame(
      this.clock.elapsedTime,
      cam.position,
      focus.x,
      focus.z,
      focus.altitudeAboveTerrain,
      null,
      { x: dest.x, y: dest.y, z: dest.z },
    );
    this.atmosphere.markShadowDirty();
    this.syncSettlementDataset('ready');
    this.emitSnapshot(true);
    return true;
  }

  /**
   * Dynamically evolves a settlement by constructing a new modular 3D structure,
   * invalidating vegetation in its new footprint, rebuilding mounted meshes if loaded,
   * and persisting the updated civilization state.
   */
  public expandSettlement(
    settlementId: string,
    role: Extract<SettlementBuildingRole, 'dwelling' | 'granary' | 'workshop' | 'watchtower' | 'civic_hall' | 'identity_monument'>,
    options?: {
      origin?: 'evolved' | 'player';
      label?: string;
      twoStory?: boolean;
    },
  ): boolean {
    const civMgr = this.world.getCivilizations();
    const bp = civMgr.expandSettlement(settlementId, role, options);
    if (!bp) return false;
    this.vegetationStreamer.invalidateArea(bp.centerX, bp.centerZ, bp.footprintRadius + 6);
    if (this.settlementStreamer.isSettlementLoaded(settlementId)) {
      this.settlementStreamer.preloadSettlementSync(settlementId);
    }
    civMgr.saveToStorage();
    this.atmosphere.markShadowDirty();
    this.syncSettlementDataset();
    this.emitSnapshot(true);
    return true;
  }

  public getWorldModel(): WorldGeographicModel {
    return this.world;
  }

  public getMapSystem(): WorldMapSystem {
    return this.mapSystem;
  }

  public isMapOpen(): boolean {
    return this.mapOpen;
  }

  public toggleMap(): void {
    if (this.titleOrbitMode) return;
    if (this.exploreMode === 'character' && this.phase !== 'playing') return;
    this.setMapOpen(!this.mapOpen);
  }

  public closeMap(): void {
    if (!this.mapOpen) return;
    this.setMapOpen(false);
  }

  private setMapOpen(open: boolean): void {
    if (this.mapOpen === open) return;
    this.mapOpen = open;
    this.keysHeld.clear();
    this.isDragging = false;
    if (open) {
      this.closeActiveBaseModals();
      if (this.inventoryOpen) {
        this.inventoryOpen = false;
        this.input.setInventoryOpen(false);
      }
      if (this.buildingManager.catalogOpen) {
        this.buildingManager.toggleCatalog(false);
        this.syncBuildingInputState();
      }
      this.exitRangedAimMode(true);
      cancelActiveWeaponActions(this.player, false);
      commandSetDefending(this.player, false);
      commandSetMoveDirection(this.player, 0, 0);
      this.input.setChargingSpecialActive(false);
      this.input.setMapOpen(true);
      this.renderer.domElement.style.cursor = 'default';
      if (this.exploreMode === 'character' && this.characterSpawned) {
        this.recordMapExplorationNow(
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          'character',
          true,
        );
      } else {
        const cp = this.cameraController.getPosition();
        this.recordMapExplorationNow(cp.x, cp.y, cp.z, 'aerial', true);
      }
      this.mapSystem.flushPersistence();
    } else {
      this.input.setMapOpen(false);
      this.renderer.domElement.style.cursor =
        this.exploreMode === 'character' ? 'none' : 'grab';
      this.clock.getDelta();
    }
    this.syncBodyDataset();
    this.emitSnapshot(true);
    this.emitHud(true);
  }

  public createMapMarker(input: {
    name: string;
    category: MapMarkerCategory;
    layer: MapLayerMode;
    x: number;
    y: number;
    z: number;
  }): MapMarker {
    const marker = this.mapSystem.createMarker(input);
    this.emitSnapshot(true);
    return marker;
  }

  public renameMapMarker(id: string, nextName: string): void {
    if (this.mapSystem.renameMarker(id, nextName)) {
      this.emitSnapshot(true);
    }
  }

  public updateMapMarkerCategory(id: string, category: MapMarkerCategory): void {
    if (this.mapSystem.updateMarkerCategory(id, category)) {
      this.emitSnapshot(true);
    }
  }

  public deleteMapMarker(id: string): void {
    if (this.mapSystem.deleteMarker(id)) {
      this.emitSnapshot(true);
    }
  }

  private recordMapExplorationNow(
    x: number,
    y: number,
    z: number,
    mode: 'character' | 'aerial',
    force = false,
  ): boolean {
    if (!force && Number.isFinite(this.lastMapProbeX)) {
      const dh = Math.hypot(x - this.lastMapProbeX, z - this.lastMapProbeZ);
      const dv = Math.abs(y - this.lastMapProbeY);
      if (dh < 8 && dv < 3) return false;
    }
    this.lastMapProbeX = x;
    this.lastMapProbeY = y;
    this.lastMapProbeZ = z;
    return this.mapSystem.recordObserverPosition({
      x,
      y,
      z,
      mode,
      surfaceElevation: this.world.getElevationAt(x, z),
    });
  }

  public getAtmosphereState(): AtmosphereStatusSnapshot {
    return this.atmosphere.getSnapshot();
  }

  public getTimeOfDay(): number {
    return this.atmosphere.getTimeOfDay();
  }

  public setTimeOfDay(timeOfDay: number): void {
    this.atmosphere.setTimeOfDay(timeOfDay);
  }

  public setDayCycleSpeed(speed: number): void {
    this.atmosphere.setDayCycleSpeed(speed);
  }

  public setEclipseStrength(strength: number): void {
    this.atmosphere.setEclipseStrength(strength);
  }

  public setCelestialEvent(event: Partial<CelestialEventState>): void {
    this.atmosphere.setCelestialEvent(event);
  }

  public isDiagnosticsVisible(): boolean {
    return this.diagnosticsVisible;
  }

  public setDiagnosticsVisible(visible: boolean): void {
    if (this.diagnosticsVisible === visible) return;
    this.diagnosticsVisible = visible;
    this.emitSnapshot(true);
  }

  public toggleDiagnostics(): void {
    this.setDiagnosticsVisible(!this.diagnosticsVisible);
  }

  public isFaunaDevOpen(): boolean {
    return this.faunaDevOpen;
  }

  public setFaunaDevOpen(open: boolean): void {
    if (this.faunaDevOpen === open) return;
    this.faunaDevOpen = open;
    this.emitSnapshot(true);
  }

  public toggleFaunaDevPanel(): void {
    this.setFaunaDevOpen(!this.faunaDevOpen);
  }

  public setFaunaDebugOverlayEnabled(enabled: boolean): void {
    this.faunaRenderer.setDebugOverlayEnabled(enabled);
    this.emitSnapshot(true);
  }

  public setFaunaAiPaused(paused: boolean): void {
    this.faunaManager.setPaused(paused);
    this.emitSnapshot(true);
  }

  private getDevReferenceAnchor(): { x: number; z: number; yaw: number } {
    const activeCam =
      this.exploreMode === 'character' ? this.isoCamera.camera : this.cameraController.camera;
    activeCam.getWorldDirection(this._camDirTmp);
    const camYaw = Math.atan2(this._camDirTmp.x, this._camDirTmp.z);
    if (this.exploreMode === 'character' && this.characterSpawned) {
      return {
        x: this.player.movement.x,
        z: this.player.movement.z,
        yaw: camYaw,
      };
    }
    return { x: activeCam.position.x, z: activeCam.position.z, yaw: camYaw };
  }

  public spawnDevFauna(
    speciesId: FaunaSpeciesId,
    distMeters = 7.5,
    opts?: {
      hunger?: number;
      thirst?: number;
      fatigue?: number;
      initialState?: FaunaBehaviorState;
    },
  ): FaunaActor {
    const anchor = this.getDevReferenceAnchor();
    const fx = Math.sin(anchor.yaw);
    const fz = Math.cos(anchor.yaw);
    const rx = fz;
    const rz = -fx;

    // Fan sequential dev spawns across a clear arc in front of the view so species never overlap
    let devCount = 0;
    for (const a of this.faunaManager.getAllActors()) {
      if (a.isDevSpawn) devCount++;
    }
    const slotOffsets = [0, -2.8, 2.8, -5.4, 5.4, -1.5, 1.5, -4.0, 4.0];
    const latOffset = slotOffsets[devCount % slotOffsets.length];
    const depthOffset = Math.floor(devCount / 3) * 2.4;
    const sx = anchor.x + fx * (distMeters + depthOffset) + rx * latOffset;
    const sz = anchor.z + fz * (distMeters + depthOffset) + rz * latOffset;

    const actor = this.faunaManager.spawnActorNear(speciesId, sx, sz, {
      ...opts,
      yaw: anchor.yaw + Math.PI * 0.72,
      isDevSpawn: true,
    });
    if (actor.domain === 'flying' && actor.state !== 'perch') {
      const ground = this.world.getElevationAt(actor.x, actor.z) + 1;
      actor.y = ground + 4.4;
      actor.homeY = actor.y;
    }
    this.emitSnapshot(true);
    return actor;
  }

  public spawnDevEcosystemScenario(
    scenario: 'wolf_vs_deer' | 'eagle_vs_hare' | 'bear_river' | 'deer_herd' | 'boar_pack',
  ): void {
    const anchor = this.getDevReferenceAnchor();
    const fx = Math.sin(anchor.yaw);
    const fz = Math.cos(anchor.yaw);
    const rx = fz;
    const rz = -fx;

    if (scenario === 'wolf_vs_deer') {
      this.faunaManager.spawnActorNear('meadow_stag', anchor.x + fx * 12, anchor.z + fz * 12, {
        initialState: 'forage',
      });
      this.faunaManager.spawnActorNear(
        'timber_wolf',
        anchor.x + fx * 22 + rx * 4,
        anchor.z + fz * 22 + rz * 4,
        { hunger: 85, initialState: 'hunt' },
      );
      this.faunaManager.spawnActorNear(
        'timber_wolf',
        anchor.x + fx * 24 - rx * 4,
        anchor.z + fz * 24 - rz * 4,
        { hunger: 85, initialState: 'hunt' },
      );
    } else if (scenario === 'eagle_vs_hare') {
      this.faunaManager.spawnActorNear('meadow_hare', anchor.x + fx * 10, anchor.z + fz * 10, {
        initialState: 'forage',
      });
      this.faunaManager.spawnActorNear('highland_eagle', anchor.x + fx * 14, anchor.z + fz * 14, {
        hunger: 85,
        initialState: 'fly',
      });
    } else if (scenario === 'bear_river') {
      this.faunaManager.spawnActorNear('brown_bear', anchor.x + fx * 12, anchor.z + fz * 12, {
        hunger: 75,
        thirst: 75,
        initialState: 'forage',
      });
    } else if (scenario === 'deer_herd') {
      for (let i = -1; i <= 1; i++) {
        this.faunaManager.spawnActorNear(
          'meadow_stag',
          anchor.x + fx * (11 + Math.abs(i) * 2) + rx * i * 3.5,
          anchor.z + fz * (11 + Math.abs(i) * 2) + rz * i * 3.5,
          { groupId: 'dev_deer_herd', initialState: 'forage' },
        );
      }
    } else if (scenario === 'boar_pack') {
      for (let i = 0; i < 2; i++) {
        this.faunaManager.spawnActorNear(
          'wild_boar',
          anchor.x + fx * 11 + rx * (i === 0 ? -2.2 : 2.2),
          anchor.z + fz * 11 + rz * (i === 0 ? -2.2 : 2.2),
          { groupId: 'dev_boar_sounder', initialState: 'forage' },
        );
      }
    }
    this.emitSnapshot(true);
  }

  public setDevFaunaOverride(actorId: string, state: FaunaBehaviorState | null): boolean {
    const ok = this.faunaManager.setActorStateOverride(actorId, state);
    this.emitSnapshot(true);
    return ok;
  }

  public clearDevFauna(): number {
    const removed = this.faunaManager.despawnDevActors();
    this.emitSnapshot(true);
    return removed;
  }

  public getFaunaInspectorList(maxCount = 16): FaunaInspectorEntry[] {
    const anchor = this.getDevReferenceAnchor();
    const list: FaunaInspectorEntry[] = [];
    for (const actor of this.faunaManager.getAllActors()) {
      if (!actor.alive || actor.tier === 'far') continue;
      const dist = Math.hypot(actor.x - anchor.x, actor.z - anchor.z);
      if (dist > 78) continue;
      const sp = FAUNA_CATALOG[actor.speciesId];
      const tpl = this.faunaRenderer.getTemplateStats(actor.speciesId);
      list.push({
        id: actor.id,
        speciesId: actor.speciesId,
        speciesName: sp.name,
        domain: actor.domain,
        state: actor.state,
        manualOverride: actor.manualStateOverride,
        distanceMeters: Number(dist.toFixed(1)),
        hp: Math.round(actor.hp),
        maxHp: actor.maxHp,
        perceivedTargetLabel: actor.perceivedTargetLabel,
        habitatSuitability: actor.habitatSuitability,
        needs: { ...actor.needs },
        mfsLoaded: tpl.loaded,
        mfsVoxels: tpl.voxels,
        mfsTriangles: tpl.triangles,
        isDevSpawn: Boolean(actor.isDevSpawn),
      });
    }
    list.sort((a, b) => a.distanceMeters - b.distanceMeters);
    if (list.length > maxCount) list.length = maxCount;
    return list;
  }

  public isAutoQualityEnabled(): boolean {
    return this.qualityController.isAutoEnabled();
  }

  public setQualitySelection(selection: AtmosphereQualityPreset | 'auto'): void {
    if (selection === 'auto') {
      const current = this.atmosphere.getQualityConfig().preset;
      const tier: QualityLadderTier = QUALITY_LADDER.includes(current as QualityLadderTier)
        ? (current as QualityLadderTier)
        : 'high';
      this.qualityController.setAutoEnabled(true, tier);
      if (current === 'recovery' || current === 'software') {
        this.applyPresetInternal(tier, false);
      } else {
        this.emitSnapshot(true);
      }
      return;
    }

    if (QUALITY_LADDER.includes(selection as QualityLadderTier)) {
      this.qualityController.setManualPreset(selection as QualityLadderTier);
    } else {
      this.qualityController.setAutoEnabled(false);
    }
    this.applyPresetInternal(selection, false);
  }

  public setAtmosphereQuality(preset: AtmosphereQualityPreset): void {
    if (QUALITY_LADDER.includes(preset as QualityLadderTier)) {
      this.qualityController.setManualPreset(preset as QualityLadderTier);
    }
    this.applyPresetInternal(preset, false);
  }

  private applyPresetInternal(preset: AtmosphereQualityPreset, fromAuto: boolean): void {
    if (preset !== 'recovery') {
      this.presetBeforeRecovery = preset;
      this.postProcessing.clearRuntimeFallback();
    }
    if (!fromAuto && preset === 'recovery') {
      this.qualityController.setAutoEnabled(false);
    }
    this.atmosphere.setQualityPreset(preset);
    const cfg = this.atmosphere.getQualityConfig();
    this.postProcessing.applyQualityConfig(cfg);
    this.applyQualityToStreamers(cfg);
    this.emitSnapshot(true);
  }

  public isVisualRecoveryMode(): boolean {
    return this.atmosphere.getQualityConfig().preset === 'recovery';
  }

  public setVisualRecoveryMode(enabled: boolean): void {
    if (enabled) {
      const current = this.atmosphere.getQualityConfig().preset;
      if (current !== 'recovery') {
        this.presetBeforeRecovery = current;
      }
      this.debugRenderStage = null;
      this.applyDebugRenderStage(null);
      this.setAtmosphereQuality('recovery');
    } else {
      const restore =
        this.presetBeforeRecovery === 'recovery'
          ? this.isSoftwareGl
            ? 'software'
            : 'high'
          : this.presetBeforeRecovery;
      this.setAtmosphereQuality(restore);
    }
  }

  public toggleVisualRecoveryMode(): void {
    this.setVisualRecoveryMode(!this.isVisualRecoveryMode());
  }

  public setDebugRenderStage(stage: number | null): void {
    if (stage !== null && (!Number.isInteger(stage) || stage < 1 || stage > 10)) {
      return;
    }
    this.debugRenderStage = stage;
    this.applyDebugRenderStage(stage);
    this.emitSnapshot(true);
  }

  private applyDebugRenderStage(stage: number | null): void {
    if (stage === null) {
      this.scene.overrideMaterial = null;
      const vegRoot = this.scene.getObjectByName('ProceduralVegetationRoot');
      if (vegRoot) vegRoot.visible = true;
      const faunaRoot = this.scene.getObjectByName('FaunaRoot');
      if (faunaRoot) faunaRoot.visible = true;
      this.oceanMatHandle.material.visible = true;
      for (const m of this.inlandWater.getMaterials()) {
        m.visible = true;
      }
      this.postProcessing.setStageOverrides({});
      return;
    }

    // Stage 1: raw terrain geometry with unshaded vertex colors; Stage 2+: stylized terrain materials & textures
    if (stage === 1) {
      if (!this.stage1BasicMat) {
        this.stage1BasicMat = new THREE.MeshBasicMaterial({ vertexColors: true });
      }
      this.scene.overrideMaterial = this.stage1BasicMat;
    } else {
      this.scene.overrideMaterial = null;
    }

    const showVegAndFauna = stage >= 6;
    const vegRoot = this.scene.getObjectByName('ProceduralVegetationRoot');
    if (vegRoot) vegRoot.visible = showVegAndFauna;
    const setRoot = this.scene.getObjectByName('ProceduralSettlementPropsRoot');
    if (setRoot) setRoot.visible = showVegAndFauna;
    const faunaRoot = this.scene.getObjectByName('FaunaRoot');
    if (faunaRoot) faunaRoot.visible = showVegAndFauna;

    const showWater = stage >= 7;
    this.oceanMatHandle.material.visible = showWater;
    for (const m of this.inlandWater.getMaterials()) {
      m.visible = showWater;
    }

    // Preset baseline for stage >= 5 (CSM) vs < 5 (no shadows)
    const targetPreset: AtmosphereQualityPreset =
      stage >= 5 ? (this.isSoftwareGl ? 'software' : 'high') : 'recovery';
    this.atmosphere.setQualityPreset(targetPreset);
    const cfg = this.atmosphere.getQualityConfig();
    this.applyQualityToStreamers(cfg);

    if (stage >= 8) {
      this.postProcessing.setStageOverrides({
        ssao: true,
        sunRays: stage >= 9,
        bloom: stage >= 10,
      });
    } else {
      this.postProcessing.setStageOverrides({
        ssao: false,
        sunRays: false,
        bloom: false,
      });
    }
    this.postProcessing.applyQualityConfig(cfg);
  }

  private registerWorldMaterialsWithAtmosphere(): void {
    const chunkMats = this.chunkStreamer.getMaterials();
    for (let i = 0; i < chunkMats.length; i++) {
      this.atmosphere.registerMaterial(chunkMats[i]);
    }
    const quadMats = this.quadTerrain.getMaterials();
    for (let i = 0; i < quadMats.length; i++) {
      this.atmosphere.registerMaterial(quadMats[i]);
    }
    const oceanMats = this.oceanMatHandle.getMaterials();
    for (let i = 0; i < oceanMats.length; i++) {
      this.atmosphere.registerMaterial(oceanMats[i]);
    }
    const inlandMats = this.inlandWater.getMaterials();
    for (let i = 0; i < inlandMats.length; i++) {
      this.atmosphere.registerMaterial(inlandMats[i]);
    }
    const vegMats = this.vegetationStreamer.getMaterials();
    for (let i = 0; i < vegMats.length; i++) {
      this.atmosphere.registerMaterial(vegMats[i]);
    }
    this.atmosphere.registerObjectMaterials(this.heroRig.root);
    const workbenchMats = this.workbenchRenderer.getMaterials();
    for (let i = 0; i < workbenchMats.length; i++) {
      this.atmosphere.registerMaterial(workbenchMats[i]);
    }
    this.buildingModels.setOnMaterialCreated?.((m) => this.atmosphere.registerMaterial(m));
    this.faunaRenderer.setOnRigCreated((root) => this.atmosphere.registerObjectMaterials(root));
  }

  private applyQualityToStreamers(cfg: {
    chunkConcealmentMs: number;
    chunkRadius: number;
    vegetationRadiusScale: number;
    lodDistanceScale: number;
  }): void {
    this.chunkStreamer.setConcealmentDurationMs(cfg.chunkConcealmentMs);
    this.chunkStreamer.setStreamRadiusOverride(
      this.isSoftwareGl ? Math.min(3, cfg.chunkRadius) : cfg.chunkRadius,
    );
    this.quadTerrain.setConcealmentDurationMs(cfg.chunkConcealmentMs);
    this.vegetationStreamer.setConcealmentDurationMs(cfg.chunkConcealmentMs);
    this.vegetationStreamer.setQualityScale(cfg.vegetationRadiusScale, cfg.lodDistanceScale);
    this.settlementStreamer.setQualityScale(cfg.vegetationRadiusScale);
    this.activeLodDistanceScale = cfg.lodDistanceScale;
  }

  public togglePause(): void {
    if (this.exploreMode !== 'character' || this.titleOrbitMode) return;
    if (this.phase === 'playing') {
      if (this.mapOpen) {
        this.setMapOpen(false);
        return;
      }
      if (this.inventoryOpen) {
        this.setInventoryOpen(false);
        return;
      }
      this.exitRangedAimMode(true);
      if (this.buildingManager.catalogOpen) {
        this.buildingManager.toggleCatalog(false);
        this.syncBuildingInputState();
      }
      this.phase = 'paused';
      this.input.setPhaseState(false, false);
      this.syncBodyDataset();
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.input.setPhaseState(false, true);
      this.syncBuildingInputState();
      this.input.requestPointerLock();
      this.clock.getDelta();
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  public toggleMute(): void {
    this.sound.setMuted(!this.sound.muted);
    this.emitHud(true);
  }

  public toggleInventory(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (this.mapOpen) {
      this.setMapOpen(false);
    }
    this.setInventoryOpen(!this.inventoryOpen);
  }

  public closeInventory(): void {
    if (!this.inventoryOpen) return;
    this.setInventoryOpen(false);
  }

  private setInventoryOpen(open: boolean): void {
    if (this.inventoryOpen === open) return;
    this.inventoryOpen = open;
    if (open) {
      this.closeActiveBaseModals();
      if (this.workbenchSession.active) {
        this.workbenchExit(true);
      }
      if (this.buildingManager.catalogOpen) {
        this.buildingManager.toggleCatalog(false);
        this.syncBuildingInputState();
      }
      this.exitRangedAimMode(true);
      cancelActiveWeaponActions(this.player, false);
      commandSetDefending(this.player, false);
      commandSetMoveDirection(this.player, 0, 0);
      this.input.setChargingSpecialActive(false);
      this.input.setInventoryOpen(true);
    } else {
      this.input.setInventoryOpen(false);
      this.clock.getDelta();
    }
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private syncBuildingMaterialPoolFromInventory(): void {
    if (this.environmentConfig.infiniteBuildingResources) return;
    this.buildingManager.setMaterialStock(
      'wood',
      countItemInInventory(this.player.inventory, 'wood_timber'),
    );
    this.buildingManager.setMaterialStock(
      'stone',
      countItemInInventory(this.player.inventory, 'forged_stone'),
    );
    this.buildingManager.setMaterialStock(
      'metal',
      countItemInInventory(this.player.inventory, 'raw_iron'),
    );
    this.buildingManager.setMaterialStock(
      'arcane',
      countItemInInventory(this.player.inventory, 'arcane_shard'),
    );
  }

  private onInventoryChanged(syncWeaponsAndBuild: boolean): void {
    syncPlayerEquipmentStats(this.player);
    this.syncBuildingMaterialPoolFromInventory();
    if (syncWeaponsAndBuild) {
      cancelActiveWeaponActions(this.player, false);
      commandSetDefending(this.player, false);
      this.exitRangedAimMode(true);
      if (isBuildingToolEquipped(this.player.inventory)) {
        this.buildingManager.enterBuildMode();
        this.updateBuildingAim();
      } else {
        this.buildingManager.exitBuildMode();
      }
      this.syncBuildingInputState();
    }
    applyArmorVisualState(
      this.heroRig,
      buildCharacterArmorVisualState(this.player.inventory),
      this.isRangedWeaponEquipped(),
    );
    this.input.setChargingSpecialActive(this.player.special.isCharging);
    if (
      this.characterSpawned &&
      this.player.alive &&
      !this.initialInspectCave &&
      !this.initialInspectCity
    ) {
      this.saveWorldPlayerPersistence(true);
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public moveInventorySlot(from: InventorySlotLocation, to: InventorySlotLocation): void {
    if (this.exploreMode !== 'character') return;
    const res = moveOrSwapInventorySlots(this.player.inventory, from, to);
    if (res.moved) {
      this.sound.unlock();
      this.sound.playInventoryEquip();
      this.onInventoryChanged(true);
    }
  }

  public splitInventoryStack(from: InventorySlotLocation, to?: InventorySlotLocation): void {
    if (this.exploreMode !== 'character') return;
    const res = splitInventoryStack(this.player.inventory, from, to);
    if (res.split) {
      this.sound.unlock();
      this.sound.playBuildSnap();
      this.onInventoryChanged(false);
    }
  }

  public quickTransferInventorySlot(from: InventorySlotLocation): void {
    if (this.exploreMode !== 'character') return;
    const res = quickTransferInventorySlot(this.player.inventory, from);
    if (res.transferred) {
      this.sound.unlock();
      this.sound.playInventoryEquip();
      this.onInventoryChanged(true);
    }
  }

  private getNearbyCraftingStationTypes(range = 4.6): CraftingStationType[] {
    if (this.workbenchStations.length === 0) return [];
    const px = this.player.movement.x;
    const py = this.player.movement.y;
    const pz = this.player.movement.z;
    const found: CraftingStationType[] = [];
    for (let i = 0; i < this.workbenchStations.length; i++) {
      const wb = this.workbenchStations[i];
      if (Math.hypot(wb.x - px, wb.z - pz) <= range && Math.abs(wb.y - py) <= 2.6) {
        const st = wb.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE;
        if (!found.includes(st)) {
          found.push(st);
        }
      }
    }
    return found;
  }

  private getNearestWorkbenchStation(x: number, z: number): WorkbenchStationRecord | null {
    let best: WorkbenchStationRecord | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.workbenchStations.length; i++) {
      const wb = this.workbenchStations[i];
      const dx = wb.x - x;
      const dz = wb.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = wb;
      }
    }
    return best;
  }

  private isBedAnchorValid(anchor: SavedRespawnAnchor | null): boolean {
    if (!anchor || anchor.kind !== 'bed' || !anchor.bedStructureId) return false;
    if (this.buildingManager.structures.some((s) => s.id === anchor.bedStructureId && isBedPiece(s.pieceId))) {
      return true;
    }
    return this.openWorldBuildings
      .getAll()
      .some((s) => s.id === anchor.bedStructureId && isBedPiece(s.pieceId));
  }

  private rebuildDynamicWorkbenchStations(): void {
    const combined: WorkbenchStationRecord[] = [];
    for (let i = 0; i < this.starterCampWorkbenches.length; i++) {
      const st = this.starterCampWorkbenches[i];
      combined.push(st);
      if (st.stationType === 'campfire' && !this.isFreeBuildMode()) {
        this.campfireStore.ensureCampfire(st.id, DEFAULT_STARTER_CAMPFIRE_EMBERS_SEC);
      }
    }
    if (!this.isFreeBuildMode()) {
      for (let i = 0; i < this.buildingManager.structures.length; i++) {
        const inst = this.buildingManager.structures[i];
        const stationType = getCraftingStationTypeForPiece(inst.pieceId);
        if (!stationType) continue;
        const def = getCraftingStationDef(stationType);
        combined.push({
          id: inst.id,
          name: def.name,
          stationType,
          x: inst.position.x,
          y: inst.position.y,
          z: inst.position.z,
          yaw: inst.yaw,
          chunkX: Math.floor(inst.position.x / 32),
          chunkZ: Math.floor(inst.position.z / 32),
          managedByBuildingManager: true,
        });
        if (stationType === 'campfire') {
          this.campfireStore.ensureCampfire(inst.id, 0);
        }
      }
    }
    this.workbenchStations = combined;
    this.lastSyncedStationStructureVersion = this.buildingManager.getStructureVersion();
  }

  private findNearestNearbyStation(
    stationType: CraftingStationType,
    range = 4.6,
  ): WorkbenchStationRecord | null {
    const px = this.player.movement.x;
    const py = this.player.movement.y;
    const pz = this.player.movement.z;
    let best: WorkbenchStationRecord | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.workbenchStations.length; i++) {
      const wb = this.workbenchStations[i];
      if ((wb.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE) !== stationType) continue;
      const d = Math.hypot(wb.x - px, wb.z - pz);
      if (d <= range && Math.abs(wb.y - py) <= 2.6 && d < bestDist) {
        bestDist = d;
        best = wb;
      }
    }
    return best;
  }

  public craftInventoryRecipe(recipeId: string): void {
    if (this.exploreMode !== 'character') return;
    if (this.buildingManager.getStructureVersion() !== this.lastSyncedStationStructureVersion) {
      this.rebuildDynamicWorkbenchStations();
    }
    const recipeDef = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    let litCampfireStationId: string | null = null;
    if (
      recipeDef?.stationType === 'campfire' &&
      !recipeDef.craftableByHand &&
      !this.isFreeBuildMode() &&
      !this.environmentConfig.infiniteBuildingResources
    ) {
      const nearCampfire = this.findNearestNearbyStation('campfire', 4.6);
      if (nearCampfire && !this.campfireStore.canCook(nearCampfire.id)) {
        const anyLit = this.workbenchStations.find(
          (wb) =>
            (wb.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE) === 'campfire' &&
            Math.hypot(wb.x - this.player.movement.x, wb.z - this.player.movement.z) <= 4.6 &&
            Math.abs(wb.y - this.player.movement.y) <= 2.6 &&
            this.campfireStore.canCook(wb.id),
        );
        if (!anyLit) {
          this.sound.unlock();
          this.sound.playBuildInvalid();
          this.setTerraformingStatus(
            'Fogueira apagada! Adicione combustível antes de cozinhar.',
            2.6,
          );
          this.emitHud(true);
          return;
        }
        litCampfireStationId = anyLit.id;
      } else if (nearCampfire && this.campfireStore.canCook(nearCampfire.id)) {
        litCampfireStationId = nearCampfire.id;
      }
    }
    const nearbyStationTypes = this.isFreeBuildMode()
      ? undefined
      : this.getNearbyCraftingStationTypes();
    const res = craftRecipeInInventory(
      this.player.inventory,
      recipeId,
      this.environmentConfig,
      nearbyStationTypes !== undefined
        ? {
            enforceStationRequirement: !this.environmentConfig.infiniteBuildingResources,
            availableStationTypes: nearbyStationTypes,
          }
        : undefined,
    );
    if (res.crafted) {
      if (litCampfireStationId) {
        this.campfireStore.consumeBurnForCooking(litCampfireStationId, COOKING_FUEL_COST_SECONDS);
      }
      this.sound.unlock();
      this.sound.playInventoryCraft();
      this.onInventoryChanged(false);
    } else if (res.reason) {
      this.sound.unlock();
      this.sound.playBuildInvalid();
      this.setTerraformingStatus(res.reason, 2.2);
      this.emitHud(true);
    }
  }

  public useOrEquipInventorySlot(loc: InventorySlotLocation): void {
    if (this.exploreMode !== 'character') return;
    const stack = getStackAtLocation(this.player.inventory, loc);
    if (!stack) return;
    const def = getItemDefinition(stack.itemId);
    if (!def) return;

    this.sound.unlock();
    if (loc.area === 'equipment') {
      const res = quickTransferInventorySlot(this.player.inventory, loc);
      if (res.transferred) {
        this.sound.playInventoryEquip();
        this.onInventoryChanged(true);
      }
      return;
    }

    if (def.category === 'consumable') {
      const healAmt = resolveConsumableHealAmount(def);
      if (healAmt === null) {
        this.setTerraformingStatus(
          `${def.name}: efeito ainda configurável (nenhum valor de cura definido).`,
          2.2,
        );
        return;
      }
      if (healAmt > 0 && this.player.hp < this.player.maxHp) {
        if (loc.area === 'hotbar' && this.player.inventory.selectedSlotIndex === loc.index) {
          const used = commandUseEquippedConsumable(this.player);
          if (used.used) {
            this.sound.playConsumePotion();
            this.onInventoryChanged(false);
          }
          return;
        }
        if (stack.quantity <= 1) {
          if (loc.area === 'backpack') {
            this.player.inventory.backpackSlots[loc.index] = null;
          } else if (loc.area === 'hotbar') {
            this.player.inventory.hotbarStacks[loc.index] = null;
            this.player.inventory.slots[loc.index] = null;
          }
          this.player.inventory.version++;
        } else {
          consumeItemFromInventory(this.player.inventory, stack.itemId, 1);
        }
        healPlayerCharacter(this.player, healAmt);
        this.sound.playConsumePotion();
        this.onInventoryChanged(false);
      }
      return;
    }

    if (def.compatibleSlots.length > 0) {
      const emptyCompat = def.compatibleSlots.find(
        (k) => !this.player.inventory.equipmentSlots[k],
      );
      const targetSlot = emptyCompat ?? def.compatibleSlots[0];
      const res = moveOrSwapInventorySlots(this.player.inventory, loc, {
        area: 'equipment',
        slotKey: targetSlot,
      });
      if (res.moved) {
        this.sound.playInventoryEquip();
        this.onInventoryChanged(true);
      }
    }
  }

  public openBuildingFromInventory(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    this.setInventoryOpen(false);
    this.selectHotbarSlotIndex(BUILDING_BENCH_SLOT_INDEX);
    if (this.buildingManager.active && !this.buildingManager.catalogOpen) {
      this.toggleBuildingCatalog();
    }
  }

  public selectHotbarSlotIndex(slotIndex: number): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (slotIndex < 0 || slotIndex >= 7) return;
    this.sound.unlock();

    if (this.workbenchSession.active) {
      selectHotbarSlot(this.player.inventory, slotIndex);
      this.buildingManager.exitBuildMode();
      this.input.setChargingSpecialActive(false);
      this.syncBuildingInputState();
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }

    if (slotIndex !== BUILDING_BENCH_SLOT_INDEX) {
      this.lastCombatSlotIndex = slotIndex;
    }

    selectHotbarSlot(this.player.inventory, slotIndex);
    cancelActiveWeaponActions(this.player, true);
    commandSetDefending(this.player, false);
    this.exitRangedAimMode(true);
    if (isBuildingToolEquipped(this.player.inventory)) {
      this.buildingManager.enterBuildMode();
      this.updateBuildingAim();
    } else {
      this.buildingManager.exitBuildMode();
    }

    this.input.setChargingSpecialActive(false);
    this.syncBuildingInputState();
    if (
      this.characterSpawned &&
      this.player.alive &&
      !this.initialInspectCave &&
      !this.initialInspectCity
    ) {
      this.saveWorldPlayerPersistence(true);
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchHotbarSlotClicked(slotIndex: number): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (slotIndex < 0 || slotIndex >= 7) return;
    if (!this.workbenchSession.active) {
      this.selectHotbarSlotIndex(slotIndex);
      return;
    }
    if (slotIndex !== this.player.inventory.selectedSlotIndex) {
      this.selectHotbarSlotIndex(slotIndex);
      return;
    }
    this.workbenchWithdrawFromHotbar(slotIndex);
  }

  private canBuildNow(): boolean {
    if (this.titleOrbitMode || this.phase !== 'playing') return false;
    return this.exploreMode === 'character' || (this.isFreeBuildMode() && this.exploreMode === 'aerial');
  }

  public selectBuildingBarSlot(slotIndex: number): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    if (this.buildingManager.selectBarSlot(slotIndex)) {
      if (this.isFreeBuildMode()) {
        this.creativeToolMode = 'place';
        this.creativeActiveBlueprintId = null;
        this.cancelCreativeGroupMove();
      }
      this.sound.playBuildSnap();
      this.updateBuildingAim();
      this.syncBuildingInputState();
      this.emitHud(true);
      this.emitCreativeHud(true);
    }
  }

  public selectBuildingPiece(pieceId: BuildingPieceId): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    this.buildingManager.selectPieceFromCatalog(pieceId);
    if (this.isFreeBuildMode()) {
      this.creativeToolMode = 'place';
      this.creativeActiveBlueprintId = null;
      this.cancelCreativeGroupMove();
    }
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  public toggleBuildingCatalog(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    const open = this.buildingManager.toggleCatalog();
    if (open) {
      this.keysHeld.clear();
      this.isDragging = false;
    }
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  public closeBuildingCatalog(): void {
    if (!this.buildingManager.catalogOpen) return;
    this.buildingManager.toggleCatalog(false);
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  public toggleBuildingSnap(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    this.buildingManager.toggleSnap();
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  private syncBuildingInputState(): void {
    this.input.setBuildingState(
      this.buildingManager.active,
      this.buildingManager.catalogOpen,
      this.buildingManager.placementCancelled,
    );
  }

  private handleDigitKey(slotIndex: number): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (this.buildingManager.active) {
      this.selectBuildingBarSlot(slotIndex);
      return;
    }
    if (slotIndex >= 0 && slotIndex < OFFICIAL_HOTBAR_SLOT_COUNT) {
      this.selectHotbarSlotIndex(slotIndex);
    }
  }

  private handleCatalogToggle(): void {
    this.toggleBuildingCatalog();
  }

  private handleBuildConfirm(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    this.updateBuildingAim();
    const res = this.buildingManager.confirmPlacement(this.buildSyncContext());
    if (res.placed && res.instance) {
      if (this.isFreeBuildMode()) {
        this.creativeUndoHistory.push({
          kind: 'add_pieces',
          label: `Colocar ${BUILDING_PIECES[res.instance.pieceId].shortName}`,
          pieces: [res.instance],
        });
        this.operationRecorder.recordPiecePlaced(res.instance, this.buildingManager.structures);
        this.syncUrbanAnalysis();
        this.scheduleFreeBuildPersistence();
      } else {
        if (
          this.environmentConfig.consumeBuildingMaterials &&
          !this.environmentConfig.infiniteBuildingResources
        ) {
          const costList =
            res.instance.paidMaterials && res.instance.paidMaterials.length > 0
              ? res.instance.paidMaterials
              : (() => {
                  const pieceDef = BUILDING_PIECES[res.instance.pieceId];
                  const tierToItemId: Record<'wood' | 'stone' | 'metal' | 'arcane', string> = {
                    wood: 'wood_timber',
                    stone: 'forged_stone',
                    metal: 'raw_iron',
                    arcane: 'arcane_shard',
                  };
                  return [{ itemId: tierToItemId[pieceDef.materialTier], quantity: 1 }];
                })();
          for (let i = 0; i < costList.length; i++) {
            consumeItemFromInventory(
              this.player.inventory,
              costList[i].itemId,
              costList[i].quantity,
            );
          }
          this.onInventoryChanged(false);
        }
        if (isChestPiece(res.instance.pieceId)) {
          this.openWorldChests.ensureChest(
            res.instance.id,
            res.instance.position,
            res.instance.yaw,
          );
        } else if (isCraftingStationPiece(res.instance.pieceId)) {
          if (getCraftingStationTypeForPiece(res.instance.pieceId) === 'campfire') {
            this.campfireStore.ensureCampfire(res.instance.id, 0);
          }
          this.rebuildDynamicWorkbenchStations();
        }
        const attachedSid = this.world
          .getCivilizations()
          .attachPlayerStructureToNearestSettlement(res.instance);
        if (attachedSid) {
          this.world.getCivilizations().saveToStorage();
        } else {
          this.openWorldBuildings.upsertPiece(res.instance, false);
          this.openWorldBuildings.syncModifiedFromLiveStructures(
            this.buildingManager.structures,
            false,
          );
          const saveRes = this.openWorldBuildings.save();
          if (!saveRes.ok && saveRes.errorMessage) {
            this.persistenceWarningMsg = saveRes.errorMessage;
          } else if (saveRes.ok) {
            this.persistenceWarningMsg = null;
          }
        }
      }
      this.sound.playBuildPlace();
      this.animController.spawnBurst(
        res.instance.position.x,
        res.instance.position.y + 0.35,
        res.instance.position.z,
        10,
        0xd4a054,
        3.2,
      );
      this.updateBuildingAim();
      this.atmosphere.markShadowDirty();
      this.syncBodyDataset();
      this.syncSettlementDataset();
      this.emitHud(true);
      this.emitCreativeHud(true);
    } else if (!this.buildingManager.placementCancelled) {
      this.sound.playBuildInvalid();
      this.emitHud(true);
      this.emitCreativeHud(true);
    }
  }

  private handleBuildCancel(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.buildingManager.cancelPlacement();
    this.syncBuildingInputState();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  private handleBuildRotate(reverse: boolean): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    this.buildingManager.rotatePreview(reverse);
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  private handleBuildHeight(deltaY: number): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.buildingManager.adjustHeight(deltaY);
    this.updateBuildingAim();
    this.emitHud(true);
    this.emitCreativeHud(true);
  }

  private handleBuildRemove(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    this.sound.unlock();
    this.updateBuildingAim();
    const res = this.buildingManager.removeTargetedBuilding(EMPTY_TERRAIN_ZONES, this.terrainHeightAt);
    if (res.removed) {
      if (this.isFreeBuildMode()) {
        const allRemoved = [res.removed, ...res.collapsed];
        this.creativeUndoHistory.push({
          kind: 'remove_pieces',
          label: `Remover ${BUILDING_PIECES[res.removed.pieceId].shortName}`,
          pieces: allRemoved,
        });
        this.operationRecorder.record(
          'remove_piece',
          `Removeu ${BUILDING_PIECES[res.removed.pieceId].name}`,
          {
            pieceIds: allRemoved.map((p) => p.pieceId),
            instanceIds: allRemoved.map((p) => p.id),
          },
        );
        this.creativeSelectedIds = this.creativeSelectedIds.filter(
          (id) => !allRemoved.some((r) => r.id === id),
        );
        this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
        this.syncUrbanAnalysis();
        this.scheduleFreeBuildPersistence();
      } else {
        const allRemoved = [res.removed, ...res.collapsed];
        let inventoryMutated = false;
        let bedCleared = false;
        let stationMutated = false;
        const civMgr = this.world.getCivilizations();
        let civMutated = false;
        const removedIndependentIds: string[] = [];

        for (let idx = 0; idx < allRemoved.length; idx++) {
          const inst = allRemoved[idx];
          if (inst.settlementId) {
            civMutated =
              civMgr.markSettlementPieceRemoved(inst.settlementId, inst.id) || civMutated;
          } else {
            removedIndependentIds.push(inst.id);
          }

          if (
            this.environmentConfig.consumeBuildingMaterials &&
            !this.environmentConfig.infiniteBuildingResources &&
            !inst.settlementId &&
            inst.paidMaterials &&
            inst.paidMaterials.length > 0
          ) {
            const refundOverflow: { itemId: string; quantity: number }[] = [];
            for (const cost of inst.paidMaterials) {
              const addRes = addItemToBackpack(
                this.player.inventory,
                cost.itemId,
                cost.quantity,
              );
              if (addRes.added > 0) inventoryMutated = true;
              if (addRes.leftover > 0) {
                refundOverflow.push({ itemId: cost.itemId, quantity: addRes.leftover });
              }
            }
            inst.paidMaterials = undefined;
            if (refundOverflow.length > 0) {
              this.deathBackpackStore.createOverflowDrop(refundOverflow, inst.position);
            }
          }

          if (isChestPiece(inst.pieceId)) {
            if (this.activeChestModalId === inst.id) {
              this.closeChestModal();
            }
            const extracted = this.openWorldChests.removeChestAndExtractItems(inst.id);
            if (extracted.length > 0) {
              const overflow: typeof extracted = [];
              for (const stack of extracted) {
                const addRes = addItemToBackpack(
                  this.player.inventory,
                  stack.itemId,
                  stack.quantity,
                );
                if (addRes.added > 0) inventoryMutated = true;
                if (addRes.leftover > 0) {
                  overflow.push({
                    itemId: stack.itemId,
                    quantity: addRes.leftover,
                    ...(stack.durability !== undefined ? { durability: stack.durability } : {}),
                    ...(stack.maxDurability !== undefined
                      ? { maxDurability: stack.maxDurability }
                      : {}),
                  });
                }
              }
              if (overflow.length > 0) {
                this.deathBackpackStore.createOverflowDrop(overflow, inst.position);
              }
            }
          }

          if (
            isBedPiece(inst.pieceId) &&
            this.activeRespawnAnchor?.kind === 'bed' &&
            this.activeRespawnAnchor.bedStructureId === inst.id
          ) {
            this.activeRespawnAnchor = null;
            bedCleared = true;
          }

          if (isCraftingStationPiece(inst.pieceId)) {
            if (this.workbenchSession.active && this.workbenchSession.station?.id === inst.id) {
              this.workbenchExit(true);
            }
            this.campfireStore.removeCampfire(inst.id);
            stationMutated = true;
          }
        }

        if (stationMutated) {
          this.rebuildDynamicWorkbenchStations();
        }
        if (bedCleared) {
          this.saveWorldPlayerPersistence(true);
          this.setTerraformingStatus(
            'Cama removida — respawn restaurado para o Acampamento Inicial.',
            3.2,
          );
        }
        if (inventoryMutated) {
          this.onInventoryChanged(false);
        }
        if (civMutated) {
          civMgr.saveToStorage();
        }
        if (removedIndependentIds.length > 0) {
          this.openWorldBuildings.removePiecesByIds(removedIndependentIds, false);
          this.openWorldBuildings.syncModifiedFromLiveStructures(
            this.buildingManager.structures,
            false,
          );
          const saveRes = this.openWorldBuildings.save();
          if (!saveRes.ok && saveRes.errorMessage) {
            this.persistenceWarningMsg = saveRes.errorMessage;
          } else if (saveRes.ok) {
            this.persistenceWarningMsg = null;
          }
        }
      }
      this.sound.playBuildRemove();
      this.animController.spawnBurst(
        res.removed.position.x,
        res.removed.position.y + 0.6,
        res.removed.position.z,
        14,
        0x9a6b42,
        3.8,
      );
      for (const col of res.collapsed) {
        this.animController.spawnBurst(
          col.position.x,
          col.position.y + 0.8,
          col.position.z,
          12,
          0xf87171,
          4.2,
        );
      }
      this.updateBuildingAim();
      this.atmosphere.markShadowDirty();
      this.syncBodyDataset();
      this.syncSettlementDataset();
      this.emitHud(true);
      this.emitCreativeHud(true);
    }
  }

  private handleBuildExitToggle(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (this.buildingManager.active) {
      this.selectHotbarSlotIndex(this.lastCombatSlotIndex);
    } else {
      this.selectHotbarSlotIndex(BUILDING_BENCH_SLOT_INDEX);
    }
  }

  private isRangedWeaponEquipped(): boolean {
    return getEquippedWeaponDefinition(this.player.inventory)?.category === 'ranged';
  }

  private exitRangedAimMode(syncIsoYaw = true): void {
    const wasActive = this.rangedAimCam.isActive();
    if (wasActive) {
      const { finalYawDeg } = this.rangedAimCam.exitAim();
      if (syncIsoYaw) {
        this.isoCamera.setYawSmoothTarget(finalYawDeg);
      }
    }
    this.input.setRangedAimActive(false);
    this.rangedAimBlocked = false;
    this.rangedPredictedScreenX = null;
    this.rangedPredictedScreenY = null;
    this.rangedTargetDistance = null;
  }

  private handleRangedAimDelta(deltaX: number, deltaY: number): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.inventoryOpen ||
      !this.rangedAimCam.isActive()
    ) {
      return;
    }
    this.rangedAimCam.rotateAim(deltaX, deltaY);
  }

  private updateCenterAim(predictTrajectory = true): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    const cam = this.isoCamera.camera;
    cam.updateMatrixWorld();

    const rangedAiming = this.rangedAimCam.isActive();
    _raycaster.setFromCamera(_centerNdc, cam);
    _raycaster.far = 90;

    const ray = _raycaster.ray;
    const px = this.player.movement.x;
    const pz = this.player.movement.z;
    const maxRayObjDistSq = 55 * 55;

    this.aimRayTargets.length = 0;
    const buildingMeshes = this.buildingManager.getPlacedMeshObjects();
    for (let i = 0; i < buildingMeshes.length; i++) {
      const bm = buildingMeshes[i];
      const dx = bm.position.x - px;
      const dz = bm.position.z - pz;
      if (dx * dx + dz * dz <= maxRayObjDistSq) {
        this.aimRayTargets.push(bm);
      }
    }
    if (rangedAiming) {
      const nearVeg = this.vegetationStreamer.getNearOccluderObjects();
      for (let i = 0; i < nearVeg.length; i++) {
        this.aimRayTargets.push(nearVeg[i]);
      }
    }

    const rayDir = { x: ray.direction.x, y: ray.direction.y, z: ray.direction.z };

    let minAllowedHitDist = 0;
    if (this.rangedAimCam.isBlending()) {
      const bowOrigin = computeBowOrigin(
        { x: this.player.movement.x, y: this.player.movement.y, z: this.player.movement.z },
        this.player.movement.aimYaw ?? this.player.movement.yaw,
      );
      _camRayOrigin.copy(ray.origin);
      _camRayDir.copy(ray.direction);
      _bowPlaneVec.set(bowOrigin.x, bowOrigin.y, bowOrigin.z).sub(_camRayOrigin);
      minAllowedHitDist = Math.max(0, _bowPlaneVec.dot(_camRayDir)) + 0.35;
    }

    let bestDist = Infinity;
    let chosenX = 0;
    let chosenY = 0;
    let chosenZ = 0;
    let hasHit = false;

    if (this.aimRayTargets.length > 0) {
      _hitsReuse.length = 0;
      _raycaster.intersectObjects(this.aimRayTargets, true, _hitsReuse);
      for (let i = 0; i < _hitsReuse.length; i++) {
        const h = _hitsReuse[i];
        if (!h.object.visible || h.object.userData?.cameraAimIgnore === true) continue;
        if (h.distance <= minAllowedHitDist) continue;
        bestDist = h.distance;
        chosenX = h.point.x;
        chosenY = h.point.y;
        chosenZ = h.point.z;
        hasHit = true;
        break;
      }
    }

    const voxelHit = raycastVoxelCollider(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      Math.min(90, bestDist),
      this.chunkStreamer,
    );
    if (voxelHit && voxelHit.distance > minAllowedHitDist && voxelHit.distance < bestDist) {
      chosenX = voxelHit.x;
      chosenY = voxelHit.y;
      chosenZ = voxelHit.z;
      hasHit = true;
    }

    let target3D: { x: number; y: number; z: number };
    if (hasHit) {
      target3D = { x: chosenX, y: chosenY, z: chosenZ };
    } else if (rangedAiming) {
      target3D = {
        x: ray.origin.x + ray.direction.x * 38,
        y: ray.origin.y + ray.direction.y * 38,
        z: ray.origin.z + ray.direction.z * 38,
      };
    } else {
      const hitPoint = intersectRayHorizontalPlane(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        this.player.movement.groundY,
      );
      if (hitPoint) {
        target3D = {
          x: hitPoint.x,
          y: this.player.movement.groundY,
          z: hitPoint.z,
        };
      } else {
        target3D = {
          x: ray.origin.x + ray.direction.x * 32,
          y: Math.max(0.5, ray.origin.y + ray.direction.y * 32),
          z: ray.origin.z + ray.direction.z * 32,
        };
      }
    }

    commandSetAimRay(this.player, target3D, rayDir);

    if (rangedAiming) {
      if (!predictTrajectory) return;
      const equipped = getEquippedWeaponDefinition(this.player.inventory);
      const bowSpec = equipped?.rangedSpec ?? COMBAT_BALANCE.weapons.bow;
      const previewReq = buildBowArrowSpawnRequest(
        { x: this.player.movement.x, y: this.player.movement.y, z: this.player.movement.z },
        this.player.movement.aimYaw ?? this.player.movement.yaw,
        target3D,
        bowSpec,
        this.player.bow.chargeRatio,
        rayDir,
      );
      const projObs = this.getCombinedProjectileObstacles();
      const pred = predictBowTrajectoryImpact(
        previewReq,
        target3D,
        projObs,
        WORLD_PLAYABLE_BOUNDS,
        EMPTY_TERRAIN_ZONES,
        this.walkableHeightAt,
        this.chunkStreamer,
      );
      this.rangedAimBlocked = pred.blockedEarly;
      this.rangedTargetDistance = pred.distance;
      this._projVec
        .set(pred.impactPoint.x, pred.impactPoint.y, pred.impactPoint.z)
        .project(cam);
      if (
        this._projVec.z <= 1 &&
        this._projVec.x >= -1.05 &&
        this._projVec.x <= 1.05 &&
        this._projVec.y >= -1.05 &&
        this._projVec.y <= 1.05
      ) {
        this.rangedPredictedScreenX = (this._projVec.x + 1) * 0.5;
        this.rangedPredictedScreenY = (1 - this._projVec.y) * 0.5;
      } else {
        this.rangedPredictedScreenX = null;
        this.rangedPredictedScreenY = null;
      }
    } else {
      this.rangedAimBlocked = false;
      this.rangedPredictedScreenX = null;
      this.rangedPredictedScreenY = null;
      this.rangedTargetDistance = null;
    }
  }

  private getCombinedActorObstacles(): readonly ObstacleShape[] {
    const bObs = this.buildingManager.getObstaclesForActor(this.player.movement.y);
    this.vegetationStreamer.queryActorObstacles(
      this.player.movement.x,
      this.player.movement.z,
      this.player.movement.y,
      14,
      this.reusableVegActorObstacles,
    );
    this.reusableActorObstacles.length = 0;
    for (let i = 0; i < bObs.length; i++) this.reusableActorObstacles.push(bObs[i]);
    for (let i = 0; i < this.reusableVegActorObstacles.length; i++) {
      this.reusableActorObstacles.push(this.reusableVegActorObstacles[i]);
    }
    this.settlementStreamer.collectObstaclesNear(
      this.player.movement.x,
      this.player.movement.z,
      18,
      this.player.movement.y,
      1.75,
      this.reusableActorObstacles,
    );
    if (!this.workbenchSession.active) {
      for (let i = 0; i < this.workbenchStations.length; i++) {
        const wb = this.workbenchStations[i];
        this.reusableActorObstacles.push({
          id: wb.id,
          kind: 'box',
          x: wb.x,
          z: wb.z,
          halfWidth: 0.72,
          halfDepth: 0.42,
          height: 1.05,
          baseY: wb.y,
          rotationY: wb.yaw,
          label: wb.name,
        });
      }
    }
    const allOutcrops = this.getCombinedOutcrops();
    for (let i = 0; i < allOutcrops.length; i++) {
      const node = allOutcrops[i];
      const dx = node.x - this.player.movement.x;
      const dz = node.z - this.player.movement.z;
      if (dx * dx + dz * dz > 36 * 36) continue;
      this.reusableActorObstacles.push({
        id: node.id,
        kind: 'circle',
        x: node.x,
        z: node.z,
        radius: Math.max(0.45, node.radius * 0.78),
        height: node.height,
        baseY: node.y,
        label: node.label,
      });
    }
    if (this.progressionPlacements && !this.isFreeBuildMode()) {
      const q = this.progressionPlacements.questGiver;
      if (Math.hypot(q.x - this.player.movement.x, q.z - this.player.movement.z) <= 24) {
        this.reusableActorObstacles.push({
          id: STARTER_QUEST_GIVER_ID,
          kind: 'circle',
          x: q.x,
          z: q.z,
          radius: 0.42,
          height: 1.85,
          baseY: q.y,
          label: STARTER_QUEST_GIVER_NAME,
        });
      }
      const m = this.progressionPlacements.merchant;
      if (Math.hypot(m.x - this.player.movement.x, m.z - this.player.movement.z) <= 24) {
        this.reusableActorObstacles.push({
          id: STARTER_MERCHANT_ID,
          kind: 'circle',
          x: m.x,
          z: m.z,
          radius: 0.48,
          height: 1.85,
          baseY: m.y,
          label: STARTER_MERCHANT_NAME,
        });
      }
    }
    return this.reusableActorObstacles;
  }

  private getCombinedProjectileObstacles(): readonly ObstacleShape[] {
    const bObs = this.buildingManager.getObstaclesForProjectiles();
    this.vegetationStreamer.queryProjectileObstacles(
      this.player.movement.x,
      this.player.movement.z,
      44,
      this.reusableVegProjectileObstacles,
    );
    this.reusableProjectileObstacles.length = 0;
    for (let i = 0; i < bObs.length; i++) this.reusableProjectileObstacles.push(bObs[i]);
    for (let i = 0; i < this.reusableVegProjectileObstacles.length; i++) {
      this.reusableProjectileObstacles.push(this.reusableVegProjectileObstacles[i]);
    }
    this.settlementStreamer.collectObstaclesNear(
      this.player.movement.x,
      this.player.movement.z,
      48,
      null,
      2,
      this.reusableProjectileObstacles,
    );
    return this.reusableProjectileObstacles;
  }

  private clampCameraOutsideSolidVegetation(
    targetCam: THREE.PerspectiveCamera,
    playerPos: { x: number; y: number; z: number },
  ): void {
    this.vegetationStreamer.queryCameraSolidObstacles(
      targetCam.position.x,
      targetCam.position.z,
      6,
      this.reusableCamSolidObstacles,
    );
    if (this.reusableCamSolidObstacles.length === 0) return;

    const camPad = 0.34;
    let cx = targetCam.position.x;
    const cy = targetCam.position.y;
    let cz = targetCam.position.z;
    let moved = false;

    for (let i = 0; i < this.reusableCamSolidObstacles.length; i++) {
      const obs = this.reusableCamSolidObstacles[i];
      if (obs.kind !== 'circle') continue;
      const minY = (obs.baseY ?? playerPos.y) - 0.12;
      const maxY = minY + obs.height + 0.25;
      if (cy < minY || cy > maxY) continue;

      const minDist = obs.radius + camPad;
      const dx = cx - obs.x;
      const dz = cz - obs.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      // Push camera lens along camera-to-player horizontal direction toward player so aim/reticle stays aligned
      const toPlayerX = playerPos.x - cx;
      const toPlayerZ = playerPos.z - cz;
      const tpLen = Math.hypot(toPlayerX, toPlayerZ);
      if (tpLen > 0.5) {
        const dirX = toPlayerX / tpLen;
        const dirZ = toPlayerZ / tpLen;
        // Solve |(cx + t*dirX - obs.x, cz + t*dirZ - obs.z)| = minDist for smallest t > 0
        const ocX = cx - obs.x;
        const ocZ = cz - obs.z;
        const b = ocX * dirX + ocZ * dirZ;
        const c = ocX * ocX + ocZ * ocZ - minDist * minDist;
        const disc = b * b - c;
        const t = disc >= 0 ? Math.max(0, -b + Math.sqrt(disc)) : minDist;
        const maxShift = Math.max(0, tpLen - 1.1);
        const shift = Math.min(t, maxShift);
        cx += dirX * shift;
        cz += dirZ * shift;
        moved = true;
      } else if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        cx = obs.x + (dx / dist) * minDist;
        cz = obs.z + (dz / dist) * minDist;
        moved = true;
      }
    }

    if (moved) {
      targetCam.position.set(cx, cy, cz);
      targetCam.updateMatrixWorld();
    }
  }

  private clampCameraOutsideSolidVoxels(
    targetCam: THREE.PerspectiveCamera,
    playerPos: { x: number; y: number; z: number },
  ): void {
    const ox = playerPos.x;
    const oy = playerPos.y + Math.max(1.15, this.player.eyeHeight - 0.04);
    const oz = playerPos.z;
    const dx = targetCam.position.x - ox;
    const dy = targetCam.position.y - oy;
    const dz = targetCam.position.z - oz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.65) return;

    const invD = 1 / dist;
    const nx = dx * invD;
    const ny = dy * invD;
    const nz = dz * invD;
    const pad = 0.36;
    const step = 0.28;
    let lastClearT = 0.45;

    for (let t = 0.55; t <= dist; t += step) {
      const px = ox + nx * t;
      const py = oy + ny * t;
      const pz = oz + nz * t;
      const blocked =
        this.chunkStreamer.isSolidVoxel(Math.floor(px), Math.floor(py), Math.floor(pz)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px + pad), Math.floor(py), Math.floor(pz)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px - pad), Math.floor(py), Math.floor(pz)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px), Math.floor(py + pad), Math.floor(pz)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px), Math.floor(py - pad), Math.floor(pz)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px), Math.floor(py), Math.floor(pz + pad)) ||
        this.chunkStreamer.isSolidVoxel(Math.floor(px), Math.floor(py), Math.floor(pz - pad));
      if (blocked) {
        const clampedT = Math.max(0.45, lastClearT - 0.18);
        targetCam.position.set(ox + nx * clampedT, oy + ny * clampedT, oz + nz * clampedT);
        targetCam.updateMatrixWorld();
        return;
      }
      lastClearT = t;
    }
  }

  private buildSyncContext() {
    const aerialCreative = this.isFreeBuildMode() && this.exploreMode === 'aerial';
    const camPos = aerialCreative
      ? this.cameraController.getPosition()
      : {
          x: this.player.movement.x,
          y: this.player.movement.y,
          z: this.player.movement.z,
        };
    return {
      playerPos: camPos,
      playerRadius: this.player.movement.radius,
      enemyPos: null,
      enemyRadius: 0.9,
      cameraYaw: aerialCreative
        ? THREE.MathUtils.degToRad(this.cameraController.getYawDeg())
        : THREE.MathUtils.degToRad(this.isoCamera.getAzimuthDeg()),
      obstacles: EMPTY_OBSTACLES,
      bounds: WORLD_PLAYABLE_BOUNDS,
      zones: EMPTY_TERRAIN_ZONES,
      terrainHeightAt: this.terrainHeightAt,
    };
  }

  private updateBuildingAim(): void {
    if (!this.canBuildNow() || !this.buildingManager.active) {
      return;
    }
    const aerialCreative = this.isFreeBuildMode() && this.exploreMode === 'aerial';
    const cam = aerialCreative ? this.cameraController.camera : this.isoCamera.camera;
    const origin = aerialCreative
      ? this.cameraController.getPosition()
      : {
          x: this.player.movement.x,
          y: this.player.movement.y,
          z: this.player.movement.z,
        };
    const cursorNdc = aerialCreative ? this.creativeCursorNdc : this.input.getCursorNdc();
    const reach = this.isFreeBuildMode() ? CREATIVE_MAX_REACH : undefined;

    if (aerialCreative) {
      this.buildingManager.placementCancelled = this.creativeToolMode !== 'place';
    }

    cam.updateMatrixWorld();
    const hit = raycastBuildingAim(
      cam,
      null,
      this.buildingManager.getPlacedMeshObjects(),
      origin,
      EMPTY_TERRAIN_ZONES,
      this.chunkStreamer,
      cursorNdc,
      reach,
    );
    const { snapChanged } = this.buildingManager.updateAimAndPreview(hit, this.buildSyncContext());
    if (snapChanged) {
      this.sound.playBuildSnap();
    }
    if (
      aerialCreative &&
      this.creativeToolMode === 'move_group' &&
      this.creativeMovingOrigin &&
      this.creativeMovingSnapshots.length > 0 &&
      hit
    ) {
      const dx = hit.point.x - this.creativeMovingOrigin.x;
      const dy = hit.point.y + this.buildingManager.heightOffset - this.creativeMovingOrigin.y;
      const dz = hit.point.z - this.creativeMovingOrigin.z;
      this.buildingManager.applyTransforms(
        this.creativeMovingSnapshots.map((s) => ({
          id: s.id,
          position: {
            x: Math.round((s.position.x + dx) * 1000) / 1000,
            y: Math.round((s.position.y + dy) * 1000) / 1000,
            z: Math.round((s.position.z + dz) * 1000) / 1000,
          },
          yaw: s.yaw,
          pitch: s.pitch,
          roll: s.roll,
        })),
      );
    }
  }

  private handleAttack(): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.inventoryOpen ||
      this.mapOpen ||
      this.isAnyCustomModalOpen()
    ) {
      return;
    }
    this.sound.unlock();

    const activeSlotItem = getEquippedItem(this.player.inventory);
    if (activeSlotItem?.kind === 'consumable') {
      const used = commandUseEquippedConsumable(this.player);
      if (used.used) {
        this.sound.playConsumePotion();
        this.animController.spawnBurst(
          this.player.movement.x,
          this.player.movement.y + 1.0,
          this.player.movement.z,
          12,
          0x34d399,
          3.4,
        );
        this.onInventoryChanged(false);
      } else if (used.unconfiguredEffect) {
        this.setTerraformingStatus(
          `${activeSlotItem.name}: efeito ainda configurável (nenhum valor de cura definido).`,
          2.2,
        );
      }
      return;
    }

    if (isTerraformingToolEquipped(this.player.inventory)) {
      this.handleTerraformingPrimaryAction();
      return;
    }

    if (activeSlotItem && !this.isFreeBuildMode()) {
      this.checkWrongToolResourceFeedback(activeSlotItem.kind);
    }

    const rangedEquipped = this.isRangedWeaponEquipped();
    this.updateCenterAim(false);
    if (rangedEquipped && !this.rangedAimCam.isActive()) {
      this.rangedAimCam.enterAim(
        this.isoCamera.getAzimuthDeg(),
        this.player.aimTarget3D,
        {
          x: this.player.movement.x,
          y: this.player.movement.y,
          z: this.player.movement.z,
        },
      );
      this.input.setRangedAimActive(true);
    }
    const started = commandAttack(this.player);
    if (started) {
      if (rangedEquipped) {
        this.bowChargeMidPlayed = false;
        this.sound.playBowDraw((this.player.bow.currentStepIndex + 1) as 1 | 2 | 3);
      } else {
        const equippedMelee = getEquippedWeaponDefinition(this.player.inventory)?.category === 'melee';
        if (equippedMelee) {
          const step = this.player.sword.currentStepIndex + 1;
          this.sound.playSwordSwing(step);
          this.animController.triggerSlashArc(
            this.player.movement.x,
            this.player.movement.y,
            this.player.movement.z,
            this.player.sword.swingYaw,
            step,
          );
        } else {
          const activeStep = getActiveComboStep(
            this.player.sword,
            COMBAT_BALANCE.weapons.unarmed.steps,
          );
          const isKick =
            activeStep.strikeKind === 'front_kick' ||
            activeStep.strikeKind === 'side_kick' ||
            activeStep.strikeKind === 'aerial_kick';
          this.sound.playUnarmedSwing(isKick);
          const kind = this.player.sword.isAerialAttack
            ? 'aerial'
            : this.player.sword.isCounterAttack
              ? 'counter'
              : isKick
                ? 'kick'
                : 'punch';
          this.animController.triggerUnarmedVfx(
            kind,
            this.player.movement.x,
            this.player.movement.y,
            this.player.movement.z,
            this.player.sword.swingYaw,
            activeStep.step,
          );
        }
      }
      this.syncBodyDataset();
      this.emitHud(true);
    } else if (rangedEquipped && !this.player.bow.isAttacking) {
      this.exitRangedAimMode(true);
    }
  }

  private handleAttackRelease(): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.inventoryOpen ||
      this.isAnyCustomModalOpen()
    ) {
      return;
    }
    if (!this.isRangedWeaponEquipped() || !this.player.bow.isAttacking) return;
    this.updateCenterAim(true);
    commandReleaseAttack(this.player);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private handleRangedCancel(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    commandCancelRangedAim(this.player);
    this.exitRangedAimMode(true);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private handleSpecialPress(key: SpecialAttackKey): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.inventoryOpen ||
      this.mapOpen ||
      this.isAnyCustomModalOpen()
    ) {
      return;
    }
    this.sound.unlock();
    this.updateCenterAim(false);
    const res = commandSpecialPress(this.player, key);
    if (res.started) {
      this.specialChargeMidPlayed = false;
      if (res.isCharging) {
        this.sound.playSpecialChargePulse(0.08, false);
      }
      this.input.setChargingSpecialActive(this.player.special.isCharging);
      if (this.isRangedWeaponEquipped() && !this.rangedAimCam.isActive()) {
        this.rangedAimCam.enterAim(
          this.isoCamera.getAzimuthDeg(),
          this.player.aimTarget3D,
          {
            x: this.player.movement.x,
            y: this.player.movement.y,
            z: this.player.movement.z,
          },
        );
        this.input.setRangedAimActive(true);
      }
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleSpecialRelease(key: SpecialAttackKey): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.inventoryOpen ||
      this.isAnyCustomModalOpen()
    ) {
      return;
    }
    if (commandSpecialRelease(this.player, key)) {
      this.input.setChargingSpecialActive(this.player.special.isCharging);
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleSpecialCancel(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    if (commandCancelSpecialCharge(this.player)) {
      this.sound.playSpecialChargeCancel();
      this.input.setChargingSpecialActive(false);
      if (!this.player.bow.isAttacking) {
        this.exitRangedAimMode(true);
      }
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleDash(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    this.sound.unlock();
    const axes = this.input.getMoveAxes();
    const camFwd = this.rangedAimCam.isActive()
      ? {
          x: -Math.sin(THREE.MathUtils.degToRad(this.rangedAimCam.getYawDeg())),
          z: -Math.cos(THREE.MathUtils.degToRad(this.rangedAimCam.getYawDeg())),
        }
      : this.isoCamera.getGroundForward();
    const worldDir = cameraInputToWorldDir(axes.forward, axes.right, camFwd.x, camFwd.z);
    const dashDir = Math.hypot(worldDir.x, worldDir.z) > 0.1 ? worldDir : null;
    if (commandDodge(this.player, dashDir)) {
      this.exitRangedAimMode(true);
      const isAir = this.player.movement.isAirDodging;
      this.sound.playDodge(isAir);
      this.animController.spawnBurst(
        this.player.movement.x,
        this.player.movement.y + 0.35,
        this.player.movement.z,
        isAir ? 11 : 8,
        isAir ? 0x38bdf8 : 0xcbd5e1,
        isAir ? 3.8 : 3.2,
      );
      this.syncBodyDataset();
    }
  }

  private handleJump(): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing') return;
    this.sound.unlock();
    if (commandJump(this.player)) {
      this.sound.playJump();
      this.animController.spawnBurst(
        this.player.movement.x,
        this.player.movement.y + 0.1,
        this.player.movement.z,
        5,
        0x94a3b8,
        2.2,
      );
      this.syncBodyDataset();
    }
  }

  private isAnyCustomModalOpen(): boolean {
    return (
      Boolean(this.activeDeathBackpackModalId) ||
      Boolean(this.activeChestModalId) ||
      this.activeQuestModalOpen ||
      this.activeMerchantModalOpen
    );
  }

  private buildWorldInteractablesForSelection(): readonly ContextualWorldInteractableRef[] | undefined {
    if (this.isFreeBuildMode() || !this.progressionPlacements) return undefined;
    const list: ContextualWorldInteractableRef[] = [];
    const q = this.progressionPlacements.questGiver;
    list.push({
      kind: 'npc_quest',
      id: STARTER_QUEST_GIVER_ID,
      name: STARTER_QUEST_GIVER_NAME,
      actionLabel:
        this.progressionState.quest.status === 'parcel_collected'
          ? 'Entregar Encomenda'
          : 'Conversar',
      triggerKeyLabel: '[F]',
      x: q.x,
      y: q.y,
      z: q.z,
      maxRange: 4.1,
    });
    const m = this.progressionPlacements.merchant;
    list.push({
      kind: 'npc_merchant',
      id: STARTER_MERCHANT_ID,
      name: STARTER_MERCHANT_NAME,
      actionLabel: 'Negociar Ferramentas',
      triggerKeyLabel: '[F]',
      x: m.x,
      y: m.y,
      z: m.z,
      maxRange: 4.1,
    });
    if (this.progressionState.quest.status === 'active') {
      const p = this.progressionPlacements.parcel;
      list.push({
        kind: 'quest_parcel',
        id: STARTER_PARCEL_ID,
        name: STARTER_PARCEL_NAME,
        actionLabel: 'Recolher Encomenda',
        triggerKeyLabel: '[F]',
        x: p.x,
        y: p.y,
        z: p.z,
        maxRange: 3.9,
      });
    }
    return list;
  }

  private updateContextualInteractable(): void {
    if (this.buildingManager.getStructureVersion() !== this.lastSyncedStationStructureVersion) {
      this.rebuildDynamicWorkbenchStations();
    }
    const blocked =
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.buildingManager.catalogOpen ||
      this.inventoryOpen ||
      this.mapOpen ||
      this.workbenchSession.active ||
      this.isAnyCustomModalOpen() ||
      !this.player.alive;

    let rayOrigin: { x: number; y: number; z: number } | null = null;
    let rayDir: { x: number; y: number; z: number } | null = null;
    if (!blocked) {
      this.isoCamera.camera.updateMatrixWorld();
      _raycaster.setFromCamera(_centerNdc, this.isoCamera.camera);
      rayOrigin = {
        x: _raycaster.ray.origin.x,
        y: _raycaster.ray.origin.y,
        z: _raycaster.ray.origin.z,
      };
      rayDir = {
        x: _raycaster.ray.direction.x,
        y: _raycaster.ray.direction.y,
        z: _raycaster.ray.direction.z,
      };
    }

    const next = selectContextualInteractable({
      playerPos: {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      playerYaw: this.player.movement.yaw,
      aimRayOrigin: rayOrigin,
      aimRayDir: rayDir,
      structures: this.buildingManager.structures,
      waystone: null,
      workbenches: this.isFreeBuildMode() ? undefined : this.workbenchStations,
      deathBackpacks: this.isFreeBuildMode()
        ? undefined
        : this.deathBackpackStore.getPacks().map((p) => ({
            id: p.id,
            x: p.x,
            y: p.y,
            z: p.z,
            itemCount: p.items.reduce((acc, it) => acc + it.quantity, 0),
          })),
      worldInteractables: this.buildWorldInteractablesForSelection(),
      terrainZones: EMPTY_TERRAIN_ZONES,
      blocked,
    });

    if (!next && !blocked && !this.isFreeBuildMode() && rayOrigin && rayDir) {
      const forageCandidate = this.resolveCloseBareHandForageCandidate();
      if (forageCandidate) {
        this.activeContextualInteractable = forageCandidate;
        this.selectionOutline.setTarget(null, null);
        return;
      }
    }

    this.activeContextualInteractable = next;
    if (!next) {
      this.selectionOutline.setTarget(null, null);
      return;
    }

    this.selectionOutline.setColor(
      next.kind === 'workbench' ||
        next.kind === 'death_backpack' ||
        next.kind === 'chest' ||
        next.kind === 'npc_quest' ||
        next.kind === 'npc_merchant' ||
        next.kind === 'quest_parcel'
        ? 0xfbbf24
        : next.kind === 'bed'
          ? 0x34d399
          : 0x7dd3fc,
    );
    if (next.kind === 'workbench') {
      this.selectionOutline.setTarget(
        next.id,
        this.workbenchSession.active
          ? (this.workbenchRenderer.getStationMeshById(next.id) ??
            this.workbenchRenderer.getStationWorldMesh())
          : (this.buildingManager.getDoorMeshGroup(next.id) ??
            this.workbenchRenderer.getStationMeshById(next.id) ??
            this.workbenchRenderer.getStationWorldMesh()),
      );
    } else if (next.kind === 'death_backpack') {
      this.selectionOutline.setTarget(next.id, this.deathBackpackRenderer.getMeshGroup(next.id));
    } else if (
      next.kind === 'npc_quest' ||
      next.kind === 'npc_merchant' ||
      next.kind === 'quest_parcel'
    ) {
      this.selectionOutline.setTarget(
        next.id,
        this.starterProgressionRenderer.getTargetObject(next.id),
      );
    } else {
      this.selectionOutline.setTarget(next.id, this.buildingManager.getDoorMeshGroup(next.id));
    }
  }

  private closeActiveBaseModals(): void {
    const hadAny = this.isAnyCustomModalOpen();
    this.activeDeathBackpackModalId = null;
    this.deathBackpackModalStatus = null;
    this.activeChestModalId = null;
    this.chestModalStatus = null;
    this.activeQuestModalOpen = false;
    this.questModalStatus = null;
    this.activeMerchantModalOpen = false;
    this.merchantModalStatus = null;
    this.input.setCustomModalOpen(false);
    if (hadAny) {
      this.renderer.domElement.style.cursor =
        this.exploreMode === 'character' ? 'none' : 'grab';
      this.updateContextualInteractable();
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  public openDeathBackpackModal(packId: string): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    const pack = this.deathBackpackStore.getPackById(packId);
    if (!pack || pack.items.length === 0) return false;
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(true);
    cancelActiveWeaponActions(this.player, false);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.input.setChargingSpecialActive(false);
    this.activeDeathBackpackModalId = pack.id;
    this.deathBackpackModalStatus = null;
    this.input.setCustomModalOpen(true);
    this.renderer.domElement.style.cursor = 'default';
    this.sound.playWorkbenchPlace();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  public closeDeathBackpackModal(): void {
    if (!this.activeDeathBackpackModalId) return;
    this.activeDeathBackpackModalId = null;
    this.deathBackpackModalStatus = null;
    const stillOpen = this.isAnyCustomModalOpen();
    this.input.setCustomModalOpen(stillOpen);
    if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
      this.renderer.domElement.style.cursor = 'none';
      this.input.requestPointerLock();
    }
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public recoverDeathBackpackEntry(packId: string, entryIndex: number): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    const packBefore = this.deathBackpackStore.getPackById(packId);
    if (!packBefore) return false;
    this.sound.unlock();
    const res = this.deathBackpackStore.recoverEntryFromPack(
      packId,
      entryIndex,
      this.player.inventory,
    );
    if (res.recoveredAny) {
      this.sound.playPickupDrop();
      this.animController.spawnBurst(
        packBefore.x,
        packBefore.y + 0.45,
        packBefore.z,
        res.emptied ? 16 : 9,
        0xfbbf24,
        3.2,
      );
      if (res.emptied) {
        this.activeDeathBackpackModalId = null;
        this.deathBackpackModalStatus = null;
        const stillOpen = this.isAnyCustomModalOpen();
        this.input.setCustomModalOpen(stillOpen);
        if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
          this.renderer.domElement.style.cursor = 'none';
          this.input.requestPointerLock();
        }
        this.setTerraformingStatus('Mochila de morte totalmente recuperada!', 3.0);
      } else {
        this.deathBackpackModalStatus = res.partialBecauseFull
          ? 'Inventário cheio! Parte da pilha permaneceu na mochila.'
          : 'Item recolhido para o inventário.';
      }
      this.onInventoryChanged(true);
      this.updateContextualInteractable();
      this.syncBodyDataset();
      this.emitHud(true);
      return true;
    }
    if (res.partialBecauseFull) {
      this.sound.playBuildInvalid();
      this.deathBackpackModalStatus =
        'Inventário cheio! Libere espaço antes de pegar este item.';
      this.emitHud(true);
    }
    return false;
  }

  public recoverAllDeathBackpack(packId: string): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    const packBefore = this.deathBackpackStore.getPackById(packId);
    if (!packBefore) return false;
    this.sound.unlock();
    const res = this.deathBackpackStore.recoverPackIntoInventory(packId, this.player.inventory);
    if (res.recoveredAny) {
      this.sound.playPickupDrop();
      this.animController.spawnBurst(
        packBefore.x,
        packBefore.y + 0.45,
        packBefore.z,
        res.emptied ? 16 : 9,
        0xfbbf24,
        3.2,
      );
      if (res.emptied) {
        this.activeDeathBackpackModalId = null;
        this.deathBackpackModalStatus = null;
        const stillOpen = this.isAnyCustomModalOpen();
        this.input.setCustomModalOpen(stillOpen);
        if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
          this.renderer.domElement.style.cursor = 'none';
          this.input.requestPointerLock();
        }
        this.setTerraformingStatus('Itens da mochila de morte recuperados!', 3.2);
      } else {
        this.deathBackpackModalStatus =
          'Inventário cheio! Os itens não coletados permaneceram na mochila.';
        this.setTerraformingStatus(
          'Inventário cheio! Alguns itens permaneceram na mochila.',
          3.2,
        );
      }
      this.onInventoryChanged(true);
      this.updateContextualInteractable();
      this.syncBodyDataset();
      this.emitHud(true);
      return true;
    }
    if (res.partialBecauseFull) {
      this.sound.playBuildInvalid();
      this.deathBackpackModalStatus =
        'Inventário cheio! Libere espaço para recuperar os itens restantes.';
      this.setTerraformingStatus(
        'Inventário cheio! Libere espaço para recuperar os itens restantes.',
        3.2,
      );
      this.emitHud(true);
    }
    return false;
  }

  public openChestModal(chestId: string): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    const chestInst = this.buildingManager.structures.find(
      (s) => s.id === chestId && isChestPiece(s.pieceId),
    );
    if (!chestInst) return false;
    this.openWorldChests.ensureChest(
      chestInst.id,
      chestInst.position,
      chestInst.yaw,
      BUILDING_PIECES[chestInst.pieceId]?.name ?? 'Baú de Armazenamento',
    );
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(true);
    cancelActiveWeaponActions(this.player, false);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.input.setChargingSpecialActive(false);
    this.activeChestModalId = chestInst.id;
    this.chestModalStatus = null;
    this.input.setCustomModalOpen(true);
    this.renderer.domElement.style.cursor = 'default';
    this.sound.playDoorToggle();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  public closeChestModal(): void {
    if (!this.activeChestModalId) return;
    this.activeChestModalId = null;
    this.chestModalStatus = null;
    const stillOpen = this.isAnyCustomModalOpen();
    this.input.setCustomModalOpen(stillOpen);
    if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
      this.renderer.domElement.style.cursor = 'none';
      this.input.requestPointerLock();
    }
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public chestMoveSlot(
    chestId: string,
    from: ChestTransferLocation,
    to: ChestTransferLocation,
  ): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = this.openWorldChests.moveOrSwapSlot(
      chestId,
      from,
      to,
      this.player.inventory,
    );
    if (!res.moved) {
      this.sound.playBuildInvalid();
      this.chestModalStatus = res.reason ?? null;
      this.emitHud(true);
      return false;
    }
    this.sound.playWorkbenchPlace();
    this.chestModalStatus = null;
    if (from.area !== 'chest' || to.area !== 'chest') {
      this.onInventoryChanged(true);
    } else {
      this.syncBodyDataset();
      this.emitHud(true);
    }
    return true;
  }

  public chestQuickTransfer(chestId: string, from: ChestTransferLocation): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = this.openWorldChests.quickTransfer(chestId, from, this.player.inventory);
    if (!res.transferred) {
      this.sound.playBuildInvalid();
      this.chestModalStatus = res.reason ?? null;
      this.emitHud(true);
      return false;
    }
    this.sound.playWorkbenchPlace();
    this.chestModalStatus = null;
    this.onInventoryChanged(true);
    return true;
  }

  public chestSplitStack(chestId: string, from: ChestTransferLocation): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = this.openWorldChests.splitStack(
      chestId,
      from,
      undefined,
      this.player.inventory,
    );
    if (!res.split) {
      this.sound.playBuildInvalid();
      this.chestModalStatus = res.reason ?? null;
      this.emitHud(true);
      return false;
    }
    this.sound.playWorkbenchPlace();
    this.chestModalStatus = null;
    if (from.area !== 'chest') {
      this.onInventoryChanged(false);
    } else {
      this.syncBodyDataset();
      this.emitHud(true);
    }
    return true;
  }

  private bindRespawnBedById(bedId: string): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    const bed = this.buildingManager.structures.find(
      (s) => s.id === bedId && isBedPiece(s.pieceId),
    );
    if (!bed) return false;
    this.activeRespawnAnchor = {
      kind: 'bed',
      x: bed.position.x,
      y: bed.position.y,
      z: bed.position.z,
      yaw: bed.yaw,
      bedStructureId: bed.id,
      label: 'Cama da Base',
    };
    this.saveWorldPlayerPersistence(true);
    this.sound.playBuildSnap();
    this.animController.spawnBurst(
      bed.position.x,
      bed.position.y + 0.55,
      bed.position.z,
      10,
      0x34d399,
      2.6,
    );
    this.setTerraformingStatus('Ponto de respawn definido na Cama da Base!', 3.2);
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  public openQuestDialogueModal(): boolean {
    if (this.isFreeBuildMode() || !this.player.alive || !this.progressionPlacements) {
      return false;
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(true);
    cancelActiveWeaponActions(this.player, false);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.input.setChargingSpecialActive(false);
    this.activeQuestModalOpen = true;
    this.questModalStatus = null;
    this.input.setCustomModalOpen(true);
    this.renderer.domElement.style.cursor = 'default';
    this.sound.playWorkbenchPlace();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  public closeQuestDialogueModal(): void {
    if (!this.activeQuestModalOpen) return;
    this.activeQuestModalOpen = false;
    this.questModalStatus = null;
    const stillOpen = this.isAnyCustomModalOpen();
    this.input.setCustomModalOpen(stillOpen);
    if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
      this.renderer.domElement.style.cursor = 'none';
      this.input.requestPointerLock();
    }
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public acceptStarterQuestAction(): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = acceptStarterQuest(this.progressionState);
    if (!res.ok) {
      this.sound.playBuildInvalid();
      this.questModalStatus = res.message;
      this.emitHud(true);
      return false;
    }
    this.progressionState = res.state;
    this.questModalStatus = res.message;
    this.sound.playBuildSnap();
    this.setTerraformingStatus(res.message, 3.6);
    this.saveWorldPlayerPersistence(true);
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
    return true;
  }

  public abandonStarterQuestAction(): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = abandonStarterQuest(this.progressionState);
    if (!res.ok) {
      this.sound.playBuildInvalid();
      this.questModalStatus = res.message;
      this.emitHud(true);
      return false;
    }
    this.progressionState = res.state;
    this.questModalStatus = res.message;
    this.sound.playDoorToggle();
    this.setTerraformingStatus(res.message, 3.2);
    this.saveWorldPlayerPersistence(true);
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
    return true;
  }

  public completeStarterQuestAction(): boolean {
    if (this.isFreeBuildMode()) return false;
    this.sound.unlock();
    const res = completeStarterQuest(this.progressionState);
    if (!res.ok) {
      this.sound.playBuildInvalid();
      this.questModalStatus = res.message;
      this.emitHud(true);
      return false;
    }
    this.progressionState = res.state;
    this.questModalStatus = res.message;
    this.sound.playPickupDrop();
    if (this.progressionPlacements) {
      const q = this.progressionPlacements.questGiver;
      this.animController.spawnBurst(q.x, q.y + 1.35, q.z, 18, 0xfbbf24, 3.4);
    }
    this.setTerraformingStatus(res.message, 4.0);
    this.saveWorldPlayerPersistence(true);
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
    return true;
  }

  public collectStarterQuestParcel(): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    this.sound.unlock();
    const res = collectStarterParcel(this.progressionState);
    if (!res.ok) {
      this.sound.playBuildInvalid();
      this.setTerraformingStatus(res.message, 3.0);
      return false;
    }
    this.progressionState = res.state;
    this.sound.playPickupDrop();
    if (this.progressionPlacements) {
      const p = this.progressionPlacements.parcel;
      this.animController.spawnBurst(p.x, p.y + 0.45, p.z, 16, 0xfbbf24, 3.2);
    }
    this.setTerraformingStatus(res.message, 4.0);
    this.saveWorldPlayerPersistence(true);
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
    return true;
  }

  public openMerchantModal(): boolean {
    if (this.isFreeBuildMode() || !this.player.alive || !this.progressionPlacements) {
      return false;
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(true);
    cancelActiveWeaponActions(this.player, false);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.input.setChargingSpecialActive(false);
    this.activeMerchantModalOpen = true;
    this.merchantModalStatus = null;
    this.input.setCustomModalOpen(true);
    this.renderer.domElement.style.cursor = 'default';
    this.sound.playWorkbenchPlace();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  public closeMerchantModal(): void {
    if (!this.activeMerchantModalOpen) return;
    this.activeMerchantModalOpen = false;
    this.merchantModalStatus = null;
    const stillOpen = this.isAnyCustomModalOpen();
    this.input.setCustomModalOpen(stillOpen);
    if (!stillOpen && this.exploreMode === 'character' && this.phase === 'playing') {
      this.renderer.domElement.style.cursor = 'none';
      this.input.requestPointerLock();
    }
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public buyStarterMerchantItem(itemId: string): boolean {
    if (this.isFreeBuildMode() || !this.player.alive) return false;
    this.sound.unlock();
    const res = purchaseStarterMerchantItem(
      this.player.inventory,
      this.progressionState.coins,
      itemId,
    );
    if (!res.ok) {
      this.sound.playBuildInvalid();
      this.merchantModalStatus = res.message;
      this.emitHud(true);
      return false;
    }
    this.progressionState = {
      ...this.progressionState,
      coins: res.coins,
    };
    this.merchantModalStatus = res.message;
    this.sound.playPickupDrop();
    this.setTerraformingStatus(res.message, 3.2);
    this.onInventoryChanged(true);
    this.syncBodyDataset();
    this.emitHud(true);
    return true;
  }

  private buildStarterQuestHudView(): StarterQuestHudView | null {
    if (this.isFreeBuildMode()) return null;
    return {
      questId: this.progressionState.quest.questId,
      title: STARTER_QUEST_TITLE,
      status: this.progressionState.quest.status,
      rewardCoins: STARTER_QUEST_REWARD_COINS,
      rewardClaimed: this.progressionState.quest.rewardClaimed,
      objectiveText: getStarterQuestObjectiveText(this.progressionState.quest.status),
      giverName: STARTER_QUEST_GIVER_NAME,
    };
  }

  private buildQuestDialogueModalSnapshot(): QuestDialogueModalSnapshot | null {
    if (!this.activeQuestModalOpen || this.isFreeBuildMode()) return null;
    return {
      questId: this.progressionState.quest.questId,
      npcName: STARTER_QUEST_GIVER_NAME,
      title: STARTER_QUEST_TITLE,
      status: this.progressionState.quest.status,
      rewardCoins: STARTER_QUEST_REWARD_COINS,
      rewardClaimed: this.progressionState.quest.rewardClaimed,
      objectiveText: getStarterQuestObjectiveText(this.progressionState.quest.status),
      statusMessage: this.questModalStatus,
    };
  }

  private buildMerchantModalSnapshot(): MerchantModalSnapshot | null {
    if (!this.activeMerchantModalOpen || this.isFreeBuildMode()) return null;
    const items = getStarterMerchantCatalog().map((entry) => {
      const def = ITEM_REGISTRY[entry.itemId];
      const canAfford = this.progressionState.coins >= entry.price;
      const hasInventorySpace = canFitItemInBackpack(this.player.inventory, entry.itemId, 1);
      return {
        itemId: entry.itemId,
        name: def?.name ?? entry.itemId,
        iconId: def?.iconId ?? entry.itemId,
        description: def?.description ?? entry.roleHint,
        roleHint: entry.roleHint,
        price: entry.price,
        canAfford,
        hasInventorySpace,
        disabledReason: !canAfford
          ? `Faltam ${entry.price - this.progressionState.coins} moedas`
          : !hasInventorySpace
            ? 'Mochila cheia'
            : null,
      };
    });
    return {
      merchantId: STARTER_MERCHANT_ID,
      merchantName: STARTER_MERCHANT_NAME,
      playerCoins: this.progressionState.coins,
      items,
      statusMessage: this.merchantModalStatus,
    };
  }

  private buildWorldQuestMarkers(): readonly WorldQuestMapMarker[] {
    if (this.isFreeBuildMode() || !this.progressionPlacements) return [];
    const markers: WorldQuestMapMarker[] = [];
    const q = this.progressionPlacements.questGiver;
    if (this.progressionState.quest.status !== 'completed') {
      markers.push({
        id: STARTER_QUEST_GIVER_ID,
        kind: 'quest_giver',
        label:
          this.progressionState.quest.status === 'parcel_collected'
            ? `${STARTER_QUEST_GIVER_NAME} (Entregar)`
            : STARTER_QUEST_GIVER_NAME,
        x: q.x,
        y: q.y,
        z: q.z,
      });
    }
    const m = this.progressionPlacements.merchant;
    markers.push({
      id: STARTER_MERCHANT_ID,
      kind: 'merchant',
      label: STARTER_MERCHANT_NAME,
      x: m.x,
      y: m.y,
      z: m.z,
    });
    if (this.progressionState.quest.status === 'active') {
      const p = this.progressionPlacements.parcel;
      markers.push({
        id: STARTER_PARCEL_ID,
        kind: 'quest_parcel',
        label: STARTER_PARCEL_NAME,
        x: p.x,
        y: p.y,
        z: p.z,
      });
    }
    return markers;
  }

  private resolveCloseBareHandForageCandidate(): ContextualInteractableSelection | null {
    const ray = _raycaster.ray;
    const maxDist = 4.2;
    const outcropHit = raycastMineralOutcrops(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
      this.getCombinedOutcrops(),
    );
    if (outcropHit && outcropHit.node.allowBareHand) {
      const dist = Math.hypot(
        outcropHit.hitPoint.x - this.player.movement.x,
        outcropHit.hitPoint.y - (this.player.movement.y + 1.05),
        outcropHit.hitPoint.z - this.player.movement.z,
      );
      if (dist <= 4.1) {
        return {
          kind: 'forage',
          id: outcropHit.node.id,
          name: outcropHit.node.label,
          actionLabel: 'Coletar à Mão',
          triggerKeyLabel: '[F]',
        };
      }
    }

    const forageHit = this.vegetationStreamer.raycastForageableFlora(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
    );
    if (forageHit) {
      const dist = Math.hypot(
        forageHit.hitPoint.x - this.player.movement.x,
        forageHit.hitPoint.y - (this.player.movement.y + 1.05),
        forageHit.hitPoint.z - this.player.movement.z,
      );
      if (dist <= 4.1) {
        const res = evaluateFloraForageAttempt(forageHit.rec.speciesId, null);
        return {
          kind: 'forage',
          id: forageHit.rec.id,
          name: res.label,
          actionLabel: 'Coletar',
          triggerKeyLabel: '[F]',
        };
      }
    }

    return null;
  }

  private handleLeftClickContextual(): boolean {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.inventoryOpen ||
      this.mapOpen ||
      this.workbenchSession.active ||
      this.isAnyCustomModalOpen() ||
      !this.player.alive
    ) {
      return false;
    }
    this.updateContextualInteractable();
    const target = this.activeContextualInteractable;
    if (!target) {
      return false;
    }
    if (target.kind === 'npc_quest') {
      this.sound.unlock();
      return this.openQuestDialogueModal();
    }
    if (target.kind === 'npc_merchant') {
      this.sound.unlock();
      return this.openMerchantModal();
    }
    if (target.kind === 'quest_parcel') {
      this.sound.unlock();
      return this.collectStarterQuestParcel();
    }
    if (target.kind === 'death_backpack') {
      this.sound.unlock();
      return this.openDeathBackpackModal(target.id);
    }
    if (target.kind === 'chest') {
      this.sound.unlock();
      return this.openChestModal(target.id);
    }
    if (target.kind === 'bed') {
      this.sound.unlock();
      return this.bindRespawnBedById(target.id);
    }
    if (target.kind === 'workbench') {
      const station = this.workbenchStations.find((w) => w.id === target.id) ?? null;
      if (station) {
        this.sound.unlock();
        this.enterWorkbenchMode(station);
        return true;
      }
      return false;
    }
    if (target.kind !== 'door') {
      return false;
    }
    this.sound.unlock();
    const door = this.buildingManager.toggleDoorById(target.id);
    if (door) {
      if (door.settlementId) {
        const civMgr = this.world.getCivilizations();
        if (civMgr.setSettlementDoorState(door.settlementId, door.id, Boolean(door.isOpen))) {
          civMgr.saveToStorage();
        }
      } else if (!this.isFreeBuildMode()) {
        this.openWorldBuildings.upsertPiece(door, true);
      }
      this.sound.playDoorToggle();
      this.atmosphere.markShadowDirty();
      this.updateContextualInteractable();
      this.syncBodyDataset();
      this.emitHud(true);
      return true;
    }
    return false;
  }

  private handleInteractKey(): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.isAnyCustomModalOpen()
    ) {
      return;
    }
    if (this.workbenchSession.active) {
      this.workbenchQuickAction();
      return;
    }
    this.sound.unlock();
    this.updateContextualInteractable();
    if (this.activeContextualInteractable?.kind === 'npc_quest') {
      if (this.openQuestDialogueModal()) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'npc_merchant') {
      if (this.openMerchantModal()) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'quest_parcel') {
      if (this.collectStarterQuestParcel()) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'death_backpack') {
      if (this.openDeathBackpackModal(this.activeContextualInteractable.id)) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'chest') {
      if (this.openChestModal(this.activeContextualInteractable.id)) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'bed') {
      if (this.bindRespawnBedById(this.activeContextualInteractable.id)) {
        return;
      }
      return;
    }
    if (this.activeContextualInteractable?.kind === 'workbench') {
      const station =
        this.workbenchStations.find((w) => w.id === this.activeContextualInteractable?.id) ?? null;
      if (station) {
        this.enterWorkbenchMode(station);
        return;
      }
    }
    const door =
      this.activeContextualInteractable?.kind === 'door'
        ? this.buildingManager.toggleDoorById(this.activeContextualInteractable.id)
        : this.buildingManager.toggleDoorNearOrTargeted({
            x: this.player.movement.x,
            y: this.player.movement.y,
            z: this.player.movement.z,
          });
    if (door) {
      if (door.settlementId) {
        const civMgr = this.world.getCivilizations();
        if (civMgr.setSettlementDoorState(door.settlementId, door.id, Boolean(door.isOpen))) {
          civMgr.saveToStorage();
        }
      } else if (!this.isFreeBuildMode()) {
        this.openWorldBuildings.upsertPiece(door, true);
      }
      this.sound.playDoorToggle();
      this.atmosphere.markShadowDirty();
      this.updateContextualInteractable();
      this.emitHud(true);
      return;
    }

    if (!this.isFreeBuildMode() && this.tryBareHandForageInteract()) {
      return;
    }
  }

  private syncHeroFirstPersonVisibility(fpBlend: number, keepArmsVisible = false): void {
    const savedArmor = this.heroRig.root.userData.lastArmorVisual as
      | InventoryArmorVisualView
      | undefined;
    const applyEquippedShells = (allowShow: boolean): void => {
      const showChest = allowShow && Boolean(savedArmor?.hasChestArmor);
      this.heroRig.chestArmorGroup.visible = showChest;
      for (let i = 0; i < this.heroRig.pauldronMeshes.length; i++) {
        this.heroRig.pauldronMeshes[i].visible = showChest;
      }
      this.heroRig.offHandQuiverGroup.visible =
        allowShow && Boolean(savedArmor?.hasOffHandQuiver);
    };

    if (keepArmsVisible) {
      this.heroRig.bodyPivot.visible = true;
      const showFullBody = fpBlend < 0.35;
      for (let i = 0; i < this.heroRig.firstPersonBodyParts.length; i++) {
        this.heroRig.firstPersonBodyParts[i].visible = showFullBody;
      }
      applyEquippedShells(showFullBody);
      this.heroRig.contactShadow.visible = fpBlend < 0.72;
      return;
    }
    for (let i = 0; i < this.heroRig.firstPersonBodyParts.length; i++) {
      this.heroRig.firstPersonBodyParts[i].visible = true;
    }
    applyEquippedShells(true);
    this.heroRig.headGroup.visible = fpBlend < 0.32;
    this.heroRig.cloak.visible = fpBlend < 0.32;
    this.heroRig.bodyPivot.visible = fpBlend < 0.52;
    this.heroRig.contactShadow.visible = fpBlend < 0.72;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraController.setAspect(w / h);
    this.isoCamera.setAspect(w / h);
    this.renderer.setSize(w, h);
    this.postProcessing.setSize(w, h, this.renderer.getPixelRatio());
  }

  private getAerialMovementAxes() {
    const w = this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') ? 1 : 0;
    const s = this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') ? 1 : 0;
    const d = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0;
    const a = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0;
    const up = this.keysHeld.has('Space') || this.keysHeld.has('KeyE') ? 1 : 0;
    const down =
      this.keysHeld.has('KeyC') ||
      this.keysHeld.has('ControlLeft') ||
      this.keysHeld.has('KeyQ')
        ? 1
        : 0;
    const boost = this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight');

    return {
      forward: w - s,
      right: d - a,
      vertical: up - down,
      boost,
    };
  }

  private applyBlendedCameraPose(
    cam: THREE.PerspectiveCamera,
    blendAlpha: number,
  ): void {
    const s = blendAlpha * blendAlpha * (3 - 2 * blendAlpha);
    const charCam = this.isoCamera.camera;

    if (s >= 0.999) {
      cam.position.copy(charCam.position);
      cam.quaternion.copy(charCam.quaternion);
      const targetNear = charCam.near;
      const targetFar = clamp(
        Math.abs(cam.position.y) * 9 + 18000,
        14000,
        28000,
      );
      if (
        Math.abs(cam.fov - charCam.fov) > 0.05 ||
        Math.abs(cam.near - targetNear) > 0.02 ||
        Math.abs(cam.far - targetFar) > targetFar * 0.15
      ) {
        cam.fov = charCam.fov;
        cam.near = targetNear;
        cam.far = targetFar;
        cam.updateProjectionMatrix();
      }
      cam.updateMatrixWorld();
      return;
    }

    const aPos = this.restoreAerialOnExit
      ? this.preservedAerialPose
      : this.cameraController.getPosition();
    const aYawDeg = this.restoreAerialOnExit
      ? this.preservedAerialPose.yawDeg
      : this.cameraController.getYawDeg();
    const aPitchDeg = this.restoreAerialOnExit
      ? this.preservedAerialPose.pitchDeg
      : this.cameraController.getPitchDeg();
    const aYawRad = THREE.MathUtils.degToRad(aYawDeg);
    const aPitchRad = THREE.MathUtils.degToRad(aPitchDeg);
    const aFwdX = -Math.sin(aYawRad) * Math.cos(aPitchRad);
    const aFwdY = Math.sin(aPitchRad);
    const aFwdZ = -Math.cos(aYawRad) * Math.cos(aPitchRad);

    _aPos.set(aPos.x, aPos.y, aPos.z);
    _aLook.set(aPos.x + aFwdX * 10, aPos.y + aFwdY * 10, aPos.z + aFwdZ * 10);
    _blendMat.lookAt(_aPos, _aLook, _upVec);
    _aQuat.setFromRotationMatrix(_blendMat);

    cam.position.lerpVectors(_aPos, charCam.position, s);
    cam.quaternion.slerpQuaternions(_aQuat, charCam.quaternion, s);

    const targetFov = lerp(48, charCam.fov, s);
    const heightRef = Math.max(6, Math.abs(cam.position.y - this.player.movement.visualY));
    const targetNear = lerp(clamp(heightRef * 0.01, 0.35, 18), charCam.near, s);
    const targetFar = lerp(
      clamp(Math.abs(cam.position.y) * 9 + 16000, 12000, 56000),
      22000,
      s,
    );

    if (
      Math.abs(cam.fov - targetFov) > 0.05 ||
      Math.abs(cam.near - targetNear) > Math.max(0.04, targetNear * 0.12) ||
      Math.abs(cam.far - targetFar) > targetFar * 0.15
    ) {
      cam.fov = targetFov;
      cam.near = targetNear;
      cam.far = targetFar;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  private stepPlayingSimulation(simDt: number, camFwd: { x: number; z: number }): void {
    this.elapsedSeconds += simDt;

    const keepBowAim =
      this.isRangedWeaponEquipped() &&
      !this.buildingManager.active &&
      this.player.alive &&
      ((this.player.bow.isAttacking && this.player.bow.phase !== 'recovery') ||
        (this.player.special.isExecuting &&
          this.player.special.weaponSet === 'bow' &&
          this.player.special.phase !== 'recovery'));
    if (this.rangedAimCam.isActive() && !keepBowAim) {
      this.exitRangedAimMode(true);
    }

    this.input.setSwimmingActive(this.player.movement.water.isSwimming);
    commandSetSwimVertical(this.player, this.input.getSwimVerticalInput());
    commandSetSwimBoost(this.player, this.input.isShiftHeldDown());

    const axes = this.input.getMoveAxes();
    const moveWorldDir = cameraInputToWorldDir(axes.forward, axes.right, camFwd.x, camFwd.z);
    commandSetMoveDirection(this.player, moveWorldDir.x, moveWorldDir.z);
    this.player.movement.isSprinting =
      this.input.isSprintHeldDown() &&
      Math.hypot(moveWorldDir.x, moveWorldDir.z) > 0.05 &&
      !this.player.movement.water.isSwimming;

    this.input.tickHeldMouse(simDt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - simDt);
      return;
    }

    const actorObstacles = this.getCombinedActorObstacles();
    const projectileObstacles = this.getCombinedProjectileObstacles();

    const events = stepCombatSimulation(
      this.player,
      EMPTY_ACTORS,
      simDt,
      actorObstacles,
      WORLD_PLAYABLE_BOUNDS,
      EMPTY_TERRAIN_ZONES,
      this.walkableHeightAt,
      {
        projectiles: this.projectileWorld,
        projectileObstacles,
        voxelCollider: this.chunkStreamer,
        waterSampler: this.worldWaterSampler,
      },
    );

    this.input.setChargingSpecialActive(this.player.special.isCharging);
    this.input.setSwimmingActive(this.player.movement.water.isSwimming);

    const faunaT0 = performance.now();
    this._charFaunaPlayerStub.active = this.player.alive;
    this._charFaunaPlayerStub.x = this.player.movement.x;
    this._charFaunaPlayerStub.y = this.player.movement.y;
    this._charFaunaPlayerStub.z = this.player.movement.z;
    this._charFaunaPlayerStub.speed = this.player.movement.speed;
    this._charFaunaPlayerStub.isAttacking =
      this.player.sword.isAttacking || this.player.bow.isDrawing || this.player.special.isExecuting;
    this._charFaunaPlayerStub.isUnderwater = this.player.movement.water.isUnderwater;

    const faunaStep = this.faunaManager.step(
      simDt,
      this.player.movement.x,
      this.player.movement.z,
      this._charFaunaPlayerStub,
      this.elapsedSeconds,
      this.terrainHeightAt,
      this.isSoftwareGl,
      this.atmosphere.getTimeOfDay(),
    );
    this._stepFaunaCpuMs += performance.now() - faunaT0;

    for (let i = 0; i < faunaStep.attacks.length; i++) {
      const atk = faunaStep.attacks[i];
      const dmgRes = applyDamageToPlayer(
        this.player,
        atk.damage,
        { x: atk.x, z: atk.z },
        { isHeavy: atk.damage >= 24 },
      );
      if (dmgRes.damaged) {
        this.damageTaken += dmgRes.finalDamage;
        if (dmgRes.guardBroken) {
          this.sound.playGuardBreak();
        } else if (dmgRes.blocked) {
          this.sound.playGuardBlock();
          if (dmgRes.counterWindowGranted) {
            this.sound.playCounterParry();
          }
        } else {
          this.sound.playPlayerHurt();
        }
        this.activeDamagePopups.push({
          id: this.nextPopupId++,
          worldX: this.player.movement.x,
          worldY: this.player.movement.y + 1.5,
          worldZ: this.player.movement.z,
          amount: dmgRes.finalDamage,
          isCritical: false,
          isHeavy: Boolean(dmgRes.guardBroken),
          isPlayerHurt: true,
          isBlocked: dmgRes.blocked,
          age: 0,
          duration: 0.9,
        });
        if (!this.player.alive) {
          this.handleOpenWorldPlayerDeath();
        }
      }
    }

    this.resolvePlayerCombatAgainstFauna();

    for (let i = 0; i < events.damagePopups.length; i++) {
      const dp = events.damagePopups[i];
      this.activeDamagePopups.push({
        id: this.nextPopupId++,
        worldX: dp.worldX,
        worldY: dp.worldY,
        worldZ: dp.worldZ,
        amount: dp.amount,
        isCritical: dp.isCritical,
        isHeavy: dp.isHeavy,
        isPlayerHurt: dp.isPlayerHurt,
        isBlocked: dp.isBlocked,
        age: 0,
        duration: 0.9,
      });
    }

    if (events.playerWaterEntered !== null) {
      const intensity = clamp(0.45 + events.playerWaterEntered * 0.14, 0.45, 1.55);
      this.sound.playWaterSplash(intensity);
      this.inlandWater.spawnSplash(
        this.player.movement.x,
        this.player.movement.water.waterSurfaceY,
        this.player.movement.z,
        intensity,
      );
    }

    if (events.playerWaterDamage) {
      this.damageTaken += events.playerWaterDamage.damage;
      this.sound.playPlayerHurt();
      if (events.playerWaterDamage.killed) {
        this.handleOpenWorldPlayerDeath();
      }
    }

    if (
      this.player.special.isCharging &&
      !this.specialChargeMidPlayed &&
      this.player.special.chargeRatio >= 0.5
    ) {
      this.specialChargeMidPlayed = true;
      this.sound.playSpecialChargePulse(this.player.special.chargeRatio, false);
    }

    if (events.specialJustReachedFullCharge) {
      this.sound.playSpecialChargePulse(1.0, true);
    }

    if (events.playerJustLanded) {
      this.sound.playLand();
      this.animController.spawnBurst(
        this.player.movement.x,
        this.player.movement.y + 0.08,
        this.player.movement.z,
        5,
        0x94a3b8,
        2.0,
      );
    }

    if (events.playerSwordSwingStarted) {
      const equippedMelee = getEquippedWeaponDefinition(this.player.inventory)?.category === 'melee';
      if (equippedMelee) {
        this.sound.playSwordSwing(events.playerSwordSwingStarted);
        this.animController.triggerSlashArc(
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          this.player.sword.swingYaw,
          events.playerSwordSwingStarted,
        );
      } else {
        const activeStep = getActiveComboStep(
          this.player.sword,
          COMBAT_BALANCE.weapons.unarmed.steps,
        );
        const isKick =
          activeStep.strikeKind === 'front_kick' ||
          activeStep.strikeKind === 'side_kick' ||
          activeStep.strikeKind === 'aerial_kick';
        this.sound.playUnarmedSwing(isKick);
        const kind = this.player.sword.isAerialAttack
          ? 'aerial'
          : this.player.sword.isCounterAttack
            ? 'counter'
            : isKick
              ? 'kick'
              : 'punch';
        this.animController.triggerUnarmedVfx(
          kind,
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          this.player.sword.swingYaw,
          activeStep.step,
        );
      }
    }

    if (events.unarmedUnlockedTechniques.length > 0) {
      this.buildingManager.setStatusBanner(events.unarmedUnlockedTechniques[0].message, 3.4);
      this.sound.playCounterParry();
    }

    if (
      this.player.bow.isDrawing &&
      this.player.bow.currentStepIndex === 1 &&
      !this.bowChargeMidPlayed &&
      this.player.bow.chargeRatio >= 0.5
    ) {
      this.bowChargeMidPlayed = true;
      this.sound.playBowChargePulse(this.player.bow.chargeRatio, false);
    }

    if (events.bowJustReachedFullCharge) {
      this.sound.playBowChargePulse(1.0, true);
    }

    if (events.playerBowStartedDrawStep) {
      this.bowChargeMidPlayed = false;
      this.sound.playBowDraw(events.playerBowStartedDrawStep);
    }

    if (events.playerBowShotFired) {
      this.sound.playBowRelease(
        events.playerBowShotFired.step,
        events.playerBowShotFired.chargeRatio,
      );
    }

    for (let i = 0; i < events.projectileImpacts.length; i++) {
      const imp = events.projectileImpacts[i];
      if (imp.hitType !== 'actor' && imp.behavior !== 'explosive') {
        this.sound.playArrowImpact(false);
        this.animController.spawnBurst(
          imp.x,
          imp.y,
          imp.z,
          imp.behavior === 'rain' ? 4 : 6,
          imp.behavior === 'rain' ? 0xfbbf24 : 0xcbd5e1,
          2.8,
        );
      }
    }

    for (let i = 0; i < events.projectileExplosions.length; i++) {
      const exp = events.projectileExplosions[i];
      this.sound.playExplosiveArrowImpact();
      this.animController.triggerExplosionVfx(exp.x, exp.y, exp.z, exp.radius);
    }

    if (events.playerSpecialEnteredActive) {
      const key = events.playerSpecialEnteredActive;
      if (events.playerSpecialEnteredActiveWeaponSet === 'bow') {
        this.sound.playBowSpecialCast(key);
        if (key === 'c') {
          const origin = computeBowOrigin(
            {
              x: this.player.movement.x,
              y: this.player.movement.groundY,
              z: this.player.movement.z,
            },
            this.player.special.swingYaw,
          );
          const dir = this.player.special.aimRayDir ?? {
            x: Math.sin(this.player.special.swingYaw),
            y: 0.02,
            z: Math.cos(this.player.special.swingYaw),
          };
          this.animController.triggerPiercingStreakVfx(
            origin.x,
            origin.y,
            origin.z,
            dir.x,
            dir.y,
            dir.z,
          );
        }
      } else if (events.playerSpecialEnteredActiveWeaponSet === 'unarmed') {
        const style = this.player.special.activeUnarmedSpec?.animationStyle;
        this.sound.playUnarmedSwing(style === 'spinning_kick' || style === 'knee_strike');
        this.animController.triggerUnarmedVfx(
          'special',
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          this.player.special.swingYaw,
          style,
        );
      } else {
        this.sound.playSpecialCast(key);
        this.animController.triggerSpecialVfx(
          key,
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          this.player.special.swingYaw,
        );
      }
    }

    if (events.recommendedHitstop > 0) {
      this.hitstopTimer = events.recommendedHitstop;
    }
    if (events.recommendedShake > 0) {
      this.isoCamera.addShakeTrauma(events.recommendedShake);
    }

    if (
      this.player.movement.isGrounded &&
      this.player.movement.distanceTraveled - this.lastFootstepDist >= 1.55
    ) {
      this.lastFootstepDist = this.player.movement.distanceTraveled;
      if (this.player.movement.water.isWading) {
        this.sound.playWaterSplash(0.46);
      } else {
        this.sound.playFootstep();
      }
    }

    if (this.player.movement.water.isSwimming && this.player.movement.speed > 0.35) {
      this.swimStrokeTimer -= simDt;
      if (this.swimStrokeTimer <= 0) {
        this.swimStrokeTimer = this.player.movement.water.swimBoostHeld ? 0.36 : 0.48;
        this.sound.playSwimStroke(this.player.movement.water.isUnderwater);
      }
    } else {
      this.swimStrokeTimer = 0.08;
    }

    if (this.player.movement.water.isUnderwater) {
      this.bubbleSfxTimer -= simDt;
      if (this.bubbleSfxTimer <= 0) {
        this.bubbleSfxTimer = 1.05 + Math.random() * 0.85;
        this.sound.playUnderwaterBubble();
      }
    }

    // Nearby waterfall roar ambience
    this.waterfallSfxTimer -= simDt;
    if (this.waterfallSfxTimer <= 0) {
      this.waterfallSfxTimer = 0.32;
      const wfs = this.world.getHydrology().waterfalls;
      let nearestSq = 90 * 90;
      const px = this.player.movement.x;
      const pz = this.player.movement.z;
      for (let i = 0; i < wfs.length; i++) {
        const dx = wfs[i].bottomX - px;
        const dz = wfs[i].bottomZ - pz;
        const dSq = dx * dx + dz * dz;
        if (dSq < nearestSq) nearestSq = dSq;
      }
      if (nearestSq < 90 * 90) {
        const prox = clamp(1 - Math.sqrt(nearestSq) / 90, 0, 1);
        this.sound.playWaterfallPulse(prox);
      }
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const frameCpuStart = performance.now();
    let frameDeltaMs = 16.6;
    if (this.lastFrameTs > 0) {
      frameDeltaMs = Math.max(1, frameCpuStart - this.lastFrameTs);
      this.fpsAvg = this.fpsAvg * 0.9 + (1000 / frameDeltaMs) * 0.1;
    }
    this.lastFrameTs = frameCpuStart;
    this._stepFaunaCpuMs = 0;

    const isTransitioning =
      (this.exploreMode === 'character' && this.modeBlend < 1) ||
      (this.exploreMode === 'aerial' && this.modeBlend > 0);
    const maxDt = this.cameraController.isFlightActive() || isTransitioning ? 0.14 : 0.08;
    const dt = Math.min(this.clock.getDelta(), maxDt);
    const elapsed = this.clock.elapsedTime;

    const cam = this.cameraController.camera;

    if (this.titleOrbitMode) {
      this.heroRig.root.visible = false;
      const camPosBefore = this.cameraController.getPosition();
      const groundBelow = this.world.getElevationAt(camPosBefore.x, camPosBefore.z);
      this.cameraController.updateTitleOrbit(dt);
      const focus = this.cameraController.getFocusGroundPoint(groundBelow);
      this.syncSceneFrame(elapsed, cam.position, focus.x, focus.z, focus.altitudeAboveTerrain, null, null);
    } else {
      // Smooth blend between aerial (0) and character camera (1)
      if (this.exploreMode === 'character' && this.modeBlend < 1) {
        this.modeBlend = Math.min(1, this.modeBlend + dt / this.modeTransitionDuration);
      } else if (this.exploreMode === 'aerial' && this.modeBlend > 0) {
        this.modeBlend = Math.max(0, this.modeBlend - dt / this.modeTransitionDuration);
        if (!this.restoreAerialOnExit) {
          const curCamPos = this.cameraController.getPosition();
          this.cameraController.updateFreeFlight(
            dt,
            this.getAerialMovementAxes(),
            this.world.getElevationAt(curCamPos.x, curCamPos.z),
            this.aerialSpatialQuery,
          );
        }
        if (this.modeBlend === 0) {
          if (this.restoreAerialOnExit) {
            this.cameraController.snapToPose(this.preservedAerialPose);
          }
          this.restoreAerialOnExit = true;
          if (cam.fov !== 48) {
            cam.fov = 48;
            cam.updateProjectionMatrix();
          }
        }
      }

      if (this.exploreMode === 'aerial' && this.modeBlend === 0) {
        const camPosBefore = this.cameraController.getPosition();
        const groundBelow = this.world.getElevationAt(camPosBefore.x, camPosBefore.z);
        const rawAxes =
          this.mapOpen || this.buildingManager.catalogOpen
            ? { forward: 0, right: 0, vertical: 0, boost: false }
            : this.getAerialMovementAxes();
        this.cameraController.updateFreeFlight(
          dt,
          {
            ...rawAxes,
            speedMultiplier: this.creativeFlySpeed,
            noclip: this.creativeNoclip,
          },
          groundBelow,
          this.aerialSpatialQuery,
        );

        const camPos = this.cameraController.getPosition();
        this.recordMapExplorationNow(camPos.x, camPos.y, camPos.z, 'aerial');
        const focus = this.cameraController.getFocusGroundPoint(groundBelow);
        const showHeroFromAerial = this.characterSpawned && camPos.y < 320;
        this.heroRig.root.visible = showHeroFromAerial;
        if (showHeroFromAerial) {
          this.syncHeroFirstPersonVisibility(0);
          this.animController.updatePlayerRig(this.heroRig, this.player, dt);
        }
        if (this.isFreeBuildMode()) {
          this.buildingManager.stepTimers(dt);
          this.stepCreativeTimers(dt);
          this.stepTerraformingSimulation(dt);
          if (!this.mapOpen && !this.buildingManager.catalogOpen) {
            this.updateBuildingAim();
            this.updateStreetPreviewLine();
            if (this.creativeToolMode === 'chop_tree') {
              this.resolveCreativeAerialTreeAim();
            } else {
              this.activeTreeAim = null;
            }
          } else {
            this.activeTreeAim = null;
          }
          this.emitCreativeHud(false);
        }
        this.animController.updateVfx(dt);
        this.syncSceneFrame(elapsed, cam.position, focus.x, focus.z, focus.altitudeAboveTerrain, null, null);
        if (this.isFreeBuildMode()) {
          this.terraformingRenderer.sync(
            elapsed,
            null,
            this.worldDropManager.drops,
            this.activeExplosives,
            _frustum,
            this.visibilitySystem,
            this.buildTreeAimVisualTarget(),
          );
        }
      } else if (this.characterSpawned) {
        let camFwd: { x: number; z: number };
        if (this.rangedAimCam.isActive()) {
          const r = THREE.MathUtils.degToRad(this.rangedAimCam.getYawDeg());
          this._camFwdReuse.x = -Math.sin(r);
          this._camFwdReuse.z = -Math.cos(r);
          camFwd = this._camFwdReuse;
        } else {
          camFwd = this.isoCamera.getGroundForward();
        }

        if (
          this.exploreMode === 'character' &&
          this.phase === 'playing' &&
          !this.inventoryOpen &&
          !this.mapOpen
        ) {
          this.updateCenterAim(false);
          this.buildingManager.stepTimers(dt);
          const terraformingRealDt = Math.min(0.35, Math.max(dt, frameDeltaMs * 0.001));
          this.stepTerraformingSimulation(terraformingRealDt);
          if (!this.isFreeBuildMode()) {
            this.campfireStore.tick(terraformingRealDt);
          }

          if (this.workbenchSession.active || this.workbenchSession.cameraBlend > 0) {
            this.stepWorkbenchFrame(terraformingRealDt);
          }

          if (!this.workbenchSession.active) {
            const adv = advanceFixedAccumulator(this.simAccumulator, dt, FIXED_SIM_DT, 3);
            this.simAccumulator = adv.accumulator;
            for (let stepIdx = 0; stepIdx < adv.steps; stepIdx++) {
              this.stepPlayingSimulation(adv.fixedDt, camFwd);
            }
          } else if (this.workbenchSession.station) {
            const standPose = computeWorkbenchStandPose(this.workbenchSession.station);
            const posAlpha = 1 - Math.exp(-24 * dt);
            this.player.movement.x = lerp(this.player.movement.x, standPose.x, posAlpha);
            this.player.movement.y = lerp(this.player.movement.y, standPose.y, posAlpha);
            this.player.movement.visualY = this.player.movement.y;
            this.player.movement.z = lerp(this.player.movement.z, standPose.z, posAlpha);
            this.player.movement.vx = 0;
            this.player.movement.vz = 0;
            this.player.movement.speed = 0;
            let yawDiff = standPose.yaw - this.player.movement.yaw;
            while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
            while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
            this.player.movement.yaw += yawDiff * posAlpha;
          }
          this.recordMapExplorationNow(
            this.player.movement.x,
            this.player.movement.y,
            this.player.movement.z,
            'character',
          );
        }

        for (let i = this.activeDamagePopups.length - 1; i >= 0; i--) {
          this.activeDamagePopups[i].age += dt;
          if (this.activeDamagePopups[i].age >= this.activeDamagePopups[i].duration) {
            this.activeDamagePopups.splice(i, 1);
          }
        }

        const showArrowRainPreview =
          this.player.special.isExecuting &&
          this.player.special.weaponSet === 'bow' &&
          this.player.special.activeKey === 'x' &&
          this.player.special.phase === 'windup';

        if (this.player.special.rainZones.length > 0 || showArrowRainPreview) {
          this.reusableRainZoneViews.length = 0;
          for (let i = 0; i < this.player.special.rainZones.length; i++) {
            const rz = this.player.special.rainZones[i];
            this.reusableRainZoneViews.push({
              x: rz.targetX,
              y: rz.targetY,
              z: rz.targetZ,
              radius: rz.zoneRadius,
              alpha: 1,
            });
          }
          if (showArrowRainPreview) {
            const previewPt = resolveArrowRainTargetPoint(
              { x: this.player.movement.x, z: this.player.movement.z },
              this.player.movement.groundY,
              this.player.special.swingYaw,
              this.player.aimTarget3D ?? this.player.special.aimTarget3D,
              WORLD_PLAYABLE_BOUNDS,
              EMPTY_TERRAIN_ZONES,
              COMBAT_BALANCE.bowSpecials.x.maxCastRange,
              this.terrainHeightAt,
            );
            this.reusableRainZoneViews.push({
              x: previewPt.x,
              y: previewPt.y,
              z: previewPt.z,
              radius: COMBAT_BALANCE.bowSpecials.x.zoneRadius,
              alpha: 0.72,
            });
          }
          this.animController.updateRainZones(this.reusableRainZoneViews);
          this.hadRainZones = true;
        } else if (this.hadRainZones) {
          this.animController.updateRainZones(EMPTY_RAIN_ZONES);
          this.hadRainZones = false;
        }

        this.heroRig.root.visible = true;
        this.animController.updatePlayerRig(this.heroRig, this.player, dt);
        if (this.workbenchSession.active && this.workbenchSession.station) {
          applyWorkbenchArmIkToRig(
            this.heroRig,
            this.workbenchSession.station,
            this.workbenchSession,
            this.player.movement,
            this.player.movement.yaw,
            elapsed,
            dt,
          );
        }
        this.animController.updateProjectiles(this.projectileWorld);
        this.animController.updateVfx(dt);

        if (
          this.exploreMode === 'character' &&
          this.phase === 'playing' &&
          !this.inventoryOpen &&
          !this.mapOpen &&
          !this.buildingManager.active &&
          !this.workbenchSession.active &&
          isTerraformingToolEquipped(this.player.inventory)
        ) {
          this.resolveTerraformingAim();
        } else {
          this.activeToolAim = null;
          this.activeTreeAim = null;
          this.activeRockPropAim = null;
          this.activeOutcropAim = null;
          this.activeForageAim = null;
        }

        this._playerProbePos.x = this.player.movement.x;
        this._playerProbePos.y = this.player.movement.y;
        this._playerProbePos.z = this.player.movement.z;
        this._playerFocusPos.x = this.player.movement.x;
        this._playerFocusPos.y = this.player.movement.visualY;
        this._playerFocusPos.z = this.player.movement.z;

        const isRangedAiming = this.rangedAimCam.isActive();
        const desiredDist = isRangedAiming
          ? this.rangedAimCam.config.distance
          : this.isoCamera.getTargetDistance();
        const idealTpCam = isRangedAiming
          ? this.rangedAimCam.computeShoulderPose(this._playerProbePos).position
          : this.isoCamera.computeThirdPersonCameraPos(
              this._playerFocusPos,
              this.cameraEnv.state.effectiveTpDistance,
              this.player.focusHeight,
            );
        this.lastInteriorEval = evaluateBuildingInteriorState(
          this._playerProbePos,
          this.buildingManager.structures,
        );

        const adaptation = this.cameraEnv.update(
          this.scene,
          this._playerProbePos,
          camFwd.x,
          camFwd.z,
          idealTpCam,
          desiredDist,
          dt,
          EMPTY_TERRAIN_ZONES,
          this.chunkStreamer,
          this.lastInteriorEval.insideBuilding,
        );

        const inCombat =
          this.player.sword.isAttacking ||
          this.player.bow.isAttacking ||
          this.player.isDefending ||
          this.player.special.isExecuting ||
          isRangedAiming;
        stepContextualCameraPriority(this.contextualCameraState, {
          workbenchActive:
            this.workbenchSession.active || this.workbenchSession.cameraBlend > 0.01,
          insideBuilding: this.lastInteriorEval.insideBuilding,
          caveConfined: adaptation.targetFirstPerson && !this.lastInteriorEval.insideBuilding,
          inCombat,
          dt,
        });

        const keepWorkbenchArmsVisible =
          this.workbenchSession.active || this.workbenchSession.cameraBlend > 0.02;
        this.syncHeroFirstPersonVisibility(
          Math.max(adaptation.fpBlend, this.workbenchSession.cameraBlend),
          keepWorkbenchArmsVisible,
        );
        this.isoCamera.updateGameplay(
          dt,
          this._playerFocusPos,
          this.player.movement.vx,
          this.player.movement.vz,
          adaptation,
          this.player.focusHeight,
          this.player.eyeHeight,
        );

        let collisionRootsForAim = EMPTY_OBJECT_ARRAY;
        if (this.rangedAimCam.isBlending()) {
          this.reusableAimCollisionRoots.length = 0;
          const bMeshes = this.buildingManager.getPlacedMeshObjects();
          for (let i = 0; i < bMeshes.length; i++) {
            this.reusableAimCollisionRoots.push(bMeshes[i]);
          }
          const nearVeg = this.vegetationStreamer.getNearOccluderObjects();
          for (let i = 0; i < nearVeg.length; i++) {
            this.reusableAimCollisionRoots.push(nearVeg[i]);
          }
          this.settlementStreamer.collectMeshGroupsInScene(this.reusableAimCollisionRoots);
          collisionRootsForAim = this.reusableAimCollisionRoots;
        }

        const aimBlend = this.rangedAimCam.stepAndBlendCamera(
          this.isoCamera.camera,
          this._playerProbePos,
          dt,
          collisionRootsForAim,
          this.chunkStreamer,
        );
        if (this.workbenchSession.cameraBlend > 0.001 && this.workbenchSession.station) {
          computeWorkbenchCameraPose(
            this.workbenchSession.station,
            this._wbCamPos,
            this._wbCamLook,
            this.workbenchSession.book.openBlend,
          );
          const b = clamp(this.workbenchSession.cameraBlend, 0, 1);
          const smoothB = b * b * (3 - 2 * b);
          this._tpSavedCamPos.copy(this.isoCamera.camera.position);
          this._tpSavedLook.set(
            this.player.movement.x,
            this.player.movement.visualY + 1.15 * this.player.appearance.bodyScale.heightScale,
            this.player.movement.z,
          );
          this.isoCamera.camera.position.lerpVectors(this._tpSavedCamPos, this._wbCamPos, smoothB);
          this._tpSavedLook.lerp(this._wbCamLook, smoothB);
          this.isoCamera.camera.lookAt(this._tpSavedLook);
          this.isoCamera.applyLensBlend(Math.max(adaptation.fpBlend, smoothB));
          this.isoCamera.camera.updateMatrixWorld();
        }
        this.clampCameraOutsideSolidVegetation(this.isoCamera.camera, this._playerProbePos);
        this.clampCameraOutsideSolidVoxels(this.isoCamera.camera, this._playerProbePos);
        if (
          !this.workbenchSession.active &&
          adaptation.fpBlend > 0.5 &&
          this.lastInteriorEval.nearestCeilingY !== null
        ) {
          const ceilingLimitY = this.lastInteriorEval.nearestCeilingY - 0.16;
          if (this.isoCamera.camera.position.y > ceilingLimitY) {
            this.isoCamera.camera.position.y = ceilingLimitY;
            this.isoCamera.camera.updateMatrixWorld();
          }
        }
        this.syncHeroFirstPersonVisibility(
          Math.max(adaptation.fpBlend * (1 - aimBlend), this.workbenchSession.cameraBlend),
          keepWorkbenchArmsVisible,
        );

        if (this.rangedAimCam.isActive()) {
          this.updateCenterAim(true);
        }

        if (this.buildingManager.active) {
          this.updateBuildingAim();
        }
        if (this.workbenchSession.active) {
          this.isoCamera.camera.updateMatrixWorld();
          const wbNdc = this.input.getCursorNdc();
          this._creativeNdcReuse.set(wbNdc.x, wbNdc.y);
          _raycaster.setFromCamera(this._creativeNdcReuse, this.isoCamera.camera);
          this.workbenchRenderer.raycastTarget(_raycaster);
        }
        this.updateContextualInteractable();

        this.applyBlendedCameraPose(cam, this.modeBlend);

        this._pinReuse.x = this.player.movement.x;
        this._pinReuse.y = this.player.movement.y;
        this._pinReuse.z = this.player.movement.z;
        this._pinReuse.protectedRadiusChunks = 3;
        this._splitAnchorReuse.x = this.player.movement.x;
        this._splitAnchorReuse.y = this.player.movement.visualY;
        this._splitAnchorReuse.z = this.player.movement.z;
        this.syncSceneFrame(
          elapsed,
          cam.position,
          this.player.movement.x,
          this.player.movement.z,
          10,
          this._pinReuse,
          this._splitAnchorReuse,
        );

        this.terraformingRenderer.sync(
          elapsed,
          this.activeToolAim ? this.buildTerraformingVisualTarget() : null,
          this.worldDropManager.drops,
          this.activeExplosives,
          _frustum,
          this.visibilitySystem,
          this.buildTreeAimVisualTarget(),
        );
        this.syncWorldNodesAndWorkbenches(elapsed);

        if (this.exploreMode === 'character') {
          this.syncBodyDataset();
        }
      }
    }

    this.pollGpuTimerQuery();
    const beforeRenderMs = performance.now();
    this.beginGpuTimerQuery();
    this.postProcessing.render(dt);
    this.endGpuTimerQuery();
    const afterRenderMs = performance.now();

    const cpuUpdateMs = beforeRenderMs - frameCpuStart;
    const renderMs = afterRenderMs - beforeRenderMs;
    this._timingsEma.frameMs = this._timingsEma.frameMs * 0.85 + frameDeltaMs * 0.15;
    this._timingsEma.cpuUpdateMs = this._timingsEma.cpuUpdateMs * 0.85 + cpuUpdateMs * 0.15;
    this._timingsEma.cullingCpuMs =
      (this._timingsEma.cullingCpuMs ?? 0) * 0.85 + this.visibilitySystem.metrics.cullingCpuMs * 0.15;
    this._timingsEma.renderMs = this._timingsEma.renderMs * 0.85 + renderMs * 0.15;
    this._timingsEma.gpuMs = this.gpuMsEma !== null ? Number(this.gpuMsEma.toFixed(2)) : null;

    if (
      this.postProcessing.stats.recoveryFallbackReason &&
      this.atmosphere.getQualityConfig().preset !== 'recovery'
    ) {
      this.applyPresetInternal('recovery', true);
    } else if (
      this.qualityController.isAutoEnabled() &&
      !this.isSoftwareGl &&
      this.debugRenderStage === null &&
      this.atmosphere.getQualityConfig().preset !== 'recovery'
    ) {
      const stepRes = this.qualityController.update(frameDeltaMs, dt);
      if (stepRes.changed) {
        this.applyPresetInternal(stepRes.activePreset, true);
      }
    }

    this.chunkStreamer.getRenderedCounts(this._renderedCountsReuse);
    const memPerf = performance as unknown as { memory?: { usedJSHeapSize?: number } };
    const jsHeapMb =
      typeof memPerf.memory?.usedJSHeapSize === 'number'
        ? Number((memPerf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1))
        : null;

    const atmoSnap = this.atmosphere.getLastOutput();
    const animState = this.characterSpawned ? this.resolveSimpleAnimState() : null;
    const occM = this.visibilitySystem.metrics;
    const occlusionCulledTotal =
      occM.terrainSectionsOcclusionCulled +
      occM.quadNodesOcclusionCulled +
      occM.vegSlotsOcclusionCulled +
      occM.buildingsOcclusionCulled +
      occM.settlementsOcclusionCulled +
      occM.faunaOcclusionCulled +
      occM.waterSectorsOcclusionCulled;
    const frustumCulledTotal =
      occM.terrainSectionsFrustumCulled +
      occM.quadNodesFrustumCulled +
      occM.vegSlotsFrustumCulled +
      occM.buildingsFrustumCulled +
      occM.settlementsFrustumCulled +
      occM.faunaFrustumCulled +
      occM.waterSectorsFrustumCulled;

    const perf = this._perfMetricsReuse;
    perf.environment = this.isSoftwareGl ? 'software-webgl' : 'hardware-webgl';
    perf.exploreMode = this.exploreMode;
    perf.fps = Number(this.fpsAvg.toFixed(1));
    perf.drawCalls = this.renderer.info.render.calls;
    perf.triangles = this.renderer.info.render.triangles;
    perf.geometries = this.renderer.info.memory.geometries;
    perf.textures = this.renderer.info.memory.textures;
    perf.jsHeapMb = jsHeapMb;
    perf.activeLeafNodes = this.quadTerrain.stats.activeLeafNodes;
    perf.loadedVoxelChunks = this.chunkStreamer.stats.loadedChunks;
    perf.loadedVoxelSections = this.chunkStreamer.stats.loadedSections;
    perf.renderedVoxelChunks = this._renderedCountsReuse.chunks;
    perf.renderedVoxelSections = this._renderedCountsReuse.sections;
    perf.activeTrees = this.vegetationStreamer.stats.activeTrees;
    perf.activeUnderstory = this.vegetationStreamer.stats.activeUnderstory;
    perf.activeProps = this.vegetationStreamer.stats.activeProps;
    perf.activeFauna = this.faunaManager.stats.totalActors;
    perf.renderedFaunaRigs = this.faunaRenderer.stats.renderedRigs;
    perf.loadedSettlements = this.settlementStreamer.stats.loadedSettlements;
    perf.settlementPieces = this.settlementStreamer.stats.activeStructuralPieces;
    perf.settlementProps = this.settlementStreamer.stats.activeArchitecturalProps;
    perf.renderedBuildings = this.buildingManager.renderStats.renderedPieces;
    perf.frustumCulledTotal = frustumCulledTotal;
    perf.occlusionCulledTotal = occlusionCulledTotal;
    perf.greedyTrianglesSaved = occM.greedyTrianglesSaved;
    perf.gpuMs = this._timingsEma.gpuMs ?? null;
    perf.culling = { ...occM };
    if (this.characterSpawned) {
      this._perfPlayerPosReuse.x = Number(this.player.movement.x.toFixed(2));
      this._perfPlayerPosReuse.y = Number(this.player.movement.y.toFixed(2));
      this._perfPlayerPosReuse.z = Number(this.player.movement.z.toFixed(2));
      perf.playerPos = this._perfPlayerPosReuse;
    } else {
      perf.playerPos = null;
    }
    perf.playerAnimState = animState;
    perf.playerIsGrounded = this.characterSpawned ? this.player.movement.isGrounded : null;
    perf.seed = this.world.getSeed();
    perf.timeOfDay = Number(atmoSnap.timeOfDay.toFixed(3));
    perf.atmospherePreset = this.atmosphere.getQualityConfig().preset;
    perf.autoQualityEnabled = this.qualityController.isAutoEnabled();
    perf.shadowsEnabled = this.renderer.shadowMap.enabled;
    perf.csmCascades = this.atmosphere.getSnapshot().csmCascades;
    perf.groundMistActiveWisps = this.groundMist.activeWispCount;
    perf.activeLocalLights = this.localLights.activeGpuLightCount;
    perf.postProcessingEnabled = this.postProcessing.stats.composerActive;
    perf.ssaoActive = this.postProcessing.stats.ssaoActive;
    perf.sunRaysActive = this.postProcessing.stats.sunRaysActive;
    perf.bloomActive = this.postProcessing.stats.bloomActive;
    perf.recoveryFallbackReason = this.postProcessing.stats.recoveryFallbackReason;
    perf.debugRenderStage = this.debugRenderStage;
    perf.distanceFogEnabled = atmoSnap.distanceFogEnabled;
    perf.fogNear = Math.round(atmoSnap.fogNear);
    perf.fogFar = Math.round(atmoSnap.fogFar);
    if (perf.timings) {
      perf.timings.frameMs = Number(this._timingsEma.frameMs.toFixed(2));
      perf.timings.cpuUpdateMs = Number(this._timingsEma.cpuUpdateMs.toFixed(2));
      perf.timings.cullingCpuMs = Number((this._timingsEma.cullingCpuMs ?? 0).toFixed(2));
      perf.timings.terrainMs = Number(this._timingsEma.terrainMs.toFixed(2));
      perf.timings.chunkGenMs = Number(this._timingsEma.chunkGenMs.toFixed(2));
      perf.timings.meshBuildMs = Number(this._timingsEma.meshBuildMs.toFixed(2));
      perf.timings.vegetationMs = Number(this._timingsEma.vegetationMs.toFixed(2));
      perf.timings.faunaMs = Number(this._timingsEma.faunaMs.toFixed(2));
      perf.timings.waterMs = Number(this._timingsEma.waterMs.toFixed(2));
      perf.timings.atmosphereMs = Number(this._timingsEma.atmosphereMs.toFixed(2));
      perf.timings.renderMs = Number(this._timingsEma.renderMs.toFixed(2));
      perf.timings.gpuMs = this._timingsEma.gpuMs ?? null;
    }
    (window as unknown as { __mythforgeWorldPerf?: WorldEnginePerfMetrics }).__mythforgeWorldPerf =
      perf;

    const nowPostRender = afterRenderMs;
    if (nowPostRender - this.lastSnapshotTime >= 140) {
      this.emitSnapshot(false);
    }

    if (this.exploreMode === 'character') {
      const cds = this.player.special.cooldowns;
      const anyCooldownActive =
        cds.z > 0 ||
        cds.x > 0 ||
        cds.c > 0 ||
        this.player.special.isCharging ||
        this.player.bow.isDrawing;
      const cooldownJustFinished = this.hadActiveCooldown && !anyCooldownActive;
      this.hadActiveCooldown = anyCooldownActive;

      const pushIntervalMs = anyCooldownActive || this.activeDamagePopups.length > 0 ? 50 : 90;
      if (cooldownJustFinished || nowPostRender - this.lastHudPushTime >= pushIntervalMs) {
        this.emitHud(cooldownJustFinished);
      }
      if (
        this.characterSpawned &&
        this.player.alive &&
        this.phase === 'playing' &&
        !this.initialInspectCave &&
        !this.initialInspectCity &&
        nowPostRender - this.lastPlayerSaveTime >= 1200
      ) {
        this.saveWorldPlayerPersistence();
      }
    } else if (this.isFreeBuildMode() && nowPostRender - this.lastHudPushTime >= 90) {
      this.emitHud(false);
    }

    if (this.useSoftwareThrottle) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private resolveSimpleAnimState(): WorldCharacterAnimState {
    const mov = this.player.movement;
    if (mov.water.isSwimming) {
      if (mov.water.isUnderwater || mov.water.isDiving) {
        return mov.speed > 0.35 || Math.abs(mov.vy) > 0.35 ? 'dive' : 'diveIdle';
      }
      return mov.speed > 0.35 ? 'swim' : 'swimIdle';
    }
    if (!mov.isGrounded) {
      return mov.vy > 0.5 ? 'jump' : 'fall';
    }
    if (mov.landTimer > 0.02) {
      return 'land';
    }
    if (mov.speed >= 5.2) {
      return 'run';
    }
    if (mov.speed > 0.35) {
      return 'walk';
    }
    return 'idle';
  }

  private resolveWorldZoneLabel(): string {
    const refX = this.characterSpawned ? this.player.movement.x : this.cameraController.getPosition().x;
    const refZ = this.characterSpawned ? this.player.movement.z : this.cameraController.getPosition().z;
    const sample = this.world.sampleAt(refX, refZ);
    const water = this.world.sampleWaterAt(refX, refZ, this.clock.elapsedTime, sample.elevation);
    const activeCont =
      sample.continentIndex >= 0
        ? this.world.getContinents()[sample.continentIndex]?.name ?? null
        : null;
    if (water.hasWater) {
      const waterLabel = WATER_BODY_LABELS[water.waterType];
      if (!activeCont || sample.isOcean) {
        return `${waterLabel || 'Oceano'} · ${LANDFORM_LABELS[sample.landform]}`;
      }
      return `${activeCont} · ${waterLabel}`;
    }
    if (!activeCont || sample.isOcean) {
      return `Oceano · ${LANDFORM_LABELS[sample.landform]}`;
    }
    const eco = this.world.sampleEcosystemAt(refX, refZ);
    return `${activeCont} · ${ECOSYSTEM_LABELS[eco.primary]}`;
  }

  private setBodyDatasetKey(key: string, value: string): void {
    if (this.bodyDatasetCache[key] !== value) {
      this.bodyDatasetCache[key] = value;
      document.body.dataset[key] = value;
    }
  }

  private syncSettlementDataset(tpReadyState?: string): void {
    this.setBodyDatasetKey(
      'loadedSettlements',
      String(this.settlementStreamer.stats.loadedSettlements),
    );
    this.setBodyDatasetKey(
      'settlementPieces',
      String(this.settlementStreamer.stats.activeStructuralPieces),
    );
    this.setBodyDatasetKey(
      'settlementProps',
      String(this.settlementStreamer.stats.activeArchitecturalProps),
    );
    if (tpReadyState) {
      this.setBodyDatasetKey('tpReady', tpReadyState);
    }
  }

  private syncBodyDataset(): void {
    if (this.exploreMode !== 'character' || this.titleOrbitMode) return;
    this.setBodyDatasetKey('state', this.phase);
    this.setBodyDatasetKey('phase', this.phase);
    this.setBodyDatasetKey('playerHp', String(Math.round(this.player.hp)));
    this.setBodyDatasetKey('playerMaxHp', String(this.player.maxHp));
    this.setBodyDatasetKey('playerLevel', String(getPlayerProgressionLevel(this.player) ?? 'null'));
    this.setBodyDatasetKey('playerState', this.player.state);
    this.setBodyDatasetKey('rooted', String(this.player.movement.isRooted));
    this.setBodyDatasetKey('defending', String(this.player.isDefending));
    this.setBodyDatasetKey('grounded', String(this.player.movement.isGrounded));
    this.setBodyDatasetKey('inWater', String(this.player.movement.water.inWater));
    this.setBodyDatasetKey('isSwimming', String(this.player.movement.water.isSwimming));
    this.setBodyDatasetKey('isUnderwater', String(this.player.movement.water.isUnderwater));
    this.setBodyDatasetKey('waterType', this.player.movement.water.waterType);
    this.setBodyDatasetKey('oxygen', String(Math.round(this.player.movement.water.oxygen)));
    this.setBodyDatasetKey('airDashUsed', String(this.player.movement.airDashUsedInJump));
    this.setBodyDatasetKey('specialActive', String(this.player.special.activeKey ?? 'none'));
    this.setBodyDatasetKey('specialCdZ', this.player.special.cooldowns.z.toFixed(2));
    this.setBodyDatasetKey('specialCdX', this.player.special.cooldowns.x.toFixed(2));
    this.setBodyDatasetKey('specialCdC', this.player.special.cooldowns.c.toFixed(2));
    this.setBodyDatasetKey('pointerLocked', String(this.input.isPointerLocked()));
    this.setBodyDatasetKey('cameraAzimuth', String(Math.round(this.isoCamera.getAzimuthDeg())));
    this.setBodyDatasetKey('cameraElevation', String(Math.round(this.isoCamera.getElevationDeg())));
    this.setBodyDatasetKey('playerYaw', this.player.movement.yaw.toFixed(2));
    this.setBodyDatasetKey('playerX', this.player.movement.x.toFixed(2));
    this.setBodyDatasetKey('playerZ', this.player.movement.z.toFixed(2));
    this.setBodyDatasetKey('hotbarSlot', String(this.player.inventory.selectedSlotIndex));
    this.setBodyDatasetKey('buildingActive', String(this.buildingManager.active));
    this.setBodyDatasetKey('buildingCatalog', String(this.buildingManager.catalogOpen));
    this.setBodyDatasetKey('buildingPlaced', String(this.buildingManager.structures.length));
    this.setBodyDatasetKey(
      'cameraMode',
      this.rangedAimCam.isActive() ? 'bow_aim' : this.contextualCameraState.mode,
    );
    this.setBodyDatasetKey('insideBuilding', String(this.lastInteriorEval.insideBuilding));
    this.setBodyDatasetKey('cameraFpBlend', this.isoCamera.getFpBlend().toFixed(2));
    this.setBodyDatasetKey('cameraOccluded', String(this.cameraEnv.fader.getActiveFadedCount()));
    this.setBodyDatasetKey('rangedAim', String(this.rangedAimCam.isActive()));
    this.setBodyDatasetKey('cameraAimBlend', this.rangedAimCam.getBlend().toFixed(2));
    this.setBodyDatasetKey('bowCharge', this.player.bow.chargeRatio.toFixed(2));
    this.setBodyDatasetKey('bowRainActive', String(this.player.special.rainZones.length));
    this.setBodyDatasetKey('inventoryOpen', String(this.inventoryOpen));
    this.setBodyDatasetKey('inventoryVersion', String(this.player.inventory.version));
    this.setBodyDatasetKey('specialCharging', String(this.player.special.isCharging));
    this.setBodyDatasetKey('specialCharge', this.player.special.chargeRatio.toFixed(2));
    this.setBodyDatasetKey(
      'maxHpBonus',
      String(computeEquippedStatSummary(this.player.inventory).maxHpBonus),
    );
    this.setBodyDatasetKey('terraformingEdits', String(this.world.modifications.getTotalEditCount()));
    this.setBodyDatasetKey('worldDropsActive', String(this.worldDropManager.drops.length));
    this.setBodyDatasetKey(
      'levelTargetY',
      this.levelTargetY !== null ? String(this.levelTargetY) : 'none',
    );
    this.setBodyDatasetKey('activeToolKind', getEquippedItem(this.player.inventory)?.kind ?? 'none');
    this.setBodyDatasetKey(
      'removedVegetationCount',
      String(this.world.vegetationModifications.getRemovedCount()),
    );
    this.setBodyDatasetKey('workbenchActive', String(this.workbenchSession.active));
    this.setBodyDatasetKey('workbenchPhase', this.workbenchSession.phase);
    this.setBodyDatasetKey('workbenchRecipe', this.workbenchSession.matchedRecipe?.id ?? 'none');
    this.setBodyDatasetKey('workbenchGrabbed', this.workbenchSession.grabbedItemId ?? 'none');
    this.setBodyDatasetKey(
      'workbenchOutput',
      this.workbenchSession.outputPending?.itemId ?? 'none',
    );
    this.setBodyDatasetKey(
      'workbenchHover',
      this.workbenchRenderer.getHoveredTarget()?.label ?? 'none',
    );
    this.setBodyDatasetKey('coins', String(this.progressionState.coins));
    this.setBodyDatasetKey('questStatus', this.progressionState.quest.status);
    this.setBodyDatasetKey('questModalOpen', String(this.activeQuestModalOpen));
    this.setBodyDatasetKey('merchantModalOpen', String(this.activeMerchantModalOpen));
  }

  private emitHud(force: boolean): void {
    if (!this.onHudUpdate) return;
    if (!force && this.phase === 'paused') return;
    const now = performance.now();
    this.lastHudPushTime = now;

    const equippedItem = getEquippedItem(this.player.inventory);
    const equippedWeapon = getEquippedWeaponDefinition(this.player.inventory);
    const activeZoneLabel = this.resolveWorldZoneLabel();
    const comboStep = this.player.sword.isAttacking
      ? this.player.sword.currentStepIndex + 1
      : this.player.bow.isAttacking
        ? getActiveBowComboStep(this.player.bow).step
        : 0;
    const bowComboStep = this.player.bow.isAttacking
      ? getActiveBowComboStep(this.player.bow).step
      : this.player.bow.comboResetTimer > 0
        ? getBowComboStepByIndex(this.player.bow.nextComboStepIndex).step
        : 0;
    const roundedHp = Math.round(this.player.hp);
    const roundedDealt = Math.round(this.damageDealt);
    const roundedTaken = Math.round(this.damageTaken);
    const roundedElapsed = Math.round(this.elapsedSeconds);
    const cds = this.player.special.cooldowns;
    const buildingSnap = this.buildingManager.buildHudSnapshot();
    const terraformingSnap = this.buildTerraformingHudSnapshot();
    const workbenchSnap = this.buildWorkbenchHudSnapshot();

    const waterSt = this.player.movement.water;
    const roundedOxygen = Math.round(waterSt.oxygen);
    const nearbyStationTypes = this.isFreeBuildMode()
      ? undefined
      : this.getNearbyCraftingStationTypes();

    const deathPackCount = this.isFreeBuildMode() ? 0 : this.deathBackpackStore.getPacks().length;

    let deathBackpackModal: DeathBackpackModalSnapshot | null = null;
    if (this.activeDeathBackpackModalId && !this.isFreeBuildMode()) {
      const pack = this.deathBackpackStore.getPackById(this.activeDeathBackpackModalId);
      if (pack && pack.items.length > 0) {
        deathBackpackModal = {
          packId: pack.id,
          x: pack.x,
          y: pack.y,
          z: pack.z,
          floatingOnWater: Boolean(pack.floatingOnWater),
          entries: pack.items.map((it, idx) => {
            const def = ITEM_REGISTRY[it.itemId];
            return {
              entryIndex: idx,
              itemId: it.itemId,
              itemName: def?.name ?? it.itemId,
              iconId: def?.iconId ?? it.itemId,
              quantity: it.quantity,
              ...(it.durability !== undefined ? { durability: it.durability } : {}),
              ...(it.maxDurability !== undefined ? { maxDurability: it.maxDurability } : {}),
              sourceArea: it.sourceArea,
            };
          }),
          statusMessage: this.deathBackpackModalStatus,
        };
      } else {
        this.activeDeathBackpackModalId = null;
        this.deathBackpackModalStatus = null;
        this.input.setCustomModalOpen(Boolean(this.activeChestModalId));
      }
    }

    let chestModal: ChestModalSnapshot | null = null;
    if (this.activeChestModalId && !this.isFreeBuildMode()) {
      const chestRec = this.openWorldChests.getChest(this.activeChestModalId);
      if (chestRec) {
        chestModal = {
          chestId: chestRec.id,
          label: chestRec.label,
          slots: chestRec.slots,
          usedSlots: chestRec.slots.reduce((acc, s) => acc + (s ? 1 : 0), 0),
          capacity: CHEST_SLOT_COUNT,
          statusMessage: this.chestModalStatus,
        };
      } else {
        this.activeChestModalId = null;
        this.chestModalStatus = null;
        this.input.setCustomModalOpen(Boolean(this.activeDeathBackpackModalId));
      }
    }

    const activeRespawnAnchor: RespawnAnchorHudView | null =
      !this.isFreeBuildMode() &&
      this.activeRespawnAnchor?.kind === 'bed' &&
      this.isBedAnchorValid(this.activeRespawnAnchor)
        ? {
            kind: 'bed',
            label: this.activeRespawnAnchor.label ?? 'Cama da Base',
            bedStructureId: this.activeRespawnAnchor.bedStructureId,
          }
        : null;

    const starterQuestView = this.buildStarterQuestHudView();
    const questDialogueModal = this.buildQuestDialogueModalSnapshot();
    const merchantModal = this.buildMerchantModalSnapshot();

    const dirtyKey =
      `${this.phase}|${roundedHp}/${this.player.maxHp}|${this.player.inventory.version}|` +
      `${this.player.inventory.selectedSlotIndex}|${this.inventoryOpen}|${activeZoneLabel}|` +
      `${nearbyStationTypes ? nearbyStationTypes.join(',') : 'inf'}|` +
      `${this.player.isDefending}|${comboStep}|${bowComboStep}|${this.rangedAimCam.isActive()}|` +
      `${this.player.bow.isDrawing}|${this.player.bow.chargeRatio.toFixed(2)}|` +
      `${this.rangedAimBlocked}|${this.rangedTargetDistance ?? ''}|` +
      `${this.rangedPredictedScreenX?.toFixed(3) ?? ''},${this.rangedPredictedScreenY?.toFixed(3) ?? ''}|` +
      `${cds.z.toFixed(1)},${cds.x.toFixed(1)},${cds.c.toFixed(1)}|` +
      `${this.player.unarmed.unlockedIds.join(',')},${this.player.unarmed.equippedSlots.z ?? ''},${this.player.unarmed.equippedSlots.x ?? ''},${this.player.unarmed.equippedSlots.c ?? ''}|` +
      `${this.player.counterWindowTimer > 0},${this.player.guardBreakTimer > 0}|` +
      `${this.player.special.isExecuting},${this.player.special.isCharging},${this.player.special.chargeRatio.toFixed(2)}|` +
      `${buildingSnap.active},${buildingSnap.catalogOpen},${buildingSnap.selectedBarIndex},${buildingSnap.placedCount},` +
      `${buildingSnap.isValidPlacement},${buildingSnap.targetBuilding?.id ?? ''},${buildingSnap.targetBuilding?.isDoorOpen ?? ''},` +
      `${buildingSnap.statusBanner ?? ''},${buildingSnap.rotationDeg},${buildingSnap.heightOffset}|` +
      `${this.activeContextualInteractable ? `${this.activeContextualInteractable.id}:${this.activeContextualInteractable.actionLabel}:${this.activeContextualInteractable.triggerKeyLabel ?? ''}` : 'ctx_none'}|` +
      `${terraformingSnap ? `${terraformingSnap.toolKind},${terraformingSnap.targetMaterialLabel ?? ''},${terraformingSnap.targetDamageRatio.toFixed(2)},${terraformingSnap.levelTargetY ?? ''},${terraformingSnap.carriedFillCount},${terraformingSnap.statusMessage ?? ''}` : 'none'}|` +
      `${workbenchSnap ? `${workbenchSnap.active},${workbenchSnap.phase},${workbenchSnap.recipeBookOpen},${workbenchSnap.bookPageIndex},${workbenchSnap.bookSelectedGuideRecipeId ?? ''},${workbenchSnap.recipeBook?.discoveredCount ?? 0},${workbenchSnap.grabbedItemId ?? ''},${workbenchSnap.operationProgress.toFixed(2)},${workbenchSnap.matchedRecipe?.id ?? ''},${workbenchSnap.outputPending?.itemId ?? ''},${workbenchSnap.hoveredTargetLabel ?? ''},${workbenchSnap.statusMessage ?? ''},${workbenchSnap.campfireFuelHud ? `${workbenchSnap.campfireFuelHud.lit},${workbenchSnap.campfireFuelHud.fuelSecondsRemaining}` : 'cf_none'},${workbenchSnap.workSlots.map((s) => (s ? `${s.itemId}x${s.quantity}` : '_')).join(',')}` : 'wb_none'}|` +
      `${deathBackpackModal ? `${deathBackpackModal.packId}:${deathBackpackModal.entries.map((e) => `${e.itemId}x${e.quantity}`).join(',')}:${deathBackpackModal.statusMessage ?? ''}` : 'dbm_none'}|` +
      `${chestModal ? `${chestModal.chestId}:${chestModal.usedSlots}:${chestModal.statusMessage ?? ''}:${chestModal.slots.map((s) => (s ? `${s.itemId}x${s.quantity}` : '_')).join(',')}` : 'cm_none'}|` +
      `${this.progressionState.coins}|${starterQuestView?.status ?? 'none'}:${starterQuestView?.rewardClaimed ?? false}|` +
      `${questDialogueModal ? `${questDialogueModal.status}:${questDialogueModal.statusMessage ?? ''}` : 'qm_none'}|` +
      `${merchantModal ? `${merchantModal.playerCoins}:${merchantModal.statusMessage ?? ''}:${merchantModal.items.map((it) => `${it.itemId}:${it.canAfford}:${it.hasInventorySpace}`).join(',')}` : 'mm_none'}|` +
      `${activeRespawnAnchor ? `${activeRespawnAnchor.kind}:${activeRespawnAnchor.bedStructureId ?? ''}` : 'ra_starter'}|` +
      `${waterSt.inWater},${waterSt.isSwimming},${waterSt.isUnderwater},${waterSt.pressureHazard},` +
      `${roundedOxygen},${waterSt.waterType},${waterSt.submersionDepth.toFixed(1)}|` +
      `${deathPackCount}|${this.persistenceWarningMsg ?? ''}|` +
      `${serializeCharacterAppearance(this.player.appearance)}|` +
      `${roundedDealt}|${roundedTaken}|${roundedElapsed}|${this.activeDamagePopups.length}`;

    if (!force && dirtyKey === this.lastHudDirtyKey && this.activeDamagePopups.length === 0) {
      return;
    }
    this.lastHudDirtyKey = dirtyKey;

    const projectedPopups: DamagePopupHudView[] = [];
    if (this.activeDamagePopups.length > 0 && this.phase === 'playing') {
      this.isoCamera.camera.updateMatrixWorld();
      for (let i = 0; i < this.activeDamagePopups.length; i++) {
        const p = this.activeDamagePopups[i];
        this._projVec.set(p.worldX, p.worldY, p.worldZ).project(this.isoCamera.camera);
        if (
          this._projVec.z <= 1 &&
          this._projVec.x >= -1.05 &&
          this._projVec.x <= 1.05 &&
          this._projVec.y >= -1.05 &&
          this._projVec.y <= 1.05
        ) {
          projectedPopups.push({
            id: p.id,
            amount: p.amount,
            screenX: (this._projVec.x + 1) * 0.5,
            screenY: (1 - this._projVec.y) * 0.5,
            isCritical: p.isCritical,
            isHeavy: p.isHeavy,
            isPlayerHurt: p.isPlayerHurt,
            isBlocked: p.isBlocked,
            ageRatio: clamp(p.age / p.duration, 0, 1),
          });
        }
      }
    }

    this.onHudUpdate({
      phase: this.phase,
      environmentMode: this.environmentConfig.mode,
      environmentLabel: this.environmentConfig.label,
      playerHp: roundedHp,
      playerMaxHp: this.player.maxHp,
      playerLevel: getPlayerProgressionLevel(this.player),
      playerCoins: this.progressionState.coins,
      hotbarSlots: buildHotbarHudView(this.player.inventory),
      selectedHotbarIndex: this.player.inventory.selectedSlotIndex,
      equippedWeaponName: equippedItem?.name ?? null,
      equippedWeaponCategory: equippedWeapon?.category ?? null,
      equippedAbilities: buildEquippedAbilitiesHudView(
        this.player.inventory,
        this.player.special,
        this.player.unarmed,
      ),
      building: buildingSnap,
      terraforming: terraformingSnap,
      workbench: workbenchSnap,
      deathBackpackModal,
      chestModal,
      starterQuest: starterQuestView,
      questDialogueModal,
      merchantModal,
      activeRespawnAnchor,
      rangedAim: {
        active: this.rangedAimCam.isActive(),
        isDrawing: this.player.bow.isDrawing,
        reticleX: 0.5,
        reticleY: 0.5,
        chargeRatio: this.player.bow.chargeRatio,
        comboStep: bowComboStep,
        comboStepKind: this.player.bow.isAttacking
          ? getActiveBowComboStep(this.player.bow).kind
          : this.player.bow.comboResetTimer > 0
            ? getBowComboStepByIndex(this.player.bow.nextComboStepIndex).kind
            : null,
        blocked: this.rangedAimBlocked,
        predictedScreenX: this.rangedPredictedScreenX,
        predictedScreenY: this.rangedPredictedScreenY,
        targetDistance: this.rangedTargetDistance,
      },
      inventoryOpen: this.inventoryOpen,
      inventoryVersion: this.player.inventory.version,
      inventory: buildInventoryHudSnapshot(this.player.inventory, nearbyStationTypes),
      activeZoneLabel,
      isDefending: this.player.isDefending,
      unarmedCounterReady: this.player.counterWindowTimer > 0,
      unarmedGuardBroken: this.player.guardBreakTimer > 0,
      unarmedPracticeHits: this.player.unarmed.practiceHits,
      comboStep,
      damageDealt: roundedDealt,
      damageTaken: roundedTaken,
      elapsedSeconds: roundedElapsed,
      damagePopups: projectedPopups,
      contextualInteractable: this.activeContextualInteractable
        ? {
            kind: this.activeContextualInteractable.kind,
            id: this.activeContextualInteractable.id,
            name: this.activeContextualInteractable.name,
            actionLabel: this.activeContextualInteractable.actionLabel,
            triggerKeyLabel: this.activeContextualInteractable.triggerKeyLabel,
          }
        : null,
      buildingCursorFree: this.buildingManager.active,
      aquatic: {
        inWater: waterSt.inWater,
        isSwimming: waterSt.isSwimming,
        isUnderwater: waterSt.isUnderwater,
        isRecoveringOxygen: waterSt.isRecoveringOxygen,
        waterType: waterSt.waterType,
        oxygen: roundedOxygen,
        maxOxygen: waterSt.maxOxygen,
        oxygenRatio: clamp(waterSt.oxygen / Math.max(1, waterSt.maxOxygen), 0, 1),
        depth: Number(waterSt.waterDepth.toFixed(1)),
        submersionDepth: Number(waterSt.submersionDepth.toFixed(1)),
        maxSafeDepth: waterSt.maxSafeDepth + waterSt.divingGearDepthBonus,
        pressureWarning: waterSt.pressureHazard,
        currentSpeed: Number(waterSt.currentSpeed.toFixed(1)),
      },
      deathBackpackCount: deathPackCount,
      persistenceWarning: this.persistenceWarningMsg,
      characterAppearance: this.player.appearance,
    });
  }

  private syncSceneFrame(
    elapsed: number,
    camPos: THREE.Vector3,
    focusX: number,
    focusZ: number,
    altitudeAboveTerrain: number,
    pin: { x: number; z: number; protectedRadiusChunks?: number } | null,
    splitAnchor: { x: number; y: number; z: number } | null,
  ): void {
    const cam = this.cameraController.camera;
    cam.updateMatrixWorld();
    const syncDt =
      this.lastSceneSyncTime > 0
        ? clamp(elapsed - this.lastSceneSyncTime, 0.001, 0.14)
        : 0.016;
    this.lastSceneSyncTime = elapsed;

    const camWater = this.world.sampleWaterAt(camPos.x, camPos.z, elapsed);
    const camInWaterCol = camWater.hasWater && camPos.y >= camWater.bedY - 2.0;
    const camSubmersion = camInWaterCol ? camWater.surfaceY - camPos.y : -1;
    const underwater = camInWaterCol && camSubmersion > 0.16;

    this.oceanMatHandle.setUnderwater(underwater);
    this.oceanMatHandle.update(elapsed);
    this.chunkStreamer.updateMaterialTime(elapsed);
    this.quadTerrain.updateMaterialTime(elapsed);

    // Derive horizontal velocity & camera forward direction for predictive streaming
    cam.getWorldDirection(this._camDirTmp);
    const isCharActive = Boolean(pin);
    const qualityCfg = this.atmosphere.getQualityConfig();
    if (isCharActive && this.characterSpawned) {
      this._motionHintReuse.vx = this.player.movement.vx;
      this._motionHintReuse.vz = this.player.movement.vz;
    } else if (Number.isFinite(this.prevCamPosX) && syncDt > 1e-4) {
      this._motionHintReuse.vx = clamp((camPos.x - this.prevCamPosX) / syncDt, -180, 180);
      this._motionHintReuse.vz = clamp((camPos.z - this.prevCamPosZ) / syncDt, -180, 180);
    } else {
      this._motionHintReuse.vx = 0;
      this._motionHintReuse.vz = 0;
    }
    this.prevCamPosX = camPos.x;
    this.prevCamPosZ = camPos.z;
    this._motionHintReuse.fwdX = this._camDirTmp.x;
    this._motionHintReuse.fwdZ = this._camDirTmp.z;
    this._motionHintReuse.lookaheadStrength = qualityCfg.lookaheadStrength;

    // Evaluate environmental lighting, shadows & fog matched to active streaming limits
    const geoSample = this.world.sampleAt(focusX, focusZ);
    const ecoSample = this.world.sampleEcosystemAt(focusX, focusZ);
    const focusWater = this.world.sampleWaterAt(focusX, focusZ, elapsed, geoSample.elevation);
    const waterProximity =
      geoSample.isOcean || focusWater.hasWater
        ? 1
        : clamp((geoSample.hydrologyPotential - 0.12) * 2.5, 0, 0.85);
    const focusY =
      isCharActive && this.characterSpawned
        ? this.player.movement.y + 1.0
        : camPos.y < geoSample.elevation - 2.0
          ? camPos.y
          : geoSample.elevation;
    const vegStreamRadius = this.vegetationStreamer.getEffectiveStreamRadius(
      this.isSoftwareGl,
      isCharActive,
    );
    const chunkStreamRadius = this.chunkStreamer.getEffectiveStreamRadius(this.isSoftwareGl);
    const atmoT0 = performance.now();
    const atmoDt =
      this.phase === 'paused' ? 0 : this.titleOrbitMode ? syncDt * 0.35 : syncDt;

    const ugRefY = isCharActive && this.characterSpawned ? this.player.movement.y : camPos.y;
    const undergroundFactor = clamp((geoSample.elevation - ugRefY - 3.5) / 14, 0, 1);

    const wbBlend = isCharActive ? clamp(this.workbenchSession.cameraBlend, 0, 1) : 0;

    const atmoIn = this._atmoInputReuse;
    atmoIn.elapsed = elapsed;
    atmoIn.camX = camPos.x;
    atmoIn.camY = camPos.y;
    atmoIn.camZ = camPos.z;
    atmoIn.focusX = focusX;
    atmoIn.focusY = focusY;
    atmoIn.focusZ = focusZ;
    atmoIn.altitudeAboveTerrain = altitudeAboveTerrain;
    atmoIn.terrainElevation = geoSample.elevation;
    atmoIn.ecosystem = ecoSample.primary;
    atmoIn.moisture = ecoSample.moisture;
    atmoIn.temperature = ecoSample.temperature;
    atmoIn.waterProximity = waterProximity;
    atmoIn.underwater = underwater;
    atmoIn.submersionDepth = camSubmersion;
    atmoIn.waterSample = camInWaterCol ? camWater : null;
    atmoIn.confinementScore = isCharActive ? this.cameraEnv.state.confinementScore : 0;
    atmoIn.fpBlend = isCharActive ? this.cameraEnv.state.fpBlend : 0;
    atmoIn.isRangedAim = isCharActive && this.rangedAimCam.isActive();
    atmoIn.isCharacterMode = isCharActive;
    atmoIn.effectiveVegetationRadius = vegStreamRadius;
    atmoIn.effectiveChunkRadius = chunkStreamRadius;
    atmoIn.undergroundFactor = undergroundFactor;
    atmoIn.workbenchBlend = wbBlend;

    const atmoOut = this.atmosphere.update(atmoIn, atmoDt);

    if (this.debugRenderStage !== null && this.debugRenderStage <= 3) {
      // Stages 1-3 isolate terrain & ambient light without directional sunlight
      this.scene.traverse((obj) => {
        if ((obj as THREE.DirectionalLight).isDirectionalLight) {
          (obj as THREE.DirectionalLight).intensity = 0;
        }
      });
    }

    this._terrainAtmoStateReuse.cameraPosition.copy(camPos);
    this._terrainAtmoStateReuse.sunDirection.copy(atmoOut.sunDirection);
    this._terrainAtmoStateReuse.sunColor.copy(atmoOut.sunColor);
    this._terrainAtmoStateReuse.indirectSkyColor.copy(atmoOut.hemiSkyColor);
    this._terrainAtmoStateReuse.indirectGroundColor.copy(atmoOut.hemiGroundColor);
    this._terrainAtmoStateReuse.groundMistColor.copy(atmoOut.groundMistColor);
    this._terrainAtmoStateReuse.groundMistIntensity =
      this.debugRenderStage !== null && this.debugRenderStage < 7
        ? 0
        : atmoOut.groundMistIntensity * qualityCfg.groundMistDensity;
    this._terrainAtmoStateReuse.groundMistMaxElevation = atmoOut.groundMistMaxElevation;
    this._terrainAtmoStateReuse.groundMistThickness = atmoOut.groundMistThickness;
    this._terrainAtmoStateReuse.indirectFillScale = lerp(
      qualityCfg.indirectFillScale * 0.34,
      qualityCfg.indirectFillScale * 0.56,
      undergroundFactor,
    );

    this.chunkStreamer.setAtmosphereState(this._terrainAtmoStateReuse);
    this.quadTerrain.setAtmosphereState(this._terrainAtmoStateReuse);

    this._waterAtmoStateReuse.cameraPosition.copy(camPos);
    this._waterAtmoStateReuse.sunDirection.copy(atmoOut.sunDirection);
    this._waterAtmoStateReuse.sunColor.copy(atmoOut.sunColor);
    this._waterAtmoStateReuse.skyColor.copy(atmoOut.skyColor);
    this._waterAtmoStateReuse.horizonColor.copy(atmoOut.horizonColor);
    this._waterAtmoStateReuse.reflectionQuality = qualityCfg.waterReflectionQuality;

    this.oceanMatHandle.setAtmosphereState(this._waterAtmoStateReuse);
    this.inlandWater.setAtmosphereState(this._waterAtmoStateReuse);

    this.groundMist.update(
      syncDt,
      elapsed,
      focusX,
      focusZ,
      camPos,
      altitudeAboveTerrain,
      atmoOut,
      this.debugRenderStage !== null && this.debugRenderStage < 7 ? 0 : qualityCfg.groundMistDensity,
    );
    this.sunShafts.update(
      syncDt,
      elapsed,
      focusX,
      focusZ,
      altitudeAboveTerrain,
      atmoOut,
      this.debugRenderStage !== null && this.debugRenderStage < 9 ? 0 : qualityCfg.sunRaysIntensity,
    );
    const baseHeroIntensity =
      this.player.special.isCharging || this.player.bow.isDrawing ? 1.55 : 0.72;
    const heroColor =
      undergroundFactor > 0.18
        ? 0xffc878
        : this.isRangedWeaponEquipped()
          ? 0xfbbf24
          : 0x38d8f8;
    const heroWbAtten = clamp(1 - wbBlend * 2.2, 0, 1);
    this.localLights.setHeroEmitter(
      this.characterSpawned &&
        (this.exploreMode === 'character' || camPos.y < 140) &&
        heroWbAtten > 0.01,
      this.player.movement.x,
      this.player.movement.visualY + 1.15,
      this.player.movement.z,
      heroColor,
      lerp(baseHeroIntensity, 2.25, undergroundFactor) * heroWbAtten,
      lerp(11, 22, undergroundFactor),
    );
    const curSetVer = this.settlementStreamer.getSettlementVersion();
    if (curSetVer !== this.syncedSettlementLightVersion) {
      this.syncedSettlementLightVersion = curSetVer;
      for (const id of this.syncedSettlementLightIds) {
        this.localLights.removeAnchorLight(id);
      }
      this.syncedSettlementLightIds.clear();
      this.settlementStreamer.collectWarmLightAnchors(this._settlementLightsReuse);
      for (let i = 0; i < this._settlementLightsReuse.length; i++) {
        const a = this._settlementLightsReuse[i];
        this.localLights.registerAnchorLight(a);
        this.syncedSettlementLightIds.add(a.id);
      }
    }
    this.localLights.update(
      syncDt,
      elapsed,
      focusX,
      focusY,
      focusZ,
      cam,
      altitudeAboveTerrain,
      atmoOut.dayFactor,
      this.debugRenderStage !== null && this.debugRenderStage <= 3 ? 0 : qualityCfg.maxLocalGpuLights,
    );
    this.postProcessing.update(atmoOut);
    const atmosphereMs = performance.now() - atmoT0;

    _projScreenMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMatrix);

    const cullT0 = performance.now();
    const isUnderground = ugRefY < geoSample.elevation - 2.0;
    const worldRevision =
      this.world.modifications.getTotalEditCount() * 131 +
      this.buildingManager.getStructureVersion() * 37 +
      this.settlementStreamer.getSettlementVersion() * 19 +
      this.chunkStreamer.stats.loadedChunks * 7 +
      this.vegetationStreamer.stats.loadedSuperChunks * 3;
    this.visibilitySystem.beginFrame(
      cam as THREE.PerspectiveCamera,
      worldRevision,
      isUnderground,
    );
    if (!this.visibilitySystem.isStaticVisibilityCacheValid()) {
      this.chunkStreamer.registerSolidSectionOccluders(
        this.visibilitySystem,
        camPos.x,
        camPos.y,
        camPos.z,
        110,
      );
      this.buildingManager.registerStructureOccluders(
        this.visibilitySystem,
        camPos.x,
        camPos.y,
        camPos.z,
        110,
      );
      this.settlementStreamer.registerOccluderProps(
        this.visibilitySystem,
        camPos.x,
        camPos.y,
        camPos.z,
        130,
      );
      if (!isUnderground && !underwater && altitudeAboveTerrain < 900) {
        this.registerTerrainRidgeOccluders(camPos);
      }
      this.visibilitySystem.finalizeHzb();
    }
    const hzbCpuMs = performance.now() - cullT0;

    const waterT0 = performance.now();
    let inlandPlayerArg: { x: number; y: number; z: number } | null = null;
    if (this.characterSpawned) {
      this._inlandPlayerPosReuse.x = this.player.movement.x;
      this._inlandPlayerPosReuse.y = this.player.movement.y;
      this._inlandPlayerPosReuse.z = this.player.movement.z;
      inlandPlayerArg = this._inlandPlayerPosReuse;
    }
    this.inlandWater.update(
      elapsed,
      syncDt,
      inlandPlayerArg,
      camPos,
      underwater,
      this.characterSpawned && this.player.movement.water.isSwimming,
      this.characterSpawned && this.player.movement.water.isUnderwater,
      this.characterSpawned ? this.player.movement.speed : 0,
      this.characterSpawned ? this.player.movement.water.waterSurfaceY : SEA_LEVEL,
      _frustum,
      this.visibilitySystem,
    );
    const waterMs = performance.now() - waterT0;

    const terrainT0 = performance.now();
    this.chunkStreamer.update(
      focusX,
      focusZ,
      altitudeAboveTerrain,
      _frustum,
      this.isSoftwareGl,
      pin,
      this._motionHintReuse,
      ugRefY,
      this.visibilitySystem,
    );
    this.quadTerrain.update(
      cam,
      _frustum,
      this.isSoftwareGl,
      splitAnchor,
      this._motionHintReuse,
      this.activeLodDistanceScale,
      this.visibilitySystem,
    );
    const terrainMs = performance.now() - terrainT0;

    const vegT0 = performance.now();
    this.vegetationStreamer.update(
      elapsed,
      focusX,
      focusZ,
      altitudeAboveTerrain,
      _frustum,
      this.isSoftwareGl,
      isCharActive,
      this._motionHintReuse,
      this.visibilitySystem,
    );
    this.settlementStreamer.update(
      focusX,
      focusZ,
      altitudeAboveTerrain,
      _frustum,
      this.isSoftwareGl,
      isCharActive,
      this.visibilitySystem,
    );
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.syncStreamingAround(this.buildingManager, focusX, focusZ, 320, 400);
      this.deathBackpackRenderer.sync(this.deathBackpackStore.getPacks(), elapsed);
      this.starterProgressionRenderer.sync(
        this.progressionPlacements,
        this.progressionState.quest.status,
        elapsed,
        this.characterSpawned
          ? { x: this.player.movement.x, z: this.player.movement.z }
          : null,
      );
    } else {
      this.deathBackpackRenderer.sync([], elapsed);
      this.starterProgressionRenderer.sync(null, 'not_started', elapsed, null);
    }
    const bCullT0 = performance.now();
    this.buildingManager.updateVisibility(
      _frustum,
      this.visibilitySystem,
      focusX,
      focusZ,
      380,
    );
    this.visibilitySystem.addCpuTimeMs(hzbCpuMs + (performance.now() - bCullT0));
    this.syncSettlementDataset();
    const vegetationMs = performance.now() - vegT0;

    if (!this.titleOrbitMode && this.phase === 'playing') {
      this.world.getCivilizations().stepHybridSimulation(syncDt, focusX, focusZ);
    }

    const faunaT0 = performance.now();
    if (!this.titleOrbitMode && (this.exploreMode === 'aerial' || this.phase !== 'playing')) {
      const aerialDt = this.lastFaunaAerialElapsed > 0 ? clamp(elapsed - this.lastFaunaAerialElapsed, 0.001, 0.08) : 0.016;
      this.lastFaunaAerialElapsed = elapsed;
      if (altitudeAboveTerrain <= 340 || camPos.y <= 340) {
        this.faunaManager.step(
          aerialDt,
          focusX,
          focusZ,
          this._aerialFaunaPlayerStub,
          elapsed,
          undefined,
          this.isSoftwareGl,
          this.atmosphere.getTimeOfDay(),
        );
      }
    }
    this.faunaRenderer.update(
      this.faunaManager,
      camPos,
      _frustum,
      elapsed,
      this.isSoftwareGl,
      qualityCfg.faunaShadowRadius,
      this.visibilitySystem,
    );
    const faunaMs = performance.now() - faunaT0 + this._stepFaunaCpuMs;

    const chunkGenMs = this.chunkStreamer.stats.lastChunkGenMs ?? 0;
    const meshBuildMs =
      (this.chunkStreamer.stats.lastMeshBuildMs ?? 0) + (this.quadTerrain.stats.lastBuildMs ?? 0);

    this._timingsEma.atmosphereMs = this._timingsEma.atmosphereMs * 0.85 + atmosphereMs * 0.15;
    this._timingsEma.waterMs = this._timingsEma.waterMs * 0.85 + waterMs * 0.15;
    this._timingsEma.terrainMs = this._timingsEma.terrainMs * 0.85 + terrainMs * 0.15;
    this._timingsEma.chunkGenMs = this._timingsEma.chunkGenMs * 0.85 + chunkGenMs * 0.15;
    this._timingsEma.meshBuildMs = this._timingsEma.meshBuildMs * 0.85 + meshBuildMs * 0.15;
    this._timingsEma.vegetationMs = this._timingsEma.vegetationMs * 0.85 + vegetationMs * 0.15;
    this._timingsEma.faunaMs = this._timingsEma.faunaMs * 0.85 + faunaMs * 0.15;
  }

  private registerTerrainRidgeOccluders(camPos: THREE.Vector3): void {
    const fLen = Math.hypot(this._camDirTmp.x, this._camDirTmp.z);
    if (fLen < 1e-3) return;
    const fx = this._camDirTmp.x / fLen;
    const fz = this._camDirTmp.z / fLen;
    const rx = -fz;
    const rz = fx;
    const rings = [28, 48, 74, 108, 152, 206, 274, 355];

    for (let rIdx = 0; rIdx < rings.length; rIdx++) {
      const dist = rings[rIdx];
      const halfSpan = Math.min(34, Math.max(6, dist * 0.125));
      const latStep = halfSpan * 1.55;
      const sampleR = halfSpan * 0.72;
      const boxHalf = halfSpan * 0.66;
      const heightMargin = 2.6 + dist * 0.015;

      for (let col = -3; col <= 3; col++) {
        const lat = col * latStep;
        const sx = camPos.x + fx * dist + rx * lat;
        const sz = camPos.z + fz * dist + rz * lat;
        if (this.chunkStreamer.hasCaveOpeningOrEditNear(sx, sz)) continue;

        const hC = this.world.getElevationAt(sx, sz);
        const h1 = this.world.getElevationAt(sx - sampleR, sz - sampleR);
        const h2 = this.world.getElevationAt(sx + sampleR, sz - sampleR);
        const h3 = this.world.getElevationAt(sx - sampleR, sz + sampleR);
        const h4 = this.world.getElevationAt(sx + sampleR, sz + sampleR);
        const minElev = Math.min(hC, h1, h2, h3, h4);
        const topY = minElev - heightMargin;
        const botY = minElev - 72;
        if (topY <= botY + 4) continue;

        this.visibilitySystem.rasterizeOccluderBoxFaces(
          sx - boxHalf,
          botY,
          sz - boxHalf,
          sx + boxHalf,
          topY,
          sz + boxHalf,
        );
      }
    }
  }

  private pollGpuTimerQuery(): void {
    const gl = this.gpuTimerGl;
    const ext = this.gpuTimerExt;
    if (!gl || !ext || this.gpuTimerPending.length === 0) return;
    while (this.gpuTimerPending.length > 0) {
      const q = this.gpuTimerPending[0];
      const available = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      if (!available) break;
      this.gpuTimerPending.shift();
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      if (!disjoint) {
        const ns = Number(gl.getQueryParameter(q, gl.QUERY_RESULT) || 0);
        const ms = ns * 1e-6;
        if (Number.isFinite(ms) && ms > 0) {
          this.gpuMsEma = this.gpuMsEma === null ? ms : this.gpuMsEma * 0.85 + ms * 0.15;
        }
      }
      this.gpuTimerQueries.push(q);
    }
  }

  private beginGpuTimerQuery(): void {
    const gl = this.gpuTimerGl;
    const ext = this.gpuTimerExt;
    if (!gl || !ext || this.gpuActiveQuery || this.gpuTimerPending.length >= 3) return;
    const q = this.gpuTimerQueries.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.gpuActiveQuery = q;
  }

  private endGpuTimerQuery(): void {
    const gl = this.gpuTimerGl;
    const ext = this.gpuTimerExt;
    if (!gl || !ext || !this.gpuActiveQuery) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    this.gpuTimerPending.push(this.gpuActiveQuery);
    this.gpuActiveQuery = null;
  }

  private resolvePlayerCombatAgainstFauna(): void {
    const swingKey =
      this.player.sword.isAttacking && this.player.sword.phase === 'active'
        ? `melee:${this.player.sword.isAerialAttack ? 'air' : this.player.sword.isCounterAttack ? 'cnt' : this.player.sword.currentStepIndex}:${Math.round(this.player.sword.swingYaw * 100)}`
        : this.player.special.isExecuting &&
            this.player.special.phase === 'active' &&
            (this.player.special.weaponSet === 'sword' || this.player.special.weaponSet === 'unarmed')
          ? `spec:${this.player.special.weaponSet}:${this.player.special.activeKey}`
          : '';

    if (swingKey !== this.lastFaunaSwingKey) {
      this.faunaHitThisSwing.clear();
      this.lastFaunaSwingKey = swingKey;
    }

    if (swingKey !== '') {
      const nearby = this.faunaManager.getActorsInRadius(
        this.player.movement.x,
        this.player.movement.z,
        4.2,
        this.reusableNearbyFauna,
      );
      const yaw = this.player.sword.isAttacking ? this.player.sword.swingYaw : this.player.special.swingYaw;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const combatWeapon = getEffectiveCombatWeaponDefinition(this.player.inventory);
      const isUnarmed = !combatWeapon || combatWeapon.id === 'unarmed_fists';
      const activeMeleeStep = this.player.sword.isAttacking
        ? getActiveComboStep(this.player.sword, combatWeapon?.meleeCombo ?? SWORD_COMBO_STEPS)
        : null;
      const activeSpecialSpec =
        !activeMeleeStep && this.player.special.isExecuting
          ? getActiveSpecialSpec(this.player.special)
          : null;
      const scaledSpecial =
        activeSpecialSpec && this.player.special.activeKey
          ? computeScaledChargeValues(
              this.player.special.weaponSet,
              this.player.special.activeKey,
              this.player.special.releaseChargeRatio,
              this.player.special.activeUnarmedSpec,
            )
          : null;
      const equipStats = computeEquippedStatSummary(this.player.inventory);
      const maxHitDist = activeMeleeStep
        ? activeMeleeStep.range
        : activeSpecialSpec && scaledSpecial
          ? activeSpecialSpec.range * scaledSpecial.rangeScale
          : 2.85;
      const isWideSpin =
        this.player.special.activeKey === 'x' ||
        this.player.special.activeUnarmedSpec?.animationStyle === 'spinning_kick';

      for (let i = 0; i < nearby.length; i++) {
        const actor = nearby[i];
        if (!actor.alive || this.faunaHitThisSwing.has(actor.id)) continue;
        const dx = actor.x - this.player.movement.x;
        const dz = actor.z - this.player.movement.z;
        const dist = Math.hypot(dx, dz);
        const sp = FAUNA_CATALOG[actor.speciesId];
        if (dist > maxHitDist + sp.radius) continue;
        const dot = dist > 0.05 ? (dx * fwdX + dz * fwdZ) / dist : 1;
        if (dot < 0.12 && !isWideSpin) continue;
        if (Math.abs(actor.y - this.player.movement.y) > 3.2) continue;

        const unarmedArmorPenalty =
          actor.speciesId === 'ember_golem'
            ? 0.45
            : actor.speciesId === 'highland_aurochs'
              ? 0.35
              : 0;
        const dmgRes = calculateCombatDamage(
          {
            baseDamage: activeSpecialSpec && scaledSpecial
              ? Math.round(activeSpecialSpec.damage * scaledSpecial.damageScale)
              : combatWeapon?.baseDamage ?? COMBAT_BALANCE.weapons.unarmed.baseDamage,
            attackMultiplier: activeMeleeStep
              ? activeMeleeStep.damageMultiplier ?? 1.0
              : isUnarmed
                ? 1.0
                : 1.35,
            attackKind: activeMeleeStep?.attackKind ?? 'special',
            critChance: combatWeapon?.critChance ?? COMBAT_BALANCE.weapons.unarmed.critChance,
            critMultiplier:
              combatWeapon?.critMultiplier ?? COMBAT_BALANCE.weapons.unarmed.critMultiplier,
            poiseDamage: activeMeleeStep?.poiseDamage ?? activeSpecialSpec?.poiseDamage ?? 24,
            knockback: activeMeleeStep?.knockback ?? activeSpecialSpec?.knockback ?? 4,
            attackerPos: { x: this.player.movement.x, z: this.player.movement.z },
            modifiers: {
              flatDamageBonus: equipStats.attackBonus,
              critChanceBonus: equipStats.critChanceBonus,
            },
            isUnarmed,
          },
          { armorMitigation: 0, knockbackResistance: 0, unarmedArmorPenalty },
        );

        this.faunaHitThisSwing.add(actor.id);
        const res = this.faunaManager.damageActor(
          actor.id,
          dmgRes.finalDamage,
          this.player.movement.x,
          this.player.movement.z,
        );
        if (res.hit) {
          this.damageDealt += res.appliedDamage;
          if (isUnarmed) {
            const heavyHit =
              res.killed ||
              activeMeleeStep?.attackKind === 'heavy' ||
              Boolean(activeSpecialSpec);
            this.sound.playUnarmedImpact(heavyHit, dmgRes.isCritical);
            const unlocks = recordUnarmedPracticeHit(this.player.unarmed, 1);
            if (unlocks.length > 0) {
              this.buildingManager.setStatusBanner(unlocks[0].message, 3.4);
              this.sound.playCounterParry();
            }
          } else {
            this.sound.playSwordImpact(res.killed, dmgRes.isCritical);
          }
          this.animController.spawnBurst(actor.x, actor.y + sp.height * 0.5, actor.z, 9, 0xf59e0b, 3.2);
          this.localLights.emitTransientLight(
            actor.x,
            actor.y + sp.height * 0.5,
            actor.z,
            0xfbbf24,
            2.4,
            9,
            0.22,
          );
          this.activeDamagePopups.push({
            id: this.nextPopupId++,
            worldX: actor.x,
            worldY: actor.y + sp.height + 0.35,
            worldZ: actor.z,
            amount: res.appliedDamage,
            isCritical: dmgRes.isCritical,
            isHeavy: res.killed || activeMeleeStep?.attackKind === 'heavy',
            isPlayerHurt: false,
            isBlocked: false,
            age: 0,
            duration: 0.9,
          });
          if (res.killed && !this.isFreeBuildMode()) {
            this.spawnFaunaKillLoot(actor.speciesId, actor.x, actor.y, actor.z);
          }
        }
      }
    }

    // Check active player projectiles (arrows) against nearby fauna
    const projs = this.projectileWorld.projectiles;
    if (projs.length > 0) {
      const nearby = this.faunaManager.getActorsInRadius(
        this.player.movement.x,
        this.player.movement.z,
        84,
        this.reusableNearbyFauna,
      );
      if (nearby.length > 0) {
        for (let p = 0; p < projs.length; p++) {
          const proj = projs[p];
          if (!proj.active || proj.owner !== 'player') continue;
          for (let i = 0; i < nearby.length; i++) {
            const actor = nearby[i];
            if (!actor.alive || proj.hitTargetIds.has(actor.id)) continue;
            const sp = FAUNA_CATALOG[actor.speciesId];
            const hitR = sp.radius + proj.radius + 0.35;
            const cy = actor.y + (actor.domain === 'aquatic' ? 0 : sp.height * 0.5);
            const dx = proj.x - actor.x;
            const dy = proj.y - cy;
            const dz = proj.z - actor.z;
            if (dx * dx + dy * dy + dz * dz <= hitR * hitR) {
              proj.hitTargetIds.add(actor.id);
              const dmg = Math.max(12, Math.round(proj.damage.baseDamage * proj.damage.attackMultiplier));
              const res = this.faunaManager.damageActor(actor.id, dmg, proj.prevX, proj.prevZ);
              if (res.hit) {
                this.damageDealt += res.appliedDamage;
                this.sound.playArrowImpact(true);
                this.animController.spawnBurst(actor.x, cy, actor.z, 8, 0xfbbf24, 3.0);
                this.activeDamagePopups.push({
                  id: this.nextPopupId++,
                  worldX: actor.x,
                  worldY: cy + 0.55,
                  worldZ: actor.z,
                  amount: res.appliedDamage,
                  isCritical: Boolean(proj.damage.forceCrit),
                  isHeavy: res.killed,
                  isPlayerHurt: false,
                  isBlocked: false,
                  age: 0,
                  duration: 0.9,
                });
                if (res.killed && !this.isFreeBuildMode()) {
                  this.spawnFaunaKillLoot(actor.speciesId, actor.x, actor.y, actor.z);
                }
              }
              if (proj.pierceRemaining > 0) {
                proj.pierceRemaining--;
              } else {
                proj.active = false;
              }
              break;
            }
          }
        }
      }
    }
  }

  private getWorldSeedNumber(): number {
    const s = this.world.config.seed;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  private getCombinedOutcrops(): MineralOutcropNode[] {
    if (this.biomeOutcrops.length === 0) return this.starterOutcrops;
    if (this.starterOutcrops.length === 0) return this.biomeOutcrops;
    return [...this.starterOutcrops, ...this.biomeOutcrops];
  }

  private refreshBiomeOutcropsIfNeeded(px: number, pz: number, force = false): void {
    if (this.isFreeBuildMode()) return;
    if (
      !force &&
      Number.isFinite(this.lastOutcropSyncX) &&
      Math.hypot(px - this.lastOutcropSyncX, pz - this.lastOutcropSyncZ) < 32
    ) {
      return;
    }
    this.lastOutcropSyncX = px;
    this.lastOutcropSyncZ = pz;
    const raw = buildBiomeMineralOutcropsForRegion(
      px,
      pz,
      112,
      (x, z) => this.walkableHeightAt(x, z, this.world.getElevationAt(x, z) + 4),
      (x, z) => ({
        ecosystem: this.world.sampleEcosystemAt(x, z),
        volcanicActivity: this.world.sampleAt(x, z).volcanicActivity,
      }),
      this.getWorldSeedNumber(),
      this.removedStarterOutcropIds,
    );
    const refY = this.player?.movement?.y ?? 2;
    this.biomeOutcrops = raw.filter((node) => {
      for (let i = 0; i < this.workbenchStations.length; i++) {
        const wb = this.workbenchStations[i];
        if (Math.hypot(node.x - wb.x, node.z - wb.z) < 2.8) {
          return false;
        }
      }
      const nearObs: ObstacleShape[] = [];
      this.settlementStreamer.collectObstaclesNear(node.x, node.z, node.radius + 1.5, refY, 2.5, nearObs);
      return nearObs.length === 0;
    });
  }

  private spawnFaunaKillLoot(
    speciesId: FaunaActor['speciesId'],
    x: number,
    y: number,
    z: number,
  ): void {
    const equipped = getEquippedItem(this.player.inventory);
    const hasKnife =
      equipped?.kind === 'knife' || countItemInInventory(this.player.inventory, 'foraging_knife') > 0;
    const drops = resolveFaunaKillDrops(speciesId, x, z, hasKnife);
    const isAquaticSpecies =
      speciesId === 'river_trout' ||
      speciesId === 'coral_reef_fish' ||
      speciesId === 'reef_shark' ||
      speciesId === 'abyssal_leviathan_ray';
    const waterSample = isAquaticSpecies
      ? this.world.sampleWaterAt(x, z, this.clock.elapsedTime)
      : null;
    const buoyantWaterY =
      waterSample && waterSample.hasWater ? waterSample.surfaceY : undefined;
    const spawnY =
      buoyantWaterY !== undefined
        ? Math.max(y + 0.35, buoyantWaterY - 0.1)
        : Math.max(y + 0.45, this.walkableHeightAt(x, z, y + 3) + 0.35);

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      this.worldDropManager.spawnDrop(
        d.itemId,
        d.quantity,
        x,
        spawnY,
        z,
        (i * 1.9) % (Math.PI * 2),
        1.8,
        buoyantWaterY,
      );
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        const restMs = !this.isSoftwareGl && this.renderer.shadowMap.enabled ? 220 : 80;
        this.frameId = window.setTimeout(cb, restMs);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private emitSnapshot(force: boolean): void {
    if (!force && this.titleOrbitMode) return;
    this.lastSnapshotTime = performance.now();

    const cam = this.cameraController.camera;
    const refPos =
      this.exploreMode === 'character' && this.characterSpawned
        ? { x: this.player.movement.x, z: this.player.movement.z }
        : { x: cam.position.x, z: cam.position.z };

    const sample = this.world.sampleAt(refPos.x, refPos.z);
    const eco = this.world.sampleEcosystemAt(refPos.x, refPos.z);
    const activeCont =
      sample.continentIndex >= 0
        ? this.world.getContinents()[sample.continentIndex]?.name ?? null
        : null;

    const yawDeg =
      this.exploreMode === 'character'
        ? this.rangedAimCam.isActive()
          ? this.rangedAimCam.getYawDeg()
          : this.isoCamera.getAzimuthDeg()
        : this.cameraController.getYawDeg();
    const pitchDeg =
      this.exploreMode === 'character'
        ? this.rangedAimCam.isActive()
          ? this.rangedAimCam.getPitchDeg()
          : -this.isoCamera.getElevationDeg()
        : this.cameraController.getPitchDeg();

    const isTransitioning =
      (this.exploreMode === 'character' && this.modeBlend < 0.999) ||
      (this.exploreMode === 'aerial' && this.modeBlend > 0.001);

    const camWaterSnap = this.world.sampleWaterAt(cam.position.x, cam.position.z, this.clock.elapsedTime);
    const camIsUnderwater =
      camWaterSnap.hasWater &&
      cam.position.y >= camWaterSnap.bedY - 2.0 &&
      cam.position.y < camWaterSnap.surfaceY - 0.16;

    this.chunkStreamer.getRenderedCounts(this._renderedCountsReuse);
    const memPerf = performance as unknown as { memory?: { usedJSHeapSize?: number } };
    const jsHeapMb =
      typeof memPerf.memory?.usedJSHeapSize === 'number'
        ? Number((memPerf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1))
        : null;

    this.onSnapshot({
      seed: this.world.getSeed(),
      exploreMode: this.exploreMode,
      isModeTransitioning: isTransitioning,
      pointerLocked: this.pointerLocked,
      cameraX: Math.round(cam.position.x),
      cameraY: Math.round(cam.position.y),
      cameraZ: Math.round(cam.position.z),
      yawDeg: Math.round(yawDeg),
      pitchDeg: Math.round(pitchDeg),
      isUnderwater: camIsUnderwater,
      terrainElevationBelow: Math.round(sample.elevation),
      activeContinentName: activeCont,
      activeLandform: sample.landform,
      activeEcosystem: eco.primary,
      activeEcosystemLabel: camWaterSnap.hasWater
        ? WATER_BODY_LABELS[camWaterSnap.waterType] || 'Oceano'
        : sample.isOcean
          ? 'Oceano Aberto'
          : ECOSYSTEM_LABELS[eco.primary],
      playerX: this.characterSpawned ? Number(this.player.movement.x.toFixed(1)) : null,
      playerY: this.characterSpawned ? Number(this.player.movement.y.toFixed(1)) : null,
      playerZ: this.characterSpawned ? Number(this.player.movement.z.toFixed(1)) : null,
      playerSpeed: this.characterSpawned ? Number(this.player.movement.speed.toFixed(1)) : 0,
      playerAnimState: this.characterSpawned ? this.resolveSimpleAnimState() : null,
      playerIsGrounded: this.characterSpawned ? this.player.movement.isGrounded : false,
      continents: this.world.getContinents().map((c) => ({
        id: c.id,
        index: c.index,
        name: c.name,
        archetype: c.archetype,
        centerX: Math.round(c.centerX),
        centerZ: Math.round(c.centerZ),
        baseScale: c.baseScale,
      })),
      civilizationTeleports: this.getLiveCivilizationTeleports(),
      chunkStats: { ...this.chunkStreamer.stats },
      quadStats: { ...this.quadTerrain.stats },
      vegetationStats: { ...this.vegetationStreamer.stats },
      faunaStats: { ...this.faunaManager.stats },
      faunaRenderStats: {
        ...this.faunaRenderer.stats,
        missingMfsSpecies: [...this.faunaRenderer.stats.missingMfsSpecies],
      },
      fps: Math.round(this.fpsAvg),
      timeOfDay: this.atmosphere.getTimeOfDay(),
      atmospherePreset: this.atmosphere.getQualityConfig().preset,
      autoQualityEnabled: this.qualityController.isAutoEnabled(),
      diagnosticsVisible: this.diagnosticsVisible,
      faunaDevOpen: this.faunaDevOpen,
      faunaDebugOverlay: this.faunaRenderer.isDebugOverlayEnabled(),
      recoveryMode: this.isVisualRecoveryMode(),
      recoveryFallbackReason: this.postProcessing.stats.recoveryFallbackReason,
      debugRenderStage: this.debugRenderStage,
      mapOpen: this.mapOpen,
      mapStats: this.mapSystem.getStats(),
      mapTelemetry: this.mapSystem.sampleTelemetryAt(
        this.exploreMode === 'character' && this.characterSpawned
          ? this.player.movement.x
          : cam.position.x,
        this.exploreMode === 'character' && this.characterSpawned
          ? this.player.movement.y
          : cam.position.y,
        this.exploreMode === 'character' && this.characterSpawned
          ? this.player.movement.z
          : cam.position.z,
        yawDeg,
      ),
      mapMarkers: this.mapSystem.getMarkers(),
      starterQuest: this.buildStarterQuestHudView(),
      questMarkers: this.buildWorldQuestMarkers(),
      perf: {
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
        jsHeapMb,
        renderedVoxelChunks: this._renderedCountsReuse.chunks,
        renderedVoxelSections: this._renderedCountsReuse.sections,
        renderedBuildings: this.buildingManager.renderStats.renderedPieces,
        occlusion: { ...this.visibilitySystem.metrics },
        timings: {
          frameMs: Number(this._timingsEma.frameMs.toFixed(1)),
          cpuUpdateMs: Number(this._timingsEma.cpuUpdateMs.toFixed(2)),
          cullingCpuMs: Number((this._timingsEma.cullingCpuMs ?? 0).toFixed(2)),
          terrainMs: Number(this._timingsEma.terrainMs.toFixed(2)),
          chunkGenMs: Number(this._timingsEma.chunkGenMs.toFixed(2)),
          meshBuildMs: Number(this._timingsEma.meshBuildMs.toFixed(2)),
          vegetationMs: Number(this._timingsEma.vegetationMs.toFixed(2)),
          faunaMs: Number(this._timingsEma.faunaMs.toFixed(2)),
          waterMs: Number(this._timingsEma.waterMs.toFixed(2)),
          atmosphereMs: Number(this._timingsEma.atmosphereMs.toFixed(2)),
          renderMs: Number(this._timingsEma.renderMs.toFixed(2)),
          gpuMs: this._timingsEma.gpuMs ?? null,
        },
      },
    });
  }

  private handleOpenWorldPlayerDeath(): void {
    if (this.deathHandledForCurrentLife) return;
    this.deathHandledForCurrentLife = true;

    if (this.workbenchSession.active) {
      this.workbenchExit(true);
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.mapOpen = false;
    this.input.setMapOpen(false);
    this.exitRangedAimMode(false);
    this.buildingManager.exitBuildMode();
    cancelActiveWeaponActions(this.player, true);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.input.setChargingSpecialActive(false);

    if (!this.isFreeBuildMode()) {
      const safePackPos = resolveSafeDeathBackpackPosition(
        {
          x: this.player.movement.x,
          y: this.player.movement.y,
          z: this.player.movement.z,
        },
        (x, z, refY) => this.walkableHeightAt(x, z, refY),
        (x, z) => {
          const geo = this.world.sampleAt(x, z);
          const w = this.world.sampleWaterAt(x, z, this.clock.elapsedTime, geo.elevation);
          return {
            hasWater: w.hasWater,
            surfaceY: w.surfaceY,
            bedY: w.bedY,
          };
        },
      );
      this.deathBackpackStore.createFromPlayerDeath(this.player.inventory, safePackPos);
      syncPlayerEquipmentStats(this.player);
      this.syncBuildingMaterialPoolFromInventory();
      applyArmorVisualState(
        this.heroRig,
        buildCharacterArmorVisualState(this.player.inventory),
        this.isRangedWeaponEquipped(),
      );
    }

    this.player.alive = false;
    this.player.hp = 0;
    this.player.state = 'death';
    this.saveWorldPlayerPersistence(true, true);

    this.phase = 'gameover';
    this.input.setPhaseState(false, false);
    this.syncBuildingInputState();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
    this.emitSnapshot(true);
  }

  private saveWorldPlayerPersistence(force = false, allowDead = false): void {
    if (!this.characterSpawned) return;
    if (!this.player.alive && !allowDead) return;
    if (this.initialInspectCave || this.initialInspectCity) return;
    const now = performance.now();
    if (!force && now - this.lastPlayerSaveTime < 1000) return;
    this.lastPlayerSaveTime = now;

    const saveRes = saveWorldPlayerStateWithResult(
      this.world.getSeed(),
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
        yaw: this.player.movement.yaw,
        cameraAzimuthDeg: this.isoCamera.getAzimuthDeg(),
        hp: this.player.alive ? this.player.hp : 0,
        maxHp: this.player.maxHp,
        alive: this.player.alive,
        deathPosition: !this.player.alive
          ? {
              x: this.player.movement.x,
              y: this.player.movement.y,
              z: this.player.movement.z,
            }
          : null,
        hotbarIndex: clampOfficialHotbarIndex(this.player.inventory.selectedSlotIndex),
        inventory: serializePlayerInventory(this.player.inventory),
        respawnAnchor: this.activeRespawnAnchor,
        coins: this.progressionState.coins,
        starterQuest: this.progressionState.quest,
        unarmedProgression: serializeUnarmedProgression(this.player.unarmed),
        appearance: this.player.appearance,
      },
      undefined,
      this.isFreeBuildMode() ? FREE_BUILD_PLAYER_STORAGE_PREFIX : undefined,
    );

    if (!saveRes.ok && saveRes.errorMessage) {
      this.persistenceWarningMsg = saveRes.errorMessage;
    } else if (saveRes.ok) {
      this.persistenceWarningMsg = null;
    }
  }

  private hydrateWorldPersistence(): void {
    const saved = this.world.modifications.loadFromStorage(
      this.world.getSeed(),
      undefined,
      this.isFreeBuildMode() ? FREE_BUILD_MOD_STORAGE_PREFIX : undefined,
    );
    if (saved?.removedVegetationIds && saved.removedVegetationIds.length > 0) {
      this.world.vegetationModifications.importRemovedIds(saved.removedVegetationIds);
    }
    this.levelTargetY = typeof saved?.levelTargetY === 'number' ? saved.levelTargetY : null;
    this.recipeDiscoveryState = loadRecipeDiscoveryState(
      this.world.getSeed(),
      this.environmentConfig.infiniteBuildingResources ? 'all' : 'initial',
    );
  }

  private scheduleTerraformingPersistence(): void {
    this.terraformingSaveTimer = 0.22;
  }

  private flushTerraformingPersistence(): void {
    this.terraformingSaveTimer = 0;
    const removedVeg = this.world.vegetationModifications.exportRemovedIds();
    if (
      this.world.modifications.hasEdits() ||
      this.world.modifications.isDirty() ||
      removedVeg.length > 0 ||
      this.levelTargetY !== null
    ) {
      this.world.modifications.saveToStorage(
        this.world.getSeed(),
        removedVeg,
        this.levelTargetY,
        undefined,
        this.isFreeBuildMode() ? FREE_BUILD_MOD_STORAGE_PREFIX : undefined,
      );
    }
  }

  private setTerraformingStatus(msg: string, duration = 2.8): void {
    this.terraformingStatusMsg = msg;
    this.terraformingStatusTimer = duration;
  }

  private isVoxelProtectedByBuilding(ix: number, iy: number, iz: number): boolean {
    const vx = ix + 0.5;
    const vy = iy + 0.5;
    const vz = iz + 0.5;
    const structures = this.buildingManager.structures;
    for (let i = 0; i < structures.length; i++) {
      const s = structures[i];
      const def = BUILDING_PIECES[s.pieceId];
      if (!def) continue;
      const dx = vx - s.position.x;
      const dz = vz - s.position.z;
      const c = Math.cos(s.yaw);
      const sz = Math.sin(s.yaw);
      const localX = dx * c - dz * sz;
      const localZ = dx * sz + dz * c;
      const halfW = def.dimensions.width * 0.5 + 0.35;
      const halfD = def.dimensions.depth * 0.5 + 0.35;
      if (Math.abs(localX) > halfW || Math.abs(localZ) > halfD) continue;
      const minY = s.position.y - 1.15;
      const maxY = s.position.y + def.dimensions.height + 0.35;
      if (vy >= minY && vy <= maxY) {
        return true;
      }
    }
    return false;
  }

  private createFillInventoryAccess(): LevelingFillInventoryAccess {
    return {
      countAvailable: (itemId: string) => countItemInInventory(this.player.inventory, itemId),
      consume: (itemId: string, quantity: number) =>
        consumeItemFromInventory(this.player.inventory, itemId, quantity),
      addOrDrop: (itemId: string, quantity: number, dropX: number, dropY: number, dropZ: number) => {
        const res = addItemToBackpack(this.player.inventory, itemId, quantity);
        if (res.leftover > 0) {
          this.worldDropManager.spawnDrop(itemId, res.leftover, dropX, dropY, dropZ);
        }
      },
    };
  }

  private resolveTerraformingAim(): void {
    if (
      this.exploreMode !== 'character' ||
      this.phase !== 'playing' ||
      this.inventoryOpen ||
      this.mapOpen ||
      this.buildingManager.active ||
      this.workbenchSession.active
    ) {
      this.activeToolAim = null;
      this.activeTreeAim = null;
      this.activeRockPropAim = null;
      this.activeOutcropAim = null;
      this.activeForageAim = null;
      return;
    }

    const activeItem = getEquippedItem(this.player.inventory);
    if (!activeItem || !isTerraformingToolEquipped(this.player.inventory)) {
      this.activeToolAim = null;
      this.activeTreeAim = null;
      this.activeRockPropAim = null;
      this.activeOutcropAim = null;
      this.activeForageAim = null;
      return;
    }

    const cam = this.isoCamera.camera;
    cam.updateMatrixWorld();
    _raycaster.setFromCamera(_centerNdc, cam);
    const ray = _raycaster.ray;

    if (activeItem.kind === 'axe') {
      this.activeToolAim = null;
      this.activeRockPropAim = null;
      this.activeOutcropAim = null;
      this.activeForageAim = null;
      const axeReach = getTreeAxeSpec(activeItem.id).reach;
      const voxelHit = raycastVoxelCollider(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        30,
        this.chunkStreamer,
      );
      const maxRayDist = voxelHit ? Math.min(30, voxelHit.distance + 0.25) : 30;
      const treeHit = this.vegetationStreamer.raycastTree(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        maxRayDist,
      );
      if (treeHit) {
        const distToPlayer = Math.hypot(
          treeHit.hitPoint.x - this.player.movement.x,
          treeHit.hitPoint.y - (this.player.movement.y + 1.05),
          treeHit.hitPoint.z - this.player.movement.z,
        );
        if (distToPlayer <= axeReach + 0.95) {
          this.activeTreeAim = treeHit;
          return;
        }
      }
      this.activeTreeAim = null;
      const forageHit = this.vegetationStreamer.raycastForageableFlora(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        maxRayDist,
      );
      if (
        forageHit &&
        (forageHit.rec.speciesId === 'fallen_log' ||
          forageHit.rec.speciesId === 'exposed_roots' ||
          forageHit.rec.speciesId === 'mangrove_root')
      ) {
        const distToPlayer = Math.hypot(
          forageHit.hitPoint.x - this.player.movement.x,
          forageHit.hitPoint.y - (this.player.movement.y + 1.05),
          forageHit.hitPoint.z - this.player.movement.z,
        );
        if (distToPlayer <= axeReach + 0.85) {
          this.activeForageAim = forageHit;
        }
      }
      return;
    }

    this.activeTreeAim = null;
    this.activeRockPropAim = null;
    this.activeOutcropAim = null;
    this.activeForageAim = null;
    const spec = getTerraformingToolSpec(activeItem.id);
    const reach = spec ? spec.reach : 7.0;

    const voxelHit = raycastVoxelCollider(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      30,
      this.chunkStreamer,
    );

    if (activeItem.kind === 'knife') {
      const maxDist = voxelHit ? voxelHit.distance + 0.35 : 30;
      const outcropHit = raycastMineralOutcrops(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        maxDist,
        this.getCombinedOutcrops(),
      );
      if (outcropHit && outcropHit.node.allowBareHand) {
        const distOutcrop = Math.hypot(
          outcropHit.hitPoint.x - this.player.movement.x,
          outcropHit.hitPoint.y - (this.player.movement.y + 1.05),
          outcropHit.hitPoint.z - this.player.movement.z,
        );
        if (distOutcrop <= reach + 0.95) {
          this.activeOutcropAim = outcropHit;
          this.activeToolAim = null;
          return;
        }
      }
      const forageHit = this.vegetationStreamer.raycastForageableFlora(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        maxDist,
      );
      if (forageHit) {
        const distForage = Math.hypot(
          forageHit.hitPoint.x - this.player.movement.x,
          forageHit.hitPoint.y - (this.player.movement.y + 1.05),
          forageHit.hitPoint.z - this.player.movement.z,
        );
        if (distForage <= reach + 0.95) {
          this.activeForageAim = forageHit;
          this.activeToolAim = null;
          return;
        }
      }
    }

    if (activeItem.kind === 'pickaxe') {
      const maxDist = voxelHit ? voxelHit.distance + 0.35 : 30;
      const outcropHit = raycastMineralOutcrops(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        maxDist,
        this.getCombinedOutcrops(),
      );
      const rockPropHit = this.vegetationStreamer.raycastRockProp(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        outcropHit ? outcropHit.distance : maxDist,
      );

      if (outcropHit) {
        const distOutcrop = Math.hypot(
          outcropHit.hitPoint.x - this.player.movement.x,
          outcropHit.hitPoint.y - (this.player.movement.y + 1.05),
          outcropHit.hitPoint.z - this.player.movement.z,
        );
        if (distOutcrop <= reach + 0.95) {
          this.activeOutcropAim = outcropHit;
          this.activeToolAim = null;
          return;
        }
      }
      if (rockPropHit) {
        const distRock = Math.hypot(
          rockPropHit.hitPoint.x - this.player.movement.x,
          rockPropHit.hitPoint.y - (this.player.movement.y + 1.05),
          rockPropHit.hitPoint.z - this.player.movement.z,
        );
        if (distRock <= reach + 0.95) {
          this.activeRockPropAim = rockPropHit;
          this.activeToolAim = null;
          return;
        }
      }
    }

    if (!voxelHit) {
      this.activeToolAim = null;
      return;
    }

    const hitIx =
      voxelHit.distance > 0
        ? Math.floor(voxelHit.x - voxelHit.normalX * 0.05)
        : Math.floor(voxelHit.x);
    const hitIy =
      voxelHit.distance > 0
        ? Math.floor(voxelHit.y - voxelHit.normalY * 0.05)
        : Math.floor(voxelHit.y);
    const hitIz =
      voxelHit.distance > 0
        ? Math.floor(voxelHit.z - voxelHit.normalZ * 0.05)
        : Math.floor(voxelHit.z);

    const tx = hitIx + 0.5;
    const ty = hitIy + 0.5;
    const tz = hitIz + 0.5;
    const distToPlayer = Math.hypot(
      tx - this.player.movement.x,
      ty - (this.player.movement.y + 1.05),
      tz - this.player.movement.z,
    );

    if (distToPlayer > reach + 0.95) {
      this.activeToolAim = null;
      return;
    }

    const mat = this.chunkStreamer.getVoxelMaterialAt(hitIx, hitIy, hitIz);
    if (mat <= 1) {
      this.activeToolAim = null;
      return;
    }

    this.activeToolAim = {
      ix: hitIx,
      iy: hitIy,
      iz: hitIz,
      mat,
      nx: voxelHit.normalX,
      ny: voxelHit.normalY,
      nz: voxelHit.normalZ,
    };
  }

  private resolveCreativeAerialTreeAim(): TreeRaycastHit | null {
    if (!this.isFreeBuildMode() || this.exploreMode !== 'aerial' || this.creativeToolMode !== 'chop_tree') {
      this.activeTreeAim = null;
      return null;
    }
    this.cameraController.camera.updateMatrixWorld();
    this._creativeNdcReuse.set(this.creativeCursorNdc.x, this.creativeCursorNdc.y);
    _raycaster.setFromCamera(this._creativeNdcReuse, this.cameraController.camera);
    const ray = _raycaster.ray;
    const hit = this.vegetationStreamer.raycastTree(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      WOODCUTTER_AXE_SPEC.aerialReach,
    );
    this.activeTreeAim = hit;
    return hit;
  }

  private buildTreeAimVisualTarget(): TreeAimVisualTarget | null {
    const aim = this.activeTreeAim;
    if (!aim) return null;
    const ratio = this.treeDamageTracker.getDamageRatio(aim.record.id);
    return {
      active: true,
      x: aim.record.x,
      y: aim.shape.anchorY,
      z: aim.record.z,
      radius: aim.shape.trunkRadius,
      height: aim.shape.totalHeight,
      damageRatio: ratio,
      colorHex: ratio > 0.01 ? 0xf59e0b : 0xa3e635,
    };
  }

  private performAxeHitOnTree(
    treeHit: TreeRaycastHit,
    originX: number,
    originZ: number,
    isCharacterAction: boolean,
  ): { felled: boolean; label: string; damageRatio: number } {
    const label = getTreeSpeciesLabel(treeHit.record.speciesId);
    const activeAxeId = isCharacterAction ? getEquippedItem(this.player.inventory)?.id : 'woodcutter_axe';
    const harvestRes = evaluateTreeHarvestAttempt(
      'axe',
      treeHit.record,
      (id, maxHp, dmg) => {
        const r = this.treeDamageTracker.applyHit(id, maxHp, dmg);
        return { broken: r.felled, damageRatio: r.damageRatio };
      },
      activeAxeId,
    );

    this.sound.playAxeChop();
    this.animController.spawnBurst(
      treeHit.hitPoint.x,
      treeHit.hitPoint.y,
      treeHit.hitPoint.z,
      harvestRes.felled ? 12 : 7,
      0x9c6b3b,
      harvestRes.felled ? 3.5 : 2.2,
    );

    if (harvestRes.felled) {
      const fallDx = treeHit.record.x - originX;
      const fallDz = treeHit.record.z - originZ;
      this.vegetationStreamer.fellTreeById(treeHit.record.id, fallDx, fallDz, (_rec, ix, iy, iz) => {
        this.sound.playTreeFell();
        this.animController.spawnBurst(ix, iy, iz, 14, 0x6f8f48, 3.2);
      });
      this.activeTreeAim = null;
      if (!this.isFreeBuildMode()) {
        for (let i = 0; i < harvestRes.drops.length; i++) {
          const d = harvestRes.drops[i];
          this.worldDropManager.spawnDrop(
            d.itemId,
            d.quantity,
            treeHit.record.x,
            treeHit.shape.anchorY + 0.5,
            treeHit.record.z,
            (i * 1.9) % (Math.PI * 2),
            1.7,
          );
        }
      }
      this.scheduleTerraformingPersistence();
      if (isCharacterAction) {
        this.setTerraformingStatus(`${label} derrubada!`);
      } else {
        this.setCreativeStatus(`${label} derrubada e removida.`, 2.0);
      }
    } else if (isCharacterAction) {
      this.setTerraformingStatus(`${label} (${Math.round(harvestRes.damageRatio * 100)}%)`, 1.4);
    } else {
      this.setCreativeStatus(`${label}: ${Math.round(harvestRes.damageRatio * 100)}% cortada`, 1.4);
    }

    if (isCharacterAction && !this.isFreeBuildMode()) {
      const dRes = damageEquippedTool(this.player.inventory, 1);
      if (dRes.broken) {
        this.sound.playToolBreak();
        this.setTerraformingStatus(`${dRes.itemName ?? 'Machado'} quebrou!`);
      }
    }

    return { felled: harvestRes.felled, label, damageRatio: harvestRes.damageRatio };
  }

  private buildTerraformingVisualTarget(): TerraformingVisualTarget | null {
    const activeItem = getEquippedItem(this.player.inventory);
    if (!activeItem || !isTerraformingToolEquipped(this.player.inventory)) {
      return null;
    }
    const aim = this.activeToolAim;
    if (!aim) {
      return null;
    }

    let colorHex = 0xfef08a;
    if (activeItem.kind === 'leveling_tool') {
      colorHex = 0x38bdf8;
    } else if (activeItem.kind === 'explosive') {
      colorHex = 0xf97316;
    } else {
      const spec = getTerraformingToolSpec(activeItem.id);
      const profile = getMaterialMiningProfile(aim.mat);
      if (aim.iy <= MIN_WORLD_Y + 1 || this.isVoxelProtectedByBuilding(aim.ix, aim.iy, aim.iz)) {
        colorHex = 0xef4444;
      } else if (spec) {
        const compat = evaluateToolCompatibility(spec, profile);
        if (!compat.allowed) {
          colorHex = 0xef4444;
        } else if (compat.efficiencyMultiplier < 0.35) {
          colorHex = 0xf59e0b;
        } else {
          colorHex = 0x34d399;
        }
      }
    }

    return {
      active: true,
      ix: aim.ix,
      iy: aim.iy,
      iz: aim.iz,
      damageRatio: this.voxelDamageTracker.getDamageRatio(aim.ix, aim.iy, aim.iz),
      colorHex,
      levelTargetY: activeItem.kind === 'leveling_tool' ? this.levelTargetY : null,
    };
  }

  private buildTerraformingHudSnapshot(): TerraformingHudSnapshot | null {
    if (this.buildingManager.active || !isTerraformingToolEquipped(this.player.inventory)) {
      return null;
    }
    const activeItem = getEquippedItem(this.player.inventory);
    if (
      !activeItem ||
      (activeItem.kind !== 'shovel' &&
        activeItem.kind !== 'pickaxe' &&
        activeItem.kind !== 'axe' &&
        activeItem.kind !== 'knife' &&
        activeItem.kind !== 'leveling_tool' &&
        activeItem.kind !== 'explosive')
    ) {
      return null;
    }

    if (activeItem.kind === 'axe') {
      const treeAim = this.activeTreeAim;
      const forageAim = this.activeForageAim;
      return {
        toolKind: 'axe',
        toolName: activeItem.name,
        targetMaterialLabel: treeAim
          ? getTreeSpeciesLabel(treeAim.record.speciesId)
          : forageAim
            ? evaluateFloraForageAttempt(forageAim.rec.speciesId, 'axe', forageAim.rec).label
            : null,
        targetDamageRatio: treeAim ? this.treeDamageTracker.getDamageRatio(treeAim.record.id) : 0,
        levelTargetY: null,
        carriedFillCount: 0,
        statusMessage: this.terraformingStatusTimer > 0 ? this.terraformingStatusMsg : null,
      };
    }

    if (activeItem.kind === 'knife') {
      const targetLabel = this.activeOutcropAim
        ? this.activeOutcropAim.node.label
        : this.activeForageAim
          ? evaluateFloraForageAttempt(this.activeForageAim.rec.speciesId, 'knife', this.activeForageAim.rec).label
          : null;
      return {
        toolKind: 'knife',
        toolName: activeItem.name,
        targetMaterialLabel: targetLabel,
        targetDamageRatio: this.activeOutcropAim
          ? this.resourceNodeDamageTracker.getDamageRatio(this.activeOutcropAim.node.id)
          : 0,
        levelTargetY: null,
        carriedFillCount: 0,
        statusMessage: this.terraformingStatusTimer > 0 ? this.terraformingStatusMsg : null,
      };
    }

    if (activeItem.kind === 'pickaxe') {
      if (this.activeOutcropAim) {
        const n = this.activeOutcropAim.node;
        return {
          toolKind: 'pickaxe',
          toolName: activeItem.name,
          targetMaterialLabel: n.label,
          targetDamageRatio: this.resourceNodeDamageTracker.getDamageRatio(n.id),
          levelTargetY: null,
          carriedFillCount: 0,
          statusMessage: this.terraformingStatusTimer > 0 ? this.terraformingStatusMsg : null,
        };
      }
      if (this.activeRockPropAim) {
        const prof = getRockPropHarvestProfile(this.activeRockPropAim.rec);
        return {
          toolKind: 'pickaxe',
          toolName: activeItem.name,
          targetMaterialLabel: prof.label,
          targetDamageRatio: this.resourceNodeDamageTracker.getDamageRatio(this.activeRockPropAim.rec.id),
          levelTargetY: null,
          carriedFillCount: 0,
          statusMessage: this.terraformingStatusTimer > 0 ? this.terraformingStatusMsg : null,
        };
      }
    }

    const spec = getTerraformingToolSpec(activeItem.id);
    const aim = this.activeToolAim;
    const profile = aim ? getMaterialMiningProfile(aim.mat) : null;
    const compat = spec && profile ? evaluateToolCompatibility(spec, profile) : null;
    const carriedFillCount =
      activeItem.kind === 'leveling_tool'
        ? countAvailableFillMaterials(this.createFillInventoryAccess())
        : 0;
    const blockedReason =
      aim && aim.iy <= MIN_WORLD_Y + 1
        ? 'Rocha-mãe indestrutível'
        : aim && this.isVoxelProtectedByBuilding(aim.ix, aim.iy, aim.iz)
          ? 'Protegido por estrutura modular 3D'
          : compat && !compat.allowed
            ? compat.warning ?? null
            : null;

    return {
      toolKind: activeItem.kind,
      toolName: activeItem.name,
      targetMaterialLabel: profile ? profile.label : null,
      targetDamageRatio: aim ? this.voxelDamageTracker.getDamageRatio(aim.ix, aim.iy, aim.iz) : 0,
      levelTargetY: this.levelTargetY,
      carriedFillCount,
      statusMessage:
        this.terraformingStatusTimer > 0 ? this.terraformingStatusMsg : blockedReason,
    };
  }

  private handleTerraformingPrimaryAction(): void {
    if (this.terraformingCooldown > 0 || !this.player.alive || this.player.movement.isDodging) {
      return;
    }
    const activeItem = getEquippedItem(this.player.inventory);
    if (!activeItem) return;

    this.updateCenterAim(false);
    this.resolveTerraformingAim();

    if (activeItem.kind === 'axe') {
      const axeSpec = getTreeAxeSpec(activeItem.id);
      this.terraformingCooldown = axeSpec.cooldown;
      commandTriggerToolSwing(this.player, Math.min(0.34, axeSpec.cooldown * 0.92), 'chop');
      if (this.activeForageAim && !this.activeTreeAim) {
        this.performFloraForage(this.activeForageAim, 'axe');
        return;
      }
      const treeAim = this.activeTreeAim;
      if (!treeAim) {
        if (!this.isFreeBuildMode()) {
          this.checkWrongToolResourceFeedback(activeItem.kind);
        } else {
          this.sound.playAxeChop();
          this.setTerraformingStatus('Mire em uma árvore ao alcance do machado.', 1.8);
        }
        this.syncBodyDataset();
        this.emitHud(true);
        return;
      }
      this.performAxeHitOnTree(treeAim, this.player.movement.x, this.player.movement.z, true);
      if (!this.isFreeBuildMode()) {
        this.onInventoryChanged(false);
      }
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }

    if (activeItem.kind === 'knife') {
      const knifeSpec = getTerraformingToolSpec(activeItem.id);
      this.terraformingCooldown = knifeSpec?.cooldown ?? 0.28;
      commandTriggerToolSwing(this.player, Math.min(0.24, this.terraformingCooldown * 0.9), 'swing');
      if (this.activeOutcropAim) {
        this.handlePickaxeHitOnOutcrop(activeItem, this.activeOutcropAim);
        return;
      }
      if (this.activeForageAim) {
        this.performFloraForage(this.activeForageAim, 'knife');
        return;
      }
      this.setTerraformingStatus('Mire em plantas, frutos, algas ou troncos caídos para coletar.', 1.6);
      this.emitHud(true);
      return;
    }

    if (activeItem.kind === 'pickaxe') {
      if (this.activeOutcropAim) {
        this.handlePickaxeHitOnOutcrop(activeItem, this.activeOutcropAim);
        return;
      }
      if (this.activeRockPropAim) {
        this.handlePickaxeHitOnRockProp(activeItem, this.activeRockPropAim);
        return;
      }
    }

    if (activeItem.kind === 'explosive') {
      if (!consumeSelectedHotbarItem(this.player.inventory, 1)) {
        return;
      }
      const yaw = this.player.movement.aimYaw ?? this.player.movement.yaw;
      const sx = this.player.movement.x + Math.sin(yaw) * 0.48;
      const sy = this.player.movement.y + 1.38;
      const sz = this.player.movement.z + Math.cos(yaw) * 0.48;

      let dirX = Math.sin(yaw);
      let dirY = 0.25;
      let dirZ = Math.cos(yaw);
      const aimPt = this.activeToolAim
        ? {
            x: this.activeToolAim.ix + 0.5,
            y: this.activeToolAim.iy + 0.5,
            z: this.activeToolAim.iz + 0.5,
          }
        : this.player.aimTarget3D;
      if (aimPt) {
        const dx = aimPt.x - sx;
        const dy = aimPt.y - sy;
        const dz = aimPt.z - sz;
        const len = Math.max(0.25, Math.hypot(dx, dy, dz));
        dirX = dx / len;
        dirY = clamp(dy / len + 0.28, -0.45, 0.72);
        dirZ = dz / len;
      }

      const speed = 10.5;
      this.activeExplosives.push({
        id: this.nextExplosiveId++,
        x: sx,
        y: sy,
        z: sz,
        vx: dirX * speed,
        vy: dirY * speed + 2.2,
        vz: dirZ * speed,
        fuseRemaining: 1.6,
        totalFuse: 1.6,
        radius: 3.4,
        power: 58,
        nextTickBeep: 0.35,
      });

      this.terraformingCooldown = 0.48;
      commandTriggerToolSwing(this.player, 0.28, 'throw');
      this.sound.playFuseTick();
      this.setTerraformingStatus('Carga explosiva lançada! Afaste-se.');
      this.onInventoryChanged(false);
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }

    const aim = this.activeToolAim;
    if (!aim) {
      if (!this.isFreeBuildMode()) {
        this.checkWrongToolResourceFeedback(activeItem.kind);
      } else {
        this.setTerraformingStatus('Aproxime-se do terreno ao alcance da ferramenta.');
      }
      this.emitHud(true);
      return;
    }

    if (activeItem.kind === 'leveling_tool') {
      if (this.levelTargetY === null) {
        this.levelTargetY = aim.iy + 1;
      }
      const fillInv = this.createFillInventoryAccess();
      const res = performProgressiveLevelStep(
        aim.ix,
        aim.iz,
        this.levelTargetY,
        this.chunkStreamer,
        fillInv,
        (vx, vy, vz) => this.isVoxelProtectedByBuilding(vx, vy, vz),
      );
      this.terraformingCooldown = 0.24;
      commandTriggerToolSwing(this.player, 0.24, 'tamp');

      if (res.worked) {
        if (!this.isFreeBuildMode()) {
          const dRes = damageEquippedTool(this.player.inventory, res.durabilityCost);
          if (dRes.broken) {
            this.sound.playToolBreak();
            this.setTerraformingStatus(`${dRes.itemName ?? 'Nivelador'} quebrou!`);
          } else {
            this.setTerraformingStatus(
              res.action === 'cut'
                ? `Cota Y=${this.levelTargetY}: corte realizado (+material).`
                : `Cota Y=${this.levelTargetY}: aterro compactado.`,
            );
          }
        } else {
          this.setTerraformingStatus(
            res.action === 'cut'
              ? `Cota Y=${this.levelTargetY}: corte realizado.`
              : `Cota Y=${this.levelTargetY}: aterro compactado.`,
          );
        }
        if (res.action === 'cut') {
          this.sound.playDigSoil();
        } else {
          this.sound.playTerraformFill();
        }
        for (let i = 0; i < res.affectedCoords.length; i++) {
          const c = res.affectedCoords[i];
          const prof = getMaterialMiningProfile(c.material);
          this.animController.spawnBurst(
            c.ix + 0.5,
            c.iy + 0.65,
            c.iz + 0.5,
            7,
            prof.particleColorHex,
            2.6,
          );
          this.vegetationStreamer.removeInstancesNear(c.ix + 0.5, c.iy + 1.0, c.iz + 0.5, 1.35);
        }
        this.scheduleTerraformingPersistence();
        this.onInventoryChanged(false);
      } else if (res.reason) {
        this.sound.playBuildInvalid();
        this.setTerraformingStatus(res.reason);
      }
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }

    const spec = getTerraformingToolSpec(activeItem.id);
    if (!spec) return;

    const geoSample = this.world.sampleAt(aim.ix + 0.5, aim.iz + 0.5);
    const geoContext: GeologicalDropContext = {
      volcanicActivity: geoSample.volcanicActivity,
      tectonicStress: geoSample.tectonicStress,
      isOcean: geoSample.isOcean,
    };
    const hitRes = performExcavationHit(
      aim.ix,
      aim.iy,
      aim.iz,
      spec,
      this.chunkStreamer,
      this.voxelDamageTracker,
      (vx, vy, vz) => this.isVoxelProtectedByBuilding(vx, vy, vz),
      geoContext,
    );
    this.terraformingCooldown = spec.cooldown;
    commandTriggerToolSwing(this.player, Math.min(0.28, spec.cooldown * 0.9), 'swing');

    const profile = getMaterialMiningProfile(hitRes.targetMaterial);
    if (hitRes.durabilityCost > 0 && !this.isFreeBuildMode()) {
      const dRes = damageEquippedTool(this.player.inventory, hitRes.durabilityCost);
      if (dRes.broken) {
        this.sound.playToolBreak();
        this.setTerraformingStatus(`${dRes.itemName ?? 'Ferramenta'} quebrou!`);
      }
    }

    if (!hitRes.broken && hitRes.damageApplied <= 0) {
      this.sound.playBuildInvalid();
      if (hitRes.reason) {
        this.setTerraformingStatus(hitRes.reason);
      }
    } else {
      if (profile.materialClass === 'crystal') {
        this.sound.playMineCrystal();
      } else if (profile.preferredTool === 'pickaxe') {
        this.sound.playMineRock();
      } else {
        this.sound.playDigSoil();
      }
      this.animController.spawnBurst(
        aim.ix + 0.5,
        aim.iy + 0.5,
        aim.iz + 0.5,
        hitRes.broken ? 11 : 6,
        profile.particleColorHex,
        hitRes.broken ? 3.4 : 2.1,
      );
    }

    if (hitRes.broken) {
      this.vegetationStreamer.removeInstancesNear(aim.ix + 0.5, aim.iy + 1.0, aim.iz + 0.5, 1.5);
      if (!this.isFreeBuildMode()) {
        for (let i = 0; i < hitRes.drops.length; i++) {
          const drop = hitRes.drops[i];
          this.worldDropManager.spawnDrop(
            drop.itemId,
            drop.quantity,
            aim.ix + 0.5,
            aim.iy + 0.65,
            aim.iz + 0.5,
            (i * 1.9) % (Math.PI * 2),
            1.8,
          );
        }
      }
      if (hitRes.flooded) {
        this.sound.playWaterSplash(0.62);
      }
      if (hitRes.integrity?.riskWarning) {
        this.setTerraformingStatus(hitRes.integrity.riskWarning);
      } else if (hitRes.reason) {
        this.setTerraformingStatus(hitRes.reason);
      }
      this.scheduleTerraformingPersistence();
    } else if (hitRes.reason) {
      this.setTerraformingStatus(hitRes.reason);
    }

    this.onInventoryChanged(false);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private stepTerraformingSimulation(simDt: number): void {
    if (this.terraformingCooldown > 0) {
      this.terraformingCooldown = Math.max(0, this.terraformingCooldown - simDt);
    }
    if (this.terraformingStatusTimer > 0) {
      this.terraformingStatusTimer = Math.max(0, this.terraformingStatusTimer - simDt);
      if (this.terraformingStatusTimer <= 0) {
        this.terraformingStatusMsg = null;
      }
    }
    this.voxelDamageTracker.stepDecay(simDt);
    this.treeDamageTracker.stepDecay(simDt);
    this.resourceNodeDamageTracker.stepDecay(simDt);

    for (let i = this.activeExplosives.length - 1; i >= 0; i--) {
      const c = this.activeExplosives[i];
      const subSteps = Math.max(1, Math.ceil(simDt / 0.04));
      const subDt = simDt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        c.vy -= 16.0 * subDt;
        const nx = c.x + c.vx * subDt;
        const ny = c.y + c.vy * subDt;
        const nz = c.z + c.vz * subDt;

        if (this.chunkStreamer.isSolidVoxel(Math.floor(nx), Math.floor(c.y), Math.floor(c.z))) {
          c.vx = -c.vx * 0.35;
        } else {
          c.x = nx;
        }
        if (this.chunkStreamer.isSolidVoxel(Math.floor(c.x), Math.floor(c.y), Math.floor(nz))) {
          c.vz = -c.vz * 0.35;
        } else {
          c.z = nz;
        }
        if (this.chunkStreamer.isSolidVoxel(Math.floor(c.x), Math.floor(ny - 0.16), Math.floor(c.z))) {
          if (c.vy < -1.4) {
            c.vy = -c.vy * 0.25;
          } else {
            c.vy = 0;
            c.y = Math.floor(ny - 0.16) + 1 + 0.17;
          }
          c.vx *= 0.65;
          c.vz *= 0.65;
        } else {
          c.y = ny;
        }
      }

      c.fuseRemaining -= simDt;
      c.nextTickBeep -= simDt;
      if (c.nextTickBeep <= 0 && c.fuseRemaining > 0.08) {
        this.sound.playFuseTick();
        c.nextTickBeep = Math.max(0.12, c.fuseRemaining * 0.26);
      }

      if (c.fuseRemaining <= 0) {
        this.activeExplosives.splice(i, 1);
        const blast = detonateExplosiveAt(
          c.x,
          c.y,
          c.z,
          c.radius,
          c.power,
          this.chunkStreamer,
          this.voxelDamageTracker,
          (vx, vy, vz) => this.isVoxelProtectedByBuilding(vx, vy, vz),
        );
        this.sound.playBlastDetonation();
        this.animController.triggerExplosionVfx(c.x, c.y, c.z, c.radius);
        this.isoCamera.addShakeTrauma(0.45);
        this.vegetationStreamer.removeInstancesNear(c.x, c.y, c.z, c.radius + 0.8);

        for (let d = 0; d < blast.drops.length; d++) {
          const drop = blast.drops[d];
          this.worldDropManager.spawnDrop(
            drop.itemId,
            drop.quantity,
            c.x,
            c.y + 0.25,
            c.z,
            (d * 2.1) % (Math.PI * 2),
            2.8,
          );
        }

        if (blast.floodedCount > 0) {
          this.sound.playWaterSplash(0.85);
        }
        if (blast.integrityWarnings.length > 0) {
          this.setTerraformingStatus(blast.integrityWarnings[0]);
        } else if (blast.destroyedCount > 0) {
          this.setTerraformingStatus(`Detonação abriu ${blast.destroyedCount} blocos de terreno.`);
        }
        this.flushTerraformingPersistence();
        this.syncBodyDataset();
        this.emitHud(true);
      }
    }

    const pickups = this.worldDropManager.step(
      simDt,
      this.player.alive
        ? {
            x: this.player.movement.x,
            y: this.player.movement.y,
            z: this.player.movement.z,
          }
        : null,
      this.chunkStreamer,
      (itemId, quantity) => addItemToBackpack(this.player.inventory, itemId, quantity),
    );
    if (pickups.length > 0) {
      for (let i = 0; i < pickups.length; i++) {
        this.handleItemRecipeDiscovery(pickups[i].itemId);
      }
      this.sound.playPickupDrop();
      this.onInventoryChanged(false);
    }

    if (this.terraformingSaveTimer > 0) {
      this.terraformingSaveTimer -= simDt;
      if (this.terraformingSaveTimer <= 0) {
        this.flushTerraformingPersistence();
      }
    }
  }

  private isPointNearWorkbenchOrOutcrop(x: number, z: number): boolean {
    for (let i = 0; i < this.workbenchStations.length; i++) {
      const wb = this.workbenchStations[i];
      const dx = x - wb.x;
      const dz = z - wb.z;
      if (dx * dx + dz * dz <= 2.3 * 2.3) return true;
    }
    return false;
  }

  private checkWrongToolResourceFeedback(toolKind: string): void {
    const cam = this.isoCamera.camera;
    cam.updateMatrixWorld();
    _raycaster.setFromCamera(_centerNdc, cam);
    const ray = _raycaster.ray;
    const maxDist = 24;

    const treeHit = this.vegetationStreamer.raycastTree(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
    );
    if (treeHit) {
      const d = Math.hypot(
        treeHit.hitPoint.x - this.player.movement.x,
        treeHit.hitPoint.y - (this.player.movement.y + 1.05),
        treeHit.hitPoint.z - this.player.movement.z,
      );
      if (d <= 4.2 && toolKind !== 'axe') {
        const res = evaluateTreeHarvestAttempt(toolKind as never, treeHit.record, (id, maxHp, dmg) => {
          const r = this.treeDamageTracker.applyHit(id, maxHp, dmg);
          return { broken: r.felled, damageRatio: r.damageRatio };
        });
        if (!res.effective && res.reason) {
          this.sound.playBuildInvalid();
          this.setTerraformingStatus(res.reason, 2.2);
          this.animController.spawnBurst(
            treeHit.hitPoint.x,
            treeHit.hitPoint.y,
            treeHit.hitPoint.z,
            4,
            0x94a3b8,
            1.6,
          );
          return;
        }
      }
    }

    const outcropHit = raycastMineralOutcrops(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
      this.getCombinedOutcrops(),
    );
    if (outcropHit) {
      const d = Math.hypot(
        outcropHit.hitPoint.x - this.player.movement.x,
        outcropHit.hitPoint.y - (this.player.movement.y + 1.05),
        outcropHit.hitPoint.z - this.player.movement.z,
      );
      if (d <= 4.2 && toolKind !== 'pickaxe') {
        const res = evaluateRockNodeHarvestAttempt(
          null,
          toolKind as never,
          outcropHit.node,
          this.resourceNodeDamageTracker,
        );
        if (!res.effective && res.reason) {
          this.sound.playBuildInvalid();
          this.setTerraformingStatus(res.reason, 2.2);
          this.animController.spawnBurst(
            outcropHit.hitPoint.x,
            outcropHit.hitPoint.y,
            outcropHit.hitPoint.z,
            4,
            0xcbd5e1,
            1.6,
          );
          return;
        }
      }
    }

    const rockPropHit = this.vegetationStreamer.raycastRockProp(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
    );
    if (rockPropHit) {
      const d = Math.hypot(
        rockPropHit.hitPoint.x - this.player.movement.x,
        rockPropHit.hitPoint.y - (this.player.movement.y + 1.05),
        rockPropHit.hitPoint.z - this.player.movement.z,
      );
      if (d <= 4.2 && toolKind !== 'pickaxe') {
        const prof = getRockPropHarvestProfile(rockPropHit.rec);
        const res = evaluateRockNodeHarvestAttempt(
          null,
          toolKind as never,
          { id: rockPropHit.rec.id, ...prof },
          this.resourceNodeDamageTracker,
        );
        if (!res.effective && res.reason) {
          this.sound.playBuildInvalid();
          this.setTerraformingStatus(res.reason, 2.2);
          this.animController.spawnBurst(
            rockPropHit.hitPoint.x,
            rockPropHit.hitPoint.y,
            rockPropHit.hitPoint.z,
            4,
            0xcbd5e1,
            1.6,
          );
        }
      }
    }
  }

  private handlePickaxeHitOnOutcrop(
    activeItem: NonNullable<ReturnType<typeof getEquippedItem>>,
    hit: { node: MineralOutcropNode; hitPoint: { x: number; y: number; z: number } },
  ): void {
    const spec = getTerraformingToolSpec(activeItem.id);
    this.terraformingCooldown = spec?.cooldown ?? 0.36;
    commandTriggerToolSwing(this.player, Math.min(0.28, this.terraformingCooldown * 0.9), 'swing');

    const res = evaluateRockNodeHarvestAttempt(
      spec,
      activeItem.kind,
      hit.node,
      this.resourceNodeDamageTracker,
    );

    if (res.durabilityCost > 0 && !this.isFreeBuildMode()) {
      const dRes = damageEquippedTool(this.player.inventory, res.durabilityCost);
      if (dRes.broken) {
        this.sound.playToolBreak();
        this.setTerraformingStatus(`${dRes.itemName ?? 'Picareta'} quebrou!`);
      }
    }

    if (!res.effective) {
      this.sound.playBuildInvalid();
      if (res.reason) this.setTerraformingStatus(res.reason);
    } else {
      if (
        hit.node.kind === 'crystal_outcrop' ||
        hit.node.kind === 'quartz_cluster' ||
        hit.node.kind === 'relic_monolith'
      ) {
        this.sound.playMineCrystal();
      } else {
        this.sound.playMineRock();
      }
      this.animController.spawnBurst(
        hit.hitPoint.x,
        hit.hitPoint.y,
        hit.hitPoint.z,
        res.broken ? 12 : 6,
        hit.node.particleColorHex,
        res.broken ? 3.4 : 2.1,
      );
      if (res.broken) {
        this.removedStarterOutcropIds.add(hit.node.id);
        this.starterOutcrops = this.starterOutcrops.filter((n) => n.id !== hit.node.id);
        this.biomeOutcrops = this.biomeOutcrops.filter((n) => n.id !== hit.node.id);
        this.activeOutcropAim = null;
        if (!this.isFreeBuildMode()) {
          for (let i = 0; i < res.drops.length; i++) {
            const d = res.drops[i];
            this.worldDropManager.spawnDrop(
              d.itemId,
              d.quantity,
              hit.node.x,
              hit.node.y + 0.45,
              hit.node.z,
              (i * 2.1) % (Math.PI * 2),
              2.0,
            );
          }
        }
      }
      if (res.reason) this.setTerraformingStatus(res.reason);
    }

    this.onInventoryChanged(false);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private performFloraForage(
    hit: {
      rec: VegetationInstanceRecord;
      anchorY: number;
      hitPoint: { x: number; y: number; z: number };
    },
    toolKind: ReturnType<typeof getEquippedItem> extends infer T
      ? T extends { kind: infer K }
        ? K | null
        : null
      : null,
  ): void {
    const res = evaluateFloraForageAttempt(hit.rec.speciesId, toolKind as never, hit.rec);
    if (!res.foraged) return;

    this.sound.playDigSoil();
    this.animController.spawnBurst(
      hit.hitPoint.x,
      hit.hitPoint.y,
      hit.hitPoint.z,
      9,
      res.particleColorHex,
      2.4,
    );
    this.vegetationStreamer.removeInstanceById(hit.rec.id);
    this.activeForageAim = null;

    if (res.durabilityCost > 0 && !this.isFreeBuildMode()) {
      const dRes = damageEquippedTool(this.player.inventory, res.durabilityCost);
      if (dRes.broken) {
        this.sound.playToolBreak();
      }
    }

    if (!this.isFreeBuildMode()) {
      for (let i = 0; i < res.drops.length; i++) {
        const d = res.drops[i];
        this.worldDropManager.spawnDrop(
          d.itemId,
          d.quantity,
          hit.rec.x,
          hit.anchorY + 0.35,
          hit.rec.z,
          (i * 1.8) % (Math.PI * 2),
          1.6,
        );
      }
    }
    this.scheduleTerraformingPersistence();
    this.setTerraformingStatus(
      res.bonusApplied ? `${res.label} coletado (+bônus de ferramenta)!` : `${res.label} coletado!`,
      1.6,
    );
    this.onInventoryChanged(false);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private tryBareHandForageInteract(): boolean {
    const cam = this.isoCamera.camera;
    cam.updateMatrixWorld();
    _raycaster.setFromCamera(_centerNdc, cam);
    const ray = _raycaster.ray;
    const maxDist = 4.2;

    const outcropHit = raycastMineralOutcrops(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
      this.getCombinedOutcrops(),
    );
    if (outcropHit && outcropHit.node.allowBareHand) {
      const dist = Math.hypot(
        outcropHit.hitPoint.x - this.player.movement.x,
        outcropHit.hitPoint.y - (this.player.movement.y + 1.05),
        outcropHit.hitPoint.z - this.player.movement.z,
      );
      if (dist <= 4.1) {
        const res = evaluateRockNodeHarvestAttempt(
          null,
          null,
          outcropHit.node,
          this.resourceNodeDamageTracker,
        );
        this.sound.playMineRock();
        this.animController.spawnBurst(
          outcropHit.hitPoint.x,
          outcropHit.hitPoint.y,
          outcropHit.hitPoint.z,
          res.broken ? 10 : 5,
          outcropHit.node.particleColorHex,
          2.2,
        );
        if (res.broken) {
          this.removedStarterOutcropIds.add(outcropHit.node.id);
          this.starterOutcrops = this.starterOutcrops.filter((n) => n.id !== outcropHit.node.id);
          this.biomeOutcrops = this.biomeOutcrops.filter((n) => n.id !== outcropHit.node.id);
          for (let i = 0; i < res.drops.length; i++) {
            const d = res.drops[i];
            this.worldDropManager.spawnDrop(
              d.itemId,
              d.quantity,
              outcropHit.node.x,
              outcropHit.node.y + 0.45,
              outcropHit.node.z,
              (i * 2.0) % (Math.PI * 2),
              1.8,
            );
          }
        }
        if (res.reason) this.setTerraformingStatus(res.reason, 1.5);
        this.emitHud(true);
        return true;
      }
    }

    const forageHit = this.vegetationStreamer.raycastForageableFlora(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      maxDist,
    );
    if (forageHit) {
      const dist = Math.hypot(
        forageHit.hitPoint.x - this.player.movement.x,
        forageHit.hitPoint.y - (this.player.movement.y + 1.05),
        forageHit.hitPoint.z - this.player.movement.z,
      );
      if (dist <= 4.1) {
        const activeKind = getEquippedItem(this.player.inventory)?.kind ?? null;
        this.performFloraForage(forageHit, activeKind);
        return true;
      }
    }
    return false;
  }

  private handlePickaxeHitOnRockProp(
    activeItem: NonNullable<ReturnType<typeof getEquippedItem>>,
    hit: {
      rec: VegetationInstanceRecord;
      anchorY: number;
      hitPoint: { x: number; y: number; z: number };
    },
  ): void {
    const spec = getTerraformingToolSpec(activeItem.id);
    this.terraformingCooldown = spec?.cooldown ?? 0.36;
    commandTriggerToolSwing(this.player, Math.min(0.28, this.terraformingCooldown * 0.9), 'swing');

    const prof = getRockPropHarvestProfile(hit.rec);
    const res = evaluateRockNodeHarvestAttempt(
      spec,
      activeItem.kind,
      { id: hit.rec.id, ...prof },
      this.resourceNodeDamageTracker,
    );

    if (res.durabilityCost > 0 && !this.isFreeBuildMode()) {
      const dRes = damageEquippedTool(this.player.inventory, res.durabilityCost);
      if (dRes.broken) {
        this.sound.playToolBreak();
        this.setTerraformingStatus(`${dRes.itemName ?? 'Picareta'} quebrou!`);
      }
    }

    if (!res.effective) {
      this.sound.playBuildInvalid();
      if (res.reason) this.setTerraformingStatus(res.reason);
    } else {
      this.sound.playMineRock();
      this.animController.spawnBurst(
        hit.hitPoint.x,
        hit.hitPoint.y,
        hit.hitPoint.z,
        res.broken ? 12 : 6,
        prof.particleColorHex,
        res.broken ? 3.4 : 2.1,
      );
      if (res.broken) {
        this.vegetationStreamer.removeInstanceById(hit.rec.id);
        this.activeRockPropAim = null;
        if (!this.isFreeBuildMode()) {
          for (let i = 0; i < res.drops.length; i++) {
            const d = res.drops[i];
            this.worldDropManager.spawnDrop(
              d.itemId,
              d.quantity,
              hit.rec.x,
              hit.anchorY + 0.45,
              hit.rec.z,
              (i * 2.1) % (Math.PI * 2),
              2.0,
            );
          }
        }
        this.scheduleTerraformingPersistence();
      }
      if (res.reason) this.setTerraformingStatus(res.reason);
    }

    this.onInventoryChanged(false);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private enterWorkbenchMode(station: WorkbenchStationRecord): void {
    if (this.exploreMode !== 'character' || this.phase !== 'playing' || !this.player.alive) {
      return;
    }
    this.closeActiveBaseModals();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(true);
    cancelActiveWeaponActions(this.player, false);
    commandSetDefending(this.player, false);
    commandSetMoveDirection(this.player, 0, 0);
    this.player.movement.isDodging = false;
    this.player.movement.isAirDodging = false;
    this.player.movement.dodgeElapsed = 0;
    this.player.movement.vx = 0;
    this.player.movement.vz = 0;
    this.player.movement.speed = 0;
    this.player.state = 'idle';
    this.input.setChargingSpecialActive(false);

    if (this.hiddenBuildingStationId && this.hiddenBuildingStationId !== station.id) {
      this.buildingManager.setPieceVisualVisible(this.hiddenBuildingStationId, true);
      this.hiddenBuildingStationId = null;
    }
    if (station.managedByBuildingManager) {
      this.buildingManager.setPieceVisualVisible(station.id, false);
      this.hiddenBuildingStationId = station.id;
    }

    enterWorkbenchSession(this.workbenchSession, station);
    this.input.setWorkbenchActive(true);
    this.sound.playWorkbenchPlace();
    this.updateContextualInteractable();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchWithdrawFromHotbar(
    slotIndex = this.player.inventory.selectedSlotIndex,
  ): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const res = withdrawMaterialFromHotbarSlot(
      this.workbenchSession,
      this.player.inventory,
      slotIndex,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    if (res.grabbed) {
      this.sound.playWorkbenchPlace();
      this.onInventoryChanged(false);
    } else {
      this.sound.playBuildInvalid();
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  public workbenchTriggerExecute(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const activeStation = this.workbenchSession.station;
    if (
      activeStation &&
      this.workbenchSession.stationType === 'campfire' &&
      this.workbenchSession.matchedRecipe &&
      !this.isFreeBuildMode() &&
      !this.environmentConfig.infiniteBuildingResources &&
      !this.campfireStore.canCook(activeStation.id)
    ) {
      this.sound.playBuildInvalid();
      this.workbenchSession.statusMessage =
        'Fogueira apagada! Adicione Graveto, Casca, Madeira ou Carvão antes de cozinhar.';
      this.workbenchSession.statusTimer = 3.2;
      this.workbenchSession.version++;
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }
    const res = startWorkbenchCraftingOperation(
      this.workbenchSession,
      this.player.inventory,
      this.environmentConfig,
    );
    if (!res.started) {
      this.sound.playBuildInvalid();
    } else {
      this.sound.playWorkbenchPlace();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public addCampfireFuelToActiveStation(preferredItemId?: string): void {
    if (!this.workbenchSession.active || !this.workbenchSession.station) return;
    if (this.workbenchSession.stationType !== 'campfire') return;
    this.sound.unlock();
    const res = this.campfireStore.addFuel(
      this.workbenchSession.station.id,
      this.player.inventory,
      preferredItemId,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    if (res.added) {
      this.sound.playWorkbenchPlace();
      this.workbenchSession.statusMessage =
        `Combustível adicionado: ${res.itemName ?? 'Combustível'} (+${res.addedSeconds ?? 0}s).`;
      this.workbenchSession.statusTimer = 2.4;
      this.workbenchSession.version++;
      this.onInventoryChanged(false);
    } else {
      this.sound.playBuildInvalid();
      this.workbenchSession.statusMessage = res.reason ?? 'Sem combustível válido.';
      this.workbenchSession.statusTimer = 2.6;
      this.workbenchSession.version++;
      this.emitHud(true);
    }
  }

  public workbenchTriggerCollect(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const res = collectWorkbenchOutput(this.workbenchSession, this.player.inventory);
    if (res.collected) {
      if (res.itemId) {
        this.handleItemRecipeDiscovery(res.itemId);
      }
      this.sound.playPickupDrop();
      this.onInventoryChanged(false);
    } else {
      this.sound.playBuildInvalid();
      this.emitHud(true);
    }
  }

  public workbenchInteractSlot(slotIndex: number): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const res = interactWithWorkbenchWorkSlot(
      this.workbenchSession,
      slotIndex,
      this.player.inventory,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    if (res.changed) {
      this.sound.playWorkbenchPlace();
    } else {
      this.sound.playBuildInvalid();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchReturnSlotItem(slotIndex: number): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const res = returnMaterialFromWorkbenchSlot(
      this.workbenchSession,
      slotIndex,
      this.player.inventory,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    if (res.changed) {
      this.sound.playWorkbenchPlace();
      this.onInventoryChanged(false);
    } else {
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  public workbenchClearGrid(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    const cleared = clearWorkbenchGridSlots(
      this.workbenchSession,
      this.player.inventory,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    this.sound.playWorkbenchPlace();
    if (cleared) {
      this.onInventoryChanged(false);
    } else {
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleItemRecipeDiscovery(itemId: string): void {
    if (this.environmentConfig.infiniteBuildingResources) return;
    const unlockedIds = unlockRecipesTriggeredByItem(this.recipeDiscoveryState, itemId);
    if (unlockedIds.length === 0) return;
    saveRecipeDiscoveryState(this.world.getSeed(), this.recipeDiscoveryState);
    const firstRecipe = getWorkbenchRecipeById(unlockedIds[0]);
    const itemName = firstRecipe
      ? (getItemDefinition(firstRecipe.outputItemId)?.name ?? firstRecipe.outputItemId)
      : unlockedIds[0];
    this.setTerraformingStatus(`Nova receita descoberta no Livro: ${itemName}!`, 3.4);
  }

  private getStationRecipeBookSnapshot(
    stationType: CraftingStationType = this.workbenchSession.stationType ??
      DEFAULT_WORKBENCH_STATION_TYPE,
  ): StationRecipeBookSnapshot {
    const infinite = Boolean(this.environmentConfig.infiniteBuildingResources);
    return buildStationRecipeBookSnapshot(
      stationType,
      this.player.inventory,
      infinite,
      infinite ? undefined : this.recipeDiscoveryState.discoveredIds,
    );
  }

  public workbenchToggleRecipeBook(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    toggleWorkbenchRecipeBook(this.workbenchSession);
    this.sound.playBuildSnap();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchTurnBookPage(dir: -1 | 1): void {
    if (!this.workbenchSession.active) return;
    const snap = this.getStationRecipeBookSnapshot();
    const turned = turnWorkbenchBookPage(this.workbenchSession, dir, snap.entries.length);
    this.sound.unlock();
    if (turned) {
      this.sound.playBuildSnap();
    } else {
      this.sound.playBuildInvalid();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchSelectBookGuide(): void {
    if (!this.workbenchSession.active) return;
    const snap = this.getStationRecipeBookSnapshot();
    const idx = Math.max(
      0,
      Math.min(snap.entries.length - 1, this.workbenchSession.book.currentPageIndex),
    );
    const entry = snap.entries[idx] ?? null;
    if (!entry) return;
    this.sound.unlock();
    const selected = selectWorkbenchBookGuideRecipe(
      this.workbenchSession,
      entry.recipeId,
      entry.outputName,
      entry.discovered,
    );
    if (selected) {
      this.sound.playBuildSnap();
    } else {
      this.sound.playBuildInvalid();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchJumpBookToCategory(categoryLabel: string): void {
    if (!this.workbenchSession.active) return;
    const snap = this.getStationRecipeBookSnapshot();
    let targetIdx = snap.entries.findIndex(
      (e) => e.categoryLabel === categoryLabel && e.discovered,
    );
    if (targetIdx < 0) {
      targetIdx = snap.entries.findIndex((e) => e.categoryLabel === categoryLabel);
    }
    if (targetIdx < 0) return;
    this.sound.unlock();
    const jumped = jumpWorkbenchBookToPage(
      this.workbenchSession,
      targetIdx,
      snap.entries.length,
    );
    if (jumped) {
      this.sound.playBuildSnap();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public workbenchExit(forceExit = false): void {
    if (!this.workbenchSession.active && this.workbenchSession.phase === 'idle') return;
    if (!forceExit && this.workbenchSession.book.open) {
      setWorkbenchRecipeBookOpen(this.workbenchSession, false);
      this.sound.playBuildSnap();
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }
    if (this.workbenchSession.outputPending) {
      const pending = this.workbenchSession.outputPending;
      const collected = collectWorkbenchOutput(this.workbenchSession, this.player.inventory);
      if (collected.collected) {
        if (collected.itemId) {
          this.handleItemRecipeDiscovery(collected.itemId);
        }
        this.sound.playPickupDrop();
        this.onInventoryChanged(false);
      } else if (this.workbenchSession.station) {
        this.worldDropManager.spawnDrop(
          pending.itemId,
          pending.quantity,
          this.workbenchSession.station.x,
          this.workbenchSession.station.y + 1.05,
          this.workbenchSession.station.z,
          0,
          1.4,
        );
      }
    }
    const returnedAny = cancelAndExitWorkbenchSession(
      this.workbenchSession,
      false,
      this.player.inventory,
      Boolean(this.environmentConfig.infiniteBuildingResources),
    );
    if (this.hiddenBuildingStationId) {
      this.buildingManager.setPieceVisualVisible(this.hiddenBuildingStationId, true);
      this.hiddenBuildingStationId = null;
    }
    this.input.setWorkbenchActive(false);
    this.updateContextualInteractable();
    if (returnedAny) {
      this.onInventoryChanged(false);
    } else {
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private workbenchQuickAction(): void {
    if (!this.workbenchSession.active) return;
    if (this.workbenchSession.book.open) {
      this.workbenchSelectBookGuide();
      return;
    }
    if (this.workbenchSession.outputPending) {
      this.workbenchTriggerCollect();
      return;
    }
    if (this.workbenchSession.matchedRecipe && !this.workbenchSession.grabbedItemId) {
      this.workbenchTriggerExecute();
      return;
    }
    this.workbenchWithdrawFromHotbar();
  }

  private workbenchHandlePrimaryClick(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    this.isoCamera.camera.updateMatrixWorld();
    const ndc = this.input.getCursorNdc();
    this._creativeNdcReuse.set(ndc.x, ndc.y);
    _raycaster.setFromCamera(this._creativeNdcReuse, this.isoCamera.camera);
    const hit = this.workbenchRenderer.raycastTarget(_raycaster);
    if (!hit) return;

    if (hit.kind === 'recipe_book') {
      this.workbenchToggleRecipeBook();
      return;
    }
    if (hit.kind === 'book_prev_page') {
      this.workbenchTurnBookPage(-1);
      return;
    }
    if (hit.kind === 'book_next_page') {
      this.workbenchTurnBookPage(1);
      return;
    }
    if (hit.kind === 'book_select_recipe') {
      this.workbenchSelectBookGuide();
      return;
    }
    if (hit.kind === 'book_close') {
      setWorkbenchRecipeBookOpen(this.workbenchSession, false);
      this.sound.playBuildSnap();
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }
    if (hit.kind === 'book_category_tab') {
      this.workbenchJumpBookToCategory(hit.categoryLabel);
      return;
    }
    if (hit.kind === 'slot') {
      this.workbenchInteractSlot(hit.slotIndex);
      return;
    }
    if (hit.kind === 'execute') {
      this.workbenchTriggerExecute();
      return;
    }
    if (hit.kind === 'output') {
      this.workbenchTriggerCollect();
    }
  }

  private workbenchHandleRightClick(): void {
    if (!this.workbenchSession.active) return;
    this.sound.unlock();
    if (this.workbenchSession.book.open) {
      setWorkbenchRecipeBookOpen(this.workbenchSession, false);
      this.sound.playBuildSnap();
      this.syncBodyDataset();
      this.emitHud(true);
      return;
    }
    if (this.workbenchSession.grabbedItemId) {
      const returned = returnGrabbedMaterialToInventory(
        this.workbenchSession,
        this.player.inventory,
        Boolean(this.environmentConfig.infiniteBuildingResources),
      );
      this.sound.playWorkbenchPlace();
      if (returned) {
        this.onInventoryChanged(false);
      } else {
        this.syncBodyDataset();
        this.emitHud(true);
      }
      return;
    }
    this.isoCamera.camera.updateMatrixWorld();
    const ndc = this.input.getCursorNdc();
    this._creativeNdcReuse.set(ndc.x, ndc.y);
    _raycaster.setFromCamera(this._creativeNdcReuse, this.isoCamera.camera);
    const hit = this.workbenchRenderer.raycastTarget(_raycaster);
    if (hit?.kind === 'slot') {
      this.workbenchReturnSlotItem(hit.slotIndex);
    }
  }

  private stepWorkbenchFrame(dt: number): void {
    const events = stepWorkbenchSession(
      this.workbenchSession,
      dt,
      this.player.inventory,
      this.environmentConfig,
    );
    const station = this.workbenchSession.station;
    if (events.strikeTriggered && station) {
      const opSpec = CRAFTING_OPERATIONS[events.strikeTriggered];
      if (events.strikeTriggered === 'cut') {
        this.sound.playWorkbenchCarve();
      } else if (
        events.strikeTriggered === 'hammer' ||
        events.strikeTriggered === 'heat' ||
        events.strikeTriggered === 'assemble'
      ) {
        this.sound.playWorkbenchHammer();
      } else {
        this.sound.playWorkbenchPlace();
      }
      const anvilPos = this.workbenchRenderer.getAnvilWorldPos(station);
      this.animController.spawnBurst(
        anvilPos.x,
        anvilPos.y + 0.05,
        anvilPos.z,
        8,
        opSpec.sparkColorHex,
        2.4,
      );
    }
    if (events.craftCompleted && station) {
      if (
        station.stationType === 'campfire' &&
        !this.isFreeBuildMode() &&
        !this.environmentConfig.infiniteBuildingResources
      ) {
        this.campfireStore.consumeBurnForCooking(station.id, COOKING_FUEL_COST_SECONDS);
      }
      this.sound.playWorkbenchComplete();
      this.animController.spawnBurst(
        station.x,
        station.y + 1.02,
        station.z,
        14,
        0x34d399,
        3.0,
      );
      this.onInventoryChanged(false);
    }
    if (events.craftFailedReason) {
      this.sound.playBuildInvalid();
    }
  }

  private buildWorkbenchHudSnapshot(): WorkbenchHudSnapshot | null {
    if (!this.workbenchSession.active && this.workbenchSession.phase === 'idle') {
      return null;
    }
    const grabbedId = this.workbenchSession.grabbedItemId;
    const grabbedName = grabbedId ? getItemDefinition(grabbedId)?.name ?? grabbedId : null;
    const selectedMat = getSelectedHotbarCraftMaterial(this.player.inventory);
    const matched = this.workbenchSession.matchedRecipe;
    const activeOp = this.workbenchSession.activeOperation;

    const stationType = this.workbenchSession.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE;
    const bookSnapshot = this.getStationRecipeBookSnapshot(stationType);
    const bookTotalPages = Math.max(1, bookSnapshot.entries.length);
    const bookPageIndex = Math.max(
      0,
      Math.min(bookTotalPages - 1, this.workbenchSession.book.currentPageIndex),
    );
    const activeBookEntry = bookSnapshot.entries[bookPageIndex] ?? null;

    return {
      active: this.workbenchSession.active,
      phase: this.workbenchSession.phase,
      stationType,
      stationName: this.workbenchSession.station?.name ?? null,
      recipeBookOpen: this.workbenchSession.book.open,
      bookPageIndex,
      bookTotalPages,
      bookSelectedGuideRecipeId: this.workbenchSession.book.selectedGuideRecipeId,
      bookActiveRecipeDiscovered: Boolean(activeBookEntry?.discovered),
      bookActiveRecipeName: activeBookEntry?.outputName ?? null,
      bookActiveCategoryLabel: activeBookEntry?.categoryLabel ?? null,
      recipeBook: bookSnapshot,
      grabbedItemId: grabbedId,
      grabbedItemName: grabbedName,
      selectedHotbarMaterialName: selectedMat?.itemName ?? null,
      canWithdrawSelectedSlot: Boolean(
        selectedMat &&
          !this.workbenchSession.outputPending &&
          this.workbenchSession.phase !== 'executing_operation',
      ),
      workSlots: this.workbenchSession.workSlots.map((sl) =>
        sl
          ? {
              itemId: sl.itemId,
              itemName: getItemDefinition(sl.itemId)?.name ?? sl.itemId,
              quantity: sl.quantity,
            }
          : null,
      ),
      matchedRecipe: matched
        ? {
            id: matched.id,
            outputItemId: matched.outputItemId,
            outputName: getItemDefinition(matched.outputItemId)?.name ?? matched.outputItemId,
            outputQuantity: matched.outputQuantity,
            operationVerb: matched.operationVerb,
            operationLabel: CRAFTING_OPERATIONS[matched.operationVerb].label,
          }
        : null,
      operationLabel: activeOp ? CRAFTING_OPERATIONS[activeOp].label : null,
      operationProgress: this.workbenchSession.operationProgress,
      outputPending: this.workbenchSession.outputPending
        ? {
            itemId: this.workbenchSession.outputPending.itemId,
            itemName: this.workbenchSession.outputPending.itemName,
            quantity: this.workbenchSession.outputPending.quantity,
          }
        : null,
      hoveredTargetLabel: this.workbenchRenderer.getHoveredTarget()?.label ?? null,
      statusMessage: this.workbenchSession.statusMessage,
      campfireFuelHud:
        stationType === 'campfire' &&
        this.workbenchSession.station &&
        !this.isFreeBuildMode()
          ? this.campfireStore.buildHudSnapshot(
              this.workbenchSession.station.id,
              this.player.inventory,
            )
          : null,
    };
  }

  private syncWorldNodesAndWorkbenches(elapsed: number): void {
    if (this.exploreMode === 'character' && this.characterSpawned) {
      this.refreshBiomeOutcropsIfNeeded(this.player.movement.x, this.player.movement.z);
    }
    if (this.buildingManager.getStructureVersion() !== this.lastSyncedStationStructureVersion) {
      this.rebuildDynamicWorkbenchStations();
    }
    const activeItem = getEquippedItem(this.player.inventory);
    const isPickaxe = activeItem?.kind === 'pickaxe';
    const targetedNodeId = this.activeOutcropAim?.node.id ?? null;
    const targetDamageRatio = targetedNodeId
      ? this.resourceNodeDamageTracker.getDamageRatio(targetedNodeId)
      : 0;
    const validTool = Boolean(isPickaxe || this.activeOutcropAim?.node.allowBareHand);
    this.resourceNodeRenderer.sync(
      this.getCombinedOutcrops(),
      targetedNodeId,
      targetDamageRatio,
      validTool,
    );

    const campfireLitById = new Map<string, boolean>();
    for (let i = 0; i < this.workbenchStations.length; i++) {
      const st = this.workbenchStations[i];
      if (st.stationType !== 'campfire') continue;
      const lit = this.isFreeBuildMode() ? true : this.campfireStore.isLit(st.id);
      campfireLitById.set(st.id, lit);
      if (st.managedByBuildingManager) {
        const meshGroup = this.buildingManager.getDoorMeshGroup(st.id);
        const flames = meshGroup?.userData?.flameMeshes as THREE.Object3D[] | undefined;
        if (flames) {
          for (let f = 0; f < flames.length; f++) {
            flames[f].visible = lit;
          }
        }
      }
    }

    const targetedStation =
      this.activeContextualInteractable?.kind === 'workbench'
        ? (this.workbenchStations.find((w) => w.id === this.activeContextualInteractable?.id) ??
          null)
        : null;
    const activeStation =
      this.workbenchSession.station ??
      targetedStation ??
      this.getNearestWorkbenchStation(this.player.movement.x, this.player.movement.z) ??
      (this.workbenchStations.length > 0 ? this.workbenchStations[0] : null);
    const playerNear = this.activeContextualInteractable?.kind === 'workbench';
    const bookSnapshot =
      this.workbenchSession.active || this.workbenchSession.book.openBlend > 0.01
        ? this.getStationRecipeBookSnapshot(
            activeStation?.stationType ?? this.workbenchSession.stationType,
          )
        : null;
    this.workbenchRenderer.sync(
      activeStation,
      this.workbenchSession,
      playerNear,
      this.heroRig,
      elapsed,
      bookSnapshot,
      this.workbenchStations,
      campfireLitById,
    );
  }

  // ===========================================================================
  // Free Building Mode & Architectural / Urbanistic Learning Controller
  // ===========================================================================

  public isFreeBuildMode(): boolean {
    return this.worldProfile === 'free_build';
  }

  private initializeFreeBuildProfile(seed: string): void {
    this.buildingManager.setCreativeOptions({
      enabled: true,
      allowFloating: true,
      maxReach: CREATIVE_MAX_REACH,
    });
    if (!this.knowledgeBase) {
      this.knowledgeBase = new CivilizationKnowledgeBase();
    }

    const save = loadFreeBuildWorldSave(seed);
    this.creativeSave = save;

    const civMgr = this.world.getCivilizations();
    const removal = civMgr.removeVillageSettlements({
      targetSettlementIds: [PEDRALVA_VILLAGE_SETTLEMENT_ID],
      removedTombstones: save.removedVillageIds,
    });
    this.world.clearBurghStreetAnchor();

    const mergedById = new Map<string, BuildingInstance>();
    for (const p of save.preservedPlayerPieces) {
      mergedById.set(p.id, p);
    }
    for (const p of removal.preservedPlayerPieces) {
      if (!mergedById.has(p.id)) {
        mergedById.set(p.id, p);
      }
    }
    for (const p of save.structures) {
      mergedById.set(p.id, p);
    }
    const initialStructures = Array.from(mergedById.values());

    this.world.setFreeBuildPaving(save.paving);
    this.buildingManager.resetAll();
    if (initialStructures.length > 0) {
      this.buildingManager.mountExternalStructures(initialStructures);
    }
    this.buildingManager.enterBuildMode();
    this.buildingManager.placementCancelled = this.creativeToolMode !== 'place';

    this.operationRecorder = new ArchitecturalOperationRecorder(
      save.operations,
      save.nextOpSeq,
    );
    this.creativeFlySpeed = clamp(save.flySpeedMultiplier || 1, 0.25, 4);
    this.creativeNoclip = Boolean(save.noclip);
    this.creativeUndoHistory.clear();
    this.creativeSelectedIds = [];
    this.creativeInspectedPiece = null;
    this.creativeActiveStreetPoints = [];
    this.clearStreetPreviewLine();

    const startPose: FreeCameraPose = save.cameraState
      ? {
          x: save.cameraState.x,
          y: save.cameraState.y,
          z: save.cameraState.z,
          yawDeg: save.cameraState.yaw,
          pitchDeg: save.cameraState.pitch,
        }
      : {
          x: DEFAULT_FREE_BUILD_SPAWN.x,
          y: Math.max(46, this.world.getElevationAt(DEFAULT_FREE_BUILD_SPAWN.x, DEFAULT_FREE_BUILD_SPAWN.z) + 28),
          z: DEFAULT_FREE_BUILD_SPAWN.z + 36,
          yawDeg: 0,
          pitchDeg: -30,
        };
    this.preservedAerialPose = { ...startPose };
    if (!this.titleOrbitMode) {
      this.cameraController.snapToPose(startPose);
      this.chunkStreamer.preloadPatchSync(startPose.x, startPose.z, 2);
      this.quadTerrain.refineAroundSync(startPose.x, startPose.z, 64);
      this.vegetationStreamer.preloadPatchSync(startPose.x, startPose.z, 2, true);
    }

    save.removedVillageIds = Array.from(
      new Set([...save.removedVillageIds, ...removal.removedSettlementIds, PEDRALVA_VILLAGE_SETTLEMENT_ID]),
    );
    save.preservedPlayerPieces = removal.preservedPlayerPieces;
    save.structures = [...this.buildingManager.structures];
    saveFreeBuildWorldSave(save);
    this.syncUrbanAnalysis();
  }

  private scheduleFreeBuildPersistence(): void {
    if (!this.isFreeBuildMode()) return;
    this.creativeSaveTimer = 0.25;
  }

  private flushFreeBuildPersistence(): void {
    if (!this.isFreeBuildMode() || !this.creativeSave) return;
    this.creativeSaveTimer = 0;
    const camPos = this.cameraController.getPosition();
    const payload: FreeBuildWorldSave = {
      ...this.creativeSave,
      seed: this.world.getSeed(),
      structures: this.buildingManager.structures.map((s) => ({
        ...s,
        position: { ...s.position },
        connections: [...s.connections],
      })),
      paving: this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] },
      operations: [...this.operationRecorder.getEvents()],
      nextOpSeq: this.operationRecorder.getNextSeq(),
      flySpeedMultiplier: this.creativeFlySpeed,
      noclip: this.creativeNoclip,
      cameraState: {
        x: Math.round(camPos.x * 100) / 100,
        y: Math.round(camPos.y * 100) / 100,
        z: Math.round(camPos.z * 100) / 100,
        yaw: Math.round(this.cameraController.getYawDeg() * 100) / 100,
        pitch: Math.round(this.cameraController.getPitchDeg() * 100) / 100,
        distance: 0,
      },
    };
    this.creativeSave = payload;
    saveFreeBuildWorldSave(payload);
    this.knowledgeBase?.save();
  }

  private stepCreativeTimers(dt: number): void {
    if (this.creativeStatusTimer > 0) {
      this.creativeStatusTimer = Math.max(0, this.creativeStatusTimer - dt);
      if (this.creativeStatusTimer <= 0) {
        this.creativeStatusMessage = null;
      }
    }
    if (this.creativeSaveTimer > 0) {
      this.creativeSaveTimer -= dt;
      if (this.creativeSaveTimer <= 0) {
        this.flushFreeBuildPersistence();
      }
    }
  }

  private setCreativeStatus(msg: string, duration = 2.8): void {
    this.creativeStatusMessage = msg;
    this.creativeStatusTimer = duration;
    this.emitCreativeHud(true);
  }

  private updateCreativeCursorNdc(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.creativeCursorNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.creativeCursorNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastCreativeCursor() {
    this.cameraController.camera.updateMatrixWorld();
    return raycastBuildingAim(
      this.cameraController.camera,
      null,
      this.buildingManager.getPlacedMeshObjects(),
      this.cameraController.getPosition(),
      EMPTY_TERRAIN_ZONES,
      this.chunkStreamer,
      this.creativeCursorNdc,
      CREATIVE_MAX_REACH,
    );
  }

  private handleCreativeAerialPrimaryClick(e: PointerEvent): void {
    if (!this.isFreeBuildMode() || this.exploreMode !== 'aerial') return;
    this.sound.unlock();

    if (this.creativeToolMode === 'place') {
      this.handleBuildConfirm();
      return;
    }

    if (this.creativeToolMode === 'chop_tree') {
      const treeHit = this.resolveCreativeAerialTreeAim();
      if (!treeHit) {
        this.setCreativeStatus('Clique sobre uma árvore para derrubar.', 1.8);
        return;
      }
      const camPos = this.cameraController.getPosition();
      this.performAxeHitOnTree(treeHit, camPos.x, camPos.z, false);
      return;
    }

    const hit = this.raycastCreativeCursor();
    if (!hit) return;

    if (this.creativeToolMode === 'select') {
      if (hit.hitBuildingId) {
        if (e.ctrlKey || e.metaKey || e.detail >= 2) {
          this.selectConnectedCluster(hit.hitBuildingId);
        } else if (e.shiftKey) {
          const exists = this.creativeSelectedIds.includes(hit.hitBuildingId);
          this.creativeSelectedIds = exists
            ? this.creativeSelectedIds.filter((id) => id !== hit.hitBuildingId)
            : [...this.creativeSelectedIds, hit.hitBuildingId];
          this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
          this.creativeInspectedPiece =
            this.creativeSelectedIds.length === 1
              ? this.buildingManager.inspectStructure(this.creativeSelectedIds[0])
              : null;
        } else {
          this.creativeSelectedIds = [hit.hitBuildingId];
          this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
          this.creativeInspectedPiece = this.buildingManager.inspectStructure(hit.hitBuildingId);
        }
        this.sound.playBuildSnap();
        this.emitCreativeHud(true);
      } else if (!e.shiftKey) {
        this.clearCreativeSelection();
      }
      return;
    }

    if (this.creativeToolMode === 'move_group') {
      if (this.creativeMovingSnapshots.length > 0) {
        this.confirmCreativeGroupMove(hit.point);
      } else {
        if (this.creativeSelectedIds.length === 0 && hit.hitBuildingId) {
          this.selectConnectedCluster(hit.hitBuildingId);
        }
        if (this.creativeSelectedIds.length > 0) {
          this.beginCreativeMoveFromOrigin(hit.point);
        } else {
          this.setCreativeStatus('Selecione uma peça ou estrutura para mover.', 2.2);
        }
      }
      return;
    }

    if (this.creativeToolMode === 'inspect') {
      if (hit.hitBuildingId) {
        this.creativeSelectedIds = [hit.hitBuildingId];
        this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
        this.creativeInspectedPiece = this.buildingManager.inspectStructure(hit.hitBuildingId);
        this.sound.playBuildSnap();
        this.emitCreativeHud(true);
      } else {
        this.creativeInspectedPiece = null;
        this.emitCreativeHud(true);
      }
      return;
    }

    if (this.creativeToolMode === 'pave_street') {
      this.addStreetVertex(hit.point.x, hit.point.z);
      return;
    }

    if (this.creativeToolMode === 'pave_plaza') {
      this.pavePlazaAt(hit.point.x, hit.point.z);
      return;
    }

    if (this.creativeToolMode === 'place_blueprint') {
      const yaw = this.buildingManager.snapEnabled
        ? this.buildingManager.quarterSteps * Math.PI * 0.5
        : this.buildingManager.freeAngleRad;
      this.placeBlueprintAt(
        hit.point.x,
        hit.point.y + this.buildingManager.heightOffset,
        hit.point.z,
        yaw,
      );
    }
  }

  private handleCreativeAerialSecondaryClick(): void {
    if (!this.isFreeBuildMode() || this.exploreMode !== 'aerial') return;
    if (this.creativeToolMode === 'move_group' && this.creativeMovingSnapshots.length > 0) {
      this.cancelCreativeGroupMove();
      this.setCreativeStatus('Movimento cancelado.', 1.8);
      return;
    }
    if (this.creativeToolMode === 'pave_street' && this.creativeActiveStreetPoints.length > 0) {
      if (this.creativeActiveStreetPoints.length >= 2) {
        this.finishStreetStroke();
      } else {
        this.cancelStreetStroke();
      }
      return;
    }
    if (this.creativeSelectedIds.length > 0) {
      this.clearCreativeSelection();
      return;
    }
    if (this.creativeToolMode !== 'place') {
      this.setCreativeTool('place');
    } else {
      this.handleBuildRemove();
    }
  }

  public setCreativeTool(tool: CreativeToolMode): void {
    if (!this.isFreeBuildMode()) return;
    if (tool !== 'move_group') {
      this.cancelCreativeGroupMove();
    }
    if (tool !== 'pave_street' && this.creativeActiveStreetPoints.length > 0) {
      this.cancelStreetStroke();
    }
    this.creativeToolMode = tool;
    this.buildingManager.placementCancelled = tool !== 'place';
    if (tool === 'place') {
      this.updateBuildingAim();
    }
    const labels: Record<CreativeToolMode, string> = {
      place: 'Colocar Peças',
      select: 'Selecionar / Grupo',
      move_group: 'Mover Grupo [M]',
      inspect: 'Inspecionar Peça [I]',
      pave_street: 'Traçar Rua / Viela [P]',
      pave_plaza: 'Demarcar Praça / Largo',
      chop_tree: 'Machado (Derrubar Árvores)',
      place_blueprint: 'Instanciar Blueprint',
    };
    this.setCreativeStatus(`Ferramenta: ${labels[tool]}`, 1.8);
  }

  public setCreativeRotationAxis(axis: RotationAxis): void {
    this.buildingManager.setRotationAxis(axis);
    this.emitCreativeHud(true);
  }

  public cycleCreativeRotationAxis(): void {
    this.buildingManager.cycleRotationAxis();
    this.emitCreativeHud(true);
  }

  public resetCreativeRotationAxes(): void {
    this.buildingManager.resetExtraAxes();
    this.buildingManager.quarterSteps = 0;
    this.buildingManager.freeAngleRad = 0;
    this.updateBuildingAim();
    this.emitCreativeHud(true);
  }

  public toggleCreativeAllowFloating(): void {
    const next = !this.buildingManager.creativeAllowFloating;
    this.buildingManager.setCreativeOptions({
      enabled: true,
      allowFloating: next,
      maxReach: CREATIVE_MAX_REACH,
    });
    this.setCreativeStatus(
      next ? 'Peças suspensas livres ativadas [H]' : 'Validação estrutural de apoio ativada [H]',
      2.2,
    );
  }

  public toggleCreativeNoclip(): void {
    this.creativeNoclip = !this.creativeNoclip;
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(
      this.creativeNoclip ? 'Modo atravessar (Noclip) ativado [N]' : 'Colisão de voo restaurada [N]',
      2.0,
    );
  }

  public setCreativeFlySpeed(speed: number): void {
    this.creativeFlySpeed = Number(clamp(speed, 0.25, 4.0).toFixed(2));
    this.scheduleFreeBuildPersistence();
    this.emitCreativeHud(true);
  }

  public selectConnectedCluster(seedId?: string): void {
    const targetId = seedId ?? this.creativeSelectedIds[0] ?? this.buildingManager.targetBuilding?.id;
    if (!targetId) {
      this.setCreativeStatus('Aponte ou selecione uma peça primeiro.', 2.0);
      return;
    }
    const cluster = this.buildingManager.getConnectedClusterIds(targetId);
    this.creativeSelectedIds = cluster;
    this.buildingManager.setSelectedPieceIds(cluster);
    this.setCreativeStatus(`Grupo conectado selecionado: ${cluster.length} peça(s).`, 2.2);
  }

  public clearCreativeSelection(): void {
    this.cancelCreativeGroupMove();
    this.creativeSelectedIds = [];
    this.creativeInspectedPiece = null;
    this.buildingManager.setSelectedPieceIds([]);
    this.emitCreativeHud(true);
  }

  public deleteCreativeSelectionOrTarget(): void {
    if (!this.isFreeBuildMode()) return;
    if (this.creativeSelectedIds.length > 0) {
      const removed = this.buildingManager.removeBatchByIds(this.creativeSelectedIds);
      if (removed.length > 0) {
        this.creativeUndoHistory.push({
          kind: 'remove_pieces',
          label: `Remover ${removed.length} peça(s)`,
          pieces: removed,
        });
        this.operationRecorder.record(
          'remove_piece',
          `Removeu grupo de ${removed.length} peça(s)`,
          {
            pieceIds: removed.map((p) => p.pieceId),
            instanceIds: removed.map((p) => p.id),
          },
        );
        this.creativeSelectedIds = [];
        this.creativeInspectedPiece = null;
        this.sound.playBuildRemove();
        this.atmosphere.markShadowDirty();
        this.syncUrbanAnalysis();
        this.scheduleFreeBuildPersistence();
        this.setCreativeStatus(`${removed.length} peça(s) removida(s).`, 2.0);
      }
      return;
    }
    this.handleBuildRemove();
  }

  public duplicateCreativeSelection(offset = { x: 4, y: 0, z: 0 }): void {
    if (!this.isFreeBuildMode()) return;
    const ids =
      this.creativeSelectedIds.length > 0
        ? this.creativeSelectedIds
        : this.buildingManager.targetBuilding
          ? this.buildingManager.getConnectedClusterIds(this.buildingManager.targetBuilding.id)
          : [];
    if (ids.length === 0) {
      this.setCreativeStatus('Selecione peças ou aponte para uma obra para duplicar.', 2.2);
      return;
    }
    const copies = this.buildingManager.duplicateIds(ids, offset);
    if (copies.length > 0) {
      this.creativeSelectedIds = copies.map((c) => c.id);
      this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
      this.creativeUndoHistory.push({
        kind: 'add_pieces',
        label: `Duplicar ${copies.length} peça(s)`,
        pieces: copies,
      });
      this.operationRecorder.record(
        'duplicate_group',
        `Duplicou conjunto de ${copies.length} peça(s)`,
        {
          pieceIds: copies.map((c) => c.pieceId),
          instanceIds: copies.map((c) => c.id),
          offset,
        },
      );
      this.sound.playBuildPlace();
      this.atmosphere.markShadowDirty();
      this.syncUrbanAnalysis();
      this.scheduleFreeBuildPersistence();
      this.setCreativeStatus(`${copies.length} peça(s) duplicada(s).`, 2.2);
    }
  }

  public startCreativeGroupMove(): void {
    if (!this.isFreeBuildMode()) return;
    if (this.creativeSelectedIds.length === 0 && this.buildingManager.targetBuilding) {
      this.selectConnectedCluster(this.buildingManager.targetBuilding.id);
    }
    this.setCreativeTool('move_group');
    const hit = this.raycastCreativeCursor();
    if (hit && this.creativeSelectedIds.length > 0) {
      this.beginCreativeMoveFromOrigin(hit.point);
    }
  }

  private beginCreativeMoveFromOrigin(origin: { x: number; y: number; z: number }): void {
    const idSet = new Set(this.creativeSelectedIds);
    const snapshots = this.buildingManager.structures
      .filter((s) => idSet.has(s.id))
      .map((s) => ({
        id: s.id,
        position: { ...s.position },
        yaw: s.yaw,
        pitch: s.pitch ?? 0,
        roll: s.roll ?? 0,
      }));
    if (snapshots.length === 0) return;
    this.creativeMovingOrigin = { ...origin, y: origin.y + this.buildingManager.heightOffset };
    this.creativeMovingSnapshots = snapshots;
    this.setCreativeStatus(`Movendo ${snapshots.length} peça(s): clique para confirmar.`, 2.6);
  }

  private confirmCreativeGroupMove(hitPoint: { x: number; y: number; z: number }): void {
    if (!this.creativeMovingOrigin || this.creativeMovingSnapshots.length === 0) return;
    const dx = hitPoint.x - this.creativeMovingOrigin.x;
    const dy = hitPoint.y + this.buildingManager.heightOffset - this.creativeMovingOrigin.y;
    const dz = hitPoint.z - this.creativeMovingOrigin.z;
    const after = this.creativeMovingSnapshots.map((s) => ({
      id: s.id,
      position: {
        x: Math.round((s.position.x + dx) * 1000) / 1000,
        y: Math.round((s.position.y + dy) * 1000) / 1000,
        z: Math.round((s.position.z + dz) * 1000) / 1000,
      },
      yaw: s.yaw,
      pitch: s.pitch,
      roll: s.roll,
    }));
    this.buildingManager.applyTransforms(after);
    this.creativeUndoHistory.push({
      kind: 'transform_pieces',
      label: `Mover ${after.length} peça(s)`,
      before: this.creativeMovingSnapshots.map((s) => ({ ...s, position: { ...s.position } })),
      after,
    });
    this.operationRecorder.record(
      'move_group',
      `Moveu grupo de ${after.length} peça(s)`,
      {
        instanceIds: after.map((a) => a.id),
        offset: { x: dx, y: dy, z: dz },
      },
    );
    this.creativeMovingOrigin = null;
    this.creativeMovingSnapshots = [];
    this.sound.playBuildPlace();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus('Grupo reposicionado.', 1.8);
  }

  private cancelCreativeGroupMove(): void {
    if (this.creativeMovingSnapshots.length > 0) {
      this.buildingManager.applyTransforms(this.creativeMovingSnapshots);
    }
    this.creativeMovingOrigin = null;
    this.creativeMovingSnapshots = [];
  }

  public rotateCreativeSelectionOrPreview(reverse = false): void {
    if (!this.isFreeBuildMode()) return;
    if (this.creativeToolMode !== 'place' && this.creativeSelectedIds.length > 0) {
      const idSet = new Set(this.creativeSelectedIds);
      const selected = this.buildingManager.structures.filter((s) => idSet.has(s.id));
      if (selected.length === 0) return;

      const stepRad =
        (reverse ? -1 : 1) *
        (this.buildingManager.activeRotationAxis === 'yaw' && this.buildingManager.snapEnabled
          ? Math.PI * 0.5
          : Math.PI / 12);

      const cx = selected.reduce((acc, s) => acc + s.position.x, 0) / selected.length;
      const cz = selected.reduce((acc, s) => acc + s.position.z, 0) / selected.length;
      const axis = this.buildingManager.activeRotationAxis;

      const before = selected.map((s) => ({
        id: s.id,
        position: { ...s.position },
        yaw: s.yaw,
        pitch: s.pitch ?? 0,
        roll: s.roll ?? 0,
      }));
      const after = before.map((b) => {
        if (axis === 'yaw') {
          const rx = b.position.x - cx;
          const rz = b.position.z - cz;
          const cos = Math.cos(stepRad);
          const sin = Math.sin(stepRad);
          return {
            id: b.id,
            position: {
              x: Math.round((cx + rx * cos + rz * sin) * 1000) / 1000,
              y: b.position.y,
              z: Math.round((cz - rx * sin + rz * cos) * 1000) / 1000,
            },
            yaw: b.yaw + stepRad,
            pitch: b.pitch,
            roll: b.roll,
          };
        }
        return {
          id: b.id,
          position: { ...b.position },
          yaw: b.yaw,
          pitch: axis === 'pitch' ? b.pitch + stepRad : b.pitch,
          roll: axis === 'roll' ? b.roll + stepRad : b.roll,
        };
      });

      this.buildingManager.applyTransforms(after);
      this.creativeUndoHistory.push({
        kind: 'transform_pieces',
        label: `Rotacionar ${after.length} peça(s)`,
        before,
        after,
      });
      this.operationRecorder.record(
        'rotate_pieces',
        `Rotacionou ${after.length} peça(s) no eixo ${axis}`,
        { instanceIds: after.map((a) => a.id) },
      );
      this.sound.playBuildSnap();
      this.atmosphere.markShadowDirty();
      this.scheduleFreeBuildPersistence();
      this.emitCreativeHud(true);
      return;
    }
    this.handleBuildRotate(reverse);
  }

  public creativeUndo(): void {
    if (!this.isFreeBuildMode()) return;
    const entry = this.creativeUndoHistory.popUndo();
    if (!entry) return;

    if (entry.kind === 'add_pieces') {
      this.buildingManager.removeBatchByIds(entry.pieces.map((p) => p.id));
      this.creativeSelectedIds = [];
    } else if (entry.kind === 'remove_pieces') {
      this.buildingManager.mountExternalStructures(entry.pieces);
    } else if (entry.kind === 'transform_pieces') {
      this.buildingManager.applyTransforms(entry.before);
    } else if (entry.kind === 'add_street') {
      const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
      paving.streets = paving.streets.filter((s) => s.id !== entry.street.id);
      this.world.setFreeBuildPaving(paving);
      const b = computeStreetWorldBounds(entry.street);
      this.chunkStreamer.invalidateWorldBounds(b.minX, b.maxX, b.minZ, b.maxZ);
    } else if (entry.kind === 'add_plaza') {
      const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
      paving.plazas = paving.plazas.filter((p) => p.id !== entry.plaza.id);
      this.world.setFreeBuildPaving(paving);
      const b = computePlazaWorldBounds(entry.plaza);
      this.chunkStreamer.invalidateWorldBounds(b.minX, b.maxX, b.minZ, b.maxZ);
    }

    this.sound.playBuildSnap();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Desfeito: ${entry.label}`, 1.8);
  }

  public creativeRedo(): void {
    if (!this.isFreeBuildMode()) return;
    const entry = this.creativeUndoHistory.popRedo();
    if (!entry) return;

    if (entry.kind === 'add_pieces') {
      this.buildingManager.mountExternalStructures(entry.pieces);
    } else if (entry.kind === 'remove_pieces') {
      this.buildingManager.removeBatchByIds(entry.pieces.map((p) => p.id));
    } else if (entry.kind === 'transform_pieces') {
      this.buildingManager.applyTransforms(entry.after);
    } else if (entry.kind === 'add_street') {
      const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
      paving.streets = [...paving.streets, entry.street];
      this.world.setFreeBuildPaving(paving);
      const b = computeStreetWorldBounds(entry.street);
      this.chunkStreamer.invalidateWorldBounds(b.minX, b.maxX, b.minZ, b.maxZ);
    } else if (entry.kind === 'add_plaza') {
      const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
      paving.plazas = [...paving.plazas, entry.plaza];
      this.world.setFreeBuildPaving(paving);
      const b = computePlazaWorldBounds(entry.plaza);
      this.chunkStreamer.invalidateWorldBounds(b.minX, b.maxX, b.minZ, b.maxZ);
    }

    this.sound.playBuildSnap();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Refeito: ${entry.label}`, 1.8);
  }

  public setStreetConfig(opts: {
    hierarchy?: StreetHierarchyKind;
    surface?: PavingSurfaceKind;
    width?: number;
  }): void {
    if (opts.hierarchy) {
      this.creativeStreetHierarchy = opts.hierarchy;
      if (opts.width === undefined) {
        this.creativeStreetWidth =
          opts.hierarchy === 'avenida'
            ? 7.2
            : opts.hierarchy === 'rua_principal'
              ? 4.8
              : opts.hierarchy === 'rua_secundaria'
                ? 3.4
                : 2.2;
      }
    }
    if (opts.surface) this.creativePavingSurface = opts.surface;
    if (opts.width !== undefined) this.creativeStreetWidth = clamp(opts.width, 1.6, 12);
    this.emitCreativeHud(true);
  }

  public setPlazaConfig(opts: { surface?: PavingSurfaceKind; radius?: number }): void {
    if (opts.surface) this.creativePavingSurface = opts.surface;
    if (opts.radius !== undefined) this.creativePlazaRadius = clamp(opts.radius, 3.5, 28);
    this.emitCreativeHud(true);
  }

  public addStreetVertex(x: number, z: number): void {
    if (!this.isFreeBuildMode()) return;
    this.creativeActiveStreetPoints.push({
      x: Math.round(x * 100) / 100,
      z: Math.round(z * 100) / 100,
    });
    this.sound.playBuildSnap();
    this.updateStreetPreviewLine();
    this.setCreativeStatus(
      this.creativeActiveStreetPoints.length === 1
        ? 'Ponto inicial da rua marcado. Clique em outros pontos e pressione Enter para concluir.'
        : `${this.creativeActiveStreetPoints.length} vértices marcados (Enter ou "Concluir Rua" para pavimentar).`,
      2.6,
    );
  }

  public finishStreetStroke(customName?: string): FreeBuildStreetStroke | null {
    if (!this.isFreeBuildMode() || this.creativeActiveStreetPoints.length < 2) {
      this.setCreativeStatus('Marque ao menos 2 pontos para pavimentar uma rua.', 2.2);
      return null;
    }
    const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
    const idx = paving.streets.length + 1;
    const stroke: FreeBuildStreetStroke = {
      id: `street_${Date.now()}_${idx}`,
      name: customName?.trim() || `Via ${idx} (${this.creativeStreetHierarchy})`,
      hierarchy: this.creativeStreetHierarchy,
      surfaceKind: this.creativePavingSurface,
      width: this.creativeStreetWidth,
      points: this.creativeActiveStreetPoints.map((pt) => ({ ...pt })),
      createdAt: Date.now(),
    };
    paving.streets = [...paving.streets, stroke];
    this.world.setFreeBuildPaving(paving);
    this.creativeActiveStreetPoints = [];
    this.clearStreetPreviewLine();

    const bounds = computeStreetWorldBounds(stroke);
    this.chunkStreamer.invalidateWorldBounds(bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ);
    for (const pt of stroke.points) {
      const ey = this.world.getElevationAt(pt.x, pt.z);
      this.vegetationStreamer.removeInstancesNear(pt.x, ey, pt.z, stroke.width * 0.65);
    }

    this.creativeUndoHistory.push({
      kind: 'add_street',
      label: `Pavimentar ${stroke.name}`,
      street: stroke,
    });
    this.operationRecorder.record('pave_street', `Pavimentou ${stroke.name}`, {
      streetId: stroke.id,
      label: stroke.name,
    });
    this.sound.playTerraformFill();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Rua "${stroke.name}" pavimentada sobre o terreno.`, 2.4);
    return stroke;
  }

  public cancelStreetStroke(): void {
    this.creativeActiveStreetPoints = [];
    this.clearStreetPreviewLine();
    this.emitCreativeHud(true);
  }

  public pavePlazaAt(x: number, z: number, customName?: string): FreeBuildPlazaArea {
    const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
    const idx = paving.plazas.length + 1;
    const plaza: FreeBuildPlazaArea = {
      id: `plaza_${Date.now()}_${idx}`,
      name: customName?.trim() || `Praça ${idx}`,
      surfaceKind: this.creativePavingSurface,
      centerX: Math.round(x * 100) / 100,
      centerZ: Math.round(z * 100) / 100,
      radius: this.creativePlazaRadius,
      createdAt: Date.now(),
    };
    paving.plazas = [...paving.plazas, plaza];
    this.world.setFreeBuildPaving(paving);

    const bounds = computePlazaWorldBounds(plaza);
    this.chunkStreamer.invalidateWorldBounds(bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ);
    const ey = this.world.getElevationAt(plaza.centerX, plaza.centerZ);
    this.vegetationStreamer.removeInstancesNear(plaza.centerX, ey, plaza.centerZ, plaza.radius + 0.6);

    this.creativeUndoHistory.push({
      kind: 'add_plaza',
      label: `Demarcar ${plaza.name}`,
      plaza,
    });
    this.operationRecorder.record('pave_plaza', `Pavimentou ${plaza.name}`, {
      plazaId: plaza.id,
      label: plaza.name,
    });
    this.sound.playTerraformFill();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`${plaza.name} (${plaza.radius}m) demarcada.`, 2.4);
    return plaza;
  }

  private updateStreetPreviewLine(): void {
    if (this.creativeToolMode !== 'pave_street' || this.creativeActiveStreetPoints.length === 0) {
      this.clearStreetPreviewLine();
      return;
    }
    const pts = [...this.creativeActiveStreetPoints];
    const hit = this.raycastCreativeCursor();
    if (hit) {
      pts.push({ x: hit.point.x, z: hit.point.z });
    }
    const positions = new Float32Array(pts.length * 3);
    for (let i = 0; i < pts.length; i++) {
      const px = pts[i].x;
      const pz = pts[i].z;
      const py = this.world.getElevationAt(px, pz) + 0.45;
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
    }
    if (!this.streetPreviewGeo) {
      this.streetPreviewGeo = new THREE.BufferGeometry();
    }
    this.streetPreviewGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (!this.streetPreviewMat) {
      this.streetPreviewMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    }
    if (!this.streetPreviewLine) {
      this.streetPreviewLine = new THREE.Line(this.streetPreviewGeo, this.streetPreviewMat);
      this.streetPreviewLine.frustumCulled = false;
      this.streetPreviewLine.renderOrder = 8;
      this.scene.add(this.streetPreviewLine);
    }
  }

  private clearStreetPreviewLine(): void {
    if (this.streetPreviewLine && this.scene) {
      this.scene.remove(this.streetPreviewLine);
    }
    this.streetPreviewLine = null;
    this.streetPreviewGeo?.dispose();
    this.streetPreviewGeo = null;
    this.streetPreviewMat?.dispose();
    this.streetPreviewMat = null;
  }

  public selectBlueprintForPlacement(blueprintId: string | null): void {
    if (!this.isFreeBuildMode()) return;
    this.creativeActiveBlueprintId = blueprintId;
    if (blueprintId) {
      this.closeBuildingCatalog();
      this.setCreativeTool('place_blueprint');
      const bp = this.knowledgeBase?.getBlueprintById(blueprintId);
      if (bp) {
        this.setCreativeStatus(`Blueprint "${bp.name}" pronto: clique no terreno para instanciar.`, 2.8);
      }
    } else {
      this.setCreativeTool('place');
    }
  }

  public placeBlueprintAt(x: number, y: number, z: number, yaw = 0): BuildingInstance[] {
    if (!this.isFreeBuildMode() || !this.creativeActiveBlueprintId || !this.knowledgeBase) {
      return [];
    }
    const bp = this.knowledgeBase.getBlueprintById(this.creativeActiveBlueprintId);
    if (!bp) {
      this.setCreativeStatus('Blueprint selecionado não encontrado.', 2.2);
      return [];
    }
    const instances = instantiateArchitecturalBlueprint(
      bp,
      { x, y, z, yaw },
      () => this.buildingManager.allocateNextId(),
    );
    this.buildingManager.mountExternalStructures(instances);
    this.creativeSelectedIds = instances.map((i) => i.id);
    this.buildingManager.setSelectedPieceIds(this.creativeSelectedIds);
    this.creativeUndoHistory.push({
      kind: 'add_pieces',
      label: `Instanciar ${bp.name}`,
      pieces: instances,
    });
    this.operationRecorder.record(
      'instantiate_blueprint',
      `Instanciou blueprint "${bp.name}" (${instances.length} peças)`,
      {
        blueprintId: bp.id,
        instanceIds: instances.map((i) => i.id),
        positions: [{ x, y, z }],
        label: bp.name,
      },
    );
    this.sound.playBuildPlace();
    this.atmosphere.markShadowDirty();
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Blueprint "${bp.name}" instanciado (${instances.length} peças).`, 2.4);
    return instances;
  }

  public registerSelectedAsBlueprint(input: {
    name: string;
    category?: ArchitecturalCategoryTag;
    functionLabel?: string;
    notes?: string;
  }): LearnedArchitecturalBlueprint | null {
    if (!this.isFreeBuildMode() || !this.knowledgeBase) return null;
    const ids =
      this.creativeSelectedIds.length > 0
        ? this.creativeSelectedIds
        : this.buildingManager.targetBuilding
          ? this.buildingManager.getConnectedClusterIds(this.buildingManager.targetBuilding.id)
          : [];
    const idSet = new Set(ids);
    const pieces =
      idSet.size > 0
        ? this.buildingManager.structures.filter((s) => idSet.has(s.id))
        : this.buildingManager.structures;
    if (pieces.length === 0) {
      this.setCreativeStatus('Nenhuma peça selecionada ou construída para registrar.', 2.4);
      return null;
    }

    const bp = extractArchitecturalBlueprint({
      id: `bp_${Date.now()}`,
      name: input.name,
      category: input.category,
      functionLabel: input.functionLabel,
      notes: input.notes,
      pieces,
      allStructures: this.buildingManager.structures,
      paving: this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] },
      world: this.world,
      sourceSeed: this.world.getSeed(),
    });
    this.knowledgeBase.registerArchitecturalBlueprint(bp);
    this.operationRecorder.record(
      'register_knowledge',
      `Registrou blueprint arquitetônico "${bp.name}"`,
      {
        blueprintId: bp.id,
        knowledgeType: 'architectural',
        label: bp.name,
      },
    );
    this.syncUrbanAnalysis();
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Obra "${bp.name}" registrada no Conhecimento Arquitetônico.`, 2.8);
    return bp;
  }

  public registerNeighborhoodPattern(input: {
    name: string;
    districtRole: LearnedNeighborhoodPattern['districtRole'];
    notes?: string;
  }): LearnedNeighborhoodPattern | null {
    if (!this.isFreeBuildMode() || !this.knowledgeBase) return null;
    this.syncUrbanAnalysis();
    const urban = this.knowledgeBase.getUrbanisticKnowledge();
    const arch = this.knowledgeBase.getArchitecturalKnowledge();
    if (urban.lots.length === 0 && urban.streets.length === 0 && urban.plazas.length === 0) {
      this.setCreativeStatus('Construa edificações, ruas ou praças antes de registrar um bairro.', 2.6);
      return null;
    }
    const pattern = extractNeighborhoodPattern({
      id: `neigh_${Date.now()}`,
      name: input.name,
      districtRole: input.districtRole,
      notes: input.notes,
      blueprints: arch.blueprints,
      lots: urban.lots,
      streets: urban.streets,
      plazas: urban.plazas,
    });
    this.knowledgeBase.registerNeighborhoodPattern(pattern);
    this.operationRecorder.record(
      'register_knowledge',
      `Registrou padrão de bairro "${pattern.name}"`,
      {
        knowledgeType: 'neighborhood',
        label: pattern.name,
      },
    );
    this.scheduleFreeBuildPersistence();
    this.setCreativeStatus(`Padrão urbanístico "${pattern.name}" registrado.`, 2.8);
    return pattern;
  }

  public deleteBlueprint(id: string): boolean {
    if (!this.knowledgeBase) return false;
    const removed = this.knowledgeBase.deleteBlueprint(id);
    if (removed) {
      if (this.creativeActiveBlueprintId === id) {
        this.creativeActiveBlueprintId = null;
        if (this.creativeToolMode === 'place_blueprint') {
          this.setCreativeTool('place');
        }
      }
      this.emitCreativeHud(true);
    }
    return removed;
  }

  public deleteNeighborhoodPattern(id: string): boolean {
    if (!this.knowledgeBase) return false;
    const removed = this.knowledgeBase.deleteNeighborhoodPattern(id);
    if (removed) {
      this.emitCreativeHud(true);
    }
    return removed;
  }

  private syncUrbanAnalysis(): void {
    if (!this.isFreeBuildMode() || !this.knowledgeBase) return;
    const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
    const layout = analyzeUrbanLayout(
      this.buildingManager.structures,
      paving,
      this.world,
      this.knowledgeBase.getArchitecturalKnowledge().blueprints,
    );
    this.knowledgeBase.syncObservedUrbanLayout(layout);
  }

  public getKnowledgeBase(): CivilizationKnowledgeBase | null {
    return this.knowledgeBase;
  }

  public getOperations() {
    return this.operationRecorder.getEvents();
  }

  public getCreativeSnapshot(): CreativeHudSnapshot {
    const paving = this.world.getFreeBuildPaving() ?? { streets: [], plazas: [] };
    const arch = this.knowledgeBase?.getArchitecturalKnowledge();
    const urban = this.knowledgeBase?.getUrbanisticKnowledge();
    const activeBp = this.creativeActiveBlueprintId
      ? this.knowledgeBase?.getBlueprintById(this.creativeActiveBlueprintId) ?? null
      : null;
    const camPos = this.cameraController.getPosition();
    const ops = this.operationRecorder.getEvents();

    return {
      enabled: this.isFreeBuildMode(),
      toolMode: this.creativeToolMode,
      rotationAxis: this.buildingManager.activeRotationAxis,
      allowFloating: this.buildingManager.creativeAllowFloating,
      snapEnabled: this.buildingManager.snapEnabled,
      noclip: this.creativeNoclip,
      flySpeedMultiplier: this.creativeFlySpeed,
      walkTestMode: this.exploreMode === 'character',
      canUndo: this.creativeUndoHistory.canUndo(),
      canRedo: this.creativeUndoHistory.canRedo(),
      selectedIds: [...this.creativeSelectedIds],
      selectedCount: this.creativeSelectedIds.length,
      movingGroup: this.creativeMovingSnapshots.length > 0,
      inspectedPiece: this.creativeInspectedPiece,
      activeBlueprintId: activeBp?.id ?? null,
      activeBlueprintName: activeBp?.name ?? null,
      streetHierarchy: this.creativeStreetHierarchy,
      pavingSurface: this.creativePavingSurface,
      streetWidth: this.creativeStreetWidth,
      plazaRadius: this.creativePlazaRadius,
      activeStreetPointsCount: this.creativeActiveStreetPoints.length,
      streetsCount: paving.streets.length,
      plazasCount: paving.plazas.length,
      operationsCount: ops.length,
      recentOperations: ops.slice(-12).reverse(),
      learnedBlueprintsCount: arch?.blueprints.length ?? 0,
      architecturalPatternsCount: arch?.patterns.length ?? 0,
      neighborhoodPatternsCount: urban?.neighborhoodPatterns.length ?? 0,
      knowledgeVersion: this.knowledgeBase?.getVersion() ?? 0,
      cameraPos: {
        x: Math.round(camPos.x),
        y: Math.round(camPos.y),
        z: Math.round(camPos.z),
      },
      statusMessage: this.creativeStatusMessage,
    };
  }

  private emitCreativeHud(force = false): void {
    if (!this.isFreeBuildMode() || !this.onCreativeHudUpdate) return;
    const snap = this.getCreativeSnapshot();
    const dirtyKey = `${snap.toolMode}|${snap.rotationAxis}|${snap.allowFloating}|${snap.snapEnabled}|${snap.noclip}|${snap.flySpeedMultiplier}|${snap.walkTestMode}|${snap.canUndo}|${snap.canRedo}|${snap.selectedCount}|${snap.movingGroup}|${snap.inspectedPiece?.id ?? ''}|${snap.activeBlueprintId ?? ''}|${snap.streetHierarchy}|${snap.pavingSurface}|${snap.streetWidth}|${snap.plazaRadius}|${snap.activeStreetPointsCount}|${snap.streetsCount}|${snap.plazasCount}|${snap.operationsCount}|${snap.knowledgeVersion}|${snap.cameraPos.x},${snap.cameraPos.y},${snap.cameraPos.z}|${snap.statusMessage ?? ''}|${this.buildingManager.catalogOpen}|${this.buildingManager.selectedBarIndex}`;
    if (!force && dirtyKey === this.lastCreativeHudDirtyKey) return;
    this.lastCreativeHudDirtyKey = dirtyKey;
    this.onCreativeHudUpdate(snap);
  }

  public dispose(): void {
    this.disposed = true;
    this.saveWorldPlayerPersistence(true, !this.player.alive);
    if (!this.isFreeBuildMode()) {
      this.openWorldBuildings.save();
      this.deathBackpackStore.save();
      this.openWorldChests.save();
      this.campfireStore.save();
    }
    this.flushFreeBuildPersistence();
    this.clearStreetPreviewLine();
    this.mapSystem.flushPersistence();
    this.world.getCivilizations().flushPersistence();
    this.flushTerraformingPersistence();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    dom.removeEventListener('wheel', this.boundWheel);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('beforeunload', this.boundBeforeUnload);
    window.removeEventListener('pagehide', this.boundPageHide);

    this.input.dispose();
    this.sound.dispose();
    this.selectionOutline.dispose();
    this.cameraEnv.dispose();
    this.buildingManager.dispose();
    this.terraformingRenderer.dispose();
    this.resourceNodeRenderer.dispose();
    this.workbenchRenderer.dispose();
    this.deathBackpackRenderer.dispose();
    this.starterProgressionRenderer.dispose();
    this.animController.dispose();
    this.heroRig.dispose();
    this.faunaRenderer.dispose();
    this.localLights.dispose();
    this.sunShafts.dispose();
    this.groundMist.dispose();
    this.settlementStreamer.dispose();
    this.vegetationStreamer.dispose();
    this.quadTerrain.dispose();
    this.chunkStreamer.dispose();
    this.inlandWater.dispose();
    this.oceanMatHandle.dispose();
    this.postProcessing.dispose();
    this.atmosphere.dispose();
    if (this.gpuTimerGl) {
      if (this.gpuActiveQuery && this.gpuTimerExt) {
        this.gpuTimerGl.endQuery(this.gpuTimerExt.TIME_ELAPSED_EXT);
        this.gpuTimerGl.deleteQuery(this.gpuActiveQuery);
        this.gpuActiveQuery = null;
      }
      for (const q of this.gpuTimerPending) {
        this.gpuTimerGl.deleteQuery(q);
      }
      for (const q of this.gpuTimerQueries) {
        this.gpuTimerGl.deleteQuery(q);
      }
      this.gpuTimerPending.length = 0;
      this.gpuTimerQueries.length = 0;
    }
    this.stage1BasicMat?.dispose();
    Object.values(this.textures).forEach((t) => t.dispose());
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
