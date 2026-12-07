import { useCallback, useEffect, useRef, useState } from 'react';
import { BuildingPieceId } from './game/building/buildingTypes';
import { WorldCameraScalePreset } from './game/camera/freeWorldCamera';
import { InventorySlotLocation } from './game/equipment/equipmentSystem';
import { HUDRoot } from './components/hud/HUDRoot';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { WorldExplorerHUD } from './components/world/WorldExplorerHUD';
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
import { WorldEngine, WorldExplorerHudSnapshot } from './game/world/worldEngine';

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
  playerX: null,
  playerY: null,
  playerZ: null,
  playerSpeed: 0,
  playerAnimState: null,
  playerIsGrounded: false,
  continents: [],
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
  fps: 60,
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
      const engine = new WorldEngine(mountEl, worldSeedRef.current, orbitMode, (snap) => {
        setWorldSnapshot(snap);
      });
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

  const handleRegenerateSeed = useCallback((seed: string) => {
    const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;
    setWorldSeed(cleanSeed);
    worldEngineRef.current?.regenerateSeed(cleanSeed);
  }, []);

  const handleToggleExploreMode = useCallback(() => {
    worldEngineRef.current?.toggleExploreMode();
  }, []);

  const handleSelectHotbarSlot = useCallback((slotIndex: number) => {
    arenaEngineRef.current?.selectHotbarSlotIndex(slotIndex);
  }, []);
  const handleSelectBuildingBarSlot = useCallback((slotIndex: number) => {
    arenaEngineRef.current?.selectBuildingBarSlot(slotIndex);
  }, []);
  const handleSelectBuildingPiece = useCallback((pieceId: BuildingPieceId) => {
    arenaEngineRef.current?.selectBuildingPiece(pieceId);
  }, []);
  const handleToggleCatalog = useCallback(() => {
    arenaEngineRef.current?.toggleBuildingCatalog();
  }, []);
  const handleCloseCatalog = useCallback(() => {
    arenaEngineRef.current?.closeBuildingCatalog();
  }, []);
  const handleToggleSnap = useCallback(() => {
    arenaEngineRef.current?.toggleBuildingSnap();
  }, []);
  const handleExitBuildMode = useCallback(() => {
    arenaEngineRef.current?.selectHotbarSlotIndex(0);
  }, []);
  const handleToggleInventory = useCallback(() => {
    arenaEngineRef.current?.toggleInventory();
  }, []);
  const handleCloseInventory = useCallback(() => {
    arenaEngineRef.current?.closeInventory();
  }, []);
  const handleMoveInventorySlot = useCallback(
    (from: InventorySlotLocation, to: InventorySlotLocation) => {
      arenaEngineRef.current?.moveInventorySlot(from, to);
    },
    [],
  );
  const handleSplitInventoryStack = useCallback(
    (from: InventorySlotLocation, to?: InventorySlotLocation) => {
      arenaEngineRef.current?.splitInventoryStack(from, to);
    },
    [],
  );
  const handleQuickTransferInventorySlot = useCallback((from: InventorySlotLocation) => {
    arenaEngineRef.current?.quickTransferInventorySlot(from);
  }, []);
  const handleUseOrEquipInventorySlot = useCallback((loc: InventorySlotLocation) => {
    arenaEngineRef.current?.useOrEquipInventorySlot(loc);
  }, []);
  const handleCraftInventoryRecipe = useCallback((recipeId: string) => {
    arenaEngineRef.current?.craftInventoryRecipe(recipeId);
  }, []);
  const handleOpenBuildingFromInventory = useCallback(() => {
    arenaEngineRef.current?.openBuildingFromInventory();
  }, []);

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
          onRegenerateSeed={handleRegenerateSeed}
          onToggleExploreMode={handleToggleExploreMode}
          onEnterArena={handleStartArena}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {experience === 'arena' && (hud.phase === 'playing' || hud.phase === 'paused') && (
        <HUDRoot
          hud={hud}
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
    </main>
  );
}
