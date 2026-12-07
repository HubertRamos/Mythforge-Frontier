import { COMBAT_BALANCE, RangedWeaponBalance } from '../combat/balanceConfig';
import {
  ProjectileSpawnRequest,
  segmentBoxHitT,
  segmentCircleHitT,
} from '../combat/projectileSystem';
import { clamp, getTerrainHeightAt } from '../core/math';
import { ArenaBounds, BowComboStep, ObstacleShape, TerrainZone, Vec3 } from '../core/types';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';

export interface BowAttackState {
  isAttacking: boolean;
  isDrawing: boolean;
  phase: 'idle' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  drawElapsed: number;
  chargeRatio: number;
  lastChargeRatio: number;
  currentStepIndex: 0 | 1 | 2;
  nextComboStepIndex: 0 | 1 | 2;
  lastShotStepIndex: 0 | 1 | 2;
  comboResetTimer: number;
  bufferedAttack: boolean;
  bufferedRelease: boolean;
  bufferTimer: number;
  fullChargeSignaled: boolean;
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
    currentStepIndex: 0,
    nextComboStepIndex: 0,
    lastShotStepIndex: 0,
    comboResetTimer: 0,
    bufferedAttack: false,
    bufferedRelease: false,
    bufferTimer: 0,
    fullChargeSignaled: false,
    releaseQueued: false,
    aimYaw: 0,
    aimTarget3D: null,
    aimRayDir: null,
    shotFiredThisAction: false,
  };
}

export function getBowComboStepByIndex(
  index: number,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
): BowComboStep {
  const steps = spec.comboSteps?.length
    ? spec.comboSteps
    : COMBAT_BALANCE.weapons.bow.comboSteps;
  const clamped = clamp(Math.floor(index), 0, steps.length - 1);
  return steps[clamped];
}

export function getActiveBowComboStep(
  state: BowAttackState,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
): BowComboStep {
  return getBowComboStepByIndex(state.currentStepIndex, spec);
}

function beginBowDrawStep(
  state: BowAttackState,
  stepIndex: 0 | 1 | 2,
  aimYaw: number,
  aimTarget3D: Vec3 | null,
  aimRayDir: Vec3 | null,
): void {
  state.isAttacking = true;
  state.isDrawing = true;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.drawElapsed = 0;
  state.chargeRatio = 0;
  state.currentStepIndex = stepIndex;
  state.comboResetTimer = 0;
  state.bufferedAttack = false;
  state.bufferedRelease = false;
  state.bufferTimer = 0;
  state.fullChargeSignaled = false;
  state.releaseQueued = false;
  state.aimYaw = aimYaw;
  if (aimTarget3D) {
    state.aimTarget3D = { ...aimTarget3D };
  }
  if (aimRayDir) {
    state.aimRayDir = { ...aimRayDir };
  }
  state.shotFiredThisAction = false;
}

/**
 * Enters manual bow draw preparation while the player holds the attack button,
 * advancing cleanly through the 3-step bow combo (Disparo Rápido -> Disparo Carregado -> Disparo Múltiplo).
 * Does NOT auto-fire when fully charged; waits for `releaseBowShot`.
 */
export function requestBowShot(
  state: BowAttackState,
  aimYaw: number,
  aimTarget3D: Vec3 | null = null,
  aimRayDir: Vec3 | null = null,
): boolean {
  if (!state.isAttacking) {
    const stepIdx = state.comboResetTimer > 0 ? state.nextComboStepIndex : 0;
    beginBowDrawStep(state, stepIdx, aimYaw, aimTarget3D, aimRayDir);
    return true;
  }

  if (state.phase === 'recovery') {
    beginBowDrawStep(state, state.nextComboStepIndex, aimYaw, aimTarget3D, aimRayDir);
    return true;
  }

  if (state.phase === 'active') {
    state.bufferedAttack = true;
    state.bufferedRelease = false;
    state.bufferTimer = 0.28;
    state.aimYaw = aimYaw;
    if (aimTarget3D) state.aimTarget3D = { ...aimTarget3D };
    if (aimRayDir) state.aimRayDir = { ...aimRayDir };
    return true;
  }

  return false;
}

/**
 * Releases a held bow draw so the arrow(s) fire along the current 3D reticle aim.
 */
export function releaseBowShot(state: BowAttackState): boolean {
  if (state.isAttacking && state.phase === 'windup') {
    state.isDrawing = false;
    state.releaseQueued = true;
    return true;
  }
  if (state.bufferedAttack) {
    state.bufferedRelease = true;
    return true;
  }
  return false;
}

export function cancelBowAttack(state: BowAttackState, resetCombo = true): void {
  state.isAttacking = false;
  state.isDrawing = false;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.drawElapsed = 0;
  state.chargeRatio = 0;
  state.bufferedAttack = false;
  state.bufferedRelease = false;
  state.bufferTimer = 0;
  state.fullChargeSignaled = false;
  state.releaseQueued = false;
  state.shotFiredThisAction = false;
  if (resetCombo) {
    state.currentStepIndex = 0;
    state.nextComboStepIndex = 0;
    state.comboResetTimer = 0;
  }
}

export interface BowTickEvents {
  startedDraw: boolean;
  shouldFireProjectile: boolean;
  justReachedFullCharge: boolean;
  finishedAction: boolean;
  activeStep: BowComboStep;
  shotStep: BowComboStep;
}

export function stepBowAttack(
  state: BowAttackState,
  dt: number,
  latestAimYaw: number | null = null,
  latestAimTarget3D: Vec3 | null = null,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
  latestAimRayDir: Vec3 | null = null,
): BowTickEvents {
  const activeStep = getActiveBowComboStep(state, spec);
  const events: BowTickEvents = {
    startedDraw: false,
    shouldFireProjectile: false,
    justReachedFullCharge: false,
    finishedAction: false,
    activeStep,
    shotStep: getBowComboStepByIndex(state.lastShotStepIndex, spec),
  };

  if (state.comboResetTimer > 0 && !state.isAttacking) {
    state.comboResetTimer = Math.max(0, state.comboResetTimer - dt);
    if (state.comboResetTimer <= 0) {
      state.currentStepIndex = 0;
      state.nextComboStepIndex = 0;
    }
  }

  if (state.bufferedAttack) {
    state.bufferTimer = Math.max(0, state.bufferTimer - dt);
    if (state.bufferTimer <= 0) {
      state.bufferedAttack = false;
      state.bufferedRelease = false;
    }
  }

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
    const fullDur = Math.max(0.05, activeStep.fullChargeDuration);
    state.chargeRatio = clamp(state.drawElapsed / fullDur, 0, 1);
    if (!state.fullChargeSignaled && state.chargeRatio >= 1) {
      state.fullChargeSignaled = true;
      events.justReachedFullCharge = true;
    }

    // Hold draw indefinitely until player releases (never auto-fires at max charge)
    if (state.releaseQueued && state.drawElapsed >= activeStep.minDrawDuration) {
      state.phase = 'active';
      state.phaseElapsed = 0;
      state.isDrawing = false;
      state.lastChargeRatio = state.chargeRatio;
      state.lastShotStepIndex = state.currentStepIndex;
      events.shotStep = activeStep;
      state.nextComboStepIndex =
        activeStep.step < 3 ? ((state.currentStepIndex + 1) as 0 | 1 | 2) : 0;
      if (!state.shotFiredThisAction) {
        state.shotFiredThisAction = true;
        events.shouldFireProjectile = true;
      }
    }
  }

  if (state.phase === 'active') {
    if (state.phaseElapsed >= activeStep.releaseDuration) {
      if (state.bufferedAttack && state.bufferTimer > 0) {
        const shouldReleaseImmediately = state.bufferedRelease;
        beginBowDrawStep(
          state,
          state.nextComboStepIndex,
          latestAimYaw ?? state.aimYaw,
          latestAimTarget3D ?? state.aimTarget3D,
          latestAimRayDir ?? state.aimRayDir,
        );
        if (shouldReleaseImmediately) {
          state.isDrawing = false;
          state.releaseQueued = true;
        }
        events.startedDraw = true;
        events.activeStep = getActiveBowComboStep(state, spec);
        return events;
      }
      state.phase = 'recovery';
      state.phaseElapsed -= activeStep.releaseDuration;
    }
  }

  if (state.phase === 'recovery') {
    if (state.bufferedAttack && state.bufferTimer > 0) {
      const shouldReleaseImmediately = state.bufferedRelease;
      beginBowDrawStep(
        state,
        state.nextComboStepIndex,
        latestAimYaw ?? state.aimYaw,
        latestAimTarget3D ?? state.aimTarget3D,
        latestAimRayDir ?? state.aimRayDir,
      );
      if (shouldReleaseImmediately) {
        state.isDrawing = false;
        state.releaseQueued = true;
      }
      events.startedDraw = true;
      events.activeStep = getActiveBowComboStep(state, spec);
      return events;
    }

    if (state.phaseElapsed >= activeStep.recoveryDuration) {
      state.isAttacking = false;
      state.isDrawing = false;
      state.phase = 'idle';
      state.phaseElapsed = 0;
      state.drawElapsed = 0;
      state.chargeRatio = 0;
      state.releaseQueued = false;
      state.fullChargeSignaled = false;
      state.comboResetTimer = activeStep.comboWindow;
      if (activeStep.comboWindow <= 0) {
        state.currentStepIndex = 0;
        state.nextComboStepIndex = 0;
      }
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
  spec: Pick<
    RangedWeaponBalance,
    'minArrowSpeed' | 'maxArrowSpeed' | 'minDamageScale' | 'maxDamageScale'
  > = COMBAT_BALANCE.weapons.bow,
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
      const gravityComp =
        0.5 * spec.arrowGravity * flightTime * flightTime * clamp(horizDist / 14, 0.35, 1.0);
      const aimDirLen = Math.max(0.001, Math.hypot(dx, dy + gravityComp, dz));
      vx = (dx / aimDirLen) * speed;
      vy = ((dy + gravityComp) / aimDirLen) * speed;
      vz = (dz / aimDirLen) * speed;
    }
  }

  return {
    owner: 'player',
    kind: 'arrow',
    behavior: 'standard',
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

/**
 * Builds 1 or more projectile spawn requests for the active bow combo step:
 * - Step 1 (Disparo Rápido): agile direct single shot
 * - Step 2 (Disparo Carregado): high-velocity heavy charged shot with lower drop & strong poise/knockback
 * - Step 3 (Disparo Múltiplo): 3 independent arrows fanned symmetrically around the aim vector
 */
export function buildBowComboSpawnRequests(
  shooterPos: Vec3,
  aimYaw: number,
  aimTarget3D: Vec3 | null,
  spec: RangedWeaponBalance = COMBAT_BALANCE.weapons.bow,
  stepIndex: number = 0,
  chargeRatio = 1,
  aimRayDir: Vec3 | null = null,
): ProjectileSpawnRequest[] {
  const step = getBowComboStepByIndex(stepIndex, spec);
  const stepSpec: RangedWeaponBalance = {
    ...spec,
    minArrowSpeed: step.minArrowSpeed,
    maxArrowSpeed: step.maxArrowSpeed,
    minDamageScale: step.minDamageScale,
    maxDamageScale: step.maxDamageScale,
    arrowGravity: step.arrowGravity,
    projectileRadius: step.projectileRadius,
    knockback: step.knockback,
    poiseDamage: step.poiseDamage,
  };

  const baseReq = buildBowArrowSpawnRequest(
    shooterPos,
    aimYaw,
    aimTarget3D,
    stepSpec,
    chargeRatio,
    aimRayDir,
  );

  const count = Math.max(1, step.arrowCount);
  if (count === 1 || step.fanSpreadDeg <= 0) {
    return [baseReq];
  }

  const spreadRad = (step.fanSpreadDeg * Math.PI) / 180;
  const mid = (count - 1) * 0.5;
  const requests: ProjectileSpawnRequest[] = [];

  for (let i = 0; i < count; i++) {
    const yawOffset = (i - mid) * spreadRad;
    const cosA = Math.cos(yawOffset);
    const sinA = Math.sin(yawOffset);
    const rotVx = baseReq.velocity.x * cosA + baseReq.velocity.z * sinA;
    const rotVz = -baseReq.velocity.x * sinA + baseReq.velocity.z * cosA;
    requests.push({
      ...baseReq,
      origin: { ...baseReq.origin },
      velocity: {
        x: rotVx,
        y: baseReq.velocity.y,
        z: rotVz,
      },
      damage: {
        ...baseReq.damage,
      },
    });
  }

  return requests;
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
  voxelCollider?: VoxelColliderQuery,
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
    const segDist = Math.hypot(nextX - prevX, nextY - prevY, nextZ - prevZ);

    let bestObsT = 2;
    let bestObsResult: PredictedTrajectoryResult | null = null;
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
      if (t !== null && t < bestObsT) {
        const hitY = prevY + (nextY - prevY) * t;
        const obsBaseY = obs.baseY !== undefined ? obs.baseY : getTerrainHeightAt(obs.x, obs.z, zones);
        if (hitY >= obsBaseY - 0.1 && hitY <= obsBaseY + obs.height + 0.1) {
          bestObsT = t;
          const ix = prevX + (nextX - prevX) * t;
          const iz = prevZ + (nextZ - prevZ) * t;
          const d = Math.hypot(ix - spawnReq.origin.x, hitY - spawnReq.origin.y, iz - spawnReq.origin.z);
          bestObsResult = {
            impactPoint: { x: ix, y: hitY, z: iz },
            hitType: 'obstacle',
            blockedEarly: d + 0.9 < targetDist,
            distance: d,
          };
        }
      }
    }

    if (voxelCollider && segDist > 1e-6) {
      const voxelHit = raycastVoxelCollider(
        prevX,
        prevY,
        prevZ,
        nextX - prevX,
        nextY - prevY,
        nextZ - prevZ,
        segDist,
        voxelCollider,
      );
      if (voxelHit) {
        const vt = Math.max(0, Math.min(1, voxelHit.distance / segDist));
        if (vt < bestObsT) {
          const d = Math.hypot(
            voxelHit.x - spawnReq.origin.x,
            voxelHit.y - spawnReq.origin.y,
            voxelHit.z - spawnReq.origin.z,
          );
          return {
            impactPoint: { x: voxelHit.x, y: voxelHit.y, z: voxelHit.z },
            hitType: 'terrain',
            blockedEarly: d + 1.25 < targetDist,
            distance: d,
          };
        }
      }
    }

    if (bestObsResult) {
      return bestObsResult;
    }

    traveled += segDist;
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
