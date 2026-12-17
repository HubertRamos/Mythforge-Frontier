import { clamp, dampAngle, expDamp, yawFromDelta } from '../core/math';
import { estimateTerrainSlope, evaluateEcosystem } from '../world/ecosystemGenerator';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  FAUNA_CATALOG,
  FaunaBehaviorState,
  FaunaSpeciesDef,
  FaunaSpeciesId,
} from './faunaCatalog';
import {
  computeActivityWeight,
  computeTargetDetection,
  evaluateHabitatSuitability,
  evaluateSpeciesRelation,
  FAUNA_ECOLOGY_PROFILES,
  FaunaBiologicalNeeds,
  FaunaPersonality,
  findNearbyEcologicalResource,
  HabitatSuitability,
  updateBiologicalNeeds,
} from './faunaEcology';
import {
  collectChunkTrunkObstacles,
  createInitialNeedsAndPersonality,
  FAUNA_REGION_SIZE,
  FaunaActor,
  faunaRegionKey,
  findEligibleSpeciesAt,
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
  cachedUnloadedRegions: number;
  totalActors: number;
  nearCount: number;
  midCount: number;
  farCount: number;
  terrestrialCount: number;
  aquaticCount: number;
  flyingCount: number;
  paused: boolean;
}

export interface FaunaStepResult {
  attacks: FaunaAttackEvent[];
}

export type GroundHeightSampler = (x: number, z: number, refY: number) => number;

interface PersistedFaunaSnapshot {
  id: string;
  groupId: string;
  speciesId: FaunaSpeciesId;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  yaw: number;
  scale: number;
  hp: number;
  state: FaunaBehaviorState;
  needs: FaunaBiologicalNeeds;
  personality: FaunaPersonality;
  habitatSuitability: HabitatSuitability;
  targetWaterSurfaceY: number;
  targetWaterBedY: number;
  isDevSpawn?: boolean;
}

interface PersistedFaunaRegionState {
  regionKey: string;
  savedAtElapsed: number;
  actors: PersistedFaunaSnapshot[];
}

function deterministicFrac(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Living ecosystem simulation engine managing 64m regions, 4-tier LOD simulation
 * (near / mid / far / unloaded cache), biological needs, FOV+hearing+memory perception,
 * herd alarm & wolf pack flanking, bear foraging/fishing, and eagle 3D aerial stoop hunting.
 */
export class FaunaManager {
  private readonly world: WorldGeographicModel;
  private readonly regions = new Map<string, FaunaActor[]>();
  private readonly ecologicalRegionCache = new Map<string, PersistedFaunaRegionState>();
  private readonly actorsById = new Map<string, FaunaActor>();
  private readonly obstacleCache = new Map<string, VegTrunkObstacle[]>();
  private readonly spawnExclusion?: { x: number; z: number; radius: number };

  private lastCenterRx = Number.NaN;
  private lastCenterRz = Number.NaN;
  private lastRegionRadius = -1;
  private farTickAccum = 0;
  private midTickAccum = 0;
  private lastElapsed = 0;
  private lastTimeOfDay = 0.5;
  private paused = false;
  private devSpawnSeq = 0;
  private readonly reusableAttacks: FaunaAttackEvent[] = [];
  private readonly reusableNearPool: FaunaActor[] = [];
  private readonly reusableStepResult: FaunaStepResult = { attacks: this.reusableAttacks };

  public stats: FaunaSimulationStats = {
    loadedRegions: 0,
    cachedUnloadedRegions: 0,
    totalActors: 0,
    nearCount: 0,
    midCount: 0,
    farCount: 0,
    terrestrialCount: 0,
    aquaticCount: 0,
    flyingCount: 0,
    paused: false,
  };

  constructor(
    world: WorldGeographicModel,
    spawnExclusion?: { x: number; z: number; radius: number },
  ) {
    this.world = world;
    this.spawnExclusion = spawnExclusion;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.stats.paused = paused;
  }

  public getLastTimeOfDay(): number {
    return this.lastTimeOfDay;
  }

  public getAllActors(): IterableIterator<FaunaActor> {
    return this.actorsById.values();
  }

  public getActorById(id: string): FaunaActor | undefined {
    return this.actorsById.get(id);
  }

  public getPersistedRegionCacheSize(): number {
    return this.ecologicalRegionCache.size;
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

  /**
   * Spawns a living individual near `(x, z)` cleanly snapped to terrain/water/sky height.
   * Used by ecosystem test tools and scenarios.
   */
  public spawnActorNear(
    speciesId: FaunaSpeciesId,
    x: number,
    z: number,
    options?: {
      groupId?: string;
      initialState?: FaunaBehaviorState;
      hunger?: number;
      thirst?: number;
      fatigue?: number;
      isDevSpawn?: boolean;
      yaw?: number;
    },
  ): FaunaActor {
    const sp = FAUNA_CATALOG[speciesId];
    const rx = Math.floor(x / FAUNA_REGION_SIZE);
    const rz = Math.floor(z / FAUNA_REGION_SIZE);
    const rKey = faunaRegionKey(rx, rz);

    // Find clear point if terrestrial inside solid trunk
    let spawnX = x;
    let spawnZ = z;
    if (sp.domain === 'terrestrial') {
      for (let attempt = 0; attempt < 8; attempt++) {
        const ang = attempt * (Math.PI / 4);
        const rad = attempt === 0 ? 0 : 1.8 + attempt * 0.5;
        const tx = x + Math.cos(ang) * rad;
        const tz = z + Math.sin(ang) * rad;
        if (this.canTerrestrialStepTo(tx, tz, sp)) {
          spawnX = tx;
          spawnZ = tz;
          break;
        }
      }
    }

    const geo = this.world.sampleAt(spawnX, spawnZ);
    const water = this.world.sampleWaterAt(spawnX, spawnZ, 0, geo.elevation);
    const slope = estimateTerrainSlope(spawnX, spawnZ, this.world.tectonics, 2.0);
    const eco = evaluateEcosystem(spawnX, spawnZ, this.world.tectonics, geo, slope);

    let spawnY = Math.round(geo.elevation) + 1;
    let initialState: FaunaBehaviorState = options?.initialState ?? 'idle';
    if (sp.domain === 'aquatic') {
      const surf = water.hasWater ? water.baseSurfaceY : spawnY + 3;
      spawnY = Math.min(surf - 0.6, geo.elevation + 1.0);
      if (!options?.initialState) initialState = 'school';
    } else if (sp.domain === 'flying') {
      const floor = Math.max(spawnY, water.hasWater ? water.baseSurfaceY : -999);
      if (initialState !== 'perch') {
        spawnY = floor + (sp.flightAltitudeMin + sp.flightAltitudeMax) * 0.5;
        if (!options?.initialState) initialState = 'fly';
      }
    }

    const seq = ++this.devSpawnSeq;
    const { needs, personality } = createInitialNeedsAndPersonality(
      deterministicFrac(seq * 1.37),
      deterministicFrac(seq * 2.71),
      deterministicFrac(seq * 3.19),
    );
    if (options?.hunger !== undefined) needs.hunger = clamp(options.hunger, 0, 100);
    if (options?.thirst !== undefined) needs.thirst = clamp(options.thirst, 0, 100);
    if (options?.fatigue !== undefined) needs.fatigue = clamp(options.fatigue, 0, 100);

    const suit = evaluateHabitatSuitability(
      speciesId,
      eco.primary,
      eco.temperature,
      water.hasWater ? water.depth : 0,
      geo.isOcean,
    );

    const yaw = options?.yaw ?? deterministicFrac(seq * 4.13) * Math.PI * 2;
    const actor: FaunaActor = {
      id: `dev_fauna:${speciesId}:${seq}`,
      groupId: options?.groupId ?? `devgrp:${speciesId}:${seq}`,
      speciesId,
      domain: sp.domain,
      regionX: rx,
      regionZ: rz,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      homeX: spawnX,
      homeY: spawnY,
      homeZ: spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      pitch: 0,
      bank: 0,
      scale: (sp.scaleRange[0] + sp.scaleRange[1]) * 0.5,
      hp: sp.maxHp,
      maxHp: sp.maxHp,
      alive: true,
      koTimer: 0,
      state: initialState,
      stateTimer: 4.5,
      attackCooldown: 0,
      hitFlashTimer: 0,
      alertness: 0,
      animPhase: seq * 0.7,
      wanderTargetX: spawnX + Math.sin(yaw) * 8,
      wanderTargetY: spawnY,
      wanderTargetZ: spawnZ + Math.cos(yaw) * 8,
      targetWaterSurfaceY: water.hasWater ? water.baseSurfaceY : 0,
      targetWaterBedY: geo.elevation,
      tier: 'near',
      needs,
      personality,
      habitatSuitability: suit,
      perceivedTargetId: null,
      perceivedTargetLabel: null,
      threatMemoryTimer: 0,
      lastThreatSourceX: spawnX,
      lastThreatSourceZ: spawnZ,
      manualStateOverride: null,
      decisionCooldown: 0,
      chaseElapsed: 0,
      isDevSpawn: options?.isDevSpawn ?? true,
    };

    let list = this.regions.get(rKey);
    if (!list) {
      list = [];
      this.regions.set(rKey, list);
    }
    list.push(actor);
    this.actorsById.set(actor.id, actor);
    this.stats.totalActors = this.actorsById.size;
    return actor;
  }

  public despawnDevActors(): number {
    let removed = 0;
    for (const [id, actor] of this.actorsById) {
      if (!actor.isDevSpawn) continue;
      this.actorsById.delete(id);
      const list = this.regions.get(faunaRegionKey(actor.regionX, actor.regionZ));
      if (list) {
        const idx = list.indexOf(actor);
        if (idx >= 0) list.splice(idx, 1);
      }
      removed++;
    }
    return removed;
  }

  public setActorStateOverride(
    actorId: string,
    state: FaunaBehaviorState | null,
  ): boolean {
    const actor = this.actorsById.get(actorId);
    if (!actor || !actor.alive) return false;
    actor.manualStateOverride = state;
    if (state) {
      actor.state = state;
      actor.stateTimer = 8.0;
    }
    return true;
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

  private saveRegionToCache(rKey: string, list: readonly FaunaActor[]): void {
    const snapshots: PersistedFaunaSnapshot[] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.hp <= 0) continue; // Killed individuals stay gone on reload
      snapshots.push({
        id: a.id,
        groupId: a.groupId,
        speciesId: a.speciesId,
        x: a.x,
        y: a.y,
        z: a.z,
        homeX: a.homeX,
        homeY: a.homeY,
        homeZ: a.homeZ,
        yaw: a.yaw,
        scale: a.scale,
        hp: a.hp,
        state: a.state,
        needs: { ...a.needs },
        personality: { ...a.personality },
        habitatSuitability: a.habitatSuitability,
        targetWaterSurfaceY: a.targetWaterSurfaceY,
        targetWaterBedY: a.targetWaterBedY,
        isDevSpawn: a.isDevSpawn,
      });
    }
    if (this.ecologicalRegionCache.size > 240) {
      const firstKey = this.ecologicalRegionCache.keys().next().value;
      if (firstKey) this.ecologicalRegionCache.delete(firstKey);
    }
    this.ecologicalRegionCache.set(rKey, {
      regionKey: rKey,
      savedAtElapsed: this.lastElapsed,
      actors: snapshots,
    });
  }

  private restoreRegionFromCache(rx: number, rz: number, cached: PersistedFaunaRegionState): FaunaActor[] {
    const dtOffline = Math.max(0, Math.min(180, this.lastElapsed - cached.savedAtElapsed));
    const restored: FaunaActor[] = [];
    for (let i = 0; i < cached.actors.length; i++) {
      const s = cached.actors[i];
      const sp = FAUNA_CATALOG[s.speciesId];
      const needs: FaunaBiologicalNeeds = {
        hunger: clamp(s.needs.hunger + dtOffline * 0.25, 0, 85),
        thirst: clamp(s.needs.thirst + dtOffline * 0.25, 0, 85),
        fatigue: clamp(s.needs.fatigue - dtOffline * 0.3, 0, 80),
        fear: 0,
        territorialStress: 0,
      };
      restored.push({
        id: s.id,
        groupId: s.groupId,
        speciesId: s.speciesId,
        domain: sp.domain,
        regionX: rx,
        regionZ: rz,
        x: s.x,
        y: s.y,
        z: s.z,
        homeX: s.homeX,
        homeY: s.homeY,
        homeZ: s.homeZ,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: s.yaw,
        pitch: 0,
        bank: 0,
        scale: s.scale,
        hp: s.hp,
        maxHp: sp.maxHp,
        alive: true,
        koTimer: 0,
        state: s.state,
        stateTimer: 2.5,
        attackCooldown: 0,
        hitFlashTimer: 0,
        alertness: 0,
        animPhase: i * 0.8,
        wanderTargetX: s.x + Math.sin(s.yaw) * 6,
        wanderTargetY: s.y,
        wanderTargetZ: s.z + Math.cos(s.yaw) * 6,
        targetWaterSurfaceY: s.targetWaterSurfaceY,
        targetWaterBedY: s.targetWaterBedY,
        tier: 'far',
        needs,
        personality: { ...s.personality },
        habitatSuitability: s.habitatSuitability,
        perceivedTargetId: null,
        perceivedTargetLabel: null,
        threatMemoryTimer: 0,
        lastThreatSourceX: s.x,
        lastThreatSourceZ: s.z,
        manualStateOverride: null,
        decisionCooldown: 0.2,
        chaseElapsed: 0,
        isDevSpawn: s.isDevSpawn,
      });
    }
    return restored;
  }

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
        this.saveRegionToCache(rKey, list);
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

        const cached = this.ecologicalRegionCache.get(rKey);
        const actors = cached
          ? this.restoreRegionFromCache(rx, rz, cached)
          : generateFaunaRegion(
              rx,
              rz,
              this.world,
              this.getChunkObstacles,
              this.spawnExclusion,
            );
        this.regions.set(rKey, actors);
        for (let i = 0; i < actors.length; i++) {
          this.actorsById.set(actors[i].id, actors[i]);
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
    actor.lastThreatSourceX = sourceX;
    actor.lastThreatSourceZ = sourceZ;
    actor.threatMemoryTimer =
      FAUNA_ECOLOGY_PROFILES[actor.speciesId]?.perception.alertMemorySeconds ?? 8;

    if (actor.hp <= 0) {
      actor.alive = false;
      actor.koTimer = 2.6;
      actor.vx = 0;
      actor.vy = 0;
      actor.vz = 0;
      return { hit: true, killed: true, appliedDamage: applied };
    }

    const sp = FAUNA_CATALOG[actor.speciesId];
    if (
      sp.temperament === 'timid' ||
      sp.temperament === 'peaceful' ||
      (actor.speciesId === 'wild_boar' && actor.hp < sp.maxHp * 0.3)
    ) {
      const awayX = actor.x - sourceX;
      const awayZ = actor.z - sourceZ;
      const len = Math.hypot(awayX, awayZ) || 1;
      actor.needs.fear = clamp(actor.needs.fear + 60, 0, 100);
      actor.state = actor.domain === 'flying' ? 'fly' : 'flee';
      actor.stateTimer = 4.6;
      actor.wanderTargetX = actor.x + (awayX / len) * 28;
      actor.wanderTargetZ = actor.z + (awayZ / len) * 28;
      actor.perceivedTargetId = 'threat';
      actor.perceivedTargetLabel = 'Ameaça (Agressão)';
      this.propagateHerdAlarm(actor, sourceX, sourceZ);
    } else if (
      sp.temperament === 'territorial' ||
      sp.temperament === 'predator' ||
      sp.temperament === 'extraordinary'
    ) {
      actor.needs.territorialStress = clamp(actor.needs.territorialStress + 50, 0, 100);
      actor.state = sp.temperament === 'territorial' ? 'defend' : 'hunt';
      actor.stateTimer = 6.0;
      actor.wanderTargetX = sourceX;
      actor.wanderTargetZ = sourceZ;
      actor.perceivedTargetId = 'attacker';
      actor.perceivedTargetLabel = 'Invasor';
    }

    return { hit: true, killed: false, appliedDamage: applied };
  }

  private propagateHerdAlarm(sourceActor: FaunaActor, threatX: number, threatZ: number): void {
    const profile = FAUNA_ECOLOGY_PROFILES[sourceActor.speciesId];
    if (profile.socialMode !== 'herd' && profile.socialMode !== 'sounder') return;

    const alarmRadSq = 22 * 22;
    for (let i = 0; i < this.reusableNearPool.length; i++) {
      const ally = this.reusableNearPool[i];
      if (!ally.alive || ally.id === sourceActor.id) continue;
      if (ally.speciesId !== sourceActor.speciesId) continue;
      const dx = ally.x - sourceActor.x;
      const dz = ally.z - sourceActor.z;
      if (dx * dx + dz * dz > alarmRadSq) continue;

      ally.alertness = Math.max(ally.alertness, 0.9);
      ally.needs.fear = Math.max(ally.needs.fear, 65);
      ally.threatMemoryTimer = Math.max(ally.threatMemoryTimer, 6.0);
      ally.lastThreatSourceX = threatX;
      ally.lastThreatSourceZ = threatZ;
      ally.perceivedTargetId = sourceActor.perceivedTargetId ?? 'herd_alarm';
      ally.perceivedTargetLabel = 'Alarme do Rebanho';

      if (ally.domain === 'flying') {
        if (ally.state === 'perch') ally.state = 'takeoff';
      } else {
        const ax = ally.x - threatX;
        const az = ally.z - threatZ;
        const len = Math.hypot(ax, az) || 1;
        ally.state = 'flee';
        ally.stateTimer = Math.max(ally.stateTimer, 3.2);
        ally.wanderTargetX = ally.x + (ax / len) * 22;
        ally.wanderTargetZ = ally.z + (az / len) * 22;
      }
    }
  }

  /**
   * Advances region streaming, 4-tier LOD simulation, biological needs, and ecological AI.
   */
  public step(
    dt: number,
    focusX: number,
    focusZ: number,
    player: FaunaPlayerPerception,
    elapsed: number,
    voxelGroundLookup?: GroundHeightSampler,
    isSoftwareGl = false,
    timeOfDay = 0.5,
  ): FaunaStepResult {
    const attacks = this.reusableAttacks;
    attacks.length = 0;
    this.lastElapsed = elapsed;
    this.lastTimeOfDay = timeOfDay;

    const safeDt = clamp(dt, 0.001, 0.08);
    const crx = Math.floor(focusX / FAUNA_REGION_SIZE);
    const crz = Math.floor(focusZ / FAUNA_REGION_SIZE);
    this.syncActiveRegions(crx, crz, isSoftwareGl ? 3 : 4);

    // Count actors & tiers even when paused so debug UI stays accurate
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

    if (!this.paused) {
      this.midTickAccum += safeDt;
      const stepMid = this.midTickAccum >= 0.08;
      const midDt = stepMid ? this.midTickAccum : 0;
      if (stepMid) this.midTickAccum = 0;

      this.farTickAccum += safeDt;
      const stepFar = this.farTickAccum >= 0.4;
      const farDt = stepFar ? this.farTickAccum : 0;
      if (stepFar) this.farTickAccum = 0;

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
        actor.threatMemoryTimer = Math.max(0, actor.threatMemoryTimer - safeDt);

        if (actor.tier === 'far') {
          if (stepFar) {
            this.stepLightweightDrift(actor, farDt, elapsed, timeOfDay);
          }
          continue;
        }

        if (actor.tier === 'mid') {
          if (stepMid) {
            this.stepMidTier(actor, midDt, elapsed, timeOfDay);
          }
          continue;
        }

        const sp = FAUNA_CATALOG[actor.speciesId];
        this.stepNearTierActor(
          actor,
          sp,
          safeDt,
          elapsed,
          timeOfDay,
          player,
          nearPool,
          voxelGroundLookup,
          attacks,
        );
      }
    }

    this.stats.loadedRegions = this.regions.size;
    this.stats.cachedUnloadedRegions = this.ecologicalRegionCache.size;
    this.stats.totalActors = this.actorsById.size;
    this.stats.nearCount = nearCount;
    this.stats.midCount = midCount;
    this.stats.farCount = farCount;
    this.stats.terrestrialCount = terrestrialCount;
    this.stats.aquaticCount = aquaticCount;
    this.stats.flyingCount = flyingCount;
    this.stats.paused = this.paused;

    return this.reusableStepResult;
  }

  private stepLightweightDrift(
    actor: FaunaActor,
    dt: number,
    elapsed: number,
    timeOfDay: number,
  ): void {
    const sp = FAUNA_CATALOG[actor.speciesId];
    const profile = FAUNA_ECOLOGY_PROFILES[actor.speciesId];
    const activity = computeActivityWeight(profile.activitySchedule, timeOfDay);
    updateBiologicalNeeds(actor.needs, actor.personality, actor.state, dt * 0.5, activity, false);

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

  private stepMidTier(
    actor: FaunaActor,
    dt: number,
    elapsed: number,
    timeOfDay: number,
  ): void {
    const sp = FAUNA_CATALOG[actor.speciesId];
    const profile = FAUNA_ECOLOGY_PROFILES[actor.speciesId];
    const activity = computeActivityWeight(profile.activitySchedule, timeOfDay);
    updateBiologicalNeeds(actor.needs, actor.personality, actor.state, dt * 0.7, activity, false);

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
          : activity < 0.35 || actor.needs.fatigue > 70
            ? 'rest'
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
    timeOfDay: number,
    player: FaunaPlayerPerception,
    nearPool: readonly FaunaActor[],
    voxelGroundLookup: GroundHeightSampler | undefined,
    attacks: FaunaAttackEvent[],
  ): void {
    const profile = FAUNA_ECOLOGY_PROFILES[actor.speciesId];
    const activityWeight = computeActivityWeight(profile.activitySchedule, timeOfDay);
    actor.stateTimer -= dt;
    actor.decisionCooldown -= dt;

    // 1. Perception: sight cone + 360° hearing + movement noise + recent threat memory
    const pDx = player.x - actor.x;
    const pDy = player.y - actor.y;
    const pDz = player.z - actor.z;
    const pDist = Math.hypot(pDx, pDz);
    const pDist3 = Math.hypot(pDx, pDy, pDz);
    const noiseBonus = player.isAttacking ? 7.5 : player.speed > 5.5 ? 4.5 : 0;

    const playerSense = player.active
      ? computeTargetDetection(
          actor.x,
          actor.z,
          actor.yaw,
          profile,
          player.x,
          player.z,
          noiseBonus,
          timeOfDay,
        )
      : { detected: false, bySight: false, byHearing: false, distance: Infinity };

    const playerDetected =
      player.active &&
      (playerSense.detected || pDist <= Math.max(sp.attackRange + 1.5, 3.0)) &&
      (actor.domain !== 'aquatic' || player.isUnderwater || player.y <= actor.targetWaterSurfaceY + 1.2);

    // Evaluate other creatures (predators, prey, pack allies, rivals)
    let threatX = 0;
    let threatZ = 0;
    let hasThreat = false;
    let threatDist = Infinity;
    let threatLabel: string | null = null;
    let threatId: string | null = null;

    let preyTarget: FaunaActor | null = null;
    let bestPreyDist = profile.perception.sightDistance + 6;
    let packTargetX: number | null = null;
    let packTargetZ: number | null = null;
    let packMateIndex = 0;

    if (sp.temperament === 'timid' || sp.temperament === 'peaceful') {
      if (playerDetected && pDist <= sp.fleeRadius + noiseBonus * 0.6) {
        hasThreat = true;
        threatX = player.x;
        threatZ = player.z;
        threatDist = pDist;
        threatId = 'player';
        threatLabel = 'Jogador';
      }
      for (let i = 0; i < nearPool.length; i++) {
        const other = nearPool[i];
        if (!other.alive || other.id === actor.id) continue;
        const relation = evaluateSpeciesRelation(actor.speciesId, other.speciesId);
        const osp = FAUNA_CATALOG[other.speciesId];
        if (relation !== 'predator' && osp.temperament !== 'predator') continue;
        if (other.domain !== actor.domain && !(actor.speciesId === 'meadow_hare' && other.speciesId === 'highland_eagle')) {
          continue;
        }
        const sense = computeTargetDetection(
          actor.x,
          actor.z,
          actor.yaw,
          profile,
          other.x,
          other.z,
          other.state === 'hunt' || other.state === 'dive' ? 4 : 0,
          timeOfDay,
        );
        if (sense.detected && sense.distance < Math.max(12, sp.fleeRadius) && sense.distance < threatDist) {
          hasThreat = true;
          threatX = other.x;
          threatZ = other.z;
          threatDist = sense.distance;
          threatId = other.id;
          threatLabel = osp.name;
        }
      }
    }

    // Memory keeps timid prey vigilant briefly after losing direct sight of threat
    if (!hasThreat && actor.threatMemoryTimer > 0 && (sp.temperament === 'timid' || sp.temperament === 'peaceful')) {
      const memDist = Math.hypot(actor.lastThreatSourceX - actor.x, actor.lastThreatSourceZ - actor.z);
      if (memDist < 20) {
        hasThreat = true;
        threatX = actor.lastThreatSourceX;
        threatZ = actor.lastThreatSourceZ;
        threatDist = memDist;
        threatId = 'memory';
        threatLabel = 'Ameaça Recente';
      }
    }

    // Predators & Raptors look for natural prey species
    if (profile.preySpecies.length > 0 && (sp.temperament === 'predator' || actor.speciesId === 'highland_eagle' || actor.speciesId === 'brown_bear')) {
      for (let i = 0; i < nearPool.length; i++) {
        const other = nearPool[i];
        if (!other.alive || other.id === actor.id) continue;
        const relation = evaluateSpeciesRelation(actor.speciesId, other.speciesId);
        if (relation !== 'prey') continue;
        // Bears only pursue fish/prey when hungry, wolves hunt actively or when hungry
        if (actor.speciesId === 'brown_bear' && actor.needs.hunger < 38 && actor.manualStateOverride !== 'hunt') {
          continue;
        }
        const sense = computeTargetDetection(
          actor.x,
          actor.z,
          actor.yaw,
          profile,
          other.x,
          other.z,
          other.state === 'flee' ? 4 : 0,
          timeOfDay,
        );
        if (sense.detected && sense.distance < bestPreyDist) {
          bestPreyDist = sense.distance;
          preyTarget = other;
        }
      }

      // Wolf pack coordination: share hunt target with nearby packmates
      if (profile.socialMode === 'pack') {
        for (let i = 0; i < nearPool.length; i++) {
          const mate = nearPool[i];
          if (!mate.alive || mate.id === actor.id || mate.speciesId !== actor.speciesId) continue;
          const dMate = Math.hypot(mate.x - actor.x, mate.z - actor.z);
          if (dMate < 26 && mate.state === 'hunt') {
            if (mate.id < actor.id) packMateIndex++;
            if (!preyTarget) {
              packTargetX = mate.wanderTargetX;
              packTargetZ = mate.wanderTargetZ;
            }
          }
        }
      }
    }

    updateBiologicalNeeds(actor.needs, actor.personality, actor.state, dt, activityWeight, hasThreat);

    // 2. Manual state override support for ecosystem testing
    if (actor.manualStateOverride) {
      actor.state = actor.manualStateOverride;
    }

    // 3. Domain-specific AI execution
    if (actor.domain === 'flying') {
      this.stepFlyingAI(
        actor,
        sp,
        dt,
        elapsed,
        player,
        playerDetected,
        pDist,
        hasThreat,
        threatX,
        threatZ,
        preyTarget,
        attacks,
      );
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

    // 4. Terrestrial state transitions (Respect manualStateOverride when set)
    if (!actor.manualStateOverride) {
      if (hasThreat) {
        const wasFleeing = actor.state === 'flee';
        actor.alertness = Math.min(1, actor.alertness + dt * 3.5);
        actor.lastThreatSourceX = threatX;
        actor.lastThreatSourceZ = threatZ;
        actor.threatMemoryTimer = profile.perception.alertMemorySeconds;
        actor.perceivedTargetId = threatId;
        actor.perceivedTargetLabel = threatLabel;

        // Deer & Hare first brief alert if far (> 11m) unless already fleeing or threat very close
        if (!wasFleeing && threatDist > 12.5 && actor.state !== 'alert') {
          actor.state = 'alert';
          actor.stateTimer = 0.65;
          actor.yaw = dampAngle(actor.yaw, yawFromDelta(threatX - actor.x, threatZ - actor.z), sp.turnRate * 1.4, dt);
        } else {
          actor.state = 'flee';
          actor.stateTimer = Math.max(actor.stateTimer, 2.4);
          // Hare seeks nearby brush/tree cover when fleeing
          if (actor.speciesId === 'meadow_hare' && actor.decisionCooldown <= 0) {
            actor.decisionCooldown = 1.2;
            const cover = findNearbyEcologicalResource(actor.x, actor.z, 'cover', this.world, 22);
            if (cover && Math.hypot(cover.x - threatX, cover.z - threatZ) > threatDist * 0.75) {
              actor.wanderTargetX = cover.x;
              actor.wanderTargetZ = cover.z;
            } else {
              const ax = actor.x - threatX;
              const az = actor.z - threatZ;
              const len = Math.hypot(ax, az) || 1;
              actor.wanderTargetX = actor.x + (ax / len) * 22;
              actor.wanderTargetZ = actor.z + (az / len) * 22;
            }
          } else {
            const ax = actor.x - threatX;
            const az = actor.z - threatZ;
            const len = Math.hypot(ax, az) || 1;
            actor.wanderTargetX = actor.x + (ax / len) * 22;
            actor.wanderTargetZ = actor.z + (az / len) * 22;
          }
          if (!wasFleeing) {
            this.propagateHerdAlarm(actor, threatX, threatZ);
          }
        }
      } else if (sp.temperament === 'predator' || sp.temperament === 'extraordinary') {
        const chasePlayer =
          playerDetected && pDist <= sp.aggroRadius + noiseBonus * 0.4;
        const maxChase = Math.max(24, profile.maxChaseDistance);
        const homeDist = Math.hypot(actor.x - actor.homeX, actor.z - actor.homeZ);
        const shouldAbortChase =
          actor.state === 'hunt' &&
          (actor.chaseElapsed > 16 || homeDist > maxChase * 1.45) &&
          pDist > sp.attackRange + 2;

        if (shouldAbortChase) {
          actor.chaseElapsed = 0;
          actor.state = 'wander';
          actor.stateTimer = 4.5;
          actor.wanderTargetX = actor.homeX;
          actor.wanderTargetZ = actor.homeZ;
          actor.perceivedTargetId = null;
          actor.perceivedTargetLabel = null;
        } else if (chasePlayer) {
          actor.alertness = 1;
          actor.state = 'hunt';
          actor.stateTimer = 2.2;
          actor.chaseElapsed += dt;
          actor.perceivedTargetId = 'player';
          actor.perceivedTargetLabel = 'Jogador';
          // Pack flanking offset so wolves spread around target
          const flankAngle = packMateIndex > 0 ? (packMateIndex % 2 === 0 ? 0.65 : -0.65) : 0;
          const baseYaw = yawFromDelta(player.x - actor.x, player.z - actor.z) + flankAngle;
          const lead = packMateIndex > 0 && pDist > 4 ? 2.5 : 0;
          actor.wanderTargetX = player.x + Math.sin(baseYaw) * lead;
          actor.wanderTargetZ = player.z + Math.cos(baseYaw) * lead;
        } else if (preyTarget) {
          actor.alertness = 0.88;
          actor.state = 'hunt';
          actor.stateTimer = 2.2;
          actor.chaseElapsed += dt;
          actor.perceivedTargetId = preyTarget.id;
          actor.perceivedTargetLabel = FAUNA_CATALOG[preyTarget.speciesId].name;
          const flankAngle = packMateIndex > 0 ? (packMateIndex % 2 === 0 ? 0.6 : -0.6) : 0;
          const baseYaw = yawFromDelta(preyTarget.x - actor.x, preyTarget.z - actor.z) + flankAngle;
          actor.wanderTargetX = preyTarget.x + (packMateIndex > 0 ? Math.sin(baseYaw) * 2.0 : 0);
          actor.wanderTargetZ = preyTarget.z + (packMateIndex > 0 ? Math.cos(baseYaw) * 2.0 : 0);
        } else if (packTargetX !== null && packTargetZ !== null && actor.needs.hunger > 35) {
          actor.alertness = 0.8;
          actor.state = 'hunt';
          actor.stateTimer = 1.8;
          actor.perceivedTargetId = 'pack_call';
          actor.perceivedTargetLabel = 'Chamado da Alcateia';
          actor.wanderTargetX = packTargetX;
          actor.wanderTargetZ = packTargetZ;
        } else if (actor.state === 'hunt' && actor.stateTimer <= 0) {
          actor.chaseElapsed = 0;
          actor.state = 'wander';
          actor.stateTimer = 4.0;
          actor.perceivedTargetId = null;
          actor.perceivedTargetLabel = null;
        }
      } else if (sp.temperament === 'territorial') {
        if (playerDetected && pDist <= sp.aggroRadius) {
          actor.alertness = 1;
          actor.state = 'defend';
          actor.stateTimer = 2.6;
          actor.wanderTargetX = player.x;
          actor.wanderTargetZ = player.z;
          actor.perceivedTargetId = 'player';
          actor.perceivedTargetLabel = 'Jogador (Intruso)';
        } else if (playerDetected && pDist <= sp.aggroRadius + 5.5) {
          actor.alertness = 0.68;
          actor.state = actor.speciesId === 'brown_bear' || actor.speciesId === 'wild_boar' ? 'alert' : 'investigate';
          actor.stateTimer = 1.5;
          actor.wanderTargetX = player.x;
          actor.wanderTargetZ = player.z;
          actor.perceivedTargetId = 'player';
          actor.perceivedTargetLabel = 'Jogador (Aviso)';
        } else if ((actor.state === 'defend' || actor.state === 'investigate' || actor.state === 'alert') && actor.stateTimer <= 0) {
          actor.state = 'wander';
          actor.stateTimer = 4.0;
          actor.perceivedTargetId = null;
          actor.perceivedTargetLabel = null;
        }
      }

      // Staggered need-driven decision selection when current behavior completes
      if (actor.stateTimer <= 0 && actor.decisionCooldown <= 0) {
        actor.decisionCooldown = 0.35;
        actor.alertness = Math.max(0, actor.alertness - 0.35);
        actor.perceivedTargetId = null;
        actor.perceivedTargetLabel = null;
        actor.chaseElapsed = 0;

        const roll = deterministicFrac(actor.x * 5.3 + actor.z * 2.7 + elapsed);
        let nextState: FaunaBehaviorState = 'wander';
        let targetX = actor.homeX + Math.cos(roll * Math.PI * 2) * (6 + roll * 12);
        let targetZ = actor.homeZ + Math.sin(roll * Math.PI * 2) * (6 + roll * 12);

        if (actor.needs.fatigue > 68 || (activityWeight < 0.34 && actor.needs.hunger < 65)) {
          nextState = 'rest';
          const cover = findNearbyEcologicalResource(actor.x, actor.z, 'cover', this.world, 22);
          if (cover) {
            targetX = cover.x;
            targetZ = cover.z;
          }
        } else if (actor.needs.thirst > 60 && sp.temperament !== 'extraordinary') {
          const waterSpot = findNearbyEcologicalResource(actor.x, actor.z, 'water', this.world, 28);
          if (waterSpot) {
            nextState = 'drink';
            targetX = waterSpot.x;
            targetZ = waterSpot.z;
          } else {
            nextState = 'wander';
          }
        } else if (
          actor.needs.hunger > 55 &&
          (profile.diet === 'herbivore' || profile.diet === 'omnivore')
        ) {
          nextState = 'forage';
          // Bear seeks river fish when hungry & close to river, or berry bushes
          const spot =
            actor.speciesId === 'brown_bear' && roll < 0.45
              ? findNearbyEcologicalResource(actor.x, actor.z, 'water', this.world, 28) ??
                findNearbyEcologicalResource(actor.x, actor.z, 'food', this.world, 24)
              : findNearbyEcologicalResource(actor.x, actor.z, 'food', this.world, 22);
          if (spot) {
            targetX = spot.x;
            targetZ = spot.z;
          }
        } else if (roll < 0.24) {
          nextState = 'idle';
        } else if (roll < 0.52) {
          nextState = 'forage';
        } else if (roll < 0.64) {
          nextState = 'rest';
        }

        actor.state = nextState;
        actor.stateTimer = nextState === 'rest' ? 5.5 : 3.0 + roll * 4.5;
        actor.wanderTargetX = targetX;
        actor.wanderTargetZ = targetZ;
      }
    }

    // 5. Attack resolution (predator / territorial / extraordinary)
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
        const killRes = this.damageActor(preyTarget.id, sp.attackDamage, actor.x, actor.z);
        if (killRes.killed) {
          actor.needs.hunger = Math.max(0, actor.needs.hunger - 55);
        }
      }
    }

    // 6. Terrestrial movement: travel to forage/drink spot if > 2.2m away, otherwise graze/drink in place
    const dxToTarget = actor.wanderTargetX - actor.x;
    const dzToTarget = actor.wanderTargetZ - actor.z;
    const targetDist = Math.hypot(dxToTarget, dzToTarget);

    const stationary =
      actor.state === 'idle' ||
      actor.state === 'rest' ||
      actor.state === 'alert' ||
      ((actor.state === 'forage' || actor.state === 'drink') && targetDist <= 2.4);

    if (stationary) {
      actor.vx = expDamp(actor.vx, 0, 8, dt);
      actor.vz = expDamp(actor.vz, 0, 8, dt);
      actor.animPhase += dt * (actor.state === 'forage' || actor.state === 'drink' ? 2.4 : 1.1);
      if (actor.state === 'alert' && playerDetected) {
        actor.yaw = dampAngle(actor.yaw, yawFromDelta(pDx, pDz), sp.turnRate * 1.2, dt);
      } else if (actor.state === 'alert' && hasThreat) {
        actor.yaw = dampAngle(actor.yaw, yawFromDelta(threatX - actor.x, threatZ - actor.z), sp.turnRate * 1.2, dt);
      }
      return;
    }

    if (
      targetDist < 0.9 &&
      actor.state !== 'flee' &&
      actor.state !== 'hunt' &&
      actor.state !== 'defend'
    ) {
      actor.state = 'idle';
      actor.stateTimer = 1.6;
      return;
    }

    let steerX = dxToTarget / (targetDist || 1);
    let steerZ = dzToTarget / (targetDist || 1);

    // Herd/pack separation & cohesion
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
        if (!actor.manualStateOverride) {
          actor.state = 'idle';
          actor.stateTimer = 0.8;
        }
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
    if (!actor.manualStateOverride) {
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
          actor.perceivedTargetId = 'player';
          actor.perceivedTargetLabel = 'Jogador';
        } else if (preyTarget) {
          actor.state = 'hunt';
          actor.stateTimer = 2.0;
          actor.wanderTargetX = preyTarget.x;
          actor.wanderTargetY = preyTarget.y;
          actor.wanderTargetZ = preyTarget.z;
          actor.perceivedTargetId = preyTarget.id;
          actor.perceivedTargetLabel = FAUNA_CATALOG[preyTarget.speciesId].name;
        } else if (actor.state === 'hunt' && actor.stateTimer <= 0) {
          actor.state = 'wander';
          actor.stateTimer = 4.0;
          actor.perceivedTargetId = null;
          actor.perceivedTargetLabel = null;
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
    preyTarget: FaunaActor | null,
    attacks: FaunaAttackEvent[],
  ): void {
    const geoHere = this.world.sampleAt(actor.x, actor.z);
    const waterHere = this.world.sampleWaterAt(actor.x, actor.z, elapsed, geoHere.elevation);
    const floorSurface = Math.max(
      Math.round(geoHere.elevation) + 1,
      waterHere.hasWater ? waterHere.surfaceY : -999,
    );

    if (actor.state === 'perch') {
      actor.bank = expDamp(actor.bank, 0, 8, dt);
      actor.pitch = expDamp(actor.pitch, 0, 8, dt);
      actor.animPhase += dt * 1.4;
      if (
        !actor.manualStateOverride &&
        (hasThreat || (playerDetected && pDist < Math.max(8, sp.fleeRadius)) || actor.stateTimer <= 0)
      ) {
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
      if (!actor.manualStateOverride && (actor.stateTimer <= 0 || actor.y >= targetCruiseY - 1.0)) {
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

    // Active aerial flight (`fly`, `dive`, or `defend`)
    if (!actor.manualStateOverride) {
      if ((sp.temperament === 'territorial' || sp.temperament === 'extraordinary') && playerDetected && pDist <= sp.aggroRadius) {
        actor.state = 'defend';
        actor.stateTimer = 2.4;
        actor.wanderTargetX = player.x;
        actor.wanderTargetY = player.y + 1.6;
        actor.wanderTargetZ = player.z;
        actor.perceivedTargetId = 'player';
        actor.perceivedTargetLabel = 'Jogador (Intruso)';
      } else if (preyTarget && (actor.needs.hunger > 34 || actor.speciesId === 'highland_eagle')) {
        // Eagle observes prey from above and transitions to 3D dive stoop!
        actor.state = 'dive';
        actor.stateTimer = 2.6;
        actor.wanderTargetX = preyTarget.x;
        actor.wanderTargetY = preyTarget.y + 0.5;
        actor.wanderTargetZ = preyTarget.z;
        actor.perceivedTargetId = preyTarget.id;
        actor.perceivedTargetLabel = FAUNA_CATALOG[preyTarget.speciesId].name;
      } else if ((actor.state === 'defend' || actor.state === 'dive') && actor.stateTimer <= 0) {
        actor.state = 'fly';
        actor.stateTimer = 7.0;
        actor.perceivedTargetId = null;
        actor.perceivedTargetLabel = null;
      }
    }

    // Attack execution during defend or dive swoop
    if ((actor.state === 'defend' || actor.state === 'dive') && sp.attackDamage > 0 && actor.attackCooldown <= 0) {
      if (actor.state === 'defend' && player.active) {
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
      } else if (preyTarget) {
        const distPrey3 = Math.hypot(
          preyTarget.x - actor.x,
          preyTarget.y + 0.4 - actor.y,
          preyTarget.z - actor.z,
        );
        if (distPrey3 <= sp.attackRange + 0.5) {
          actor.attackCooldown = sp.attackCooldown;
          const res = this.damageActor(preyTarget.id, sp.attackDamage, actor.x, actor.z);
          if (res.killed) {
            actor.needs.hunger = Math.max(0, actor.needs.hunger - 55);
          }
          // Pull back up cleanly into sky after stoop strike
          actor.state = 'takeoff';
          actor.stateTimer = 1.4;
        }
      }
    }

    if (!actor.manualStateOverride && actor.stateTimer <= 0) {
      const roll = deterministicFrac(elapsed * 1.9 + actor.x + actor.z);
      if (
        sp.temperament !== 'extraordinary' &&
        roll < 0.14 &&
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
    if (d < 4.5 && actor.state === 'fly') {
      const a = deterministicFrac(elapsed * 2.3 + actor.animPhase) * Math.PI * 2;
      actor.wanderTargetX = actor.homeX + Math.cos(a) * 26;
      actor.wanderTargetZ = actor.homeZ + Math.sin(a) * 26;
    }

    const speed =
      actor.state === 'dive'
        ? sp.sprintSpeed * 1.18
        : actor.state === 'defend'
          ? sp.sprintSpeed
          : sp.cruiseSpeed;
    const desiredYaw = yawFromDelta(dx, dz);
    const prevYaw = actor.yaw;
    actor.yaw = dampAngle(actor.yaw, desiredYaw, sp.turnRate, dt);
    let yawDelta = actor.yaw - prevYaw;
    if (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    if (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    actor.bank = expDamp(actor.bank, clamp(-yawDelta * 3.8, -0.62, 0.62), 6.5, dt);

    actor.x += Math.sin(actor.yaw) * speed * dt;
    actor.z += Math.cos(actor.yaw) * speed * dt;

    // Terrain + canopy clearance lookahead so flying creatures never clip hills or trees
    const aheadX = actor.x + Math.sin(actor.yaw) * 10;
    const aheadZ = actor.z + Math.cos(actor.yaw) * 10;
    const aheadFloor = Math.max(
      floorSurface,
      this.world.getElevationAt(aheadX, aheadZ) + 1.5,
    );
    const midAlt = (sp.flightAltitudeMin + sp.flightAltitudeMax) * 0.5;
    const desiredY =
      actor.state === 'dive'
        ? Math.max(floorSurface + 0.6, actor.wanderTargetY)
        : actor.state === 'defend'
          ? Math.max(aheadFloor + 1.8, player.y + 1.6)
          : aheadFloor + midAlt + Math.sin(elapsed * 0.8 + actor.animPhase) * 1.8;

    const prevY = actor.y;
    actor.y = expDamp(actor.y, desiredY, actor.state === 'dive' ? 4.4 : 2.8, dt);
    actor.pitch = clamp((actor.y - prevY) / Math.max(0.01, speed * dt) * 0.55, -0.58, 0.45);
    actor.animPhase += dt * (actor.state === 'defend' ? 12.5 : actor.state === 'dive' ? 4.0 : 8.5);
  }
}
