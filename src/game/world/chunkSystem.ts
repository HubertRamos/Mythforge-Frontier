import * as THREE from 'three';
import { TerrainRayHit } from '../core/math';
import { evaluateEcosystem } from './ecosystemGenerator';
import { hash3i } from './prng';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  SECTION_SIZE,
  VOXEL_STREAM_ALTITUDE_THRESHOLD,
  VOXEL_STREAM_RADIUS_CHUNKS,
  VoxelMaterialId,
} from './worldConfig';
import { WorldGeographicModel } from './worldData';
import {
  classifySubterraneanVoxel,
  evaluateSurfaceMaterialBlend,
  getAtlasIndexForMaterial,
  WORLD_MATERIAL_PROFILES,
} from './worldMaterialSystem';
import {
  createWorldTerrainMaterial,
  WorldTerrainMaterialHandle,
} from '../rendering/worldTerrainMaterial';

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
}

export interface VoxelChunk {
  cx: number;
  cz: number;
  minSurfaceY: number;
  maxSurfaceY: number;
  surfaceHeights: Int16Array; // 16 * 16
  surfaceMaterials: Uint8Array; // 16 * 16
  subsurfaceMaterials: Uint8Array; // 16 * 16
  surfaceTintRgb: Float32Array; // 16 * 16 * 3 ecosystem/biome surface tint
  surfaceBlendData: Float32Array; // 16 * 16 * 4 packed [primaryAtlas, secondaryAtlas, blend, wetnessOrEmissive]
  sections: Map<number, VoxelSection>;
  group: THREE.Group;
  ready: boolean;
}

export interface ChunkStreamingStats {
  loadedChunks: number;
  loadedSections: number;
  occludedSectionsSkipped: number;
  frustumCulledSections: number;
  pendingBuildCount: number;
  lastBuildFrameMs: number;
}

export interface ChunkPinTarget {
  x: number;
  z: number;
  protectedRadiusChunks?: number;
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

/**
 * Pure geographic voxel solidity query (respects WorldModificationStore edits without needing Three.js meshes).
 */
export function createGeographicVoxelQuery(world: WorldGeographicModel): VoxelColliderQuery {
  return {
    isSolidVoxel(ix: number, iy: number, iz: number): boolean {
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
          return edited > 1;
        }
      }
      const sy = Math.round(world.getElevationAt(ix + 0.5, iz + 0.5));
      return iy <= sy;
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

/**
 * Generates deterministic 16x16 horizontal chunk data with sparse 16x16x16 vertical sections
 * from the decoupled WorldGeographicModel, including rich subterranean strata/veins and persisted voxel edits.
 */
export function generateVoxelChunkData(
  cx: number,
  cz: number,
  world: WorldGeographicModel,
): VoxelChunk {
  const worldX0 = cx * CHUNK_SIZE_X;
  const worldZ0 = cz * CHUNK_SIZE_Z;
  const seedNum = world.tectonics.seedNum;

  const surfaceHeights = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const surfaceMaterials = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const subsurfaceMaterials = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  const surfaceTintRgb = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z * 3);
  const surfaceBlendData = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z * 4);
  const colSamples = new Array<ReturnType<WorldGeographicModel['sampleAt']>>(
    CHUNK_SIZE_X * CHUNK_SIZE_Z,
  );
  const rawElev = new Float32Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);

  // Sample ecosystem baseline on coarse 5x5 grid across [0..16]x[0..16] for fast temperature/moisture continuity
  const gridEco = new Array<ReturnType<typeof evaluateEcosystem>>(25);
  for (let gz = 0; gz < 5; gz++) {
    for (let gx = 0; gx < 5; gx++) {
      gridEco[gz * 5 + gx] = evaluateEcosystem(
        worldX0 + gx * 4,
        worldZ0 + gz * 4,
        world.tectonics,
      );
    }
  }

  const waterCeilings = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
  let minSurfaceY = Infinity;
  let maxSurfaceY = -Infinity;

  for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      const idx = lz * CHUNK_SIZE_X + lx;
      const wx = worldX0 + lx + 0.5;
      const wz = worldZ0 + lz + 0.5;
      const sample = world.sampleAt(wx, wz);
      colSamples[idx] = sample;
      rawElev[idx] = sample.elevation;
      const sy = Math.round(sample.elevation);
      surfaceHeights[idx] = sy;
      if (sy < minSurfaceY) minSurfaceY = sy;
      if (sy > maxSurfaceY) maxSurfaceY = sy;
    }
  }

  for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
    const fz = (lz + 0.5) / 4;
    const iz0 = Math.min(3, Math.floor(fz));
    const tz = fz - iz0;
    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      const fx = (lx + 0.5) / 4;
      const ix0 = Math.min(3, Math.floor(fx));
      const tx = fx - ix0;

      const idx = lz * CHUNK_SIZE_X + lx;
      const wx = worldX0 + lx + 0.5;
      const wz = worldZ0 + lz + 0.5;
      const sample = colSamples[idx];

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
      const baseEco = e00;
      const ecoSample = evaluateEcosystem(wx, wz, world.tectonics, sample, slopeGrad);
      // Smooth minor tint interpolation across cells to guarantee zero chunk discontinuities
      const topR = e00.groundTint[0] * (1 - tx) + e10.groundTint[0] * tx;
      const topG = e00.groundTint[1] * (1 - tx) + e10.groundTint[1] * tx;
      const topB = e00.groundTint[2] * (1 - tx) + e10.groundTint[2] * tx;
      const botR = e01.groundTint[0] * (1 - tx) + e11.groundTint[0] * tx;
      const botG = e01.groundTint[1] * (1 - tx) + e11.groundTint[1] * tx;
      const botB = e01.groundTint[2] * (1 - tx) + e11.groundTint[2] * tx;
      void baseEco;
      const ecoForBlend = {
        ...ecoSample,
        groundTint: [
          topR * (1 - tz) + botR * tz,
          topG * (1 - tz) + botG * tz,
          topB * (1 - tz) + botB * tz,
        ] as const,
      };

      const water = world.sampleWaterAt(wx, wz, 0, sample.elevation);
      waterCeilings[idx] = water.hasWater
        ? Math.floor(Math.max(world.config.seaLevel, water.baseSurfaceY))
        : world.config.seaLevel;

      const blendInfo = evaluateSurfaceMaterialBlend(
        sample,
        ecoForBlend,
        slopeSteepness,
        water,
        seedNum,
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

  // Populate vertical 16x16x16 sections around terrain envelope (+18m deeper for excavation & cavern strata)
  const minSecY = Math.floor((minSurfaceY - 18) / SECTION_SIZE);
  const maxSecY = Math.floor((maxSurfaceY + 2) / SECTION_SIZE);

  const sections = new Map<number, VoxelSection>();

  for (let cy = minSecY; cy <= maxSecY; cy++) {
    const secY0 = cy * SECTION_SIZE;
    const voxels = new Uint8Array(SECTION_VOXEL_COUNT);
    let solidCount = 0;

    for (let ly = 0; ly < SECTION_SIZE; ly++) {
      const wy = secY0 + ly;
      for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
        const wz = worldZ0 + lz;
        for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
          const colIdx = lz * CHUNK_SIZE_X + lx;
          const sy = surfaceHeights[colIdx];
          let mat: VoxelMaterialId = 0;
          if (wy <= sy) {
            if (wy === sy) {
              mat = surfaceMaterials[colIdx] as VoxelMaterialId;
            } else {
              mat = classifySubterraneanVoxel(
                worldX0 + lx,
                wy,
                wz,
                sy,
                surfaceMaterials[colIdx] as VoxelMaterialId,
                subsurfaceMaterials[colIdx] as VoxelMaterialId,
                colSamples[colIdx],
                seedNum,
              );
            }
          } else if (wy <= waterCeilings[colIdx]) {
            mat = 1; // Logical water (rendered via continuous ocean/inland surfaces)
          }
          if (mat !== 0) {
            voxels[voxelIndex(lx, ly, lz)] = mat;
            if (mat > 1) solidCount++;
          }
        }
      }
    }

    // Reapply any persisted modifications for this (cx, cy, cz) section
    const edits = world.modifications.getSectionEdits(cx, cy, cz);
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
      sections.set(cy, {
        cx,
        cy,
        cz,
        voxels,
        solidCount,
        occluded: false,
        dirty: true,
        mesh: null,
        boundingBox,
      });
    }
  }

  const group = new THREE.Group();
  group.name = `VoxelChunk_${cx}_${cz}`;

  return {
    cx,
    cz,
    minSurfaceY,
    maxSurfaceY,
    surfaceHeights,
    surfaceMaterials,
    subsurfaceMaterials,
    surfaceTintRgb,
    surfaceBlendData,
    sections,
    group,
    ready: false,
  };
}

function getColumnSurfaceHeight(
  chunk: VoxelChunk,
  lx: number,
  lz: number,
  world: WorldGeographicModel,
): number {
  if (lx >= 0 && lx < CHUNK_SIZE_X && lz >= 0 && lz < CHUNK_SIZE_Z) {
    return chunk.surfaceHeights[lz * CHUNK_SIZE_X + lx];
  }
  const wx = chunk.cx * CHUNK_SIZE_X + lx + 0.5;
  const wz = chunk.cz * CHUNK_SIZE_Z + lz + 0.5;
  return Math.round(world.getElevationAt(wx, wz));
}

function isSolidInSectionOrNeighbor(
  chunk: VoxelChunk,
  section: VoxelSection,
  lx: number,
  ly: number,
  lz: number,
  world: WorldGeographicModel,
  neighborChunks?: ReadonlyMap<string, VoxelChunk>,
): boolean {
  if (lx >= 0 && lx < CHUNK_SIZE_X && ly >= 0 && ly < SECTION_SIZE && lz >= 0 && lz < CHUNK_SIZE_Z) {
    return section.voxels[voxelIndex(lx, ly, lz)] > 1;
  }

  const wy = section.cy * SECTION_SIZE + ly;

  if (lx >= 0 && lx < CHUNK_SIZE_X && lz >= 0 && lz < CHUNK_SIZE_Z) {
    const neighborSecY = section.cy + (ly < 0 ? -1 : 1);
    const nSec = chunk.sections.get(neighborSecY);
    if (nSec) {
      const nly = ((ly % SECTION_SIZE) + SECTION_SIZE) % SECTION_SIZE;
      return nSec.voxels[voxelIndex(lx, nly, lz)] > 1;
    }
    const nly = ((ly % SECTION_SIZE) + SECTION_SIZE) % SECTION_SIZE;
    const edits = world.modifications.getSectionEdits(chunk.cx, neighborSecY, chunk.cz);
    if (edits) {
      const edited = edits.get(voxelIndex(lx, nly, lz));
      if (edited !== undefined) return edited > 1;
    }
    return wy <= chunk.surfaceHeights[lz * CHUNK_SIZE_X + lx];
  }

  // Horizontal cross-chunk check (respects loaded neighbor chunks + persisted voxel edits!)
  const wx = chunk.cx * CHUNK_SIZE_X + lx;
  const wz = chunk.cz * CHUNK_SIZE_Z + lz;
  const ncx = Math.floor(wx / CHUNK_SIZE_X);
  const ncz = Math.floor(wz / CHUNK_SIZE_Z);
  const ncy = Math.floor(wy / SECTION_SIZE);
  const nlx = wx - ncx * CHUNK_SIZE_X;
  const nly = wy - ncy * SECTION_SIZE;
  const nlz = wz - ncz * CHUNK_SIZE_Z;

  if (neighborChunks) {
    const nChunk = neighborChunks.get(chunkKey(ncx, ncz));
    if (nChunk) {
      const nSec = nChunk.sections.get(ncy);
      if (nSec) {
        return nSec.voxels[voxelIndex(nlx, nly, nlz)] > 1;
      }
      return wy <= nChunk.surfaceHeights[nlz * CHUNK_SIZE_X + nlx];
    }
  }

  const edits = world.modifications.getSectionEdits(ncx, ncy, ncz);
  if (edits) {
    const edited = edits.get(voxelIndex(nlx, nly, nlz));
    if (edited !== undefined) return edited > 1;
  }

  return wy <= getColumnSurfaceHeight(chunk, lx, lz, world);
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

/**
 * Builds face-culled BufferGeometry for a single 16x16x16 VoxelSection with per-face
 * multi-material texture data (`aTerrainData`), subterranean strata tinting, and seamless chunk borders.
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

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const terrainData: number[] = [];
  const indices: number[] = [];

  const wx0 = section.cx * CHUNK_SIZE_X;
  const wy0 = section.cy * SECTION_SIZE;
  const wz0 = section.cz * CHUNK_SIZE_Z;
  const seedNum = world.tectonics.seedNum;

  let vertCount = 0;

  for (let ly = 0; ly < SECTION_SIZE; ly++) {
    const wy = wy0 + ly;
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = wz0 + lz;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const mat = section.voxels[voxelIndex(lx, ly, lz)];
        if (mat <= 1) continue; // Skip air & logical water

        const colIdx = lz * CHUNK_SIZE_X + lx;
        const sy = chunk.surfaceHeights[colIdx];
        const matProf = WORLD_MATERIAL_PROFILES[mat] ?? WORLD_MATERIAL_PROFILES[5];
        const isNativeSurface = wy >= sy - 1 && mat === chunk.surfaceMaterials[colIdx];

        const rBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3] : matProf.baseRgb[0];
        const gBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3 + 1] : matProf.baseRgb[1];
        const bBase = isNativeSurface ? chunk.surfaceTintRgb[colIdx * 3 + 2] : matProf.baseRgb[2];
        const microTint = (hash3i(wx0 + lx, wy, wz, seedNum) - 0.5) * 0.05;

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

        for (let f = 0; f < 6; f++) {
          const [nx, ny, nz, shade] = FACE_NORMALS[f];
          if (
            isSolidInSectionOrNeighbor(
              chunk,
              section,
              lx + nx,
              ly + ny,
              lz + nz,
              world,
              neighborChunks,
            )
          ) {
            continue;
          }

          const quad = FACE_VERTS[f];
          const subMatId = chunk.subsurfaceMaterials[colIdx];
          const subProf = WORLD_MATERIAL_PROFILES[subMatId] ?? WORLD_MATERIAL_PROFILES[4];
          const useSideSubTint = ny <= 0 && isNativeSurface && (mat === 2 || mat === 7);
          const faceRBase = useSideSubTint ? subProf.baseRgb[0] : rBase;
          const faceGBase = useSideSubTint ? subProf.baseRgb[1] : gBase;
          const faceBBase = useSideSubTint ? subProf.baseRgb[2] : bBase;
          const r = Math.max(0, Math.min(1, (faceRBase + microTint) * shade));
          const g = Math.max(0, Math.min(1, (faceGBase + microTint) * shade));
          const b = Math.max(0, Math.min(1, (faceBBase + microTint) * shade));

          // Exposed subterranean/side faces show pure rock/subsoil strata rather than top turf tint
          let facePrimary = tdPrimary;
          let faceSecondary = tdSecondary;
          let faceBlend = tdBlend;
          if (ny === 0 && isNativeSurface && (mat === 2 || mat === 7)) {
            faceSecondary = getAtlasIndexForMaterial(subMatId);
            faceBlend = Math.max(tdBlend, 0.35);
          } else if (ny < 0 && isNativeSurface) {
            facePrimary = getAtlasIndexForMaterial(subMatId);
            faceSecondary = 14;
            faceBlend = 0.25;
          }

          for (let v = 0; v < 4; v++) {
            const [vx, vy, vz] = quad[v];
            positions.push(wx0 + lx + vx, wy + vy, wz0 + lz + vz);
            normals.push(nx, ny, nz);
            colors.push(r, g, b);
            terrainData.push(facePrimary, faceSecondary, faceBlend, tdExtra);
          }

          indices.push(
            vertCount,
            vertCount + 1,
            vertCount + 2,
            vertCount,
            vertCount + 2,
            vertCount + 3,
          );
          vertCount += 4;
        }
      }
    }
  }

  if (vertCount === 0) {
    section.occluded = true;
    return null;
  }

  section.occluded = false;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aTerrainData', new THREE.Float32BufferAttribute(terrainData, 4));
  geo.setIndex(indices);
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
  private readonly pendingKeys: string[] = [];
  private readonly pendingSet = new Set<string>();

  private lastFocusCx = Number.NaN;
  private lastFocusCz = Number.NaN;
  private lastActive = false;

  public stats: ChunkStreamingStats = {
    loadedChunks: 0,
    loadedSections: 0,
    occludedSectionsSkipped: 0,
    frustumCulledSections: 0,
    pendingBuildCount: 0,
    lastBuildFrameMs: 0,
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

  public getMaterial(): THREE.MeshStandardMaterial {
    return this.terrainMatHandle.material;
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
    }

    const edits = this.world.modifications.getSectionEdits(cx, cy, cz);
    if (edits) {
      const edited = edits.get(voxelIndex(lx, ly, lz));
      if (edited !== undefined) return edited;
    }

    const sample = this.world.sampleAt(ix + 0.5, iz + 0.5);
    const sy = Math.round(sample.elevation);
    if (iy > sy) {
      const water = this.world.sampleWaterAt(ix + 0.5, iz + 0.5, 0, sample.elevation);
      const waterTop = water.hasWater
        ? Math.floor(Math.max(this.world.config.seaLevel, water.baseSurfaceY))
        : this.world.config.seaLevel;
      return iy <= waterTop ? 1 : 0;
    }
    if (iy === sy) {
      return sample.surfaceMaterial;
    }
    return classifySubterraneanVoxel(
      ix,
      iy,
      iz,
      sy,
      sample.surfaceMaterial,
      sample.subsurfaceMaterial,
      sample,
      this.world.tectonics.seedNum,
    );
  }

  /**
   * Queries exact voxel solidity at integer voxel coordinates `(ix, iy, iz)` [occupying ix..ix+1, iy..iy+1, iz..iz+1].
   * Reads directly from loaded 16x16x16 VoxelSections when available, with deterministic geographic fallback.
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
      const minSecY = Math.floor((chunk.minSurfaceY - 18) / SECTION_SIZE);
      return cy < minSecY;
    }

    const edits = this.world.modifications.getSectionEdits(cx, cy, cz);
    if (edits) {
      const lx = ix - cx * CHUNK_SIZE_X;
      const ly = iy - cy * SECTION_SIZE;
      const lz = iz - cz * CHUNK_SIZE_Z;
      const edited = edits.get(voxelIndex(lx, ly, lz));
      if (edited !== undefined) {
        return edited > 1;
      }
    }

    const sy = Math.round(this.world.getElevationAt(ix + 0.5, iz + 0.5));
    return iy <= sy;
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
      else if (prev <= 1 && material > 1) sec.solidCount++;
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

  public excavateVoxelAt(ix: number, iy: number, iz: number): VoxelEditResult {
    return this.applyVoxelEdit(ix, iy, iz, 0);
  }

  private createSectionForEdit(chunk: VoxelChunk, cy: number): VoxelSection {
    const worldX0 = chunk.cx * CHUNK_SIZE_X;
    const secY0 = cy * SECTION_SIZE;
    const worldZ0 = chunk.cz * CHUNK_SIZE_Z;
    const voxels = new Uint8Array(SECTION_VOXEL_COUNT);
    const seedNum = this.world.tectonics.seedNum;
    let solidCount = 0;

    for (let ly = 0; ly < SECTION_SIZE; ly++) {
      const wy = secY0 + ly;
      for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
        const wz = worldZ0 + lz;
        for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
          const colIdx = lz * CHUNK_SIZE_X + lx;
          const sy = chunk.surfaceHeights[colIdx];
          if (wy <= sy) {
            const sample = this.world.sampleAt(worldX0 + lx + 0.5, wz + 0.5);
            const mat =
              wy === sy
                ? (chunk.surfaceMaterials[colIdx] as VoxelMaterialId)
                : classifySubterraneanVoxel(
                    worldX0 + lx,
                    wy,
                    wz,
                    sy,
                    chunk.surfaceMaterials[colIdx] as VoxelMaterialId,
                    chunk.subsurfaceMaterials[colIdx] as VoxelMaterialId,
                    sample,
                    seedNum,
                  );
            voxels[voxelIndex(lx, ly, lz)] = mat;
            if (mat > 1) solidCount++;
          }
        }
      }
    }

    const sec: VoxelSection = {
      cx: chunk.cx,
      cy,
      cz: chunk.cz,
      voxels,
      solidCount,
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
    if (!chunk) return;
    let sec = chunk.sections.get(cy);
    if (!sec) {
      // Only materialize unallocated deep section if adjacent excavation exposed it
      const minSecY = Math.floor((chunk.minSurfaceY - 18) / SECTION_SIZE);
      if (cy >= minSecY) return;
      sec = this.createSectionForEdit(chunk, cy);
    }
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
      mesh.castShadow = false;
      mesh.frustumCulled = true;
      sec.mesh = mesh;
      chunk.group.add(mesh);
    }
    sec.dirty = false;
  }

  /**
   * Synchronously preloads & meshes a square patch of 16x16 chunks around `(centerX, centerZ)`
   * so third-person character exploration starts immediately on loaded voxel terrain.
   */
  public preloadPatchSync(centerX: number, centerZ: number, radiusChunks = 2): void {
    this.lastActive = true;
    this.rootGroup.visible = true;
    const centerCx = Math.floor(centerX / CHUNK_SIZE_X);
    const centerCz = Math.floor(centerZ / CHUNK_SIZE_Z);

    for (let dz = -radiusChunks; dz <= radiusChunks; dz++) {
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = chunkKey(cx, cz);
        if (!this.chunks.has(key)) {
          this.pendingSet.delete(key);
          this.buildAndAttachChunk(cx, cz);
        }
      }
    }
    this.lastFocusCx = Number.NaN;
    this.lastFocusCz = Number.NaN;
  }

  /**
   * Progressive per-frame update:
   * - Schedules nearby 16x16 chunks when camera is below VOXEL_STREAM_ALTITUDE_THRESHOLD or pinned to explorer character
   * - Unloads distant chunks while protecting chunks around pinned explorer & preserving edits in WorldModificationStore
   * - Builds at most `maxPerFrame` chunks within `cpuBudgetMs`
   * - Applies Frustum Culling per 16x16x16 vertical section
   */
  public update(
    focusX: number,
    focusZ: number,
    cameraAltitudeAboveTerrain: number,
    frustum: THREE.Frustum,
    isSoftwareGl: boolean,
    pin: ChunkPinTarget | null = null,
  ): void {
    const active = Boolean(pin) || cameraAltitudeAboveTerrain <= VOXEL_STREAM_ALTITUDE_THRESHOLD;
    this.lastActive = active;
    this.rootGroup.visible = active;

    if (!active) {
      if (this.chunks.size > 0) {
        this.unloadAllChunks();
      }
      this.pendingKeys.length = 0;
      this.pendingSet.clear();
      this.lastFocusCx = Number.NaN;
      this.lastFocusCz = Number.NaN;
      this.stats = {
        loadedChunks: 0,
        loadedSections: 0,
        occludedSectionsSkipped: 0,
        frustumCulledSections: 0,
        pendingBuildCount: 0,
        lastBuildFrameMs: 0,
      };
      return;
    }

    const streamX = pin ? pin.x : focusX;
    const streamZ = pin ? pin.z : focusZ;
    const focusCx = Math.floor(streamX / CHUNK_SIZE_X);
    const focusCz = Math.floor(streamZ / CHUNK_SIZE_Z);
    const radius = isSoftwareGl ? Math.min(4, VOXEL_STREAM_RADIUS_CHUNKS) : VOXEL_STREAM_RADIUS_CHUNKS;

    const pinCx = pin ? Math.floor(pin.x / CHUNK_SIZE_X) : focusCx;
    const pinCz = pin ? Math.floor(pin.z / CHUNK_SIZE_Z) : focusCz;
    const pinProtRad = pin ? (pin.protectedRadiusChunks ?? 3) : 0;
    const pinProtRadSq = pinProtRad * pinProtRad;

    if (focusCx !== this.lastFocusCx || focusCz !== this.lastFocusCz) {
      this.lastFocusCx = focusCx;
      this.lastFocusCz = focusCz;

      // Unload out-of-range chunks cleanly, never unloading inside character collision radius when pinned
      const unloadRadSq = (radius + 2) * (radius + 2);
      for (const [key, chunk] of this.chunks) {
        const dx = chunk.cx - focusCx;
        const dz = chunk.cz - focusCz;
        if (dx * dx + dz * dz <= unloadRadSq) continue;
        if (pin) {
          const pdx = chunk.cx - pinCx;
          const pdz = chunk.cz - pinCz;
          if (pdx * pdx + pdz * pdz <= pinProtRadSq) continue;
        }
        this.unloadChunk(key, chunk);
      }

      // Enqueue missing chunks inside streaming radius, sorted nearest-first
      this.pendingKeys.length = 0;
      this.pendingSet.clear();
      const candidates: { key: string; distSq: number }[] = [];
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dz * dz > radius * radius + 1) continue;
          const cx = focusCx + dx;
          const cz = focusCz + dz;
          const key = chunkKey(cx, cz);
          if (!this.chunks.has(key)) {
            candidates.push({ key, distSq: dx * dx + dz * dz });
          }
        }
      }
      candidates.sort((a, b) => a.distSq - b.distSq);
      for (let i = 0; i < candidates.length; i++) {
        this.pendingKeys.push(candidates[i].key);
        this.pendingSet.add(candidates[i].key);
      }
    }

    // Guarantee immediate 3x3 patch around pinned explorer is always synchronously built before physics steps
    if (pin) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const key = chunkKey(pinCx + dx, pinCz + dz);
          if (!this.chunks.has(key)) {
            this.pendingSet.delete(key);
            this.buildAndAttachChunk(pinCx + dx, pinCz + dz);
          }
        }
      }
    }

    // Time-sliced progressive chunk generation (never stall main thread)
    const startMs = performance.now();
    const budgetMs = isSoftwareGl ? 3.5 : 5.5;
    const maxChunksPerTick = isSoftwareGl ? 2 : 4;
    let builtCount = 0;

    while (this.pendingKeys.length > 0 && builtCount < maxChunksPerTick) {
      if (builtCount > 0 && performance.now() - startMs > budgetMs) break;
      const key = this.pendingKeys.shift()!;
      this.pendingSet.delete(key);
      if (this.chunks.has(key)) continue;

      const [cxStr, czStr] = key.split(',');
      const cx = Number(cxStr);
      const cz = Number(czStr);
      this.buildAndAttachChunk(cx, cz);
      builtCount++;
    }

    const buildElapsedMs = performance.now() - startMs;

    // Frustum & Occlusion Culling pass across loaded 16x16x16 sections
    let totalSections = 0;
    let occludedSkipped = 0;
    let frustumCulled = 0;

    for (const chunk of this.chunks.values()) {
      for (const sec of chunk.sections.values()) {
        totalSections++;
        if (sec.occluded || !sec.mesh) {
          occludedSkipped++;
          continue;
        }
        const inFrustum = frustum.intersectsBox(sec.boundingBox);
        sec.mesh.visible = inFrustum;
        if (!inFrustum) {
          frustumCulled++;
        }
      }
    }

    this.stats = {
      loadedChunks: this.chunks.size,
      loadedSections: totalSections,
      occludedSectionsSkipped: occludedSkipped,
      frustumCulledSections: frustumCulled,
      pendingBuildCount: this.pendingKeys.length,
      lastBuildFrameMs: Number(buildElapsedMs.toFixed(2)),
    };
  }

  private buildAndAttachChunk(cx: number, cz: number): void {
    const chunk = generateVoxelChunkData(cx, cz, this.world);
    for (const sec of chunk.sections.values()) {
      const geo = buildSectionMeshGeometry(chunk, sec, this.world, this.chunks);
      if (geo) {
        const mesh = new THREE.Mesh(geo, this.terrainMatHandle.material);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.frustumCulled = true;
        sec.mesh = mesh;
        chunk.group.add(mesh);
      }
      sec.dirty = false;
    }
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
