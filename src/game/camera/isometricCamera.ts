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

/**
 * Third-Person 360-degree Horizontal Orbit Camera System:
 * - Unbounded 360-degree horizontal rotation via mouse movement (left/right)
 * - Fixed vertical elevation (no vertical mouse pitch rotation)
 * - Smooth exponential damping without sudden snaps or jitter
 * - Configurable zoom preserved within tactical bounds
 * - Subtle forward focus offset so the center-screen crosshair rests ahead of the hero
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

  private focusX = 0;
  private focusY = 0.9;
  private focusZ = 6.5;
  private trauma = 0;
  private titleTime = 0;

  constructor(aspect: number, config: CameraConfig = DEFAULT_CAMERA_CONFIG) {
    this.config = config;
    this.distance = config.defaultDistance;
    this.targetDistance = config.defaultDistance;
    this.elevationDeg = clamp(config.elevationDeg, 10, 80);
    this.azimuthDeg = config.azimuthDeg;
    this.targetAzimuthDeg = config.azimuthDeg;
    this.camera = new THREE.PerspectiveCamera(config.fovDeg, aspect, 0.5, 140);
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

  public resetOrientation(azimuthDeg = this.config.azimuthDeg): void {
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

  public snapToTarget(target: Vec3): void {
    const fwd = this.getGroundForward();
    const forwardOffset = this.distance * 0.175;
    this.focusX = target.x + fwd.x * forwardOffset;
    this.focusY = target.y + 1.0;
    this.focusZ = target.z + fwd.z * forwardOffset;
    this.applyCameraTransform(0);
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

  public updateTitlePan(dt: number, heroPos: Vec3): void {
    this.titleTime += dt;
    const swayX = Math.sin(this.titleTime * 0.28) * 1.6;
    const swayZ = Math.cos(this.titleTime * 0.22) * 1.2;

    this.focusX = expDamp(this.focusX, heroPos.x - 1.2 + swayX, 3.0, dt);
    this.focusY = expDamp(this.focusY, heroPos.y + 1.1, 3.0, dt);
    this.focusZ = expDamp(this.focusZ, heroPos.z - 3.8 + swayZ, 3.0, dt);
    this.distance = expDamp(this.distance, 18.5, 3.5, dt);

    this.applyCameraTransform(24 + swayX * 0.8);
  }

  public updateGameplay(
    dt: number,
    playerPos: Vec3,
    velocityX: number,
    velocityZ: number,
  ): void {
    // Smooth horizontal orbit without jitter or artificial angle clamps
    this.azimuthDeg = expDamp(this.azimuthDeg, this.targetAzimuthDeg, 26, dt);
    this.distance = expDamp(this.distance, this.targetDistance, 10, dt);

    const fwd = this.getGroundForward();
    const forwardOffset = this.distance * 0.175;
    const aheadX = clamp(velocityX * this.config.lookAheadFactor, -1.1, 1.1);
    const aheadZ = clamp(velocityZ * this.config.lookAheadFactor, -1.1, 1.1);

    const desiredFocusX = playerPos.x + fwd.x * forwardOffset + aheadX;
    const desiredFocusY = playerPos.y + 1.0;
    const desiredFocusZ = playerPos.z + fwd.z * forwardOffset + aheadZ;

    this.focusX = expDamp(this.focusX, desiredFocusX, this.config.followLambda, dt);
    this.focusY = expDamp(this.focusY, desiredFocusY, this.config.followLambda, dt);
    this.focusZ = expDamp(this.focusZ, desiredFocusZ, this.config.followLambda, dt);

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    }

    this.applyCameraTransform(0);
  }

  private applyCameraTransform(azimuthOffsetDeg: number): void {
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

    this.camera.position.set(
      this.focusX + offsetX + shakeX,
      this.focusY + vertDist + shakeY,
      this.focusZ + offsetZ,
    );
    this.camera.lookAt(this.focusX, this.focusY, this.focusZ);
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
