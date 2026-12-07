import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { SoundEngine } from '../audio/soundEngine';
import { BuildingManager } from '../building/buildingManager';
import {
  BuildingModelLibrary,
  createBuildingModelLibrary,
} from '../building/buildingModels';
import { raycastBuildingAim } from '../building/buildingRaycast';
import { BuildingPieceId } from '../building/buildingTypes';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import { IsometricCameraController } from '../camera/isometricCamera';
import { RangedAimCameraController } from '../camera/rangedAimCamera';
import {
  cancelActiveWeaponActions,
  commandAttack,
  commandCancelRangedAim,
  commandDodge,
  commandInteract,
  commandJump,
  commandReleaseAttack,
  commandSetAimRay,
  commandSetAimTarget3D,
  commandSetDefending,
  commandSetMoveDirection,
  commandShiftRoot,
  commandSpecialAttack,
  createPlayerCharacter,
  getPlayerProgressionLevel,
  PlayerCharacter,
} from '../character/playerCharacter';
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
import { resolveArrowRainTargetPoint } from '../weapons/specialAttacks';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  GameEnvironmentConfig,
} from './environmentConfig';
import { cameraInputToWorldDir, clamp, intersectRayHorizontalPlane } from './math';
import {
  DamagePopupHudView,
  GamePhase,
  HUDStateSnapshot,
  SpecialAttackKey,
} from './types';
import { createSentinelEnemy, SentinelEnemy } from '../enemies/sentinelEnemy';
import {
  BUILDING_BENCH_SLOT_INDEX,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  getEquippedItem,
  getEquippedWeaponDefinition,
  isBuildingToolEquipped,
  selectHotbarSlot,
} from '../equipment/equipmentSystem';
import { InputManager } from '../input/inputManager';
import { AnimationController } from '../rendering/animationController';
import { ArenaSceneHandles, buildArenaScene } from '../rendering/arenaScene';
import { buildCharacterRig, CharacterRig } from '../rendering/characterModel';
import { buildEnemyRig, EnemyRig } from '../rendering/enemyModel';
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

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HUDStateSnapshot) => void;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraController: IsometricCameraController;
  private readonly rangedAimCam = new RangedAimCameraController();
  private readonly cameraEnv: SceneCameraEnvironment;
  private readonly textures: ProceduralTextureSet;
  private readonly arena: ArenaSceneHandles;
  private readonly heroRig: CharacterRig;
  private readonly enemyRig: EnemyRig;
  private readonly animController: AnimationController;
  private readonly buildingModels: BuildingModelLibrary;
  private readonly buildingManager: BuildingManager;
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

  private player: PlayerCharacter;
  private enemy: SentinelEnemy;
  private phase: GamePhase = 'title';
  private hitstopTimer = 0;
  private frameId = 0;
  private disposed = false;

  private waystoneActiveGlow = true;
  private damageDealt = 0;
  private damageTaken = 0;
  private elapsedSeconds = 0;
  private endBeatTimer = 0;
  private lastFootstepDist = 0;
  private lastHudPushTime = 0;
  private hadActiveCooldown = false;
  private lastCombatSlotIndex = 0;
  private rangedAimBlocked = false;
  private rangedPredictedScreenX: number | null = null;
  private rangedPredictedScreenY: number | null = null;
  private rangedTargetDistance: number | null = null;
  private bowChargeMidPlayed = false;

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

    this.cameraController = new IsometricCameraController(width / height);
    this.cameraEnv = new SceneCameraEnvironment(this.cameraController.getTargetDistance());
    const maxAniso = this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    this.arena = buildArenaScene(this.scene, this.textures, this.isSoftwareGl);
    this.heroRig = buildCharacterRig(this.textures.contactShadow, this.textures.metalBrushBump);
    this.scene.add(this.heroRig.root);

    this.buildingModels = createBuildingModelLibrary(
      this.textures.stoneAlbedo,
      this.textures.stoneBump,
      maxAniso,
    );
    this.buildingManager = new BuildingManager(this.environmentConfig);
    this.buildingManager.attachScene(this.scene, this.buildingModels);

    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
      this.environmentConfig,
    );
    this.enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
    this.enemyRig = buildEnemyRig(
      this.enemy.id,
      this.textures.contactShadow,
      this.textures.stoneBump,
      this.textures.metalBrushBump,
    );
    this.scene.add(this.enemyRig.root);

    this.animController = new AnimationController(this.scene);

    this.animController.updatePlayerRig(this.heroRig, this.player, 0.016);
    this.animController.updateEnemyRig(this.enemyRig, this.enemy, 0.016);
    this.cameraController.snapToTarget({
      x: this.player.movement.x,
      y: this.player.movement.y,
      z: this.player.movement.z,
    });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    this.input = new InputManager(this.renderer.domElement, {
      onCameraRotate: (deltaX) => this.cameraController.rotateHorizontal(deltaX),
      onAttackPressed: () => this.handleAttack(),
      onAttackReleased: () => this.handleAttackRelease(),
      onRangedCancelPressed: () => this.handleRangedCancel(),
      onRangedAimDelta: (dx, dy) => this.handleRangedAimDelta(dx, dy),
      onSpecialPressed: (key) => this.handleSpecialAttack(key),
      onDefendChanged: (held) => {
        if (this.phase === 'playing' && !this.buildingManager.active) {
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
      onDigitPressed: (slotIndex) => this.handleDigitKey(slotIndex),
      onCatalogToggle: () => this.handleCatalogToggle(),
      onBuildConfirmPressed: () => this.handleBuildConfirm(),
      onBuildCancelPressed: () => this.handleBuildCancel(),
      onBuildRotatePressed: (reverse) => this.handleBuildRotate(reverse),
      onBuildHeightWheel: (dy) => this.handleBuildHeight(dy),
      onBuildSnapToggle: () => this.toggleBuildingSnap(),
      onBuildRemovePressed: () => this.handleBuildRemove(),
      onBuildExitToggle: () => this.handleBuildExitToggle(),
    });

    this.input.setPhaseState(this.phase === 'title', this.phase === 'playing');
    this.syncBuildingInputState();
    this.syncBodyDataset();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitHud(true);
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

  private syncBodyDataset(): void {
    const bodyState = this.phase === 'victory' ? 'gameover' : this.phase;
    document.body.dataset.state = bodyState;
    document.body.dataset.phase = this.phase;
    document.body.dataset.playerHp = String(Math.round(this.player.hp));
    document.body.dataset.playerMaxHp = String(this.player.maxHp);
    document.body.dataset.playerLevel = String(getPlayerProgressionLevel(this.player) ?? 'null');
    document.body.dataset.playerState = this.player.state;
    document.body.dataset.rooted = String(this.player.movement.isRooted);
    document.body.dataset.defending = String(this.player.isDefending);
    document.body.dataset.grounded = String(this.player.movement.isGrounded);
    document.body.dataset.airDashUsed = String(this.player.movement.airDashUsedInJump);
    document.body.dataset.specialActive = String(this.player.special.activeKey ?? 'none');
    document.body.dataset.specialCdZ = this.player.special.cooldowns.z.toFixed(2);
    document.body.dataset.specialCdX = this.player.special.cooldowns.x.toFixed(2);
    document.body.dataset.specialCdC = this.player.special.cooldowns.c.toFixed(2);
    document.body.dataset.damageDealt = String(Math.round(this.damageDealt));
    document.body.dataset.enemyState = this.enemy.state;
    document.body.dataset.enemyAttackType = this.enemy.attackType;
    document.body.dataset.pointerLocked = String(this.input.isPointerLocked());
    document.body.dataset.cameraAzimuth = String(Math.round(this.cameraController.getAzimuthDeg()));
    document.body.dataset.cameraElevation = String(Math.round(this.cameraController.getElevationDeg()));
    document.body.dataset.playerYaw = this.player.movement.yaw.toFixed(2);
    document.body.dataset.playerX = this.player.movement.x.toFixed(2);
    document.body.dataset.playerZ = this.player.movement.z.toFixed(2);
    document.body.dataset.hotbarSlot = String(this.player.inventory.selectedSlotIndex);
    document.body.dataset.buildingActive = String(this.buildingManager.active);
    document.body.dataset.buildingCatalog = String(this.buildingManager.catalogOpen);
    document.body.dataset.buildingPlaced = String(this.buildingManager.structures.length);
    document.body.dataset.cameraMode = this.rangedAimCam.isActive()
      ? 'bow_aim'
      : this.cameraController.isFirstPerson()
        ? '1p'
        : '3p';
    document.body.dataset.cameraFpBlend = this.cameraController.getFpBlend().toFixed(2);
    document.body.dataset.cameraOccluded = String(this.cameraEnv.fader.getActiveFadedCount());
    document.body.dataset.rangedAim = String(this.rangedAimCam.isActive());
    document.body.dataset.cameraAimBlend = this.rangedAimCam.getBlend().toFixed(2);
    document.body.dataset.bowCharge = this.player.bow.chargeRatio.toFixed(2);
    document.body.dataset.bowComboStep = String(
      this.player.bow.isAttacking ? this.player.bow.currentStepIndex + 1 : 0,
    );
    document.body.dataset.bowRainActive = String(this.player.special.rainZones.length);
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
    if (this.phase !== 'playing' || !this.rangedAimCam.isActive()) return;
    this.rangedAimCam.rotateAim(deltaX, deltaY);
  }

  private updateCenterAim(): void {
    if (this.phase !== 'playing') return;
    const cam = this.cameraController.camera;
    cam.updateMatrixWorld();

    const rangedAiming = this.rangedAimCam.isActive();
    _raycaster.setFromCamera(_centerNdc, cam);

    const rayTargets: THREE.Object3D[] = [];
    if (this.enemy.state !== 'death' && this.enemy.hp > 0) {
      this.enemyRig.hitProxy.updateMatrixWorld();
      rayTargets.push(this.enemyRig.hitProxy);
    }
    const buildingMeshes = this.buildingManager.getPlacedMeshObjects();
    for (let i = 0; i < buildingMeshes.length; i++) {
      rayTargets.push(buildingMeshes[i]);
    }
    for (let i = 0; i < this.arena.obstacleMeshes.length; i++) {
      rayTargets.push(this.arena.obstacleMeshes[i]);
    }
    rayTargets.push(this.arena.terrainMesh);

    const ray = _raycaster.ray;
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

    const hits = _raycaster.intersectObjects(rayTargets, true);
    let chosenHitPoint: THREE.Vector3 | null = null;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (!h.object.visible) continue;
      if (h.distance <= minAllowedHitDist) continue;
      chosenHitPoint = h.point;
      break;
    }

    let target3D: { x: number; y: number; z: number };
    if (chosenHitPoint) {
      target3D = { x: chosenHitPoint.x, y: chosenHitPoint.y, z: chosenHitPoint.z };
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
      const projObs = [...ARENA_OBSTACLES, ...this.buildingManager.getObstaclesForProjectiles()];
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
      this.buildingManager.getPlacedMeshObjects(),
      {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      },
    );
    const { snapChanged } = this.buildingManager.updateAimAndPreview(hit, this.buildSyncContext());
    if (snapChanged) {
      this.sound.playBuildSnap();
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

  private resetWorldState(): void {
    this.buildingManager.resetAll();
    this.projectileWorld = createProjectileWorld();
    this.activeDamagePopups = [];
    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
      this.environmentConfig,
    );
    this.enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
    this.hitstopTimer = 0;
    this.damageDealt = 0;
    this.damageTaken = 0;
    this.elapsedSeconds = 0;
    this.endBeatTimer = 0;
    this.lastFootstepDist = 0;
    this.hadActiveCooldown = false;
    this.waystoneActiveGlow = true;
    this.lastCombatSlotIndex = 0;

    this.cameraController.resetOrientation(0);
    this.rangedAimCam.reset(0);
    this.rangedAimBlocked = false;
    this.rangedPredictedScreenX = null;
    this.rangedPredictedScreenY = null;
    this.rangedTargetDistance = null;
    this.cameraEnv.reset(this.cameraController.getTargetDistance());
    this.syncHeroFirstPersonVisibility(0);
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.05);
    this.animController.updateEnemyRig(this.enemyRig, this.enemy, 0.05);
    this.animController.updateProjectiles(this.projectileWorld);
    this.animController.updateRainZones([]);
    this.cameraController.snapToTarget({
      x: this.player.movement.x,
      y: this.player.movement.y,
      z: this.player.movement.z,
    });
  }

  private syncHeroFirstPersonVisibility(fpBlend: number): void {
    this.heroRig.headGroup.visible = fpBlend < 0.32;
    this.heroRig.cloak.visible = fpBlend < 0.32;
    this.heroRig.bodyPivot.visible = fpBlend < 0.52;
    this.heroRig.contactShadow.visible = fpBlend < 0.72;
  }

  private handleAttack(): void {
    if (this.phase !== 'playing' || this.buildingManager.active) return;
    this.sound.unlock();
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
        const step = this.player.sword.currentStepIndex + 1;
        this.sound.playSwordSwing(step);
        this.animController.triggerSlashArc(
          this.player.movement.x,
          this.player.movement.y,
          this.player.movement.z,
          this.player.sword.swingYaw,
          step,
        );
      }
      this.syncBodyDataset();
      this.emitHud(true);
    } else if (rangedEquipped && !this.player.bow.isAttacking) {
      this.exitRangedAimMode(true);
    }
  }

  private handleAttackRelease(): void {
    if (this.phase !== 'playing' || this.buildingManager.active) return;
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

  private handleSpecialAttack(key: SpecialAttackKey): void {
    if (this.phase !== 'playing' || this.buildingManager.active) return;
    this.sound.unlock();
    this.updateCenterAim();
    if (commandSpecialAttack(this.player, key)) {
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

  private handleInteractKey(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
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
    }
    this.emitHud(true);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.phase === 'title') {
      this.animController.updatePlayerRig(this.heroRig, this.player, dt);
      this.animController.updateEnemyRig(this.enemyRig, this.enemy, dt);
      this.arena.update(dt, elapsed, true);
      this.cameraController.updateTitlePan(dt, {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      });
    } else if (this.phase === 'playing') {
      this.elapsedSeconds += dt;
      // Keep aim camera engaged while drawing/preparing bow basic or bow special, and blend smoothly out once released/cancelled/unequipped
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
      const camFwd = this.rangedAimCam.isActive()
        ? (() => {
            const r = THREE.MathUtils.degToRad(this.rangedAimCam.getYawDeg());
            return { x: -Math.sin(r), z: -Math.cos(r) };
          })()
        : this.cameraController.getGroundForward();
      const moveWorldDir = cameraInputToWorldDir(axes.forward, axes.right, camFwd.x, camFwd.z);
      commandSetMoveDirection(this.player, moveWorldDir.x, moveWorldDir.z);

      this.updateCenterAim();
      this.buildingManager.stepTimers(dt);
      this.input.tickHeldMouse(dt);

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        const dynamicBuildingObstacles = this.buildingManager.getObstaclesForActor(
          this.player.movement.y,
        );
        const combinedObstacles =
          dynamicBuildingObstacles.length > 0
            ? [...ARENA_OBSTACLES, ...dynamicBuildingObstacles]
            : ARENA_OBSTACLES;

        const projectileBuildingObstacles = this.buildingManager.getObstaclesForProjectiles();
        const combinedProjectileObstacles =
          projectileBuildingObstacles.length > 0
            ? [...ARENA_OBSTACLES, ...projectileBuildingObstacles]
            : ARENA_OBSTACLES;

        const events = stepCombatSimulation(
          this.player,
          this.enemy,
          dt,
          combinedObstacles,
          ARENA_BOUNDS,
          TERRAIN_ZONES,
          (x, z, curY) => this.buildingManager.getWalkableHeightAt(x, z, curY, TERRAIN_ZONES),
          {
            projectiles: this.projectileWorld,
            projectileObstacles: combinedProjectileObstacles,
          },
        );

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
          this.sound.playSwordSwing(events.playerSwordSwingStarted);
          this.animController.triggerSlashArc(
            this.player.movement.x,
            this.player.movement.y,
            this.player.movement.z,
            this.player.sword.swingYaw,
            events.playerSwordSwingStarted,
          );
        }

        if (events.playerSwordHitEnemy) {
          const hit = events.playerSwordHitEnemy;
          this.damageDealt += hit.damage;
          this.sound.playSwordImpact(hit.step === 3 || hit.killed, hit.isCritical);
          this.animController.spawnBurst(
            hit.hitX,
            this.enemy.y + 1.15,
            hit.hitZ,
            hit.killed ? 24 : hit.isCritical ? 20 : hit.step === 3 ? 18 : 12,
            hit.killed ? 0xf97316 : hit.isCritical ? 0xfde047 : 0xfbbf24,
            hit.killed ? 6.2 : hit.isCritical ? 5.6 : 4.8,
          );
          if (hit.killed) {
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
          if (hit.killed) {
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
          this.sound.playSwordImpact(hit.key !== 'z' || hit.killed, hit.isCritical);
          this.animController.spawnBurst(
            hit.hitX,
            this.enemy.y + 1.18,
            hit.hitZ,
            hit.killed ? 28 : hit.key === 'c' ? 22 : hit.key === 'x' ? 18 : 14,
            hit.killed ? 0xf97316 : hit.key === 'z' ? 0xa5f3fc : hit.key === 'x' ? 0xfcd34d : 0x38bdf8,
            hit.killed ? 6.6 : hit.key === 'c' ? 6.0 : 5.0,
          );
          if (hit.killed) {
            this.sound.playVictoryFanfare();
          }
        }

        if (events.enemyWindupStarted) {
          this.sound.playEnemyWindup(events.enemyWindupStarted === 'heavy');
        }

        if (events.playerBlocked) {
          this.damageTaken += events.playerBlocked.damage;
          this.sound.playGuardBlock();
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

      for (let i = this.activeDamagePopups.length - 1; i >= 0; i--) {
        this.activeDamagePopups[i].age += dt;
        if (this.activeDamagePopups[i].age >= this.activeDamagePopups[i].duration) {
          this.activeDamagePopups.splice(i, 1);
        }
      }

      const rainZoneViews: { x: number; y: number; z: number; radius: number; alpha?: number }[] = [];
      for (let i = 0; i < this.player.special.rainZones.length; i++) {
        const rz = this.player.special.rainZones[i];
        rainZoneViews.push({
          x: rz.targetX,
          y: rz.targetY,
          z: rz.targetZ,
          radius: rz.zoneRadius,
          alpha: 1,
        });
      }
      if (
        this.player.special.isExecuting &&
        this.player.special.weaponSet === 'bow' &&
        this.player.special.activeKey === 'x' &&
        this.player.special.phase === 'windup'
      ) {
        const previewPt = resolveArrowRainTargetPoint(
          { x: this.player.movement.x, z: this.player.movement.z },
          this.player.movement.groundY,
          this.player.special.swingYaw,
          this.player.aimTarget3D ?? this.player.special.aimTarget3D,
          ARENA_BOUNDS,
          TERRAIN_ZONES,
          COMBAT_BALANCE.bowSpecials.x.maxCastRange,
        );
        rainZoneViews.push({
          x: previewPt.x,
          y: previewPt.y,
          z: previewPt.z,
          radius: COMBAT_BALANCE.bowSpecials.x.zoneRadius,
          alpha: 0.72,
        });
      }
      this.animController.updateRainZones(rainZoneViews);

      this.animController.updatePlayerRig(this.heroRig, this.player, dt);
      this.animController.updateEnemyRig(this.enemyRig, this.enemy, dt);
      this.animController.updateProjectiles(this.projectileWorld);
      this.animController.updateVfx(dt);
      this.arena.update(dt, elapsed, this.waystoneActiveGlow);

      const playerProbePos = {
        x: this.player.movement.x,
        y: this.player.movement.y,
        z: this.player.movement.z,
      };
      const playerFocusPos = {
        x: this.player.movement.x,
        y: this.player.movement.groundY,
        z: this.player.movement.z,
      };
      const desiredDist = this.cameraController.getTargetDistance();
      const idealTpCam = this.cameraController.computeThirdPersonCameraPos(
        playerFocusPos,
        this.cameraEnv.state.effectiveTpDistance,
      );
      const adaptation = this.cameraEnv.update(
        this.scene,
        playerProbePos,
        camFwd.x,
        camFwd.z,
        idealTpCam,
        desiredDist,
        dt,
      );

      this.syncHeroFirstPersonVisibility(adaptation.fpBlend);
      this.cameraController.updateGameplay(
        dt,
        playerFocusPos,
        this.player.movement.vx,
        this.player.movement.vz,
        adaptation,
      );

      const aimBlend = this.rangedAimCam.stepAndBlendCamera(
        this.cameraController.camera,
        playerProbePos,
        dt,
        [...this.buildingManager.getPlacedMeshObjects(), ...this.arena.obstacleMeshes],
      );
      this.syncHeroFirstPersonVisibility(adaptation.fpBlend * (1 - aimBlend));

      if (this.rangedAimCam.isActive()) {
        this.updateCenterAim();
      }

      // Update 3D building preview & aim AFTER camera transform updates for zero-lag alignment
      if (this.buildingManager.active) {
        this.updateBuildingAim();
      }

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

    this.renderer.render(this.scene, this.cameraController.camera);

    const now = performance.now();
    const cds = this.player.special.cooldowns;
    const anyCooldownActive = cds.z > 0 || cds.x > 0 || cds.c > 0;
    const cooldownJustFinished = this.hadActiveCooldown && !anyCooldownActive;
    this.hadActiveCooldown = anyCooldownActive;

    const pushIntervalMs = anyCooldownActive ? 50 : 66;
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
    this.lastHudPushTime = performance.now();

    const equippedItem = getEquippedItem(this.player.inventory);
    const equippedWeapon = getEquippedWeaponDefinition(this.player.inventory);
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
      playerHp: Math.round(this.player.hp),
      playerMaxHp: this.player.maxHp,
      playerLevel: getPlayerProgressionLevel(this.player),
      hotbarSlots: buildHotbarHudView(this.player.inventory),
      selectedHotbarIndex: this.player.inventory.selectedSlotIndex,
      equippedWeaponName: equippedItem?.name ?? null,
      equippedWeaponCategory: equippedWeapon?.category ?? null,
      equippedAbilities: buildEquippedAbilitiesHudView(
        this.player.inventory,
        this.player.special,
      ),
      building: this.buildingManager.buildHudSnapshot(),
      rangedAim: {
        active: this.rangedAimCam.isActive(),
        isDrawing: this.player.bow.isDrawing,
        reticleX: 0.5,
        reticleY: 0.5,
        chargeRatio: this.player.bow.chargeRatio,
        comboStep: this.player.bow.isAttacking
          ? getActiveBowComboStep(this.player.bow).step
          : this.player.bow.comboResetTimer > 0
            ? getBowComboStepByIndex(this.player.bow.nextComboStepIndex).step
            : 0,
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
      isDefending: this.player.isDefending,
      comboStep: this.player.sword.isAttacking
        ? ((this.player.sword.currentStepIndex + 1) as 1 | 2 | 3)
        : this.player.bow.isAttacking
          ? getActiveBowComboStep(this.player.bow).step
          : 0,
      damageDealt: Math.round(this.damageDealt),
      damageTaken: Math.round(this.damageTaken),
      elapsedSeconds: Math.round(this.elapsedSeconds),
      damagePopups: projectedPopups,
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
    this.buildingManager.dispose();
    this.animController.dispose();
    this.heroRig.dispose();
    this.enemyRig.dispose();
    this.arena.dispose();
    Object.values(this.textures).forEach((t) => t.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
