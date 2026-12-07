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
import {
  findVoxelGroundHeight,
  probeVoxelBodyCollision,
  pushOutBlockingVoxels,
} from '../world/worldCharacterPhysics';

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
}

export interface MovementStepResult {
  justLanded: boolean;
}

export function createMovementState(
  spawn: Vec2,
  yaw: number,
  radius: number,
  zones: readonly TerrainZone[],
  voxelCollider?: VoxelColliderQuery,
): MovementState {
  const groundY = voxelCollider
    ? findVoxelGroundHeight(
        spawn.x,
        spawn.z,
        Math.round(voxelCollider.getSurfaceElevationAt(spawn.x, spawn.z)) + 1,
        radius,
        voxelCollider,
        2.5,
      )
    : getTerrainHeightAt(spawn.x, spawn.z, zones);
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
  };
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
  if (!state.isGrounded || state.isDodging) {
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
const VOXEL_MIN_WALKABLE_Y = -1.2;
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
      VOXEL_BODY_HEIGHT,
      VOXEL_STEP_HEIGHT,
      allowStepUp,
      voxelCollider,
      VOXEL_MIN_WALKABLE_Y,
      curGround,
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
          VOXEL_BODY_HEIGHT,
          VOXEL_STEP_HEIGHT,
          allowStepUp,
          voxelCollider,
          VOXEL_MIN_WALKABLE_Y,
          curGround,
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
          VOXEL_BODY_HEIGHT,
          VOXEL_STEP_HEIGHT,
          allowStepUp,
          voxelCollider,
          VOXEL_MIN_WALKABLE_Y,
          curGround,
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

  const pushed = pushOutBlockingVoxels(rx, rz, ry, radius, VOXEL_BODY_HEIGHT, voxelCollider);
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
): MovementStepResult {
  const sampleGroundY = (x: number, z: number, refY: number): number =>
    groundHeightAt
      ? groundHeightAt(x, z, refY)
      : voxelCollider
        ? findVoxelGroundHeight(x, z, refY, state.radius, voxelCollider, 0.35)
        : getTerrainHeightAt(x, z, zones);
  const result: MovementStepResult = { justLanded: false };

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

  // Recompute aim yaw smoothly as player translates relative to center-screen 3D aim point
  refreshAimYaw(state);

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
        // Carry responsive aerial horizontal glide into natural gravity descent
        state.vx = state.dodgeDirX * airDodgeConfig.exitGlideSpeed;
        state.vz = state.dodgeDirZ * airDodgeConfig.exitGlideSpeed;
        state.vy = Math.min(state.vy, -0.8);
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

      if (state.isAirDodging) {
        if (state.dodgeElapsed <= activeEnd) {
          // Suspend vertical drop during active air-dash burst for crisp horizontal traversal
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
          // Ground dash stepped off a high ledge: continue smoothly into air state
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

  // Horizontal locomotion (WASD is strictly independent of center aim)
  const effectiveSpeedScale =
    !state.isGrounded && moveSpeedScale > 0
      ? moveSpeedScale * jumpConfig.airControlScale
      : moveSpeedScale;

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
    if (inputLen > 0.01) {
      const dirX = state.moveInputX / inputLen;
      const dirZ = state.moveInputZ / inputLen;

      const targetSpeed = state.maxMoveSpeed * effectiveSpeedScale;
      const targetVx = dirX * targetSpeed;
      const targetVz = dirZ * targetSpeed;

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
        // Carry crisp residual deceleration slide during dash recovery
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
        );
        state.x = resolved.x;
        state.z = resolved.z;
        if (resolved.stepY > state.y) {
          state.y = resolved.stepY;
        }
      }
    }
  }

  // Orientation rule:
  // - Combat attack/defense (`faceAim`): align toward center-screen 3D aim orientation.
  // - Free movement (`!faceAim`): align smoothly along actual WASD movement direction.
  // - Idle (`!faceAim` & no move input): remain stationary; camera 360 orbit never spins hero.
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
      const headIy = Math.floor(nextY + VOXEL_BODY_HEIGHT - 0.02);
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
            nextY = Math.min(nextY, headIy - VOXEL_BODY_HEIGHT - 0.002);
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
    // Walk onto sunken basin or off terrace smoothly: follow terrain if small step, fall if drop is steep
    if (state.y > state.groundY + 0.16) {
      state.isGrounded = false;
      state.vy = 0;
    } else {
      state.y = state.groundY;
      state.vy = 0;
    }
  }

  // Smooth visual step-up damping on 1m voxel stairs while keeping Arena ramps exact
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
