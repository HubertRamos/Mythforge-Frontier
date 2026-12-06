import { ArenaBounds, ObstacleShape, TerrainZone, Vec2 } from './types';

export const TWO_PI = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function normalizeAngle(angle: number): number {
  let a = angle % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return a;
}

export function angleDiff(current: number, target: number): number {
  return normalizeAngle(target - current);
}

export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = angleDiff(current, target);
  return normalizeAngle(current + diff * (1 - Math.exp(-lambda * dt)));
}

export function distanceSq2D(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function distance2D(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function yawFromDelta(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function forwardFromYaw(yaw: number): Vec2 {
  return {
    x: Math.sin(yaw),
    z: Math.cos(yaw),
  };
}

export function cameraInputToWorldDir(
  forwardInput: number,
  rightInput: number,
  camForwardX: number,
  camForwardZ: number,
): Vec2 {
  if (forwardInput === 0 && rightInput === 0) {
    return { x: 0, z: 0 };
  }

  const fLen = Math.hypot(camForwardX, camForwardZ);
  const fx = fLen > 1e-5 ? camForwardX / fLen : 0;
  const fz = fLen > 1e-5 ? camForwardZ / fLen : -1;

  // In right-handed Three.js coords (Y up), forward x up = (-fz, fx) points screen-right
  const rx = -fz;
  const rz = fx;

  const wx = fx * forwardInput + rx * rightInput;
  const wz = fz * forwardInput + rz * rightInput;
  const len = Math.hypot(wx, wz);

  if (len <= 1e-5) {
    return { x: 0, z: 0 };
  }
  return { x: wx / len, z: wz / len };
}

/**
 * Checks whether a target circle (targetPos, targetRadius) falls within
 * an attacker's forward melee sector (range + halfArcRad).
 */
export function isPointInAttackArc(
  attackerPos: Vec2,
  attackerYaw: number,
  targetPos: Vec2,
  targetRadius: number,
  range: number,
  halfArcRad: number,
): boolean {
  const dx = targetPos.x - attackerPos.x;
  const dz = targetPos.z - attackerPos.z;
  const dist = Math.hypot(dx, dz);

  if (dist > range + targetRadius) {
    return false;
  }

  // Only true center-overlap connects regardless of facing; enemies behind attacker are excluded
  if (dist <= 0.35) {
    return true;
  }

  const angleToTarget = Math.atan2(dx, dz);
  const delta = Math.abs(angleDiff(attackerYaw, angleToTarget));
  const angularMargin = Math.atan2(targetRadius * 0.4, Math.max(0.6, dist));
  return delta <= halfArcRad + angularMargin;
}

/**
 * Projects a 3D ray (origin + dir) onto a horizontal game plane at height `planeY`.
 * Returns null if the ray is parallel to or pointing away from the plane.
 */
export function intersectRayHorizontalPlane(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  planeY: number,
): Vec2 | null {
  if (Math.abs(dirY) < 1e-5) {
    return null;
  }
  const t = (planeY - originY) / dirY;
  if (t <= 0) {
    return null;
  }
  return {
    x: originX + dirX * t,
    z: originZ + dirZ * t,
  };
}

/**
 * Checks whether a target circle falls inside a narrow, forward-only linear sword thrust corridor.
 * Used for Attack 3 (Estocada): longer linear reach, concentrated lateral width, zero hit behind.
 */
export function isPointInLinearThrust(
  attackerPos: Vec2,
  attackerYaw: number,
  targetPos: Vec2,
  targetRadius: number,
  range: number,
  halfWidth: number,
): boolean {
  const dx = targetPos.x - attackerPos.x;
  const dz = targetPos.z - attackerPos.z;
  const fwdX = Math.sin(attackerYaw);
  const fwdZ = Math.cos(attackerYaw);
  const rightX = fwdZ;
  const rightZ = -fwdX;

  const forwardDist = dx * fwdX + dz * fwdZ;
  const lateralDist = Math.abs(dx * rightX + dz * rightZ);

  if (forwardDist < -0.15 || forwardDist > range + targetRadius) {
    return false;
  }

  return lateralDist <= halfWidth + targetRadius * 0.45;
}

/**
 * Checks whether an incoming attack originates within the defender's frontal guard cone.
 */
export function isAttackFromFront(
  defenderPos: Vec2,
  defenderYaw: number,
  attackerPos: Vec2,
  guardHalfArcRad = (78 * Math.PI) / 180,
): boolean {
  const dx = attackerPos.x - defenderPos.x;
  const dz = attackerPos.z - defenderPos.z;
  if (dx * dx + dz * dz <= 1e-6) {
    return true;
  }
  const angleToThreat = Math.atan2(dx, dz);
  return Math.abs(angleDiff(defenderYaw, angleToThreat)) <= guardHalfArcRad;
}

/**
 * Resolves a moving circle actor against all static arena obstacles and outer bounds.
 * Returns a new resolved Vec2 position without mutating inputs.
 */
export function resolveCircleObstacles(
  pos: Vec2,
  actorRadius: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
): Vec2 {
  let x = pos.x;
  let z = pos.z;

  // Run two relaxation passes for clean corner sliding
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (obs.kind === 'circle') {
        const dx = x - obs.x;
        const dz = z - obs.z;
        const minDist = actorRadius + obs.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = (minDist - dist) / dist;
            x += dx * push;
            z += dz * push;
          } else {
            x += minDist;
          }
        }
      } else if (obs.rotationY && Math.abs(obs.rotationY) > 1e-4) {
        // Oriented bounding box (OBB) collision in local space
        const cos = Math.cos(obs.rotationY);
        const sin = Math.sin(obs.rotationY);
        const relX = x - obs.x;
        const relZ = z - obs.z;
        // Inverse rotation by -rotationY
        const localX = relX * cos - relZ * sin;
        const localZ = relX * sin + relZ * cos;

        const closestX = clamp(localX, -obs.halfWidth, obs.halfWidth);
        const closestZ = clamp(localZ, -obs.halfDepth, obs.halfDepth);
        const dx = localX - closestX;
        const dz = localZ - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < actorRadius * actorRadius) {
          let pushLocalX = 0;
          let pushLocalZ = 0;
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = (actorRadius - dist) / dist;
            pushLocalX = dx * push;
            pushLocalZ = dz * push;
          } else {
            const leftPen = localX + obs.halfWidth;
            const rightPen = obs.halfWidth - localX;
            const topPen = localZ + obs.halfDepth;
            const bottomPen = obs.halfDepth - localZ;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) pushLocalX = -obs.halfWidth - actorRadius - localX;
            else if (minPen === rightPen) pushLocalX = obs.halfWidth + actorRadius - localX;
            else if (minPen === topPen) pushLocalZ = -obs.halfDepth - actorRadius - localZ;
            else pushLocalZ = obs.halfDepth + actorRadius - localZ;
          }
          // Rotate push back to world space by +rotationY
          x += pushLocalX * cos + pushLocalZ * sin;
          z += -pushLocalX * sin + pushLocalZ * cos;
        }
      } else {
        const minX = obs.x - obs.halfWidth;
        const maxX = obs.x + obs.halfWidth;
        const minZ = obs.z - obs.halfDepth;
        const maxZ = obs.z + obs.halfDepth;

        const closestX = clamp(x, minX, maxX);
        const closestZ = clamp(z, minZ, maxZ);
        const dx = x - closestX;
        const dz = z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < actorRadius * actorRadius) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = (actorRadius - dist) / dist;
            x += dx * push;
            z += dz * push;
          } else {
            // Actor center is inside AABB: push out along shallowest axis
            const leftPen = x - minX;
            const rightPen = maxX - x;
            const topPen = z - minZ;
            const bottomPen = maxZ - z;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) x = minX - actorRadius;
            else if (minPen === rightPen) x = maxX + actorRadius;
            else if (minPen === topPen) z = minZ - actorRadius;
            else z = maxZ + actorRadius;
          }
        }
      }
    }

    // Clamp inside circular playable arena boundary
    const maxPlayable = bounds.radius - actorRadius;
    const rSq = x * x + z * z;
    if (rSq > maxPlayable * maxPlayable) {
      const r = Math.sqrt(rSq);
      const scale = maxPlayable / r;
      x *= scale;
      z *= scale;
    }
  }

  return { x, z };
}

/**
 * Deterministic height evaluation for the test arena (plateaus, ramps, and gentle ground undulation).
 */
export function getTerrainHeightAt(x: number, z: number, zones: readonly TerrainZone[]): number {
  let height = 0;

  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    const minX = zone.x - zone.halfWidth;
    const maxX = zone.x + zone.halfWidth;
    const minZ = zone.z - zone.halfDepth;
    const maxZ = zone.z + zone.halfDepth;

    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      let factor = 1;
      const rampLen = zone.rampLength ?? 0;
      if (rampLen > 0 && zone.rampEdge) {
        if (zone.rampEdge === 'south') {
          factor = clamp((maxZ - z) / rampLen, 0, 1);
        } else if (zone.rampEdge === 'north') {
          factor = clamp((z - minZ) / rampLen, 0, 1);
        } else if (zone.rampEdge === 'east') {
          factor = clamp((maxX - x) / rampLen, 0, 1);
        } else if (zone.rampEdge === 'west') {
          factor = clamp((x - minX) / rampLen, 0, 1);
        }
      }
      // Smoothstep the ramp transition for natural slope footing
      const smooth = factor * factor * (3 - 2 * factor);
      const candidate = zone.elevation * smooth;
      if (Math.abs(candidate) > Math.abs(height)) {
        height = candidate;
      }
    }
  }

  return height;
}
