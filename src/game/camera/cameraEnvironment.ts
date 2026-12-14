import * as THREE from 'three';
import { clamp, expDamp, raycastTerrainHeight } from '../core/math';
import { TerrainZone, Vec3 } from '../core/types';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';
import { isCameraIgnoredObject, OcclusionFader } from './occlusionFader';

export interface CameraSpatialProbes {
  /** Distance straight up (+Y) from player chest height (max 5.0) */
  upDist: number;
  /** Distance along -camRight at player chest height (max 5.0) */
  leftDist: number;
  /** Distance along +camRight at player chest height (max 5.0) */
  rightDist: number;
  /** Distance along +camForward at player chest height (max 5.0) */
  frontDist: number;
  /** Distance along -camForward at player chest height (max 5.0) */
  backDist: number;
  /** Distance along reverse 3P camera ray to nearest solid geometry (max desiredTpDistance) */
  backUpDist: number;
  /** Distance along reverse 3P camera ray to non-fadeable terrain/ground (max desiredTpDistance) */
  backTerrainDist: number;
  /** Number of distinct fadeable units obstructing the player-to-camera ray bundle */
  occluderCount: number;
}

export interface CameraAdaptationConfig {
  /** Confinement score (0..1) required to trigger automatic 1P transition */
  enterFpThreshold: number;
  /** Confinement score (0..1) below which camera returns to 3P (hysteresis band) */
  exitFpThreshold: number;
  /** Seconds confinement must stay >= enterFpThreshold before switching to 1P */
  enterFpDelay: number;
  /** Seconds space must stay <= exitFpThreshold before returning to 3P */
  exitFpDelay: number;
  /** Minimum 3P pull-in distance when adapting to tight (but non-1P) spaces */
  minCozyTpDistance: number;
  /** Exponential blend speed between 3P and 1P */
  modeBlendSpeed: number;
  /** Opacity applied to objects obstructing camera line of sight */
  occluderOpacity: number;
}

export const DEFAULT_CAMERA_ADAPTATION_CONFIG: CameraAdaptationConfig = {
  enterFpThreshold: 0.72,
  exitFpThreshold: 0.44,
  enterFpDelay: 0.22,
  exitFpDelay: 0.32,
  minCozyTpDistance: 8.5,
  modeBlendSpeed: 7.5,
  occluderOpacity: 0.18,
};

export interface CameraAdaptationState {
  /** Whether the controller is currently committed to First-Person mode */
  targetFirstPerson: boolean;
  /** Smoothly interpolated transition factor: 0 = full 3P, 1 = full 1P */
  fpBlend: number;
  /** Current computed environmental confinement score (0..1) */
  confinementScore: number;
  /** Smoothly adapted third-person distance */
  effectiveTpDistance: number;
  /** Dwell timer for entering 1P */
  enterDwellTimer: number;
  /** Dwell timer for exiting 1P */
  exitDwellTimer: number;
}

export function createCameraAdaptationState(initialTpDistance = 17.0): CameraAdaptationState {
  return {
    targetFirstPerson: false,
    fpBlend: 0,
    confinementScore: 0,
    effectiveTpDistance: initialTpDistance,
    enterDwellTimer: 0,
    exitDwellTimer: 0,
  };
}

/**
 * Pure geometric spatial confinement metric (0 = wide open, 1 = extremely cramped).
 * Works universally on any world geometry without hardcoding houses, caves, or rooms.
 */
export function computeConfinementScore(probes: CameraSpatialProbes): number {
  // 1. Overhead clearance from chest height (1.35m)
  const veryLowCeiling = probes.upDist <= 1.05; // <= ~2.40m floor-to-ceiling
  const hasCeiling = probes.upDist < 2.25;
  const ceilScore = veryLowCeiling
    ? 1.0
    : hasCeiling
      ? clamp((2.25 - probes.upDist) / 1.2, 0, 0.72)
      : 0;

  // 2. Lateral squeeze (only triggers when BOTH left and right sides are close — hugging a single wall stays 0)
  const widthSpan = probes.leftDist + probes.rightDist;
  const maxSide = Math.max(probes.leftDist, probes.rightDist);
  const lateralScore = maxSide < 2.35 ? clamp((3.7 - widthSpan) / 1.5, 0, 1) : 0;

  // 3. Longitudinal / rear camera space squeeze
  const depthSpan = probes.frontDist + probes.backDist;
  const maxEnd = Math.max(probes.frontDist, probes.backDist);
  const boxDepthScore = maxEnd < 2.35 ? clamp((3.7 - depthSpan) / 1.5, 0, 1) : 0;
  const rearCameraTight = clamp((3.2 - probes.backUpDist) / 1.8, 0, 1);
  const depthScore = Math.max(boxDepthScore, rearCameraTight);

  // 4. Special geometry triggers that make 3P genuinely unusable:
  //    a) Very low ceiling directly overhead (e.g. cave tunnel / low loft <= 2.35m)
  if (veryLowCeiling) {
    return clamp(0.85 + 0.15 * Math.max(lateralScore, depthScore), 0, 1);
  }

  //    b) Tight corridor (< ~2.25m wide between two walls)
  if (widthSpan <= 2.25 && maxSide <= 1.25) {
    const base = 0.42 * ceilScore + 0.3 * lateralScore + 0.28 * depthScore + 0.52;
    return clamp(base, 0, 1);
  }

  //    c) Three-axis enclosed box (small room / cave pocket with ceiling + side walls + tight rear)
  const threeAxisBoost =
    ceilScore > 0.35 && lateralScore > 0.35 && rearCameraTight > 0.4 ? 0.18 : 0;

  const rawScore = 0.42 * ceilScore + 0.3 * lateralScore + 0.28 * depthScore + threeAxisBoost;
  return clamp(rawScore, 0, 1);
}

/**
 * Advances camera adaptation state using hysteresis + dwell timers so mode transitions
 * are smooth, intentional, and never oscillate at doorways or room boundaries.
 */
export function stepCameraAdaptation(
  state: CameraAdaptationState,
  probes: CameraSpatialProbes,
  desiredTpDistance: number,
  dt: number,
  config: CameraAdaptationConfig = DEFAULT_CAMERA_ADAPTATION_CONFIG,
  forcedFirstPerson = false,
): void {
  const confinement = computeConfinementScore(probes);
  state.confinementScore = confinement;

  if (forcedFirstPerson) {
    state.targetFirstPerson = true;
    state.enterDwellTimer = 0;
    state.exitDwellTimer = 0;
  } else if (!state.targetFirstPerson) {
    state.exitDwellTimer = 0;
    if (confinement >= config.enterFpThreshold) {
      state.enterDwellTimer += dt;
      if (state.enterDwellTimer >= config.enterFpDelay) {
        state.targetFirstPerson = true;
        state.enterDwellTimer = 0;
      }
    } else {
      state.enterDwellTimer = Math.max(0, state.enterDwellTimer - dt * 2.0);
    }
  } else {
    state.enterDwellTimer = 0;
    if (confinement <= config.exitFpThreshold) {
      state.exitDwellTimer += dt;
      if (state.exitDwellTimer >= config.exitFpDelay) {
        state.targetFirstPerson = false;
        state.exitDwellTimer = 0;
      }
    } else {
      state.exitDwellTimer = Math.max(0, state.exitDwellTimer - dt * 2.0);
    }
  }

  // Smoothly blend 3P <-> 1P factor
  const targetBlend = state.targetFirstPerson ? 1 : 0;
  state.fpBlend = expDamp(state.fpBlend, targetBlend, config.modeBlendSpeed, dt);
  if (targetBlend === 0 && state.fpBlend < 0.004) state.fpBlend = 0;
  if (targetBlend === 1 && state.fpBlend > 0.996) state.fpBlend = 1;

  // Compute adapted 3P distance:
  // - Never clips beneath solid non-fadeable terrain
  // - Gently pulls inward inside semi-enclosed spaces while leaving single-pillar obstructions at full distance
  let targetTpDist = desiredTpDistance;
  if (confinement > 0.24) {
    const pullFactor = clamp((confinement - 0.24) / 0.55, 0, 1);
    const cozyTarget = Math.max(
      config.minCozyTpDistance,
      desiredTpDistance * (1 - 0.42 * pullFactor),
    );
    targetTpDist = Math.min(targetTpDist, cozyTarget);
  }
  if (probes.backTerrainDist < desiredTpDistance) {
    targetTpDist = Math.min(targetTpDist, Math.max(2.2, probes.backTerrainDist - 0.55));
  }

  const distLambda = targetTpDist < state.effectiveTpDistance ? 9.5 : 4.2;
  state.effectiveTpDistance = expDamp(state.effectiveTpDistance, targetTpDist, distLambda, dt);
}

// Reusable scratch math objects for zero per-frame allocations
const _raycaster = new THREE.Raycaster();
const _worldRoots: THREE.Object3D[] = [];
const _hits: THREE.Intersection[] = [];
const _seenOccluders = new Set<THREE.Object3D>();
const _probeOrigin = new THREE.Vector3();
const _probeDir = new THREE.Vector3();
const _rayStart = new THREE.Vector3();
const _rayEnd = new THREE.Vector3();
const _camEnd = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const LOS_OFFSETS: readonly { right: number; up: number; alphaScale: number }[] = [
  { right: 0, up: 0, alphaScale: 1.0 },
  { right: 0, up: 0.48, alphaScale: 1.0 },
  { right: -0.44, up: 0.08, alphaScale: 1.15 },
  { right: 0.44, up: 0.08, alphaScale: 1.15 },
  { right: 0, up: -0.34, alphaScale: 1.2 },
  // Slightly wider outer volumetric envelope so walls/structures begin fading earlier
  { right: -0.78, up: 0.34, alphaScale: 1.35 },
  { right: 0.78, up: 0.34, alphaScale: 1.35 },
  { right: 0, up: 0.82, alphaScale: 1.28 },
];

// Short radial probes around the camera position itself to fade objects brushing right near the lens
const CAMERA_PROXIMITY_DIRS: readonly [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Runtime Three.js Scene Sensor + Occlusion Fader orchestrator.
 * Probes surrounding geometry universally and fades all obstructing objects smoothly.
 */
export class SceneCameraEnvironment {
  public readonly fader: OcclusionFader;
  public readonly config: CameraAdaptationConfig;
  public readonly state: CameraAdaptationState;
  public readonly lastProbes: CameraSpatialProbes = {
    upDist: 5,
    leftDist: 5,
    rightDist: 5,
    frontDist: 5,
    backDist: 5,
    backUpDist: 17,
    backTerrainDist: 17,
    occluderCount: 0,
  };

  constructor(
    initialTpDistance = 17.0,
    config: CameraAdaptationConfig = DEFAULT_CAMERA_ADAPTATION_CONFIG,
  ) {
    this.config = { ...config };
    this.state = createCameraAdaptationState(initialTpDistance);
    this.fader = new OcclusionFader({
      fadedOpacity: config.occluderOpacity,
      fadeOutSpeed: 15.0,
      restoreSpeed: 7.5,
      hideFallbackThreshold: 0.42,
    });
  }

  public reset(initialTpDistance = 17.0): void {
    this.state.targetFirstPerson = false;
    this.state.fpBlend = 0;
    this.state.confinementScore = 0;
    this.state.effectiveTpDistance = initialTpDistance;
    this.state.enterDwellTimer = 0;
    this.state.exitDwellTimer = 0;
    this.fader.restoreAll();
  }

  /**
   * Samples scene geometry around `playerPos` and along the 3P camera ray bundle,
   * updates occlusion fading, and advances 3P/1P spatial adaptation.
   */
  public update(
    scene: THREE.Scene,
    playerPos: Vec3,
    camFwdX: number,
    camFwdZ: number,
    desiredTpCamPos: Vec3,
    desiredTpDistance: number,
    dt: number,
    zones?: readonly TerrainZone[],
    voxelCollider?: VoxelColliderQuery,
    forcedFirstPerson = false,
  ): CameraAdaptationState {
    const useAnalyticalTerrain = Boolean(zones && zones.length > 0);
    this.collectWorldRoots(
      scene,
      playerPos,
      desiredTpCamPos,
      useAnalyticalTerrain || Boolean(voxelCollider),
    );
    this.fader.beginFrame();
    _seenOccluders.clear();

    // Basis vectors at chest height
    _fwd.set(camFwdX, 0, camFwdZ).normalize();
    _right.crossVectors(_fwd, _up).normalize();
    _probeOrigin.set(playerPos.x, playerPos.y + 1.35, playerPos.z);

    // 1. Five radial clearance probes around character
    const maxRadial = 5.0;
    this.lastProbes.upDist = this.castFirstSolidDistance(_probeOrigin, _up, maxRadial, zones, voxelCollider);
    _probeDir.copy(_right).negate();
    this.lastProbes.leftDist = this.castFirstSolidDistance(_probeOrigin, _probeDir, maxRadial, zones, voxelCollider);
    this.lastProbes.rightDist = this.castFirstSolidDistance(_probeOrigin, _right, maxRadial, zones, voxelCollider);
    this.lastProbes.frontDist = this.castFirstSolidDistance(_probeOrigin, _fwd, maxRadial, zones, voxelCollider);
    _probeDir.copy(_fwd).negate();
    this.lastProbes.backDist = this.castFirstSolidDistance(_probeOrigin, _probeDir, maxRadial, zones, voxelCollider);

    // 2. Multi-ray occlusion bundle from player to ideal 3P camera position (plus moderate camera-side envelope)
    _rayEnd.set(desiredTpCamPos.x, desiredTpCamPos.y, desiredTpCamPos.z);
    let minBackUpDist = desiredTpDistance;
    let minBackTerrainDist = desiredTpDistance;

    // Central ray vs analytical heightfield or 3D voxel collider (replaces scanning thousands of terrain triangles!)
    if ((useAnalyticalTerrain && zones) || voxelCollider) {
      _probeDir.subVectors(_rayEnd, _probeOrigin);
      const centerSegLen = _probeDir.length();
      if (centerSegLen > 0.25) {
        _probeDir.divideScalar(centerSegLen);
        const terrainHit =
          useAnalyticalTerrain && zones
            ? raycastTerrainHeight(
                _probeOrigin.x,
                _probeOrigin.y,
                _probeOrigin.z,
                _probeDir.x,
                _probeDir.y,
                _probeDir.z,
                centerSegLen,
                zones,
                1.25,
              )
            : voxelCollider
              ? raycastVoxelCollider(
                  _probeOrigin.x,
                  _probeOrigin.y,
                  _probeOrigin.z,
                  _probeDir.x,
                  _probeDir.y,
                  _probeDir.z,
                  centerSegLen,
                  voxelCollider,
                )
              : null;
        if (terrainHit && terrainHit.distance > 0.15 && terrainHit.distance <= centerSegLen - 0.05) {
          if (terrainHit.distance < minBackTerrainDist) minBackTerrainDist = terrainHit.distance;
          if (terrainHit.distance < minBackUpDist) minBackUpDist = terrainHit.distance;
        }
      }
    }

    if (_worldRoots.length > 0) {
      for (let i = 0; i < LOS_OFFSETS.length; i++) {
        const off = LOS_OFFSETS[i];
        _rayStart
          .copy(_probeOrigin)
          .addScaledVector(_right, off.right)
          .addScaledVector(_up, off.up);
        _camEnd
          .copy(_rayEnd)
          .addScaledVector(_right, off.right * 0.85)
          .addScaledVector(_up, off.up * 0.45);

        _probeDir.subVectors(_camEnd, _rayStart);
        const segLen = _probeDir.length();
        if (segLen <= 0.25) continue;
        _probeDir.divideScalar(segLen);

        _raycaster.set(_rayStart, _probeDir);
        _raycaster.near = 0.2;
        // Extend outer occlusion detection slightly past the camera lens so walls directly behind/brushing it fade sooner
        _raycaster.far = i === 0 ? segLen + 0.65 : segLen + 0.45;

        _hits.length = 0;
        _raycaster.intersectObjects(_worldRoots, true, _hits);

        for (let h = 0; h < _hits.length; h++) {
          const hit = _hits[h];
          if (!hit.object.visible || isCameraIgnoredObject(hit.object)) continue;

          const isTerrainOrNoFade = this.isNoFadeObject(hit.object);
          const isNoConfinement = this.isNoConfinementObject(hit.object);
          if (i === 0 && hit.distance <= segLen - 0.05 && !isNoConfinement) {
            if (hit.distance < minBackUpDist) minBackUpDist = hit.distance;
            if (isTerrainOrNoFade && hit.distance < minBackTerrainDist) {
              minBackTerrainDist = hit.distance;
            }
          }

          if (!isTerrainOrNoFade) {
            const nearCameraTail = hit.distance > segLen - 0.85 ? 1.05 : 1.0;
            const targetAlpha = clamp(
              this.config.occluderOpacity * off.alphaScale * nearCameraTail,
              0.1,
              0.48,
            );
            this.fader.markOccluding(hit.object, targetAlpha);
            _seenOccluders.add(hit.object);
          }
        }
      }

      // 2B. Near-camera proximity bubble: catches any wall/structure hovering within 1.65m of the 3P camera lens
      if (this.state.fpBlend < 0.85) {
        const camBubbleRadius = 1.65;
        for (let c = 0; c < CAMERA_PROXIMITY_DIRS.length; c++) {
          const [dx, dy, dz] = CAMERA_PROXIMITY_DIRS[c];
          _probeDir.set(dx, dy, dz);
          _raycaster.set(_rayEnd, _probeDir);
          _raycaster.near = 0.02;
          _raycaster.far = camBubbleRadius;
          _hits.length = 0;
          _raycaster.intersectObjects(_worldRoots, true, _hits);

          for (let h = 0; h < _hits.length; h++) {
            const hit = _hits[h];
            if (!hit.object.visible || isCameraIgnoredObject(hit.object) || this.isNoFadeObject(hit.object)) {
              continue;
            }
            const proximityRatio = clamp(hit.distance / camBubbleRadius, 0, 1);
            const targetAlpha = clamp(this.config.occluderOpacity + proximityRatio * 0.22, 0.14, 0.45);
            this.fader.markOccluding(hit.object, targetAlpha);
            _seenOccluders.add(hit.object);
          }
        }
      }
    }

    this.lastProbes.backUpDist = minBackUpDist;
    this.lastProbes.backTerrainDist = minBackTerrainDist;
    this.lastProbes.occluderCount = _seenOccluders.size;

    // 3. Step spatial adaptation state & smooth fader transitions
    stepCameraAdaptation(
      this.state,
      this.lastProbes,
      desiredTpDistance,
      dt,
      this.config,
      forcedFirstPerson,
    );

    // When fully in 1P (fpBlend > 0.88), let objects restore cleanly behind player;
    // during transition or 3P, keep obstructing objects faded.
    if (this.state.fpBlend > 0.88) {
      this.fader.beginFrame();
    }
    this.fader.step(dt);

    return this.state;
  }

  public dispose(): void {
    this.fader.dispose();
    _worldRoots.length = 0;
    _hits.length = 0;
    _seenOccluders.clear();
  }

  private collectWorldRoots(
    scene: THREE.Scene,
    playerPos: Vec3,
    camPos: Vec3,
    skipTerrainMesh: boolean,
  ): void {
    _worldRoots.length = 0;
    const midX = (playerPos.x + camPos.x) * 0.5;
    const midZ = (playerPos.z + camPos.z) * 0.5;
    const maxDistSq = 28 * 28;
    const children = scene.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child.visible) continue;
      if (child.userData?.cameraIgnore === true || child.userData?.cameraEnvIgnore === true) continue;
      if (skipTerrainMesh && child.name === 'ArenaTerrain') continue;
      if ((child as THREE.Light).isLight) continue;

      // Support dedicated fadeable sub-containers (e.g. NearVegetationOccluders) without recursing into distant chunk trees
      if (child.userData?.cameraFadeContainer === true) {
        const subChildren = child.children;
        for (let j = 0; j < subChildren.length; j++) {
          const sub = subChildren[j];
          if (!sub.visible) continue;
          if (sub.userData?.cameraIgnore === true || sub.userData?.cameraEnvIgnore === true) continue;
          const dx = sub.position.x - midX;
          const dz = sub.position.z - midZ;
          if (dx * dx + dz * dz <= maxDistSq) {
            _worldRoots.push(sub);
          }
        }
        continue;
      }

      // Bounding distance cull against distant zone props/buildings outside camera/player envelope
      if (
        child.userData?.cameraFadeUnit === true ||
        typeof child.userData?.buildingId === 'string'
      ) {
        const dx = child.position.x - midX;
        const dz = child.position.z - midZ;
        if (dx * dx + dz * dz > maxDistSq) {
          continue;
        }
      }

      _worldRoots.push(child);
    }
  }

  private castFirstSolidDistance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    zones?: readonly TerrainZone[],
    voxelCollider?: VoxelColliderQuery,
  ): number {
    let best = maxDist;
    if (_worldRoots.length > 0) {
      _raycaster.set(origin, dir);
      _raycaster.near = 0.08;
      _raycaster.far = maxDist;
      _hits.length = 0;
      _raycaster.intersectObjects(_worldRoots, true, _hits);

      for (let i = 0; i < _hits.length; i++) {
        const hit = _hits[i];
        if (
          !hit.object.visible ||
          isCameraIgnoredObject(hit.object) ||
          this.isNoConfinementObject(hit.object)
        ) {
          continue;
        }
        best = hit.distance;
        break;
      }
    }

    if (zones && zones.length > 0) {
      const terrainHit = raycastTerrainHeight(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        best,
        zones,
        1.0,
      );
      if (terrainHit && terrainHit.distance < best) {
        best = terrainHit.distance;
      }
    } else if (voxelCollider) {
      const voxelHit = raycastVoxelCollider(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        best,
        voxelCollider,
      );
      if (voxelHit && voxelHit.distance > 0.05 && voxelHit.distance < best) {
        best = voxelHit.distance;
      }
    }

    return best;
  }

  private isNoFadeObject(obj: THREE.Object3D): boolean {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (curr.userData?.cameraNoFade === true) return true;
      curr = curr.parent;
    }
    return false;
  }

  private isNoConfinementObject(obj: THREE.Object3D): boolean {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      if (curr.userData?.cameraNoConfinement === true) return true;
      curr = curr.parent;
    }
    return false;
  }
}
