import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { SoundEngine } from '../audio/soundEngine';
import { IsometricCameraController } from '../camera/isometricCamera';
import {
  commandAttack,
  commandDodge,
  commandInteract,
  commandJump,
  commandSetAimPoint,
  commandSetDefending,
  commandSetMoveDirection,
  commandShiftRoot,
  commandSpecialAttack,
  createPlayerCharacter,
  getPlayerProgressionLevel,
  PlayerCharacter,
} from '../character/playerCharacter';
import { stepCombatSimulation } from '../combat/combatSystem';
import { cameraInputToWorldDir, intersectRayHorizontalPlane } from './math';
import { GamePhase, HUDStateSnapshot, SpecialAttackKey } from './types';
import { createSentinelEnemy, SentinelEnemy } from '../enemies/sentinelEnemy';
import {
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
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
  private readonly textures: ProceduralTextureSet;
  private readonly arena: ArenaSceneHandles;
  private readonly heroRig: CharacterRig;
  private readonly enemyRig: EnemyRig;
  private readonly animController: AnimationController;
  private readonly sound = new SoundEngine();
  private readonly input: InputManager;
  private readonly resizeObserver: ResizeObserver;
  private readonly clock = new THREE.Clock();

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
    this.textures = createProceduralTextures(
      this.isSoftwareGl ? 1 : this.renderer.capabilities.getMaxAnisotropy(),
    );

    this.arena = buildArenaScene(this.scene, this.textures, this.isSoftwareGl);
    this.heroRig = buildCharacterRig(this.textures.contactShadow, this.textures.metalBrushBump);
    this.scene.add(this.heroRig.root);

    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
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
      onSpecialPressed: (key) => this.handleSpecialAttack(key),
      onDefendChanged: (held) => {
        if (this.phase === 'playing') {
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
    });

    this.input.setPhaseState(this.phase === 'title', this.phase === 'playing');
    this.syncBodyDataset();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitHud(true);
    this.clock.start();
    this.tick();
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
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraController.setAspect(w / h);
    this.renderer.setSize(w, h);
  }

  private updateCenterAim(): void {
    if (this.phase !== 'playing') return;
    this.cameraController.camera.updateMatrixWorld();
    _raycaster.setFromCamera(_centerNdc, this.cameraController.camera);

    const terrainHits = _raycaster.intersectObject(this.arena.terrainMesh, false);
    if (terrainHits.length > 0) {
      const pt = terrainHits[0].point;
      commandSetAimPoint(this.player, { x: pt.x, z: pt.z });
      return;
    }

    const ray = _raycaster.ray;
    const hitPoint = intersectRayHorizontalPlane(
      ray.origin.x,
      ray.origin.y,
      ray.origin.z,
      ray.direction.x,
      ray.direction.y,
      ray.direction.z,
      this.player.movement.groundY,
    );
    commandSetAimPoint(this.player, hitPoint);
  }

  public startGame(): void {
    this.sound.unlock();
    this.resetWorldState();
    this.phase = 'playing';
    this.input.setPhaseState(false, true);
    this.input.requestPointerLock();
    this.updateCenterAim();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public returnToTitle(): void {
    this.resetWorldState();
    this.phase = 'title';
    this.input.setPhaseState(true, false);
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.input.setPhaseState(false, false);
      this.syncBodyDataset();
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.input.setPhaseState(false, true);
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
    this.player = createPlayerCharacter(
      PLAYER_SPAWN,
      PLAYER_INITIAL_YAW,
      PLAYER_RADIUS,
      TERRAIN_ZONES,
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

    this.cameraController.resetOrientation(0);
    this.animController.updatePlayerRig(this.heroRig, this.player, 0.05);
    this.animController.updateEnemyRig(this.enemyRig, this.enemy, 0.05);
    this.cameraController.snapToTarget({
      x: this.player.movement.x,
      y: this.player.movement.y,
      z: this.player.movement.z,
    });
  }

  private handleAttack(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.updateCenterAim();
    const swung = commandAttack(this.player);
    if (swung) {
      const step = this.player.sword.currentStepIndex + 1;
      this.sound.playSwordSwing(step);
      this.animController.triggerSlashArc(
        this.player.movement.x,
        this.player.movement.y,
        this.player.movement.z,
        this.player.sword.swingYaw,
        step,
      );
      this.syncBodyDataset();
    }
  }

  private handleSpecialAttack(key: SpecialAttackKey): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.updateCenterAim();
    if (commandSpecialAttack(this.player, key)) {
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
    commandInteract(this.player, ws, () => this.activateWaystone());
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
      const axes = this.input.getMoveAxes();
      const camFwd = this.cameraController.getGroundForward();
      const moveWorldDir = cameraInputToWorldDir(axes.forward, axes.right, camFwd.x, camFwd.z);
      commandSetMoveDirection(this.player, moveWorldDir.x, moveWorldDir.z);

      this.updateCenterAim();

      this.input.tickHeldMouse(dt);

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        const events = stepCombatSimulation(
          this.player,
          this.enemy,
          dt,
          ARENA_OBSTACLES,
          ARENA_BOUNDS,
          TERRAIN_ZONES,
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
          this.damageDealt += events.playerSwordHitEnemy.damage;
          this.sound.playSwordImpact(
            events.playerSwordHitEnemy.step === 3 || events.playerSwordHitEnemy.killed,
          );
          this.animController.spawnBurst(
            events.playerSwordHitEnemy.hitX,
            this.enemy.y + 1.15,
            events.playerSwordHitEnemy.hitZ,
            events.playerSwordHitEnemy.killed ? 24 : events.playerSwordHitEnemy.step === 3 ? 18 : 12,
            events.playerSwordHitEnemy.killed ? 0xf97316 : 0xfbbf24,
            events.playerSwordHitEnemy.killed ? 6.2 : 4.8,
          );
          if (events.playerSwordHitEnemy.killed) {
            this.sound.playVictoryFanfare();
          }
        }

        if (events.playerSpecialEnteredActive) {
          const key = events.playerSpecialEnteredActive;
          this.sound.playSpecialCast(key);
          this.animController.triggerSpecialVfx(
            key,
            this.player.movement.x,
            this.player.movement.y,
            this.player.movement.z,
            this.player.special.swingYaw,
          );
        }

        if (events.playerSpecialHitEnemy) {
          const hit = events.playerSpecialHitEnemy;
          this.damageDealt += hit.damage;
          this.sound.playSwordImpact(hit.key !== 'z' || hit.killed);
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

      this.animController.updatePlayerRig(this.heroRig, this.player, dt);
      this.animController.updateEnemyRig(this.enemyRig, this.enemy, dt);
      this.animController.updateVfx(dt);
      this.arena.update(dt, elapsed, this.waystoneActiveGlow);
      this.cameraController.updateGameplay(
        dt,
        {
          x: this.player.movement.x,
          y: this.player.movement.groundY,
          z: this.player.movement.z,
        },
        this.player.movement.vx,
        this.player.movement.vz,
      );

      if (!this.player.alive) {
        this.endBeatTimer += dt;
        if (this.endBeatTimer >= 0.75) {
          this.phase = 'gameover';
          this.input.setPhaseState(false, false);
          this.emitHud(true);
        }
      } else if (this.enemy.state === 'death') {
        this.endBeatTimer += dt;
        if (this.endBeatTimer >= 1.05) {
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

    this.onHudUpdate({
      phase: this.phase,
      playerHp: Math.round(this.player.hp),
      playerMaxHp: this.player.maxHp,
      playerLevel: getPlayerProgressionLevel(this.player),
      hotbarSlots: buildHotbarHudView(this.player.inventory),
      selectedHotbarIndex: this.player.inventory.selectedSlotIndex,
      equippedAbilities: buildEquippedAbilitiesHudView(
        this.player.inventory,
        this.player.special,
      ),
      isDefending: this.player.isDefending,
      comboStep: this.player.sword.isAttacking
        ? ((this.player.sword.currentStepIndex + 1) as 1 | 2 | 3)
        : 0,
      damageDealt: Math.round(this.damageDealt),
      damageTaken: Math.round(this.damageTaken),
      elapsedSeconds: Math.round(this.elapsedSeconds),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.sound.dispose();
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
