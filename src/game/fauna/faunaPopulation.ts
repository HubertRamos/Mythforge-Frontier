import { estimateTerrainSlope, evaluateEcosystem } from '../world/ecosystemGenerator';
import { hash2i, hash3i } from '../world/prng';
import { VEGETATION_CATALOG } from '../world/vegetationCatalog';
import { generateChunkVegetationData } from '../world/vegetationPlacement';
import { isNearSurfaceCaveOpening } from '../world/subterraneanGenerator';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  ALL_FAUNA_SPECIES,
  FAUNA_CATALOG,
  FaunaBehaviorState,
  FaunaDomain,
  FaunaSpeciesDef,
  FaunaSpeciesId,
} from './faunaCatalog';
import {
  evaluateHabitatSuitability,
  FAUNA_ECOLOGY_PROFILES,
  FaunaBiologicalNeeds,
  FaunaPersonality,
  HabitatSuitability,
} from './faunaEcology';

export const FAUNA_REGION_SIZE = 64;

export interface FaunaActor {
  id: string;
  groupId: string;
  speciesId: FaunaSpeciesId;
  domain: FaunaDomain;
  regionX: number;
  regionZ: number;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  bank: number;
  scale: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  koTimer: number;
  state: FaunaBehaviorState;
  stateTimer: number;
  attackCooldown: number;
  hitFlashTimer: number;
  alertness: number; // 0..1
  animPhase: number;
  wanderTargetX: number;
  wanderTargetY: number;
  wanderTargetZ: number;
  targetWaterSurfaceY: number;
  targetWaterBedY: number;
  tier: 'near' | 'mid' | 'far';
  // Living ecosystem attributes
  needs: FaunaBiologicalNeeds;
  personality: FaunaPersonality;
  habitatSuitability: HabitatSuitability;
  perceivedTargetId: string | null;
  perceivedTargetLabel: string | null;
  threatMemoryTimer: number;
  lastThreatSourceX: number;
  lastThreatSourceZ: number;
  manualStateOverride: FaunaBehaviorState | null;
  decisionCooldown: number;
  chaseElapsed: number;
  isDevSpawn?: boolean;
}

export interface VegTrunkObstacle {
  x: number;
  z: number;
  radius: number;
}

export function faunaRegionKey(rx: number, rz: number): string {
  return `${rx},${rz}`;
}

/**
 * Extracts solid trunk & boulder radii inside a chunk so fauna never spawns or walks inside solid flora/rocks.
 */
export function collectChunkTrunkObstacles(
  cx: number,
  cz: number,
  world: WorldGeographicModel,
): VegTrunkObstacle[] {
  const chunkVeg = generateChunkVegetationData(cx, cz, world, world.vegetationModifications);
  const obs: VegTrunkObstacle[] = [];
  for (let i = 0; i < chunkVeg.instances.length; i++) {
    const inst = chunkVeg.instances[i];
    if (inst.category !== 'tree' && inst.category !== 'prop') continue;
    const sp = VEGETATION_CATALOG[inst.speciesId];
    if (!sp || sp.collision.kind === 'none' || sp.collision.radius <= 0.05) continue;
    const effectiveRadius = Math.max(sp.collision.radius, sp.collision.halfLength ?? 0) * inst.scale;
    obs.push({
      x: inst.x,
      z: inst.z,
      radius: effectiveRadius,
    });
  }
  return obs;
}

export function isPointClearOfObstacles(
  x: number,
  z: number,
  actorRadius: number,
  obstacles: readonly VegTrunkObstacle[],
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    const minDist = o.radius + actorRadius + 0.55;
    const dx = x - o.x;
    const dz = z - o.z;
    if (dx * dx + dz * dz < minDist * minDist) return false;
  }
  return true;
}

export function findEligibleSpeciesAt(
  wx: number,
  wz: number,
  world: WorldGeographicModel,
  preferredDomain?: FaunaDomain,
): {
  eligible: FaunaSpeciesDef[];
  elev: number;
  slope: number;
  waterDepth: number;
  waterSurfaceY: number;
  ecoPrimary: ReturnType<typeof evaluateEcosystem>['primary'];
  temperature: number;
  isOcean: boolean;
} {
  const geo = world.sampleAt(wx, wz);
  const slope = estimateTerrainSlope(wx, wz, world.tectonics, 2.0);
  const eco = evaluateEcosystem(wx, wz, world.tectonics, geo, slope);
  const water = world.sampleWaterAt(wx, wz, 0, geo.elevation);
  const waterDepth = water.hasWater ? water.depth : 0;
  const salinity = water.hasWater ? water.salinity : 0;
  const nearCaveOpening = isNearSurfaceCaveOpening(wx, wz, world.tectonics, 4.0);

  const eligible: FaunaSpeciesDef[] = [];

  for (let i = 0; i < ALL_FAUNA_SPECIES.length; i++) {
    const sp = ALL_FAUNA_SPECIES[i];
    if (preferredDomain && sp.domain !== preferredDomain) continue;

    if (sp.requiresVolcanic && geo.volcanicActivity <= 0.45) continue;
    if (geo.elevation < sp.minElevation || geo.elevation > sp.maxElevation) continue;
    if (slope > sp.maxSlope) continue;

    if (sp.domain === 'terrestrial') {
      if (geo.isOcean || nearCaveOpening) continue;
      if (waterDepth > sp.maxWaterDepth) continue;
      if (!sp.ecosystems.includes(eco.primary)) continue;
    } else if (sp.domain === 'aquatic') {
      if (!water.hasWater) continue;
      if (waterDepth < sp.minWaterDepth || waterDepth > sp.maxWaterDepth) continue;
      if (salinity < sp.minSalinity || salinity > sp.maxSalinity) continue;
      if (!sp.waterTypes.includes(water.waterType)) continue;
    } else {
      // Flying species: sky over matching land biome OR coastal/oceanic water body
      const matchWater =
        water.hasWater &&
        sp.waterTypes.length > 0 &&
        sp.waterTypes.includes(water.waterType) &&
        salinity >= sp.minSalinity &&
        salinity <= sp.maxSalinity;
      const matchLand = !geo.isOcean && sp.ecosystems.includes(eco.primary);
      if (!matchWater && !matchLand) continue;
    }

    eligible.push(sp);
  }

  return {
    eligible,
    elev: geo.elevation,
    slope,
    waterDepth,
    waterSurfaceY: water.hasWater ? water.baseSurfaceY : SEA_LEVEL,
    ecoPrimary: eco.primary,
    temperature: eco.temperature,
    isOcean: geo.isOcean,
  };
}

function pickWeightedSpecies(
  eligible: readonly FaunaSpeciesDef[],
  ecoPrimary: ReturnType<typeof evaluateEcosystem>['primary'],
  temperature: number,
  waterDepth: number,
  isOcean: boolean,
  roll01: number,
): FaunaSpeciesDef {
  let total = 0;
  const weights: number[] = [];
  for (let i = 0; i < eligible.length; i++) {
    const sp = eligible[i];
    const suit = evaluateHabitatSuitability(sp.id, ecoPrimary, temperature, waterDepth, isOcean);
    const mult = suit === 'preferred' ? 1.35 : suit === 'tolerated' ? 0.9 : 0.4;
    const w = sp.spawnWeight * mult;
    weights.push(w);
    total += w;
  }
  let cursor = roll01 * total;
  for (let i = 0; i < eligible.length; i++) {
    cursor -= weights[i];
    if (cursor <= 0) return eligible[i];
  }
  return eligible[eligible.length - 1];
}

export function createInitialNeedsAndPersonality(
  seedA: number,
  seedB: number,
  seedC: number,
): { needs: FaunaBiologicalNeeds; personality: FaunaPersonality } {
  return {
    needs: {
      hunger: 15 + seedA * 38,
      thirst: 12 + seedB * 32,
      fatigue: 8 + seedC * 28,
      fear: 0,
      territorialStress: 0,
    },
    personality: {
      boldness: 0.25 + seedA * 0.65,
      curiosity: 0.2 + seedB * 0.7,
      metabolism: 0.85 + seedC * 0.35,
    },
  };
}

/**
 * Generates deterministic wildlife groups inside a single 64m x 64m world region `(rx, rz)`.
 * Strictly enforces habitat boundaries, ecological density caps, and solid vegetation clearance.
 */
export function generateFaunaRegion(
  rx: number,
  rz: number,
  world: WorldGeographicModel,
  obstacleLookup?: (cx: number, cz: number) => readonly VegTrunkObstacle[],
  spawnExclusion?: { x: number; z: number; radius: number },
): FaunaActor[] {
  const seedNum = world.tectonics.seedNum;
  const x0 = rx * FAUNA_REGION_SIZE;
  const z0 = rz * FAUNA_REGION_SIZE;
  const actors: FaunaActor[] = [];
  const regionSpeciesCounts = new Map<FaunaSpeciesId, number>();

  const getObstaclesNear = (wx: number, wz: number): readonly VegTrunkObstacle[] => {
    const cx = Math.floor(wx / CHUNK_SIZE_X);
    const cz = Math.floor(wz / CHUNK_SIZE_Z);
    return obstacleLookup ? obstacleLookup(cx, cz) : collectChunkTrunkObstacles(cx, cz, world);
  };

  // Up to 4 ecological cluster attempts per 64m region (2 terrestrial/coastal, 1 aquatic, 1 aerial)
  const slotDomains: readonly (FaunaDomain | undefined)[] = [
    undefined,
    'terrestrial',
    'aquatic',
    'flying',
  ];

  for (let g = 0; g < slotDomains.length; g++) {
    const hExist = hash3i(rx, rz, g * 17 + 5, seedNum + 4109);
    if (g === 1 && hExist < 0.16) continue;
    if (g === 2 && hExist < 0.18) continue;
    if (g === 3 && hExist < 0.22) continue;

    const hx = hash3i(rx, rz, g * 31 + 11, seedNum + 4211);
    const hz = hash3i(rx, rz, g * 43 + 19, seedNum + 4339);
    const anchorX = x0 + 6 + hx * (FAUNA_REGION_SIZE - 12);
    const anchorZ = z0 + 6 + hz * (FAUNA_REGION_SIZE - 12);

    const probe = findEligibleSpeciesAt(anchorX, anchorZ, world, slotDomains[g]);
    if (probe.eligible.length === 0) continue;

    const species = pickWeightedSpecies(
      probe.eligible,
      probe.ecoPrimary,
      probe.temperature,
      probe.waterDepth,
      probe.isOcean,
      hash3i(rx, rz, g * 59 + 3, seedNum + 4481),
    );

    const cap = FAUNA_ECOLOGY_PROFILES[species.id]?.regionDensityCap ?? 6;
    const currentSpCount = regionSpeciesCounts.get(species.id) ?? 0;
    if (currentSpCount >= cap) continue;

    const groupSpan = species.maxGroupSize - species.minGroupSize + 1;
    const desiredCount =
      species.minGroupSize +
      Math.min(
        groupSpan - 1,
        Math.floor(hash3i(rx, rz, g * 71 + 7, seedNum + 4597) * groupSpan),
      );
    const groupCount = Math.min(desiredCount, cap - currentSpCount);
    const groupId = `fgrp:${rx},${rz}:${g}`;

    for (let m = 0; m < groupCount; m++) {
      const ang = hash3i(rx * 13 + m, rz * 7 + g, m * 19 + 1, seedNum + 4723) * Math.PI * 2;
      const dist =
        m === 0
          ? 0
          : (species.domain === 'aquatic' ? 1.4 : species.domain === 'flying' ? 3.2 : 2.6) +
            hash3i(rx + m, rz + g, m * 23 + 3, seedNum + 4817) *
              (species.domain === 'aquatic' ? 3.2 : 5.5);

      const mx = anchorX + Math.cos(ang) * dist;
      const mz = anchorZ + Math.sin(ang) * dist;

      if (mx < x0 + 1.5 || mx > x0 + FAUNA_REGION_SIZE - 1.5) continue;
      if (mz < z0 + 1.5 || mz > z0 + FAUNA_REGION_SIZE - 1.5) continue;

      if (spawnExclusion) {
        const dx = mx - spawnExclusion.x;
        const dz = mz - spawnExclusion.z;
        const exclR =
          species.temperament === 'predator' || species.temperament === 'extraordinary'
            ? Math.max(spawnExclusion.radius, 22)
            : spawnExclusion.radius;
        if (dx * dx + dz * dz < exclR * exclR) continue;
      }

      const mProbe = findEligibleSpeciesAt(mx, mz, world, species.domain);
      if (!mProbe.eligible.some((s) => s.id === species.id)) continue;

      if (species.domain === 'terrestrial') {
        const obs = getObstaclesNear(mx, mz);
        if (!isPointClearOfObstacles(mx, mz, species.radius, obs)) continue;
      }

      const hScale = hash3i(rx + m * 5, rz + g * 3, m + 9, seedNum + 4931);
      const scale =
        species.scaleRange[0] + hScale * (species.scaleRange[1] - species.scaleRange[0]);
      const yaw = hash2i(rx * 29 + m, rz * 37 + g, seedNum + 5011) * Math.PI * 2;

      let spawnY = Math.round(mProbe.elev) + 1;
      let initialState: FaunaBehaviorState = 'wander';
      let waterBedY = mProbe.elev;
      let waterSurfY = mProbe.waterSurfaceY;

      if (species.domain === 'aquatic') {
        const minSafeY = mProbe.elev + Math.max(0.45, species.height * 0.65);
        const maxSafeY = mProbe.waterSurfaceY - Math.max(0.32, species.height * 0.55);
        const depthT = 0.28 + hash3i(m, g, rx, seedNum + 5113) * 0.52;
        spawnY = minSafeY + Math.max(0, maxSafeY - minSafeY) * depthT;
        initialState = species.maxGroupSize > 2 ? 'school' : 'wander';
        waterBedY = mProbe.elev;
        waterSurfY = mProbe.waterSurfaceY;
      } else if (species.domain === 'flying') {
        const baseSurf = Math.max(Math.round(mProbe.elev) + 1, mProbe.waterSurfaceY);
        const canPerch =
          species.temperament !== 'extraordinary' &&
          mProbe.waterDepth <= 0.1 &&
          mProbe.slope <= 0.45 &&
          !isNearSurfaceCaveOpening(mx, mz, world.tectonics, 4.0) &&
          isPointClearOfObstacles(mx, mz, species.radius, getObstaclesNear(mx, mz)) &&
          hash3i(m, rx, rz, seedNum + 5231) < 0.25;
        if (canPerch) {
          spawnY = Math.round(mProbe.elev) + 1;
          initialState = 'perch';
        } else {
          const altT = hash3i(m + 3, rx, rz, seedNum + 5309);
          spawnY =
            baseSurf +
            species.flightAltitudeMin +
            altT * (species.flightAltitudeMax - species.flightAltitudeMin);
          initialState = 'fly';
        }
      } else {
        const rollSt = hash3i(m + 7, g, rx + rz, seedNum + 5417);
        initialState = rollSt < 0.35 ? 'forage' : rollSt < 0.7 ? 'wander' : 'idle';
      }

      const { needs, personality } = createInitialNeedsAndPersonality(
        hash3i(m, rx, g + 1, seedNum + 5711),
        hash3i(rx, m + 3, rz, seedNum + 5821),
        hash3i(rz, g, m + 7, seedNum + 5939),
      );
      const suit = evaluateHabitatSuitability(
        species.id,
        mProbe.ecoPrimary,
        mProbe.temperature,
        mProbe.waterDepth,
        mProbe.isOcean,
      );

      actors.push({
        id: `fauna:${rx},${rz}:${g}:${m}`,
        groupId,
        speciesId: species.id,
        domain: species.domain,
        regionX: rx,
        regionZ: rz,
        x: mx,
        y: spawnY,
        z: mz,
        homeX: anchorX,
        homeY: spawnY,
        homeZ: anchorZ,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw,
        pitch: 0,
        bank: 0,
        scale,
        hp: species.maxHp,
        maxHp: species.maxHp,
        alive: true,
        koTimer: 0,
        state: initialState,
        stateTimer: 1.5 + hash3i(m, rx, g, seedNum + 5501) * 4.5,
        attackCooldown: 0,
        hitFlashTimer: 0,
        alertness: 0,
        animPhase: hash3i(rx, m, rz, seedNum + 5623) * Math.PI * 2,
        wanderTargetX: mx + Math.sin(yaw) * 8,
        wanderTargetY: spawnY,
        wanderTargetZ: mz + Math.cos(yaw) * 8,
        targetWaterSurfaceY: waterSurfY,
        targetWaterBedY: waterBedY,
        tier: 'far',
        needs,
        personality,
        habitatSuitability: suit,
        perceivedTargetId: null,
        perceivedTargetLabel: null,
        threatMemoryTimer: 0,
        lastThreatSourceX: mx,
        lastThreatSourceZ: mz,
        manualStateOverride: null,
        decisionCooldown: hash3i(m, g, rz, seedNum + 6011) * 0.45,
        chaseElapsed: 0,
      });

      regionSpeciesCounts.set(species.id, (regionSpeciesCounts.get(species.id) ?? 0) + 1);
    }
  }

  return actors;
}

export function getSpeciesDef(id: FaunaSpeciesId): FaunaSpeciesDef {
  return FAUNA_CATALOG[id];
}
