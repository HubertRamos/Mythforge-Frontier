import * as THREE from 'three';
import { clamp, expDamp } from '../core/math';
import { VoxelColliderQuery } from '../world/chunkSystem';

export interface ThirdPersonCameraPose {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fovDeg: number;
  near: number;
  far: number;
  yawDeg: number;
  pitchDeg: number;
  effectiveDistance: number;
}

/**
 * Unbounded 360-degree Third-Person Orbit Camera with smooth target tracking,
 * natural clamped vertical pitch, scroll zoom, and real voxel/terrain obstacle avoidance.
 */
export class ThirdPersonWorldCamera {
  private pivotX = 0;
  private pivotY = 1.5;
  private pivotZ = 0;

  private yawDeg = 0;
  private targetYawDeg = 0;
  private pitchDeg = -17;
  private targetPitchDeg = -17;

  private targetDistance = 6.2;
  private effectiveDistance = 6.2;

  private readonly minDistance = 3.0;
  private readonly maxDistance = 14.0;
  private readonly minPitchDeg = -62;
  private readonly maxPitchDeg = 22;
  private readonly pivotHeightOffset = 1.48;

  private lastPose: ThirdPersonCameraPose = {
    x: 0,
    y: 3.4,
    z: 6.0,
    lookX: 0,
    lookY: 1.5,
    lookZ: 0,
    fovDeg: 56,
    near: 0.25,
    far: 24000,
    yawDeg: 0,
    pitchDeg: -17,
    effectiveDistance: 6.2,
  };

  public snapToCharacter(charX: number, charY: number, charZ: number, yawDeg = 0): void {
    this.pivotX = charX;
    this.pivotY = charY + this.pivotHeightOffset;
    this.pivotZ = charZ;
    this.yawDeg = this.targetYawDeg = yawDeg;
    this.pitchDeg = this.targetPitchDeg = -17;
    this.effectiveDistance = this.targetDistance;
  }

  public rotateByPixels(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.targetYawDeg -= dx * 0.24;
    this.targetPitchDeg = clamp(
      this.targetPitchDeg - dy * 0.2,
      this.minPitchDeg,
      this.maxPitchDeg,
    );
  }

  public zoomByWheel(deltaY: number): void {
    if (deltaY === 0) return;
    const step = Math.sign(deltaY) * 0.75;
    this.targetDistance = clamp(this.targetDistance + step, this.minDistance, this.maxDistance);
  }

  public getYawDeg(): number {
    return this.yawDeg;
  }

  public getPitchDeg(): number {
    return this.pitchDeg;
  }

  public getTargetDistance(): number {
    return this.targetDistance;
  }

  public getEffectiveDistance(): number {
    return this.effectiveDistance;
  }

  public getGroundForward(): { x: number; z: number } {
    const yawRad = THREE.MathUtils.degToRad(this.yawDeg);
    return {
      x: -Math.sin(yawRad),
      z: -Math.cos(yawRad),
    };
  }

  public getLastPose(): ThirdPersonCameraPose {
    return this.lastPose;
  }

  private getGroundTopAt(wx: number, wz: number, collider: VoxelColliderQuery): number {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const baseIy = Math.round(collider.getSurfaceElevationAt(wx, wz));
    let topIy = baseIy;
    if (collider.isSolidVoxel(ix, baseIy, iz)) {
      while (topIy < baseIy + 3 && collider.isSolidVoxel(ix, topIy + 1, iz)) {
        topIy++;
      }
      return topIy + 1;
    }
    if (collider.isSolidVoxel(ix, baseIy - 1, iz)) {
      return baseIy;
    }
    return collider.getSurfaceElevationAt(wx, wz) + 1;
  }

  /**
   * Computes obstruction-free distance along the ray from character pivot toward ideal camera position,
   * pulling forward smoothly before hitting solid voxels or steep cliffs while allowing gentle slopes below.
   */
  public computeCollisionFreeDistance(
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    rayDirX: number,
    rayDirY: number,
    rayDirZ: number,
    desiredDistance: number,
    collider: VoxelColliderQuery,
  ): number {
    const step = 0.22;
    const minDist = 1.05;
    let clampedDist = desiredDistance;

    for (let t = 0.45; t <= desiredDistance; t += step) {
      const px = pivotX + rayDirX * t;
      const py = pivotY + rayDirY * t;
      const pz = pivotZ + rayDirZ * t;

      if (collider.isSolidVoxel(Math.floor(px), Math.floor(py), Math.floor(pz))) {
        clampedDist = Math.max(minDist, t - 0.36);
        break;
      }

      const surfY = collider.getSurfaceElevationAt(px, pz);
      if (py < surfY + 0.14 && surfY > pivotY + 0.1) {
        clampedDist = Math.max(minDist, t - 0.34);
        break;
      }
    }

    return clampedDist;
  }

  public update(
    dt: number,
    charX: number,
    charY: number,
    charZ: number,
    collider: VoxelColliderQuery,
  ): ThirdPersonCameraPose {
    this.pivotX = expDamp(this.pivotX, charX, 16.0, dt);
    this.pivotY = expDamp(this.pivotY, charY + this.pivotHeightOffset, 14.0, dt);
    this.pivotZ = expDamp(this.pivotZ, charZ, 16.0, dt);

    this.yawDeg = expDamp(this.yawDeg, this.targetYawDeg, 24.0, dt);
    this.pitchDeg = expDamp(this.pitchDeg, this.targetPitchDeg, 24.0, dt);

    const yawRad = THREE.MathUtils.degToRad(this.yawDeg);
    const pitchRad = THREE.MathUtils.degToRad(this.pitchDeg);

    // Forward direction looks along camera view; ray backward points from pivot toward camera
    const fwdX = -Math.sin(yawRad) * Math.cos(pitchRad);
    const fwdY = Math.sin(pitchRad);
    const fwdZ = -Math.cos(yawRad) * Math.cos(pitchRad);
    const rayBackX = -fwdX;
    const rayBackY = -fwdY;
    const rayBackZ = -fwdZ;

    const unobstructedDist = this.computeCollisionFreeDistance(
      this.pivotX,
      this.pivotY,
      this.pivotZ,
      rayBackX,
      rayBackY,
      rayBackZ,
      this.targetDistance,
      collider,
    );

    const distLambda = unobstructedDist < this.effectiveDistance ? 24.0 : 8.5;
    this.effectiveDistance = expDamp(this.effectiveDistance, unobstructedDist, distLambda, dt);

    let camX = this.pivotX + rayBackX * this.effectiveDistance;
    let camY = this.pivotY + rayBackY * this.effectiveDistance;
    let camZ = this.pivotZ + rayBackZ * this.effectiveDistance;

    // Prevent low/horizontal camera pitch from dipping into ground voxels or ocean surface
    const groundTopAtCam = Math.max(-0.2, this.getGroundTopAt(camX, camZ, collider));
    const minCamY = groundTopAtCam + 0.52;
    if (camY < minCamY) {
      camY = minCamY;
    }

    // If raised camY still sits inside an actual voxel overhang/cliff, pull inward smoothly to clear air
    if (collider.isSolidVoxel(Math.floor(camX), Math.floor(camY), Math.floor(camZ))) {
      for (let pull = this.effectiveDistance - 0.35; pull >= 1.05; pull -= 0.35) {
        const tx = this.pivotX + rayBackX * pull;
        const tz = this.pivotZ + rayBackZ * pull;
        const tGround = Math.max(-0.2, this.getGroundTopAt(tx, tz, collider));
        const ty = Math.max(tGround + 0.52, this.pivotY + rayBackY * pull);
        if (!collider.isSolidVoxel(Math.floor(tx), Math.floor(ty), Math.floor(tz))) {
          camX = tx;
          camY = ty;
          camZ = tz;
          break;
        }
      }
    }

    this.lastPose = {
      x: camX,
      y: camY,
      z: camZ,
      lookX: this.pivotX,
      lookY: this.pivotY,
      lookZ: this.pivotZ,
      fovDeg: 56,
      near: 0.25,
      far: 24000,
      yawDeg: this.yawDeg,
      pitchDeg: this.pitchDeg,
      effectiveDistance: this.effectiveDistance,
    };
    return this.lastPose;
  }
}
