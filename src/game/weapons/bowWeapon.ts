import { COMBAT_BALANCE, RangedWeaponBalance } from '../combat/balanceConfig';
import {
  ProjectileSpawnRequest,
  segmentBoxHitT,
  segmentCircleHitT,
} from '../combat/projectileSystem';
import { clamp, getTerrainHeightAt } from '../core/math';
import { ArenaBounds, ObstacleShape, TerrainZone, Vec3 } from '../core/types';

export interface BowAttackState {
  isAttacking: boolean;
  isDrawing: boolean;
  phase: 'idle' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  drawElapsed: number;
  chargeRatio: number;
  lastChargeRatio: number;
  releaseQueued: boolean;
  aimYaw: number;
  aimTarget3D: Vec3 | null;
  aimRayDir: Vec3 | null;
  shotFiredThisAction: boolean;
}

export function createBowAttackState(): BowAttackState {
  return {
    isAttacking: false,
    isDrawing: false,
    phase: 'idle',
    phaseElapsed: 0,
    drawElapsed: 0,
    chargeRatio: 0,
    lastChargeRatio: 0,
    releaseQueued: false,
    aimYaw: 0,
    aimTarget3D: null,
    aimRayDir: null,
    shotFiredThisAction: false,
  };
}

/**
 * Enters manual bow draw preparation while the player holds the attack button.
 * Does NOT auto-fire when fully charged; waits for `releaseBowShot`.
 */
export function requestBowShot(
  state: BowAttackState,
  aimYaw: number,
  aimTarget3D: Vec3 | null = null,
  aimRayDir: Vec3 | null = null,
): boolean {
  if (state.isAttacking && state.phase !== 'recovery') return false;
  state.isAttacking = true;
  state.isDrawing = true;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.drawElapsed = 0;
  state.chargeRatio = 0;
  state.releaseQueued = false;
  state.aimYaw = aimYaw;
  state.aimTarget3D = aimTarget3D ? { ...aimTarget3D } : null;
  state.aimRayDir = aimRayDir ? { ...aimRayDir } : null;
  state.shotFiredThisAction = false;
  return true;
}

/**
 * Releases a held bow draw so the arrow fires along the current 3D reticle aim.
 */
export function releaseBowShot(state: BowAttackState): boolean {
  if (!state.isAttacking || state.phase !== 'windup') {
    return false;
  }
  state.isDrawing = false;
  state.releaseQueued = true;
  return true;
}

export function cancelBowAttack(state: BowAttackState): void {
  state.isAttacking = false;
  state.isDrawing = false;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.drawElapsed = 0;
  state.chargeRatio = 0;
  state.releaseQueued = false;
  state.shotFiredThisAction = false;
}

export interface BowTickEvents {
  startedDraw: boolean;
  shouldFireProjectile: boolean;
  finishedAction: boolean;
}

export function stepBowAttack(
  state: BowAttackState,
  dt: number,
  latestAimYaw: number | null = null,
  latestAimTarget3D: Vec3 | null = null,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
  latestAimRayDir: Vec3 | null = null,
): BowTickEvents {
  const events: BowTickEvents = {
    startedDraw: false,
    shouldFireProjectile: false,
    finishedAction: false,
  };

  if (!state.isAttacking) {
    return events;
  }

  state.phaseElapsed += dt;

  if (state.phase === 'windup') {
    if (latestAimYaw !== null) {
      state.aimYaw = latestAimYaw;
    }
    if (latestAimTarget3D) {
      state.aimTarget3D = { ...latestAimTarget3D };
    }
    if (latestAimRayDir) {
      state.aimRayDir = { ...latestAimRayDir };
    }

    state.drawElapsed += dt;
    const fullDur = Math.max(0.05, spec.fullChargeDuration);
    state.chargeRatio = clamp(state.drawElapsed / fullDur, 0, 1);

    // Hold draw indefinitely until player releases (never auto-fires at max charge)
    if (state.releaseQueued && state.drawElapsed >= spec.minDrawDuration) {
      state.phase = 'active';
      state.phaseElapsed = 0;
      state.isDrawing = false;
      state.lastChargeRatio = state.chargeRatio;
      if (!state.shotFiredThisAction) {
        state.shotFiredThisAction = true;
        events.shouldFireProjectile = true;
      }
    }
  }

  if (state.phase === 'active') {
    if (state.phaseElapsed >= spec.releaseDuration) {
      state.phase = 'recovery';
      state.phaseElapsed -= spec.releaseDuration;
    }
  }

  if (state.phase === 'recovery') {
    if (state.phaseElapsed >= spec.recoveryDuration) {
      state.isAttacking = false;
      state.isDrawing = false;
      state.phase = 'idle';
      state.phaseElapsed = 0;
      state.drawElapsed = 0;
      state.chargeRatio = 0;
      state.releaseQueued = false;
      events.finishedAction = true;
    }
  }

  return events;
}

/**
 * Real world-space bow stave launch point aligned with hero left hand / chest aim height.
 */
export function computeBowOrigin(shooterPos: Vec3, aimYaw: number): Vec3 {
  const fwdX = Math.sin(aimYaw);
  const fwdZ = Math.cos(aimYaw);
  const leftX = Math.cos(aimYaw);
  const leftZ = -Math.sin(aimYaw);
  return {
    x: shooterPos.x + fwdX * 0.68 + leftX * 0.12,
    y: shooterPos.y + 1.44,
    z: shooterPos.z + fwdZ * 0.68 + leftZ * 0.12,
  };
}

/**
 * Computes arrow launch speed and damage multiplier from current charge ratio [0..1].
 */
export function computeChargedBowStats(
  chargeRatio: number,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
): { speed: number; damageMultiplier: number } {
  const c = clamp(chargeRatio, 0, 1);
  // Smooth ease-out curve for crisp responsiveness even on quick shots
  const eased = 1 - Math.pow(1 - c, 1.35);
  return {
    speed: spec.minArrowSpeed + (spec.maxArrowSpeed - spec.minArrowSpeed) * eased,
    damageMultiplier: spec.minDamageScale + (spec.maxDamageScale - spec.minDamageScale) * eased,
  };
}

/**
 * Computes an arrow spawn request aimed strictly along the camera-reticle 3D target
 * (with safe ray-direction fallback at very close distances so arrows never twist sideways).
 */
export function buildBowArrowSpawnRequest(
  shooterPos: Vec3,
  aimYaw: number,
  aimTarget3D: Vec3 | null,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
  chargeRatio = 1,
  aimRayDir: Vec3 | null = null,
): ProjectileSpawnRequest {
  const fwdX = Math.sin(aimYaw);
  const fwdZ = Math.cos(aimYaw);
  const origin = computeBowOrigin(shooterPos, aimYaw);
  const { speed, damageMultiplier } = computeChargedBowStats(chargeRatio, spec);

  let dirX = fwdX;
  let dirY = 0.04;
  let dirZ = fwdZ;

  if (aimRayDir) {
    const rLen = Math.hypot(aimRayDir.x, aimRayDir.y, aimRayDir.z);
    if (rLen > 0.001) {
      dirX = aimRayDir.x / rLen;
      dirY = aimRayDir.y / rLen;
      dirZ = aimRayDir.z / rLen;
    }
  }

  let vx = dirX * speed;
  let vy = dirY * speed;
  let vz = dirZ * speed;

  if (aimTarget3D) {
    const dx = aimTarget3D.x - origin.x;
    const dy = aimTarget3D.y - origin.y;
    const dz = aimTarget3D.z - origin.z;
    const totalDist = Math.hypot(dx, dy, dz);

    // At very close range (< 1.2m), keep pure camera ray direction to avoid shoulder parallax twist
    if (totalDist >= 1.2) {
      const horizDist = Math.hypot(dx, dz);
      const flightTime = clamp(totalDist / speed, 0.02, 1.25);
      // Small ballistic gravity compensation so crosshair points accurately at medium ranges
      const gravityComp = 0.5 * spec.arrowGravity * flightTime * flightTime * clamp(horizDist / 14, 0.35, 1.0);
      const aimDirLen = Math.max(0.001, Math.hypot(dx, dy + gravityComp, dz));
      vx = (dx / aimDirLen) * speed;
      vy = ((dy + gravityComp) / aimDirLen) * speed;
      vz = (dz / aimDirLen) * speed;
    }
  }

  return {
    owner: 'player',
    kind: 'arrow',
    origin,
    velocity: { x: vx, y: vy, z: vz },
    gravity: spec.arrowGravity,
    radius: spec.projectileRadius,
    maxRange: spec.maxRange,
    pierceCount: 0,
    damage: {
      baseDamage: spec.baseDamage,
      attackMultiplier: damageMultiplier,
      attackKind: 'ranged',
      critChance: spec.critChance,
      critMultiplier: spec.critMultiplier,
      poiseDamage: spec.poiseDamage * (0.85 + 0.35 * clamp(chargeRatio, 0, 1)),
      knockback: spec.knockback * (0.85 + 0.35 * clamp(chargeRatio, 0, 1)),
    },
  };
}

export interface PredictedTrajectoryResult {
  impactPoint: Vec3;
  hitType: 'obstacle' | 'terrain' | 'bounds' | 'max_range';
  blockedEarly: boolean;
  distance: number;
}

/**
 * Lightweight ballistic predictor matching `stepProjectiles` math so the HUD reticle
 * can signal early obstructions and drop point without spawning live projectiles.
 */
export function predictBowTrajectoryImpact(
  spawnReq: ProjectileSpawnRequest,
  intendedTarget: Vec3 | null,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
): PredictedTrajectoryResult {
  let x = spawnReq.origin.x;
  let y = spawnReq.origin.y;
  let z = spawnReq.origin.z;
  const vx = spawnReq.velocity.x;
  let vy = spawnReq.velocity.y;
  const vz = spawnReq.velocity.z;

  const dt = 0.028;
  const steps = Math.min(55, Math.ceil(spawnReq.maxRange / (Math.max(1, Math.hypot(vx, vy, vz)) * dt)));
  let traveled = 0;

  const targetDist = intendedTarget
    ? Math.hypot(
        intendedTarget.x - spawnReq.origin.x,
        intendedTarget.y - spawnReq.origin.y,
        intendedTarget.z - spawnReq.origin.z,
      )
    : spawnReq.maxRange;

  for (let s = 0; s < steps; s++) {
    const prevX = x;
    const prevY = y;
    const prevZ = z;
    vy -= spawnReq.gravity * dt;
    const nextX = x + vx * dt;
    const nextY = y + vy * dt;
    const nextZ = z + vz * dt;

    for (let o = 0; o < obstacles.length; o++) {
      const obs = obstacles[o];
      const t =
        obs.kind === 'circle'
          ? segmentCircleHitT(prevX, prevZ, nextX, nextZ, obs.x, obs.z, obs.radius + spawnReq.radius * 0.5)
          : segmentBoxHitT(
              prevX,
              prevZ,
              nextX,
              nextZ,
              obs.x,
              obs.z,
              obs.halfWidth,
              obs.halfDepth,
              obs.rotationY ?? 0,
              spawnReq.radius * 0.5,
            );
      if (t !== null) {
        const hitY = prevY + (nextY - prevY) * t;
        const obsBaseY = obs.baseY !== undefined ? obs.baseY : getTerrainHeightAt(obs.x, obs.z, zones);
        if (hitY >= obsBaseY - 0.1 && hitY <= obsBaseY + obs.height + 0.1) {
          const ix = prevX + (nextX - prevX) * t;
          const iz = prevZ + (nextZ - prevZ) * t;
          const d = Math.hypot(ix - spawnReq.origin.x, hitY - spawnReq.origin.y, iz - spawnReq.origin.z);
          return {
            impactPoint: { x: ix, y: hitY, z: iz },
            hitType: 'obstacle',
            blockedEarly: d + 0.9 < targetDist,
            distance: d,
          };
        }
      }
    }

    traveled += Math.hypot(nextX - x, nextY - y, nextZ - z);
    x = nextX;
    y = nextY;
    z = nextZ;

    const floorY = groundHeightAt ? groundHeightAt(x, z, y) : getTerrainHeightAt(x, z, zones);
    const outOfBounds = Math.hypot(x, z) >= bounds.radius;
    if (y <= floorY || outOfBounds || traveled >= spawnReq.maxRange) {
      const hitPoint = { x, y: Math.max(y, floorY), z };
      const d = Math.hypot(
        hitPoint.x - spawnReq.origin.x,
        hitPoint.y - spawnReq.origin.y,
        hitPoint.z - spawnReq.origin.z,
      );
      return {
        impactPoint: hitPoint,
        hitType: outOfBounds ? 'bounds' : y <= floorY ? 'terrain' : 'max_range',
        blockedEarly: y <= floorY && d + 1.25 < targetDist,
        distance: d,
      };
    }
  }

  return {
    impactPoint: { x, y, z },
    hitType: 'max_range',
    blockedEarly: false,
    distance: traveled,
  };
}
