import * as THREE from 'three';
import { clamp, expDamp } from '../core/math';
import { CameraConfig, Vec3 } from '../core/types';

export const DEFAULT_CAMERA_CONFIG: CameraConfig = {
  elevationDeg: 25,
  azimuthDeg: 0, // 0 deg looks North (-Z) from South (+Z) toward the Sentinel courtyard
  fovDeg: 33,
  defaultDistance: 17.0,
  minDistance: 11.0,
  maxDistance: 24.0,
  followLambda: 8.5,
  lookAheadFactor: 0.14,
};

export interface CameraAdaptationInput {
  fpBlend: number;
  effectiveTpDistance: number;
}

const DEFAULT_FP_PITCH_DEG = 4;
const MIN_FP_PITCH_DEG = -68;
const MAX_FP_PITCH_DEG = 68;

const _tpPos = new THREE.Vector3();
const _tpLook = new THREE.Vector3();
const _fpPos = new THREE.Vector3();
const _fpLook = new THREE.Vector3();
const _finalPos = new THREE.Vector3();
const _finalLook = new THREE.Vector3();

/**
 * Adaptive Third-Person / First-Person 360-degree Horizontal Orbit Camera System:
 * - Default: Unbounded 360-degree horizontal third-person orbit with fixed elevation
 * - Adapts seamlessly to tight/enclosed interiors via smooth distance adaptation & automatic 1P fallback
 * - Preserves horizontal orientation, center-screen aiming, WASD ground forward, and tactical zoom
 */
export class IsometricCameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly config: CameraConfig;

  private distance: number;
  private targetDistance: number;
  private elevationDeg: number;
  private azimuthDeg: number;
  private targetAzimuthDeg: number;
  private sensitivityDegPerPx = 0.22;
  private fpBlend = 0;
  private fpPitchDeg = DEFAULT_FP_PITCH_DEG;
  private targetFpPitchDeg = DEFAULT_FP_PITCH_DEG;

  private focusX = 0;
  private focusY = 0.9;
  private focusZ = 6.5;
  private trauma = 0;
  private titleTime = 0;

  constructor(aspect: number, config: CameraConfig = DEFAULT_CAMERA_CONFIG, farPlane = 140) {
    this.config = config;
    this.distance = config.defaultDistance;
    this.targetDistance = config.defaultDistance;
    this.elevationDeg = clamp(config.elevationDeg, 10, 80);
    this.azimuthDeg = config.azimuthDeg;
    this.targetAzimuthDeg = config.azimuthDeg;
    this.camera = new THREE.PerspectiveCamera(config.fovDeg, aspect, 0.5, farPlane);
  }

  public setSensitivity(degPerPx: number): void {
    this.sensitivityDegPerPx = clamp(degPerPx, 0.05, 0.8);
  }

  public setElevationDeg(deg: number): void {
    this.elevationDeg = clamp(deg, 10, 80);
  }

  public getElevationDeg(): number {
    return this.elevationDeg;
  }

  public getAzimuthDeg(): number {
    return this.azimuthDeg;
  }

  public getTargetDistance(): number {
    return this.targetDistance;
  }

  public getCurrentDistance(): number {
    return this.distance;
  }

  public getFpBlend(): number {
    return this.fpBlend;
  }

  public getFirstPersonPitchDeg(): number {
    return this.fpPitchDeg;
  }

  public isFirstPerson(): boolean {
    return this.fpBlend >= 0.5;
  }

  public resetOrientation(azimuthDeg = this.config.azimuthDeg): void {
    this.azimuthDeg = azimuthDeg;
    this.targetAzimuthDeg = azimuthDeg;
    this.fpBlend = 0;
    this.fpPitchDeg = DEFAULT_FP_PITCH_DEG;
    this.targetFpPitchDeg = DEFAULT_FP_PITCH_DEG;
    this.distance = this.targetDistance;
    this.syncLens(0);
  }

  public setYawSmoothTarget(azimuthDeg: number): void {
    this.azimuthDeg = azimuthDeg;
    this.targetAzimuthDeg = azimuthDeg;
  }

  /**
   * Rotates camera horizontally 360 degrees without limits.
   * Mouse right (deltaX > 0) turns camera clockwise (facing right); mouse left turns left.
   */
  public rotateHorizontal(deltaX: number): void {
    if (deltaX === 0) return;
    this.targetAzimuthDeg -= deltaX * this.sensitivityDegPerPx;
  }

  /**
   * Rotates camera horizontally 360 degrees and adjusts vertical pitch when in 1P mode.
   */
  public rotateFirstPerson(deltaX: number, deltaY: number): void {
    if (deltaX !== 0) {
      this.rotateHorizontal(deltaX);
    }
    if (deltaY !== 0 && this.isFirstPerson()) {
      this.targetFpPitchDeg = clamp(
        this.targetFpPitchDeg + deltaY * this.sensitivityDegPerPx,
        MIN_FP_PITCH_DEG,
        MAX_FP_PITCH_DEG,
      );
    }
  }

  public snapToTarget(target: Vec3, focusHeight = 1.0): void {
    const fwd = this.getGroundForward();
    const forwardOffset = this.distance * 0.175;
    this.focusX = target.x + fwd.x * forwardOffset;
    this.focusY = target.y + focusHeight;
    this.focusZ = target.z + fwd.z * forwardOffset;
    this.fpBlend = 0;
    this.fpPitchDeg = DEFAULT_FP_PITCH_DEG;
    this.targetFpPitchDeg = DEFAULT_FP_PITCH_DEG;
    this.syncLens(0);
    this.applyCameraTransform(0, target);
  }

  public adjustZoom(deltaY: number): void {
    const step = Math.sign(deltaY) * 1.15;
    this.targetDistance = clamp(
      this.targetDistance + step,
      this.config.minDistance,
      this.config.maxDistance,
    );
  }

  public addShakeTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  /**
   * Computes where the 3P camera would sit at `distanceOverride` (used for occlusion ray bundles).
   */
  public computeThirdPersonCameraPos(
    playerPos: Vec3,
    distanceOverride = this.distance,
    focusHeight = 1.0,
  ): Vec3 {
    const fwd = this.getGroundForward();
    const forwardOffset = distanceOverride * 0.175;
    const fx = playerPos.x + fwd.x * forwardOffset;
    const fy = playerPos.y + focusHeight;
    const fz = playerPos.z + fwd.z * forwardOffset;

    const elevRad = THREE.MathUtils.degToRad(this.elevationDeg);
    const azimRad = THREE.MathUtils.degToRad(this.azimuthDeg);
    const horizDist = Math.cos(elevRad) * distanceOverride;
    const vertDist = Math.sin(elevRad) * distanceOverride;

    return {
      x: fx + Math.sin(azimRad) * horizDist,
      y: fy + vertDist,
      z: fz + Math.cos(azimRad) * horizDist,
    };
  }

  public updateTitlePan(dt: number, heroPos: Vec3, titleFocusHeight = 1.1): void {
    this.titleTime += dt;
    const swayX = Math.sin(this.titleTime * 0.28) * 1.6;
    const swayZ = Math.cos(this.titleTime * 0.22) * 1.2;

    this.focusX = expDamp(this.focusX, heroPos.x - 1.2 + swayX, 3.0, dt);
    this.focusY = expDamp(this.focusY, heroPos.y + titleFocusHeight, 3.0, dt);
    this.focusZ = expDamp(this.focusZ, heroPos.z - 3.8 + swayZ, 3.0, dt);
    this.distance = expDamp(this.distance, 18.5, 3.5, dt);
    this.fpBlend = 0;
    this.syncLens(0);

    this.applyCameraTransform(24 + swayX * 0.8, heroPos);
  }

  public updateGameplay(
    dt: number,
    playerPos: Vec3,
    velocityX: number,
    velocityZ: number,
    adaptation?: CameraAdaptationInput,
    focusHeight = 1.0,
    eyeHeight = 1.54,
  ): void {
    // Smooth horizontal orbit without jitter or artificial angle clamps
    this.azimuthDeg = expDamp(this.azimuthDeg, this.targetAzimuthDeg, 26, dt);

    if (adaptation) {
      this.distance = adaptation.effectiveTpDistance;
      this.fpBlend = adaptation.fpBlend;
    } else {
      this.distance = expDamp(this.distance, this.targetDistance, 10, dt);
      this.fpBlend = 0;
    }
    if (!this.isFirstPerson()) {
      this.targetFpPitchDeg = DEFAULT_FP_PITCH_DEG;
    }
    this.fpPitchDeg = expDamp(this.fpPitchDeg, this.targetFpPitchDeg, 26, dt);

    const fwd = this.getGroundForward();
    const forwardOffset = this.distance * 0.175;
    const lookAheadWeight = 1 - this.fpBlend;
    const aheadX = clamp(velocityX * this.config.lookAheadFactor, -1.1, 1.1) * lookAheadWeight;
    const aheadZ = clamp(velocityZ * this.config.lookAheadFactor, -1.1, 1.1) * lookAheadWeight;

    const desiredFocusX = playerPos.x + fwd.x * forwardOffset + aheadX;
    const desiredFocusY = playerPos.y + focusHeight;
    const desiredFocusZ = playerPos.z + fwd.z * forwardOffset + aheadZ;

    this.focusX = expDamp(this.focusX, desiredFocusX, this.config.followLambda, dt);
    this.focusY = expDamp(this.focusY, desiredFocusY, this.config.followLambda, dt);
    this.focusZ = expDamp(this.focusZ, desiredFocusZ, this.config.followLambda, dt);

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    }

    const smoothFp = this.fpBlend * this.fpBlend * (3 - 2 * this.fpBlend);
    this.syncLens(smoothFp);
    this.applyCameraTransform(0, playerPos, smoothFp, eyeHeight);
  }

  public applyLensBlend(fpBlend: number): void {
    const smoothFp = clamp(fpBlend, 0, 1);
    this.syncLens(smoothFp);
  }

  private syncLens(smoothFp: number): void {
    const targetFov = THREE.MathUtils.lerp(this.config.fovDeg, 62, smoothFp);
    const targetNear = THREE.MathUtils.lerp(0.5, 0.06, smoothFp);
    if (
      Math.abs(this.camera.fov - targetFov) > 0.02 ||
      Math.abs(this.camera.near - targetNear) > 0.005
    ) {
      this.camera.fov = targetFov;
      this.camera.near = targetNear;
      this.camera.updateProjectionMatrix();
    }
  }

  private applyCameraTransform(
    azimuthOffsetDeg: number,
    playerPos?: Vec3,
    smoothFp = 0,
    eyeHeight = 1.54,
  ): void {
    const elevRad = THREE.MathUtils.degToRad(this.elevationDeg);
    const azimRad = THREE.MathUtils.degToRad(this.azimuthDeg + azimuthOffsetDeg);

    const horizDist = Math.cos(elevRad) * this.distance;
    const vertDist = Math.sin(elevRad) * this.distance;

    const offsetX = Math.sin(azimRad) * horizDist;
    const offsetZ = Math.cos(azimRad) * horizDist;

    let shakeX = 0;
    let shakeY = 0;
    if (this.trauma > 0) {
      const shakePower = this.trauma * this.trauma * 0.35;
      const t = performance.now() * 0.045;
      shakeX = Math.sin(t * 1.7) * shakePower;
      shakeY = Math.cos(t * 2.3) * shakePower;
    }

    _tpPos.set(this.focusX + offsetX + shakeX, this.focusY + vertDist + shakeY, this.focusZ + offsetZ);
    _tpLook.set(this.focusX, this.focusY, this.focusZ);

    if (smoothFp <= 0.0001 || !playerPos) {
      this.camera.position.copy(_tpPos);
      this.camera.lookAt(_tpLook);
      return;
    }

    // First-person eye anchor centered safely inside player collision capsule at eye level
    const fwdX = -Math.sin(azimRad);
    const fwdZ = -Math.cos(azimRad);
    const fpPitchRad = THREE.MathUtils.degToRad(this.fpPitchDeg);
    const cosP = Math.cos(fpPitchRad);
    const sinP = Math.sin(fpPitchRad);

    _fpPos.set(
      playerPos.x + shakeX * 0.2,
      playerPos.y + eyeHeight + shakeY * 0.2,
      playerPos.z,
    );
    _fpLook.set(
      _fpPos.x + fwdX * 8.0 * cosP,
      _fpPos.y - 8.0 * sinP,
      _fpPos.z + fwdZ * 8.0 * cosP,
    );

    _finalPos.lerpVectors(_tpPos, _fpPos, smoothFp);
    _finalLook.lerpVectors(_tpLook, _fpLook, smoothFp);

    this.camera.position.copy(_finalPos);
    this.camera.lookAt(_finalLook);
  }

  public getGroundForward(): { x: number; z: number } {
    const azimRad = THREE.MathUtils.degToRad(this.azimuthDeg);
    return {
      x: -Math.sin(azimRad),
      z: -Math.cos(azimRad),
    };
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
