import {
  dampAngle,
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
): MovementState {
  const groundY = getTerrainHeightAt(spawn.x, spawn.z, zones);
  const initDirX = Math.sin(yaw);
  const initDirZ = Math.cos(yaw);
  return {
    x: spawn.x,
    y: groundY,
    z: spawn.z,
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
): MovementStepResult {
  const sampleGroundY = (x: number, z: number, refY: number): number =>
    groundHeightAt ? groundHeightAt(x, z, refY) : getTerrainHeightAt(x, z, zones);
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

      const resolved = resolveCircleObstacles(
        { x: state.x + state.vx * dt, z: state.z + state.vz * dt },
        state.radius,
        obstacles,
        bounds,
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
        // Carry crisp residual deceleration slide during dash recovery
        const resolved = resolveCircleObstacles(
          { x: state.x + state.vx * dt, z: state.z + state.vz * dt },
          state.radius,
          obstacles,
          bounds,
        );
        state.x = resolved.x;
        state.z = resolved.z;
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
    state.y += state.vy * dt;
    if (state.y <= state.groundY) {
      state.y = state.groundY;
      state.vy = 0;
      state.isGrounded = true;
      state.isAirDodging = false;
      state.airDashUsedInJump = false;
      state.landTimer = jumpConfig.landDuration;
      result.justLanded = true;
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

  if (state.isGrounded) {
    state.distanceTraveled += Math.hypot(state.x - prevX, state.z - prevZ);
  }

  return result;
}
