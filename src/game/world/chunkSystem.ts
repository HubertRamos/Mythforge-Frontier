import * as THREE from 'three';
import { TerrainRayHit } from '../core/math';
import { EcosystemSample, evaluateEcosystem } from './ecosystemGenerator';
import { GeoSample } from './geologyGenerator';
import { hash3i } from './prng';
import {
  buildSectionDensityLattice,
  ChunkSubterraneanFeatures,
  evaluateSubterraneanVoxel,
  prepareChunkSubterraneanFeatures,
} from './subterraneanGenerator';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  MAX_SECTION_Y,
  MIN_SECTION_Y,
  SECTION_SIZE,
  VOXEL_STREAM_ALTITUDE_THRESHOLD,
  VOXEL_STREAM_RADIUS_CHUNKS,
  VoxelMaterialId,
} from './worldConfig';
import { WorldGeographicModel } from './worldData';
import {
  evaluateSurfaceMaterialBlend,
  getAtlasIndexForMaterial,
  WORLD_MATERIAL_PROFILES,
} from './worldMaterialSystem';
import {
  createWorldTerrainMaterial,
  WorldTerrainAtmosphereState,
  WorldTerrainMaterialHandle,
} from '../rendering/worldTerrainMaterial';
import { BURGH_STREET_BOUND_RADIUS } from '../civilization/burghRoadNetwork';
import { evaluateBurghStreetAt } from '../civilization/burghStreetSurface';
import { evaluateFreeBuildPavingAt } from '../learning/freeBuildPaving';
import { ConservativeVisibilitySystem } from './visibilityOcclusion';

const SECTION_VOXEL_COUNT = CHUNK_SIZE_X * SECTION_SIZE * CHUNK_SIZE_Z; // 4096

export interface VoxelSection {
  cx: number;
  cy: number;
  cz: number;
  voxels: Uint8Array; // 16 * 16 * 16 = 4096 bytes
  solidCount: number;
  occluded: boolean;
  dirty: boolean;
  mesh: THREE.Mesh | null;
  boundingBox: THREE.Box3;
  greedyRawFaces?: number;
  greedyMergedQuads?: number;
}

export interface VoxelChunk {
  cx: number;
  cz: number;
  minSurfaceY: number;
  maxSurfaceY: number;
  surfaceBandMinSecY: number;
  surfaceHeights: Int16Array; // 16 * 16
  surfaceMaterials: Uint8Array; // 16 * 16
  subsurfaceMaterials: Uint8Array; // 16 * 16
  surfaceTintRgb: Float32Array; // 16 * 16 * 3 ecosystem/biome surface tint
  surfaceBlendData: Float32Array; // 16 * 16 * 4 packed [primaryAtlas, secondaryAtlas, blend, wetnessOrEmissive]
  waterCeilings: Int16Array; // 16 * 16
  hasWaterMask: Uint8Array; // 16 * 16 (1 if ocean/lake/river/marsh at column)
  colGeoSamples: GeoSample[]; // 16 * 16
  subFeatures: ChunkSubterraneanFeatures;
  generatedSectionYs: Set<number>;
  sections: Map<number, VoxelSection>;
  columnBox: THREE.Box3;
  group: THREE.Group;
  ready: boolean;
  revealProgress: number;
}

export interface ChunkStreamingStats {
  loadedChunks: number;
  loadedSections: number;
  occludedSectionsSkipped: number;
  frustumCulledSections: number;
  occlusionCulledSections?: number;
  greedyRawFaces?: number;
  greedyMergedQuads?: number;
  greedyTrianglesSaved?: number;
  pendingBuildCount: number;
  lastBuildFrameMs: number;
  lastChunkGenMs?: number;
  lastMeshBuildMs?: number;
}

export interface ChunkPinTarget {
  x: number;
  y?: number;
  z: number;
  protectedRadiusChunks?: number;
}

export interface ChunkMotionHint {
  vx: number;
  vz: number;
  fwdX: number;
  fwdZ: number;
  lookaheadStrength?: number;
}

export interface VoxelColliderQuery {
  isSolidVoxel(ix: number, iy: number, iz: number): boolean;
  getSurfaceElevationAt(wx: number, wz: number): number;
}

export interface VoxelEditResult {
  modified: boolean;
  previousMaterial: VoxelMaterialId;
  exposedMaterials: VoxelMaterialId[];
}

function evaluateUnloadedVoxelPoint(
  ix: number,
  iy: number,
  iz: number,
  world: WorldGeographicModel,
  preFeatures?: ChunkSubterraneanFeatures,
): { solid: boolean; material: VoxelMaterialId } {
  const cx = Math.floor(ix / CHUNK_SIZE_X);
  const cy = Math.floor(iy / SECTION_SIZE);
  const cz = Math.floor(iz / CHUNK_SIZE_Z);
  const edits = world.modifications.getSectionEdits(cx, cy, cz);
  if (edits) {
    const lx = ix - cx * CHUNK_SIZE_X;
    const ly = iy - cy * SECTION_SIZE;
    const lz = iz - cz * CHUNK_SIZE_Z;
    const edited = edits.get(voxelIndex(lx, ly, lz));
    if (edited !== undefined) {
      return { solid: edited > 1, material: edited };
    }
  }

  const wx = ix + 0.5;
  const wz = iz + 0.5;
  const sample = world.sampleAt(wx, wz);
  const sy = Math.round(sample.elevation);
  const water = world.sampleWaterAt(wx, wz, 0, sample.elevation);

  if (iy > sy) {
    const waterTop = water.hasWater
      ? Math.floor(Math.max(world.config.seaLevel, water.baseSurfaceY))
      : world.config.seaLevel;
    return { solid: false, material: iy <= waterTop ? 1 : 0 };
  }

  const evalRes = evaluateSubterraneanVoxel(
    ix,
    iy,
    iz,
    sy,
    sample.surfaceMaterial,
    sample.subsurfaceMaterial,
    sample,
    world.tectonics,
    water.hasWater,
    preFeatures,
  );
  if (evalRes.solid && iy === sy && !water.hasWater) {
    const anchor = world.getBurghStreetAnchor();
    if (anchor) {
      const street = evaluateBurghStreetAt(wx, wz, anchor.x, anchor.z, world.tectonics.seedNum);
      if (street?.isCorePaving) {
        return { solid: true, material: street.primaryMaterial };
      }
    }
    const freePaving = world.getFreeBuildPaving();
    if (freePaving) {
      const creativeStreet = evaluateFreeBuildPavingAt(wx, wz, freePaving, world.tectonics.seedNum);
      if (creativeStreet?.isCorePaving) {
        return { solid: true, material: creativeStreet.primaryMaterial };
      }
    }
  }
  return { solid: evalRes.solid, material: evalRes.material };
}

/**
 * Pure geographic voxel solidity query (respects caves, caverns & WorldModificationStore edits without needing Three.js meshes).
 */
export function createGeographicVoxelQuery(world: WorldGeographicModel): VoxelColliderQuery {
  return {
    isSolidVoxel(ix: number, iy: number, iz: number): boolean {
      return evaluateUnloadedVoxelPoint(ix, iy, iz, world).solid;
    },
    getSurfaceElevationAt(wx: number, wz: number): number {
      return world.getElevationAt(wx, wz);
    },
  };
}

/**
 * Fast 3D Amanatides-Woo DDA voxel raymarch against `VoxelColliderQuery`.
 * Returns exact entry surface point, distance, and face normal without scanning chunk meshes.
 */
export function raycastVoxelCollider(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDist: number,
  collider: VoxelColliderQuery,
): TerrainRayHit | null {
  if (maxDist <= 0) return null;
  const dirLen = Math.hypot(dirX, dirY, dirZ);
  if (dirLen < 1e-6) return null;

  const dx = dirX / dirLen;
  const dy = dirY / dirLen;
  const dz = dirZ / dirLen;

  let ix = Math.floor(originX);
  let iy = Math.floor(originY);
  let iz = Math.floor(originZ);

  if (collider.isSolidVoxel(ix, iy, iz)) {
    return {
      distance: 0,
      x: originX,
      y: originY,
      z: originZ,
      normalX: -dx,
      normalY: -dy,
      normalZ: -dz,
    };
  }

  const stepX = dx > 1e-8 ? 1 : dx < -1e-8 ? -1 : 0;
  const stepY = dy > 1e-8 ? 1 : dy < -1e-8 ? -1 : 0;
  const stepZ = dz > 1e-8 ? 1 : dz < -1e-8 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepX > 0 ? (ix + 1 - originX) * tDeltaX : stepX < 0 ? (originX - ix) * tDeltaX : Infinity;
  let tMaxY =
    stepY > 0 ? (iy + 1 - originY) * tDeltaY : stepY < 0 ? (originY - iy) * tDeltaY : Infinity;
  let tMaxZ =
    stepZ > 0 ? (iz + 1 - originZ) * tDeltaZ : stepZ < 0 ? (originZ - iz) * tDeltaZ : Infinity;

  let t = 0;
  let normalX = 0;
  let normalY = 1;
  let normalZ = 0;
  const maxSteps = Math.ceil(maxDist * 3) + 16;

  for (let s = 0; s < maxSteps; s++) {
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      if (tMaxX > maxDist) return null;
      ix += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
      normalX = -stepX;
      normalY = 0;
      normalZ = 0;
    } else if (tMaxY <= tMaxZ) {
      if (tMaxY > maxDist) return null;
      iy += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
      normalX = 0;
      normalY = -stepY;
      normalZ = 0;
    } else {
      if (tMaxZ > maxDist) return null;
      iz += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      normalX = 0;
      normalY = 0;
      normalZ = -stepZ;
    }

    if (collider.isSolidVoxel(ix, iy, iz)) {
      return {
        distance: t,
        x: originX + dx * t,
        y: originY + dy * t,
        z: originZ + dz * t,
        normalX,
        normalY,
        normalZ,
      };
    }
  }

  return null;
}

function voxelIndex(lx: number, ly: number, lz: number): number {
  return (ly * SECTION_SIZE + lz) * CHUNK_SIZE_X + lx;
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

const _chunkRawElev = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
const _chunkGridEco = new Array<ReturnType<typeof evaluateEcosystem>>(25);
const _ecoTintScratch: [number, number, number] = [0, 0, 0];
const _ecoForBlendScratch: EcosystemSample = {
  worldX: 0,
  worldZ: 0,
  continentIndex: 0,
  continentArchetype: 'heartland',
  primary: 'temperate_forest',
  secondary: 'temperate_forest',
  ecotoneBlend: 0,
  temperature: 0.5,
  moisture: 0.5,
  fertility: 0.5,
  slope: 0,
  treeDensity: 0,
  understoryDensity: 0,
  clearingFactor: 0,
  riparianFactor: 0,
  groundTint: _ecoTintScratch,
};

/**
 * Materializes a single 16x16x16 VoxelSection `(cx, cy, cz)` for an existing VoxelChunk
 * using full subterranean density & macro-features + persisted edits.
 */
export function generateChunkSectionIfMissing(
  chunk: VoxelChunk,
  cy: number,
  world: WorldGeographicModel,
): VoxelSection | null {
  const existing = chunk.sections.get(cy);
  if (existing) return existing;
  if (chunk.generatedSectionYs.has(cy)) return null;
  if (cy < MIN_SECTION_Y || cy > MAX_SECTION_Y) return null;

  chunk.generatedSectionYs.add(cy);

  const worldX0 = chunk.cx * CHUNK_SIZE_X;
  const secY0 = cy * SECTION_SIZE;
  const worldZ0 = chunk.cz * CHUNK_SIZE_Z;
  const subFeatures = chunk.subFeatures;
  const seedNum = subFeatures.seedNum;
  const lattice =
    secY0 <= chunk.maxSurfaceY - 3
      ? buildSectionDensityLattice(chunk.cx, cy, chunk.cz, seedNum)
      : undefined;

  const voxels = new Uint8Array(SECTION_VOXEL_COUNT);
  let solidCount = 0;

  for (let ly = 0; ly < SECTION_SIZE; ly++) {
    const wy = secY0 + ly;
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = worldZ0 + lz;
      const rowOff = lz * CHUNK_SIZE_X;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const colIdx = rowOff + lx;
        const sy = chunk.surfaceHeights[colIdx];
        let mat: VoxelMaterialId = 0;
        if (wy <= sy) {
          const evalRes = evaluateSubterraneanVoxel(
            worldX0 + lx,
            wy,
            wz,
            sy,
            chunk.surfaceMaterials[colIdx] as VoxelMaterialId,
            chunk.subsurfaceMaterials[colIdx] as VoxelMaterialId,
            chunk.colGeoSamples[colIdx],
            world.tectonics,
            chunk.hasWaterMask[colIdx] === 1,
            subFeatures,
            lattice,
            lx,
            ly,
            lz,
          );
          mat = evalRes.material;
        } else if (wy <= chunk.waterCeilings[colIdx]) {
          mat = 1; // Logical water
        }
        if (mat !== 0) {
          voxels[voxelIndex(lx, ly, lz)] = mat;
          if (mat > 1) solidCount++;
        }
      }
    }
  }

  const edits = world.modifications.getSectionEdits(chunk.cx, cy, chunk.cz);
  if (edits) {
    for (const [idx, editedMat] of edits) {
      const prev = voxels[idx];
      if (prev > 1 && editedMat <= 1) solidCount--;
      else if (prev <= 1 && editedMat > 1) solidCount++;
      voxels[idx] = editedMat;
    }
  }

  if (solidCount > 0 || (edits && edits.size > 0)) {
    const boundingBox = new THREE.Box3(
      new THREE.Vector3(worldX0, secY0, worldZ0),
      new THREE.Vector3(worldX0 + CHUNK_SIZE_X, secY0 + SECTION_SIZE, worldZ0 + CHUNK_SIZE_Z),
    );
    const sec: VoxelSection = {
      cx: chunk.cx,
      cy,
      cz: chunk.cz,
      voxels,
      solidCount,
      occluded: false,
      dirty: true,
      mesh: null,
      boundingBox,
    };
    chunk.sections.set(cy, sec);
    if (secY0 < chunk.columnBox.min.y) {
      chunk.columnBox.min.y = secY0;
    }
    if (secY0 + SECTION_SIZE > chunk.columnBox.max.y) {
      chunk.columnBox.max.y = secY0 + SECTION_SIZE;
    }
    return sec;
  }

  return null;
}

/**
 * Generates deterministic 16x16 horizontal chunk data with sparse 16x16x16 vertical sections
 * from the decoupled WorldGeographicModel, including multi-layer subterranean geology,
 * natural cave openings, winding tunnel/cavern structures, and persisted voxel edits.
 */
export function generateVoxelChunkData(
  cx: number,
  cz: number,
  world: WorldGeographicModel,
  focusY?: number,
): VoxelChunk {
  const worldX0 = cx * CHUNK_SIZE_X;
  const worldZ0 = cz * CHUNK_SIZE_Z;
  const seedNum = world.tectonics.seedNum;

  const surfaceHeights = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const surfaceMaterials = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const subsurfaceMaterials = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const surfaceTintRgb = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z * 3);
  const surfaceBlendData = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z * 4);
  const waterCeilings = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const hasWaterMask = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const colGeoSamples = new Array<GeoSample>(CHUNK_SIZE_X * CHUNK_SIZE_Z);

  const rawElev = _chunkRawElev;
  const gridEco = _chunkGridEco;

  // Sample ecosystem baseline on coarse 5x5 grid across [0..16]x[0..16] for fast temperature/moisture continuity
  for (let gz = 0; gz < 5; gz++) {
    for (let gx = 0; gx < 5; gx++) {
      gridEco[gz * 5 + gx] = evaluateEcosystem(
        worldX0 + gx * 4,
        worldZ0 + gz * 4,
        world.tectonics,
      );
    }
  }

  let minSurfaceY = Infinity;
  let maxSurfaceY = -Infinity;

  for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
    const wz = worldZ0 + lz + 0.5;
    const rowOff = lz * CHUNK_SIZE_X;
    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      const idx = rowOff + lx;
      const wx = worldX0 + lx + 0.5;
      const sample = world.sampleAt(wx, wz);
      colGeoSamples[idx] = sample;
      rawElev[idx] = sample.elevation;
      const sy = Math.round(sample.elevation);
      surfaceHeights[idx] = sy;
      if (sy < minSurfaceY) minSurfaceY = sy;
      if (sy > maxSurfaceY) maxSurfaceY = sy;
    }
  }

  const burghAnchor = world.getBurghStreetAnchor();
  const checkBurghStreets =
    burghAnchor !== null &&
    worldX0 + CHUNK_SIZE_X >= burghAnchor.x - BURGH_STREET_BOUND_RADIUS &&
    worldX0 <= burghAnchor.x + BURGH_STREET_BOUND_RADIUS &&
    worldZ0 + CHUNK_SIZE_Z >= burghAnchor.z - BURGH_STREET_BOUND_RADIUS &&
    worldZ0 <= burghAnchor.z + BURGH_STREET_BOUND_RADIUS;

  const freeBuildPaving = world.getFreeBuildPaving();

  for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
    const fz = (lz + 0.5) / 4;
    const iz0 = Math.min(3, Math.floor(fz));
    const tz = fz - iz0;
    const wz = worldZ0 + lz + 0.5;
    const rowOff = lz * CHUNK_SIZE_X;
    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      const fx = (lx + 0.5) / 4;
      const ix0 = Math.min(3, Math.floor(fx));
      const tx = fx - ix0;

      const idx = rowOff + lx;
      const wx = worldX0 + lx + 0.5;
      const sample = colGeoSamples[idx];

      // Central-difference slope across 1m voxel grid for consistent surface rock exposure
      const hL = lx > 0 ? rawElev[idx - 1] : world.getElevationAt(wx - 1, wz);
      const hR = lx < CHUNK_SIZE_X - 1 ? rawElev[idx + 1] : world.getElevationAt(wx + 1, wz);
      const hD = lz > 0 ? rawElev[idx - CHUNK_SIZE_X] : world.getElevationAt(wx, wz - 1);
      const hU = lz < CHUNK_SIZE_Z - 1 ? rawElev[idx + CHUNK_SIZE_X] : world.getElevationAt(wx, wz + 1);
      const slopeGrad = Math.hypot(hR - hL, hU - hD) * 0.5;
      const slopeSteepness = 1 - 1 / Math.sqrt(1 + slopeGrad * slopeGrad);

      const e00 = gridEco[iz0 * 5 + ix0];
      const e10 = gridEco[iz0 * 5 + ix0 + 1];
      const e01 = gridEco[(iz0 + 1) * 5 + ix0];
      const e11 = gridEco[(iz0 + 1) * 5 + ix0 + 1];
      const ecoSample = evaluateEcosystem(wx, wz, world.tectonics, sample, slopeGrad);
      const topR = e00.groundTint[0] * (1 - tx) + e10.groundTint[0] * tx;
      const topG = e00.groundTint[1] * (1 - tx) + e10.groundTint[1] * tx;
      const topB = e00.groundTint[2] * (1 - tx) + e10.groundTint[2] * tx;
      const botR = e01.groundTint[0] * (1 - tx) + e11.groundTint[0] * tx;
      const botG = e01.groundTint[1] * (1 - tx) + e11.groundTint[1] * tx;
      const botB = e01.groundTint[2] * (1 - tx) + e11.groundTint[2] * tx;
      _ecoTintScratch[0] = topR * (1 - tz) + botR * tz;
      _ecoTintScratch[1] = topG * (1 - tz) + botG * tz;
      _ecoTintScratch[2] = topB * (1 - tz) + botB * tz;
      _ecoForBlendScratch.worldX = ecoSample.worldX;
      _ecoForBlendScratch.worldZ = ecoSample.worldZ;
      _ecoForBlendScratch.continentIndex = ecoSample.continentIndex;
      _ecoForBlendScratch.continentArchetype = ecoSample.continentArchetype;
      _ecoForBlendScratch.primary = ecoSample.primary;
      _ecoForBlendScratch.secondary = ecoSample.secondary;
      _ecoForBlendScratch.ecotoneBlend = ecoSample.ecotoneBlend;
      _ecoForBlendScratch.temperature = ecoSample.temperature;
      _ecoForBlendScratch.moisture = ecoSample.moisture;
      _ecoForBlendScratch.fertility = ecoSample.fertility;
      _ecoForBlendScratch.slope = ecoSample.slope;
      _ecoForBlendScratch.treeDensity = ecoSample.treeDensity;
      _ecoForBlendScratch.understoryDensity = ecoSample.understoryDensity;
      _ecoForBlendScratch.clearingFactor = ecoSample.clearingFactor;
      _ecoForBlendScratch.riparianFactor = ecoSample.riparianFactor;

      const water = world.sampleWaterAt(wx, wz, 0, sample.elevation);
      hasWaterMask[idx] = water.hasWater || sample.isOcean ? 1 : 0;
      waterCeilings[idx] = water.hasWater
        ? Math.floor(Math.max(world.config.seaLevel, water.baseSurfaceY))
        : world.config.seaLevel;

      let streetOverlay =
        checkBurghStreets && burghAnchor
          ? evaluateBurghStreetAt(wx, wz, burghAnchor.x, burghAnchor.z, seedNum)
          : null;
      if (!streetOverlay && freeBuildPaving) {
        streetOverlay = evaluateFreeBuildPavingAt(wx, wz, freeBuildPaving, seedNum);
      }

      const blendInfo = evaluateSurfaceMaterialBlend(
        sample,
        _ecoForBlendScratch,
        slopeSteepness,
        water,
        seedNum,
        streetOverlay,
      );

      surfaceMaterials[idx] = blendInfo.primary;
      subsurfaceMaterials[idx] = sample.subsurfaceMaterial;
      surfaceTintRgb[idx * 3] = blendInfo.tintRgb[0];
      surfaceTintRgb[idx * 3 + 1] = blendInfo.tintRgb[1];
      surfaceTintRgb[idx * 3 + 2] = blendInfo.tintRgb[2];

      const pProf = WORLD_MATERIAL_PROFILES[blendInfo.primary];
      surfaceBlendData[idx * 4] = blendInfo.primaryAtlas;
      surfaceBlendData[idx * 4 + 1] = blendInfo.secondaryAtlas;
      surfaceBlendData[idx * 4 + 2] = blendInfo.blend;
      surfaceBlendData[idx * 4 + 3] =
        pProf && pProf.emissiveStrength > 0.05 ? 1 + pProf.emissiveStrength : blendInfo.wetness;
    }
  }

  const subFeatures = prepareChunkSubterraneanFeatures(cx, cz, world.tectonics);
  const surfaceBandMinSecY = Math.max(
    MIN_SECTION_Y,
    Math.floor((minSurfaceY - 20) / SECTION_SIZE),
  );
  const maxSecY = Math.min(MAX_SECTION_Y, Math.floor((maxSurfaceY + 2) / SECTION_SIZE));
  let initMinSecY = surfaceBandMinSecY;
  if (subFeatures.hasSurfaceOpening) {
    initMinSecY = Math.max(
      MIN_SECTION_Y,
      Math.min(initMinSecY, Math.floor(subFeatures.minOpeningY / SECTION_SIZE) - 1),
    );
  }

  const sections = new Map<number, VoxelSection>();
  const generatedSectionYs = new Set<number>();

  const group = new THREE.Group();
  group.name = `VoxelChunk_${cx}_${cz}`;

  const columnBox = new THREE.Box3(
    new THREE.Vector3(worldX0, initMinSecY * SECTION_SIZE, worldZ0),
    new THREE.Vector3(worldX0 + CHUNK_SIZE_X, maxSurfaceY + 8, worldZ0 + CHUNK_SIZE_Z),
  );

  const chunk: VoxelChunk = {
    cx,
    cz,
    minSurfaceY,
    maxSurfaceY,
    surfaceBandMinSecY,
    surfaceHeights,
    surfaceMaterials,
    subsurfaceMaterials,
    surfaceTintRgb,
    surfaceBlendData,
    waterCeilings,
    hasWaterMask,
    colGeoSamples,
    subFeatures,
    generatedSectionYs,
    sections,
    columnBox,
    group,
    ready: false,
    revealProgress: 1,
  };

  // Generate surface band sections (and surface entrance throat when present)
  for (let cy = initMinSecY; cy <= maxSecY; cy++) {
    generateChunkSectionIfMissing(chunk, cy, world);
  }

  // Also materialize vertical explorer focus window when spawning/teleporting directly underground
  if (focusY !== undefined) {
    const focusSecY = Math.floor(focusY / SECTION_SIZE);
    if (focusSecY < initMinSecY + 1) {
      const fMin = Math.max(MIN_SECTION_Y, focusSecY - 2);
      const fMax = Math.min(maxSecY, focusSecY + 2);
      for (let cy = fMin; cy <= fMax; cy++) {
        generateChunkSectionIfMissing(chunk, cy, world);
      }
    }
  }

  // Always restore any persisted player-modified sections (e.g. elevated leveling fills or deep mines)
  const editedSecYs = world.modifications.getEditedSectionsForChunk(cx, cz);
  for (let i = 0; i < editedSecYs.length; i++) {
    generateChunkSectionIfMissing(chunk, editedSecYs[i], world);
  }

  return chunk;
}

const FACE_NORMALS: readonly [number, number, number, number][] = [
  [0, 1, 0, 1.0], // +Y top
  [0, -1, 0, 0.56], // -Y bottom
  [1, 0, 0, 0.85], // +X
  [-1, 0, 0, 0.8], // -X
  [0, 0, 1, 0.9], // +Z
  [0, 0, -1, 0.76], // -Z
];

const FACE_VERTS: readonly [number, number, number][][] = [
  // +Y
  [
    [0, 1, 1],
    [1, 1, 1],
    [1, 1, 0],
    [0, 1, 0],
  ],
  // -Y
  [
    [0, 0, 0],
    [1, 0, 0],
    [1, 0, 1],
    [0, 0, 1],
  ],
  // +X
  [
    [1, 0, 1],
    [1, 0, 0],
    [1, 1, 0],
    [1, 1, 1],
  ],
  // -X
  [
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 1],
    [0, 1, 0],
  ],
  // +Z
  [
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
  // -Z
  [
    [1, 0, 0],
    [0, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
  ],
];

let _meshScratchCapVerts = 24576;
let _posScratch = new Float32Array(_meshScratchCapVerts * 3);
let _normScratch = new Float32Array(_meshScratchCapVerts * 3);
let _colScratch = new Float32Array(_meshScratchCapVerts * 3);
let _tdScratch = new Float32Array(_meshScratchCapVerts * 4);
let _idxScratch = new Uint32Array((_meshScratchCapVerts / 4) * 6);

function ensureMeshScratchVerts(requiredVerts: number): void {
  if (requiredVerts <= _meshScratchCapVerts) return;
  let nextCap = _meshScratchCapVerts;
  while (nextCap < requiredVerts) nextCap *= 2;
  const newPos = new Float32Array(nextCap * 3);
  newPos.set(_posScratch);
  _posScratch = newPos;
  const newNorm = new Float32Array(nextCap * 3);
  newNorm.set(_normScratch);
  _normScratch = newNorm;
  const newCol = new Float32Array(nextCap * 3);
  newCol.set(_colScratch);
  _colScratch = newCol;
  const newTd = new Float32Array(nextCap * 4);
  newTd.set(_tdScratch);
  _tdScratch = newTd;
  const newIdx = new Uint32Array((nextCap / 4) * 6);
  newIdx.set(_idxScratch);
  _idxScratch = newIdx;
  _meshScratchCapVerts = nextCap;
}

const _edgeSurfPosX = new Int16Array(16);
const _edgeSurfNegX = new Int16Array(16);
const _edgeSurfPosZ = new Int16Array(16);
const _edgeSurfNegZ = new Int16Array(16);

const GREEDY_DIR_STRIDE = 16 * 16 * 16; // 4096 slice cells per face direction
const _gActive = new Uint8Array(6 * GREEDY_DIR_STRIDE);
const _gPrimary = new Uint8Array(6 * GREEDY_DIR_STRIDE);
const _gSecondary = new Uint8Array(6 * GREEDY_DIR_STRIDE);
const _gBlend = new Float32Array(6 * GREEDY_DIR_STRIDE);
const _gExtra = new Float32Array(6 * GREEDY_DIR_STRIDE);
const _gR = new Float32Array(6 * GREEDY_DIR_STRIDE);
const _gG = new Float32Array(6 * GREEDY_DIR_STRIDE);
const _gB = new Float32Array(6 * GREEDY_DIR_STRIDE);

let _lastGreedyRawFaces = 0;
let _lastGreedyMergedQuads = 0;

export function getLastGreedySectionStats(): { rawFaces: number; mergedQuads: number; trianglesSaved: number } {
  return {
    rawFaces: _lastGreedyRawFaces,
    mergedQuads: _lastGreedyMergedQuads,
    trianglesSaved: Math.max(0, (_lastGreedyRawFaces - _lastGreedyMergedQuads) * 2),
  };
}

/**
 * Builds face-culled, 2D Greedy-Meshed BufferGeometry for a single 16x16x16 VoxelSection with per-face
 * multi-material texture data (`aTerrainData`), subterranean strata tinting, and seamless chunk borders.
 * Coplanar adjacent faces sharing compatible atlas indices, wetness/emissive mode, and smooth RGB tint
 * are merged per slice while preserving world-space triplanar mapping via continuous world `position`.
 */
export function buildSectionMeshGeometry(
  chunk: VoxelChunk,
  section: VoxelSection,
  world: WorldGeographicModel,
  neighborChunks?: ReadonlyMap<string, VoxelChunk>,
): THREE.BufferGeometry | null {
  if (section.solidCount === 0) {
    section.occluded = true;
    return null;
  }

  const voxels = section.voxels;
  const wx0 = section.cx * CHUNK_SIZE_X;
  const wy0 = section.cy * SECTION_SIZE;
  const wz0 = section.cz * CHUNK_SIZE_Z;
  const seedNum = world.tectonics.seedNum;

  // Pre-resolve vertical & horizontal neighbor sections and edits ONCE per section
  const secAbove = chunk.sections.get(section.cy + 1) ?? null;
  const secBelow = chunk.sections.get(section.cy - 1) ?? null;
  const voxelsAbove = secAbove ? secAbove.voxels : null;
  const voxelsBelow = secBelow ? secBelow.voxels : null;
  const editsAbove = voxelsAbove ? null : world.modifications.getSectionEdits(chunk.cx, section.cy + 1, chunk.cz);
  const editsBelow = voxelsBelow ? null : world.modifications.getSectionEdits(chunk.cx, section.cy - 1, chunk.cz);

  const nChunkPosX = neighborChunks ? neighborChunks.get(chunkKey(chunk.cx + 1, chunk.cz)) ?? null : null;
  const nChunkNegX = neighborChunks ? neighborChunks.get(chunkKey(chunk.cx - 1, chunk.cz)) ?? null : null;
  const nChunkPosZ = neighborChunks ? neighborChunks.get(chunkKey(chunk.cx, chunk.cz + 1)) ?? null : null;
  const nChunkNegZ = neighborChunks ? neighborChunks.get(chunkKey(chunk.cx, chunk.cz - 1)) ?? null : null;

  const nSecPosX = nChunkPosX ? nChunkPosX.sections.get(section.cy) ?? null : null;
  const nSecNegX = nChunkNegX ? nChunkNegX.sections.get(section.cy) ?? null : null;
  const nSecPosZ = nChunkPosZ ? nChunkPosZ.sections.get(section.cy) ?? null : null;
  const nSecNegZ = nChunkNegZ ? nChunkNegZ.sections.get(section.cy) ?? null : null;

  const voxelsPosX = nSecPosX ? nSecPosX.voxels : null;
  const voxelsNegX = nSecNegX ? nSecNegX.voxels : null;
  const voxelsPosZ = nSecPosZ ? nSecPosZ.voxels : null;
  const voxelsNegZ = nSecNegZ ? nSecNegZ.voxels : null;

  const editsPosX = voxelsPosX ? null : world.modifications.getSectionEdits(chunk.cx + 1, section.cy, chunk.cz);
  const editsNegX = voxelsNegX ? null : world.modifications.getSectionEdits(chunk.cx - 1, section.cy, chunk.cz);
  const editsPosZ = voxelsPosZ ? null : world.modifications.getSectionEdits(chunk.cx, section.cy, chunk.cz + 1);
  const editsNegZ = voxelsNegZ ? null : world.modifications.getSectionEdits(chunk.cx, section.cy, chunk.cz - 1);

  for (let k = 0; k < 16; k++) {
    _edgeSurfPosX[k] = nChunkPosX
      ? nChunkPosX.surfaceHeights[k * 16]
      : Math.round(world.getElevationAt(wx0 + 16.5, wz0 + k + 0.5));
    _edgeSurfNegX[k] = nChunkNegX
      ? nChunkNegX.surfaceHeights[k * 16 + 15]
      : Math.round(world.getElevationAt(wx0 - 0.5, wz0 + k + 0.5));
    _edgeSurfPosZ[k] = nChunkPosZ
      ? nChunkPosZ.surfaceHeights[k]
      : Math.round(world.getElevationAt(wx0 + k + 0.5, wz0 + 16.5));
    _edgeSurfNegZ[k] = nChunkNegZ
      ? nChunkNegZ.surfaceHeights[15 * 16 + k]
      : Math.round(world.getElevationAt(wx0 + k + 0.5, wz0 - 0.5));
  }

  let featPosX: ChunkSubterraneanFeatures | null = null;
  let featNegX: ChunkSubterraneanFeatures | null = null;
  let featPosZ: ChunkSubterraneanFeatures | null = null;
  let featNegZ: ChunkSubterraneanFeatures | null = null;

  const isUnloadedColumnSolid = (
    gx: number,
    gy: number,
    gz: number,
    edgeSurfY: number,
    dir: 'self' | 'px' | 'nx' | 'pz' | 'nz',
    nChunk: VoxelChunk | null,
    nlx: number,
    nlz: number,
  ): boolean => {
    if (gy > edgeSurfY) return false;
    if (nChunk) {
      const colIdx = nlz * CHUNK_SIZE_X + nlx;
      return evaluateSubterraneanVoxel(
        gx,
        gy,
        gz,
        edgeSurfY,
        nChunk.surfaceMaterials[colIdx] as VoxelMaterialId,
        nChunk.subsurfaceMaterials[colIdx] as VoxelMaterialId,
        nChunk.colGeoSamples[colIdx],
        world.tectonics,
        nChunk.hasWaterMask[colIdx] === 1,
        nChunk.subFeatures,
      ).solid;
    }
    if (dir === 'self') {
      const colIdx = nlz * CHUNK_SIZE_X + nlx;
      return evaluateSubterraneanVoxel(
        gx,
        gy,
        gz,
        edgeSurfY,
        chunk.surfaceMaterials[colIdx] as VoxelMaterialId,
        chunk.subsurfaceMaterials[colIdx] as VoxelMaterialId,
        chunk.colGeoSamples[colIdx],
        world.tectonics,
        chunk.hasWaterMask[colIdx] === 1,
        chunk.subFeatures,
      ).solid;
    }
    let feat: ChunkSubterraneanFeatures;
    if (dir === 'px') {
      feat = featPosX ?? (featPosX = prepareChunkSubterraneanFeatures(chunk.cx + 1, chunk.cz, world.tectonics));
    } else if (dir === 'nx') {
      feat = featNegX ?? (featNegX = prepareChunkSubterraneanFeatures(chunk.cx - 1, chunk.cz, world.tectonics));
    } else if (dir === 'pz') {
      feat = featPosZ ?? (featPosZ = prepareChunkSubterraneanFeatures(chunk.cx, chunk.cz + 1, world.tectonics));
    } else {
      feat = featNegZ ?? (featNegZ = prepareChunkSubterraneanFeatures(chunk.cx, chunk.cz - 1, world.tectonics));
    }
    return evaluateUnloadedVoxelPoint(gx, gy, gz, world, feat).solid;
  };

  _gActive.fill(0);
  let rawFaces = 0;

  for (let ly = 0; ly < SECTION_SIZE; ly++) {
    const wy = wy0 + ly;
    const isBottomSlice = ly === 0;
    const isTopSlice = ly === SECTION_SIZE - 1;
    const lyOff = ly * 256;

    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = wz0 + lz;
      const isNegZ = lz === 0;
      const isPosZ = lz === CHUNK_SIZE_Z - 1;
      const rowOff = lyOff + lz * CHUNK_SIZE_X;
      const colRowOff = lz * CHUNK_SIZE_X;

      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const idx = rowOff + lx;
        const mat = voxels[idx];
        if (mat <= 1) continue; // Skip air & logical water

        // 0: +Y, 1: -Y, 2: +X, 3: -X, 4: +Z, 5: -Z
        let solidTop: boolean;
        if (!isTopSlice) {
          solidTop = voxels[idx + 256] > 1;
        } else if (voxelsAbove) {
          solidTop = voxelsAbove[lz * 16 + lx] > 1;
        } else if (chunk.generatedSectionYs.has(section.cy + 1)) {
          solidTop = false;
        } else {
          const edited = editsAbove?.get(lz * 16 + lx);
          solidTop =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(
                  wx0 + lx,
                  wy + 1,
                  wz,
                  chunk.surfaceHeights[colRowOff + lx],
                  'self',
                  chunk,
                  lx,
                  lz,
                );
        }

        let solidBot: boolean;
        if (!isBottomSlice) {
          solidBot = voxels[idx - 256] > 1;
        } else if (voxelsBelow) {
          solidBot = voxelsBelow[15 * 256 + lz * 16 + lx] > 1;
        } else if (chunk.generatedSectionYs.has(section.cy - 1)) {
          solidBot = false;
        } else {
          const edited = editsBelow?.get(15 * 256 + lz * 16 + lx);
          solidBot =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(
                  wx0 + lx,
                  wy - 1,
                  wz,
                  chunk.surfaceHeights[colRowOff + lx],
                  'self',
                  chunk,
                  lx,
                  lz,
                );
        }

        let solidPosX: boolean;
        if (lx < 15) {
          solidPosX = voxels[idx + 1] > 1;
        } else if (voxelsPosX) {
          solidPosX = voxelsPosX[lyOff + lz * 16] > 1;
        } else if (nChunkPosX?.generatedSectionYs.has(section.cy)) {
          solidPosX = false;
        } else {
          const edited = editsPosX?.get(lyOff + lz * 16);
          solidPosX =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(wx0 + 16, wy, wz, _edgeSurfPosX[lz], 'px', nChunkPosX, 0, lz);
        }

        let solidNegX: boolean;
        if (lx > 0) {
          solidNegX = voxels[idx - 1] > 1;
        } else if (voxelsNegX) {
          solidNegX = voxelsNegX[lyOff + lz * 16 + 15] > 1;
        } else if (nChunkNegX?.generatedSectionYs.has(section.cy)) {
          solidNegX = false;
        } else {
          const edited = editsNegX?.get(lyOff + lz * 16 + 15);
          solidNegX =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(wx0 - 1, wy, wz, _edgeSurfNegX[lz], 'nx', nChunkNegX, 15, lz);
        }

        let solidPosZ: boolean;
        if (!isPosZ) {
          solidPosZ = voxels[idx + 16] > 1;
        } else if (voxelsPosZ) {
          solidPosZ = voxelsPosZ[lyOff + lx] > 1;
        } else if (nChunkPosZ?.generatedSectionYs.has(section.cy)) {
          solidPosZ = false;
        } else {
          const edited = editsPosZ?.get(lyOff + lx);
          solidPosZ =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(wx0 + lx, wy, wz0 + 16, _edgeSurfPosZ[lx], 'pz', nChunkPosZ, lx, 0);
        }

        let solidNegZ: boolean;
        if (!isNegZ) {
          solidNegZ = voxels[idx - 16] > 1;
        } else if (voxelsNegZ) {
          solidNegZ = voxelsNegZ[lyOff + 15 * 16 + lx] > 1;
        } else if (nChunkNegZ?.generatedSectionYs.has(section.cy)) {
          solidNegZ = false;
        } else {
          const edited = editsNegZ?.get(lyOff + 15 * 16 + lx);
          solidNegZ =
            edited !== undefined
              ? edited > 1
              : isUnloadedColumnSolid(wx0 + lx, wy, wz0 - 1, _edgeSurfNegZ[lx], 'nz', nChunkNegZ, lx, 15);
        }

        if (solidTop && solidBot && solidPosX && solidNegX && solidPosZ && solidNegZ) {
          continue; // Interior solid voxel: 0 faces exposed, skip shading work!
        }

        const faceMask =
          (solidTop ? 0 : 1) |
          (solidBot ? 0 : 2) |
          (solidPosX ? 0 : 4) |
          (solidNegX ? 0 : 8) |
          (solidPosZ ? 0 : 16) |
          (solidNegZ ? 0 : 32);

        const colIdx = colRowOff + lx;
        const sy = chunk.surfaceHeights[colIdx];
        const matProf = WORLD_MATERIAL_PROFILES[mat] ?? WORLD_MATERIAL_PROFILES[5];
        const isNativeSurface = wy >= sy - 1 && mat === chunk.surfaceMaterials[colIdx];

        const rBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3] : matProf.baseRgb[0];
        const gBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3 + 1] : matProf.baseRgb[1];
        const bBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3 + 2] : matProf.baseRgb[2];
        const wx = wx0 + lx;
        const microHash = hash3i(wx, wy, wz, seedNum);
        const macroStrataWave = Math.sin(wx * 0.17 + wz * 0.13 + wy * 0.21) * 0.016;
        const microShift = (microHash - 0.5) * 0.026 + macroStrataWave;
        const microR = microShift * 1.04;
        const microG = microShift * 0.96 + (hash3i(wx, wy + 7, wz, seedNum) - 0.5) * 0.010;
        const microBChan = microShift * 0.84 - (microHash - 0.5) * 0.008;

        const tdPrimary = isNativeSurface
          ? chunk.surfaceBlendData[colIdx * 4]
          : getAtlasIndexForMaterial(mat);
        const tdSecondary = isNativeSurface
          ? chunk.surfaceBlendData[colIdx * 4 + 1]
          : getAtlasIndexForMaterial(
              wy === sy ? chunk.subsurfaceMaterials[colIdx] : matProf.isRockStrata ? 15 : mat,
            );
        const tdBlend = isNativeSurface ? chunk.surfaceBlendData[colIdx * 4 + 2] : 0.14;
        const tdExtra = isNativeSurface
          ? chunk.surfaceBlendData[colIdx * 4 + 3]
          : matProf.emissiveStrength > 0.05
            ? 1 + matProf.emissiveStrength
            : 0;

        const subMatId = chunk.subsurfaceMaterials[colIdx];
        const subProf = WORLD_MATERIAL_PROFILES[subMatId] ?? WORLD_MATERIAL_PROFILES[4];
        const subSide = isNativeSurface && (mat === 2 || mat === 7);

        for (let f = 0; f < 6; f++) {
          if ((faceMask & (1 << f)) === 0) continue;

          const fn = FACE_NORMALS[f];
          const ny = fn[1];
          const shade = fn[3];

          const useSideSubTint = ny <= 0 && subSide;
          const faceRBase = useSideSubTint ? subProf.baseRgb[0] : rBase;
          const faceGBase = useSideSubTint ? subProf.baseRgb[1] : gBase;
          const faceBBase = useSideSubTint ? subProf.baseRgb[2] : bBase;
          const shadowCoolFill = shade < 0.85 ? (0.85 - shade) * 0.055 : 0;
          const depthBelowSurf = sy - wy;
          const subDepthTint =
            depthBelowSurf > 2 && matProf.emissiveStrength < 0.05
              ? Math.max(0.76, 1 - Math.min(1, depthBelowSurf / 96) * 0.22)
              : 1;
          const finalShade = shade * subDepthTint;
          const r = Math.max(0, Math.min(1, (faceRBase + microR) * finalShade));
          const g = Math.max(0, Math.min(1, (faceGBase + microG) * finalShade));
          const b = Math.max(0, Math.min(1, (faceBBase + microBChan + shadowCoolFill) * finalShade));

          let facePrimary = tdPrimary;
          let faceSecondary = tdSecondary;
          let faceBlend = tdBlend;
          if (ny === 0 && subSide) {
            faceSecondary = getAtlasIndexForMaterial(subMatId);
            faceBlend = Math.max(tdBlend, 0.35);
          } else if (ny < 0 && isNativeSurface) {
            facePrimary = getAtlasIndexForMaterial(subMatId);
            faceSecondary = 14;
            faceBlend = 0.25;
          }

          let slice: number;
          let u: number;
          let v: number;
          if (f <= 1) {
            slice = ly;
            u = lx;
            v = lz;
          } else if (f <= 3) {
            slice = lx;
            u = lz;
            v = ly;
          } else {
            slice = lz;
            u = lx;
            v = ly;
          }

          const gIdx = f * GREEDY_DIR_STRIDE + slice * 256 + v * 16 + u;
          _gActive[gIdx] = 1;
          _gPrimary[gIdx] = Math.round(facePrimary) & 0xff;
          _gSecondary[gIdx] = Math.round(faceSecondary) & 0xff;
          _gBlend[gIdx] = faceBlend;
          _gExtra[gIdx] = tdExtra;
          _gR[gIdx] = r;
          _gG[gIdx] = g;
          _gB[gIdx] = b;
          rawFaces++;
        }
      }
    }
  }

  if (rawFaces === 0) {
    _lastGreedyRawFaces = 0;
    _lastGreedyMergedQuads = 0;
    section.greedyRawFaces = 0;
    section.greedyMergedQuads = 0;
    section.occluded = true;
    return null;
  }

  let vertCount = 0;
  let indexCount = 0;
  let mergedQuads = 0;
  const colorTol = 0.068;
  const blendTol = 0.085;

  // 2D Coplanar Greedy Meshing pass per face direction & slice
  for (let f = 0; f < 6; f++) {
    const dirBase = f * GREEDY_DIR_STRIDE;
    const fn = FACE_NORMALS[f];
    const nx = fn[0];
    const ny = fn[1];
    const nz = fn[2];

    for (let slice = 0; slice < 16; slice++) {
      const sliceBase = dirBase + slice * 256;

      for (let v = 0; v < 16; v++) {
        const vBase = sliceBase + v * 16;
        for (let u = 0; u < 16; ) {
          const cellIdx = vBase + u;
          if (_gActive[cellIdx] === 0) {
            u++;
            continue;
          }

          const p0 = _gPrimary[cellIdx];
          const s0 = _gSecondary[cellIdx];
          const b0 = _gBlend[cellIdx];
          const e0 = _gExtra[cellIdx];
          const isEm0 = e0 > 1.0;
          const r0 = _gR[cellIdx];
          const g0 = _gG[cellIdx];
          const bl0 = _gB[cellIdx];

          let w = 1;
          while (u + w < 16) {
            const k = cellIdx + w;
            if (
              _gActive[k] === 0 ||
              _gPrimary[k] !== p0 ||
              _gSecondary[k] !== s0 ||
              (_gExtra[k] > 1.0) !== isEm0 ||
              Math.abs(_gExtra[k] - e0) > 0.05 ||
              Math.abs(_gBlend[k] - b0) > blendTol ||
              Math.abs(_gR[k] - r0) > colorTol ||
              Math.abs(_gG[k] - g0) > colorTol ||
              Math.abs(_gB[k] - bl0) > colorTol
            ) {
              break;
            }
            w++;
          }

          let h = 1;
          outerH: while (v + h < 16) {
            const rowBase = sliceBase + (v + h) * 16 + u;
            for (let dx = 0; dx < w; dx++) {
              const k = rowBase + dx;
              if (
                _gActive[k] === 0 ||
                _gPrimary[k] !== p0 ||
                _gSecondary[k] !== s0 ||
                (_gExtra[k] > 1.0) !== isEm0 ||
                Math.abs(_gExtra[k] - e0) > 0.05 ||
                Math.abs(_gBlend[k] - b0) > blendTol ||
                Math.abs(_gR[k] - r0) > colorTol ||
                Math.abs(_gG[k] - g0) > colorTol ||
                Math.abs(_gB[k] - bl0) > colorTol
              ) {
                break outerH;
              }
            }
            h++;
          }

          // Clear merged cells & average color/blend smoothly across quad
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let sumBlend = 0;
          let sumExtra = 0;
          const area = w * h;
          for (let dy = 0; dy < h; dy++) {
            const rowBase = sliceBase + (v + dy) * 16 + u;
            for (let dx = 0; dx < w; dx++) {
              const k = rowBase + dx;
              _gActive[k] = 0;
              sumR += _gR[k];
              sumG += _gG[k];
              sumB += _gB[k];
              sumBlend += _gBlend[k];
              sumExtra += _gExtra[k];
            }
          }
          const invArea = 1 / area;
          const rMean = sumR * invArea;
          const gMean = sumG * invArea;
          const bMean = sumB * invArea;
          const blendMean = sumBlend * invArea;
          const extraMean = sumExtra * invArea;

          ensureMeshScratchVerts(vertCount + 4);
          const posArr = _posScratch;
          const normArr = _normScratch;
          const colArr = _colScratch;
          const tdArr = _tdScratch;
          const idxArr = _idxScratch;

          let pPtr = vertCount * 3;
          let tdPtr = vertCount * 4;

          if (f === 0) {
            // +Y
            const py = wy0 + slice + 1;
            const xA = wx0 + u;
            const zA = wz0 + v;
            posArr[pPtr] = xA;     posArr[pPtr + 1] = py; posArr[pPtr + 2] = zA + h;
            posArr[pPtr + 3] = xA + w; posArr[pPtr + 4] = py; posArr[pPtr + 5] = zA + h;
            posArr[pPtr + 6] = xA + w; posArr[pPtr + 7] = py; posArr[pPtr + 8] = zA;
            posArr[pPtr + 9] = xA;     posArr[pPtr + 10] = py; posArr[pPtr + 11] = zA;
          } else if (f === 1) {
            // -Y
            const py = wy0 + slice;
            const xA = wx0 + u;
            const zA = wz0 + v;
            posArr[pPtr] = xA;     posArr[pPtr + 1] = py; posArr[pPtr + 2] = zA;
            posArr[pPtr + 3] = xA + w; posArr[pPtr + 4] = py; posArr[pPtr + 5] = zA;
            posArr[pPtr + 6] = xA + w; posArr[pPtr + 7] = py; posArr[pPtr + 8] = zA + h;
            posArr[pPtr + 9] = xA;     posArr[pPtr + 10] = py; posArr[pPtr + 11] = zA + h;
          } else if (f === 2) {
            // +X
            const px = wx0 + slice + 1;
            const zA = wz0 + u;
            const yA = wy0 + v;
            posArr[pPtr] = px; posArr[pPtr + 1] = yA;     posArr[pPtr + 2] = zA + w;
            posArr[pPtr + 3] = px; posArr[pPtr + 4] = yA;     posArr[pPtr + 5] = zA;
            posArr[pPtr + 6] = px; posArr[pPtr + 7] = yA + h; posArr[pPtr + 8] = zA;
            posArr[pPtr + 9] = px; posArr[pPtr + 10] = yA + h; posArr[pPtr + 11] = zA + w;
          } else if (f === 3) {
            // -X
            const px = wx0 + slice;
            const zA = wz0 + u;
            const yA = wy0 + v;
            posArr[pPtr] = px; posArr[pPtr + 1] = yA;     posArr[pPtr + 2] = zA;
            posArr[pPtr + 3] = px; posArr[pPtr + 4] = yA;     posArr[pPtr + 5] = zA + w;
            posArr[pPtr + 6] = px; posArr[pPtr + 7] = yA + h; posArr[pPtr + 8] = zA + w;
            posArr[pPtr + 9] = px; posArr[pPtr + 10] = yA + h; posArr[pPtr + 11] = zA;
          } else if (f === 4) {
            // +Z
            const pz = wz0 + slice + 1;
            const xA = wx0 + u;
            const yA = wy0 + v;
            posArr[pPtr] = xA;     posArr[pPtr + 1] = yA;     posArr[pPtr + 2] = pz;
            posArr[pPtr + 3] = xA + w; posArr[pPtr + 4] = yA;     posArr[pPtr + 5] = pz;
            posArr[pPtr + 6] = xA + w; posArr[pPtr + 7] = yA + h; posArr[pPtr + 8] = pz;
            posArr[pPtr + 9] = xA;     posArr[pPtr + 10] = yA + h; posArr[pPtr + 11] = pz;
          } else {
            // -Z
            const pz = wz0 + slice;
            const xA = wx0 + u;
            const yA = wy0 + v;
            posArr[pPtr] = xA + w; posArr[pPtr + 1] = yA;     posArr[pPtr + 2] = pz;
            posArr[pPtr + 3] = xA;     posArr[pPtr + 4] = yA;     posArr[pPtr + 5] = pz;
            posArr[pPtr + 6] = xA;     posArr[pPtr + 7] = yA + h; posArr[pPtr + 8] = pz;
            posArr[pPtr + 9] = xA + w; posArr[pPtr + 10] = yA + h; posArr[pPtr + 11] = pz;
          }

          for (let qv = 0; qv < 4; qv++) {
            normArr[pPtr] = nx;
            normArr[pPtr + 1] = ny;
            normArr[pPtr + 2] = nz;
            colArr[pPtr] = rMean;
            colArr[pPtr + 1] = gMean;
            colArr[pPtr + 2] = bMean;
            tdArr[tdPtr] = p0;
            tdArr[tdPtr + 1] = s0;
            tdArr[tdPtr + 2] = blendMean;
            tdArr[tdPtr + 3] = extraMean;
            pPtr += 3;
            tdPtr += 4;
          }

          idxArr[indexCount] = vertCount;
          idxArr[indexCount + 1] = vertCount + 1;
          idxArr[indexCount + 2] = vertCount + 2;
          idxArr[indexCount + 3] = vertCount;
          idxArr[indexCount + 4] = vertCount + 2;
          idxArr[indexCount + 5] = vertCount + 3;
          vertCount += 4;
          indexCount += 6;
          mergedQuads++;

          u += w;
        }
      }
    }
  }

  _lastGreedyRawFaces = rawFaces;
  _lastGreedyMergedQuads = mergedQuads;
  section.greedyRawFaces = rawFaces;
  section.greedyMergedQuads = mergedQuads;

  if (vertCount === 0) {
    section.occluded = true;
    return null;
  }

  section.occluded = false;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(_posScratch.slice(0, vertCount * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(_normScratch.slice(0, vertCount * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(_colScratch.slice(0, vertCount * 3), 3));
  geo.setAttribute('aTerrainData', new THREE.BufferAttribute(_tdScratch.slice(0, vertCount * 4), 4));
  const indexTyped =
    vertCount <= 65535
      ? new Uint16Array(_idxScratch.subarray(0, indexCount))
      : _idxScratch.slice(0, indexCount);
  geo.setIndex(new THREE.BufferAttribute(indexTyped, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Progressive, non-blocking 16x16 chunk & 16x16x16 section manager with frustum & occlusion culling,
 * PBR stylized terrain atlas shading, and real-time voxel excavation mesh regeneration.
 */
export class ChunkStreamingManager {
  private readonly world: WorldGeographicModel;
  private readonly rootGroup = new THREE.Group();
  private readonly terrainMatHandle: WorldTerrainMaterialHandle;
  private readonly chunks = new Map<string, VoxelChunk>();
  private readonly pendingQueue: { key: string; cx: number; cz: number; priorityScore: number }[] = [];
  private readonly pendingSet = new Set<string>();

  private lastFocusCx = Number.NaN;
  private lastFocusCz = Number.NaN;
  private lastFocusSecY = Number.NaN;
  private lastActive = false;
  private concealmentDurationMs = 340;
  private lastRevealClockMs = 0;
  private lastChunkGenMs = 0;
  private lastMeshBuildMs = 0;
  private chunkRadiusOverride: number | null = null;

  public stats: ChunkStreamingStats = {
    loadedChunks: 0,
    loadedSections: 0,
    occludedSectionsSkipped: 0,
    frustumCulledSections: 0,
    occlusionCulledSections: 0,
    greedyRawFaces: 0,
    greedyMergedQuads: 0,
    greedyTrianglesSaved: 0,
    pendingBuildCount: 0,
    lastBuildFrameMs: 0,
    lastChunkGenMs: 0,
    lastMeshBuildMs: 0,
  };

  constructor(world: WorldGeographicModel, scene: THREE.Scene, maxAnisotropy = 1) {
    this.world = world;
    this.rootGroup.name = 'VoxelChunksRoot';
    this.rootGroup.userData.cameraNoFade = true;
    this.rootGroup.userData.cameraEnvIgnore = true;
    this.terrainMatHandle = createWorldTerrainMaterial({
      mode: 'voxel',
      maxAnisotropy,
    });
    scene.add(this.rootGroup);
  }

  public updateMaterialTime(elapsed: number): void {
    this.terrainMatHandle.update(elapsed);
  }

  public setAtmosphereState(state: WorldTerrainAtmosphereState): void {
    this.terrainMatHandle.setAtmosphereState(state);
  }

  public setConcealmentDurationMs(ms: number): void {
    this.concealmentDurationMs = Math.max(0, ms);
  }

  public setStreamRadiusOverride(radiusChunks: number | null): void {
    if (radiusChunks === null) {
      this.chunkRadiusOverride = null;
    } else {
      this.chunkRadiusOverride = Math.max(2, Math.min(12, Math.round(radiusChunks)));
    }
    this.lastFocusCx = Number.NaN;
    this.lastFocusCz = Number.NaN;
  }

  public getRenderedCounts(out: { chunks: number; sections: number }): void {
    let chunks = 0;
    let sections = 0;
    if (this.lastActive) {
      for (const chunk of this.chunks.values()) {
        if (!chunk.group.visible) continue;
        let hasVisibleSec = false;
        for (const sec of chunk.sections.values()) {
          if (sec.mesh && sec.mesh.visible) {
            sections++;
            hasVisibleSec = true;
          }
        }
        if (hasVisibleSec) chunks++;
      }
    }
    out.chunks = chunks;
    out.sections = sections;
  }

  public getMaterial(): THREE.MeshStandardMaterial {
    return this.terrainMatHandle.material;
  }

  public getMaterials(): THREE.MeshStandardMaterial[] {
    return this.terrainMatHandle.getMaterials();
  }

  public getEffectiveStreamRadius(isSoftwareGl: boolean): number {
    const base = this.chunkRadiusOverride ?? VOXEL_STREAM_RADIUS_CHUNKS;
    const radChunks = isSoftwareGl ? Math.min(4, base) : base;
    return radChunks * CHUNK_SIZE_X;
  }

  public getVoxelChunksLoadedCount(): number {
    return this.chunks.size;
  }

  public getLoadedChunk(cx: number, cz: number): VoxelChunk | undefined {
    return this.chunks.get(chunkKey(cx, cz));
  }

  public hideAllChunkGroups(): void {
    for (const chunk of this.chunks.values()) {
      chunk.group.visible = false;
    }
  }

  public setChunkGroupVisible(cx: number, cz: number, visible: boolean): void {
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk && chunk.ready) {
      chunk.group.visible = visible;
    }
  }

  /**
   * Checks whether `(wx, wz)` lies inside or adjacent to a loaded chunk with a cave surface opening
   * or persisted terrain modification (so HZB terrain ridge occluders never block cave entrances).
   */
  public hasCaveOpeningOrEditNear(wx: number, wz: number): boolean {
    const cx = Math.floor(wx / CHUNK_SIZE_X);
    const cz = Math.floor(wz / CHUNK_SIZE_Z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const chunk = this.chunks.get(chunkKey(cx + dx, cz + dz));
        if (chunk?.subFeatures.hasSurfaceOpening) return true;
        if (this.world.modifications.getEditedSectionsForChunk(cx + dx, cz + dz).length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Registers 100% solid 16x16x16 rock sections (`solidCount === 4096`) into ConservativeVisibilitySystem,
   * shrinking ONLY borders touching non-4096 sections so adjacent solid rock blocks form seamless walls.
   */
  public registerSolidSectionOccluders(
    visibility: ConservativeVisibilitySystem,
    camX: number,
    camY: number,
    camZ: number,
    maxDist = 110,
  ): void {
    const maxDistSq = maxDist * maxDist;
    const margin = 1.45;
    for (const chunk of this.chunks.values()) {
      const chCenterX = chunk.cx * CHUNK_SIZE_X + 8;
      const chCenterZ = chunk.cz * CHUNK_SIZE_Z + 8;
      const dx = chCenterX - camX;
      const dz = chCenterZ - camZ;
      if (dx * dx + dz * dz > maxDistSq) continue;

      const cPosX = this.chunks.get(chunkKey(chunk.cx + 1, chunk.cz));
      const cNegX = this.chunks.get(chunkKey(chunk.cx - 1, chunk.cz));
      const cPosZ = this.chunks.get(chunkKey(chunk.cx, chunk.cz + 1));
      const cNegZ = this.chunks.get(chunkKey(chunk.cx, chunk.cz - 1));

      for (const sec of chunk.sections.values()) {
        if (sec.solidCount !== SECTION_VOXEL_COUNT) continue;
        const secCenterY = sec.cy * SECTION_SIZE + 8;
        if (Math.abs(secCenterY - camY) > maxDist) continue;

        const x0 = sec.boundingBox.min.x;
        const y0 = sec.boundingBox.min.y;
        const z0 = sec.boundingBox.min.z;
        const x1 = sec.boundingBox.max.x;
        const y1 = sec.boundingBox.max.y;
        const z1 = sec.boundingBox.max.z;

        const solidNegX = cNegX?.sections.get(sec.cy)?.solidCount === SECTION_VOXEL_COUNT;
        const solidPosX = cPosX?.sections.get(sec.cy)?.solidCount === SECTION_VOXEL_COUNT;
        const solidNegY = chunk.sections.get(sec.cy - 1)?.solidCount === SECTION_VOXEL_COUNT;
        const solidPosY = chunk.sections.get(sec.cy + 1)?.solidCount === SECTION_VOXEL_COUNT;
        const solidNegZ = cNegZ?.sections.get(sec.cy)?.solidCount === SECTION_VOXEL_COUNT;
        const solidPosZ = cPosZ?.sections.get(sec.cy)?.solidCount === SECTION_VOXEL_COUNT;

        visibility.rasterizeOccluderBoxFaces(
          solidNegX ? x0 : x0 + margin,
          solidNegY ? y0 : y0 + margin,
          solidNegZ ? z0 : z0 + margin,
          solidPosX ? x1 : x1 - margin,
          solidPosY ? y1 : y1 - margin,
          solidPosZ ? z1 : z1 - margin,
        );
      }
    }
  }

  public revealUndergroundChunksInFrustum(
    frustum: THREE.Frustum,
    cameraY: number,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    for (const chunk of this.chunks.values()) {
      if (!chunk.ready) continue;
      if (cameraY < chunk.minSurfaceY - 2 && frustum.intersectsBox(chunk.columnBox)) {
        if (visibility) {
          const vis = visibility.testBoxVisibility(
            chunk.columnBox.min.x,
            chunk.columnBox.min.y,
            chunk.columnBox.min.z,
            chunk.columnBox.max.x,
            chunk.columnBox.max.y,
            chunk.columnBox.max.z,
            frustum,
            1.5,
            18,
          );
          if (vis === 'visible') {
            chunk.group.visible = true;
          }
        } else {
          chunk.group.visible = true;
        }
      }
    }
  }

  /**
   * Checks whether every 16x16 voxel chunk overlapping a given world square tile [x0..x0+size] x [z0..z0+size]
   * has completed meshing and is ready for seamless LOD handoff.
   */
  public isRegionFullyLoaded(x0: number, z0: number, size: number): boolean {
    if (!this.lastActive) return false;
    const minCx = Math.floor(x0 / CHUNK_SIZE_X);
    const maxCx = Math.floor((x0 + size - 0.001) / CHUNK_SIZE_X);
    const minCz = Math.floor(z0 / CHUNK_SIZE_Z);
    const maxCz = Math.floor((z0 + size - 0.001) / CHUNK_SIZE_Z);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk || !chunk.ready) return false;
      }
    }
    return true;
  }

  /**
   * Checks whether overlapping voxel chunks have mostly finished localized entry reveal
   * so the smooth quadtree tile underneath can hide without showing gaps during handoff.
   */
  public isRegionTransitionSettled(x0: number, z0: number, size: number): boolean {
    if (!this.lastActive) return false;
    const minCx = Math.floor(x0 / CHUNK_SIZE_X);
    const maxCx = Math.floor((x0 + size - 0.001) / CHUNK_SIZE_X);
    const minCz = Math.floor(z0 / CHUNK_SIZE_Z);
    const maxCz = Math.floor((z0 + size - 0.001) / CHUNK_SIZE_Z);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.chunks.get(chunkKey(cx, cz));
        if (!chunk || !chunk.ready || chunk.revealProgress < 0.88) return false;
      }
    }
    return true;
  }

  /**
   * Queries exact voxel material at integer voxel coordinates `(ix, iy, iz)`.
   */
  public getVoxelMaterialAt(ix: number, iy: number, iz: number): VoxelMaterialId {
    const cx = Math.floor(ix / CHUNK_SIZE_X);
    const cy = Math.floor(iy / SECTION_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE_Z);
    const lx = ix - cx * CHUNK_SIZE_X;
    const ly = iy - cy * SECTION_SIZE;
    const lz = iz - cz * CHUNK_SIZE_Z;

    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk) {
      const sec = chunk.sections.get(cy);
      if (sec) {
        return sec.voxels[voxelIndex(lx, ly, lz)] as VoxelMaterialId;
      }
      if (chunk.generatedSectionYs.has(cy)) {
        const edits = this.world.modifications.getSectionEdits(cx, cy, cz);
        if (edits) {
          const edited = edits.get(voxelIndex(lx, ly, lz));
          if (edited !== undefined) return edited;
        }
        const colIdx = lz * CHUNK_SIZE_X + lx;
        if (iy > chunk.surfaceHeights[colIdx]) {
          return iy <= chunk.waterCeilings[colIdx] ? 1 : 0;
        }
        return 0;
      }
    }

    return evaluateUnloadedVoxelPoint(ix, iy, iz, this.world, chunk?.subFeatures).material;
  }

  /**
   * Queries exact voxel solidity at integer voxel coordinates `(ix, iy, iz)` [occupying ix..ix+1, iy..iy+1, iz..iz+1].
   * Reads directly from loaded 16x16x16 VoxelSections when available, with deterministic subterranean & geographic fallback.
   */
  public isSolidVoxel(ix: number, iy: number, iz: number): boolean {
    const cx = Math.floor(ix / CHUNK_SIZE_X);
    const cy = Math.floor(iy / SECTION_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE_Z);
    const chunk = this.chunks.get(chunkKey(cx, cz));

    if (chunk) {
      const sec = chunk.sections.get(cy);
      if (sec) {
        const lx = ix - cx * CHUNK_SIZE_X;
        const ly = iy - cy * SECTION_SIZE;
        const lz = iz - cz * CHUNK_SIZE_Z;
        return sec.voxels[voxelIndex(lx, ly, lz)] > 1;
      }
      if (chunk.generatedSectionYs.has(cy)) {
        const edits = this.world.modifications.getSectionEdits(cx, cy, cz);
        if (edits) {
          const lx = ix - cx * CHUNK_SIZE_X;
          const ly = iy - cy * SECTION_SIZE;
          const lz = iz - cz * CHUNK_SIZE_Z;
          const edited = edits.get(voxelIndex(lx, ly, lz));
          if (edited !== undefined) return edited > 1;
        }
        return false;
      }
    }

    return evaluateUnloadedVoxelPoint(ix, iy, iz, this.world, chunk?.subFeatures).solid;
  }

  public getSurfaceElevationAt(wx: number, wz: number): number {
    return this.world.getElevationAt(wx, wz);
  }

  /**
   * Applies a voxel excavation/placement edit at integer coordinates `(ix, iy, iz)`,
   * persists into `WorldModificationStore`, and immediately rebuilds affected loaded sections
   * (including neighboring sections when on a chunk/section border).
   */
  public applyVoxelEdit(ix: number, iy: number, iz: number, material: VoxelMaterialId): VoxelEditResult {
    const cx = Math.floor(ix / CHUNK_SIZE_X);
    const cy = Math.floor(iy / SECTION_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE_Z);
    const lx = ix - cx * CHUNK_SIZE_X;
    const ly = iy - cy * SECTION_SIZE;
    const lz = iz - cz * CHUNK_SIZE_Z;

    const previousMaterial = this.getVoxelMaterialAt(ix, iy, iz);
    if (previousMaterial === material) {
      return { modified: false, previousMaterial, exposedMaterials: [] };
    }

    this.world.modifications.setVoxelEdit(cx, cy, cz, lx, ly, lz, material);

    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (chunk) {
      let sec = chunk.sections.get(cy);
      if (!sec) {
        sec = this.createSectionForEdit(chunk, cy);
      }
      const idx = voxelIndex(lx, ly, lz);
      const prev = sec.voxels[idx];
      if (prev > 1 && material <= 1) sec.solidCount = Math.max(0, sec.solidCount - 1);
      else if (prev <= 1 && material > 1) {
        sec.solidCount++;
        if (iy + 1 > chunk.columnBox.max.y) chunk.columnBox.max.y = iy + 1;
        if (iy < chunk.columnBox.min.y) chunk.columnBox.min.y = iy;
      }
      sec.voxels[idx] = material;
      this.rebuildSectionMesh(chunk, sec);

      // Rebuild adjacent sections if edit occurred on a section or chunk border
      if (ly === 0) this.rebuildLoadedSectionIfPresent(cx, cy - 1, cz);
      if (ly === SECTION_SIZE - 1) this.rebuildLoadedSectionIfPresent(cx, cy + 1, cz);
      if (lx === 0) this.rebuildLoadedSectionIfPresent(cx - 1, cy, cz);
      if (lx === CHUNK_SIZE_X - 1) this.rebuildLoadedSectionIfPresent(cx + 1, cy, cz);
      if (lz === 0) this.rebuildLoadedSectionIfPresent(cx, cy, cz - 1);
      if (lz === CHUNK_SIZE_Z - 1) this.rebuildLoadedSectionIfPresent(cx, cy, cz + 1);
    }

    const exposedMaterials: VoxelMaterialId[] = [];
    if (material <= 1) {
      for (const [nx, ny, nz] of FACE_NORMALS) {
        const nMat = this.getVoxelMaterialAt(ix + nx, iy + ny, iz + nz);
        if (nMat > 1) exposedMaterials.push(nMat);
      }
    }

    return { modified: true, previousMaterial, exposedMaterials };
  }

  public excavateVoxelAt(ix: number, iy: number, iz: number): VoxelEditResult & { flooded?: boolean } {
    const flood = this.shouldFloodExcavatedVoxel(ix, iy, iz);
    const res = this.applyVoxelEdit(ix, iy, iz, flood ? 1 : 0);
    return { ...res, flooded: flood && res.modified };
  }

  /**
   * Determines whether excavating a solid voxel opens directly into an adjacent water body
   * (shoreline, riverbank, lake edge, or submerged pocket) so water fills the trench seamlessly.
   */
  private shouldFloodExcavatedVoxel(ix: number, iy: number, iz: number): boolean {
    const neighbors: readonly [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
    ];
    for (let i = 0; i < neighbors.length; i++) {
      const [dx, dy, dz] = neighbors[i];
      if (this.getVoxelMaterialAt(ix + dx, iy + dy, iz + dz) === 1) {
        return true;
      }
    }
    return false;
  }

  private createSectionForEdit(chunk: VoxelChunk, cy: number): VoxelSection {
    const generated = generateChunkSectionIfMissing(chunk, cy, this.world);
    if (generated) return generated;

    const worldX0 = chunk.cx * CHUNK_SIZE_X;
    const secY0 = cy * SECTION_SIZE;
    const worldZ0 = chunk.cz * CHUNK_SIZE_Z;
    const sec: VoxelSection = {
      cx: chunk.cx,
      cy,
      cz: chunk.cz,
      voxels: new Uint8Array(SECTION_VOXEL_COUNT),
      solidCount: 0,
      occluded: false,
      dirty: true,
      mesh: null,
      boundingBox: new THREE.Box3(
        new THREE.Vector3(worldX0, secY0, worldZ0),
        new THREE.Vector3(worldX0 + CHUNK_SIZE_X, secY0 + SECTION_SIZE, worldZ0 + CHUNK_SIZE_Z),
      ),
    };
    chunk.sections.set(cy, sec);
    return sec;
  }

  private rebuildLoadedSectionIfPresent(cx: number, cy: number, cz: number): void {
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk || cy < MIN_SECTION_Y || cy > MAX_SECTION_Y) return;
    const sec = chunk.sections.get(cy);
    if (!sec) return;
    this.rebuildSectionMesh(chunk, sec);
  }

  private rebuildSectionMesh(chunk: VoxelChunk, sec: VoxelSection): void {
    if (sec.mesh) {
      chunk.group.remove(sec.mesh);
      sec.mesh.geometry.dispose();
      sec.mesh = null;
    }
    const geo = buildSectionMeshGeometry(chunk, sec, this.world, this.chunks);
    if (geo) {
      const mesh = new THREE.Mesh(geo, this.terrainMatHandle.material);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      mesh.frustumCulled = true;
      sec.mesh = mesh;
      chunk.group.add(mesh);
    }
    sec.dirty = false;
  }

  private ensureChunkVerticalWindow(
    chunk: VoxelChunk,
    minSecY: number,
    maxSecY: number,
    instantReveal: boolean,
  ): number {
    let generated = 0;
    const activeMat =
      !instantReveal && chunk.revealProgress < 1
        ? this.terrainMatHandle.transitionMaterial
        : this.terrainMatHandle.material;
    const cappedMax = Math.min(maxSecY, Math.floor((chunk.maxSurfaceY + 2) / SECTION_SIZE));
    const cappedMin = Math.max(MIN_SECTION_Y, minSecY);

    for (let cy = cappedMin; cy <= cappedMax; cy++) {
      if (chunk.generatedSectionYs.has(cy)) continue;
      const genT0 = performance.now();
      const sec = generateChunkSectionIfMissing(chunk, cy, this.world);
      this.lastChunkGenMs += performance.now() - genT0;
      if (sec) {
        const meshT0 = performance.now();
        const geo = buildSectionMeshGeometry(chunk, sec, this.world, this.chunks);
        if (geo) {
          const mesh = new THREE.Mesh(geo, activeMat);
          mesh.receiveShadow = true;
          mesh.castShadow = true;
          mesh.frustumCulled = true;
          mesh.userData.revealProgress = chunk.revealProgress;
          sec.mesh = mesh;
          chunk.group.add(mesh);
        }
        sec.dirty = false;
        this.lastMeshBuildMs += performance.now() - meshT0;
      }
      generated++;
    }
    return generated;
  }

  private pruneDistantSubterraneanSections(chunk: VoxelChunk, focusSecY: number): void {
    for (const [cy, sec] of chunk.sections) {
      // Preserve surface envelope and surface cave entrances
      if (cy >= chunk.surfaceBandMinSecY - 1) continue;
      if (chunk.subFeatures.hasSurfaceOpening && cy >= Math.floor(chunk.subFeatures.minOpeningY / SECTION_SIZE) - 1) {
        continue;
      }
      if (Math.abs(cy - focusSecY) <= 3) continue;
      if (this.world.modifications.getSectionEdits(chunk.cx, cy, chunk.cz)) continue;

      if (sec.mesh) {
        chunk.group.remove(sec.mesh);
        sec.mesh.geometry.dispose();
        sec.mesh = null;
      }
      chunk.sections.delete(cy);
      chunk.generatedSectionYs.delete(cy);
    }
  }

  /**
   * Synchronously preloads & meshes a square patch of 16x16 chunks around `(centerX, centerZ)`
   * (plus subterranean sections around optional `focusY`) so exploration starts immediately on loaded voxel terrain.
   */
  public preloadPatchSync(
    centerX: number,
    centerZ: number,
    radiusChunks = 2,
    focusY?: number,
  ): void {
    this.lastActive = true;
    this.rootGroup.visible = true;
    const centerCx = Math.floor(centerX / CHUNK_SIZE_X);
    const centerCz = Math.floor(centerZ / CHUNK_SIZE_Z);

    for (let dz = -radiusChunks; dz <= radiusChunks; dz++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = chunkKey(cx, cz);
        const existing = this.chunks.get(key);
        if (!existing) {
          this.pendingSet.delete(key);
          this.buildAndAttachChunk(cx, cz, true, focusY);
        } else if (focusY !== undefined) {
          const targetSecY = Math.floor(focusY / SECTION_SIZE);
          this.ensureChunkVerticalWindow(existing, targetSecY - 2, targetSecY + 2, true);
        }
      }
    }
    this.lastFocusCx = Number.NaN;
    this.lastFocusCz = Number.NaN;
    this.lastFocusSecY = Number.NaN;
  }

  /**
   * Rebuilds any loaded chunks overlapping the given world XZ bounds so real-time
   * terrain-conforming paving updates are immediately visible and walkable.
   */
  public invalidateWorldBounds(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    focusY?: number,
  ): void {
    const cx0 = Math.floor(minX / CHUNK_SIZE_X);
    const cx1 = Math.floor(maxX / CHUNK_SIZE_X);
    const cz0 = Math.floor(minZ / CHUNK_SIZE_Z);
    const cz1 = Math.floor(maxZ / CHUNK_SIZE_Z);

    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = chunkKey(cx, cz);
        const existing = this.chunks.get(key);
        if (!existing) continue;
        this.unloadChunk(key, existing);
        this.buildAndAttachChunk(cx, cz, true, focusY);
      }
    }
    this.lastFocusCx = Number.NaN;
    this.lastFocusCz = Number.NaN;
  }

  /**
   * Progressive per-frame update:
   * - Schedules nearby 16x16 chunks when camera is below VOXEL_STREAM_ALTITUDE_THRESHOLD or pinned to explorer character
   * - Streams lazy subterranean 16x16x16 sections vertically as explorer/camera descends underground
   * - Unloads distant chunks while protecting chunks around pinned explorer & preserving edits in WorldModificationStore
   * - Applies Frustum Culling per 16x16x16 vertical section
   */
  public update(
    focusX: number,
    focusZ: number,
    cameraAltitudeAboveTerrain: number,
    frustum: THREE.Frustum,
    isSoftwareGl: boolean,
    pin: ChunkPinTarget | null = null,
    motionHint: ChunkMotionHint | null = null,
    focusY?: number,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    const active = Boolean(pin) || cameraAltitudeAboveTerrain <= VOXEL_STREAM_ALTITUDE_THRESHOLD;
    this.lastActive = active;
    this.rootGroup.visible = active;

    if (!active) {
      if (this.chunks.size > 0) {
        this.unloadAllChunks();
      }
      this.pendingQueue.length = 0;
      this.pendingSet.clear();
      this.lastFocusCx = Number.NaN;
      this.lastFocusCz = Number.NaN;
      this.lastFocusSecY = Number.NaN;
      this.stats.loadedChunks = 0;
      this.stats.loadedSections = 0;
      this.stats.occludedSectionsSkipped = 0;
      this.stats.frustumCulledSections = 0;
      this.stats.occlusionCulledSections = 0;
      this.stats.greedyRawFaces = 0;
      this.stats.greedyMergedQuads = 0;
      this.stats.greedyTrianglesSaved = 0;
      this.stats.pendingBuildCount = 0;
      this.stats.lastBuildFrameMs = 0;
      this.stats.lastChunkGenMs = 0;
      this.stats.lastMeshBuildMs = 0;
      return;
    }

    let dirX = 0;
    let dirZ = 0;
    let leadChunksX = 0;
    let leadChunksZ = 0;
    if (motionHint) {
      const lookScale = motionHint.lookaheadStrength ?? 1;
      const speed = Math.hypot(motionHint.vx, motionHint.vz);
      const fLen = Math.hypot(motionHint.fwdX, motionHint.fwdZ);
      const nfX = fLen > 1e-4 ? motionHint.fwdX / fLen : 0;
      const nfZ = fLen > 1e-4 ? motionHint.fwdZ / fLen : 0;
      if (speed > 0.35) {
        const nvX = motionHint.vx / speed;
        const nvZ = motionHint.vz / speed;
        dirX = nvX * 0.72 + nfX * 0.28;
        dirZ = nvZ * 0.72 + nfZ * 0.28;
        const dLen = Math.hypot(dirX, dirZ);
        if (dLen > 1e-4) {
          dirX /= dLen;
          dirZ /= dLen;
        }
        const leadMeters = Math.min(CHUNK_SIZE_X * 1.1, speed * 1.35) * lookScale;
        leadChunksX = Math.round((dirX * leadMeters) / CHUNK_SIZE_X);
        leadChunksZ = Math.round((dirZ * leadMeters) / CHUNK_SIZE_Z);
      } else if (fLen > 1e-4) {
        dirX = nfX;
        dirZ = nfZ;
      }
    }

    const streamX = pin ? pin.x : focusX;
    const streamZ = pin ? pin.z : focusZ;
    const streamY = pin?.y ?? focusY;
    const baseCx = Math.floor(streamX / CHUNK_SIZE_X);
    const baseCz = Math.floor(streamZ / CHUNK_SIZE_Z);
    const focusCx = baseCx + leadChunksX;
    const focusCz = baseCz + leadChunksZ;
    const focusSecY =
      streamY !== undefined ? Math.floor(streamY / SECTION_SIZE) : Number.NaN;
    const baseRad = this.chunkRadiusOverride ?? VOXEL_STREAM_RADIUS_CHUNKS;
    const radius = isSoftwareGl ? Math.min(4, baseRad) : baseRad;

    const pinCx = pin ? Math.floor(pin.x / CHUNK_SIZE_X) : baseCx;
    const pinCz = pin ? Math.floor(pin.z / CHUNK_SIZE_Z) : baseCz;
    const pinProtRad = pin ? (pin.protectedRadiusChunks ?? 3) : 0;
    const pinProtRadSq = pinProtRad * pinProtRad;
    let topologyChanged = false;

    if (focusCx !== this.lastFocusCx || focusCz !== this.lastFocusCz) {
      this.lastFocusCx = focusCx;
      this.lastFocusCz = focusCz;

      // Unload out-of-range chunks cleanly with hysteresis margin, never unloading inside character collision radius when pinned
      const unloadRadSq = (radius + 3) * (radius + 3);
      for (const [key, chunk] of this.chunks) {
        const dx = chunk.cx - baseCx;
        const dz = chunk.cz - baseCz;
        const ldx = chunk.cx - focusCx;
        const ldz = chunk.cz - focusCz;
        if (dx * dx + dz * dz <= unloadRadSq || ldx * ldx + ldz * ldz <= unloadRadSq) continue;
        if (pin) {
          const pdx = chunk.cx - pinCx;
          const pdz = chunk.cz - pinCz;
          if (pdx * pdx + pdz * pdz <= pinProtRadSq) continue;
        }
        this.unloadChunk(key, chunk);
        topologyChanged = true;
      }

      // Enqueue missing chunks inside streaming radius, prioritized along movement/view direction
      this.pendingQueue.length = 0;
      this.pendingSet.clear();
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const distSq = dx * dx + dz * dz;
          if (distSq > radius * radius + 1) continue;
          const cx = focusCx + dx;
          const cz = focusCz + dz;
          const key = chunkKey(cx, cz);
          if (!this.chunks.has(key)) {
            const relX = cx - baseCx;
            const relZ = cz - baseCz;
            const relDist = Math.hypot(relX, relZ);
            const fDot =
              relDist > 0.5 && (dirX !== 0 || dirZ !== 0)
                ? (relX * dirX + relZ * dirZ) / relDist
                : 0;
            const dirBias = 1 - Math.max(-0.15, fDot) * 0.42;
            this.pendingQueue.push({
              key,
              cx,
              cz,
              priorityScore: (relX * relX + relZ * relZ) * dirBias,
            });
            this.pendingSet.add(key);
          }
        }
      }
      this.pendingQueue.sort((a, b) => a.priorityScore - b.priorityScore);
    }

    const startMs = performance.now();
    this.lastChunkGenMs = 0;
    this.lastMeshBuildMs = 0;

    // Guarantee immediate 3x3 patch around pinned explorer is always synchronously built before physics steps
    if (pin) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = pinCx + dx;
          const cz = pinCz + dz;
          const key = chunkKey(cx, cz);
          const existing = this.chunks.get(key);
          if (!existing) {
            this.pendingSet.delete(key);
            this.buildAndAttachChunk(cx, cz, true, streamY);
            topologyChanged = true;
          } else if (Number.isFinite(focusSecY) && focusSecY <= existing.surfaceBandMinSecY + 2) {
            if (this.ensureChunkVerticalWindow(existing, focusSecY - 2, focusSecY + 2, true) > 0) {
              topologyChanged = true;
            }
          }
        }
      }
    }

    // Stream subterranean vertical sections progressively for outer chunks when camera/player is underground
    if (Number.isFinite(focusSecY)) {
      const secChanged = focusSecY !== this.lastFocusSecY;
      this.lastFocusSecY = focusSecY;
      let outerVertBudget = isSoftwareGl ? 3 : 6;
      for (const chunk of this.chunks.values()) {
        if (secChanged) {
          this.pruneDistantSubterraneanSections(chunk, focusSecY);
        }
        const dx = chunk.cx - baseCx;
        const dz = chunk.cz - baseCz;
        if (dx * dx + dz * dz <= 9 && focusSecY <= chunk.surfaceBandMinSecY + 2 && outerVertBudget > 0) {
          const builtVert = this.ensureChunkVerticalWindow(chunk, focusSecY - 2, focusSecY + 2, false);
          if (builtVert > 0) topologyChanged = true;
          outerVertBudget -= builtVert;
        }
      }
    }

    // Time-sliced progressive chunk generation (never stall main thread)
    const dtMs = this.lastRevealClockMs > 0 ? Math.min(80, Math.max(8, startMs - this.lastRevealClockMs)) : 16.6;
    this.lastRevealClockMs = startMs;
    const budgetMs = isSoftwareGl ? 3.5 : 5.5;
    const maxChunksPerTick = isSoftwareGl ? 2 : 4;
    let builtCount = 0;

    while (this.pendingQueue.length > 0 && builtCount < maxChunksPerTick) {
      if (builtCount > 0 && performance.now() - startMs > budgetMs) break;
      const item = this.pendingQueue.shift()!;
      this.pendingSet.delete(item.key);
      if (this.chunks.has(item.key)) continue;

      this.buildAndAttachChunk(item.cx, item.cz, this.concealmentDurationMs <= 1, streamY);
      builtCount++;
      topologyChanged = true;
    }

    const buildElapsedMs = performance.now() - startMs;
    const revealStep = this.concealmentDurationMs > 1 ? dtMs / this.concealmentDurationMs : 1;

    // Stationary camera + unchanged world visibility skip
    let anyRevealing = false;
    if (visibility?.isStaticVisibilityCacheValid() && !topologyChanged) {
      for (const chunk of this.chunks.values()) {
        if (chunk.revealProgress < 1) {
          anyRevealing = true;
          break;
        }
      }
      if (!anyRevealing) {
        visibility.metrics.terrainSectionsFrustumCulled = this.stats.frustumCulledSections;
        visibility.metrics.terrainSectionsOcclusionCulled = this.stats.occlusionCulledSections ?? 0;
        visibility.metrics.greedyRawFaces = this.stats.greedyRawFaces ?? 0;
        visibility.metrics.greedyMergedQuads = this.stats.greedyMergedQuads ?? 0;
        visibility.metrics.greedyTrianglesSaved = this.stats.greedyTrianglesSaved ?? 0;
        this.stats.pendingBuildCount = this.pendingQueue.length;
        this.stats.lastBuildFrameMs = Number(buildElapsedMs.toFixed(2));
        this.stats.lastChunkGenMs = Number(this.lastChunkGenMs.toFixed(2));
        this.stats.lastMeshBuildMs = Number(this.lastMeshBuildMs.toFixed(2));
        return;
      }
    }

    // Frustum & Conservative Occlusion Culling pass + localized Bayer chunk reveal completion
    let totalSections = 0;
    let occludedSkipped = 0;
    let frustumCulled = 0;
    let occlusionCulled = 0;
    let greedyRawTotal = 0;
    let greedyMergedTotal = 0;
    const camYForUg = visibility ? visibility.getCameraPosition().y : focusY;

    for (const chunk of this.chunks.values()) {
      const wasRevealing = chunk.revealProgress < 1;
      if (wasRevealing) {
        chunk.revealProgress = Math.min(1, chunk.revealProgress + revealStep);
      }
      const justFinished = wasRevealing && chunk.revealProgress >= 1;
      const chunkVis = visibility
        ? visibility.testBoxVisibility(
            chunk.columnBox.min.x,
            chunk.columnBox.min.y,
            chunk.columnBox.min.z,
            chunk.columnBox.max.x,
            chunk.columnBox.max.y,
            chunk.columnBox.max.z,
            frustum,
            1.4,
            18,
          )
        : frustum.intersectsBox(chunk.columnBox)
          ? 'visible'
          : 'frustum';

      const chunkSafelyAboveSurface =
        camYForUg !== undefined &&
        camYForUg > chunk.maxSurfaceY + 2 &&
        !chunk.subFeatures.hasSurfaceOpening &&
        this.world.modifications.getEditedSectionsForChunk(chunk.cx, chunk.cz).length === 0;

      for (const sec of chunk.sections.values()) {
        totalSections++;
        greedyRawTotal += sec.greedyRawFaces ?? 0;
        greedyMergedTotal += sec.greedyMergedQuads ?? 0;

        if (sec.occluded || !sec.mesh) {
          occludedSkipped++;
          continue;
        }
        if (chunk.revealProgress < 1) {
          sec.mesh.userData.revealProgress = chunk.revealProgress;
        } else if (justFinished) {
          sec.mesh.userData.revealProgress = 1;
          sec.mesh.material = this.terrainMatHandle.material;
        }
        if (chunkVis === 'frustum') {
          sec.mesh.visible = false;
          frustumCulled++;
          continue;
        }
        if (chunkVis === 'occluded') {
          sec.mesh.visible = false;
          occlusionCulled++;
          continue;
        }
        // Deep sub-surface rock strata sections far beneath closed ground can be skipped cleanly above ground
        if (chunkSafelyAboveSurface && sec.cy < chunk.surfaceBandMinSecY - 1) {
          sec.mesh.visible = false;
          occlusionCulled++;
          continue;
        }
        if (visibility) {
          const secVis = visibility.testBoxVisibility(
            sec.boundingBox.min.x,
            sec.boundingBox.min.y,
            sec.boundingBox.min.z,
            sec.boundingBox.max.x,
            sec.boundingBox.max.y,
            sec.boundingBox.max.z,
            frustum,
            1.35,
            16,
          );
          sec.mesh.visible = secVis === 'visible';
          if (secVis === 'frustum') frustumCulled++;
          else if (secVis === 'occluded') occlusionCulled++;
        } else {
          const inFrustum = frustum.intersectsBox(sec.boundingBox);
          sec.mesh.visible = inFrustum;
          if (!inFrustum) {
            frustumCulled++;
          }
        }
      }
    }

    const greedySaved = Math.max(0, (greedyRawTotal - greedyMergedTotal) * 2);
    if (visibility) {
      visibility.metrics.terrainSectionsFrustumCulled = frustumCulled;
      visibility.metrics.terrainSectionsOcclusionCulled = occlusionCulled;
      visibility.metrics.greedyRawFaces = greedyRawTotal;
      visibility.metrics.greedyMergedQuads = greedyMergedTotal;
      visibility.metrics.greedyTrianglesSaved = greedySaved;
    }

    this.stats.loadedChunks = this.chunks.size;
    this.stats.loadedSections = totalSections;
    this.stats.occludedSectionsSkipped = occludedSkipped;
    this.stats.frustumCulledSections = frustumCulled;
    this.stats.occlusionCulledSections = occlusionCulled;
    this.stats.greedyRawFaces = greedyRawTotal;
    this.stats.greedyMergedQuads = greedyMergedTotal;
    this.stats.greedyTrianglesSaved = greedySaved;
    this.stats.pendingBuildCount = this.pendingQueue.length;
    this.stats.lastBuildFrameMs = Number(buildElapsedMs.toFixed(2));
    this.stats.lastChunkGenMs = Number(this.lastChunkGenMs.toFixed(2));
    this.stats.lastMeshBuildMs = Number(this.lastMeshBuildMs.toFixed(2));
  }

  private buildAndAttachChunk(cx: number, cz: number, instantReveal = true, focusY?: number): void {
    const genT0 = performance.now();
    const chunk = generateVoxelChunkData(cx, cz, this.world, focusY);
    this.lastChunkGenMs += performance.now() - genT0;

    chunk.revealProgress = instantReveal || this.concealmentDurationMs <= 1 ? 1 : 0.04;
    const activeMat =
      chunk.revealProgress < 1
        ? this.terrainMatHandle.transitionMaterial
        : this.terrainMatHandle.material;

    const meshT0 = performance.now();
    for (const sec of chunk.sections.values()) {
      const geo = buildSectionMeshGeometry(chunk, sec, this.world, this.chunks);
      if (geo) {
        const mesh = new THREE.Mesh(geo, activeMat);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.frustumCulled = true;
        mesh.userData.revealProgress = chunk.revealProgress;
        sec.mesh = mesh;
        chunk.group.add(mesh);
      }
      sec.dirty = false;
    }
    this.lastMeshBuildMs += performance.now() - meshT0;

    chunk.group.visible = false;
    chunk.ready = true;
    this.chunks.set(chunkKey(cx, cz), chunk);
    this.rootGroup.add(chunk.group);
  }

  private unloadChunk(key: string, chunk: VoxelChunk): void {
    this.rootGroup.remove(chunk.group);
    for (const sec of chunk.sections.values()) {
      if (sec.mesh) {
        sec.mesh.geometry.dispose();
        sec.mesh = null;
      }
    }
    chunk.sections.clear();
    this.chunks.delete(key);
  }

  private unloadAllChunks(): void {
    for (const [key, chunk] of this.chunks) {
      this.unloadChunk(key, chunk);
    }
  }

  public dispose(): void {
    this.unloadAllChunks();
    this.terrainMatHandle.dispose();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
