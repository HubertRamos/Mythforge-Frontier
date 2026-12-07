import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  FreeCameraPose,
  FreeWorldCameraController,
  WorldCameraScalePreset,
} from '../camera/freeWorldCamera';
import { ThirdPersonWorldCamera } from '../camera/thirdPersonWorldCamera';
import { clamp, lerp } from '../core/math';
import { WorldCharacterVisuals } from '../rendering/worldCharacterVisuals';
import { createWorldOceanMaterial, WorldOceanMaterialHandle } from '../rendering/worldOceanMaterial';
import { QuadtreeTerrainStats, WorldQuadtreeTerrain } from '../rendering/worldTerrainMesh';
import { ChunkStreamingManager, ChunkStreamingStats } from './chunkSystem';
import {
  createWorldCharacterState,
  stepWorldCharacterFixed,
  WorldCharacterAnimState,
  WorldCharacterState,
} from './worldCharacterPhysics';
import { DEFAULT_WORLD_SEED, LandformType, SEA_LEVEL } from './worldConfig';
import { WorldGeographicModel } from './worldData';

export type WorldExploreMode = 'aerial' | 'character';

export interface WorldContinentHudInfo {
  id: string;
  index: number;
  name: string;
  archetype: string;
  centerX: number;
  centerZ: number;
  baseScale: number;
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
  playerX: number | null;
  playerY: number | null;
  playerZ: number | null;
  playerSpeed: number;
  playerAnimState: WorldCharacterAnimState | null;
  playerIsGrounded: boolean;
  continents: readonly WorldContinentHudInfo[];
  chunkStats: ChunkStreamingStats;
  quadStats: QuadtreeTerrainStats;
  fps: number;
}

export interface WorldEnginePerfMetrics {
  environment: 'software-webgl' | 'hardware-webgl';
  exploreMode: WorldExploreMode;
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  activeLeafNodes: number;
  loadedVoxelChunks: number;
  loadedVoxelSections: number;
  frustumCulledTotal: number;
  playerPos: { x: number; y: number; z: number } | null;
  playerAnimState: WorldCharacterAnimState | null;
  playerIsGrounded: boolean | null;
  seed: string;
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

const SKY_ABOVE_COLOR = new THREE.Color(0x9dc0dc);
const SKY_HIGH_ORBIT_COLOR = new THREE.Color(0x5278a4);
const SKY_UNDERWATER_COLOR = new THREE.Color(0x0b2d48);
const _skyTmp = new THREE.Color();
const _projScreenMatrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();

const _aPos = new THREE.Vector3();
const _aLook = new THREE.Vector3();
const _aQuat = new THREE.Quaternion();
const _tpPos = new THREE.Vector3();
const _tpLook = new THREE.Vector3();
const _tpQuat = new THREE.Quaternion();
const _blendMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);

/**
 * Main 3D World Engine for Mythforge Frontier (Implementations 01 & 02).
 * Independently manages the 5-continent world, Quadtree LOD terrain, 16x16x16 progressive voxel chunks,
 * depth-shaded 3D ocean surface, free aerial/submarine camera, and third-person character exploration.
 */
export class WorldEngine {
  private readonly container: HTMLElement;
  private readonly onSnapshot: (snap: WorldExplorerHudSnapshot) => void;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraController: FreeWorldCameraController;
  private readonly tpCamera = new ThirdPersonWorldCamera();
  private readonly characterVisuals: WorldCharacterVisuals;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;

  private world: WorldGeographicModel;
  private oceanMatHandle: WorldOceanMaterialHandle;
  private chunkStreamer: ChunkStreamingManager;
  private quadTerrain: WorldQuadtreeTerrain;

  private titleOrbitMode: boolean;
  private exploreMode: WorldExploreMode = 'aerial';
  private modeBlend = 0; // 0 = aerial, 1 = third-person character
  private readonly modeTransitionDuration = 0.68;
  private restoreAerialOnExit = true;
  private preservedAerialPose: FreeCameraPose = {
    x: 0,
    y: 4450,
    z: 3650,
    yawDeg: 0,
    pitchDeg: -51,
  };

  private characterSpawned = false;
  private characterState: WorldCharacterState | null = null;
  private characterPhysicsAcc = 0;
  private jumpEdgeQueued = false;

  private disposed = false;
  private frameId = 0;
  private lastSnapshotTime = 0;
  private fpsAvg = 60;
  private lastFrameTs = 0;

  // Input state (pointer lock / drag orbit + keyboard)
  private readonly keysHeld = new Set<string>();
  private isDragging = false;
  private pointerLocked = false;
  private pointerLockIgnoreUntil = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerLockChange: () => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;

  constructor(
    container: HTMLElement,
    initialSeed: string = DEFAULT_WORLD_SEED,
    titleOrbitMode = false,
    onSnapshot: (snap: WorldExplorerHudSnapshot) => void,
  ) {
    this.container = container;
    this.titleOrbitMode = titleOrbitMode;
    this.onSnapshot = onSnapshot;
    this.isSoftwareGl = detectSoftwareWebGL();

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
    this.renderer.shadowMap.enabled = false;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = titleOrbitMode ? 'default' : 'grab';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = SKY_ABOVE_COLOR.clone();
    this.fog = new THREE.FogExp2(SKY_ABOVE_COLOR.getHex(), 0.00008);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(0xb8d8f4, 0x2f3b32, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 2.35);
    this.sunLight.position.set(2800, 3200, 1900);
    this.scene.add(this.sunLight);

    const rimLight = new THREE.DirectionalLight(0x7cb4e8, 0.45);
    rimLight.position.set(-2600, 1200, -2400);
    this.scene.add(rimLight);

    this.cameraController = new FreeWorldCameraController(w / h);
    this.cameraController.snapToPose(this.preservedAerialPose);

    this.world = new WorldGeographicModel(initialSeed);
    this.oceanMatHandle = createWorldOceanMaterial();
    this.chunkStreamer = new ChunkStreamingManager(this.world, this.scene);
    this.quadTerrain = new WorldQuadtreeTerrain(
      this.world,
      this.scene,
      this.oceanMatHandle,
      this.chunkStreamer,
    );
    this.characterVisuals = new WorldCharacterVisuals(
      this.scene,
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraController.camera);
    }

    const dom = this.renderer.domElement;

    this.boundPointerDown = (e: PointerEvent) => {
      if (this.titleOrbitMode) return;
      if (this.exploreMode === 'character') {
        if (e.button === 0 && document.pointerLockElement !== dom) {
          try {
            const maybePromise = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (maybePromise && typeof maybePromise.catch === 'function') {
              maybePromise.catch(() => {
                // Pointer lock denied/unavailable (e.g. headless/iframe); drag orbit remains active seamlessly
              });
            }
          } catch {
            // Fallback drag orbit works without pointer lock
          }
        }
        if (e.button === 0 || e.button === 2) {
          this.isDragging = true;
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          dom.style.cursor = 'grabbing';
          try {
            dom.setPointerCapture?.(e.pointerId);
          } catch {
            // Synthetic or pointer-locked events may not have active pointer capture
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
      if (this.titleOrbitMode) return;

      if (this.exploreMode === 'character') {
        if (document.pointerLockElement === dom) {
          if (performance.now() < this.pointerLockIgnoreUntil) {
            return;
          }
          const mx = e.movementX || 0;
          const my = e.movementY || 0;
          // Discard single-event cursor-warp spikes emitted by some browsers/VMs upon pointer lock
          if (Math.abs(mx) > 220 || Math.abs(my) > 220) {
            return;
          }
          this.tpCamera.rotateByPixels(mx, my);
          return;
        }
        if (this.isDragging) {
          const dx = e.clientX - this.lastPointerX;
          const dy = e.clientY - this.lastPointerY;
          this.lastPointerX = e.clientX;
          this.lastPointerY = e.clientY;
          this.tpCamera.rotateByPixels(dx, dy);
        }
        return;
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.cameraController.rotateByPixels(dx, dy);
    };

    this.boundPointerUp = (e: PointerEvent) => {
      if (this.isDragging) {
        this.isDragging = false;
        dom.style.cursor = this.titleOrbitMode
          ? 'default'
          : this.exploreMode === 'character'
            ? 'crosshair'
            : 'grab';
        try {
          if (dom.hasPointerCapture?.(e.pointerId)) {
            dom.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors when pointer is already released
        }
      }
    };

    this.boundPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === dom;
      if (this.pointerLocked) {
        this.pointerLockIgnoreUntil = performance.now() + 60;
      }
      this.emitSnapshot(true);
    };

    this.boundWheel = (e: WheelEvent) => {
      if (this.titleOrbitMode) return;
      e.preventDefault();
      if (this.exploreMode === 'character') {
        this.tpCamera.zoomByWheel(e.deltaY);
      } else {
        this.cameraController.zoomByWheel(e.deltaY);
      }
    };

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (this.titleOrbitMode) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.code === 'KeyV' && !e.repeat) {
        e.preventDefault();
        this.toggleExploreMode();
        return;
      }

      if (e.code === 'Escape') {
        if (document.pointerLockElement === dom) {
          document.exitPointerLock?.();
        }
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

      if (e.code === 'Space' && !e.repeat && this.exploreMode === 'character') {
        this.jumpEdgeQueued = true;
      }

      this.keysHeld.add(e.code);
    };

    this.boundKeyUp = (e: KeyboardEvent) => {
      this.keysHeld.delete(e.code);
    };

    this.boundBlur = () => {
      this.keysHeld.clear();
      this.isDragging = false;
      this.jumpEdgeQueued = false;
      dom.style.cursor = this.titleOrbitMode
        ? 'default'
        : this.exploreMode === 'character'
          ? 'crosshair'
          : 'grab';
    };

    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();

    dom.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    dom.addEventListener('wheel', this.boundWheel, { passive: false });
    dom.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitSnapshot(true);
    this.clock.start();
    this.tick();
  }

  public setTitleOrbitMode(orbit: boolean): void {
    if (this.titleOrbitMode === orbit) return;
    this.titleOrbitMode = orbit;
    this.keysHeld.clear();
    this.isDragging = false;
    this.jumpEdgeQueued = false;
    if (orbit && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.renderer.domElement.style.cursor = orbit
      ? 'default'
      : this.exploreMode === 'character'
        ? 'crosshair'
        : 'grab';
    if (!orbit) {
      this.exploreMode = 'aerial';
      this.modeBlend = 0;
      this.characterVisuals.setVisible(false);
      this.cameraController.flyToPose({
        x: 0,
        y: 4450,
        z: 3650,
        yawDeg: 0,
        pitchDeg: -51,
      });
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
    this.jumpEdgeQueued = false;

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

      if (!this.characterSpawned || !this.characterState) {
        this.spawnCharacterOnValidGround();
      } else {
        this.chunkStreamer.preloadPatchSync(this.characterState.x, this.characterState.z, 2);
        this.quadTerrain.refineAroundSync(this.characterState.x, this.characterState.z, 44);
      }

      this.characterVisuals.setVisible(true);
      this.exploreMode = 'character';
      this.renderer.domElement.style.cursor = 'crosshair';
    } else {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.restoreAerialOnExit = restoreAerial;
      this.exploreMode = 'aerial';
      this.renderer.domElement.style.cursor = 'grab';
    }

    this.emitSnapshot(true);
  }

  private spawnCharacterOnValidGround(): void {
    const spawn = this.world.findCharacterSpawnPoint();
    this.chunkStreamer.preloadPatchSync(spawn.x, spawn.z, 2);
    this.characterState = createWorldCharacterState(spawn.x, spawn.z, this.chunkStreamer, Math.PI);
    this.quadTerrain.refineAroundSync(this.characterState.x, this.characterState.z, 44);
    this.characterPhysicsAcc = 0;
    this.characterSpawned = true;
    this.tpCamera.snapToCharacter(
      this.characterState.x,
      this.characterState.y,
      this.characterState.z,
      0,
    );
    this.characterVisuals.snapToState(this.characterState);
  }

  public regenerateSeed(newSeed: string): void {
    const clean = newSeed.trim() || DEFAULT_WORLD_SEED;
    if (clean === this.world.getSeed()) return;

    this.quadTerrain.dispose();
    this.chunkStreamer.dispose();

    this.world = new WorldGeographicModel(clean);
    this.chunkStreamer = new ChunkStreamingManager(this.world, this.scene);
    this.quadTerrain = new WorldQuadtreeTerrain(
      this.world,
      this.scene,
      this.oceanMatHandle,
      this.chunkStreamer,
    );

    this.characterSpawned = false;
    this.characterState = null;

    if (this.exploreMode === 'character') {
      this.spawnCharacterOnValidGround();
      this.characterVisuals.setVisible(true);
      this.modeBlend = 1;
    } else {
      this.characterVisuals.setVisible(false);
      this.flyToScale('global');
    }

    this.emitSnapshot(true);
  }

  public flyToScale(preset: WorldCameraScalePreset): void {
    if (this.exploreMode === 'character') {
      this.setExploreMode('aerial', false);
    }
    const lm = this.world.getCameraLandmarks();
    if (preset === 'global') {
      this.cameraController.flyToPose({
        x: 0,
        y: 4550,
        z: 3750,
        yawDeg: 0,
        pitchDeg: -51,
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

  public getWorldModel(): WorldGeographicModel {
    return this.world;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraController.setAspect(w / h);
    this.renderer.setSize(w, h);
  }

  private getMovementAxes() {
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
    charState: WorldCharacterState,
    tpPose: ReturnType<ThirdPersonWorldCamera['update']>,
  ): void {
    const s = blendAlpha * blendAlpha * (3 - 2 * blendAlpha);

    // Aerial pose quaternion + position (preserved when toggling V, or live flight target when picking HUD preset)
    const aPos = this.restoreAerialOnExit ? this.preservedAerialPose : this.cameraController.getPosition();
    const aYawDeg = this.restoreAerialOnExit ? this.preservedAerialPose.yawDeg : this.cameraController.getYawDeg();
    const aPitchDeg = this.restoreAerialOnExit ? this.preservedAerialPose.pitchDeg : this.cameraController.getPitchDeg();
    const aYawRad = THREE.MathUtils.degToRad(aYawDeg);
    const aPitchRad = THREE.MathUtils.degToRad(aPitchDeg);
    const aFwdX = -Math.sin(aYawRad) * Math.cos(aPitchRad);
    const aFwdY = Math.sin(aPitchRad);
    const aFwdZ = -Math.cos(aYawRad) * Math.cos(aPitchRad);

    _aPos.set(aPos.x, aPos.y, aPos.z);
    _aLook.set(aPos.x + aFwdX * 10, aPos.y + aFwdY * 10, aPos.z + aFwdZ * 10);
    _blendMat.lookAt(_aPos, _aLook, _upVec);
    _aQuat.setFromRotationMatrix(_blendMat);

    // Third-person character pose quaternion + position
    _tpPos.set(tpPose.x, tpPose.y, tpPose.z);
    _tpLook.set(tpPose.lookX, tpPose.lookY, tpPose.lookZ);
    _blendMat.lookAt(_tpPos, _tpLook, _upVec);
    _tpQuat.setFromRotationMatrix(_blendMat);

    if (s >= 0.999) {
      cam.position.copy(_tpPos);
      cam.quaternion.copy(_tpQuat);
    } else {
      cam.position.lerpVectors(_aPos, _tpPos, s);
      cam.quaternion.slerpQuaternions(_aQuat, _tpQuat, s);
    }

    const targetFov = lerp(48, tpPose.fovDeg, s);
    const heightRef = Math.max(6, Math.abs(cam.position.y - charState.visualY));
    const targetNear = lerp(clamp(heightRef * 0.01, 0.35, 18), tpPose.near, s);
    const targetFar = lerp(clamp(Math.abs(cam.position.y) * 9 + 16000, 12000, 56000), tpPose.far, s);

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
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    if (this.lastFrameTs > 0) {
      const frameMs = Math.max(1, now - this.lastFrameTs);
      this.fpsAvg = this.fpsAvg * 0.9 + (1000 / frameMs) * 0.1;
    }
    this.lastFrameTs = now;

    const isTransitioning =
      (this.exploreMode === 'character' && this.modeBlend < 1) ||
      (this.exploreMode === 'aerial' && this.modeBlend > 0);
    const maxDt = this.cameraController.isFlightActive() || isTransitioning ? 0.14 : 0.08;
    const dt = Math.min(this.clock.getDelta(), maxDt);
    const elapsed = this.clock.elapsedTime;

    const cam = this.cameraController.camera;

    if (this.titleOrbitMode) {
      this.characterVisuals.setVisible(false);
      const camPosBefore = this.cameraController.getPosition();
      const groundBelow = this.world.getElevationAt(camPosBefore.x, camPosBefore.z);
      this.cameraController.updateTitleOrbit(dt);
      const focus = this.cameraController.getFocusGroundPoint(groundBelow);
      this.syncSceneFrame(elapsed, cam.position, focus.x, focus.z, focus.altitudeAboveTerrain, null, null);
    } else {
      // Advance smooth mode blend 0 (aerial) <-> 1 (character)
      if (this.exploreMode === 'character' && this.modeBlend < 1) {
        this.modeBlend = Math.min(1, this.modeBlend + dt / this.modeTransitionDuration);
      } else if (this.exploreMode === 'aerial' && this.modeBlend > 0) {
        this.modeBlend = Math.max(0, this.modeBlend - dt / this.modeTransitionDuration);
        if (!this.restoreAerialOnExit) {
          const curCamPos = this.cameraController.getPosition();
          this.cameraController.updateFreeFlight(
            dt,
            this.getMovementAxes(),
            this.world.getElevationAt(curCamPos.x, curCamPos.z),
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
        // Pure Mode A: Aerial / Submarine Free Flight (preserved intact)
        const camPosBefore = this.cameraController.getPosition();
        const groundBelow = this.world.getElevationAt(camPosBefore.x, camPosBefore.z);
        this.cameraController.updateFreeFlight(dt, this.getMovementAxes(), groundBelow);

        const camPos = this.cameraController.getPosition();
        const focus = this.cameraController.getFocusGroundPoint(groundBelow);
        this.characterVisuals.setVisible(
          Boolean(this.characterSpawned && this.characterState && camPos.y < 320),
        );
        this.syncSceneFrame(elapsed, cam.position, focus.x, focus.z, focus.altitudeAboveTerrain, null, null);
      } else if (this.characterState) {
        // Mode B (Character Exploration) or Smooth Mode Transition (0 < modeBlend <= 1)
        const char = this.characterState;
        const axes = this.getMovementAxes();
        const camFwd = this.tpCamera.getGroundForward();

        // Only accept character movement once transitioned near/into character mode
        const allowControls = this.exploreMode === 'character';
        const stepResult = stepWorldCharacterFixed(
          char,
          {
            forward: allowControls ? axes.forward : 0,
            right: allowControls ? axes.right : 0,
            sprint: allowControls && axes.boost,
            jumpPressed: allowControls && this.jumpEdgeQueued,
            camForwardX: camFwd.x,
            camForwardZ: camFwd.z,
          },
          dt,
          this.characterPhysicsAcc,
          this.chunkStreamer,
        );
        this.characterPhysicsAcc = stepResult.accumulator;
        this.jumpEdgeQueued = false;

        this.characterVisuals.setVisible(true);
        this.characterVisuals.update(char, dt);

        const tpPose = this.tpCamera.update(dt, char.x, char.visualY, char.z, this.chunkStreamer);
        this.applyBlendedCameraPose(cam, this.modeBlend, char, tpPose);

        const pin = { x: char.x, z: char.z, protectedRadiusChunks: 3 };
        const splitAnchor = { x: char.x, y: char.visualY, z: char.z };
        this.syncSceneFrame(elapsed, cam.position, char.x, char.z, 10, pin, splitAnchor);
      }
    }

    this.renderer.render(this.scene, cam);

    const perf: WorldEnginePerfMetrics = {
      environment: this.isSoftwareGl ? 'software-webgl' : 'hardware-webgl',
      exploreMode: this.exploreMode,
      fps: Number(this.fpsAvg.toFixed(1)),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      activeLeafNodes: this.quadTerrain.stats.activeLeafNodes,
      loadedVoxelChunks: this.chunkStreamer.stats.loadedChunks,
      loadedVoxelSections: this.chunkStreamer.stats.loadedSections,
      frustumCulledTotal:
        this.quadTerrain.stats.frustumCulledNodes + this.chunkStreamer.stats.frustumCulledSections,
      playerPos: this.characterState
        ? {
            x: Number(this.characterState.x.toFixed(2)),
            y: Number(this.characterState.y.toFixed(2)),
            z: Number(this.characterState.z.toFixed(2)),
          }
        : null,
      playerAnimState: this.characterState?.animState ?? null,
      playerIsGrounded: this.characterState?.isGrounded ?? null,
      seed: this.world.getSeed(),
    };
    (window as unknown as { __mythforgeWorldPerf?: WorldEnginePerfMetrics }).__mythforgeWorldPerf =
      perf;

    if (now - this.lastSnapshotTime >= 140) {
      this.emitSnapshot(false);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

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
    const underwater = camPos.y < SEA_LEVEL - 0.35;

    this.oceanMatHandle.setUnderwater(underwater);
    this.oceanMatHandle.update(elapsed);

    if (underwater) {
      (this.scene.background as THREE.Color).copy(SKY_UNDERWATER_COLOR);
      this.fog.color.copy(SKY_UNDERWATER_COLOR);
      this.fog.density = 0.0024;
      this.hemiLight.intensity = 1.25;
      this.sunLight.intensity = 1.6;
    } else {
      const orbitT = Math.min(1, Math.max(0, (camPos.y - 400) / 4200));
      _skyTmp.copy(SKY_ABOVE_COLOR).lerp(SKY_HIGH_ORBIT_COLOR, orbitT);
      (this.scene.background as THREE.Color).copy(_skyTmp);
      this.fog.color.copy(_skyTmp);
      this.fog.density = 0.00052 / (1 + Math.max(0, camPos.y) * 0.0012);
      this.hemiLight.intensity = 0.92;
      this.sunLight.intensity = 2.35;
    }

    cam.updateMatrixWorld();
    _projScreenMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMatrix);

    this.chunkStreamer.update(
      focusX,
      focusZ,
      altitudeAboveTerrain,
      _frustum,
      this.isSoftwareGl,
      pin,
    );
    this.quadTerrain.update(cam, _frustum, this.isSoftwareGl, splitAnchor);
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
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private emitSnapshot(force: boolean): void {
    if (!force && this.titleOrbitMode) return;
    this.lastSnapshotTime = performance.now();

    const cam = this.cameraController.camera;
    const refPos =
      this.exploreMode === 'character' && this.characterState
        ? { x: this.characterState.x, z: this.characterState.z }
        : { x: cam.position.x, z: cam.position.z };

    const sample = this.world.sampleAt(refPos.x, refPos.z);
    const activeCont =
      sample.continentIndex >= 0
        ? this.world.getContinents()[sample.continentIndex]?.name ?? null
        : null;

    const yawDeg =
      this.exploreMode === 'character'
        ? this.tpCamera.getYawDeg()
        : this.cameraController.getYawDeg();
    const pitchDeg =
      this.exploreMode === 'character'
        ? this.tpCamera.getPitchDeg()
        : this.cameraController.getPitchDeg();

    const isTransitioning =
      (this.exploreMode === 'character' && this.modeBlend < 0.999) ||
      (this.exploreMode === 'aerial' && this.modeBlend > 0.001);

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
      isUnderwater: cam.position.y < SEA_LEVEL - 0.35,
      terrainElevationBelow: Math.round(sample.elevation),
      activeContinentName: activeCont,
      activeLandform: sample.landform,
      playerX: this.characterState ? Number(this.characterState.x.toFixed(1)) : null,
      playerY: this.characterState ? Number(this.characterState.y.toFixed(1)) : null,
      playerZ: this.characterState ? Number(this.characterState.z.toFixed(1)) : null,
      playerSpeed: this.characterState ? Number(this.characterState.horizontalSpeed.toFixed(1)) : 0,
      playerAnimState: this.characterState?.animState ?? null,
      playerIsGrounded: this.characterState?.isGrounded ?? false,
      continents: this.world.getContinents().map((c) => ({
        id: c.id,
        index: c.index,
        name: c.name,
        archetype: c.archetype,
        centerX: Math.round(c.centerX),
        centerZ: Math.round(c.centerZ),
        baseScale: c.baseScale,
      })),
      chunkStats: { ...this.chunkStreamer.stats },
      quadStats: { ...this.quadTerrain.stats },
      fps: Math.round(this.fpsAvg),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    if (document.pointerLockElement === dom) {
      document.exitPointerLock?.();
    }
    dom.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    dom.removeEventListener('wheel', this.boundWheel);
    dom.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);

    this.characterVisuals.dispose();
    this.quadTerrain.dispose();
    this.chunkStreamer.dispose();
    this.oceanMatHandle.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}

