import { getTerrainHeightAt } from '../core/math';
import {
  ArenaBounds,
  AttackKind,
  ObstacleShape,
  TerrainZone,
  Vec2,
  Vec3,
} from '../core/types';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';
import { DamageModifierSet } from './damageSystem';

export type ProjectileOwner = 'player' | 'enemy';
export type ProjectileKind = 'arrow' | 'bolt' | 'arcane';
export type ProjectileBehavior = 'standard' | 'explosive' | 'piercing' | 'rain';

export interface ProjectileExplosionConfig {
  radius: number;
  damage: number;
  knockback: number;
  poiseDamage: number;
  critChance: number;
  critMultiplier: number;
}

export interface ProjectileDamagePayload {
  baseDamage: number;
  attackMultiplier: number;
  attackKind: AttackKind;
  critChance: number;
  critMultiplier: number;
  poiseDamage: number;
  knockback: number;
  modifiers?: DamageModifierSet;
  forceCrit?: boolean;
  suppressCrit?: boolean;
}

export interface ProjectileSpawnRequest {
  owner: ProjectileOwner;
  kind: ProjectileKind;
  behavior?: ProjectileBehavior;
  explosion?: ProjectileExplosionConfig;
  origin: Vec3;
  velocity: Vec3;
  gravity: number;
  radius: number;
  maxRange: number;
  pierceCount?: number;
  damage: ProjectileDamagePayload;
}

export interface ProjectileInstance {
  id: number;
  active: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  behavior: ProjectileBehavior;
  explosion?: ProjectileExplosionConfig;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  radius: number;
  distanceTraveled: number;
  maxRange: number;
  pierceRemaining: number;
  yaw: number;
  pitch: number;
  damage: ProjectileDamagePayload;
  hitTargetIds: Set<string>;
}

export interface ProjectileTargetActor {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  alive: boolean;
}

export interface ProjectileImpactEvent {
  projectileId: number;
  kind: ProjectileKind;
  behavior: ProjectileBehavior;
  explosion?: ProjectileExplosionConfig;
  owner: ProjectileOwner;
  hitType: 'actor' | 'obstacle' | 'terrain' | 'bounds';
  targetId: string | null;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  damagePayload: ProjectileDamagePayload;
}

export interface ProjectileWorld {
  nextId: number;
  projectiles: ProjectileInstance[];
}

export function createProjectileWorld(): ProjectileWorld {
  return {
    nextId: 1,
    projectiles: [],
  };
}

export function spawnProjectile(
  world: ProjectileWorld,
  req: ProjectileSpawnRequest,
): ProjectileInstance {
  const horizSpeed = Math.hypot(req.velocity.x, req.velocity.z);
  const yaw = Math.atan2(req.velocity.x, req.velocity.z);
  const pitch = Math.atan2(-req.velocity.y, Math.max(0.001, horizSpeed));

  const inst: ProjectileInstance = {
    id: world.nextId++,
    active: true,
    owner: req.owner,
    kind: req.kind,
    behavior: req.behavior ?? 'standard',
    explosion: req.explosion,
    x: req.origin.x,
    y: req.origin.y,
    z: req.origin.z,
    prevX: req.origin.x,
    prevY: req.origin.y,
    prevZ: req.origin.z,
    vx: req.velocity.x,
    vy: req.velocity.y,
    vz: req.velocity.z,
    gravity: req.gravity,
    radius: req.radius,
    distanceTraveled: 0,
    maxRange: req.maxRange,
    pierceRemaining: Math.max(0, req.pierceCount ?? 0),
    yaw,
    pitch,
    damage: req.damage,
    hitTargetIds: new Set<string>(),
  };
  world.projectiles.push(inst);
  return inst;
}

/**
 * Closest fraction t in [0, 1] along 2D segment A->B to circle center C; returns hit t or null.
 */
export function segmentCircleHitT(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number,
): number | null {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    return Math.hypot(cx - ax, cz - az) <= radius ? 0 : null;
  }
  const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / lenSq));
  const px = ax + dx * t;
  const pz = az + dz * t;
  return Math.hypot(cx - px, cz - pz) <= radius ? t : null;
}

/**
 * Swept 2D segment vs oriented 2D box (in obstacle local XZ coordinates). Returns hit t in [0,1] or null.
 */
export function segmentBoxHitT(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  boxX: number,
  boxZ: number,
  halfW: number,
  halfD: number,
  rotY: number,
  pad: number,
): number | null {
  const cosR = Math.cos(-rotY);
  const sinR = Math.sin(-rotY);

  const dax = ax - boxX;
  const daz = az - boxZ;
  const dbx = bx - boxX;
  const dbz = bz - boxZ;

  const lax = dax * cosR - daz * sinR;
  const laz = dax * sinR + daz * cosR;
  const lbx = dbx * cosR - dbz * sinR;
  const lbz = dbx * sinR + dbz * cosR;

  const minX = -(halfW + pad);
  const maxX = halfW + pad;
  const minZ = -(halfD + pad);
  const maxZ = halfD + pad;

  let tMin = 0;
  let tMax = 1;
  const dx = lbx - lax;
  const dz = lbz - laz;

  const clipAxis = (p: number, d: number, minB: number, maxB: number): boolean => {
    if (Math.abs(d) < 1e-8) {
      return p >= minB && p <= maxB;
    }
    let t1 = (minB - p) / d;
    let t2 = (maxB - p) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  if (!clipAxis(lax, dx, minX, maxX)) return null;
  if (!clipAxis(laz, dz, minZ, maxZ)) return null;
  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

export function stepProjectiles(
  world: ProjectileWorld,
  dt: number,
  actors: readonly ProjectileTargetActor[],
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
  voxelCollider?: VoxelColliderQuery,
): ProjectileImpactEvent[] {
  const impacts: ProjectileImpactEvent[] = [];

  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const p = world.projectiles[i];
    if (!p.active) {
      world.projectiles.splice(i, 1);
      continue;
    }

    p.prevX = p.x;
    p.prevY = p.y;
    p.prevZ = p.z;

    p.vy -= p.gravity * dt;
    const nextX = p.x + p.vx * dt;
    const nextY = p.y + p.vy * dt;
    const nextZ = p.z + p.vz * dt;

    const segDist = Math.hypot(nextX - p.x, nextY - p.y, nextZ - p.z);
    const horizSpeed = Math.hypot(p.vx, p.vz);
    p.yaw = Math.atan2(p.vx, p.vz);
    p.pitch = Math.atan2(-p.vy, Math.max(0.001, horizSpeed));

    // Evaluate hits along swept segment in t-order (aligned piercing actors before earliest obstacle/voxel wall)
    const dirLen = Math.max(0.001, Math.hypot(p.vx, p.vz));
    const dirX = p.vx / dirLen;
    const dirZ = p.vz / dirLen;

    const actorHits: { t: number; event: ProjectileImpactEvent }[] = [];

    // 1. Collect all target actors intersected along (prev -> next)
    for (let a = 0; a < actors.length; a++) {
      const actor = actors[a];
      if (!actor.alive || p.hitTargetIds.has(actor.id)) continue;
      const t = segmentCircleHitT(
        p.prevX,
        p.prevZ,
        nextX,
        nextZ,
        actor.x,
        actor.z,
        actor.radius + p.radius,
      );
      if (t !== null) {
        const hitY = p.prevY + (nextY - p.prevY) * t;
        const actorMinY = actor.y - 0.15;
        const actorMaxY = actor.y + actor.height + 0.15;
        const horizSeg = Math.hypot(nextX - p.prevX, nextZ - p.prevZ);
        const yOverlaps =
          horizSeg < 0.25
            ? Math.max(p.prevY, nextY) >= actorMinY && Math.min(p.prevY, nextY) <= actorMaxY
            : hitY >= actorMinY && hitY <= actorMaxY;
        if (yOverlaps) {
          const clampedHitY = Math.max(actorMinY, Math.min(actorMaxY, hitY));
          actorHits.push({
            t,
            event: {
              projectileId: p.id,
              kind: p.kind,
              behavior: p.behavior,
              explosion: p.explosion,
              owner: p.owner,
              hitType: 'actor',
              targetId: actor.id,
              x: p.prevX + (nextX - p.prevX) * t,
              y: clampedHitY,
              z: p.prevZ + (nextZ - p.prevZ) * t,
              dirX,
              dirZ,
              damagePayload: p.damage,
            },
          });
        }
      }
    }
    if (actorHits.length > 1) {
      actorHits.sort((a, b) => a.t - b.t);
    }

    // 2. Find earliest solid obstacle or 3D voxel cliff hit (pillars, walls, boulders, placed structures, voxel faces)
    let bestObsT = 2;
    let bestObsHit: ProjectileImpactEvent | null = null;
    for (let o = 0; o < obstacles.length; o++) {
      const obs = obstacles[o];
      let t: number | null = null;
      if (obs.kind === 'circle') {
        t = segmentCircleHitT(
          p.prevX,
          p.prevZ,
          nextX,
          nextZ,
          obs.x,
          obs.z,
          obs.radius + p.radius * 0.5,
        );
      } else {
        t = segmentBoxHitT(
          p.prevX,
          p.prevZ,
          nextX,
          nextZ,
          obs.x,
          obs.z,
          obs.halfWidth,
          obs.halfDepth,
          obs.rotationY ?? 0,
          p.radius * 0.5,
        );
      }

      if (t !== null && t < bestObsT) {
        const hitY = p.prevY + (nextY - p.prevY) * t;
        const obsBaseY = obs.baseY !== undefined ? obs.baseY : getTerrainHeightAt(obs.x, obs.z, zones);
        if (hitY >= obsBaseY - 0.1 && hitY <= obsBaseY + obs.height + 0.1) {
          bestObsT = t;
          bestObsHit = {
            projectileId: p.id,
            kind: p.kind,
            behavior: p.behavior,
            explosion: p.explosion,
            owner: p.owner,
            hitType: 'obstacle',
            targetId: obs.id,
            x: p.prevX + (nextX - p.prevX) * t,
            y: hitY,
            z: p.prevZ + (nextZ - p.prevZ) * t,
            dirX,
            dirZ,
            damagePayload: p.damage,
          };
        }
      }
    }

    if (voxelCollider && segDist > 1e-6) {
      const voxelHit = raycastVoxelCollider(
        p.prevX,
        p.prevY,
        p.prevZ,
        nextX - p.prevX,
        nextY - p.prevY,
        nextZ - p.prevZ,
        segDist,
        voxelCollider,
      );
      if (voxelHit) {
        const vt = Math.max(0, Math.min(1, voxelHit.distance / segDist));
        if (vt < bestObsT) {
          bestObsT = vt;
          bestObsHit = {
            projectileId: p.id,
            kind: p.kind,
            behavior: p.behavior,
            explosion: p.explosion,
            owner: p.owner,
            hitType: 'terrain',
            targetId: null,
            x: voxelHit.x,
            y: voxelHit.y,
            z: voxelHit.z,
            dirX,
            dirZ,
            damagePayload: p.damage,
          };
        }
      }
    }

    let stopped = false;
    for (let ah = 0; ah < actorHits.length; ah++) {
      const entry = actorHits[ah];
      if (entry.t > bestObsT) {
        break;
      }
      const ev = entry.event;
      impacts.push(ev);
      if (ev.targetId) {
        p.hitTargetIds.add(ev.targetId);
      }
      if (p.pierceRemaining > 0) {
        p.pierceRemaining--;
      } else {
        p.x = ev.x;
        p.y = ev.y;
        p.z = ev.z;
        p.active = false;
        world.projectiles.splice(i, 1);
        stopped = true;
        break;
      }
    }
    if (stopped) {
      continue;
    }

    if (bestObsHit) {
      p.x = bestObsHit.x;
      p.y = bestObsHit.y;
      p.z = bestObsHit.z;
      impacts.push(bestObsHit);
      p.active = false;
      world.projectiles.splice(i, 1);
      continue;
    }

    p.x = nextX;
    p.y = nextY;
    p.z = nextZ;
    p.distanceTraveled += segDist;

    // 3. Check terrain & arena boundary
    const floorY = groundHeightAt
      ? groundHeightAt(p.x, p.z, p.y)
      : getTerrainHeightAt(p.x, p.z, zones);
    const outOfBounds = Math.hypot(p.x, p.z) >= bounds.radius;

    if (p.y <= floorY || outOfBounds || p.distanceTraveled >= p.maxRange) {
      impacts.push({
        projectileId: p.id,
        kind: p.kind,
        behavior: p.behavior,
        explosion: p.explosion,
        owner: p.owner,
        hitType: outOfBounds ? 'bounds' : 'terrain',
        targetId: null,
        x: p.x,
        y: Math.max(p.y, floorY),
        z: p.z,
        dirX,
        dirZ,
        damagePayload: p.damage,
      });
      p.active = false;
      world.projectiles.splice(i, 1);
    }
  }

  return impacts;
}
