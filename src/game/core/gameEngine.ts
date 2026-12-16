import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { SoundEngine } from '../audio/soundEngine';
import { BuildingManager } from '../building/buildingManager';
import {
  BuildingModelLibrary,
  createBuildingModelLibrary,
} from '../building/buildingModels';
import { raycastBuildingAim } from '../building/buildingRaycast';
import { buildArenaShowcaseHouses } from '../building/showcaseHouses';
import { BuildingPieceId } from '../building/buildingTypes';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import {
  clampCameraOutsideSolidStructures,
  detectPlayerInsideStructure,
} from '../camera/contextualCamera';
import { IsometricCameraController } from '../camera/isometricCamera';
import { RangedAimCameraController } from '../camera/rangedAimCamera';
import {
  cancelActiveWeaponActions,
  commandAttack,
  commandCancelRangedAim,
  commandCancelSpecialCharge,
  commandDodge,
  commandInteract,
  commandJump,
  commandReleaseAttack,
  commandSetAimRay,
  commandSetDefending,
  commandSetMoveDirection,
  commandShiftRoot,
  commandSpecialPress,
  commandSpecialRelease,
  commandUseEquippedConsumable,
  createPlayerCharacter,
  getPlayerProgressionLevel,
  healPlayerCharacter,
  PlayerCharacter,
  syncPlayerEquipmentStats,
} from '../character/playerCharacter';
import { serializeCharacterAppearance } from '../character/characterAppearance';
import { loadActiveCharacterAppearance } from '../character/characterAppearancePersistence';
import { loadCharacterAssetManifest } from '../character/characterAssetRegistry';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { stepCombatSimulation } from '../combat/combatSystem';
import { createProjectileWorld, ProjectileWorld } from '../combat/projectileSystem';
import {
  buildBowArrowSpawnRequest,
  computeBowOrigin,
  getActiveBowComboStep,
  getBowComboStepByIndex,
  predictBowTrajectoryImpact,
} from '../weapons/bowWeapon';
import { getActiveComboStep } from '../weapons/swordWeapon';
import { resolveArrowRainTargetPoint } from '../weapons/specialAttacks';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  GameEnvironmentConfig,
} from './environmentConfig';
import {
  ContextualInteractableSelection,
  selectContextualInteractable,
} from './contextualInteraction';
import {
  advanceFixedAccumulator,
  cameraInputToWorldDir,
  clamp,
  FIXED_SIM_DT,
  intersectRayHorizontalPlane,
  raycastTerrainHeight,
} from './math';
import {
  DamagePopupHudView,
  GamePhase,
  HUDStateSnapshot,
  ObstacleShape,
  SpecialAttackKey,
} from './types';
import {
  createPracticeTargetActor,
  createSentinelEnemy,
  SentinelEnemy,
} from '../enemies/sentinelEnemy';
import {
  BUILDING_BENCH_SLOT_INDEX,
  buildCharacterArmorVisualState,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  buildInventoryHudSnapshot,
  computeEquippedStatSummary,
  consumeItemFromInventory,
  craftRecipeInInventory,
  getEquippedItem,
  getEquippedWeaponDefinition,
  getStackAtLocation,
  InventorySlotLocation,
  isBuildingToolEquipped,
  moveOrSwapInventorySlots,
  quickTransferInventorySlot,
  selectHotbarSlot,
  splitInventoryStack,
} from '../equipment/equipmentSystem';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { getItemDefinition, resolveConsumableHealAmount } from '../inventory/itemRegistry';
import { InputManager } from '../input/inputManager';
import { AnimationController } from '../rendering/animationController';
import { ArenaSceneHandles, buildArenaScene } from '../rendering/arenaScene';
import { SelectionOutlineController } from '../rendering/selectionOutline';
import {
  applyArmorVisualState,
  applyCharacterAppearance,
  buildCharacterRig,
  CharacterFirstPersonMode,
  CharacterRig,
  setCharacterFirstPersonVisibility,
} from '../rendering/characterModel';
import {
  buildEnemyRig,
  buildPracticeTargetRig,
  EnemyRig,
} from '../rendering/enemyModel';
import { createProceduralTextures, ProceduralTextureSet } from '../rendering/materials';
import {
  ARENA_BOUNDS,
  ARENA_INTERACTABLES,
  ARENA_OBSTACLES,
  ENEMY_RADIUS,
  ENEMY_SPAWN,
  PLAYER_INITIAL_YAW,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  PRACTICE_TARGETS,
  resolveArenaZoneAt,
  TERRAIN_ZONES,
} from '../world/arenaData';

const _raycaster = new THREE.Raycaster();
const _centerNdc = new THREE.Vector2(0, 0);
const _camRayOrigin = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _bowPlaneVec = new THREE.Vector3();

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

const _hitsReuse: THREE.Intersection[] = [];
const EMPTY_OBJECT_ARRAY: THREE.Object3D[] = [];
const EMPTY_RAIN_ZONES: { x: number; y: number; z: number; radius: number; alpha?: number }[] = [];

export interface EnginePerformanceMetrics {
  environment: 'software-webgl' | 'hardware-webgl';
  avgFps: number;
  avgFrameTimeMs: number;
  p95FrameTimeMs: number;
  maxFrameTimeMs: number;
  avgTickMs: number;
  avgSimMs: number;
  avgCamEnvMs: number;
  avgAnimMs: number;
  avgRenderMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  renderedObjects: number;
  hudPushHz: number;
  simStepsLastTick: number;
  jsHeapMb: number | null;
}

class EnginePerformanceTracker {
  private readonly capacity = 90;
  private readonly frameTimes = new Float32Array(90);
  private readonly tickTimes = new Float32Array(90);
  private readonly simTimes = new Float32Array(90);
  private readonly camEnvTimes = new Float32Array(90);
  private readonly animTimes = new Float32Array(90);
  private readonly renderTimes = new Float32Array(90);
  private count = 0;
  private cursor = 0;
  private lastFrameTimestamp = 0;
  private hudPushWindowStart = 0;
  private hudPushCountInWindow = 0;
  private hudPushHz = 0;
  private lastSimSteps = 0;
  private cachedSceneMeshes = 0;
  private lastMeshCountTime = -1000;

  public recordHudPush(now: number): void {
    if (this.hudPushWindowStart === 0) {
      this.hudPushWindowStart = now;
    }
    this.hudPushCountInWindow++;
    const elapsed = now - this.hudPushWindowStart;
    if (elapsed >= 1000) {
      this.hudPushHz = (this.hudPushCountInWindow * 1000) / elapsed;
      this.hudPushCountInWindow = 0;
      this.hudPushWindowStart = now;
    }
  }

  public recordFrame(
    now: number,
    tickMs: number,
    simMs: number,
    camEnvMs: number,
    animMs: number,
    renderMs: number,
    simSteps: number,
  ): void {
    const frameInterval =
      this.lastFrameTimestamp > 0 ? Math.max(0.1, now - this.lastFrameTimestamp) : 16.67;
    this.lastFrameTimestamp = now;

    const idx = this.cursor;
    this.frameTimes[idx] = frameInterval;
    this.tickTimes[idx] = tickMs;
    this.simTimes[idx] = simMs;
    this.camEnvTimes[idx] = camEnvMs;
    this.animTimes[idx] = animMs;
    this.renderTimes[idx] = renderMs;
    this.lastSimSteps = simSteps;

    this.cursor = (idx + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  public snapshot(
    now: number,
    isSoftwareGl: boolean,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
  ): EnginePerformanceMetrics {
    const n = Math.max(1, this.count);
    let sumFrame = 0;
    let maxFrame = 0;
    let sumTick = 0;
    let sumSim = 0;
    let sumCamEnv = 0;
    let sumAnim = 0;
    let sumRender = 0;
    const sortedFrames: number[] = [];

    for (let i = 0; i < this.count; i++) {
      const f = this.frameTimes[i];
      sumFrame += f;
      if (f > maxFrame) maxFrame = f;
      sortedFrames.push(f);
      sumTick += this.tickTimes[i];
      sumSim += this.simTimes[i];
      sumCamEnv += this.camEnvTimes[i];
      sumAnim += this.animTimes[i];
      sumRender += this.renderTimes[i];
    }
    sortedFrames.sort((a, b) => a - b);
    const p95Idx = Math.min(sortedFrames.length - 1, Math.floor(sortedFrames.length * 0.95));
    const avgFrame = this.count > 0 ? sumFrame / n : 16.67;

    if (now - this.lastMeshCountTime > 1000) {
      let meshCount = 0;
      scene.traverseVisible((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
          meshCount++;
        }
      });
      this.cachedSceneMeshes = meshCount;
      this.lastMeshCountTime = now;
    }

    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const jsHeapMb = mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;

    return {
      environment: isSoftwareGl ? 'software-webgl' : 'hardware-webgl',
      avgFps: Number((1000 / Math.max(0.1, avgFrame)).toFixed(1)),
      avgFrameTimeMs: Number(avgFrame.toFixed(2)),
      p95FrameTimeMs: Number((sortedFrames[p95Idx] ?? avgFrame).toFixed(2)),
      maxFrameTimeMs: Number(maxFrame.toFixed(2)),
      avgTickMs: Number((sumTick / n).toFixed(3)),
      avgSimMs: Number((sumSim / n).toFixed(3)),
      avgCamEnvMs: Number((sumCamEnv / n).toFixed(3)),
      avgAnimMs: Number((sumAnim / n).toFixed(3)),
      avgRenderMs: Number((sumRender / n).toFixed(3)),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      renderedObjects: this.cachedSceneMeshes,
      hudPushHz: Number(this.hudPushHz.toFixed(1)),
      simStepsLastTick: this.lastSimSteps,
      jsHeapMb,
    };
  }
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HUDStateSnapshot) => void;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraController: IsometricCameraController;
  private readonly rangedAimCam = new RangedAimCameraController();
  private readonly cameraEnv: SceneCameraEnvironment;
  private insideStructureActive = false;
  private readonly textures: ProceduralTextureSet;
  private readonly arena: ArenaSceneHandles;
  private readonly heroRig: CharacterRig;
  private readonly enemyRig: EnemyRig;
  private readonly animController: AnimationController;
  private readonly buildingModels: BuildingModelLibrary;
  private readonly buildingManager: BuildingManager;
  private readonly selectionOutline = new SelectionOutlineController(0x7dd3fc);
  private readonly sound = new SoundEngine();
  private readonly input: InputManager;
  private readonly resizeObserver: ResizeObserver;
  private readonly clock = new THREE.Clock();

  private readonly environmentConfig: GameEnvironmentConfig = DEFAULT_TEST_ARENA_CONFIG;
  private projectileWorld: ProjectileWorld = createProjectileWorld();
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
  private readonly _projVec = new THREE.Vector3();

  // Reusable zero-allocation working buffers
  private readonly aimRayTargets: THREE.Object3D[] = [];
  private readonly reusableAllActors: SentinelEnemy[] = [];
  private readonly reusableActorObstacles: ObstacleShape[] = [];
  private readonly reusableProjObstacles: ObstacleShape[] = [];
  private readonly reusableAimCollisionRoots: THREE.Object3D[] = [];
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
  private readonly bodyDatasetCache: Record<string, string> = Object.create(null);
  private readonly perfTracker = new EnginePerformanceTracker();
  private perfSampleFrameCounter = 0;

  private player: PlayerCharacter;
  private enemy: SentinelEnemy;
  private practiceTargets: SentinelEnemy[] = [];
  private practiceRigs: EnemyRig[] = [];
  private phase: GamePhase = 'title';
  private inventoryOpen = false;
  private hitstopTimer = 0;
  private simAccumulator = 0;
  private frameId = 0;
  private disposed = false;

  private waystoneActiveGlow = true;
  private damageDealt = 0;
  private damageTaken = 0;
  private elapsedSeconds = 0;
  private endBeatTimer = 0;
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
  private activeContextualInteractable: ContextualInteractableSelection | null = null;

  constructor(
    container: HTMLElement,
    initialPhase: GamePhase,
    onHudUpdate: (snapshot: HUDStateSnapshot) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.phase = initialPhase;

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    void externalAssetLoader.preloadAll();
    void loadCharacterAssetManifest().then(() => {
      if (!this.disposed && this.heroRig) {
        applyCharacterAppearance(this.heroRig, this.player.appearance);
      }
    });

    this.cameraController = new IsometricCameraController(width / height, undefined, 360);
    this.cameraEnv = new SceneCameraEnvironment(this.cameraController.getTargetDistance());
    const maxAniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    const activeAppearance = loadActiveCharacterAppearance();
    this.arena = buildArenaScene(this.scene, this.textures, this.isSoftwareGl);
    this.heroRig = buildCharacterRig(this.textures.contactShadow, this.textures.metalBrushBump, {
      appearance: activeAppearance,
      onMfsModelApplied: (rig) => {
        this.renderer.domElement.dataset.playerModelSource = rig.modelSource;
        this.renderer.domElement.dataset.playerModelAsset = rig.modelAssetId ?? '';
      },
    });
    this.renderer.domElement.dataset.playerModelSource = this.heroRig.modelSource;
    this.renderer.domElement.dataset.playerModelAsset = this.heroRig.modelAssetId ?? '';
    this.scene.add(this.heroRig.root);

    this.buildingModels = createBuildingModelLibrary(
      this.textures.stoneAlbedo,
      this.textures.stoneBump,
      maxAniso,
    );
    this.buildingManager = new BuildingManager(this.environmentConfig);
    this.buildingManager.attachScene(this.scene, this.buildingModels);
    this.mountArenaShowcaseHouses();

    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
      this.environmentConfig,
      undefined,
      undefined,
      activeAppearance,
    );
    this.enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
    this.enemyRig = buildEnemyRig(
      this.enemy.id,
      this.textures.contactShadow,
      this.textures.stoneBump,
      this.textures.metalBrushBump,
    );
    this.scene.add(this.enemyRig.root);

    for (let i = 0; i < PRACTICE_TARGETS.length; i++) {
      const def = PRACTICE_TARGETS[i];
      const targetActor = createPracticeTargetActor(def, TERRAIN_ZONES);
      const targetRig = buildPracticeTargetRig(
        def.id,
        def.kind,
        def.name,
        this.textures.contactShadow,
      );
      this.practiceTargets.push(targetActor);
      this.practiceRigs.push(targetRig);
      this.scene.add(targetRig.root);
    }
    this.syncReusableActors();

    this.animController = new AnimationController(this.scene);

    this.animController.updatePlayerRig(this.heroRig, this.player, 0.016);
    this.animController.updateEnemyRig(this.enemyRig, this.enemy, 0.016);
    for (let i = 0; i < this.practiceTargets.length; i++) {
      this.animController.updateEnemyRig(this.practiceRigs[i], this.practiceTargets[i], 0.016);
    }
    this.cameraController.snapToTarget(
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      this.player.focusHeight,
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    this.input = new InputManager(this.renderer.domElement, {
      onCameraRotate: (deltaX) => this.cameraController.rotateHorizontal(deltaX),
      onCameraLookDelta: (deltaX, deltaY) => this.cameraController.rotateFirstPerson(deltaX, deltaY),
      onAttackPressed: () => this.handleAttack(),
      onAttackReleased: () => this.handleAttackRelease(),
      onRangedCancelPressed: () => this.handleRangedCancel(),
      onRangedAimDelta: (dx, dy) => this.handleRangedAimDelta(dx, dy),
      onSpecialPressed: (key) => this.handleSpecialPress(key),
      onSpecialReleased: (key) => this.handleSpecialRelease(key),
      onSpecialCancelPressed: () => this.handleSpecialCancel(),
      onDefendChanged: (held) => {
        if (this.phase === 'playing' && !this.buildingManager.active && !this.inventoryOpen) {
          this.sound.unlock();
          if (held) {
            this.updateCenterAim();
          }
          commandSetDefending(this.player, held);
          this.syncBodyDataset();
        }
      },
      onDashPressed: () => this.handleDash(),
      onJumpPressed: () => this.handleJump(),
      onShiftChanged: (held) => commandShiftRoot(this.player, held),
      onInteractPressed: () => this.handleInteractKey(),
      onPauseToggle: () => this.togglePause(),
      onMuteToggle: () => this.toggleMute(),
      onZoom: (dy) => this.cameraController.adjustZoom(dy),
      onTitleStartKey: () => {
        if (this.phase === 'title') {
          this.startGame();
        }
      },
      onPointerLockChanged: () => this.syncBodyDataset(),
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
      onLeftClickContextual: () => this.handleLeftClickContextual(),
    });

    this.input.setPhaseState(this.phase === 'title', this.phase === 'playing');
    this.syncBuildingInputState();
    this.syncBodyDataset();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitHud(true);
    (
      window as unknown as {
        __mythforgeArenaTest?: {
          moveTo: (x: number, z: number, y?: number, azimuthDeg?: number, distance?: number) => void;
          toggleDoorAt: (x: number, y: number, z: number) => boolean;
          getStructures: () => number;
          getBuildingCursorNdc: () => { x: number; y: number };
          getContextualTarget: () => ContextualInteractableSelection | null;
          setCameraAzimuth: (deg: number) => void;
          getCameraAzimuthDeg: () => number;
          getCameraElevationDeg: () => number;
        };
      }
    ).__mythforgeArenaTest = {
      moveTo: (x, z, y, azimuthDeg, distance) => {
        this.player.movement.x = x;
        this.player.movement.z = z;
        if (typeof y === 'number') {
          this.player.movement.y = y;
        }
        if (typeof azimuthDeg === 'number') {
          this.cameraController.resetOrientation(azimuthDeg);
        }
        if (typeof distance === 'number') {
          this.cameraController.adjustZoom((distance - this.cameraController.getTargetDistance()) / 1.15);
          this.cameraController.resetOrientation(
            typeof azimuthDeg === 'number' ? azimuthDeg : this.cameraController.getAzimuthDeg(),
          );
        }
        this.cameraController.snapToTarget(
          {
            x: this.player.movement.x,
            y: this.player.movement.y,
            z: this.player.movement.z,
          },
          this.player.focusHeight,
        );
        this.updateContextualInteractable();
        this.syncBodyDataset();
        this.emitHud(true);
      },
      toggleDoorAt: (x, y, z) => {
        const res = this.buildingManager.toggleDoorNearOrTargeted({ x, y, z });
        if (res) {
          this.updateContextualInteractable();
          this.emitHud(true);
        }
        return Boolean(res);
      },
      getStructures: () => this.buildingManager.structures.length,
      getBuildingCursorNdc: () => this.input.getCursorNdc(),
      getContextualTarget: () => this.activeContextualInteractable,
      setCameraAzimuth: (deg) => {
        this.cameraController.resetOrientation(deg);
        this.cameraController.snapToTarget(
          {
            x: this.player.movement.x,
            y: this.player.movement.y,
            z: this.player.movement.z,
          },
          this.player.focusHeight,
        );
      },
      getCameraAzimuthDeg: () => this.cameraController.getAzimuthDeg(),
      getCameraElevationDeg: () => this.cameraController.getElevationDeg(),
    };
    this.clock.start();
    this.tick();
  }

  private syncBuildingInputState(): void {
    this.input.setBuildingState(
      this.buildingManager.active,
      this.buildingManager.catalogOpen,
      this.buildingManager.placementCancelled,
    );
  }

  private syncReusableActors(): void {
    this.reusableAllActors.length = 0;
    this.reusableAllActors.push(this.enemy);
    for (let i = 0; i < this.practiceTargets.length; i++) {
      this.reusableAllActors.push(this.practiceTargets[i]);
    }
  }

  public getPerformanceMetrics(): EnginePerformanceMetrics {
    return this.perfTracker.snapshot(
      performance.now(),
      this.isSoftwareGl,
      this.renderer,
      this.scene,
    );
  }

  private setBodyDatasetKey(key: string, value: string): void {
    if (this.bodyDatasetCache[key] !== value) {
      this.bodyDatasetCache[key] = value;
      document.body.dataset[key] = value;
    }
  }

  private syncBodyDataset(): void {
    const bodyState = this.phase === 'victory' ? 'gameover' : this.phase;
    this.setBodyDatasetKey('state', bodyState);
    this.setBodyDatasetKey('phase', this.phase);
    this.setBodyDatasetKey('playerHp', String(Math.round(this.player.hp)));
    this.setBodyDatasetKey('playerMaxHp', String(this.player.maxHp));
    this.setBodyDatasetKey('playerLevel', String(getPlayerProgressionLevel(this.player) ?? 'null'));
    this.setBodyDatasetKey('playerState', this.player.state);
    this.setBodyDatasetKey('rooted', String(this.player.movement.isRooted));
    this.setBodyDatasetKey('defending', String(this.player.isDefending));
    this.setBodyDatasetKey('grounded', String(this.player.movement.isGrounded));
    this.setBodyDatasetKey('airDashUsed', String(this.player.movement.airDashUsedInJump));
    this.setBodyDatasetKey('specialActive', String(this.player.special.activeKey ?? 'none'));
    this.setBodyDatasetKey('specialCdZ', this.player.special.cooldowns.z.toFixed(2));
    this.setBodyDatasetKey('specialCdX', this.player.special.cooldowns.x.toFixed(2));
    this.setBodyDatasetKey('specialCdC', this.player.special.cooldowns.c.toFixed(2));
    this.setBodyDatasetKey('damageDealt', String(Math.round(this.damageDealt)));
    this.setBodyDatasetKey('enemyState', this.enemy.state);
    this.setBodyDatasetKey('enemyAttackType', this.enemy.attackType);
    this.setBodyDatasetKey('pointerLocked', String(this.input.isPointerLocked()));
    this.setBodyDatasetKey('cameraAzimuth', String(Math.round(this.cameraController.getAzimuthDeg())));
    this.setBodyDatasetKey('cameraElevation', String(Math.round(this.cameraController.getElevationDeg())));
    this.setBodyDatasetKey('playerYaw', this.player.movement.yaw.toFixed(2));
    this.setBodyDatasetKey('playerX', this.player.movement.x.toFixed(2));
    this.setBodyDatasetKey('playerZ', this.player.movement.z.toFixed(2));
    this.setBodyDatasetKey('hotbarSlot', String(this.player.inventory.selectedSlotIndex));
    this.setBodyDatasetKey('buildingActive', String(this.buildingManager.active));
    this.setBodyDatasetKey('buildingCatalog', String(this.buildingManager.catalogOpen));
    this.setBodyDatasetKey('buildingPlaced', String(this.buildingManager.structures.length));
    this.setBodyDatasetKey(
      'cameraMode',
      this.rangedAimCam.isActive()
        ? 'bow_aim'
        : this.insideStructureActive || this.cameraController.isFirstPerson()
          ? 'first_person_interior'
          : '3p',
    );
    this.setBodyDatasetKey('cameraInsideStructure', String(this.insideStructureActive));
    this.setBodyDatasetKey('cameraFpBlend', this.cameraController.getFpBlend().toFixed(2));
    this.setBodyDatasetKey('cameraOccluded', String(this.cameraEnv.fader.getActiveFadedCount()));
    this.setBodyDatasetKey('rangedAim', String(this.rangedAimCam.isActive()));
    this.setBodyDatasetKey('cameraAimBlend', this.rangedAimCam.getBlend().toFixed(2));
    this.setBodyDatasetKey('bowCharge', this.player.bow.chargeRatio.toFixed(2));
    this.setBodyDatasetKey(
      'bowComboStep',
      String(this.player.bow.isAttacking ? this.player.bow.currentStepIndex + 1 : 0),
    );
    this.setBodyDatasetKey('bowRainActive', String(this.player.special.rainZones.length));
    this.setBodyDatasetKey('inventoryOpen', String(this.inventoryOpen));
    this.setBodyDatasetKey('inventoryVersion', String(this.player.inventory.version));
    this.setBodyDatasetKey('specialCharging', String(this.player.special.isCharging));
    this.setBodyDatasetKey('specialCharge', this.player.special.chargeRatio.toFixed(2));
    this.setBodyDatasetKey(
      'activeZone',
      resolveArenaZoneAt(this.player.movement.x, this.player.movement.z).code,
    );
    this.setBodyDatasetKey(
      'contextualTarget',
      this.activeContextualInteractable?.id ?? '',
    );
    this.setBodyDatasetKey(
      'maxHpBonus',
      String(computeEquippedStatSummary(this.player.inventory).maxHpBonus),
    );
    this.setBodyDatasetKey('practiceDummyHp0', String(Math.round(this.practiceTargets[0]?.hp ?? 0)));
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraController.setAspect(w / h);
    this.renderer.setSize(w, h);
  }

  private isRangedWeaponEquipped(): boolean {
    return getEquippedWeaponDefinition(this.player.inventory)?.category === 'ranged';
  }

  private exitRangedAimMode(syncIsoYaw = true): void {
    const wasActive = this.rangedAimCam.isActive();
    if (wasActive) {
      const { finalYawDeg } = this.rangedAimCam.exitAim();
      if (syncIsoYaw) {
        this.cameraController.setYawSmoothTarget(finalYawDeg);
      }
    }
    this.input.setRangedAimActive(false);
    this.rangedAimBlocked = false;
    this.rangedPredictedScreenX = null;
    this.rangedPredictedScreenY = null;
    this.rangedTargetDistance = null;
  }

  private handleRangedAimDelta(deltaX: number, deltaY: number): void {
    if (this.phase !== 'playing' || this.inventoryOpen || !this.rangedAimCam.isActive()) return;
    this.rangedAimCam.rotateAim(deltaX, deltaY);
  }

  private updateCenterAim(predictTrajectory = true): void {
    if (this.phase !== 'playing') return;
    const cam = this.cameraController.camera;
    cam.updateMatrixWorld();

    const rangedAiming = this.rangedAimCam.isActive();
    _raycaster.setFromCamera(_centerNdc, cam);
    _raycaster.far = 90;

    const ray = _raycaster.ray;
    const px = this.player.movement.x;
    const pz = this.player.movement.z;
    const maxRayObjDistSq = 55 * 55;

    this.aimRayTargets.length = 0;
    if (this.enemy.state !== 'death' && this.enemy.hp > 0) {
      this.enemyRig.hitProxy.updateMatrixWorld();
      this.aimRayTargets.push(this.enemyRig.hitProxy);
    }
    for (let i = 0; i < this.practiceTargets.length; i++) {
      const target = this.practiceTargets[i];
      if (target.state !== 'death' && target.hp > 0) {
        const dx = target.x - px;
        const dz = target.z - pz;
        if (dx * dx + dz * dz <= maxRayObjDistSq) {
          this.practiceRigs[i].hitProxy.updateMatrixWorld();
          this.aimRayTargets.push(this.practiceRigs[i].hitProxy);
        }
      }
    }
    const buildingMeshes = this.buildingManager.getPlacedMeshObjects();
    for (let i = 0; i < buildingMeshes.length; i++) {
      const bm = buildingMeshes[i];
      const dx = bm.position.x - px;
      const dz = bm.position.z - pz;
      if (dx * dx + dz * dz <= maxRayObjDistSq) {
        this.aimRayTargets.push(bm);
      }
    }
    for (let i = 0; i < this.arena.obstacleMeshes.length; i++) {
      const om = this.arena.obstacleMeshes[i];
      if (om.position.lengthSq() > 0.001) {
        const dx = om.position.x - px;
        const dz = om.position.z - pz;
        if (dx * dx + dz * dz > maxRayObjDistSq) continue;
      }
      this.aimRayTargets.push(om);
    }

    const rayDir = { x: ray.direction.x, y: ray.direction.y, z: ray.direction.z };

    // Compute distance from camera along ray to hero's bow plane so hits behind hero are ignored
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
        if (!h.object.visible) continue;
        if (h.distance <= minAllowedHitDist) continue;
        bestDist = h.distance;
        chosenX = h.point.x;
        chosenY = h.point.y;
        chosenZ = h.point.z;
        hasHit = true;
        break;
      }
    }

    // Analytical terrain heightfield hit replaces 41k-triangle mesh raycasting
    const terrainHit = raycastTerrainHeight(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      Math.min(90, bestDist),
      TERRAIN_ZONES,
      1.25,
    );
    if (terrainHit && terrainHit.distance > minAllowedHitDist && terrainHit.distance < bestDist) {
      chosenX = terrainHit.x;
      chosenY = terrainHit.y;
      chosenZ = terrainHit.z;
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
        ARENA_BOUNDS,
        TERRAIN_ZONES,
        (x, z, curY) => this.buildingManager.getWalkableHeightAt(x, z, curY, TERRAIN_ZONES),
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
    const dyn = this.buildingManager.getObstaclesForActor(this.player.movement.y);
    if (dyn.length === 0) {
      return ARENA_OBSTACLES;
    }
    this.reusableActorObstacles.length = 0;
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      this.reusableActorObstacles.push(ARENA_OBSTACLES[i]);
    }
    for (let i = 0; i < dyn.length; i++) {
      this.reusableActorObstacles.push(dyn[i]);
    }
    return this.reusableActorObstacles;
  }

  private getCombinedProjectileObstacles(): readonly ObstacleShape[] {
    const dyn = this.buildingManager.getObstaclesForProjectiles();
    if (dyn.length === 0) {
      return ARENA_OBSTACLES;
    }
    this.reusableProjObstacles.length = 0;
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      this.reusableProjObstacles.push(ARENA_OBSTACLES[i]);
    }
    for (let i = 0; i < dyn.length; i++) {
      this.reusableProjObstacles.push(dyn[i]);
    }
    return this.reusableProjObstacles;
  }

  private buildSyncContext() {
    return {
      playerPos: {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      playerRadius: this.player.movement.radius,
      enemyPos:
        this.enemy.state !== 'death' && this.enemy.hp > 0
          ? { x: this.enemy.x, y: this.enemy.y, z: this.enemy.z }
          : null,
      enemyRadius: this.enemy.radius,
      cameraYaw: THREE.MathUtils.degToRad(this.cameraController.getAzimuthDeg()),
      obstacles: ARENA_OBSTACLES,
      bounds: ARENA_BOUNDS,
      zones: TERRAIN_ZONES,
    };
  }

  private updateBuildingAim(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    const hit = raycastBuildingAim(
      this.cameraController.camera,
      this.arena.terrainMesh,
      this.buildingManager.getPlacedMeshObjectsNear(
        this.player.movement.x,
        this.player.movement.z,
        19,
      ),
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      TERRAIN_ZONES,
      undefined,
      this.input.getCursorNdc(),
    );
    const { snapChanged } = this.buildingManager.updateAimAndPreview(hit, this.buildSyncContext());
    if (snapChanged) {
      this.sound.playBuildSnap();
    }
  }

  public toggleInventory(): void {
    if (this.phase !== 'playing') return;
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
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private onInventoryChanged(syncWeaponsAndBuild: boolean): void {
    syncPlayerEquipmentStats(this.player);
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
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public moveInventorySlot(from: InventorySlotLocation, to: InventorySlotLocation): void {
    const res = moveOrSwapInventorySlots(this.player.inventory, from, to);
    if (res.moved) {
      this.sound.unlock();
      this.sound.playInventoryEquip();
      this.onInventoryChanged(true);
    }
  }

  public splitInventoryStack(from: InventorySlotLocation, to?: InventorySlotLocation): void {
    const res = splitInventoryStack(this.player.inventory, from, to);
    if (res.split) {
      this.sound.unlock();
      this.sound.playBuildSnap();
      this.onInventoryChanged(false);
    }
  }

  public quickTransferInventorySlot(from: InventorySlotLocation): void {
    const res = quickTransferInventorySlot(this.player.inventory, from);
    if (res.transferred) {
      this.sound.unlock();
      this.sound.playInventoryEquip();
      this.onInventoryChanged(true);
    }
  }

  public craftInventoryRecipe(recipeId: string): void {
    const res = craftRecipeInInventory(this.player.inventory, recipeId, this.environmentConfig);
    if (res.crafted) {
      this.sound.unlock();
      this.sound.playInventoryCraft();
      this.onInventoryChanged(false);
    }
  }

  public useOrEquipInventorySlot(loc: InventorySlotLocation): void {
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
      if (healAmt !== null && healAmt > 0 && this.player.hp < this.player.maxHp) {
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
    if (this.phase !== 'playing') return;
    this.setInventoryOpen(false);
    this.selectHotbarSlotIndex(BUILDING_BENCH_SLOT_INDEX);
    if (this.buildingManager.active && !this.buildingManager.catalogOpen) {
      this.toggleBuildingCatalog();
    }
  }

  public selectHotbarSlotIndex(slotIndex: number): void {
    if (this.phase !== 'playing') return;
    if (slotIndex < 0 || slotIndex >= 7) return;
    this.sound.unlock();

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
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public selectBuildingBarSlot(slotIndex: number): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    if (this.buildingManager.selectBarSlot(slotIndex)) {
      this.sound.playBuildSnap();
      this.updateBuildingAim();
      this.syncBuildingInputState();
      this.emitHud(true);
    }
  }

  public selectBuildingPiece(pieceId: BuildingPieceId): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.buildingManager.selectPieceFromCatalog(pieceId);
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public toggleBuildingCatalog(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.buildingManager.toggleCatalog();
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public closeBuildingCatalog(): void {
    if (!this.buildingManager.catalogOpen) return;
    this.buildingManager.toggleCatalog(false);
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public toggleBuildingSnap(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.buildingManager.toggleSnap();
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.emitHud(true);
  }

  private handleDigitKey(slotIndex: number): void {
    if (this.phase !== 'playing') return;
    if (this.buildingManager.active) {
      // Keys 1..9 strictly select spaces of the 9-slot building bar (never switch weapons)
      this.selectBuildingBarSlot(slotIndex);
      return;
    }
    if (slotIndex < 7) {
      this.selectHotbarSlotIndex(slotIndex);
    }
  }

  private handleCatalogToggle(): void {
    this.toggleBuildingCatalog();
  }

  private handleBuildConfirm(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.updateBuildingAim();
    const res = this.buildingManager.confirmPlacement(this.buildSyncContext());
    if (res.placed && res.instance) {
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
      this.syncBodyDataset();
      this.emitHud(true);
    } else if (!this.buildingManager.placementCancelled) {
      this.sound.playBuildInvalid();
      this.emitHud(true);
    }
  }

  private handleBuildCancel(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.buildingManager.cancelPlacement();
    this.syncBuildingInputState();
    this.emitHud(true);
  }

  private handleBuildRotate(reverse: boolean): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.buildingManager.rotatePreview(reverse);
    this.sound.playBuildSnap();
    this.updateBuildingAim();
    this.emitHud(true);
  }

  private handleBuildHeight(deltaY: number): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.buildingManager.adjustHeight(deltaY);
    this.updateBuildingAim();
    this.emitHud(true);
  }

  private handleBuildRemove(): void {
    if (this.phase !== 'playing' || !this.buildingManager.active) return;
    this.sound.unlock();
    this.updateBuildingAim();
    const res = this.buildingManager.removeTargetedBuilding(TERRAIN_ZONES);
    if (res.removed) {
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
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleBuildExitToggle(): void {
    if (this.phase !== 'playing') return;
    if (this.buildingManager.active) {
      this.selectHotbarSlotIndex(this.lastCombatSlotIndex);
    } else {
      this.selectHotbarSlotIndex(BUILDING_BENCH_SLOT_INDEX);
    }
  }

  public startGame(): void {
    this.sound.unlock();
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.resetWorldState();
    this.phase = 'playing';
    this.input.setPhaseState(false, true);
    this.syncBuildingInputState();
    this.input.requestPointerLock();
    this.updateCenterAim();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public returnToTitle(): void {
    this.inventoryOpen = false;
    this.input.setInventoryOpen(false);
    this.exitRangedAimMode(false);
    this.resetWorldState();
    this.phase = 'title';
    this.input.setPhaseState(true, false);
    this.syncBuildingInputState();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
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

  private mountArenaShowcaseHouses(): void {
    const showcase = buildArenaShowcaseHouses(TERRAIN_ZONES);
    this.buildingManager.mountExternalStructures(showcase.structures);
  }

  private resetWorldState(): void {
    this.buildingManager.resetAll();
    this.mountArenaShowcaseHouses();
    this.projectileWorld = createProjectileWorld();
    this.activeDamagePopups = [];
    const activeAppearance = loadActiveCharacterAppearance();
    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
      this.environmentConfig,
      undefined,
      undefined,
      activeAppearance,
    );
    this.heroRig.applyAppearance(activeAppearance);
    this.enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
    for (let i = 0; i < PRACTICE_TARGETS.length; i++) {
      this.practiceTargets[i] = createPracticeTargetActor(PRACTICE_TARGETS[i], TERRAIN_ZONES);
    }
    this.syncReusableActors();
    this.hitstopTimer = 0;
    this.simAccumulator = 0;
    this.damageDealt = 0;
    this.damageTaken = 0;
    this.elapsedSeconds = 0;
    this.endBeatTimer = 0;
    this.lastFootstepDist = 0;
    this.hadActiveCooldown = false;
    this.hadRainZones = false;
    this.lastHudDirtyKey = '';
    this.waystoneActiveGlow = true;
    this.lastCombatSlotIndex = 0;
    this.specialChargeMidPlayed = false;
    this.activeContextualInteractable = null;
    this.selectionOutline.clear();

    this.cameraController.resetOrientation(0);
    this.rangedAimCam.reset(0);
    this.rangedAimBlocked = false;
    this.rangedPredictedScreenX = null;
    this.rangedPredictedScreenY = null;
    this.rangedTargetDistance = null;
    this.cameraEnv.reset(this.cameraController.getTargetDistance());
    this.insideStructureActive = false;
    this.syncHeroFirstPersonVisibility('third_person', 0);
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.05);
    this.animController.updateEnemyRig(this.enemyRig, this.enemy, 0.05);
    for (let i = 0; i < this.practiceTargets.length; i++) {
      this.animController.updateEnemyRig(this.practiceRigs[i], this.practiceTargets[i], 0.05);
    }
    this.animController.updateProjectiles(this.projectileWorld);
    this.animController.updateRainZones([]);
    this.cameraController.snapToTarget(
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
      this.player.focusHeight,
    );
  }

  private syncHeroFirstPersonVisibility(mode: CharacterFirstPersonMode, fpBlend: number): void {
    setCharacterFirstPersonVisibility(this.heroRig, mode, fpBlend);
  }

  private handleAttack(): void {
    if (this.phase !== 'playing' || this.buildingManager.active || this.inventoryOpen) return;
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
      }
      return;
    }

    const rangedEquipped = this.isRangedWeaponEquipped();
    this.updateCenterAim();
    if (rangedEquipped && !this.rangedAimCam.isActive()) {
      this.rangedAimCam.enterAim(
        this.cameraController.getAzimuthDeg(),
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
    if (this.phase !== 'playing' || this.buildingManager.active || this.inventoryOpen) return;
    if (!this.isRangedWeaponEquipped() || !this.player.bow.isAttacking) return;
    this.updateCenterAim();
    commandReleaseAttack(this.player);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private handleRangedCancel(): void {
    if (this.phase !== 'playing') return;
    commandCancelRangedAim(this.player);
    this.exitRangedAimMode(true);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private handleSpecialPress(key: SpecialAttackKey): void {
    if (this.phase !== 'playing' || this.buildingManager.active || this.inventoryOpen) return;
    this.sound.unlock();
    this.updateCenterAim();
    const res = commandSpecialPress(this.player, key);
    if (res.started) {
      this.specialChargeMidPlayed = false;
      if (res.isCharging) {
        this.sound.playSpecialChargePulse(0.08, false);
      }
      this.input.setChargingSpecialActive(this.player.special.isCharging);
      if (this.isRangedWeaponEquipped() && !this.rangedAimCam.isActive()) {
        this.rangedAimCam.enterAim(
          this.cameraController.getAzimuthDeg(),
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
    if (this.phase !== 'playing' || this.inventoryOpen) return;
    if (commandSpecialRelease(this.player, key)) {
      this.input.setChargingSpecialActive(this.player.special.isCharging);
      this.syncBodyDataset();
      this.emitHud(true);
    }
  }

  private handleSpecialCancel(): void {
    if (this.phase !== 'playing') return;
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
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    const axes = this.input.getMoveAxes();
    const camFwd = this.cameraController.getGroundForward();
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
    if (this.phase !== 'playing') return;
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

  private updateContextualInteractable(): void {
    const blocked =
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.buildingManager.catalogOpen ||
      this.inventoryOpen ||
      !this.player.alive;

    let rayOrigin: { x: number; y: number; z: number } | null = null;
    let rayDir: { x: number; y: number; z: number } | null = null;
    if (!blocked) {
      this.cameraController.camera.updateMatrixWorld();
      _raycaster.setFromCamera(_centerNdc, this.cameraController.camera);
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
      waystone: ARENA_INTERACTABLES[0] ?? null,
      terrainZones: TERRAIN_ZONES,
      blocked,
    });

    this.activeContextualInteractable = next;
    if (!next) {
      this.selectionOutline.setTarget(null, null);
      return;
    }

    if (next.kind === 'waystone') {
      this.selectionOutline.setColor(0xfbbf24);
      this.selectionOutline.setTarget(next.id, this.arena.waystoneGroup);
    } else {
      this.selectionOutline.setColor(0x7dd3fc);
      this.selectionOutline.setTarget(next.id, this.buildingManager.getDoorMeshGroup(next.id));
    }
  }

  private handleLeftClickContextual(): boolean {
    if (
      this.phase !== 'playing' ||
      this.buildingManager.active ||
      this.inventoryOpen ||
      !this.player.alive
    ) {
      return false;
    }
    this.updateContextualInteractable();
    const target = this.activeContextualInteractable;
    if (!target) {
      return false;
    }
    this.sound.unlock();
    if (target.kind === 'waystone') {
      this.activateWaystone();
      return true;
    }
    const door = this.buildingManager.toggleDoorById(target.id);
    if (door) {
      this.sound.playDoorToggle();
      this.updateContextualInteractable();
      this.syncBodyDataset();
      this.emitHud(true);
      return true;
    }
    return false;
  }

  private handleInteractKey(): void {
    if (this.phase !== 'playing' || this.buildingManager.active) return;
    this.sound.unlock();
    this.updateContextualInteractable();
    if (this.activeContextualInteractable?.kind === 'door') {
      const door = this.buildingManager.toggleDoorById(this.activeContextualInteractable.id);
      if (door) {
        this.sound.playDoorToggle();
        this.updateContextualInteractable();
        this.emitHud(true);
        return;
      }
    }
    const ws = ARENA_INTERACTABLES[0];
    const usedWaystone = commandInteract(this.player, ws, () => this.activateWaystone());
    if (!usedWaystone) {
      const door = this.buildingManager.toggleDoorNearOrTargeted({
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      });
      if (door) {
        this.sound.playDoorToggle();
        this.updateContextualInteractable();
        this.emitHud(true);
      }
    }
  }

  private activateWaystone(): void {
    this.sound.playWaystoneChime();
    this.player.hp = this.player.maxHp;
    this.animController.spawnBurst(
      ARENA_INTERACTABLES[0].x,
      1.5,
      ARENA_INTERACTABLES[0].z,
      16,
      0x38bdf8,
      4.5,
    );
    if (this.enemy.state === 'death' || this.enemy.hp <= 0) {
      this.enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
      this.syncReusableActors();
    }
    this.emitHud(true);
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

    const axes = this.input.getMoveAxes();
    const moveWorldDir = cameraInputToWorldDir(axes.forward, axes.right, camFwd.x, camFwd.z);
    commandSetMoveDirection(this.player, moveWorldDir.x, moveWorldDir.z);

    this.input.tickHeldMouse(simDt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - simDt);
      return;
    }

    const combinedObstacles = this.getCombinedActorObstacles();
    const combinedProjectileObstacles = this.getCombinedProjectileObstacles();
    const allActors = this.reusableAllActors;

    const events = stepCombatSimulation(
      this.player,
      allActors,
      simDt,
      combinedObstacles,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      (x, z, curY) => this.buildingManager.getWalkableHeightAt(x, z, curY, TERRAIN_ZONES),
      {
        projectiles: this.projectileWorld,
        projectileObstacles: combinedProjectileObstacles,
      },
    );

    this.input.setChargingSpecialActive(this.player.special.isCharging);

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

    if (events.playerSwordHitEnemy) {
      const hit = events.playerSwordHitEnemy;
      this.damageDealt += hit.damage;
      const isMainBoss = hit.enemyId === this.enemy.id;
      const hitTarget = allActors.find((a) => a.id === hit.enemyId) ?? this.enemy;
      const isUnarmedHit = getEquippedWeaponDefinition(this.player.inventory) === null;
      if (isUnarmedHit) {
        this.sound.playUnarmedImpact(hit.step >= 3 || hit.killed || Boolean(events.playerCounterHit), hit.isCritical);
      } else {
        this.sound.playSwordImpact(hit.step === 3 || hit.killed, hit.isCritical);
      }
      this.animController.spawnBurst(
        hit.hitX,
        hitTarget.y + 1.15,
        hit.hitZ,
        hit.killed ? 24 : hit.isCritical ? 20 : hit.step >= 3 ? 18 : 12,
        hit.killed ? 0xf97316 : hit.isCritical ? 0xfde047 : 0xfbbf24,
        hit.killed ? 6.2 : hit.isCritical ? 5.6 : 4.8,
      );
      if (hit.killed && isMainBoss) {
        this.sound.playVictoryFanfare();
      }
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

    for (let i = 0; i < events.playerProjectileHits.length; i++) {
      const hit = events.playerProjectileHits[i];
      this.damageDealt += hit.damage;
      const isMainBoss = hit.enemyId === this.enemy.id;
      this.sound.playArrowImpact(true, hit.isCritical);
      if (hit.behavior === 'piercing') {
        this.sound.playPiercingImpact();
      }
      this.animController.spawnBurst(
        hit.hitX,
        hit.hitY,
        hit.hitZ,
        hit.killed ? 22 : hit.isCritical ? 16 : 10,
        hit.killed
          ? 0xf97316
          : hit.behavior === 'piercing'
            ? 0x67e8f9
            : hit.isCritical
              ? 0xfde047
              : 0x7dd3fc,
        hit.killed ? 5.8 : hit.isCritical ? 4.8 : 3.8,
      );
      if (hit.killed && isMainBoss) {
        this.sound.playVictoryFanfare();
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

    if (events.playerSpecialHitEnemy) {
      const hit = events.playerSpecialHitEnemy;
      this.damageDealt += hit.damage;
      const isMainBoss = hit.enemyId === this.enemy.id;
      const hitTarget = allActors.find((a) => a.id === hit.enemyId) ?? this.enemy;
      if (this.player.special.weaponSet === 'unarmed') {
        this.sound.playUnarmedImpact(true, hit.isCritical);
      } else {
        this.sound.playSwordImpact(hit.key !== 'z' || hit.killed, hit.isCritical);
      }
      this.animController.spawnBurst(
        hit.hitX,
        hitTarget.y + 1.18,
        hit.hitZ,
        hit.killed ? 28 : hit.key === 'c' ? 22 : hit.key === 'x' ? 18 : 14,
        hit.killed ? 0xf97316 : hit.key === 'z' ? 0xa5f3fc : hit.key === 'x' ? 0xfcd34d : 0x38bdf8,
        hit.killed ? 6.6 : hit.key === 'c' ? 6.0 : 5.0,
      );
      if (hit.killed && isMainBoss) {
        this.sound.playVictoryFanfare();
      }
    }

    if (events.enemyWindupStarted) {
      this.sound.playEnemyWindup(events.enemyWindupStarted === 'heavy');
    }

    if (events.playerGuardBroken) {
      this.sound.playGuardBreak();
      this.emitHud(true);
    }

    if (events.playerBlocked) {
      this.damageTaken += events.playerBlocked.damage;
      this.sound.playGuardBlock();
      if (getEquippedWeaponDefinition(this.player.inventory) === null) {
        this.sound.playCounterParry();
      }
      this.animController.spawnBurst(
        events.playerBlocked.hitX,
        this.player.movement.y + 1.15,
        events.playerBlocked.hitZ,
        12,
        0x38bdf8,
        4.6,
      );
      this.emitHud(true);
    }

    if (events.playerHurt) {
      this.damageTaken += events.playerHurt.damage;
      this.sound.playPlayerHurt();
      this.animController.spawnBurst(
        this.player.movement.x,
        this.player.movement.y + 1.0,
        this.player.movement.z,
        14,
        0xef4444,
        4.6,
      );
      this.emitHud(true);
    }

    if (events.damagePopups.length > 0) {
      for (let i = 0; i < events.damagePopups.length; i++) {
        const p = events.damagePopups[i];
        if (this.activeDamagePopups.length >= 16) {
          this.activeDamagePopups.shift();
        }
        this.activeDamagePopups.push({
          id: this.nextPopupId++,
          worldX: p.worldX,
          worldY: p.worldY,
          worldZ: p.worldZ,
          amount: p.amount,
          isCritical: p.isCritical,
          isHeavy: p.isHeavy,
          isPlayerHurt: p.isPlayerHurt,
          isBlocked: p.isBlocked,
          age: 0,
          duration: p.isCritical ? 0.82 : 0.68,
        });
      }
      this.emitHud(true);
    }

    if (events.recommendedHitstop > 0) {
      this.hitstopTimer = events.recommendedHitstop;
    }
    if (events.recommendedShake > 0) {
      this.cameraController.addShakeTrauma(events.recommendedShake);
    }

    if (
      this.player.movement.isGrounded &&
      this.player.movement.distanceTraveled - this.lastFootstepDist >= 1.55
    ) {
      this.lastFootstepDist = this.player.movement.distanceTraveled;
      this.sound.playFootstep();
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const tickStart = performance.now();
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    let simMs = 0;
    let camEnvMs = 0;
    let animMs = 0;
    let simSteps = 0;

    if (this.phase === 'title') {
      const a0 = performance.now();
      this.animController.updatePlayerRig(this.heroRig, this.player, dt);
      this.animController.updateEnemyRig(this.enemyRig, this.enemy, dt);
      this.arena.update(dt, elapsed, true, this.player.movement.x, this.player.movement.z);
      this.cameraController.updateTitlePan(
        dt,
        {
          x: this.player.movement.x,
          y: this.player.movement.y,
          z: this.player.movement.z,
        },
        this.player.titleFocusHeight,
      );
      animMs = performance.now() - a0;
    } else if (this.phase === 'playing') {
      let camFwd: { x: number; z: number };
      if (this.rangedAimCam.isActive()) {
        const r = THREE.MathUtils.degToRad(this.rangedAimCam.getYawDeg());
        this._camFwdReuse.x = -Math.sin(r);
        this._camFwdReuse.z = -Math.cos(r);
        camFwd = this._camFwdReuse;
      } else {
        camFwd = this.cameraController.getGroundForward();
      }

      if (!this.inventoryOpen) {
        const c0 = performance.now();
        this.updateCenterAim(false);
        camEnvMs += performance.now() - c0;

        this.buildingManager.stepTimers(dt);

        // Fixed 60Hz deterministic simulation steps decoupled from display refresh rate
        const s0 = performance.now();
        const adv = advanceFixedAccumulator(this.simAccumulator, dt, FIXED_SIM_DT, 3);
        this.simAccumulator = adv.accumulator;
        simSteps = adv.steps;
        for (let stepIdx = 0; stepIdx < adv.steps; stepIdx++) {
          this.stepPlayingSimulation(adv.fixedDt, camFwd);
        }
        simMs = performance.now() - s0;
      }

      for (let i = this.activeDamagePopups.length - 1; i >= 0; i--) {
        this.activeDamagePopups[i].age += dt;
        if (this.activeDamagePopups[i].age >= this.activeDamagePopups[i].duration) {
          this.activeDamagePopups.splice(i, 1);
        }
      }

      const a0 = performance.now();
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
            ARENA_BOUNDS,
            TERRAIN_ZONES,
            COMBAT_BALANCE.bowSpecials.x.maxCastRange,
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

      this.animController.updatePlayerRig(this.heroRig, this.player, dt);
      this.animController.updateEnemyRig(this.enemyRig, this.enemy, dt);
      for (let i = 0; i < this.practiceTargets.length; i++) {
        this.animController.updateEnemyRig(this.practiceRigs[i], this.practiceTargets[i], dt);
      }
      this.animController.updateProjectiles(this.projectileWorld);
      this.animController.updateVfx(dt);
      this.arena.update(
        dt,
        elapsed,
        this.waystoneActiveGlow,
        this.player.movement.x,
        this.player.movement.z,
      );
      animMs = performance.now() - a0;

      const c1 = performance.now();
      this._playerProbePos.x = this.player.movement.x;
      this._playerProbePos.y = this.player.movement.y;
      this._playerProbePos.z = this.player.movement.z;
      this._playerFocusPos.x = this.player.movement.x;
      this._playerFocusPos.y = this.player.movement.groundY;
      this._playerFocusPos.z = this.player.movement.z;

      const desiredDist = this.cameraController.getTargetDistance();
      const idealTpCam = this.cameraController.computeThirdPersonCameraPos(
        this._playerFocusPos,
        this.cameraEnv.state.effectiveTpDistance,
        this.player.focusHeight,
      );
      const structureProbe = detectPlayerInsideStructure(
        this._playerProbePos,
        this.buildingManager.structures,
        this.insideStructureActive,
      );
      this.insideStructureActive = structureProbe.inside;

      const adaptation = this.cameraEnv.update(
        this.scene,
        this._playerProbePos,
        camFwd.x,
        camFwd.z,
        idealTpCam,
        desiredDist,
        dt,
        TERRAIN_ZONES,
        undefined,
        this.insideStructureActive,
      );

      this.syncHeroFirstPersonVisibility(
        this.insideStructureActive || adaptation.fpBlend >= 0.28 ? 'first_person_interior' : 'third_person',
        adaptation.fpBlend,
      );
      this.cameraController.updateGameplay(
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
        for (let i = 0; i < this.arena.obstacleMeshes.length; i++) {
          this.reusableAimCollisionRoots.push(this.arena.obstacleMeshes[i]);
        }
        collisionRootsForAim = this.reusableAimCollisionRoots;
      }

      const aimBlend = this.rangedAimCam.stepAndBlendCamera(
        this.cameraController.camera,
        this._playerProbePos,
        dt,
        collisionRootsForAim,
      );
      const effectiveFpBlend = adaptation.fpBlend * (1 - aimBlend);
      clampCameraOutsideSolidStructures(
        this.cameraController.camera,
        this._playerProbePos,
        this.buildingManager.structures,
        effectiveFpBlend,
        this.player.eyeHeight,
      );
      this.syncHeroFirstPersonVisibility(
        this.insideStructureActive || effectiveFpBlend >= 0.28 ? 'first_person_interior' : 'third_person',
        effectiveFpBlend,
      );

      if (this.rangedAimCam.isActive()) {
        this.updateCenterAim(true);
      }

      if (this.buildingManager.active) {
        this.updateBuildingAim();
      }
      this.updateContextualInteractable();
      camEnvMs += performance.now() - c1;

      if (!this.player.alive) {
        this.endBeatTimer += dt;
        if (this.endBeatTimer >= 0.75) {
          this.exitRangedAimMode(false);
          this.phase = 'gameover';
          this.input.setPhaseState(false, false);
          this.emitHud(true);
        }
      } else if (this.enemy.state === 'death') {
        this.endBeatTimer += dt;
        if (this.endBeatTimer >= 1.05) {
          this.exitRangedAimMode(false);
          this.phase = 'victory';
          this.input.setPhaseState(false, false);
          this.emitHud(true);
        }
      }

      this.syncBodyDataset();
    }

    const r0 = performance.now();
    this.renderer.render(this.scene, this.cameraController.camera);
    const renderMs = performance.now() - r0;

    const now = performance.now();
    this.perfTracker.recordFrame(
      now,
      now - tickStart,
      simMs,
      camEnvMs,
      animMs,
      renderMs,
      simSteps,
    );
    this.perfSampleFrameCounter++;
    if (this.perfSampleFrameCounter % 15 === 0) {
      (window as unknown as { __mythforgePerf?: EnginePerformanceMetrics }).__mythforgePerf =
        this.getPerformanceMetrics();
    }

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
    if (cooldownJustFinished || now - this.lastHudPushTime >= pushIntervalMs) {
      this.emitHud(cooldownJustFinished);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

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
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private emitHud(force: boolean): void {
    if (!force && this.phase === 'paused') return;
    const now = performance.now();
    this.lastHudPushTime = now;

    const equippedItem = getEquippedItem(this.player.inventory);
    const equippedWeapon = getEquippedWeaponDefinition(this.player.inventory);
    const activeZoneLabel = resolveArenaZoneAt(this.player.movement.x, this.player.movement.z).name;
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

    // Dirty check skips React state updates completely when HUD-visible fields & timers are unchanged
    const dirtyKey =
      `${this.phase}|${roundedHp}/${this.player.maxHp}|${this.player.inventory.version}|` +
      `${this.player.inventory.selectedSlotIndex}|${this.inventoryOpen}|${activeZoneLabel}|` +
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
      `${this.activeContextualInteractable?.id ?? ''},${this.activeContextualInteractable?.actionLabel ?? ''}|` +
      `${roundedDealt}|${roundedTaken}|${roundedElapsed}|${this.activeDamagePopups.length}`;

    if (!force && dirtyKey === this.lastHudDirtyKey && this.activeDamagePopups.length === 0) {
      return;
    }
    this.lastHudDirtyKey = dirtyKey;
    this.perfTracker.recordHudPush(now);

    const projectedPopups: DamagePopupHudView[] = [];
    if (this.activeDamagePopups.length > 0 && this.phase === 'playing') {
      this.cameraController.camera.updateMatrixWorld();
      for (let i = 0; i < this.activeDamagePopups.length; i++) {
        const p = this.activeDamagePopups[i];
        this._projVec.set(p.worldX, p.worldY, p.worldZ).project(this.cameraController.camera);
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
      playerCoins: 0,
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
      inventory: buildInventoryHudSnapshot(this.player.inventory),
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
          }
        : null,
      buildingCursorFree: this.buildingManager.active,
      characterAppearance: this.player.appearance,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.sound.dispose();
    this.cameraEnv.dispose();
    this.selectionOutline.dispose();
    this.buildingManager.dispose();
    this.animController.dispose();
    this.heroRig.dispose();
    this.enemyRig.dispose();
    for (let i = 0; i < this.practiceRigs.length; i++) {
      this.practiceRigs[i].dispose();
    }
    this.arena.dispose();
    Object.values(this.textures).forEach((t) => t.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    delete (window as unknown as { __mythforgeArenaTest?: unknown }).__mythforgeArenaTest;
  }
}
