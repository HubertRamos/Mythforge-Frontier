import { ObstacleShape } from '../core/types';
import { EcosystemSample, EcosystemType, estimateTerrainSlope, evaluateEcosystem } from './ecosystemGenerator';
import { fbm2D, hash2i, smoothstep } from './prng';
import {
  ALL_VEGETATION_SPECIES,
  AQUATIC_SPECIES,
  PROP_SPECIES,
  TREE_SPECIES,
  UNDERSTORY_SPECIES,
  VEGETATION_CATALOG,
  VegetationCategory,
  VegetationSpeciesDef,
  VegetationSpeciesId,
} from './vegetationCatalog';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, SEA_LEVEL } from './worldConfig';
import { isNearSurfaceCaveOpening } from './subterraneanGenerator';
import { WorldGeographicModel } from './worldData';

export type VegetationLayer = 'canopy' | 'midstory' | 'groundcover' | 'aquatic';

export interface VegetationInstanceRecord {
  /** Deterministic global instance identifier (cx,cz:layer:gx,gz) */
  id: string;
  speciesId: VegetationSpeciesId;
  category: VegetationCategory;
  layer: VegetationLayer;
  chunkX: number;
  chunkZ: number;
  x: number;
  /** Exact top surface Y aligned to terrain/voxel surface */
  y: number;
  /** Smooth continuous elevation under instance for LOD0/LOD1/LOD2 ground consistency */
  smoothY: number;
  z: number;
  yaw: number;
  scale: number;
  tiltX: number;
  tiltZ: number;
  hueJitter: number;
  slope: number;
  ecosystem: EcosystemType;
  continentIndex: number;
  /** Future growth / harvest readiness scalar [0..1] */
  growthStage: number;
}

export interface ChunkVegetationData {
  cx: number;
  cz: number;
  instances: VegetationInstanceRecord[];
  treeCount: number;
  understoryCount: number;
  propCount: number;
  aquaticCount: number;
}

/**
 * Decoupled sparse state store preparing future gameplay interactions
 * (tree felling, harvesting, natural regrowth, replanting) without coupling to rendering meshes.
 */
export class VegetationModificationStore {
  private readonly removedIds = new Set<string>();
  private readonly growthOverrides = new Map<string, number>();
  private readonly plantedInstances = new Map<string, VegetationInstanceRecord[]>();

  private static chunkKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  public markRemoved(instanceId: string): void {
    this.removedIds.add(instanceId);
  }

  public isRemoved(instanceId: string): boolean {
    return this.removedIds.has(instanceId);
  }

  public restoreInstance(instanceId: string): void {
    this.removedIds.delete(instanceId);
  }

  public setGrowthStage(instanceId: string, stage: number): void {
    this.growthOverrides.set(instanceId, Math.max(0, Math.min(1, stage)));
  }

  public getGrowthStage(instanceId: string): number | undefined {
    return this.growthOverrides.get(instanceId);
  }

  public addPlantedInstance(record: VegetationInstanceRecord): void {
    const key = VegetationModificationStore.chunkKey(record.chunkX, record.chunkZ);
    let list = this.plantedInstances.get(key);
    if (!list) {
      list = [];
      this.plantedInstances.set(key, list);
    }
    list.push(record);
  }

  public getPlantedForChunk(cx: number, cz: number): readonly VegetationInstanceRecord[] {
    return this.plantedInstances.get(VegetationModificationStore.chunkKey(cx, cz)) ?? [];
  }

  public getRemovedCount(): number {
    return this.removedIds.size;
  }

  public exportRemovedIds(): string[] {
    return Array.from(this.removedIds);
  }

  public importRemovedIds(ids: readonly string[]): void {
    this.removedIds.clear();
    for (let i = 0; i < ids.length; i++) {
      if (typeof ids[i] === 'string' && ids[i].length > 0) {
        this.removedIds.add(ids[i]);
      }
    }
  }

  public clear(): void {
    this.removedIds.clear();
    this.growthOverrides.clear();
    this.plantedInstances.clear();
  }
}

interface CandidateCellResult {
  gx: number;
  gz: number;
  x: number;
  z: number;
  priority: number;
  eligible: boolean;
}

/**
 * Computes candidate position + eligibility inside a global spatial cell `(gx, gz)`
 * purely deterministically so cross-chunk neighbor checks never depend on chunk load order.
 */
function evaluateCanopyCellCandidate(
  gx: number,
  gz: number,
  cellSize: number,
  seedNum: number,
  world: WorldGeographicModel,
  spawnExclusion?: { x: number; z: number; radiusSq: number },
  extraExclusion?: (x: number, z: number, layer: VegetationLayer) => boolean,
): CandidateCellResult {
  const h1 = hash2i(gx, gz, seedNum + 8101);
  const h2 = hash2i(gx, gz, seedNum + 8209);
  const h3 = hash2i(gx, gz, seedNum + 8317);

  // Jitter strongly inside cell (0.12 .. 0.88) to eliminate grid regularity
  const x = (gx + 0.12 + h1 * 0.76) * cellSize;
  const z = (gz + 0.12 + h2 * 0.76) * cellSize;

  if (spawnExclusion) {
    const dx = x - spawnExclusion.x;
    const dz = z - spawnExclusion.z;
    if (dx * dx + dz * dz < spawnExclusion.radiusSq) {
      return { gx, gz, x, z, priority: h3, eligible: false };
    }
  }
  if (extraExclusion && extraExclusion(x, z, 'canopy')) {
    return { gx, gz, x, z, priority: h3, eligible: false };
  }

  const geo = world.sampleAt(x, z);
  if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.65) {
    return { gx, gz, x, z, priority: h3, eligible: false };
  }
  if (isNearSurfaceCaveOpening(x, z, world.tectonics, 3.5)) {
    return { gx, gz, x, z, priority: h3, eligible: false };
  }
  const water = world.sampleWaterAt(x, z, 0, geo.elevation);
  if (water.hasWater && water.depth > 0.14) {
    return { gx, gz, x, z, priority: h3, eligible: false };
  }

  const slope = estimateTerrainSlope(x, z, world.tectonics, 2.0);
  if (slope > 0.75) {
    return { gx, gz, x, z, priority: h3, eligible: false };
  }

  const eco = evaluateEcosystem(x, z, world.tectonics, geo, slope);
  const gateHash = hash2i(gx, gz, seedNum + 8423);
  const eligible = gateHash < eco.treeDensity;

  return { gx, gz, x, z, priority: h3, eligible };
}

function selectWeightedSpecies(
  pool: readonly VegetationSpeciesDef[],
  eco: EcosystemSample,
  elevation: number,
  roll: number,
): VegetationSpeciesDef | null {
  let totalWeight = 0;
  const weights: number[] = new Array(pool.length);

  for (let i = 0; i < pool.length; i++) {
    const sp = pool[i];
    if (
      elevation < sp.minElevation ||
      elevation > sp.maxElevation ||
      eco.slope > sp.maxSlope ||
      eco.moisture < sp.minMoisture ||
      eco.moisture > sp.maxMoisture ||
      eco.temperature < sp.minTemp ||
      eco.temperature > sp.maxTemp
    ) {
      weights[i] = 0;
      continue;
    }

    const wPrimary = sp.ecosystemWeights[eco.primary] ?? 0;
    const wSecondary = sp.ecosystemWeights[eco.secondary] ?? 0;
    const blendedEcoW = wPrimary * (1 - eco.ecotoneBlend) + wSecondary * eco.ecotoneBlend;
    if (blendedEcoW <= 0.01) {
      weights[i] = 0;
      continue;
    }

    const archBias = sp.archetypeBiases[eco.continentArchetype] ?? 0.65;
    const w = blendedEcoW * archBias;
    weights[i] = w;
    totalWeight += w;
  }

  if (totalWeight <= 1e-5) return null;

  let acc = roll * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    const w = weights[i];
    if (w <= 0) continue;
    acc -= w;
    if (acc <= 0) {
      return pool[i];
    }
  }
  return null;
}

/**
 * Generates deterministic, geographically coherent, seam-free vegetation data for a 16x16 chunk.
 * Uses global cell coordinates & neighbor-priority spacing checks so chunk streaming order never alters output.
 */
export function generateChunkVegetationData(
  cx: number,
  cz: number,
  world: WorldGeographicModel,
  modStore?: VegetationModificationStore,
  spawnExclusion?: { x: number; z: number; radius: number },
  extraExclusion?: (x: number, z: number, layer: VegetationLayer) => boolean,
): ChunkVegetationData {
  const seedNum = world.tectonics.seedNum;
  const x0 = cx * CHUNK_SIZE_X;
  const z0 = cz * CHUNK_SIZE_Z;
  const exclusionSq = spawnExclusion
    ? { x: spawnExclusion.x, z: spawnExclusion.z, radiusSq: spawnExclusion.radius * spawnExclusion.radius }
    : undefined;

  const instances: VegetationInstanceRecord[] = [];
  let treeCount = 0;
  let understoryCount = 0;
  let propCount = 0;
  let aquaticCount = 0;

  // === LAYER 1: CANOPY TREES (4m stratified Poisson-jittered cells -> 4x4 = 16 cells per 16x16 chunk) ===
  const treeCellSize = 4.0;
  const treeCellsPerAxis = 4; // 4 * 4.0m = 16m
  const minGxT = cx * treeCellsPerAxis;
  const minGzT = cz * treeCellsPerAxis;

  // Pre-evaluate a 6x6 window around chunk cells so cross-border neighbor spacing is exact
  const canopyGrid = new Map<string, CandidateCellResult>();
  const getCanopyCell = (gx: number, gz: number): CandidateCellResult => {
    const key = `${gx},${gz}`;
    let res = canopyGrid.get(key);
    if (!res) {
      res = evaluateCanopyCellCandidate(gx, gz, treeCellSize, seedNum, world, exclusionSq, extraExclusion);
      canopyGrid.set(key, res);
    }
    return res;
  };

  for (let lz = 0; lz < treeCellsPerAxis; lz++) {
    const gz = minGzT + lz;
    for (let lx = 0; lx < treeCellsPerAxis; lx++) {
      const gx = minGxT + lx;
      const cand = getCanopyCell(gx, gz);
      if (!cand.eligible) continue;

      const geo = world.sampleAt(cand.x, cand.z);
      const slope = estimateTerrainSlope(cand.x, cand.z, world.tectonics, 2.0);
      const eco = evaluateEcosystem(cand.x, cand.z, world.tectonics, geo, slope);

      const spRoll = hash2i(gx, gz, seedNum + 8539);
      const species = selectWeightedSpecies(TREE_SPECIES, eco, geo.elevation, spRoll);
      if (!species) continue;

      // Cross-border Poisson disk conflict resolution against 8 adjacent global cells
      const minSpSq = species.minSpacing * species.minSpacing;
      let blockedByNeighbor = false;
      for (let nz = -1; nz <= 1 && !blockedByNeighbor; nz++) {
        for (let nx = -1; nx <= 1; nx++) {
          if (nx === 0 && nz === 0) continue;
          const nb = getCanopyCell(gx + nx, gz + nz);
          if (!nb.eligible) continue;
          const dx = cand.x - nb.x;
          const dz = cand.z - nb.z;
          if (dx * dx + dz * dz < minSpSq && nb.priority > cand.priority) {
            blockedByNeighbor = true;
            break;
          }
        }
      }
      if (blockedByNeighbor) continue;

      const id = `${cx},${cz}:canopy:${gx},${gz}`;
      if (modStore?.isRemoved(id)) continue;

      const scaleRoll = hash2i(gx, gz, seedNum + 8641);
      const yawRoll = hash2i(gx, gz, seedNum + 8747);
      const hueRoll = hash2i(gx, gz, seedNum + 8861);
      const tiltRollX = hash2i(gx, gz, seedNum + 8951);
      const tiltRollZ = hash2i(gx, gz, seedNum + 9049);

      const smoothY = geo.elevation;
      const voxelTopY = Math.round(smoothY) + 1;

      const rec: VegetationInstanceRecord = {
        id,
        speciesId: species.id,
        category: 'tree',
        layer: 'canopy',
        chunkX: cx,
        chunkZ: cz,
        x: cand.x,
        y: voxelTopY,
        smoothY,
        z: cand.z,
        yaw: yawRoll * Math.PI * 2,
        scale: species.scaleMin + scaleRoll * (species.scaleMax - species.scaleMin),
        tiltX: (tiltRollX - 0.5) * 0.08,
        tiltZ: (tiltRollZ - 0.5) * 0.08,
        hueJitter: (hueRoll - 0.5) * 0.14,
        slope,
        ecosystem: eco.primary,
        continentIndex: geo.continentIndex,
        growthStage: modStore?.getGrowthStage(id) ?? 1,
      };
      instances.push(rec);
      treeCount++;
    }
  }

  // === LAYER 2: MIDSTORY & NATURAL PROPS (boulders, rock clusters, fallen logs, roots, shrubs, ferns, reeds, cacti) ===
  const propCellsPerAxis = 5;
  const propCellSize = CHUNK_SIZE_X / propCellsPerAxis; // 3.2m
  const minGxP = cx * propCellsPerAxis;
  const minGzP = cz * propCellsPerAxis;
  const combinedMidPool: readonly VegetationSpeciesDef[] = [...PROP_SPECIES, ...UNDERSTORY_SPECIES.filter(
    (s) => s.id === 'fern_broad' || s.id === 'shrub_berry' || s.id === 'wetland_reeds' || s.id === 'desert_cactus',
  )];

  for (let lz = 0; lz < propCellsPerAxis; lz++) {
    const gz = minGzP + lz;
    for (let lx = 0; lx < propCellsPerAxis; lx++) {
      const gx = minGxP + lx;
      const h1 = hash2i(gx, gz, seedNum + 9103);
      const h2 = hash2i(gx, gz, seedNum + 9209);
      const wx = x0 + (lx + 0.16 + h1 * 0.68) * propCellSize;
      const wz = z0 + (lz + 0.16 + h2 * 0.68) * propCellSize;

      // Avoid placing rocks/logs directly inside spawn clearing core or settlement plots
      if (exclusionSq) {
        const dx = wx - exclusionSq.x;
        const dz = wz - exclusionSq.z;
        if (dx * dx + dz * dz < exclusionSq.radiusSq * 0.78) continue;
      }
      if (extraExclusion && extraExclusion(wx, wz, 'midstory')) continue;

      const geo = world.sampleAt(wx, wz);
      if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.4) continue;
      if (isNearSurfaceCaveOpening(wx, wz, world.tectonics, 3.5)) continue;
      const midWater = world.sampleWaterAt(wx, wz, 0, geo.elevation);
      if (midWater.hasWater && midWater.depth > 0.18) continue;

      const slope = estimateTerrainSlope(wx, wz, world.tectonics, 1.5);
      if (slope > 0.95) continue;

      const eco = evaluateEcosystem(wx, wz, world.tectonics, geo, slope);
      const spawnGate = hash2i(gx, gz, seedNum + 9311);
      // Geologically concentrate rocks near slopes, rocky mountains & volcanic zones instead of flat meadow clutter
      const rockTendency = smoothstep(0.28, 0.72, slope) * 0.24 + (eco.primary === 'volcanic_barren' ? 0.18 : 0);
      const prob = Math.min(0.46, 0.08 + eco.understoryDensity * 0.24 + rockTendency);
      if (spawnGate > prob) continue;

      const spRoll = hash2i(gx, gz, seedNum + 9421);
      const species = selectWeightedSpecies(combinedMidPool, eco, geo.elevation, spRoll);
      if (!species) continue;

      // Reduce accidental scattered boulders on flat gentle meadows/woods (keep boulders near slopes/highlands/wetlands)
      if (
        (species.id === 'boulder_mossy' || species.id === 'rock_cluster') &&
        slope < 0.16 &&
        eco.primary !== 'volcanic_barren' &&
        eco.primary !== 'alpine_tundra' &&
        eco.primary !== 'arid_scrub'
      ) {
        const flatRockGate = hash2i(gx, gz, seedNum + 9461);
        if (flatRockGate > 0.32) continue;
      }

      // Keep clear of tree trunks and avoid crowding neighboring midstory props/rocks
      let tooClose = false;
      const minMidSepSq = species.minSpacing * species.minSpacing * 0.65;
      for (let i = 0; i < instances.length; i++) {
        const existing = instances[i];
        const dx = wx - existing.x;
        const dz = wz - existing.z;
        const dSq = dx * dx + dz * dz;
        if (existing.category === 'tree') {
          if (dSq < 2.1 * 2.1) {
            tooClose = true;
            break;
          }
        } else if (existing.layer === 'midstory') {
          if (dSq < Math.max(2.0 * 2.0, existing.speciesId === species.id ? minMidSepSq : 2.1 * 2.1)) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;

      const id = `${cx},${cz}:midstory:${gx},${gz}`;
      if (modStore?.isRemoved(id)) continue;

      const scaleRoll = hash2i(gx, gz, seedNum + 9533);
      const yawRoll = hash2i(gx, gz, seedNum + 9643);
      const hueRoll = hash2i(gx, gz, seedNum + 9739);

      const rec: VegetationInstanceRecord = {
        id,
        speciesId: species.id,
        category: species.category,
        layer: 'midstory',
        chunkX: cx,
        chunkZ: cz,
        x: wx,
        y: Math.round(geo.elevation) + 1,
        smoothY: geo.elevation,
        z: wz,
        yaw: yawRoll * Math.PI * 2,
        scale: species.scaleMin + scaleRoll * (species.scaleMax - species.scaleMin),
        tiltX: (hash2i(gx, gz, seedNum + 9817) - 0.5) * 0.1,
        tiltZ: (hash2i(gx, gz, seedNum + 9883) - 0.5) * 0.1,
        hueJitter: (hueRoll - 0.5) * 0.12,
        slope,
        ecosystem: eco.primary,
        continentIndex: geo.continentIndex,
        growthStage: modStore?.getGrowthStage(id) ?? 1,
      };
      instances.push(rec);
      if (species.category === 'prop') propCount++;
      else understoryCount++;
    }
  }

  // === LAYER 3: GROUNDCOVER (Grass tufts & Wildflowers, 2.28m micro cells -> 7x7 = 49 cells per chunk) ===
  const groundCellsPerAxis = 7;
  const groundCellSize = CHUNK_SIZE_X / groundCellsPerAxis; // ~2.286m
  const minGxG = cx * groundCellsPerAxis;
  const minGzG = cz * groundCellsPerAxis;
  const groundPool: readonly VegetationSpeciesDef[] = UNDERSTORY_SPECIES.filter(
    (s) => s.id === 'grass_lush' || s.id === 'grass_dry' || s.id === 'wildflower_cluster',
  );

  for (let lz = 0; lz < groundCellsPerAxis; lz++) {
    const gz = minGzG + lz;
    for (let lx = 0; lx < groundCellsPerAxis; lx++) {
      const gx = minGxG + lx;
      const h1 = hash2i(gx, gz, seedNum + 10103);
      const h2 = hash2i(gx, gz, seedNum + 10211);
      const wx = x0 + (lx + 0.14 + h1 * 0.72) * groundCellSize;
      const wz = z0 + (lz + 0.14 + h2 * 0.72) * groundCellSize;
      if (extraExclusion && extraExclusion(wx, wz, 'groundcover')) continue;

      const geo = world.sampleAt(wx, wz);
      if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.5) continue;
      if (isNearSurfaceCaveOpening(wx, wz, world.tectonics, 3.0)) continue;
      const gWater = world.sampleWaterAt(wx, wz, 0, geo.elevation);
      if (gWater.hasWater && gWater.depth > 0.12) continue;

      const slope = estimateTerrainSlope(wx, wz, world.tectonics, 1.5);
      if (slope > 0.62) continue;

      const eco = evaluateEcosystem(wx, wz, world.tectonics, geo, slope);
      const gate = hash2i(gx, gz, seedNum + 10331);
      if (gate > eco.understoryDensity * 0.58 * (1 - eco.clearingFactor * 0.18)) continue;

      const spRoll = hash2i(gx, gz, seedNum + 10429);
      const species = selectWeightedSpecies(groundPool, eco, geo.elevation, spRoll);
      if (!species) continue;

      // Avoid planting grass directly inside thick tree trunks or large boulders
      let insideSolidCore = false;
      for (let i = 0; i < instances.length; i++) {
        const ex = instances[i];
        if (ex.layer === 'groundcover') continue;
        const dx = wx - ex.x;
        const dz = wz - ex.z;
        if (dx * dx + dz * dz < 1.05 * 1.05) {
          insideSolidCore = true;
          break;
        }
      }
      if (insideSolidCore) continue;

      const id = `${cx},${cz}:ground:${gx},${gz}`;
      if (modStore?.isRemoved(id)) continue;

      const scaleRoll = hash2i(gx, gz, seedNum + 10531);
      const yawRoll = hash2i(gx, gz, seedNum + 10639);
      const hueRoll = hash2i(gx, gz, seedNum + 10723);

      instances.push({
        id,
        speciesId: species.id,
        category: 'understory',
        layer: 'groundcover',
        chunkX: cx,
        chunkZ: cz,
        x: wx,
        y: Math.round(geo.elevation) + 1,
        smoothY: geo.elevation,
        z: wz,
        yaw: yawRoll * Math.PI * 2,
        scale: species.scaleMin + scaleRoll * (species.scaleMax - species.scaleMin),
        tiltX: (hash2i(gx, gz, seedNum + 10837) - 0.5) * 0.1,
        tiltZ: (hash2i(gx, gz, seedNum + 10949) - 0.5) * 0.1,
        hueJitter: (hueRoll - 0.5) * 0.16,
        slope,
        ecosystem: eco.primary,
        continentIndex: geo.continentIndex,
        growthStage: 1,
      });
      understoryCount++;
    }
  }

  // === LAYER 4: AQUATIC FLORA (Submerged Kelp/Seagrass/Macrophytes, Floating Lilies/Lotus, Emergent Reeds/Mangroves) ===
  const aqCellsPerAxis = 6;
  const aqCellSize = CHUNK_SIZE_X / aqCellsPerAxis; // ~2.667m
  const minGxA = cx * aqCellsPerAxis;
  const minGzA = cz * aqCellsPerAxis;

  for (let lz = 0; lz < aqCellsPerAxis; lz++) {
    const gz = minGzA + lz;
    for (let lx = 0; lx < aqCellsPerAxis; lx++) {
      const gx = minGxA + lx;
      const h1 = hash2i(gx, gz, seedNum + 12007);
      const h2 = hash2i(gx, gz, seedNum + 12109);
      const wx = x0 + (lx + 0.15 + h1 * 0.7) * aqCellSize;
      const wz = z0 + (lz + 0.15 + h2 * 0.7) * aqCellSize;

      const geo = world.sampleAt(wx, wz);
      const water = world.sampleWaterAt(wx, wz, 0, geo.elevation);

      // Photosynthetic depth ceiling (clear ocean shelves up to ~38m, turbid rivers/marshes shallower)
      const lightCutoffDepth = 38 * (1 - water.turbidity * 0.65);
      if (
        !water.hasWater ||
        water.isWaterfall ||
        water.depth < 0.06 ||
        water.depth > lightCutoffDepth
      ) {
        continue;
      }

      const slope = estimateTerrainSlope(wx, wz, world.tectonics, 1.5);
      if (slope > 0.78) continue;

      // Natural aquatic meadow/cluster patches vs open sandy/silty clearings
      const patchField = fbm2D(wx * 0.042, wz * 0.042, seedNum + 12301, 2) * 0.5 + 0.5;
      const spawnGate = hash2i(gx, gz, seedNum + 12413);
      const baseDensity =
        water.waterType === 'marsh'
          ? 0.78
          : water.waterType === 'lake'
            ? 0.64
            : water.waterType === 'river'
              ? 0.48
              : 0.52;
      if (spawnGate > baseDensity * (0.35 + patchField * 0.85)) continue;

      // Evaluate eligible aquatic species for local depth, salinity, current speed, turbidity
      let totalW = 0;
      const weights = new Array<number>(AQUATIC_SPECIES.length);
      for (let i = 0; i < AQUATIC_SPECIES.length; i++) {
        const sp = AQUATIC_SPECIES[i];
        const ap = sp.aquaticProfile;
        if (
          !ap ||
          water.depth < ap.minDepth ||
          water.depth > ap.maxDepth ||
          water.salinity < ap.minSalinity ||
          water.salinity > ap.maxSalinity ||
          water.currentSpeed > ap.maxCurrentSpeed ||
          water.turbidity > ap.maxTurbidity ||
          slope > sp.maxSlope
        ) {
          weights[i] = 0;
          continue;
        }
        weights[i] = ap.densityWeight;
        totalW += ap.densityWeight;
      }

      if (totalW <= 1e-4) continue;
      const spRoll = hash2i(gx, gz, seedNum + 12527) * totalW;
      let acc = spRoll;
      let chosen: VegetationSpeciesDef | null = null;
      for (let i = 0; i < AQUATIC_SPECIES.length; i++) {
        if (weights[i] <= 0) continue;
        acc -= weights[i];
        if (acc <= 0) {
          chosen = AQUATIC_SPECIES[i];
          break;
        }
      }
      if (!chosen || !chosen.aquaticProfile) continue;

      // Local spacing guard among aquatic & nearby emergent flora
      const minSpSq = chosen.minSpacing * chosen.minSpacing * 0.7;
      let blocked = false;
      for (let i = 0; i < instances.length; i++) {
        const ex = instances[i];
        const dx = wx - ex.x;
        const dz = wz - ex.z;
        if (dx * dx + dz * dz < (ex.speciesId === chosen.id ? minSpSq : 0.85 * 0.85)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const id = `${cx},${cz}:aquatic:${gx},${gz}`;
      if (modStore?.isRemoved(id)) continue;

      const scaleRoll = hash2i(gx, gz, seedNum + 12641);
      const yawRoll = hash2i(gx, gz, seedNum + 12757);
      const hueRoll = hash2i(gx, gz, seedNum + 12853);
      let scale = chosen.scaleMin + scaleRoll * (chosen.scaleMax - chosen.scaleMin);

      const zone = chosen.aquaticProfile.zone;
      let voxelAnchorY: number;
      let smoothAnchorY: number;

      if (zone === 'floating') {
        // Floating plants always rest cleanly on the water surface
        voxelAnchorY = water.baseSurfaceY;
        smoothAnchorY = water.baseSurfaceY;
      } else {
        // Submerged & emergent plants root firmly into bed terrain
        smoothAnchorY = geo.elevation;
        voxelAnchorY = Math.round(geo.elevation) + 1;

        if (zone === 'submerged') {
          // Strictly prevent submerged kelp/seagrass/algae from ever poking above the water surface
          const topBase = Math.max(smoothAnchorY, voxelAnchorY);
          const clearance = water.baseSurfaceY - 0.22 - topBase;
          if (clearance <= 0.32) continue;
          const maxScale = clearance / chosen.baseHeight;
          if (maxScale < 0.28) continue;
          if (scale > maxScale) scale = maxScale;
        }
      }

      const eco = evaluateEcosystem(wx, wz, world.tectonics, geo, slope);
      instances.push({
        id,
        speciesId: chosen.id,
        category: 'aquatic',
        layer: 'aquatic',
        chunkX: cx,
        chunkZ: cz,
        x: wx,
        y: voxelAnchorY,
        smoothY: smoothAnchorY,
        z: wz,
        yaw: yawRoll * Math.PI * 2,
        scale,
        tiltX: zone === 'floating' ? 0 : (hash2i(gx, gz, seedNum + 12917) - 0.5) * 0.08,
        tiltZ: zone === 'floating' ? 0 : (hash2i(gx, gz, seedNum + 12979) - 0.5) * 0.08,
        hueJitter: (hueRoll - 0.5) * 0.16,
        slope,
        ecosystem: eco.primary,
        continentIndex: geo.continentIndex,
        growthStage: modStore?.getGrowthStage(id) ?? 1,
      });
      aquaticCount++;
    }
  }

  // Append any future custom-planted flora stored in VegetationModificationStore
  if (modStore) {
    const planted = modStore.getPlantedForChunk(cx, cz);
    for (let i = 0; i < planted.length; i++) {
      const p = planted[i];
      if (!modStore.isRemoved(p.id)) {
        instances.push(p);
        if (p.category === 'tree') treeCount++;
        else if (p.category === 'prop') propCount++;
        else if (p.category === 'aquatic') aquaticCount++;
        else understoryCount++;
      }
    }
  }

  return {
    cx,
    cz,
    instances,
    treeCount,
    understoryCount,
    propCount,
    aquaticCount,
  };
}

export function getAllSpeciesIds(): VegetationSpeciesId[] {
  return ALL_VEGETATION_SPECIES.map((s) => s.id);
}

/**
 * Converts a vegetation instance into a selective collision `ObstacleShape` if its species/size
 * requires physical collision, or returns `null` for non-blocking flora (grass, flowers, ferns, reeds, small shrubs).
 * - Tree collisions strictly enclose the solid trunk cylinder (ignoring canopies/foliage).
 * - Fallen logs emit an oriented bounding box matching length, width, height, and yaw (jump-clearable).
 * - Boulders & outcrops emit compact cylinders allowing smooth navigation around edges.
 */
export function recordToObstacleShape(
  rec: VegetationInstanceRecord,
  useVoxelAnchor = true,
): ObstacleShape | null {
  const sp = VEGETATION_CATALOG[rec.speciesId];
  const col = sp.collision;
  if (col.kind === 'none') return null;

  if (
    col.kind === 'conditional_shrub_cylinder' &&
    col.minScaleForCollision !== undefined &&
    rec.scale < col.minScaleForCollision
  ) {
    return null;
  }

  const baseY = useVoxelAnchor ? rec.y : rec.smoothY;
  const height = col.height * rec.scale;

  if (col.kind === 'fallen_log_box') {
    const halfLen = (col.halfLength ?? 1.48) * rec.scale;
    const halfThick = col.radius * rec.scale;
    return {
      id: `veg_${rec.id}`,
      kind: 'box',
      x: rec.x,
      z: rec.z,
      halfWidth: halfLen,
      halfDepth: halfThick,
      rotationY: rec.yaw,
      baseY,
      height,
      label: sp.name,
    };
  }

  return {
    id: `veg_${rec.id}`,
    kind: 'circle',
    x: rec.x,
    z: rec.z,
    radius: col.radius * rec.scale,
    baseY,
    height,
    label: sp.name,
  };
}

/**
 * Collects selective physical vegetation obstacles around `(centerX, centerZ)` into `out`.
 * Filters out distant instances, removed instances, and non-overlapping elevations (e.g. jumping over a fallen log).
 */
export function collectVegetationObstaclesFromRecords(
  records: readonly VegetationInstanceRecord[],
  centerX: number,
  centerZ: number,
  queryRadius: number,
  actorY: number,
  actorHeight: number,
  includeAllElevations: boolean,
  useVoxelAnchor: boolean,
  out: ObstacleShape[],
  modStore?: VegetationModificationStore,
  onlyCameraSolidStop = false,
): void {
  const maxRadSq = queryRadius * queryRadius;

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (modStore?.isRemoved(rec.id)) continue;

    const sp = VEGETATION_CATALOG[rec.speciesId];
    if (sp.collision.kind === 'none') continue;
    if (onlyCameraSolidStop && !sp.collision.cameraSolidStop) continue;

    const dx = rec.x - centerX;
    const dz = rec.z - centerZ;
    if (dx * dx + dz * dz > maxRadSq) continue;

    const obs = recordToObstacleShape(rec, useVoxelAnchor);
    if (!obs) continue;

    if (!includeAllElevations) {
      const minY = obs.baseY ?? (useVoxelAnchor ? rec.y : rec.smoothY);
      const maxY = minY + obs.height;
      // Vertical clearance check: allows jumping cleanly over fallen logs or standing on high rocks/ledges
      if (actorY + actorHeight <= minY + 0.08 || actorY >= maxY - 0.1) {
        continue;
      }
    }

    out.push(obs);
  }
}
