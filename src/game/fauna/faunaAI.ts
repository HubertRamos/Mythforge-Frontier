import { clamp, dampAngle, expDamp, yawFromDelta } from '../core/math';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { estimateTerrainSlope } from '../world/ecosystemGenerator';
import {
  FAUNA_CATALOG,
  FaunaBehaviorState,
  FaunaSpeciesDef,
} from './faunaCatalog';
import {
  collectChunkTrunkObstacles,
  FAUNA_REGION_SIZE,
  FaunaActor,
  faunaRegionKey,
  generateFaunaRegion,
  VegTrunkObstacle,
} from './faunaPopulation';

export const FAUNA_NEAR_RADIUS = 72;
export const FAUNA_MID_RADIUS = 152;
export const FAUNA_FAR_RADIUS = 256;

const TERRESTRIAL_PROBE_OFFSETS = [0, 0.55, -0.55, 1.15, -1.15, 2.0, -2.0, Math.PI] as const;

export interface FaunaPlayerPerception {
  active: boolean;
  x: number;
  y: number;
  z: number;
  speed: number;
  isAttacking: boolean;
  isUnderwater: boolean;
}

export interface FaunaAttackEvent {
  attackerId: string;
  speciesId: FaunaActor['speciesId'];
  damage: number;
  x: number;
  y: number;
  z: number;
}

export interface FaunaSimulationStats {
  loadedRegions: number;
  totalActors: number;
  nearCount: number;
  midCount: number;
  farCount: number;
  terrestrialCount: number;
  aquaticCount: number;
  flyingCount: number;
}

export interface FaunaStepResult {
  attacks: FaunaAttackEvent[];
}

export type GroundHeightSampler = (x: number, z: number, refY: number) => number;

function deterministicFrac(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Modular, Three.js-free wildlife population & behavior engine managing 64m regions,
 * 3-tier distance simulation (near/mid/far), terrain/water/obstacle avoidance, schooling, and flight.
 */
export class FaunaManager {
  private readonly world: WorldGeographicModel;
  private readonly regions = new Map<string, FaunaActor[]>();
  private readonly actorsById = new Map<string, FaunaActor>();
  private readonly obstacleCache = new Map<string, VegTrunkObstacle[]>();
  private readonly spawnExclusion?: { x: number; z: number; radius: number };

  private lastCenterRx = Number.NaN;
  private lastCenterRz = Number.NaN;
  private lastRegionRadius = -1;
  private farTickAccum = 0;
  private midTickAccum = 0;
  private readonly reusableAttacks: FaunaAttackEvent[] = [];
  private readonly reusableNearPool: FaunaActor[] = [];
  private readonly reusableStepResult: FaunaStepResult = { attacks: this.reusableAttacks };

  public stats: FaunaSimulationStats = {
    loadedRegions: 0,
    totalActors: 0,
    nearCount: 0,
    midCount: 0,
    farCount: 0,
    terrestrialCount: 0,
    aquaticCount: 0,
    flyingCount: 0,
  };

  constructor(
    world: WorldGeographicModel,
    spawnExclusion?: { x: number; z: number; radius: number },
  ) {
    this.world = world;
    this.spawnExclusion = spawnExclusion;
  }

  public getAllActors(): IterableIterator<FaunaActor> {
    return this.actorsById.values();
  }

  public getActorById(id: string): FaunaActor | undefined {
    return this.actorsById.get(id);
  }

  public getActorsInRadius(x: number, z: number, radius: number, out: FaunaActor[] = []): FaunaActor[] {
    out.length = 0;
    const rSq = radius * radius;
    for (const actor of this.actorsById.values()) {
      const dx = actor.x - x;
      const dz = actor.z - z;
      if (dx * dx + dz * dz <= rSq) {
        out.push(actor);
      }
    }
    return out;
  }

  public preloadAround(centerX: number, centerZ: number, regionRadius = 2): void {
    const crx = Math.floor(centerX / FAUNA_REGION_SIZE);
    const crz = Math.floor(centerZ / FAUNA_REGION_SIZE);
    this.syncActiveRegions(crx, crz, regionRadius);
  }

  private getChunkObstacles = (cx: number, cz: number): readonly VegTrunkObstacle[] => {
    const key = `${cx},${cz}`;
    let cached = this.obstacleCache.get(key);
    if (!cached) {
      cached = collectChunkTrunkObstacles(cx, cz, this.world);
      if (this.obstacleCache.size > 420) {
        this.obstacleCache.clear();
      }
      this.obstacleCache.set(key, cached);
    }
    return cached;
  };

  private syncActiveRegions(crx: number, crz: number, regionRadius: number): void {
    if (
      crx === this.lastCenterRx &&
      crz === this.lastCenterRz &&
      regionRadius === this.lastRegionRadius
    ) {
      return;
    }
    this.lastCenterRx = crx;
    this.lastCenterRz = crz;
    this.lastRegionRadius = regionRadius;

    const unloadRadSq = (regionRadius + 1) * (regionRadius + 1) + 1;
    for (const [rKey, list] of this.regions) {
      const [rxStr, rzStr] = rKey.split(',');
      const rx = Number(rxStr);
      const rz = Number(rzStr);
      const dx = rx - crx;
      const dz = rz - crz;
      if (dx * dx + dz * dz > unloadRadSq) {
        for (let i = 0; i < list.length; i++) {
          this.actorsById.delete(list[i].id);
        }
        this.regions.delete(rKey);
      }
    }

    for (let dz = -regionRadius; dz <= regionRadius; dz++) {
      for (let dx = -regionRadius; dx <= regionRadius; dx++) {
        if (dx * dx + dz * dz > regionRadius * regionRadius + 1) continue;
        const rx = crx + dx;
        const rz = crz + dz;
        const rKey = faunaRegionKey(rx, rz);
        if (this.regions.has(rKey)) continue;

        const spawned = generateFaunaRegion(
          rx,
          rz,
          this.world,
          this.getChunkObstacles,
          this.spawnExclusion,
        );
        this.regions.set(rKey, spawned);
        for (let i = 0; i < spawned.length; i++) {
          this.actorsById.set(spawned[i].id, spawned[i]);
        }
      }
    }
  }

  public damageActor(
    actorId: string,
    damage: number,
    sourceX: number,
    sourceZ: number,
  ): { hit: boolean; killed: boolean; appliedDamage: number } {
    const actor = this.actorsById.get(actorId);
    if (!actor || !actor.alive || damage <= 0) {
      return { hit: false, killed: false, appliedDamage: 0 };
    }

    const applied = Math.max(1, Math.round(damage));
    actor.hp = Math.max(0, actor.hp - applied);
    actor.hitFlashTimer = 0.24;
    actor.alertness = 1;

    if (actor.hp <= 0) {
      actor.alive = false;
      actor.koTimer = 2.6;
      actor.vx = 0;
      actor.vy = 0;
      actor.vz = 0;
      return { hit: true, killed: true, appliedDamage: applied };
    }

    const sp = FAUNA_CATALOG[actor.speciesId];
    if (sp.temperament === 'timid' || sp.temperament === 'peaceful') {
      const awayX = actor.x - sourceX;
      const awayZ = actor.z - sourceZ;
      const len = Math.hypot(awayX, awayZ) || 1;
      actor.state = actor.domain === 'flying' ? 'fly' : 'flee';
      actor.stateTimer = 4.2;
      actor.wanderTargetX = actor.x + (awayX / len) * 28;
      actor.wanderTargetZ = actor.z + (awayZ / len) * 28;
    } else if (sp.temperament === 'territorial' || sp.temperament === 'predator' || sp.temperament === 'extraordinary') {
      actor.state = sp.temperament === 'territorial' ? 'defend' : 'hunt';
      actor.stateTimer = 6.0;
      actor.wanderTargetX = sourceX;
      actor.wanderTargetZ = sourceZ;
    }

    return { hit: true, killed: false, appliedDamage: applied };
  }

  /**
   * Advances region streaming, 3-tier LOD simulation, AI state transitions, and movement.
   */
  public step(
    dt: number,
    focusX: number,
    focusZ: number,
    player: FaunaPlayerPerception,
    elapsed: number,
    voxelGroundLookup?: GroundHeightSampler,
    isSoftwareGl = false,
  ): FaunaStepResult {
    const attacks = this.reusableAttacks;
    attacks.length = 0;
    const safeDt = clamp(dt, 0.001, 0.08);
    const crx = Math.floor(focusX / FAUNA_REGION_SIZE);
    const crz = Math.floor(focusZ / FAUNA_REGION_SIZE);
    this.syncActiveRegions(crx, crz, isSoftwareGl ? 3 : 4);

    this.midTickAccum += safeDt;
    const stepMid = this.midTickAccum >= 0.08;
    const midDt = stepMid ? this.midTickAccum : 0;
    if (stepMid) this.midTickAccum = 0;

    this.farTickAccum += safeDt;
    const stepFar = this.farTickAccum >= 0.4;
    const farDt = stepFar ? this.farTickAccum : 0;
    if (stepFar) this.farTickAccum = 0;

    // Collect nearby actors for predator/prey & schooling checks cleanly
    const nearPool = this.reusableNearPool;
    nearPool.length = 0;
    let nearCount = 0;
    let midCount = 0;
    let farCount = 0;
    let terrestrialCount = 0;
    let aquaticCount = 0;
    let flyingCount = 0;
    const nearRadSq = FAUNA_NEAR_RADIUS * FAUNA_NEAR_RADIUS;
    const midRadSq = FAUNA_MID_RADIUS * FAUNA_MID_RADIUS;

    for (const actor of this.actorsById.values()) {
      if (actor.domain === 'terrestrial') terrestrialCount++;
      else if (actor.domain === 'aquatic') aquaticCount++;
      else flyingCount++;

      const dx = actor.x - focusX;
      const dz = actor.z - focusZ;
      const distSq = dx * dx + dz * dz;

      if (distSq <= nearRadSq) {
        actor.tier = 'near';
        nearCount++;
        nearPool.push(actor);
      } else if (distSq <= midRadSq) {
        actor.tier = 'mid';
        midCount++;
      } else {
        actor.tier = 'far';
        farCount++;
      }
    }

    for (const actor of this.actorsById.values()) {
      if (!actor.alive) {
        actor.koTimer -= safeDt;
        if (actor.koTimer <= 0) {
          this.actorsById.delete(actor.id);
          const list = this.regions.get(faunaRegionKey(actor.regionX, actor.regionZ));
          if (list) {
            const idx = list.indexOf(actor);
            if (idx >= 0) list.splice(idx, 1);
          }
        }
        continue;
      }

      actor.hitFlashTimer = Math.max(0, actor.hitFlashTimer - safeDt);
      actor.attackCooldown = Math.max(0, actor.attackCooldown - safeDt);

      if (actor.tier === 'far') {
        if (stepFar) {
          this.stepLightweightDrift(actor, farDt, elapsed);
        }
        continue;
      }

      if (actor.tier === 'mid') {
        if (stepMid) {
          this.stepMidTier(actor, midDt, elapsed);
        }
        continue;
      }

      const sp = FAUNA_CATALOG[actor.speciesId];
      this.stepNearTierActor(
        actor,
        sp,
        safeDt,
        elapsed,
        player,
        nearPool,
        voxelGroundLookup,
        attacks,
      );
    }

    this.stats.loadedRegions = this.regions.size;
    this.stats.totalActors = this.actorsById.size;
    this.stats.nearCount = nearCount;
    this.stats.midCount = midCount;
    this.stats.farCount = farCount;
    this.stats.terrestrialCount = terrestrialCount;
    this.stats.aquaticCount = aquaticCount;
    this.stats.flyingCount = flyingCount;

    return this.reusableStepResult;
  }

  private stepLightweightDrift(actor: FaunaActor, dt: number, elapsed: number): void {
    const sp = FAUNA_CATALOG[actor.speciesId];
    actor.animPhase += dt * 2.2;
    if (actor.domain === 'flying' && actor.state !== 'perch') {
      const orbitAngle = elapsed * 0.25 + actor.animPhase * 0.1;
      const targetX = actor.homeX + Math.cos(orbitAngle) * 16;
      const targetZ = actor.homeZ + Math.sin(orbitAngle) * 16;
      actor.yaw = yawFromDelta(targetX - actor.x, targetZ - actor.z);
      actor.x = targetX;
      actor.z = targetZ;
      actor.y = actor.homeY + Math.sin(elapsed * 0.7 + actor.animPhase) * 1.4;
      return;
    }

    actor.stateTimer -= dt;
    if (actor.stateTimer <= 0) {
      actor.stateTimer = 4 + deterministicFrac(actor.x * 1.3 + elapsed) * 5;
      const a = deterministicFrac(actor.z * 2.1 + elapsed) * Math.PI * 2;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * 10;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 10;
    }

    if (actor.state === 'wander' || actor.state === 'school') {
      const dx = actor.wanderTargetX - actor.x;
      const dz = actor.wanderTargetZ - actor.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.2) {
        const stepDist = Math.min(d, sp.cruiseSpeed * 0.65 * dt);
        actor.x += (dx / d) * stepDist;
        actor.z += (dz / d) * stepDist;
        actor.yaw = yawFromDelta(dx, dz);
      }
    }
  }

  private stepMidTier(actor: FaunaActor, dt: number, elapsed: number): void {
    const sp = FAUNA_CATALOG[actor.speciesId];
    actor.animPhase += dt * 4.5;
    actor.stateTimer -= dt;

    if (actor.domain === 'flying') {
      if (actor.state === 'perch') {
        if (actor.stateTimer <= 0) {
          actor.state = 'fly';
          actor.stateTimer = 8 + deterministicFrac(elapsed + actor.x) * 6;
        }
        return;
      }
      const dx = actor.wanderTargetX - actor.x;
      const dz = actor.wanderTargetZ - actor.z;
      const d = Math.hypot(dx, dz);
      if (d < 4 || actor.stateTimer <= 0) {
        const a = deterministicFrac(elapsed * 1.7 + actor.x + actor.z) * Math.PI * 2;
        actor.wanderTargetX = actor.homeX + Math.cos(a) * 26;
        actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 26;
        actor.stateTimer = 4 + deterministicFrac(actor.z + elapsed) * 4;
      }
      const desiredYaw = yawFromDelta(dx, dz);
      const prevYaw = actor.yaw;
      actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);
      actor.bank = clamp((actor.yaw - prevYaw) * 2.2, -0.55, 0.55);
      actor.x += Math.sin(actor.yaw) * sp.cruiseSpeed * dt;
      actor.z += Math.cos(actor.yaw) * sp.cruiseSpeed * dt;

      const surf = Math.max(this.world.getElevationAt(actor.x, actor.z), actor.targetWaterSurfaceY);
      const targetY = surf + (sp.flightAltitudeMin + sp.flightAltitudeMax) * 0.5;
      actor.y = expDamp(actor.y, targetY, 2.2, dt);
      return;
    }

    if (actor.stateTimer <= 0) {
      const r = deterministicFrac(actor.x * 3.7 + elapsed);
      actor.state =
        actor.domain === 'aquatic'
          ? 'school'
          : r < 0.35
            ? 'idle'
            : r < 0.65
              ? 'forage'
              : 'wander';
      actor.stateTimer = 3.5 + r * 4.5;
      const a = deterministicFrac(actor.z * 2.9 + elapsed) * Math.PI * 2;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * 14;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 14;
    }

    if (actor.state === 'wander' || actor.state === 'school') {
      const dx = actor.wanderTargetX - actor.x;
      const dz = actor.wanderTargetZ - actor.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.0) {
        const desiredYaw = yawFromDelta(dx, dz);
        actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);
        const nx = actor.x + Math.sin(actor.yaw) * sp.cruiseSpeed * dt;
        const nz = actor.z + Math.cos(actor.yaw) * sp.cruiseSpeed * dt;
        if (actor.domain === 'aquatic') {
          const w = this.world.sampleWaterAt(nx, nz, elapsed);
          if (w.hasWater && w.depth >= sp.minWaterDepth) {
            actor.x = nx;
            actor.z = nz;
            actor.y = clamp(
              actor.y,
              w.bedY + Math.max(0.45, sp.height * 0.6),
              w.surfaceY - Math.max(0.32, sp.height * 0.5),
            );
          } else {
            actor.wanderTargetX = actor.homeX;
            actor.wanderTargetZ = actor.homeZ;
          }
        } else {
          const geo = this.world.sampleAt(nx, nz);
          const w = this.world.sampleWaterAt(nx, nz, 0, geo.elevation);
          if (!geo.isOcean && w.depth <= sp.maxWaterDepth) {
            actor.x = nx;
            actor.z = nz;
            actor.y = Math.round(geo.elevation) + 1;
          } else {
            actor.wanderTargetX = actor.homeX;
            actor.wanderTargetZ = actor.homeZ;
          }
        }
      }
    }
  }

  private stepNearTierActor(
    actor: FaunaActor,
    sp: FaunaSpeciesDef,
    dt: number,
    elapsed: number,
    player: FaunaPlayerPerception,
    nearPool: readonly FaunaActor[],
    voxelGroundLookup: GroundHeightSampler | undefined,
    attacks: FaunaAttackEvent[],
  ): void {
    actor.stateTimer -= dt;

    // 1. Evaluate threats & opportunities
    const pDx = player.x - actor.x;
    const pDy = player.y - actor.y;
    const pDz = player.z - actor.z;
    const pDist = Math.hypot(pDx, pDz);
    const pDist3 = Math.hypot(pDx, pDy, pDz);
    const noiseBonus = player.isAttacking ? 6 : player.speed > 5.5 ? 4 : 0;
    const effectivePerception = sp.perceptionRadius + noiseBonus;
    const playerDetected =
      player.active &&
      pDist <= effectivePerception &&
      (actor.domain !== 'aquatic' || player.isUnderwater || player.y <= actor.targetWaterSurfaceY + 1.2);

    // Nearest predator threat for timid/peaceful creatures
    let threatX = 0;
    let threatZ = 0;
    let hasThreat = false;
    let threatDist = Infinity;

    if (sp.temperament === 'timid' || sp.temperament === 'peaceful') {
      if (playerDetected && pDist <= sp.fleeRadius + noiseBonus * 0.6) {
        hasThreat = true;
        threatX = player.x;
        threatZ = player.z;
        threatDist = pDist;
      }
      for (let i = 0; i < nearPool.length; i++) {
        const other = nearPool[i];
        if (!other.alive || other.id === actor.id) continue;
        const osp = FAUNA_CATALOG[other.speciesId];
        if (osp.temperament !== 'predator') continue;
        if (other.domain !== actor.domain) continue;
        const d = Math.hypot(other.x - actor.x, other.z - actor.z);
        if (d < Math.max(12, sp.fleeRadius) && d < threatDist) {
          hasThreat = true;
          threatX = other.x;
          threatZ = other.z;
          threatDist = d;
        }
      }
    }

    // Nearest prey for predators
    let preyTarget: FaunaActor | null = null;
    if (sp.temperament === 'predator') {
      let bestPreyDist = sp.perceptionRadius;
      for (let i = 0; i < nearPool.length; i++) {
        const other = nearPool[i];
        if (!other.alive || other.id === actor.id || other.domain !== actor.domain) continue;
        const osp = FAUNA_CATALOG[other.speciesId];
        if (osp.temperament !== 'timid' && osp.temperament !== 'peaceful') continue;
        const d = Math.hypot(other.x - actor.x, other.z - actor.z);
        if (d < bestPreyDist) {
          bestPreyDist = d;
          preyTarget = other;
        }
      }
    }

    // 2. Domain-specific state transitions
    if (actor.domain === 'flying') {
      this.stepFlyingAI(actor, sp, dt, elapsed, player, playerDetected, pDist, hasThreat, threatX, threatZ, attacks);
      return;
    }

    if (actor.domain === 'aquatic') {
      this.stepAquaticAI(
        actor,
        sp,
        dt,
        elapsed,
        player,
        playerDetected,
        pDist3,
        hasThreat,
        threatX,
        threatZ,
        preyTarget,
        nearPool,
        attacks,
      );
      return;
    }

    // Terrestrial state machine
    if (hasThreat) {
      actor.alertness = Math.min(1, actor.alertness + dt * 3.5);
      const ax = actor.x - threatX;
      const az = actor.z - threatZ;
      const len = Math.hypot(ax, az) || 1;
      actor.state = 'flee';
      actor.stateTimer = Math.max(actor.stateTimer, 2.2);
      actor.wanderTargetX = actor.x + (ax / len) * 20;
      actor.wanderTargetZ = actor.z + (az / len) * 20;
    } else if (sp.temperament === 'predator' || sp.temperament === 'extraordinary') {
      const chasePlayer = playerDetected && pDist <= sp.aggroRadius + noiseBonus * 0.4;
      if (chasePlayer) {
        actor.alertness = 1;
        actor.state = 'hunt';
        actor.stateTimer = 2.0;
        actor.wanderTargetX = player.x;
        actor.wanderTargetZ = player.z;
      } else if (preyTarget) {
        actor.alertness = 0.85;
        actor.state = 'hunt';
        actor.stateTimer = 2.0;
        actor.wanderTargetX = preyTarget.x;
        actor.wanderTargetZ = preyTarget.z;
      } else if (actor.state === 'hunt' && actor.stateTimer <= 0) {
        actor.state = 'wander';
        actor.stateTimer = 4.0;
      }
    } else if (sp.temperament === 'territorial') {
      if (playerDetected && pDist <= sp.aggroRadius) {
        actor.alertness = 1;
        actor.state = 'defend';
        actor.stateTimer = 2.5;
        actor.wanderTargetX = player.x;
        actor.wanderTargetZ = player.z;
      } else if (playerDetected && pDist <= sp.aggroRadius + 5.5) {
        actor.alertness = 0.65;
        actor.state = 'investigate';
        actor.stateTimer = 1.6;
        actor.wanderTargetX = player.x;
        actor.wanderTargetZ = player.z;
      } else if ((actor.state === 'defend' || actor.state === 'investigate') && actor.stateTimer <= 0) {
        actor.state = 'wander';
        actor.stateTimer = 4.0;
      }
    }

    if (actor.stateTimer <= 0) {
      actor.alertness = Math.max(0, actor.alertness - 0.35);
      const roll = deterministicFrac(actor.x * 5.3 + actor.z * 2.7 + elapsed);
      let nextState: FaunaBehaviorState = 'wander';
      if (roll < 0.25) nextState = 'idle';
      else if (roll < 0.5) nextState = 'forage';
      else if (roll < 0.62) nextState = 'rest';
      else if (roll < 0.72 && sp.temperament !== 'extraordinary') nextState = 'drink';

      actor.state = nextState;
      actor.stateTimer = nextState === 'rest' ? 5.5 : 2.8 + roll * 4.5;

      const pickAngle = deterministicFrac(elapsed * 3.1 + actor.animPhase) * Math.PI * 2;
      const dist = nextState === 'drink' ? 14 : 6 + roll * 11;
      actor.wanderTargetX = actor.homeX + Math.cos(pickAngle) * dist;
      actor.wanderTargetZ = actor.homeZ + Math.sin(pickAngle) * dist;
    }

    // 3. Attack resolution (predator / territorial / extraordinary)
    if (
      (actor.state === 'hunt' || actor.state === 'defend') &&
      sp.attackDamage > 0 &&
      actor.attackCooldown <= 0
    ) {
      if (player.active && pDist3 <= sp.attackRange && pDist <= sp.aggroRadius + 3) {
        actor.attackCooldown = sp.attackCooldown;
        attacks.push({
          attackerId: actor.id,
          speciesId: actor.speciesId,
          damage: sp.attackDamage,
          x: actor.x,
          y: actor.y + sp.height * 0.5,
          z: actor.z,
        });
      } else if (preyTarget && Math.hypot(preyTarget.x - actor.x, preyTarget.z - actor.z) <= sp.attackRange) {
        actor.attackCooldown = sp.attackCooldown;
        this.damageActor(preyTarget.id, sp.attackDamage, actor.x, actor.z);
      }
    }

    // 4. Terrestrial movement with herd cohesion & proactive water/cliff/trunk steering
    const stationary = actor.state === 'idle' || actor.state === 'rest' || actor.state === 'forage';
    if (stationary) {
      actor.vx = expDamp(actor.vx, 0, 8, dt);
      actor.vz = expDamp(actor.vz, 0, 8, dt);
      if (actor.state === 'forage') {
        actor.animPhase += dt * 2.4;
      } else {
        actor.animPhase += dt * 1.1;
      }
      if (actor.state === 'investigate') {
        actor.yaw = dampAngle(actor.yaw, yawFromDelta(pDx, pDz), sp.turnRate, dt);
      }
      return;
    }

    const dx = actor.wanderTargetX - actor.x;
    const dz = actor.wanderTargetZ - actor.z;
    const targetDist = Math.hypot(dx, dz);
    if (targetDist < 0.9 && actor.state !== 'flee' && actor.state !== 'hunt' && actor.state !== 'defend') {
      actor.state = 'idle';
      actor.stateTimer = 1.6;
      return;
    }

    let steerX = dx / (targetDist || 1);
    let steerZ = dz / (targetDist || 1);

    // Subtle herd/pack cohesion & separation for same-group members
    for (let i = 0; i < nearPool.length; i++) {
      const other = nearPool[i];
      if (!other.alive || other.id === actor.id || other.domain !== 'terrestrial') continue;
      const ox = actor.x - other.x;
      const oz = actor.z - other.z;
      const dSq = ox * ox + oz * oz;
      const sepDist = sp.radius + FAUNA_CATALOG[other.speciesId].radius + 0.55;
      if (dSq > 0.001 && dSq < sepDist * sepDist) {
        const d = Math.sqrt(dSq);
        steerX += (ox / d) * 1.4;
        steerZ += (oz / d) * 1.4;
      } else if (other.groupId === actor.groupId && actor.state === 'wander' && dSq > 64 && dSq < 484) {
        const d = Math.sqrt(dSq);
        steerX -= (ox / d) * 0.35;
        steerZ -= (oz / d) * 0.35;
      }
    }

    const sLen = Math.hypot(steerX, steerZ) || 1;
    steerX /= sLen;
    steerZ /= sLen;

    const desiredSpeed =
      actor.state === 'flee' || actor.state === 'hunt' || actor.state === 'defend'
        ? sp.sprintSpeed
        : actor.state === 'investigate'
          ? sp.cruiseSpeed * 0.82
          : sp.cruiseSpeed;

    let desiredYaw = yawFromDelta(steerX, steerZ);

    // Probe ahead for impassable water, steep cliffs, and solid tree trunks
    const probeDist = Math.max(1.8, desiredSpeed * 0.45);
    let resolvedAngleOffset = 0;

    for (let c = 0; c < TERRESTRIAL_PROBE_OFFSETS.length; c++) {
      const offset = TERRESTRIAL_PROBE_OFFSETS[c];
      const testYaw = desiredYaw + offset;
      const px = actor.x + Math.sin(testYaw) * probeDist;
      const pz = actor.z + Math.cos(testYaw) * probeDist;
      if (this.canTerrestrialStepTo(px, pz, sp)) {
        resolvedAngleOffset = offset;
        break;
      }
      if (c === TERRESTRIAL_PROBE_OFFSETS.length - 1) {
        actor.wanderTargetX = actor.homeX;
        actor.wanderTargetZ = actor.homeZ;
        actor.state = 'idle';
        actor.stateTimer = 0.8;
        return;
      }
    }

    desiredYaw += resolvedAngleOffset;
    actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);

    const stepX = actor.x + Math.sin(actor.yaw) * desiredSpeed * dt;
    const stepZ = actor.z + Math.cos(actor.yaw) * desiredSpeed * dt;

    if (this.canTerrestrialStepTo(stepX, stepZ, sp)) {
      actor.vx = (stepX - actor.x) / dt;
      actor.vz = (stepZ - actor.z) / dt;
      actor.x = stepX;
      actor.z = stepZ;
      const nextY = voxelGroundLookup
        ? voxelGroundLookup(actor.x, actor.z, actor.y + 0.5)
        : Math.round(this.world.getElevationAt(actor.x, actor.z)) + 1;
      actor.y = expDamp(actor.y, nextY, 18, dt);
      actor.animPhase += dt * (desiredSpeed * 2.1);
    } else {
      actor.vx = 0;
      actor.vz = 0;
      actor.yaw += 0.9 * dt;
    }
  }

  private canTerrestrialStepTo(x: number, z: number, sp: FaunaSpeciesDef): boolean {
    const cx = Math.floor(x / CHUNK_SIZE_X);
    const cz = Math.floor(z / CHUNK_SIZE_Z);
    const obs = this.getChunkObstacles(cx, cz);
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      const minD = o.radius + sp.radius + 0.25;
      const dx = x - o.x;
      const dz = z - o.z;
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    const geo = this.world.sampleAt(x, z);
    if (geo.isOcean) return false;
    const water = this.world.sampleWaterAt(x, z, 0, geo.elevation);
    if (water.hasWater && water.depth > Math.max(0.32, sp.maxWaterDepth)) {
      return false;
    }
    const slope = estimateTerrainSlope(x, z, this.world.tectonics, 1.5);
    if (slope > Math.max(0.72, sp.maxSlope + 0.12)) {
      return false;
    }
    return true;
  }

  private stepAquaticAI(
    actor: FaunaActor,
    sp: FaunaSpeciesDef,
    dt: number,
    elapsed: number,
    player: FaunaPlayerPerception,
    playerDetected: boolean,
    pDist3: number,
    hasThreat: boolean,
    threatX: number,
    threatZ: number,
    preyTarget: FaunaActor | null,
    nearPool: readonly FaunaActor[],
    attacks: FaunaAttackEvent[],
  ): void {
    // 1. State transition
    if (hasThreat) {
      actor.state = 'flee';
      actor.stateTimer = 2.4;
      const ax = actor.x - threatX;
      const az = actor.z - threatZ;
      const len = Math.hypot(ax, az) || 1;
      actor.wanderTargetX = actor.x + (ax / len) * 18;
      actor.wanderTargetZ = actor.z + (az / len) * 18;
      actor.wanderTargetY = actor.y;
    } else if (sp.temperament === 'predator' || sp.temperament === 'extraordinary') {
      if (playerDetected && pDist3 <= sp.aggroRadius && (player.isUnderwater || player.y <= actor.targetWaterSurfaceY + 0.8)) {
        actor.state = 'hunt';
        actor.stateTimer = 2.0;
        actor.wanderTargetX = player.x;
        actor.wanderTargetY = Math.min(player.y + 0.6, actor.targetWaterSurfaceY - 0.5);
        actor.wanderTargetZ = player.z;
      } else if (preyTarget) {
        actor.state = 'hunt';
        actor.stateTimer = 2.0;
        actor.wanderTargetX = preyTarget.x;
        actor.wanderTargetY = preyTarget.y;
        actor.wanderTargetZ = preyTarget.z;
      } else if (actor.state === 'hunt' && actor.stateTimer <= 0) {
        actor.state = 'wander';
        actor.stateTimer = 4.0;
      }
    }

    if (actor.stateTimer <= 0) {
      const r = deterministicFrac(elapsed * 2.1 + actor.x + actor.z);
      actor.state = sp.maxGroupSize > 2 ? 'school' : 'wander';
      actor.stateTimer = 3.2 + r * 4.5;
      const a = r * Math.PI * 2;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * 16;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 16;
    }

    if (actor.state === 'hunt' && sp.attackDamage > 0 && actor.attackCooldown <= 0) {
      if (player.active && pDist3 <= sp.attackRange && player.y <= actor.targetWaterSurfaceY + 1.0) {
        actor.attackCooldown = sp.attackCooldown;
        attacks.push({
          attackerId: actor.id,
          speciesId: actor.speciesId,
          damage: sp.attackDamage,
          x: actor.x,
          y: actor.y,
          z: actor.z,
        });
      } else if (preyTarget && Math.hypot(preyTarget.x - actor.x, preyTarget.z - actor.z) <= sp.attackRange) {
        actor.attackCooldown = sp.attackCooldown;
        this.damageActor(preyTarget.id, sp.attackDamage, actor.x, actor.z);
      }
    }

    // 2. Boids schooling steering + current drift
    let steerX = actor.wanderTargetX - actor.x;
    let steerZ = actor.wanderTargetZ - actor.z;
    const len = Math.hypot(steerX, steerZ) || 1;
    steerX /= len;
    steerZ /= len;

    if (actor.state === 'school') {
      let cohX = 0;
      let cohZ = 0;
      let aliX = 0;
      let aliZ = 0;
      let count = 0;
      for (let i = 0; i < nearPool.length; i++) {
        const other = nearPool[i];
        if (!other.alive || other.id === actor.id || other.speciesId !== actor.speciesId) continue;
        const dx = other.x - actor.x;
        const dz = other.z - actor.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 196) continue;
        const d = Math.sqrt(dSq) || 0.1;
        if (d < 1.25) {
          steerX -= (dx / d) * 1.4;
          steerZ -= (dz / d) * 1.4;
        } else {
          cohX += other.x;
          cohZ += other.z;
          aliX += Math.sin(other.yaw);
          aliZ += Math.cos(other.yaw);
          count++;
        }
      }
      if (count > 0) {
        const cx = cohX / count - actor.x;
        const cz = cohZ / count - actor.z;
        const cLen = Math.hypot(cx, cz) || 1;
        steerX += (cx / cLen) * 0.55 + (aliX / count) * 0.45;
        steerZ += (cz / cLen) * 0.55 + (aliZ / count) * 0.45;
      }
    }

    const sLen = Math.hypot(steerX, steerZ) || 1;
    steerX /= sLen;
    steerZ /= sLen;

    const speed =
      actor.state === 'flee' || actor.state === 'hunt' ? sp.sprintSpeed : sp.cruiseSpeed;
    const desiredYaw = yawFromDelta(steerX, steerZ);
    actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);

    const probeDist = Math.max(1.5, speed * 0.4);
    const nx = actor.x + Math.sin(actor.yaw) * speed * dt;
    const nz = actor.z + Math.cos(actor.yaw) * speed * dt;
    const probeX = actor.x + Math.sin(actor.yaw) * probeDist;
    const probeZ = actor.z + Math.cos(actor.yaw) * probeDist;

    const wProbe = this.world.sampleWaterAt(probeX, probeZ, elapsed);
    const validWater =
      wProbe.hasWater &&
      wProbe.depth >= Math.max(0.55, sp.minWaterDepth * 0.85) &&
      wProbe.salinity >= sp.minSalinity - 0.1 &&
      wProbe.salinity <= sp.maxSalinity + 0.1;

    if (validWater) {
      const wHere = this.world.sampleWaterAt(nx, nz, elapsed);
      if (wHere.hasWater && wHere.depth >= 0.5) {
        actor.x = nx;
        actor.z = nz;
        actor.targetWaterSurfaceY = wHere.surfaceY;
        actor.targetWaterBedY = wHere.bedY;
        const minSafeY = wHere.bedY + Math.max(0.45, sp.height * 0.65);
        const maxSafeY = wHere.surfaceY - Math.max(0.32, sp.height * 0.55);
        const desiredY =
          actor.state === 'hunt'
            ? clamp(actor.wanderTargetY, minSafeY, maxSafeY)
            : clamp(
                (minSafeY + maxSafeY) * 0.5 + Math.sin(elapsed * 0.9 + actor.animPhase) * 0.6,
                minSafeY,
                maxSafeY,
              );
        actor.y = expDamp(actor.y, desiredY, 3.5, dt);
        actor.pitch = clamp((desiredY - actor.y) * 0.45, -0.45, 0.45);
      }
    } else {
      // Turn smoothly back toward safe water home
      actor.yaw = dampAngle(
        actor.yaw,
        yawFromDelta(actor.homeX - actor.x, actor.homeZ - actor.z),
        sp.turnRate * 1.4,
        dt,
      );
      actor.wanderTargetX = actor.homeX;
      actor.wanderTargetZ = actor.homeZ;
    }

    actor.animPhase += dt * (speed * 3.1);
  }

  private stepFlyingAI(
    actor: FaunaActor,
    sp: FaunaSpeciesDef,
    dt: number,
    elapsed: number,
    player: FaunaPlayerPerception,
    playerDetected: boolean,
    pDist: number,
    hasThreat: boolean,
    threatX: number,
    threatZ: number,
    attacks: FaunaAttackEvent[],
  ): void {
    const geoHere = this.world.sampleAt(actor.x, actor.z);
    const waterHere = this.world.sampleWaterAt(actor.x, actor.z, elapsed, geoHere.elevation);
    const floorSurface = Math.max(
      Math.round(geoHere.elevation) + 1,
      waterHere.hasWater ? waterHere.surfaceY : -999,
    );

    // 1. Perch / Takeoff / Land / Fly / Defend transitions
    if (actor.state === 'perch') {
      actor.bank = expDamp(actor.bank, 0, 8, dt);
      actor.pitch = expDamp(actor.pitch, 0, 8, dt);
      actor.animPhase += dt * 1.4;
      if (hasThreat || (playerDetected && pDist < Math.max(8, sp.fleeRadius)) || actor.stateTimer <= 0) {
        actor.state = 'takeoff';
        actor.stateTimer = 1.1;
        const awayYaw = hasThreat
          ? yawFromDelta(actor.x - threatX, actor.z - threatZ)
          : deterministicFrac(elapsed + actor.x) * Math.PI * 2;
        actor.yaw = awayYaw;
        actor.wanderTargetX = actor.x + Math.sin(awayYaw) * 26;
        actor.wanderTargetZ = actor.z + Math.cos(awayYaw) * 26;
      }
      return;
    }

    if (actor.state === 'takeoff') {
      actor.animPhase += dt * 13.5;
      actor.x += Math.sin(actor.yaw) * sp.cruiseSpeed * 0.85 * dt;
      actor.z += Math.cos(actor.yaw) * sp.cruiseSpeed * 0.85 * dt;
      const targetCruiseY = floorSurface + sp.flightAltitudeMin + 2.5;
      actor.y = expDamp(actor.y, targetCruiseY, 4.2, dt);
      actor.pitch = 0.28;
      if (actor.stateTimer <= 0 || actor.y >= targetCruiseY - 1.0) {
        actor.state = 'fly';
        actor.stateTimer = 8.0 + deterministicFrac(actor.z + elapsed) * 7.0;
      }
      return;
    }

    if (actor.state === 'land') {
      actor.animPhase += dt * 10.0;
      const landY = Math.round(geoHere.elevation) + 1;
      if (waterHere.hasWater && waterHere.depth > 0.15) {
        actor.state = 'fly';
        actor.stateTimer = 6.0;
        return;
      }
      actor.x = expDamp(actor.x, actor.wanderTargetX, 2.2, dt);
      actor.z = expDamp(actor.z, actor.wanderTargetZ, 2.2, dt);
      actor.y = expDamp(actor.y, landY, 3.2, dt);
      actor.pitch = -0.22;
      actor.bank = expDamp(actor.bank, 0, 6, dt);
      if (Math.abs(actor.y - landY) < 0.28 || actor.stateTimer <= 0) {
        actor.y = landY;
        actor.pitch = 0;
        actor.state = 'perch';
        actor.stateTimer = 4.5 + deterministicFrac(actor.x + elapsed) * 5.0;
      }
      return;
    }

    // Active flight (`fly` or `defend`)
    if ((sp.temperament === 'territorial' || sp.temperament === 'extraordinary') && playerDetected && pDist <= sp.aggroRadius) {
      actor.state = 'defend';
      actor.stateTimer = 2.4;
      actor.wanderTargetX = player.x;
      actor.wanderTargetZ = player.z;
    } else if (actor.state === 'defend' && actor.stateTimer <= 0) {
      actor.state = 'fly';
      actor.stateTimer = 7.0;
    }

    if (actor.state === 'defend' && sp.attackDamage > 0 && actor.attackCooldown <= 0) {
      const dist3 = Math.hypot(player.x - actor.x, player.y + 1.1 - actor.y, player.z - actor.z);
      if (dist3 <= sp.attackRange) {
        actor.attackCooldown = sp.attackCooldown;
        attacks.push({
          attackerId: actor.id,
          speciesId: actor.speciesId,
          damage: sp.attackDamage,
          x: actor.x,
          y: actor.y,
          z: actor.z,
        });
      }
    }

    if (actor.stateTimer <= 0) {
      const roll = deterministicFrac(elapsed * 1.9 + actor.x + actor.z);
      if (
        sp.temperament !== 'extraordinary' &&
        roll < 0.16 &&
        !waterHere.hasWater &&
        !geoHere.isOcean &&
        estimateTerrainSlope(actor.x, actor.z, this.world.tectonics, 2.0) < 0.42
      ) {
        actor.state = 'land';
        actor.stateTimer = 3.2;
        actor.wanderTargetX = actor.x;
        actor.wanderTargetZ = actor.z;
        return;
      }
      const a = roll * Math.PI * 2;
      const r = 18 + roll * 22;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * r;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * r;
      actor.stateTimer = 4.5 + roll * 5.0;
    }

    const dx = actor.wanderTargetX - actor.x;
    const dz = actor.wanderTargetZ - actor.z;
    const d = Math.hypot(dx, dz);
    if (d < 4.5) {
      const a = deterministicFrac(elapsed * 2.3 + actor.animPhase) * Math.PI * 2;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * 26;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 26;
    }

    const speed = actor.state === 'defend' ? sp.sprintSpeed : sp.cruiseSpeed;
    const desiredYaw = yawFromDelta(dx, dz);
    const prevYaw = actor.yaw;
    actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);
    let yawDelta = actor.yaw - prevYaw;
    if (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    if (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    actor.bank = expDamp(actor.bank, clamp(-yawDelta * 3.8, -0.62, 0.62), 6.5, dt);

    actor.x += Math.sin(actor.yaw) * speed * dt;
    actor.z += Math.cos(actor.yaw) * speed * dt;

    // Look ahead along flight path so birds climb smoothly over hills and ridges
    const aheadX = actor.x + Math.sin(actor.yaw) * 10;
    const aheadZ = actor.z + Math.cos(actor.yaw) * 10;
    const aheadFloor = Math.max(
      floorSurface,
      this.world.getElevationAt(aheadX, aheadZ),
    );
    const midAlt = (sp.flightAltitudeMin + sp.flightAltitudeMax) * 0.5;
    const desiredY =
      actor.state === 'defend'
        ? Math.max(aheadFloor + 1.8, player.y + 1.6)
        : aheadFloor + midAlt + Math.sin(elapsed * 0.8 + actor.animPhase) * 1.6;

    const prevY = actor.y;
    actor.y = expDamp(actor.y, desiredY, 2.8, dt);
    actor.pitch = clamp((actor.y - prevY) / Math.max(0.01, speed * dt) * 0.55, -0.45, 0.45);
    actor.animPhase += dt * (actor.state === 'defend' ? 12.5 : 8.5);
  }
}
