import * as THREE from 'three';
import { clamp, expDamp } from '../core/math';
import { Vec3 } from '../core/types';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';
import { isCameraIgnoredObject } from './occlusionFader';

/**
 * Configurable parameters for contextual third-person over-the-shoulder ranged aiming.
 * Uses a fixed center-screen reticle and direct 2-axis mouse camera control while keeping
 * the hero framed cleanly to the left of the reticle.
 */
export interface RangedAimCameraConfig {
  /** Third-person distance behind the right-shoulder pivot (meters) */
  distance: number;
  /** Shoulder pivot height above character feet (meters) */
  height: number;
  /** Lateral right-shoulder offset (meters; positive frames character on left of reticle) */
  shoulderOffset: number;
  /** Look-ahead target distance along the aim vector (meters) */
  forwardLookDistance: number;
  /** Horizontal mouse sensitivity while aiming (deg per px) */
  sensitivityXDegPerPx: number;
  /** Vertical mouse sensitivity while aiming (deg per px) */
  sensitivityYDegPerPx: number;
  /** Minimum vertical aim pitch in degrees (negative = looking down) */
  minPitchDeg: number;
  /** Maximum vertical aim pitch in degrees (positive = looking up) */
  maxPitchDeg: number;
  /** Initial pitch on aim entry (predominantly forward along horizon) */
  defaultPitchDeg: number;
  /** Shoulder aim perspective field of view (degrees) */
  aimFovDeg: number;
  /** Near plane during close over-the-shoulder framing */
  aimNear: number;
  /** Smooth exponential blend rate when entering/exiting aim mode */
  blendSpeed: number;
  /** Responsiveness damping for horizontal & vertical aim rotation (higher = snappier) */
  aimDamping: number;
}

export const DEFAULT_RANGED_AIM_CAMERA_CONFIG: RangedAimCameraConfig = {
  distance: 3.75,
  height: 1.62,
  shoulderOffset: 0.82,
  forwardLookDistance: 32.0,
  sensitivityXDegPerPx: 0.16,
  sensitivityYDegPerPx: 0.14,
  minPitchDeg: -48,
  maxPitchDeg: 52,
  defaultPitchDeg: 2.5,
  aimFovDeg: 47,
  aimNear: 0.18,
  blendSpeed: 9.5,
  aimDamping: 30.0,
};

const _isoPos = new THREE.Vector3();
const _isoQuat = new THREE.Quaternion();
const _aimPivot = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _aimPos = new THREE.Vector3();
const _aimLook = new THREE.Vector3();
const _aimQuat = new THREE.Quaternion();
const _aimLookMat = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);
const _blendedPos = new THREE.Vector3();
const _blendedQuat = new THREE.Quaternion();
const _wallRaycaster = new THREE.Raycaster();
const _wallHits: THREE.Intersection[] = [];
const _nearbyRoots: THREE.Object3D[] = [];

/**
 * Contextual Over-the-Shoulder Aiming Camera Controller for Ranged Weapons.
 * - Activates exclusively during ranged bow aiming/drawing/specials.
 * - Positions camera behind the right shoulder so the hero sits on the left of the fixed center reticle.
 * - Supports unbounded 360-degree horizontal rotation and clamped vertical pitch via mouse deltas.
 * - Smoothly blends position, orientation (via quaternion slerp), and FOV to/from the primary isometric camera.
 */
export class RangedAimCameraController {
  public readonly config: RangedAimCameraConfig;

  private active = false;
  private blend = 0;

  private targetYawDeg = 0;
  private currentYawDeg = 0;
  private targetPitchDeg = 0;
  private currentPitchDeg = 0;

  constructor(config: Partial<RangedAimCameraConfig> = {}) {
    this.config = { ...DEFAULT_RANGED_AIM_CAMERA_CONFIG, ...config };
    this.targetPitchDeg = this.config.defaultPitchDeg;
    this.currentPitchDeg = this.config.defaultPitchDeg;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isBlending(): boolean {
    return this.active || this.blend > 0.002;
  }

  public getBlend(): number {
    return this.blend;
  }

  public getYawDeg(): number {
    return this.currentYawDeg;
  }

  public getTargetYawDeg(): number {
    return this.targetYawDeg;
  }

  public getPitchDeg(): number {
    return this.currentPitchDeg;
  }

  public getTargetPitchDeg(): number {
    return this.targetPitchDeg;
  }

  /**
   * Enters contextual over-the-shoulder aim mode aligned seamlessly with current isometric azimuth
   * and optional initial world target so the reticle never jumps abruptly on entry or re-entry.
   */
  public enterAim(
    currentIsoAzimuthDeg: number,
    initialAimTarget3D?: Vec3 | null,
    playerPos?: Vec3 | null,
  ): void {
    if (!this.active) {
      // If re-entering mid-blend-out, preserve current aim orientation for zero jump
      if (this.blend <= 0.02) {
        this.targetYawDeg = currentIsoAzimuthDeg;
        this.currentYawDeg = currentIsoAzimuthDeg;

        let entryPitch = this.config.defaultPitchDeg;
        if (initialAimTarget3D && playerPos) {
          const azimRad = THREE.MathUtils.degToRad(currentIsoAzimuthDeg);
          const rightX = Math.cos(azimRad);
          const rightZ = -Math.sin(azimRad);
          const pivotX = playerPos.x + rightX * this.config.shoulderOffset;
          const pivotY = playerPos.y + this.config.height;
          const pivotZ = playerPos.z + rightZ * this.config.shoulderOffset;
          const dx = initialAimTarget3D.x - pivotX;
          const dy = initialAimTarget3D.y - pivotY;
          const dz = initialAimTarget3D.z - pivotZ;
          const horizDist = Math.hypot(dx, dz);
          if (horizDist > 1.2) {
            const rawPitchDeg = THREE.MathUtils.radToDeg(Math.atan2(dy, horizDist));
            // Gently align toward targeted elevation without dipping steeply at close isometric ground
            entryPitch = clamp(rawPitchDeg, -7, 22);
          }
        }
        this.targetPitchDeg = entryPitch;
        this.currentPitchDeg = entryPitch;
      }
    }
    this.active = true;
  }

  /**
   * Exits contextual ranged aim mode and smoothly blends back to the isometric camera,
   * returning the final horizontal yaw so the isometric camera preserves player facing direction.
   */
  public exitAim(): { finalYawDeg: number } {
    this.active = false;
    return { finalYawDeg: this.currentYawDeg };
  }

  public reset(azimuthDeg = 0): void {
    this.active = false;
    this.blend = 0;
    this.targetYawDeg = azimuthDeg;
    this.currentYawDeg = azimuthDeg;
    this.targetPitchDeg = this.config.defaultPitchDeg;
    this.currentPitchDeg = this.config.defaultPitchDeg;
  }

  /**
   * Rotates the over-the-shoulder aim camera horizontally (unbounded 360°) and vertically (clamped)
   * using raw pointer-locked mouse deltas.
   */
  public rotateAim(deltaXPx: number, deltaYPx: number): void {
    if (!this.active) return;
    if (deltaXPx !== 0) {
      this.targetYawDeg -= deltaXPx * this.config.sensitivityXDegPerPx;
    }
    if (deltaYPx !== 0) {
      this.targetPitchDeg = clamp(
        this.targetPitchDeg - deltaYPx * this.config.sensitivityYDegPerPx,
        this.config.minPitchDeg,
        this.config.maxPitchDeg,
      );
    }
  }

  /**
   * Computes world-space right-shoulder camera pose & center-screen look target for `playerPos`.
   */
  public computeShoulderPose(
    playerPos: Vec3,
    yawDeg = this.currentYawDeg,
    pitchDeg = this.currentPitchDeg,
  ): { position: Vec3; lookAt: Vec3; pivot: Vec3; forward: Vec3 } {
    const azimRad = THREE.MathUtils.degToRad(yawDeg);
    const pitchRad = THREE.MathUtils.degToRad(pitchDeg);

    const horizFwdX = -Math.sin(azimRad);
    const horizFwdZ = -Math.cos(azimRad);
    const rightX = Math.cos(azimRad);
    const rightZ = -Math.sin(azimRad);

    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);
    const dirX = horizFwdX * cosP;
    const dirY = sinP;
    const dirZ = horizFwdZ * cosP;

    const pivotX = playerPos.x + rightX * this.config.shoulderOffset;
    const pivotY = playerPos.y + this.config.height;
    const pivotZ = playerPos.z + rightZ * this.config.shoulderOffset;

    const camX = pivotX - dirX * this.config.distance;
    const camY = Math.max(playerPos.y + 0.35, pivotY - dirY * this.config.distance);
    const camZ = pivotZ - dirZ * this.config.distance;

    const lookX = pivotX + dirX * this.config.forwardLookDistance;
    const lookY = pivotY + dirY * this.config.forwardLookDistance;
    const lookZ = pivotZ + dirZ * this.config.forwardLookDistance;

    return {
      position: { x: camX, y: camY, z: camZ },
      lookAt: { x: lookX, y: lookY, z: lookZ },
      pivot: { x: pivotX, y: pivotY, z: pivotZ },
      forward: { x: dirX, y: dirY, z: dirZ },
    };
  }

  /**
   * Advances aim orientation, blend weight, and smoothly interpolates `camera`
   * between the current isometric camera transform and the over-the-shoulder aim pose.
   */
  public stepAndBlendCamera(
    camera: THREE.PerspectiveCamera,
    playerPos: Vec3,
    dt: number,
    collisionRoots: readonly THREE.Object3D[] = [],
    voxelCollider?: VoxelColliderQuery,
  ): number {
    const targetBlend = this.active ? 1 : 0;
    this.blend = expDamp(this.blend, targetBlend, this.config.blendSpeed, dt);
    if (!this.active && this.blend < 0.002) {
      this.blend = 0;
      return 0;
    }
    if (this.active && this.blend > 0.998) {
      this.blend = 1;
    }

    if (this.active) {
      this.currentYawDeg = expDamp(this.currentYawDeg, this.targetYawDeg, this.config.aimDamping, dt);
      this.currentPitchDeg = expDamp(
        this.currentPitchDeg,
        this.targetPitchDeg,
        this.config.aimDamping,
        dt,
      );
    }

    const smoothBlend = this.blend * this.blend * (3 - 2 * this.blend);
    const pose = this.computeShoulderPose(playerPos);

    _aimPivot.set(pose.pivot.x, pose.pivot.y, pose.pivot.z);
    _aimPos.set(pose.position.x, pose.position.y, pose.position.z);
    _aimLook.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);

    // Pull shoulder camera smoothly forward if a nearby wall/obstacle or voxel cliff sits behind the shoulder
    if (collisionRoots.length > 0 || voxelCollider) {
      _aimDir.subVectors(_aimPos, _aimPivot);
      const maxDist = _aimDir.length();
      if (maxDist > 0.2) {
        _aimDir.divideScalar(maxDist);
        let closestDist = maxDist;

        if (collisionRoots.length > 0) {
          _nearbyRoots.length = 0;
          const maxNearSq = 11 * 11;
          for (let r = 0; r < collisionRoots.length; r++) {
            const root = collisionRoots[r];
            if (!root.visible || isCameraIgnoredObject(root) || root.userData?.cameraAimIgnore === true) {
              continue;
            }
            if (root.position.lengthSq() > 0.001) {
              const dx = root.position.x - playerPos.x;
              const dz = root.position.z - playerPos.z;
              if (dx * dx + dz * dz > maxNearSq) continue;
            }
            _nearbyRoots.push(root);
          }

          if (_nearbyRoots.length > 0) {
            _wallRaycaster.set(_aimPivot, _aimDir);
            _wallRaycaster.near = 0.15;
            _wallRaycaster.far = maxDist + 0.2;
            _wallHits.length = 0;
            _wallRaycaster.intersectObjects(_nearbyRoots, true, _wallHits);
            for (let i = 0; i < _wallHits.length; i++) {
              const hit = _wallHits[i];
              if (
                !hit.object.visible ||
                isCameraIgnoredObject(hit.object) ||
                hit.object.userData?.cameraAimIgnore === true
              ) {
                continue;
              }
              closestDist = Math.min(closestDist, Math.max(1.05, hit.distance - 0.35));
              break;
            }
          }
        }

        if (voxelCollider) {
          const voxelHit = raycastVoxelCollider(
            _aimPivot.x,
            _aimPivot.y,
            _aimPivot.z,
            _aimDir.x,
            _aimDir.y,
            _aimDir.z,
            maxDist + 0.2,
            voxelCollider,
          );
          if (voxelHit && voxelHit.distance > 0.15) {
            closestDist = Math.min(closestDist, Math.max(1.05, voxelHit.distance - 0.35));
          }
        }

        if (closestDist < maxDist) {
          _aimPos.copy(_aimPivot).addScaledVector(_aimDir, closestDist);
        }
      }
    }

    // Read the normal isometric camera pose just computed by IsometricCameraController
    _isoPos.copy(camera.position);
    _isoQuat.copy(camera.quaternion);
    const isoFov = camera.fov;
    const isoNear = camera.near;

    // Build exact target shoulder orientation quaternion so angular interpolation has zero wobble
    _aimLookMat.lookAt(_aimPos, _aimLook, _upVec);
    _aimQuat.setFromRotationMatrix(_aimLookMat);

    _blendedPos.lerpVectors(_isoPos, _aimPos, smoothBlend);
    _blendedQuat.copy(_isoQuat).slerp(_aimQuat, smoothBlend);

    camera.position.copy(_blendedPos);
    camera.quaternion.copy(_blendedQuat);

    const targetFov = THREE.MathUtils.lerp(isoFov, this.config.aimFovDeg, smoothBlend);
    const targetNear = THREE.MathUtils.lerp(isoNear, this.config.aimNear, smoothBlend);
    if (
      Math.abs(camera.fov - targetFov) > 0.02 ||
      Math.abs(camera.near - targetNear) > 0.005
    ) {
      camera.fov = targetFov;
      camera.near = targetNear;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();

    return smoothBlend;
  }
}
