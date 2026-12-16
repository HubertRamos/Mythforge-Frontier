import {
  clamp,
  dampAngle,
  expDamp,
  forwardFromYaw,
  getTerrainHeightAt,
  resolveCircleObstacles,
  yawFromDelta,
} from '../core/math';
import {
  AirDodgeConfig,
  ArenaBounds,
  DodgeConfig,
  JumpConfig,
  ObstacleShape,
  TerrainZone,
  Vec2,
} from '../core/types';
import { VoxelColliderQuery } from '../world/chunkSystem';
import { MIN_WORLD_Y } from '../world/worldConfig';
import { WaterBodyType, WaterVolumeSample } from '../world/hydrologyGenerator';
import {
  findVoxelGroundHeight,
  probeVoxelBodyCollision,
  pushOutBlockingVoxels,
} from '../world/worldCharacterPhysics';

export type WaterSamplerFn = (x: number, z: number) => WaterVolumeSample;

export interface WaterMovementState {
  inWater: boolean;
  isWading: boolean;
  isSwimming: boolean;
  isDiving: boolean;
  isUnderwater: boolean;
  waterType: WaterBodyType;
  waterSurfaceY: number;
  bedY: number;
  waterDepth: number;
  submersionDepth: number;
  salinity: number;
  turbidity: number;
  verticalInput: number;
  swimBoostHeld: boolean;
  currentX: number;
  currentY: number;
  currentZ: number;
  currentSpeed: number;
  turbulence: number;
  isWaterfall: boolean;
  oxygen: number;
  maxOxygen: number;
  breathDurationScale: number;
  isRecoveringOxygen: boolean;
  maxSafeDepth: number;
  divingGearDepthBonus: number;
  pressureHazard: boolean;
  drownDamageCooldown: number;
  pressureDamageCooldown: number;
  waterEntryImpactSpeed: number;
  justEnteredWater: boolean;
  justExitedWater: boolean;
  bodyPitchRad: number;
}

export const DEFAULT_DODGE_CONFIG: DodgeConfig = {
  duration: 0.37,
  activeEnd: 0.25,
  cooldown: 0.65,
  speed: 18.8,
  distanceScale: 1.08,
  invulnStart: 0.02,
  invulnEnd: 0.16,
};

export const DEFAULT_AIR_DODGE_CONFIG: AirDodgeConfig = {
  duration: 0.35,
  activeEnd: 0.235,
  speed: 18.2,
  distanceScale: 1.06,
  exitGlideSpeed: 5.6,
};

export const DEFAULT_JUMP_CONFIG: JumpConfig = {
  velocity: 8.6,
  gravity: 22.5,
  landDuration: 0.12,
  airControlScale: 0.85,
};

export interface MovementState {
  x: number;
  y: number;
  z: number;
  visualY: number;
  groundY: number;
  vy: number;
  isGrounded: boolean;
  landTimer: number;
  yaw: number;
  aimPoint: Vec2 | null;
  aimYaw: number | null;
  vx: number;
  vz: number;
  speed: number;
  maxMoveSpeed: number;
  isSprinting: boolean;
  radius: number;
  moveInputX: number;
  moveInputZ: number;
  lastMoveDirX: number;
  lastMoveDirZ: number;
  isRooted: boolean;
  isDodging: boolean;
  isAirDodging: boolean;
  airDashUsedInJump: boolean;
  dashRecoveryTimer: number;
  dodgeElapsed: number;
  dodgeCooldownRemaining: number;
  dodgeDirX: number;
  dodgeDirZ: number;
  distanceTraveled: number;
  water: WaterMovementState;
}

export interface MovementStepResult {
  justLanded: boolean;
  justEnteredWater: boolean;
  justExitedWater: boolean;
}

export function createInitialWaterMovementState(): WaterMovementState {
  return {
    inWater: false,
    isWading: false,
    isSwimming: false,
    isDiving: false,
    isUnderwater: false,
    waterType: 'none',
    waterSurfaceY: 0,
    bedY: 0,
    waterDepth: 0,
    submersionDepth: 0,
    salinity: 0,
    turbidity: 0,
    verticalInput: 0,
    swimBoostHeld: false,
    currentX: 0,
    currentY: 0,
    currentZ: 0,
    currentSpeed: 0,
    turbulence: 0,
    isWaterfall: false,
    oxygen: 100,
    maxOxygen: 100,
    breathDurationScale: 1.0,
    isRecoveringOxygen: false,
    maxSafeDepth: 38,
    divingGearDepthBonus: 0,
    pressureHazard: false,
    drownDamageCooldown: 0.25,
    pressureDamageCooldown: 0.35,
    waterEntryImpactSpeed: 0,
    justEnteredWater: false,
    justExitedWater: false,
    bodyPitchRad: 0,
  };
}

export function createMovementState(
  spawn: Vec2,
  yaw: number,
  radius: number,
  zones: readonly TerrainZone[],
  voxelCollider?: VoxelColliderQuery,
  spawnY?: number,
): MovementState {
  const voxelGroundY = voxelCollider
    ? findVoxelGroundHeight(
        spawn.x,
        spawn.z,
        spawnY ?? Math.round(voxelCollider.getSurfaceElevationAt(spawn.x, spawn.z)) + 1,
        radius,
        voxelCollider,
        2.5,
      )
    : getTerrainHeightAt(spawn.x, spawn.z, zones);
  const groundY = spawnY !== undefined ? Math.max(voxelGroundY, spawnY) : voxelGroundY;
  const initDirX = Math.sin(yaw);
  const initDirZ = Math.cos(yaw);
  return {
    x: spawn.x,
    y: groundY,
    z: spawn.z,
    visualY: groundY,
    groundY,
    vy: 0,
    isGrounded: true,
    landTimer: 0,
    yaw,
    aimPoint: null,
    aimYaw: null,
    vx: 0,
    vz: 0,
    speed: 0,
    maxMoveSpeed: 6.4,
    isSprinting: false,
    radius,
    moveInputX: 0,
    moveInputZ: 0,
    lastMoveDirX: initDirX,
    lastMoveDirZ: initDirZ,
    isRooted: false,
    isDodging: false,
    isAirDodging: false,
    airDashUsedInJump: false,
    dashRecoveryTimer: 0,
    dodgeElapsed: 0,
    dodgeCooldownRemaining: 0,
    dodgeDirX: initDirX,
    dodgeDirZ: initDirZ,
    distanceTraveled: 0,
    water: createInitialWaterMovementState(),
  };
}

export function stepWaterOxygenAndPressure(
  water: WaterMovementState,
  dt: number,
): { damageAmount: number; damageReason: 'drowning' | 'pressure' | null } {
  const effectiveSafeDepth = water.maxSafeDepth + water.divingGearDepthBonus;
  if (water.isUnderwater) {
    water.pressureHazard = water.submersionDepth > effectiveSafeDepth;
    const sprintMult = water.swimBoostHeld ? 1.32 : 1.0;
    const pressureMult = water.pressureHazard ? 1.55 : 1.0;
    const drainRate = (4.2 / Math.max(0.25, water.breathDurationScale)) * sprintMult * pressureMult;
    water.oxygen = Math.max(0, water.oxygen - drainRate * dt);
    water.isRecoveringOxygen = false;

    let damageAmount = 0;
    let damageReason: 'drowning' | 'pressure' | null = null;

    if (water.oxygen <= 0) {
      water.drownDamageCooldown -= dt;
      if (water.drownDamageCooldown <= 0) {
        water.drownDamageCooldown = 1.1;
        damageAmount += 8;
        damageReason = 'drowning';
      }
    } else {
      water.drownDamageCooldown = 0.25;
    }

    if (water.pressureHazard) {
      water.pressureDamageCooldown -= dt;
      if (water.pressureDamageCooldown <= 0) {
        water.pressureDamageCooldown = 1.0;
        damageAmount += 6;
        if (!damageReason) damageReason = 'pressure';
      }
    } else {
      water.pressureDamageCooldown = 0.35;
    }

    return { damageAmount, damageReason };
  }

  // Recover briskly at the surface or on dry land
  const recoveryRate = water.inWater ? 28.0 : 38.0;
  water.oxygen = Math.min(water.maxOxygen, water.oxygen + recoveryRate * dt);
  water.isRecoveringOxygen = water.oxygen < water.maxOxygen - 0.05;
  water.pressureHazard = false;
  water.drownDamageCooldown = 0.25;
  water.pressureDamageCooldown = 0.35;
  return { damageAmount: 0, damageReason: null };
}

export function setRooted(state: MovementState, rooted: boolean): void {
  state.isRooted = rooted;
  if (rooted) {
    state.vx = 0;
    state.vz = 0;
    state.speed = 0;
  }
}

export function setMoveDirection(state: MovementState, dirX: number, dirZ: number): void {
  const len = Math.hypot(dirX, dirZ);
  if (len <= 1e-5) {
    state.moveInputX = 0;
    state.moveInputZ = 0;
    return;
  }
  const nx = dirX / len;
  const nz = dirZ / len;
  state.moveInputX = nx;
  state.moveInputZ = nz;
  state.lastMoveDirX = nx;
  state.lastMoveDirZ = nz;
}

export function setAimPoint(state: MovementState, point: Vec2 | null): void {
  if (!point) {
    state.aimPoint = null;
    state.aimYaw = null;
    return;
  }
  state.aimPoint = { x: point.x, z: point.z };
  const dx = point.x - state.x;
  const dz = point.z - state.z;
  // Deadzone around character center prevents rapid 180-deg flip when cursor crosses feet
  if (dx * dx + dz * dz > 0.04) {
    state.aimYaw = yawFromDelta(dx, dz);
  }
}

export function refreshAimYaw(state: MovementState): void {
  if (!state.aimPoint) return;
  const dx = state.aimPoint.x - state.x;
  const dz = state.aimPoint.z - state.z;
  if (dx * dx + dz * dz > 0.04) {
    state.aimYaw = yawFromDelta(dx, dz);
  }
}

export function tryStartJump(
  state: MovementState,
  config: JumpConfig = DEFAULT_JUMP_CONFIG,
): boolean {
  if (state.isDodging) return false;
  // Surface leap when swimming near the water surface onto a bank/dock
  if (state.water.isSwimming) {
    if (state.y >= state.water.waterSurfaceY - 1.55) {
      state.water.isSwimming = false;
      state.water.isDiving = false;
      state.water.isUnderwater = false;
      state.isGrounded = false;
      state.vy = Math.max(6.8, config.velocity * 0.86);
      state.landTimer = 0;
      state.dashRecoveryTimer = 0;
      return true;
    }
    return false;
  }
  if (!state.isGrounded) {
    return false;
  }
  state.isGrounded = false;
  state.vy = config.velocity;
  state.landTimer = 0;
  state.dashRecoveryTimer = 0;
  return true;
}

export function tryStartDodge(
  state: MovementState,
  overrideDir: Vec2 | null = null,
  config: DodgeConfig = DEFAULT_DODGE_CONFIG,
): boolean {
  // Ground dash or 1 air dash per jump/fall cycle; cooldown prevents infinite spam
  if (state.isDodging || state.dodgeCooldownRemaining > 0) {
    return false;
  }
  if (!state.isGrounded && state.airDashUsedInJump) {
    return false;
  }

  let dirX = 0;
  let dirZ = 0;

  if (overrideDir && Math.hypot(overrideDir.x, overrideDir.z) > 0.1) {
    const len = Math.hypot(overrideDir.x, overrideDir.z);
    dirX = overrideDir.x / len;
    dirZ = overrideDir.z / len;
  } else if (Math.hypot(state.moveInputX, state.moveInputZ) > 0.1) {
    const len = Math.hypot(state.moveInputX, state.moveInputZ);
    dirX = state.moveInputX / len;
    dirZ = state.moveInputZ / len;
  } else if (!state.isGrounded && Math.hypot(state.vx, state.vz) > 0.25) {
    const len = Math.hypot(state.vx, state.vz);
    dirX = state.vx / len;
    dirZ = state.vz / len;
  } else if (Math.hypot(state.lastMoveDirX, state.lastMoveDirZ) > 0.1) {
    const len = Math.hypot(state.lastMoveDirX, state.lastMoveDirZ);
    dirX = state.lastMoveDirX / len;
    dirZ = state.lastMoveDirZ / len;
  } else {
    const fwd = forwardFromYaw(state.yaw);
    dirX = fwd.x;
    dirZ = fwd.z;
  }

  state.isDodging = true;
  state.isAirDodging = !state.isGrounded;
  if (state.isAirDodging) {
    state.airDashUsedInJump = true;
    state.vy = 0;
  }
  state.dodgeElapsed = 0;
  state.dodgeCooldownRemaining = config.cooldown;
  state.dodgeDirX = dirX;
  state.dodgeDirZ = dirZ;
  state.lastMoveDirX = dirX;
  state.lastMoveDirZ = dirZ;
  state.landTimer = 0;
  state.dashRecoveryTimer = 0;
  state.yaw = yawFromDelta(dirX, dirZ);

  return true;
}

export function isDodgeInvulnerable(
  state: MovementState,
  config: DodgeConfig = DEFAULT_DODGE_CONFIG,
): boolean {
  if (!state.isDodging) return false;
  return state.dodgeElapsed >= config.invulnStart && state.dodgeElapsed <= config.invulnEnd;
}

function overlapsVoxelFootprint(
  x: number,
  z: number,
  radius: number,
  ix: number,
  iz: number,
): boolean {
  const cx = clamp(x, ix, ix + 1);
  const cz = clamp(z, iz, iz + 1);
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz < radius * radius - 1e-6;
}

const VOXEL_BODY_HEIGHT = 1.85;
const VOXEL_STEP_HEIGHT = 1.15;
const VOXEL_MIN_WALKABLE_Y = MIN_WORLD_Y + 1;
const INFINITE_BOUNDS: ArenaBounds = { radius: Number.POSITIVE_INFINITY };

function clampSquareBounds(
  x: number,
  z: number,
  radius: number,
  bounds: ArenaBounds,
): Vec2 {
  const maxCoord = Math.max(0.5, bounds.radius - radius);
  return {
    x: clamp(x, -maxCoord, maxCoord),
    z: clamp(z, -maxCoord, maxCoord),
  };
}

/**
 * Resolves horizontal displacement against placed building obstacles + arena/world bounds,
 * and when `voxelCollider` is provided, also handles 1m voxel step-ups, >=2m cliff wall sliding,
 * overhang headroom checks, and coastline safety.
 */
export function resolveHorizontalWorldStep(
  curX: number,
  curZ: number,
  targetX: number,
  targetZ: number,
  curY: number,
  radius: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  voxelCollider?: VoxelColliderQuery,
  allowStepUp = true,
  waterSampler?: WaterSamplerFn,
  bodyHeight = VOXEL_BODY_HEIGHT,
): { x: number; z: number; stepY: number; blocked: boolean } {
  if (!voxelCollider) {
    const resolved = resolveCircleObstacles({ x: targetX, z: targetZ }, radius, obstacles, bounds);
    return { x: resolved.x, z: resolved.z, stepY: curY, blocked: false };
  }

  let rx = curX;
  let rz = curZ;
  let ry = curY;
  let blocked = false;

  const dx = targetX - curX;
  const dz = targetZ - curZ;
  const moveDist = Math.hypot(dx, dz);
  const substeps = Math.max(1, Math.ceil(moveDist / 0.15));
  const stepDx = dx / substeps;
  const stepDz = dz / substeps;

  const canDescendWaterAt = (wx: number, wz: number): boolean => {
    if (!waterSampler) return false;
    const w = waterSampler(wx, wz);
    return w.hasWater && w.depth > 0.2 && ry >= w.bedY - 2.0;
  };

  for (let s = 0; s < substeps; s++) {
    const curGround = findVoxelGroundHeight(rx, rz, ry, radius, voxelCollider, 0.35);
    const rawTarget = clampSquareBounds(rx + stepDx, rz + stepDz, radius, bounds);
    const obsTarget = resolveCircleObstacles(rawTarget, radius, obstacles, INFINITE_BOUNDS);
    const cand = clampSquareBounds(obsTarget.x, obsTarget.z, radius, bounds);

    const combined = probeVoxelBodyCollision(
      cand.x,
      cand.z,
      ry,
      radius,
      bodyHeight,
      VOXEL_STEP_HEIGHT,
      allowStepUp,
      voxelCollider,
      VOXEL_MIN_WALKABLE_Y,
      curGround,
      canDescendWaterAt(cand.x, cand.z),
    );

    if (!combined.blocked) {
      rx = cand.x;
      rz = cand.z;
      if (combined.stepY > ry) {
        ry = combined.stepY;
      }
    } else {
      blocked = true;
      if (Math.abs(stepDx) > 1e-6) {
        const rawX = clampSquareBounds(rx + stepDx, rz, radius, bounds);
        const obsX = resolveCircleObstacles(rawX, radius, obstacles, INFINITE_BOUNDS);
        const candX = clampSquareBounds(obsX.x, obsX.z, radius, bounds);
        const probeX = probeVoxelBodyCollision(
          candX.x,
          candX.z,
          ry,
          radius,
          bodyHeight,
          VOXEL_STEP_HEIGHT,
          allowStepUp,
          voxelCollider,
          VOXEL_MIN_WALKABLE_Y,
          curGround,
          canDescendWaterAt(candX.x, candX.z),
        );
        if (!probeX.blocked) {
          rx = candX.x;
          rz = candX.z;
          if (probeX.stepY > ry) {
            ry = probeX.stepY;
          }
        }
      }

      if (Math.abs(stepDz) > 1e-6) {
        const rawZ = clampSquareBounds(rx, rz + stepDz, radius, bounds);
        const obsZ = resolveCircleObstacles(rawZ, radius, obstacles, INFINITE_BOUNDS);
        const candZ = clampSquareBounds(obsZ.x, obsZ.z, radius, bounds);
        const probeZ = probeVoxelBodyCollision(
          candZ.x,
          candZ.z,
          ry,
          radius,
          bodyHeight,
          VOXEL_STEP_HEIGHT,
          allowStepUp,
          voxelCollider,
          VOXEL_MIN_WALKABLE_Y,
          curGround,
          canDescendWaterAt(candZ.x, candZ.z),
        );
        if (!probeZ.blocked) {
          rx = candZ.x;
          rz = candZ.z;
          if (probeZ.stepY > ry) {
            ry = probeZ.stepY;
          }
        }
      }
    }
  }

  const pushed = pushOutBlockingVoxels(rx, rz, ry, radius, bodyHeight, voxelCollider);
  const obsFinal = resolveCircleObstacles(pushed, radius, obstacles, INFINITE_BOUNDS);
  const clamped = clampSquareBounds(obsFinal.x, obsFinal.z, radius, bounds);
  return { x: clamped.x, z: clamped.z, stepY: ry, blocked };
}

export function stepMovement(
  state: MovementState,
  dt: number,
  moveSpeedScale: number,
  canTurn: boolean,
  faceAim: boolean,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  dodgeConfig: DodgeConfig = DEFAULT_DODGE_CONFIG,
  jumpConfig: JumpConfig = DEFAULT_JUMP_CONFIG,
  airDodgeConfig: AirDodgeConfig = DEFAULT_AIR_DODGE_CONFIG,
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
  voxelCollider?: VoxelColliderQuery,
  waterSampler?: WaterSamplerFn,
  bodyHeight = VOXEL_BODY_HEIGHT,
): MovementStepResult {
  const sampleGroundY = (x: number, z: number, refY: number): number =>
    groundHeightAt
      ? groundHeightAt(x, z, refY)
      : voxelCollider
        ? findVoxelGroundHeight(x, z, refY, state.radius, voxelCollider, 0.35)
        : getTerrainHeightAt(x, z, zones);
  const result: MovementStepResult = {
    justLanded: false,
    justEnteredWater: false,
    justExitedWater: false,
  };

  if (state.dodgeCooldownRemaining > 0) {
    state.dodgeCooldownRemaining = Math.max(0, state.dodgeCooldownRemaining - dt);
  }
  if (state.landTimer > 0) {
    state.landTimer = Math.max(0, state.landTimer - dt);
  }
  if (state.dashRecoveryTimer > 0) {
    state.dashRecoveryTimer = Math.max(0, state.dashRecoveryTimer - dt);
  }

  const prevX = state.x;
  const prevZ = state.z;
  const wState = state.water;
  const wasInWater = wState.inWater;
  const wasSwimming = wState.isSwimming;
  wState.justEnteredWater = false;
  wState.justExitedWater = false;
  wState.waterEntryImpactSpeed = 0;

  // Recompute aim yaw smoothly as player translates relative to center-screen 3D aim point
  refreshAimYaw(state);

  const waterSample = waterSampler ? waterSampler(state.x, state.z) : null;
  state.groundY = sampleGroundY(state.x, state.z, state.y);

  if (waterSample && waterSample.hasWater && state.y >= waterSample.bedY - 2.0) {
    const columnDepth = Math.max(0, waterSample.surfaceY - state.groundY);
    const submersion = Math.max(0, waterSample.surfaceY - state.y);
    wState.waterType = waterSample.waterType;
    wState.waterSurfaceY = waterSample.surfaceY;
    wState.bedY = waterSample.bedY;
    wState.waterDepth = columnDepth;
    wState.submersionDepth = submersion;
    wState.salinity = waterSample.salinity;
    wState.turbidity = waterSample.turbidity;
    wState.currentX = waterSample.currentX;
    wState.currentY = waterSample.currentY;
    wState.currentZ = waterSample.currentZ;
    wState.currentSpeed = waterSample.currentSpeed;
    wState.turbulence = waterSample.turbulence;
    wState.isWaterfall = waterSample.isWaterfall;

    const chestInWater = submersion > 0.08 && columnDepth > 0.06;
    wState.inWater = chestInWater;

    const shouldStartSwim =
      columnDepth >= 1.16 &&
      (submersion >= 0.96 ||
        (wState.verticalInput < -0.1 && submersion >= 0.62) ||
        (!state.isGrounded && state.y <= waterSample.surfaceY - 0.82));
    const shouldKeepSwim =
      wasSwimming && columnDepth >= 0.98 && state.y <= waterSample.surfaceY - 0.35;

    wState.isSwimming = shouldStartSwim || shouldKeepSwim;
    wState.isWading = chestInWater && !wState.isSwimming;

    if (!wasInWater && chestInWater) {
      wState.justEnteredWater = true;
      result.justEnteredWater = true;
      wState.waterEntryImpactSpeed = Math.max(0, -state.vy);
      if (wState.isSwimming && state.vy < -1.5) {
        state.vy *= 0.32;
      }
    }
  } else {
    wState.inWater = false;
    wState.isWading = false;
    wState.isSwimming = false;
    wState.isDiving = false;
    wState.isUnderwater = false;
    wState.waterType = 'none';
    wState.waterDepth = 0;
    wState.submersionDepth = 0;
    wState.currentX = 0;
    wState.currentY = 0;
    wState.currentZ = 0;
    wState.currentSpeed = 0;
    wState.turbulence = 0;
    wState.isWaterfall = false;
    wState.bodyPitchRad = expDamp(wState.bodyPitchRad, 0, 12, dt);
    if (wasInWater) {
      wState.justExitedWater = true;
      result.justExitedWater = true;
    }
  }

  if (state.isDodging) {
    const dashDur = state.isAirDodging ? airDodgeConfig.duration : dodgeConfig.duration;
    const activeEnd = state.isAirDodging ? airDodgeConfig.activeEnd : dodgeConfig.activeEnd;
    const peakSpeed = state.isAirDodging
      ? airDodgeConfig.speed * airDodgeConfig.distanceScale
      : dodgeConfig.speed * dodgeConfig.distanceScale;

    state.dodgeElapsed += dt;
    if (state.dodgeElapsed >= dashDur) {
      const wasAir = state.isAirDodging;
      state.isDodging = false;
      state.isAirDodging = false;
      state.dodgeElapsed = 0;
      if (wasAir) {
        state.vx = state.dodgeDirX * airDodgeConfig.exitGlideSpeed;
        state.vz = state.dodgeDirZ * airDodgeConfig.exitGlideSpeed;
        state.vy = wState.isSwimming ? 0 : Math.min(state.vy, -0.8);
      } else {
        state.dashRecoveryTimer = 0.12;
        state.vx = state.dodgeDirX * 3.8;
        state.vz = state.dodgeDirZ * 3.8;
      }
      state.speed = Math.hypot(state.vx, state.vz);
    } else {
      let dashFactor = 0;
      if (state.dodgeElapsed <= activeEnd) {
        const t = state.dodgeElapsed / activeEnd;
        dashFactor = 1.12 - 0.24 * t * t;
      } else {
        const recT =
          (state.dodgeElapsed - activeEnd) / Math.max(0.01, dashDur - activeEnd);
        dashFactor = Math.max(0, 0.58 * (1 - recT));
      }

      const moveDist = peakSpeed * dashFactor * dt;
      if (voxelCollider) {
        const resolved = resolveHorizontalWorldStep(
          state.x,
          state.z,
          state.x + state.dodgeDirX * moveDist,
          state.z + state.dodgeDirZ * moveDist,
          state.y,
          state.radius,
          obstacles,
          bounds,
          voxelCollider,
          !state.isAirDodging || state.vy <= 2.2,
          waterSampler,
          bodyHeight,
        );
        state.x = resolved.x;
        state.z = resolved.z;
        if (resolved.stepY > state.y) {
          state.y = resolved.stepY;
        }
      } else {
        const substeps = Math.max(1, Math.ceil(moveDist / 0.22));
        const stepX = (state.dodgeDirX * moveDist) / substeps;
        const stepZ = (state.dodgeDirZ * moveDist) / substeps;

        let nextPos: Vec2 = { x: state.x, z: state.z };
        for (let s = 0; s < substeps; s++) {
          nextPos = resolveCircleObstacles(
            { x: nextPos.x + stepX, z: nextPos.z + stepZ },
            state.radius,
            obstacles,
            bounds,
          );
        }

        state.x = nextPos.x;
        state.z = nextPos.z;
      }

      state.vx = state.dodgeDirX * peakSpeed * dashFactor;
      state.vz = state.dodgeDirZ * peakSpeed * dashFactor;
      state.speed = Math.hypot(state.vx, state.vz);
      state.groundY = sampleGroundY(state.x, state.z, state.y);

      if (wState.isSwimming) {
        state.vy = 0;
        state.isGrounded = false;
        state.y = Math.max(state.groundY, state.y);
      } else if (state.isAirDodging) {
        if (state.dodgeElapsed <= activeEnd) {
          state.vy = 0;
        } else {
          state.vy -= jumpConfig.gravity * 0.45 * dt;
          state.y += state.vy * dt;
          state.groundY = sampleGroundY(state.x, state.z, Math.max(state.y, state.groundY));
        }
        if (state.y <= state.groundY) {
          state.y = state.groundY;
          state.vy = 0;
          state.isGrounded = true;
          state.isAirDodging = false;
          state.airDashUsedInJump = false;
          state.isDodging = false;
          state.dodgeElapsed = 0;
          state.landTimer = jumpConfig.landDuration;
          result.justLanded = true;
        }
      } else {
        if (state.y > state.groundY + 0.22) {
          state.isGrounded = false;
          state.isAirDodging = true;
          state.vy = -0.6;
        } else {
          state.y = state.groundY;
          state.vy = 0;
          state.isGrounded = true;
          state.airDashUsedInJump = false;
        }
      }
      state.visualY = state.y;
      return result;
    }
  }

  // === SWIMMING & 3D DIVING LOCOMOTION ===
  if (wState.isSwimming && waterSample) {
    state.isGrounded = false;
    state.isRooted = false;
    state.airDashUsedInJump = false;

    const inputLen = Math.hypot(state.moveInputX, state.moveInputZ);
    const hasMove = inputLen > 0.01 && moveSpeedScale > 0;
    const dirX = hasMove ? state.moveInputX / inputLen : 0;
    const dirZ = hasMove ? state.moveInputZ / inputLen : 0;

    const swimSpeed =
      state.maxMoveSpeed *
      0.84 *
      (wState.swimBoostHeld ? 1.45 : 1.0) *
      (wState.isUnderwater ? 0.96 : 1.0) *
      clamp(moveSpeedScale, 0.25, 1.25);

    const targetVx = (hasMove ? dirX * swimSpeed : 0) + waterSample.currentX * 0.78;
    const targetVz = (hasMove ? dirZ * swimSpeed : 0) + waterSample.currentZ * 0.78;
    const swimAccel = hasMove ? 9.5 : 4.2;
    const swimAlpha = 1 - Math.exp(-swimAccel * dt);
    state.vx += (targetVx - state.vx) * swimAlpha;
    state.vz += (targetVz - state.vz) * swimAlpha;
    if (!hasMove && waterSample.currentSpeed < 0.05 && Math.hypot(state.vx, state.vz) < 0.04) {
      state.vx = 0;
      state.vz = 0;
    }
    state.speed = Math.hypot(state.vx, state.vz);

    const resolved = resolveHorizontalWorldStep(
      state.x,
      state.z,
      state.x + state.vx * dt,
      state.z + state.vz * dt,
      state.y,
      state.radius,
      obstacles,
      bounds,
      voxelCollider,
      true,
      waterSampler,
      bodyHeight,
    );
    state.x = resolved.x;
    state.z = resolved.z;
    if (resolved.stepY > state.y) {
      state.y = resolved.stepY;
    }

    if (canTurn) {
      if (faceAim && state.aimYaw !== null) {
        state.yaw = dampAngle(state.yaw, state.aimYaw, 18, dt);
      } else if (hasMove) {
        const moveYaw = yawFromDelta(dirX, dirZ);
        state.yaw = dampAngle(state.yaw, moveYaw, 14, dt);
      }
    }

    const postWater = waterSampler ? waterSampler(state.x, state.z) : waterSample;
    state.groundY = sampleGroundY(state.x, state.z, state.y);
    const postDepth = postWater.hasWater ? Math.max(0, postWater.surfaceY - state.groundY) : 0;

    // Seamless shoreline exit: step smoothly onto sand/riverbank when entering shallow ground
    if ((!postWater.hasWater || postDepth < 1.02) && wState.verticalInput >= -0.05) {
      if (state.groundY >= state.y - 1.2 && state.groundY - state.y <= 1.25) {
        state.y = state.groundY;
        state.vy = 0;
        state.isGrounded = true;
        wState.isSwimming = false;
        wState.isDiving = false;
        wState.isUnderwater = false;
        wState.bodyPitchRad = 0;
        if (!postWater.hasWater) {
          wState.inWater = false;
          wState.isWading = false;
          wState.justExitedWater = true;
          result.justExitedWater = true;
        }
        state.visualY = expDamp(state.visualY, state.y, 18, dt);
        state.distanceTraveled += Math.hypot(state.x - prevX, state.z - prevZ);
        return result;
      }
    }

    const activeSurfaceY = postWater.hasWater ? postWater.surfaceY : waterSample.surfaceY;
    const surfaceFloatY = activeSurfaceY - 1.24;
    let targetVy = 0;

    if (wState.verticalInput < -0.05) {
      wState.isDiving = true;
      targetVy = -4.35 * (wState.swimBoostHeld ? 1.35 : 1.0) + postWater.currentY * 0.55;
    } else if (wState.verticalInput > 0.05) {
      wState.isDiving = state.y < surfaceFloatY - 0.18;
      targetVy = 4.65 * (wState.swimBoostHeld ? 1.3 : 1.0) + postWater.currentY * 0.35;
    } else {
      if (state.y >= surfaceFloatY - 0.35) {
        wState.isDiving = false;
        targetVy = (surfaceFloatY - state.y) * 5.2 + postWater.currentY * 0.45;
      } else {
        wState.isDiving = true;
        // Subtle natural positive buoyancy deep underwater + waterfall downdraft
        targetVy = 0.34 + postWater.currentY * 0.65;
      }
    }

    const vyAlpha = 1 - Math.exp(-8.5 * dt);
    state.vy += (targetVy - state.vy) * vyAlpha;
    let nextY = state.y + state.vy * dt;

    // Headroom ceiling check underwater (bridges/caves)
    if (voxelCollider && state.vy > 0) {
      const headIy = Math.floor(nextY + bodyHeight - 0.02);
      const minIx = Math.floor(state.x - state.radius);
      const maxIx = Math.floor(state.x + state.radius);
      const minIz = Math.floor(state.z - state.radius);
      const maxIz = Math.floor(state.z + state.radius);
      for (let iz = minIz; iz <= maxIz; iz++) {
        for (let ix = minIx; ix <= maxIx; ix++) {
          if (!overlapsVoxelFootprint(state.x, state.z, state.radius, ix, iz)) continue;
          if (voxelCollider.isSolidVoxel(ix, headIy, iz)) {
            nextY = Math.min(nextY, headIy - bodyHeight - 0.002);
            state.vy = 0;
          }
        }
      }
    }

    if (nextY <= state.groundY) {
      nextY = state.groundY;
      if (state.vy < 0) state.vy = 0;
    }
    if (nextY > surfaceFloatY + 0.14 && wState.verticalInput >= 0) {
      nextY = surfaceFloatY + 0.14;
      if (state.vy > 0) state.vy = 0;
    }

    state.y = nextY;
    state.visualY = expDamp(state.visualY, state.y, 18, dt);

    wState.waterSurfaceY = activeSurfaceY;
    wState.bedY = postWater.bedY;
    wState.waterDepth = postDepth;
    wState.submersionDepth = Math.max(0, activeSurfaceY - state.y);
    wState.isUnderwater = activeSurfaceY - (state.y + 1.48) > 0.04;
    if (wState.isUnderwater) {
      wState.isDiving = true;
    }

    const targetPitch =
      wState.verticalInput < -0.05
        ? 0.34
        : wState.verticalInput > 0.05 && wState.isUnderwater
          ? -0.26
          : wState.isUnderwater
            ? 0.06
            : 0;
    wState.bodyPitchRad = expDamp(wState.bodyPitchRad, targetPitch, 10, dt);

    state.distanceTraveled += Math.hypot(state.x - prevX, state.z - prevZ);
    return result;
  }

  wState.isDiving = false;
  wState.isUnderwater = Boolean(
    waterSample &&
      waterSample.hasWater &&
      state.y >= waterSample.bedY - 2.0 &&
      waterSample.surfaceY - (state.y + 1.48) > 0.04,
  );
  wState.bodyPitchRad = expDamp(wState.bodyPitchRad, 0, 12, dt);

  // Horizontal locomotion (WASD is strictly independent of center aim)
  const wadeDrag = wState.isWading
    ? 1 - clamp(wState.submersionDepth / 1.15, 0, 1) * 0.24
    : 1.0;
  const effectiveSpeedScale =
    (!state.isGrounded && moveSpeedScale > 0
      ? moveSpeedScale * jumpConfig.airControlScale
      : moveSpeedScale) * wadeDrag;

  if (state.isRooted || effectiveSpeedScale <= 0) {
    const bleed = Math.exp(-22 * dt);
    state.vx *= bleed;
    state.vz *= bleed;
    state.speed = Math.hypot(state.vx, state.vz);
    if (state.speed < 0.05) {
      state.vx = 0;
      state.vz = 0;
      state.speed = 0;
    }
  } else {
    const inputLen = Math.hypot(state.moveInputX, state.moveInputZ);
    const currentPushX = wState.isWading && waterSample ? waterSample.currentX * 0.34 : 0;
    const currentPushZ = wState.isWading && waterSample ? waterSample.currentZ * 0.34 : 0;

    if (inputLen > 0.01) {
      const dirX = state.moveInputX / inputLen;
      const dirZ = state.moveInputZ / inputLen;

      const targetSpeed = state.maxMoveSpeed * effectiveSpeedScale;
      const targetVx = dirX * targetSpeed + currentPushX;
      const targetVz = dirZ * targetSpeed + currentPushZ;

      const accelRate = state.isGrounded ? 18 : 10;
      const accelAlpha = 1 - Math.exp(-accelRate * dt);
      state.vx += (targetVx - state.vx) * accelAlpha;
      state.vz += (targetVz - state.vz) * accelAlpha;
      state.speed = Math.hypot(state.vx, state.vz);

      const resolved = resolveHorizontalWorldStep(
        state.x,
        state.z,
        state.x + state.vx * dt,
        state.z + state.vz * dt,
        state.y,
        state.radius,
        obstacles,
        bounds,
        voxelCollider,
        state.isGrounded || state.vy <= 2.2,
        waterSampler,
        bodyHeight,
      );
      state.x = resolved.x;
      state.z = resolved.z;
      if (resolved.stepY > state.y) {
        state.y = resolved.stepY;
        if (!state.isGrounded && state.vy < 0) {
          state.vy = 0;
          state.isGrounded = true;
        }
      }
    } else if (Math.hypot(currentPushX, currentPushZ) > 0.08 && wState.isWading) {
      const accelAlpha = 1 - Math.exp(-6 * dt);
      state.vx += (currentPushX - state.vx) * accelAlpha;
      state.vz += (currentPushZ - state.vz) * accelAlpha;
      state.speed = Math.hypot(state.vx, state.vz);
      const resolved = resolveHorizontalWorldStep(
        state.x,
        state.z,
        state.x + state.vx * dt,
        state.z + state.vz * dt,
        state.y,
        state.radius,
        obstacles,
        bounds,
        voxelCollider,
        true,
        waterSampler,
        bodyHeight,
      );
      state.x = resolved.x;
      state.z = resolved.z;
    } else {
      const bleed = Math.exp((state.isGrounded ? -20 : -8) * dt);
      state.vx *= bleed;
      state.vz *= bleed;
      state.speed = Math.hypot(state.vx, state.vz);
      if (state.speed < 0.05) {
        state.vx = 0;
        state.vz = 0;
        state.speed = 0;
      } else if (state.dashRecoveryTimer > 0) {
        const resolved = resolveHorizontalWorldStep(
          state.x,
          state.z,
          state.x + state.vx * dt,
          state.z + state.vz * dt,
          state.y,
          state.radius,
          obstacles,
          bounds,
          voxelCollider,
          state.isGrounded || state.vy <= 2.2,
          waterSampler,
          bodyHeight,
        );
        state.x = resolved.x;
        state.z = resolved.z;
        if (resolved.stepY > state.y) {
          state.y = resolved.stepY;
        }
      }
    }
  }

  // Orientation rule
  if (canTurn) {
    if (faceAim && state.aimYaw !== null) {
      state.yaw = dampAngle(state.yaw, state.aimYaw, 22, dt);
    } else if (Math.hypot(state.moveInputX, state.moveInputZ) > 0.01) {
      const moveYaw = yawFromDelta(state.moveInputX, state.moveInputZ);
      state.yaw = dampAngle(state.yaw, moveYaw, 18, dt);
    }
  }

  // Vertical jump / gravity / terrain collision resolution
  state.groundY = sampleGroundY(state.x, state.z, state.y);

  if (!state.isGrounded) {
    state.vy -= jumpConfig.gravity * dt;
    let nextY = state.y + state.vy * dt;

    if (voxelCollider && state.vy > 0) {
      const headIy = Math.floor(nextY + bodyHeight - 0.02);
      const minIx = Math.floor(state.x - state.radius);
      const maxIx = Math.floor(state.x + state.radius);
      const minIz = Math.floor(state.z - state.radius);
      const maxIz = Math.floor(state.z + state.radius);
      let hitCeiling = false;
      for (let iz = minIz; iz <= maxIz && !hitCeiling; iz++) {
        for (let ix = minIx; ix <= maxIx && !hitCeiling; ix++) {
          if (!overlapsVoxelFootprint(state.x, state.z, state.radius, ix, iz)) continue;
          if (voxelCollider.isSolidVoxel(ix, headIy, iz)) {
            hitCeiling = true;
            nextY = Math.min(nextY, headIy - bodyHeight - 0.002);
            state.vy = 0;
          }
        }
      }
    }

    const landingGroundY = sampleGroundY(state.x, state.z, Math.max(state.y, nextY));
    state.groundY = landingGroundY;

    if (nextY <= state.groundY && state.vy <= 0) {
      state.y = state.groundY;
      state.vy = 0;
      state.isGrounded = true;
      state.isAirDodging = false;
      state.airDashUsedInJump = false;
      state.landTimer = jumpConfig.landDuration;
      result.justLanded = true;
    } else {
      state.y = nextY;
    }
  } else {
    state.airDashUsedInJump = false;
    if (state.y > state.groundY + 0.16) {
      state.isGrounded = false;
      state.vy = 0;
    } else {
      state.y = state.groundY;
      state.vy = 0;
    }
  }

  if (state.isGrounded && voxelCollider) {
    if (state.visualY < state.y) {
      state.visualY = expDamp(state.visualY, state.y, 26, dt);
      if (state.y - state.visualY < 0.01) state.visualY = state.y;
    } else {
      state.visualY = state.y;
    }
  } else {
    state.visualY = state.y;
  }

  if (state.isGrounded) {
    state.distanceTraveled += Math.hypot(state.x - prevX, state.z - prevZ);
  }

  return result;
}
