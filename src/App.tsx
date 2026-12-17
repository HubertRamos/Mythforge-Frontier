import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BuildingPieceId } from './game/building/buildingTypes';
import { WorldCameraScalePreset } from './game/camera/freeWorldCamera';
import { InventorySlotLocation } from './game/equipment/equipmentSystem';
import { BuildingCatalogModal } from './components/hud/BuildingCatalogModal';
import { HUDRoot } from './components/hud/HUDRoot';
import { CreativeModeHUD } from './components/creative/CreativeModeHUD';
import {
  CreativeKnowledgeModal,
  KnowledgeModalTab,
} from './components/creative/CreativeKnowledgeModal';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { CharacterCreatorScreen } from './components/character/CharacterCreatorScreen';
import { WorldExplorerHUD } from './components/world/WorldExplorerHUD';
import { WorldMapModal } from './components/world/WorldMapModal';
import {
  CharacterAppearanceConfig,
  createDefaultCharacterAppearance,
} from './game/character/characterAppearance';
import {
  loadCharacterAppearanceForSeed,
  saveCharacterAppearanceForSeed,
} from './game/character/characterAppearancePersistence';
import { createInitialBuildingHudSnapshot } from './game/building/buildingManager';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  FREE_BUILD_CONFIG,
} from './game/core/environmentConfig';
import { externalAssetLoader } from './game/assets/externalAssetLoader';
import { GameEngine } from './game/core/gameEngine';
import { HUDStateSnapshot } from './game/core/types';
import {
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  buildInventoryHudSnapshot,
  createInitialInventory,
  getEquippedItem,
  getEquippedWeaponDefinition,
} from './game/equipment/equipmentSystem';
import {
  ArchitecturalCategoryTag,
  CreativeHudSnapshot,
  CreativeToolMode,
  DEFAULT_FREE_BUILD_SPAWN,
  LearnedNeighborhoodPattern,
  PavingSurfaceKind,
  StreetHierarchyKind,
} from './game/learning/freeBuildTypes';
import {
  createEmptyArchitecturalStore,
  createEmptyUrbanisticStore,
} from './game/learning/knowledgeBase';
import { createSpecialAttackState } from './game/weapons/specialAttacks';
import { PLAYER_SPAWN, resolveArenaZoneAt } from './game/world/arenaData';
import { DEFAULT_WORLD_SEED } from './game/world/worldConfig';
import { AtmosphereQualityPreset } from './game/world/worldAtmosphere';
import { WorldEngine, WorldExplorerHudSnapshot } from './game/world/worldEngine';
import { MapLayerMode, MapMarkerCategory } from './game/world/worldMapSystem';

type ActiveExperience = 'title' | 'character_creator' | 'world' | 'free_build' | 'arena';

const _initInventory = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
const _initSpecials = createSpecialAttackState();
const _initEquippedItem = getEquippedItem(_initInventory);
const _initEquippedWeapon = getEquippedWeaponDefinition(_initInventory);

const INITIAL_HUD: HUDStateSnapshot = {
  phase: 'title',
  environmentMode: DEFAULT_TEST_ARENA_CONFIG.mode,
  environmentLabel: DEFAULT_TEST_ARENA_CONFIG.label,
  playerHp: 100,
  playerMaxHp: 100,
  playerLevel: null,
  playerCoins: 0,
  hotbarSlots: buildHotbarHudView(_initInventory),
  selectedHotbarIndex: _initInventory.selectedSlotIndex,
  equippedWeaponName: _initEquippedItem?.name ?? null,
  equippedWeaponCategory: _initEquippedWeapon?.category ?? null,
  equippedAbilities: buildEquippedAbilitiesHudView(_initInventory, _initSpecials),
  building: createInitialBuildingHudSnapshot(),
  starterQuest: null,
  questDialogueModal: null,
  merchantModal: null,
  rangedAim: {
    active: false,
    isDrawing: false,
    reticleX: 0.5,
    reticleY: 0.5,
    chargeRatio: 0,
    comboStep: 0,
    comboStepKind: null,
    blocked: false,
    predictedScreenX: null,
    predictedScreenY: null,
    targetDistance: null,
  },
  inventoryOpen: false,
  inventoryVersion: _initInventory.version,
  inventory: buildInventoryHudSnapshot(_initInventory),
  activeZoneLabel: resolveArenaZoneAt(PLAYER_SPAWN.x, PLAYER_SPAWN.z).name,
  isDefending: false,
  comboStep: 0,
  damageDealt: 0,
  damageTaken: 0,
  elapsedSeconds: 0,
  damagePopups: [],
};

const INITIAL_WORLD_SNAPSHOT: WorldExplorerHudSnapshot = {
  seed: DEFAULT_WORLD_SEED,
  exploreMode: 'aerial',
  isModeTransitioning: false,
  pointerLocked: false,
  cameraX: 0,
  cameraY: 4450,
  cameraZ: 3650,
  yawDeg: 0,
  pitchDeg: -51,
  isUnderwater: false,
  terrainElevationBelow: 0,
  activeContinentName: null,
  activeLandform: 'abyssal_plain',
  activeEcosystem: 'temperate_forest',
  activeEcosystemLabel: 'Oceano Aberto',
  playerX: null,
  playerY: null,
  playerZ: null,
  playerSpeed: 0,
  playerAnimState: null,
  playerIsGrounded: false,
  continents: [],
  civilizationTeleports: [],
  chunkStats: {
    loadedChunks: 0,
    loadedSections: 0,
    occludedSectionsSkipped: 0,
    frustumCulledSections: 0,
    pendingBuildCount: 0,
    lastBuildFrameMs: 0,
  },
  quadStats: {
    activeLeafNodes: 0,
    renderedTerrainMeshes: 0,
    renderedOceanMeshes: 0,
    frustumCulledNodes: 0,
    pendingTileBuilds: 0,
  },
  vegetationStats: {
    loadedSuperChunks: 0,
    pendingSuperChunks: 0,
    activeTrees: 0,
    activeUnderstory: 0,
    activeProps: 0,
    activeInstancedMeshes: 0,
    lastBuildMs: 0,
  },
  faunaStats: {
    loadedRegions: 0,
    cachedUnloadedRegions: 0,
    totalActors: 0,
    nearCount: 0,
    midCount: 0,
    farCount: 0,
    terrestrialCount: 0,
    aquaticCount: 0,
    flyingCount: 0,
    paused: false,
  },
  fps: 60,
  timeOfDay: 0.5,
  atmospherePreset: 'high',
  autoQualityEnabled: false,
  diagnosticsVisible: false,
  faunaDevOpen: false,
  faunaDebugOverlay: false,
  recoveryMode: false,
  recoveryFallbackReason: null,
  debugRenderStage: null,
  mapOpen: false,
  mapStats: {
    surfaceExploredCells: 0,
    subterraneanExploredCells: 0,
    totalGridCells: 65536,
    surfacePercent: 0,
    subterraneanPercent: 0,
    discoveredEntranceCount: 0,
    discoveredHallCount: 0,
    discoveredShaftCount: 0,
    discoveredSocietyCount: 0,
    discoveredSettlementCount: 0,
    markerCount: 0,
  },
  mapTelemetry: {
    x: 0,
    y: 4450,
    z: 3650,
    yawDeg: 0,
    surfaceElevation: 0,
    depthBelowSurface: 0,
    isUnderground: false,
    continentName: null,
    biomeLabel: 'Oceano Aberto',
    landformLabel: 'Planície Abissal',
    subterraneanLayer: null,
    subterraneanLayerLabel: null,
  },
  mapMarkers: [],
  starterQuest: null,
  questMarkers: [],
  perf: {
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    jsHeapMb: null,
    renderedVoxelChunks: 0,
    renderedVoxelSections: 0,
    renderedBuildings: 0,
    timings: {
      frameMs: 16.6,
      cpuUpdateMs: 0,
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
  },
};

const INITIAL_CREATIVE_HUD: CreativeHudSnapshot = {
  enabled: false,
  toolMode: 'place',
  rotationAxis: 'yaw',
  allowFloating: false,
  snapEnabled: true,
  noclip: false,
  flySpeedMultiplier: 1.0,
  walkTestMode: false,
  canUndo: false,
  canRedo: false,
  selectedIds: [],
  selectedCount: 0,
  movingGroup: false,
  inspectedPiece: null,
  activeBlueprintId: null,
  activeBlueprintName: null,
  streetHierarchy: 'rua_principal',
  pavingSurface: 'cobble',
  streetWidth: 4.6,
  plazaRadius: 9.0,
  activeStreetPointsCount: 0,
  streetsCount: 0,
  plazasCount: 0,
  operationsCount: 0,
  recentOperations: [],
  learnedBlueprintsCount: 0,
  architecturalPatternsCount: 0,
  neighborhoodPatternsCount: 0,
  knowledgeVersion: 0,
  cameraPos: { ...DEFAULT_FREE_BUILD_SPAWN },
  statusMessage: null,
};

function resolveInitialExperience(): {
  experience: ActiveExperience;
  seed: string;
} {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const autostart = params.get('autostart') === '1';
  const seed = params.get('seed') || DEFAULT_WORLD_SEED;

  if (mode === 'arena') {
    return { experience: 'arena', seed };
  }
  if (mode === 'free_build' || mode === 'creative') {
    return { experience: 'free_build', seed };
  }
  if (autostart || mode === 'world') {
    return { experience: 'world', seed };
  }
  return { experience: 'title', seed };
}

export default function App() {
  const initial = resolveInitialExperience();
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const arenaEngineRef = useRef<GameEngine | null>(null);
  const worldEngineRef = useRef<WorldEngine | null>(null);

  const [experience, setExperience] = useState<ActiveExperience>(initial.experience);
  const [worldSeed, setWorldSeed] = useState<string>(initial.seed);
  const [creatorInitialAppearance, setCreatorInitialAppearance] =
    useState<CharacterAppearanceConfig>(() => createDefaultCharacterAppearance());
  const worldSeedRef = useRef<string>(initial.seed);
  const experienceRef = useRef<ActiveExperience>(initial.experience);
  const [hud, setHud] = useState<HUDStateSnapshot>(INITIAL_HUD);
  const [worldHud, setWorldHud] = useState<HUDStateSnapshot>(INITIAL_HUD);
  const [creativeHud, setCreativeHud] = useState<CreativeHudSnapshot>(INITIAL_CREATIVE_HUD);
  const [knowledgeModalOpen, setKnowledgeModalOpen] = useState(false);
  const [knowledgeModalTab, setKnowledgeModalTab] = useState<KnowledgeModalTab>('architectural');
  const [worldSnapshot, setWorldSnapshot] = useState<WorldExplorerHudSnapshot>({
    ...INITIAL_WORLD_SNAPSHOT,
    seed: initial.seed,
  });

  worldSeedRef.current = worldSeed;
  experienceRef.current = experience;

  const engineMode: 'arena' | 'free_build' | 'world' =
    experience === 'arena' ? 'arena' : experience === 'free_build' ? 'free_build' : 'world';

  useEffect(() => {
    void externalAssetLoader.preloadAll();
  }, []);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    if (engineMode === 'arena') {
      const engine = new GameEngine(mountEl, 'playing', (snapshot) => {
        setHud(snapshot);
      });
      arenaEngineRef.current = engine;

      return () => {
        engine.dispose();
        arenaEngineRef.current = null;
      };
    } else {
      const orbitMode =
        experienceRef.current === 'title' || experienceRef.current === 'character_creator';
      const isFreeBuild = engineMode === 'free_build';
      const engine = new WorldEngine(
        mountEl,
        worldSeedRef.current,
        orbitMode,
        (snap) => {
          setWorldSnapshot(snap);
        },
        (hudSnap) => {
          setWorldHud(hudSnap);
        },
        isFreeBuild
          ? {
              worldProfile: 'free_build',
              environmentConfig: FREE_BUILD_CONFIG,
              onCreativeHudUpdate: (cSnap) => {
                setCreativeHud(cSnap);
              },
            }
          : undefined,
      );
      worldEngineRef.current = engine;
      if (isFreeBuild) {
        setCreativeHud(engine.getCreativeSnapshot());
      } else {
        setCreativeHud(INITIAL_CREATIVE_HUD);
        setKnowledgeModalOpen(false);
      }

      return () => {
        engine.dispose();
        worldEngineRef.current = null;
      };
    }
  }, [engineMode]);

  useEffect(() => {
    if (experience !== 'free_build') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.code === 'Escape' && knowledgeModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        setKnowledgeModalOpen(false);
        return;
      }
      if (typing || e.repeat) return;
      if (e.code === 'KeyK') {
        e.preventDefault();
        e.stopPropagation();
        setKnowledgeModalTab('architectural');
        setKnowledgeModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [experience, knowledgeModalOpen]);

  const handleContinueWorld = useCallback(
    (seed: string) => {
      const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
      setWorldSeed(cleanSeed);
      worldSeedRef.current = cleanSeed;
      if (worldEngineRef.current && experienceRef.current !== 'free_build') {
        if (cleanSeed !== worldEngineRef.current.getWorldModel().getSeed()) {
          worldEngineRef.current.regenerateSeed(cleanSeed);
        }
        worldEngineRef.current.setTitleOrbitMode(false);
      }
      setExperience('world');
    },
    [],
  );

  const handleStartNewAdventure = useCallback((seed: string) => {
    const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
    setWorldSeed(cleanSeed);
    worldSeedRef.current = cleanSeed;
    setCreatorInitialAppearance(
      loadCharacterAppearanceForSeed(cleanSeed) ?? createDefaultCharacterAppearance(),
    );
    setExperience('character_creator');
  }, []);

  const handleConfirmCreator = useCallback(
    (confirmedAppearance: CharacterAppearanceConfig) => {
      const cleanSeed = worldSeedRef.current.trim() || DEFAULT_WORLD_SEED;
      saveCharacterAppearanceForSeed(cleanSeed, confirmedAppearance);
      if (worldEngineRef.current && experienceRef.current !== 'free_build') {
        if (cleanSeed !== worldEngineRef.current.getWorldModel().getSeed()) {
          worldEngineRef.current.regenerateSeed(cleanSeed);
        }
        worldEngineRef.current.startNewAdventure(confirmedAppearance);
      }
      setExperience('world');
    },
    [],
  );

  const handleBackFromCreator = useCallback(() => {
    setExperience('title');
  }, []);

  const handleStartFreeBuild = useCallback((seed: string) => {
    const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
    setWorldSeed(cleanSeed);
    worldSeedRef.current = cleanSeed;
    setKnowledgeModalOpen(false);
    setExperience('free_build');
  }, []);

  const handleStartArena = useCallback(() => {
    setExperience('arena');
  }, []);

  const handleReturnTitle = useCallback(() => {
    if (experience === 'world' && worldEngineRef.current) {
      worldEngineRef.current.setTitleOrbitMode(true);
    }
    setKnowledgeModalOpen(false);
    setExperience('title');
  }, [experience]);

  const handleFlyToScale = useCallback((preset: WorldCameraScalePreset) => {
    worldEngineRef.current?.flyToScale(preset);
  }, []);

  const handleFocusContinent = useCallback((index: number) => {
    worldEngineRef.current?.focusContinent(index);
  }, []);

  const handleTeleportToCivilization = useCallback((destinationId: string) => {
    worldEngineRef.current?.teleportToCivilizationPoint(destinationId);
  }, []);

  const handleRegenerateSeed = useCallback((seed: string) => {
    const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
    setWorldSeed(cleanSeed);
    worldEngineRef.current?.regenerateSeed(cleanSeed);
  }, []);

  const handleToggleExploreMode = useCallback(() => {
    worldEngineRef.current?.toggleExploreMode();
  }, []);

  const handleToggleMap = useCallback(() => {
    worldEngineRef.current?.toggleMap();
  }, []);

  const handleCloseMap = useCallback(() => {
    worldEngineRef.current?.closeMap();
  }, []);

  const handleCreateMapMarker = useCallback(
    (input: {
      name: string;
      category: MapMarkerCategory;
      layer: MapLayerMode;
      x: number;
      y: number;
      z: number;
    }) => {
      worldEngineRef.current?.createMapMarker(input);
    },
    [],
  );

  const handleRenameMapMarker = useCallback((id: string, nextName: string) => {
    worldEngineRef.current?.renameMapMarker(id, nextName);
  }, []);

  const handleUpdateMapMarkerCategory = useCallback(
    (id: string, category: MapMarkerCategory) => {
      worldEngineRef.current?.updateMapMarkerCategory(id, category);
    },
    [],
  );

  const handleDeleteMapMarker = useCallback((id: string) => {
    worldEngineRef.current?.deleteMapMarker(id);
  }, []);

  const handleToggleRecoveryMode = useCallback(() => {
    worldEngineRef.current?.toggleVisualRecoveryMode();
  }, []);

  const handleToggleDiagnostics = useCallback(() => {
    worldEngineRef.current?.toggleDiagnostics();
  }, []);

  const handleToggleFaunaDev = useCallback(() => {
    worldEngineRef.current?.toggleFaunaDevPanel();
  }, []);

  const getFaunaInspectorList = useCallback(() => {
    return worldEngineRef.current?.getFaunaInspectorList() ?? [];
  }, []);

  const handleSelectQuality = useCallback(
    (selection: AtmosphereQualityPreset | 'auto') => {
      worldEngineRef.current?.setQualitySelection(selection);
    },
    [],
  );

  const getActiveGameplayEngine = useCallback(() => {
    return experienceRef.current === 'arena' ? arenaEngineRef.current : worldEngineRef.current;
  }, []);

  const handleSelectHotbarSlot = useCallback(
    (slotIndex: number) => {
      getActiveGameplayEngine()?.selectHotbarSlotIndex(slotIndex);
    },
    [getActiveGameplayEngine],
  );
  const handleSelectBuildingBarSlot = useCallback(
    (slotIndex: number) => {
      getActiveGameplayEngine()?.selectBuildingBarSlot(slotIndex);
    },
    [getActiveGameplayEngine],
  );
  const handleSelectBuildingPiece = useCallback(
    (pieceId: BuildingPieceId) => {
      getActiveGameplayEngine()?.selectBuildingPiece(pieceId);
    },
    [getActiveGameplayEngine],
  );
  const handleToggleCatalog = useCallback(() => {
    getActiveGameplayEngine()?.toggleBuildingCatalog();
  }, [getActiveGameplayEngine]);
  const handleCloseCatalog = useCallback(() => {
    getActiveGameplayEngine()?.closeBuildingCatalog();
  }, [getActiveGameplayEngine]);
  const handleToggleSnap = useCallback(() => {
    getActiveGameplayEngine()?.toggleBuildingSnap();
  }, [getActiveGameplayEngine]);
  const handleExitBuildMode = useCallback(() => {
    getActiveGameplayEngine()?.selectHotbarSlotIndex(0);
  }, [getActiveGameplayEngine]);
  const handleToggleInventory = useCallback(() => {
    getActiveGameplayEngine()?.toggleInventory();
  }, [getActiveGameplayEngine]);
  const handleCloseInventory = useCallback(() => {
    getActiveGameplayEngine()?.closeInventory();
  }, [getActiveGameplayEngine]);
  const handleMoveInventorySlot = useCallback(
    (from: InventorySlotLocation, to: InventorySlotLocation) => {
      getActiveGameplayEngine()?.moveInventorySlot(from, to);
    },
    [getActiveGameplayEngine],
  );
  const handleSplitInventoryStack = useCallback(
    (from: InventorySlotLocation, to?: InventorySlotLocation) => {
      getActiveGameplayEngine()?.splitInventoryStack(from, to);
    },
    [getActiveGameplayEngine],
  );
  const handleQuickTransferInventorySlot = useCallback(
    (from: InventorySlotLocation) => {
      getActiveGameplayEngine()?.quickTransferInventorySlot(from);
    },
    [getActiveGameplayEngine],
  );
  const handleUseOrEquipInventorySlot = useCallback(
    (loc: InventorySlotLocation) => {
      getActiveGameplayEngine()?.useOrEquipInventorySlot(loc);
    },
    [getActiveGameplayEngine],
  );
  const handleCraftInventoryRecipe = useCallback(
    (recipeId: string) => {
      getActiveGameplayEngine()?.craftInventoryRecipe(recipeId);
    },
    [getActiveGameplayEngine],
  );
  const handleOpenBuildingFromInventory = useCallback(() => {
    getActiveGameplayEngine()?.openBuildingFromInventory();
  }, [getActiveGameplayEngine]);

  const showWorldGameplayHud =
    (experience === 'world' || experience === 'free_build') &&
    worldSnapshot.exploreMode === 'character' &&
    (worldHud.phase === 'playing' || worldHud.phase === 'paused');

  const handleOpenKnowledgeModal = useCallback((tab: KnowledgeModalTab = 'architectural') => {
    setKnowledgeModalTab(tab);
    setKnowledgeModalOpen(true);
  }, []);

  const knowledgeData = useMemo(() => {
    if (experience !== 'free_build') {
      return {
        architectural: createEmptyArchitecturalStore(),
        urbanistic: createEmptyUrbanisticStore(),
        operations: [] as ReturnType<WorldEngine['getOperations']>,
      };
    }
    const kb = worldEngineRef.current?.getKnowledgeBase();
    const ops = worldEngineRef.current?.getOperations() ?? [];
    return {
      architectural: kb ? kb.getArchitecturalKnowledge() : createEmptyArchitecturalStore(),
      urbanistic: kb ? kb.getUrbanisticKnowledge() : createEmptyUrbanisticStore(),
      operations: ops,
    };
    // Re-read whenever creative knowledge version, operations count, or modal open state changes
  }, [
    experience,
    knowledgeModalOpen,
    creativeHud.knowledgeVersion,
    creativeHud.operationsCount,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#161e27]">
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="w-full h-full"
      />

      {experience === 'title' && (
        <TitleScreen
          initialSeed={worldSeed}
          onContinueWorld={handleContinueWorld}
          onStartNewAdventure={handleStartNewAdventure}
          onStartFreeBuild={handleStartFreeBuild}
          onStartArena={handleStartArena}
        />
      )}

      {experience === 'character_creator' && (
        <CharacterCreatorScreen
          worldSeed={worldSeed}
          initialAppearance={creatorInitialAppearance}
          onConfirm={handleConfirmCreator}
          onBack={handleBackFromCreator}
        />
      )}

      {experience === 'world' && (
        <WorldExplorerHUD
          snapshot={worldSnapshot}
          onFlyToScale={handleFlyToScale}
          onFocusContinent={handleFocusContinent}
          onTeleportToCivilization={handleTeleportToCivilization}
          onRegenerateSeed={handleRegenerateSeed}
          onToggleExploreMode={handleToggleExploreMode}
          onToggleMap={handleToggleMap}
          onToggleRecoveryMode={handleToggleRecoveryMode}
          onToggleDiagnostics={handleToggleDiagnostics}
          onToggleFaunaDev={handleToggleFaunaDev}
          getFaunaInspectorList={getFaunaInspectorList}
          onSpawnDevFauna={(speciesId) => worldEngineRef.current?.spawnDevFauna(speciesId)}
          onSpawnDevScenario={(scenario) =>
            worldEngineRef.current?.spawnDevEcosystemScenario(scenario)
          }
          onClearDevFauna={() => worldEngineRef.current?.clearDevFauna()}
          onToggleFaunaAiPaused={(paused) => worldEngineRef.current?.setFaunaAiPaused(paused)}
          onToggleFaunaDebugOverlay={(enabled) =>
            worldEngineRef.current?.setFaunaDebugOverlayEnabled(enabled)
          }
          onSetDevFaunaOverride={(actorId, state) =>
            worldEngineRef.current?.setDevFaunaOverride(actorId, state)
          }
          onSetWorldTimeOfDay={(tod) => worldEngineRef.current?.setTimeOfDay(tod)}
          onSelectQuality={handleSelectQuality}
          onEnterArena={handleStartArena}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {experience === 'world' && (
        <WorldMapModal
          open={worldSnapshot.mapOpen}
          mapSystem={worldEngineRef.current?.getMapSystem() ?? null}
          telemetry={worldSnapshot.mapTelemetry}
          stats={worldSnapshot.mapStats}
          markers={worldSnapshot.mapMarkers}
          questMarkers={worldSnapshot.questMarkers}
          starterQuest={worldHud.starterQuest ?? worldSnapshot.starterQuest ?? null}
          onClose={handleCloseMap}
          onCreateMarker={handleCreateMapMarker}
          onRenameMarker={handleRenameMapMarker}
          onUpdateMarkerCategory={handleUpdateMapMarkerCategory}
          onDeleteMarker={handleDeleteMapMarker}
        />
      )}

      {experience === 'free_build' && (
        <CreativeModeHUD
          creative={creativeHud}
          building={worldHud.building}
          onSelectTool={(tool: CreativeToolMode) =>
            worldEngineRef.current?.setCreativeTool(tool)
          }
          onSelectBarSlot={handleSelectBuildingBarSlot}
          onToggleCatalog={handleToggleCatalog}
          onToggleSnap={handleToggleSnap}
          onToggleFloating={() => worldEngineRef.current?.toggleCreativeAllowFloating()}
          onCycleRotationAxis={() => worldEngineRef.current?.cycleCreativeRotationAxis()}
          onRotatePiece={() => worldEngineRef.current?.rotateCreativeSelectionOrPreview(false)}
          onToggleNoclip={() => worldEngineRef.current?.toggleCreativeNoclip()}
          onSetFlySpeed={(spd) => worldEngineRef.current?.setCreativeFlySpeed(spd)}
          onToggleWalkTest={handleToggleExploreMode}
          onUndo={() => worldEngineRef.current?.creativeUndo()}
          onRedo={() => worldEngineRef.current?.creativeRedo()}
          onSelectCluster={() => worldEngineRef.current?.selectConnectedCluster()}
          onClearSelection={() => worldEngineRef.current?.clearCreativeSelection()}
          onDuplicateSelection={() => worldEngineRef.current?.duplicateCreativeSelection()}
          onStartMoveGroup={() => worldEngineRef.current?.startCreativeGroupMove()}
          onDeleteSelection={() => worldEngineRef.current?.deleteCreativeSelectionOrTarget()}
          onSetStreetConfig={(opts: {
            hierarchy?: StreetHierarchyKind;
            surface?: PavingSurfaceKind;
            width?: number;
          }) => worldEngineRef.current?.setStreetConfig(opts)}
          onFinishStreet={() => worldEngineRef.current?.finishStreetStroke()}
          onCancelStreet={() => worldEngineRef.current?.cancelStreetStroke()}
          onSetPlazaConfig={(opts: { surface?: PavingSurfaceKind; radius?: number }) =>
            worldEngineRef.current?.setPlazaConfig(opts)
          }
          onClearBlueprint={() => worldEngineRef.current?.selectBlueprintForPlacement(null)}
          onOpenKnowledgeModal={handleOpenKnowledgeModal}
          onCloseInspection={() => worldEngineRef.current?.clearCreativeSelection()}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {experience === 'free_build' &&
        worldSnapshot.exploreMode === 'aerial' &&
        worldHud.building.catalogOpen && (
          <BuildingCatalogModal
            building={worldHud.building}
            onSelectPiece={handleSelectBuildingPiece}
            onClose={handleCloseCatalog}
            onToggleSnap={handleToggleSnap}
            onExitBuildMode={handleCloseCatalog}
            blueprints={knowledgeData.architectural.blueprints}
            activeBlueprintId={creativeHud.activeBlueprintId}
            onSelectBlueprint={(bpId) =>
              worldEngineRef.current?.selectBlueprintForPlacement(bpId)
            }
          />
        )}

      {experience === 'free_build' && (
        <CreativeKnowledgeModal
          open={knowledgeModalOpen}
          initialTab={knowledgeModalTab}
          architectural={knowledgeData.architectural}
          urbanistic={knowledgeData.urbanistic}
          operations={knowledgeData.operations}
          selectedCount={creativeHud.selectedCount}
          placedCount={worldHud.building.placedCount}
          onClose={() => setKnowledgeModalOpen(false)}
          onSelectBlueprintForPlacement={(bpId) =>
            worldEngineRef.current?.selectBlueprintForPlacement(bpId)
          }
          onDeleteBlueprint={(bpId) => worldEngineRef.current?.deleteBlueprint(bpId)}
          onRegisterBlueprint={(input: {
            name: string;
            category: ArchitecturalCategoryTag;
            functionLabel: string;
            notes: string;
          }) => Boolean(worldEngineRef.current?.registerSelectedAsBlueprint(input))}
          onRegisterNeighborhoodPattern={(input: {
            name: string;
            districtRole: LearnedNeighborhoodPattern['districtRole'];
            notes: string;
          }) => Boolean(worldEngineRef.current?.registerNeighborhoodPattern(input))}
          onDeleteNeighborhoodPattern={(id) =>
            worldEngineRef.current?.deleteNeighborhoodPattern(id)
          }
        />
      )}

      {((experience === 'arena' && (hud.phase === 'playing' || hud.phase === 'paused')) ||
        showWorldGameplayHud) && (
        <HUDRoot
          hud={experience === 'arena' ? hud : worldHud}
          onSelectHotbarSlot={handleSelectHotbarSlot}
          onSelectBuildingBarSlot={handleSelectBuildingBarSlot}
          onSelectBuildingPiece={handleSelectBuildingPiece}
          onToggleCatalog={handleToggleCatalog}
          onCloseCatalog={handleCloseCatalog}
          onToggleSnap={handleToggleSnap}
          onExitBuildMode={handleExitBuildMode}
          onToggleInventory={handleToggleInventory}
          onCloseInventory={handleCloseInventory}
          onMoveInventorySlot={handleMoveInventorySlot}
          onSplitInventoryStack={handleSplitInventoryStack}
          onQuickTransferInventorySlot={handleQuickTransferInventorySlot}
          onUseOrEquipInventorySlot={handleUseOrEquipInventorySlot}
          onCraftInventoryRecipe={handleCraftInventoryRecipe}
          onOpenBuildingFromInventory={handleOpenBuildingFromInventory}
          onWorkbenchHotbarSlotClick={(slotIndex) =>
            worldEngineRef.current?.workbenchHotbarSlotClicked(slotIndex)
          }
          onWorkbenchWithdrawHotbar={() => worldEngineRef.current?.workbenchWithdrawFromHotbar()}
          onWorkbenchClearGrid={() => worldEngineRef.current?.workbenchClearGrid()}
          onWorkbenchToggleRecipeBook={() => worldEngineRef.current?.workbenchToggleRecipeBook()}
          onWorkbenchTurnBookPage={(dir) => worldEngineRef.current?.workbenchTurnBookPage(dir)}
          onWorkbenchSelectBookGuide={() => worldEngineRef.current?.workbenchSelectBookGuide()}
          onWorkbenchExecute={() => worldEngineRef.current?.workbenchTriggerExecute()}
          onWorkbenchCollect={() => worldEngineRef.current?.workbenchTriggerCollect()}
          onWorkbenchAddCampfireFuel={(itemId) =>
            worldEngineRef.current?.addCampfireFuelToActiveStation(itemId)
          }
          onWorkbenchExit={() => worldEngineRef.current?.workbenchExit(true)}
          onRecoverDeathBackpackEntry={(packId, entryIndex) =>
            worldEngineRef.current?.recoverDeathBackpackEntry(packId, entryIndex)
          }
          onRecoverAllDeathBackpack={(packId) =>
            worldEngineRef.current?.recoverAllDeathBackpack(packId)
          }
          onCloseDeathBackpackModal={() =>
            worldEngineRef.current?.closeDeathBackpackModal()
          }
          onChestMoveSlot={(chestId, from, to) =>
            worldEngineRef.current?.chestMoveSlot(chestId, from, to)
          }
          onChestQuickTransfer={(chestId, from) =>
            worldEngineRef.current?.chestQuickTransfer(chestId, from)
          }
          onChestSplitStack={(chestId, from) =>
            worldEngineRef.current?.chestSplitStack(chestId, from)
          }
          onCloseChestModal={() => worldEngineRef.current?.closeChestModal()}
          onAcceptStarterQuest={() => worldEngineRef.current?.acceptStarterQuestAction()}
          onAbandonStarterQuest={() => worldEngineRef.current?.abandonStarterQuestAction()}
          onCompleteStarterQuest={() => worldEngineRef.current?.completeStarterQuestAction()}
          onCloseQuestModal={() => worldEngineRef.current?.closeQuestDialogueModal()}
          onBuyMerchantItem={(itemId) =>
            worldEngineRef.current?.buyStarterMerchantItem(itemId)
          }
          onCloseMerchantModal={() => worldEngineRef.current?.closeMerchantModal()}
        />
      )}

      {experience === 'arena' && (
        <StatusModal
          hud={hud}
          onResume={() => arenaEngineRef.current?.togglePause()}
          onRestart={() => arenaEngineRef.current?.startGame()}
          onTitle={handleReturnTitle}
        />
      )}

      {(experience === 'world' || experience === 'free_build') &&
        worldSnapshot.exploreMode === 'character' && (
          <StatusModal
            hud={worldHud}
            onResume={() => worldEngineRef.current?.togglePause()}
            onRestart={() =>
              worldHud.phase === 'gameover'
                ? worldEngineRef.current?.respawnAfterDeath()
                : worldEngineRef.current?.restartCharacter()
            }
            onTitle={handleReturnTitle}
          />
        )}
    </main>
  );
}
