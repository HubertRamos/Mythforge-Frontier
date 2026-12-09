import { useCallback, useEffect, useRef, useState } from 'react';
import { BuildingPieceId } from './game/building/buildingTypes';
import { WorldCameraScalePreset } from './game/camera/freeWorldCamera';
import { InventorySlotLocation } from './game/equipment/equipmentSystem';
import { HUDRoot } from './components/hud/HUDRoot';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { WorldExplorerHUD } from './components/world/WorldExplorerHUD';
import { WorldMapModal } from './components/world/WorldMapModal';
import { createInitialBuildingHudSnapshot } from './game/building/buildingManager';
import { DEFAULT_TEST_ARENA_CONFIG } from './game/core/environmentConfig';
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
import { createSpecialAttackState } from './game/weapons/specialAttacks';
import { PLAYER_SPAWN, resolveArenaZoneAt } from './game/world/arenaData';
import { DEFAULT_WORLD_SEED } from './game/world/worldConfig';
import { AtmosphereQualityPreset } from './game/world/worldAtmosphere';
import { WorldEngine, WorldExplorerHudSnapshot } from './game/world/worldEngine';
import { MapLayerMode, MapMarkerCategory } from './game/world/worldMapSystem';

type ActiveExperience = 'title' | 'world' | 'arena';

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
  hotbarSlots: buildHotbarHudView(_initInventory),
  selectedHotbarIndex: _initInventory.selectedSlotIndex,
  equippedWeaponName: _initEquippedItem?.name ?? null,
  equippedWeaponCategory: _initEquippedWeapon?.category ?? null,
  equippedAbilities: buildEquippedAbilitiesHudView(_initInventory, _initSpecials),
  building: createInitialBuildingHudSnapshot(),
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
    totalActors: 0,
    nearCount: 0,
    midCount: 0,
    farCount: 0,
    terrestrialCount: 0,
    aquaticCount: 0,
    flyingCount: 0,
  },
  fps: 60,
  atmospherePreset: 'high',
  autoQualityEnabled: false,
  diagnosticsVisible: false,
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
  const worldSeedRef = useRef<string>(initial.seed);
  const experienceRef = useRef<ActiveExperience>(initial.experience);
  const [hud, setHud] = useState<HUDStateSnapshot>(INITIAL_HUD);
  const [worldHud, setWorldHud] = useState<HUDStateSnapshot>(INITIAL_HUD);
  const [worldSnapshot, setWorldSnapshot] = useState<WorldExplorerHudSnapshot>({
    ...INITIAL_WORLD_SNAPSHOT,
    seed: initial.seed,
  });

  worldSeedRef.current = worldSeed;
  experienceRef.current = experience;

  const engineMode = experience === 'arena' ? 'arena' : 'world';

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
      const orbitMode = experienceRef.current === 'title';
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
      );
      worldEngineRef.current = engine;

      return () => {
        engine.dispose();
        worldEngineRef.current = null;
      };
    }
  }, [engineMode]);

  const handleStartWorld = useCallback(
    (seed: string) => {
      const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
      setWorldSeed(cleanSeed);
      worldSeedRef.current = cleanSeed;
      if (worldEngineRef.current) {
        if (cleanSeed !== worldEngineRef.current.getWorldModel().getSeed()) {
          worldEngineRef.current.regenerateSeed(cleanSeed);
        }
        worldEngineRef.current.setTitleOrbitMode(false);
      }
      setExperience('world');
    },
    [],
  );

  const handleStartArena = useCallback(() => {
    setExperience('arena');
  }, []);

  const handleReturnTitle = useCallback(() => {
    if (experience === 'world' && worldEngineRef.current) {
      worldEngineRef.current.setTitleOrbitMode(true);
    }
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
    experience === 'world' &&
    worldSnapshot.exploreMode === 'character' &&
    (worldHud.phase === 'playing' || worldHud.phase === 'paused');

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
          onStartWorld={handleStartWorld}
          onStartArena={handleStartArena}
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
          onClose={handleCloseMap}
          onCreateMarker={handleCreateMapMarker}
          onRenameMarker={handleRenameMapMarker}
          onUpdateMarkerCategory={handleUpdateMapMarkerCategory}
          onDeleteMarker={handleDeleteMapMarker}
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

      {experience === 'world' && worldSnapshot.exploreMode === 'character' && (
        <StatusModal
          hud={worldHud}
          onResume={() => worldEngineRef.current?.togglePause()}
          onRestart={() => worldEngineRef.current?.restartCharacter()}
          onTitle={handleReturnTitle}
        />
      )}
    </main>
  );
}
