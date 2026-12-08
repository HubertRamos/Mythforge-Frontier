import {
  cameraInputToWorldDir,
  clamp,
  dampAngle,
  expDamp,
  FIXED_SIM_DT,
  yawFromDelta,
} from '../core/math';
import { VoxelColliderQuery } from './chunkSystem';
import { MIN_WORLD_Y, WORLD_HALF_SIZE } from './worldConfig';

export type WorldCharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'land'
  | 'swimIdle'
  | 'swim'
  | 'diveIdle'
  | 'dive';

export interface WorldCharacterInput {
  forward: number;
  right: number;
  sprint: boolean;
  jumpPressed: boolean;
  camForwardX: number;
  camForwardZ: number;
}

export interface WorldCharacterConfig {
  walkSpeed: number;
  runSpeed: number;
  jumpVelocity: number;
  gravity: number;
  maxFallSpeed: number;
  groundAccel: number;
  airAccel: number;
  turnLambda: number;
  landDuration: number;
  minWalkableY: number;
  worldHalfBound: number;
}

export const DEFAULT_WORLD_CHARACTER_CONFIG: WorldCharacterConfig = {
  walkSpeed: 5.4,
  runSpeed: 9.6,
  jumpVelocity: 9.2,
  gravity: 22.5,
  maxFallSpeed: 38.0,
  groundAccel: 22.0,
  airAccel: 10.5,
  turnLambda: 16.0,
  landDuration: 0.14,
  minWalkableY: MIN_WORLD_Y + 1,
  worldHalfBound: WORLD_HALF_SIZE - 8,
};

export interface WorldCharacterState {
  x: number;
  y: number;
  z: number;
  visualY: number;
  groundY: number;
  vx: number;
  vy: number;
  vz: number;
  horizontalSpeed: number;
  yaw: number;
  isGrounded: boolean;
  isRunning: boolean;
  animState: WorldCharacterAnimState;
  landTimer: number;
  airTime: number;
  distanceTraveled: number;
  radius: number;
  height: number;
  stepHeight: number;
  moveInputX: number;
  moveInputZ: number;
}

function overlapsVoxelColumn(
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

/**
 * Finds the highest walkable solid voxel top surface (`iy + 1`) under the character's circular footprint
 * below `feetY + maxSearchUp`. Never snaps onto overhanging ceilings above `feetY + maxSearchUp`.
 */
export function findVoxelGroundHeight(
  x: number,
  z: number,
  feetY: number,
  radius: number,
  collider: VoxelColliderQuery,
  maxSearchUp = 0.35,
): number {
  const footR = radius * 0.9;
  const minIx = Math.floor(x - footR);
  const maxIx = Math.floor(x + footR);
  const minIz = Math.floor(z - footR);
  const maxIz = Math.floor(z + footR);

  const startIy = Math.floor(feetY + maxSearchUp);
  const stopIy = Math.max(MIN_WORLD_Y - 12, Math.floor(feetY - 48));

  let bestGroundY = -Infinity;

  for (let iz = minIz; iz <= maxIz; iz++) {
    for (let ix = minIx; ix <= maxIx; ix++) {
      if (!overlapsVoxelColumn(x, z, footR, ix, iz)) continue;

      for (let iy = startIy; iy >= stopIy; iy--) {
        if (collider.isSolidVoxel(ix, iy, iz)) {
          const topY = iy + 1;
          if (topY > bestGroundY) {
            bestGroundY = topY;
          }
          break;
        }
      }
    }
  }

  if (bestGroundY === -Infinity) {
    const surfY = Math.round(collider.getSurfaceElevationAt(x, z)) + 1;
    if (feetY < surfY - 1) {
      const deepStopIy = MIN_WORLD_Y - 4;
      for (let iz = minIz; iz <= maxIz; iz++) {
        for (let ix = minIx; ix <= maxIx; ix++) {
          if (!overlapsVoxelColumn(x, z, footR, ix, iz)) continue;
          for (let iy = stopIy - 1; iy >= deepStopIy; iy--) {
            if (collider.isSolidVoxel(ix, iy, iz)) {
              const topY = iy + 1;
              if (topY > bestGroundY) {
                bestGroundY = topY;
              }
              break;
            }
          }
        }
      }
    }
    if (bestGroundY === -Infinity) {
      return surfY;
    }
  }
  return bestGroundY;
}

export interface VoxelCollisionProbeResult {
  blocked: boolean;
  stepY: number;
}

export function probeVoxelBodyCollision(
  nx: number,
  nz: number,
  curY: number,
  radius: number,
  height: number,
  stepHeight: number,
  allowStepUp: boolean,
  collider: VoxelColliderQuery,
  minWalkableY: number,
  curGroundY: number,
  allowDeepWaterDescent = false,
): VoxelCollisionProbeResult {
  return probeBodyCollisionAt(
    nx,
    nz,
    curY,
    radius,
    height,
    stepHeight,
    allowStepUp,
    collider,
    minWalkableY,
    curGroundY,
    allowDeepWaterDescent,
  );
}

function probeBodyCollisionAt(
  nx: number,
  nz: number,
  curY: number,
  radius: number,
  height: number,
  stepHeight: number,
  allowStepUp: boolean,
  collider: VoxelColliderQuery,
  minWalkableY: number,
  curGroundY: number,
  allowDeepWaterDescent = false,
): VoxelCollisionProbeResult {
  const minIx = Math.floor(nx - radius);
  const maxIx = Math.floor(nx + radius);
  const minIz = Math.floor(nz - radius);
  const maxIz = Math.floor(nz + radius);

  const minIy = Math.floor(curY + 0.02);
  const maxIy = Math.floor(curY + height - 0.04);

  let stepTargetY = curY;

  for (let iz = minIz; iz <= maxIz; iz++) {
    for (let ix = minIx; ix <= maxIx; ix++) {
      if (!overlapsVoxelColumn(nx, nz, radius, ix, iz)) continue;

      for (let iy = minIy; iy <= maxIy; iy++) {
        if (!collider.isSolidVoxel(ix, iy, iz)) continue;
        const topY = iy + 1;
        if (allowStepUp && topY <= curY + stepHeight + 0.02) {
          if (topY > stepTargetY) {
            stepTargetY = topY;
          }
        } else {
          return { blocked: true, stepY: curY };
        }
      }
    }
  }

  // If stepping onto a higher voxel ledge, verify headroom clearance above `stepTargetY`
  if (stepTargetY > curY + 0.001) {
    const headMinIy = Math.floor(stepTargetY + 0.04);
    const headMaxIy = Math.floor(stepTargetY + height - 0.04);
    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        if (!overlapsVoxelColumn(nx, nz, radius, ix, iz)) continue;
        for (let iy = headMinIy; iy <= headMaxIy; iy++) {
          if (collider.isSolidVoxel(ix, iy, iz)) {
            return { blocked: true, stepY: curY };
          }
        }
      }
    }
  }

  // Keep non-swimming explorer safely near dry drops unless navigable water is present at destination
  if (!allowDeepWaterDescent) {
    const destGroundY = findVoxelGroundHeight(nx, nz, stepTargetY, radius, collider, 0.35);
    if (destGroundY < minWalkableY && destGroundY < curGroundY - 0.1) {
      return { blocked: true, stepY: curY };
    }
  }

  return { blocked: false, stepY: stepTargetY };
}

export function pushOutBlockingVoxels(
  x: number,
  z: number,
  y: number,
  radius: number,
  height: number,
  collider: VoxelColliderQuery,
): { x: number; z: number } {
  let rx = x;
  let rz = z;
  const minIy = Math.floor(y + 0.05);
  const maxIy = Math.floor(y + height - 0.05);

  for (let pass = 0; pass < 2; pass++) {
    const minIx = Math.floor(rx - radius);
    const maxIx = Math.floor(rx + radius);
    const minIz = Math.floor(rz - radius);
    const maxIz = Math.floor(rz + radius);

    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        let solidColumn = false;
        for (let iy = minIy; iy <= maxIy; iy++) {
          if (collider.isSolidVoxel(ix, iy, iz)) {
            solidColumn = true;
            break;
          }
        }
        if (!solidColumn) continue;

        const closestX = clamp(rx, ix, ix + 1);
        const closestZ = clamp(rz, iz, iz + 1);
        const dx = rx - closestX;
        const dz = rz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = (radius - dist) / dist;
            rx += dx * push;
            rz += dz * push;
          } else {
            const leftPen = rx - ix;
            const rightPen = ix + 1 - rx;
            const topPen = rz - iz;
            const bottomPen = iz + 1 - rz;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) rx = ix - radius;
            else if (minPen === rightPen) rx = ix + 1 + radius;
            else if (minPen === topPen) rz = iz - radius;
            else rz = iz + 1 + radius;
          }
        }
      }
    }
  }

  return { x: rx, z: rz };
}

export function createWorldCharacterState(
  spawnX: number,
  spawnZ: number,
  collider: VoxelColliderQuery,
  initialYaw = 0,
  spawnY?: number,
): WorldCharacterState {
  const radius = 0.36;
  const approxSurface =
    spawnY ?? Math.round(collider.getSurfaceElevationAt(spawnX, spawnZ)) + 1;
  const groundY = findVoxelGroundHeight(spawnX, spawnZ, approxSurface, radius, collider, 2.5);

  return {
    x: spawnX,
    y: groundY,
    z: spawnZ,
    visualY: groundY,
    groundY,
    vx: 0,
    vy: 0,
    vz: 0,
    horizontalSpeed: 0,
    yaw: initialYaw,
    isGrounded: true,
    isRunning: false,
    animState: 'idle',
    landTimer: 0,
    airTime: 0,
    distanceTraveled: 0,
    radius,
    height: 1.85,
    stepHeight: 1.15,
    moveInputX: 0,
    moveInputZ: 0,
  };
}

/**
 * Single deterministic fixed-dt substep for character locomotion, jump, gravity,
 * 1m voxel step climbing, and steep-wall sliding collision.
 */
export function stepWorldCharacterSubstep(
  state: WorldCharacterState,
  input: WorldCharacterInput,
  dt: number,
  collider: VoxelColliderQuery,
  config: WorldCharacterConfig = DEFAULT_WORLD_CHARACTER_CONFIG,
): void {
  if (state.landTimer > 0) {
    state.landTimer = Math.max(0, state.landTimer - dt);
  }

  const moveDir = cameraInputToWorldDir(
    input.forward,
    input.right,
    input.camForwardX,
    input.camForwardZ,
  );
  state.moveInputX = moveDir.x;
  state.moveInputZ = moveDir.z;

  const hasMoveInput = Math.hypot(moveDir.x, moveDir.z) > 0.01;
  state.isRunning = hasMoveInput && input.sprint;

  const targetSpeed = hasMoveInput
    ? state.isRunning
      ? config.runSpeed
      : config.walkSpeed
    : 0;
  const targetVx = moveDir.x * targetSpeed;
  const targetVz = moveDir.z * targetSpeed;

  const accelRate = hasMoveInput
    ? state.isGrounded
      ? config.groundAccel
      : config.airAccel
    : state.isGrounded
      ? 24.0
      : 4.5;
  const alpha = 1 - Math.exp(-accelRate * dt);
  state.vx += (targetVx - state.vx) * alpha;
  state.vz += (targetVz - state.vz) * alpha;

  if (!hasMoveInput && Math.hypot(state.vx, state.vz) < 0.04) {
    state.vx = 0;
    state.vz = 0;
  }

  // Smooth facing rotation toward movement direction
  if (hasMoveInput) {
    const targetYaw = yawFromDelta(moveDir.x, moveDir.z);
    state.yaw = dampAngle(state.yaw, targetYaw, config.turnLambda, dt);
  }

  // Jump trigger (strictly while grounded)
  if (input.jumpPressed && state.isGrounded) {
    state.isGrounded = false;
    state.vy = config.jumpVelocity;
    state.landTimer = 0;
    state.airTime = 0;
  }

  const prevX = state.x;
  const prevZ = state.z;

  // Sub-step horizontal motion with independent X / Z sliding + voxel 1m step-up
  const moveDx = state.vx * dt;
  const moveDz = state.vz * dt;
  const moveDist = Math.hypot(moveDx, moveDz);

  if (moveDist > 1e-6) {
    const substeps = Math.max(1, Math.ceil(moveDist / 0.14));
    const stepDx = moveDx / substeps;
    const stepDz = moveDz / substeps;

    for (let s = 0; s < substeps; s++) {
      const allowStep = state.isGrounded || state.vy <= 2.2;
      const curGround = findVoxelGroundHeight(
        state.x,
        state.z,
        state.y,
        state.radius,
        collider,
        0.35,
      );

      const candX = clamp(state.x + stepDx, -config.worldHalfBound, config.worldHalfBound);
      const candZ = clamp(state.z + stepDz, -config.worldHalfBound, config.worldHalfBound);

      const combined = probeBodyCollisionAt(
        candX,
        candZ,
        state.y,
        state.radius,
        state.height,
        state.stepHeight,
        allowStep,
        collider,
        config.minWalkableY,
        curGround,
      );

      if (!combined.blocked) {
        state.x = candX;
        state.z = candZ;
        if (combined.stepY > state.y) {
          state.y = combined.stepY;
          if (!state.isGrounded && state.vy < 0) {
            state.vy = 0;
            state.isGrounded = true;
          }
        }
      } else {
        // Resolve X axis independently for smooth wall sliding
        if (Math.abs(stepDx) > 1e-6) {
          const probeX = probeBodyCollisionAt(
            candX,
            state.z,
            state.y,
            state.radius,
            state.height,
            state.stepHeight,
            allowStep,
            collider,
            config.minWalkableY,
            curGround,
          );
          if (!probeX.blocked) {
            state.x = candX;
            if (probeX.stepY > state.y) {
              state.y = probeX.stepY;
            }
          } else {
            state.vx = 0;
          }
        }

        // Resolve Z axis independently for smooth wall sliding
        if (Math.abs(stepDz) > 1e-6) {
          const probeZ = probeBodyCollisionAt(
            state.x,
            candZ,
            state.y,
            state.radius,
            state.height,
            state.stepHeight,
            allowStep,
            collider,
            config.minWalkableY,
            curGround,
          );
          if (!probeZ.blocked) {
            state.z = candZ;
            if (probeZ.stepY > state.y) {
              state.y = probeZ.stepY;
            }
          } else {
            state.vz = 0;
          }
        }
      }
    }
  }

  // Final safety push-out in case world edits or steep corners clip character cylinder
  const pushed = pushOutBlockingVoxels(
    state.x,
    state.z,
    state.y,
    state.radius,
    state.height,
    collider,
  );
  state.x = clamp(pushed.x, -config.worldHalfBound, config.worldHalfBound);
  state.z = clamp(pushed.z, -config.worldHalfBound, config.worldHalfBound);

  // Vertical physics: gravity, ceiling check, ground snap & landing
  state.groundY = findVoxelGroundHeight(
    state.x,
    state.z,
    state.y,
    state.radius,
    collider,
    0.35,
  );

  if (!state.isGrounded) {
    state.airTime += dt;
    state.vy = Math.max(-config.maxFallSpeed, state.vy - config.gravity * dt);
    let nextY = state.y + state.vy * dt;

    // Ceiling collision when rising
    if (state.vy > 0) {
      const headIy = Math.floor(nextY + state.height - 0.02);
      const minIx = Math.floor(state.x - state.radius);
      const maxIx = Math.floor(state.x + state.radius);
      const minIz = Math.floor(state.z - state.radius);
      const maxIz = Math.floor(state.z + state.radius);
      let hitCeiling = false;
      for (let iz = minIz; iz <= maxIz && !hitCeiling; iz++) {
        for (let ix = minIx; ix <= maxIx && !hitCeiling; ix++) {
          if (!overlapsVoxelColumn(state.x, state.z, state.radius, ix, iz)) continue;
          if (collider.isSolidVoxel(ix, headIy, iz)) {
            hitCeiling = true;
            nextY = Math.min(nextY, headIy - state.height - 0.002);
            state.vy = 0;
          }
        }
      }
    }

    // Ground landing with anti-tunneling sweep check
    const landingGroundY = findVoxelGroundHeight(
      state.x,
      state.z,
      Math.max(state.y, nextY),
      state.radius,
      collider,
      0.35,
    );
    state.groundY = landingGroundY;

    if (nextY <= landingGroundY && state.vy <= 0) {
      const hadSignificantFall = state.airTime > 0.14 || state.vy < -3.8;
      state.y = landingGroundY;
      state.vy = 0;
      state.isGrounded = true;
      state.airTime = 0;
      if (hadSignificantFall) {
        state.landTimer = config.landDuration;
      }
    } else {
      state.y = nextY;
    }
  } else {
    state.airTime = 0;
    if (state.y > state.groundY + 0.06) {
      // Stepped off a ledge or hillside drop: smoothly enter free-fall
      state.isGrounded = false;
      state.vy = -0.25;
    } else {
      state.y = state.groundY;
      state.vy = 0;
    }
  }

  // Smooth visual Y damping on 1m stair step-ups while keeping fall/ground crisp
  if (state.isGrounded) {
    if (state.visualY < state.y) {
      state.visualY = expDamp(state.visualY, state.y, 26, dt);
      if (state.y - state.visualY < 0.01) state.visualY = state.y;
    } else {
      state.visualY = state.y;
    }
  } else {
    state.visualY = state.y;
  }

  const movedHoriz = Math.hypot(state.x - prevX, state.z - prevZ);
  if (state.isGrounded) {
    state.distanceTraveled += movedHoriz;
  }
  state.horizontalSpeed = Math.hypot(state.vx, state.vz);

  // Derive locomotion animation state cleanly
  if (!state.isGrounded) {
    state.animState = state.vy >= -0.4 ? 'jump' : 'fall';
  } else if (state.landTimer > 0 && state.horizontalSpeed < 2.4) {
    state.animState = 'land';
  } else if (state.horizontalSpeed > 0.45) {
    state.animState = state.isRunning ? 'run' : 'walk';
  } else {
    state.animState = 'idle';
  }
}

/**
 * Advances character physics via fixed 60Hz substeps so jump apex, gravity,
 * and voxel collisions behave identically on both 144Hz GPU and 3 FPS software WebGL.
 */
export function stepWorldCharacterFixed(
  state: WorldCharacterState,
  input: WorldCharacterInput,
  frameDt: number,
  accumulator: number,
  collider: VoxelColliderQuery,
  config: WorldCharacterConfig = DEFAULT_WORLD_CHARACTER_CONFIG,
): { accumulator: number; steps: number } {
  const safeDt = clamp(Number.isFinite(frameDt) ? frameDt : FIXED_SIM_DT, 0, 0.16);
  let acc = accumulator + safeDt;
  let steps = 0;
  let jumpQueued = input.jumpPressed;
  const maxSubsteps = 10;

  while (acc >= FIXED_SIM_DT && steps < maxSubsteps) {
    stepWorldCharacterSubstep(
      state,
      {
        ...input,
        jumpPressed: jumpQueued,
      },
      FIXED_SIM_DT,
      collider,
      config,
    );
    jumpQueued = false;
    acc -= FIXED_SIM_DT;
    steps++;
  }

  // Ensure jump on single-frame slow vsync still executes promptly
  if (steps === 0 && jumpQueued && state.isGrounded) {
    stepWorldCharacterSubstep(state, input, FIXED_SIM_DT * 0.5, collider, config);
    steps = 1;
  }

  if (steps === maxSubsteps && acc > FIXED_SIM_DT) {
    acc = FIXED_SIM_DT * 0.5;
  }

  return { accumulator: acc, steps };
}
