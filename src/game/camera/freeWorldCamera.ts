import * as THREE from 'three';
import { clamp, expDamp } from '../core/math';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';

export type WorldCameraScalePreset =
  | 'global'
  | 'continental'
  | 'regional'
  | 'local'
  | 'submarine'
  | 'river'
  | 'lake'
  | 'waterfall'
  | 'coast';

export interface FreeCameraPose {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  pitchDeg: number;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

/**
 * Smooth Free-Flight Aerial & Submarine 3D Camera for Mythforge Frontier World Explorer.
 * Scales translation speed and clip planes smoothly with altitude across 4 orders of magnitude
 * (from 5,500m orbital 5-continent overview down to 12m local 16x16 voxel ground detail & -180m trenches).
 */
export class FreeWorldCameraController {
  public readonly camera: THREE.PerspectiveCamera;

  private posX = 0;
  private posY = 4200;
  private posZ = 3400;
  private targetPosX = 0;
  private targetPosY = 4200;
  private targetPosZ = 3400;

  private yawDeg = 0; // 0 looks North (-Z)
  private targetYawDeg = 0;
  private pitchDeg = -52; // Negative looks downward
  private targetPitchDeg = -52;

  private flightActive = false;
  private titleOrbitAngle = 0.35;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(48, aspect, 4.0, 26000);
    this.syncCameraMatrix();
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = Math.max(0.1, aspect);
    this.camera.updateProjectionMatrix();
  }

  public getPosition(): { x: number; y: number; z: number } {
    return { x: this.posX, y: this.posY, z: this.posZ };
  }

  public getYawDeg(): number {
    return this.yawDeg;
  }

  public getPitchDeg(): number {
    return this.pitchDeg;
  }

  /**
   * Computes a world focus point along the view ray on the sea/terrain plane (used for chunk & LOD prioritization).
   */
  public getFocusGroundPoint(terrainYAtCam: number): { x: number; z: number; altitudeAboveTerrain: number } {
    const altAboveTerrain = Math.max(0, this.posY - terrainYAtCam);
    const yawRad = THREE.MathUtils.degToRad(this.yawDeg);
    const pitchRad = THREE.MathUtils.degToRad(this.pitchDeg);
    const fwdX = -Math.sin(yawRad) * Math.cos(pitchRad);
    const fwdY = Math.sin(pitchRad);
    const fwdZ = -Math.cos(yawRad) * Math.cos(pitchRad);

    let focusDist = Math.min(2400, Math.max(25, altAboveTerrain * 0.85));
    if (fwdY < -0.08) {
      const planeT = (Math.max(SEA_LEVEL, terrainYAtCam) - this.posY) / fwdY;
      if (planeT > 0) {
        focusDist = Math.min(2800, planeT);
      }
    }

    return {
      x: clamp(this.posX + fwdX * focusDist, -WORLD_HALF_SIZE, WORLD_HALF_SIZE),
      z: clamp(this.posZ + fwdZ * focusDist, -WORLD_HALF_SIZE, WORLD_HALF_SIZE),
      altitudeAboveTerrain: altAboveTerrain,
    };
  }

  public snapToPose(pose: FreeCameraPose): void {
    this.posX = this.targetPosX = pose.x;
    this.posY = this.targetPosY = pose.y;
    this.posZ = this.targetPosZ = pose.z;
    this.yawDeg = this.targetYawDeg = pose.yawDeg;
    this.pitchDeg = this.targetPitchDeg = clamp(pose.pitchDeg, -86, 48);
    this.flightActive = false;
    this.updateClipPlanes();
    this.syncCameraMatrix();
  }

  public flyToPose(pose: FreeCameraPose): void {
    this.targetPosX = pose.x;
    this.targetPosY = pose.y;
    this.targetPosZ = pose.z;
    this.targetYawDeg = pose.yawDeg;
    this.targetPitchDeg = clamp(pose.pitchDeg, -86, 48);
    this.flightActive = true;
  }

  public isFlightActive(): boolean {
    return this.flightActive;
  }

  public cancelFlight(): void {
    this.flightActive = false;
  }

  public rotateByPixels(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.flightActive = false;
    this.targetYawDeg -= dx * 0.22;
    this.targetPitchDeg = clamp(this.targetPitchDeg - dy * 0.2, -86, 48);
  }

  /**
   * Progressive zoom along view vector (exponentially scaled by altitude so zooming at 5000m or 25m feels crisp).
   */
  public zoomByWheel(deltaY: number): void {
    if (deltaY === 0) return;
    this.flightActive = false;
    const altScale = clamp(Math.abs(this.targetPosY - SEA_LEVEL) * 0.14 + 8, 8, 650);
    const step = -Math.sign(deltaY) * altScale;

    const yawRad = THREE.MathUtils.degToRad(this.targetYawDeg);
    const pitchRad = THREE.MathUtils.degToRad(this.targetPitchDeg);
    const dirX = -Math.sin(yawRad) * Math.cos(pitchRad);
    const dirY = Math.sin(pitchRad);
    const dirZ = -Math.cos(yawRad) * Math.cos(pitchRad);

    this.targetPosX = clamp(this.targetPosX + dirX * step, -WORLD_HALF_SIZE - 1600, WORLD_HALF_SIZE + 1600);
    this.targetPosY = clamp(this.targetPosY + dirY * step, -190, 6800);
    this.targetPosZ = clamp(this.targetPosZ + dirZ * step, -WORLD_HALF_SIZE - 1600, WORLD_HALF_SIZE + 1600);
  }

  public updateTitleOrbit(dt: number): void {
    this.titleOrbitAngle += dt * 0.055;
    const rad = 4350;
    this.targetPosX = Math.sin(this.titleOrbitAngle) * rad;
    this.targetPosZ = Math.cos(this.titleOrbitAngle) * rad;
    this.targetPosY = 3450;
    this.targetYawDeg = THREE.MathUtils.radToDeg(this.titleOrbitAngle);
    this.targetPitchDeg = -41;

    this.posX = expDamp(this.posX, this.targetPosX, 4.5, dt);
    this.posY = expDamp(this.posY, this.targetPosY, 4.5, dt);
    this.posZ = expDamp(this.posZ, this.targetPosZ, 4.5, dt);
    this.yawDeg = expDamp(this.yawDeg, this.targetYawDeg, 6.0, dt);
    this.pitchDeg = expDamp(this.pitchDeg, this.targetPitchDeg, 6.0, dt);
    this.updateClipPlanes();
    this.syncCameraMatrix();
  }

  public updateFreeFlight(
    dt: number,
    axes: { forward: number; right: number; vertical: number; boost: boolean },
    groundElevationAtTarget: number,
  ): void {
    const hasManualInput = axes.forward !== 0 || axes.right !== 0 || axes.vertical !== 0;
    if (hasManualInput) {
      this.flightActive = false;

      // Altitude-adaptive speed: fast across oceans & continents at high altitude, precise near voxel ground
      const heightRef = Math.max(18, Math.abs(this.targetPosY - Math.min(SEA_LEVEL, groundElevationAtTarget)));
      const baseSpeed = clamp(heightRef * 0.72, 24, 2400);
      const speed = baseSpeed * (axes.boost ? 2.6 : 1.0);

      const yawRad = THREE.MathUtils.degToRad(this.targetYawDeg);
      const fwdX = -Math.sin(yawRad);
      const fwdZ = -Math.cos(yawRad);
      const rightX = Math.cos(yawRad);
      const rightZ = -Math.sin(yawRad);

      const horizLen = Math.hypot(axes.forward, axes.right);
      if (horizLen > 0) {
        const nf = axes.forward / horizLen;
        const nr = axes.right / horizLen;
        this.targetPosX += (fwdX * nf + rightX * nr) * speed * dt;
        this.targetPosZ += (fwdZ * nf + rightZ * nr) * speed * dt;
      }

      if (axes.vertical !== 0) {
        const vertSpeed = clamp(heightRef * 0.55, 18, 1600) * (axes.boost ? 2.2 : 1.0);
        this.targetPosY += axes.vertical * vertSpeed * dt;
      }

      this.targetPosX = clamp(this.targetPosX, -WORLD_HALF_SIZE - 1600, WORLD_HALF_SIZE + 1600);
      this.targetPosZ = clamp(this.targetPosZ, -WORLD_HALF_SIZE - 1600, WORLD_HALF_SIZE + 1600);
    }

    // Enforce floor clearance above real 3D terrain/seabed without overwriting preset flight destination
    const minAllowedY = Math.max(-192, groundElevationAtTarget + 2.8);
    if (!this.flightActive) {
      this.targetPosY = clamp(this.targetPosY, minAllowedY, 6800);
    }

    const posLambda = this.flightActive ? 7.2 : 11.0;
    const rotLambda = this.flightActive ? 8.2 : 18.0;

    this.posX = expDamp(this.posX, this.targetPosX, posLambda, dt);
    this.posY = expDamp(this.posY, this.targetPosY, posLambda, dt);
    if (this.flightActive && this.posY < minAllowedY) {
      this.posY = minAllowedY;
    }
    this.posZ = expDamp(this.posZ, this.targetPosZ, posLambda, dt);
    this.yawDeg = expDamp(this.yawDeg, this.targetYawDeg, rotLambda, dt);
    this.pitchDeg = expDamp(this.pitchDeg, this.targetPitchDeg, rotLambda, dt);

    if (
      this.flightActive &&
      Math.hypot(this.posX - this.targetPosX, this.posY - this.targetPosY, this.posZ - this.targetPosZ) < 1.5
    ) {
      this.flightActive = false;
    }

    this.updateClipPlanes();
    this.syncCameraMatrix();
  }

  private updateClipPlanes(): void {
    const absAlt = Math.max(8, Math.abs(this.posY));
    const targetNear = clamp(absAlt * 0.012, 0.5, 22);
    const targetFar = clamp(absAlt * 9.0 + 16000, 8000, 56000);
    if (
      Math.abs(this.camera.near - targetNear) > targetNear * 0.15 ||
      Math.abs(this.camera.far - targetFar) > targetFar * 0.15
    ) {
      this.camera.near = targetNear;
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }
  }

  private syncCameraMatrix(): void {
    const yawRad = THREE.MathUtils.degToRad(this.yawDeg);
    const pitchRad = THREE.MathUtils.degToRad(this.pitchDeg);

    _fwd.set(
      -Math.sin(yawRad) * Math.cos(pitchRad),
      Math.sin(pitchRad),
      -Math.cos(yawRad) * Math.cos(pitchRad),
    );
    this.camera.position.set(this.posX, this.posY, this.posZ);
    _lookTarget.copy(this.camera.position).add(_fwd);
    this.camera.lookAt(_lookTarget);
    this.camera.updateMatrixWorld();
    void _right;
  }
}
