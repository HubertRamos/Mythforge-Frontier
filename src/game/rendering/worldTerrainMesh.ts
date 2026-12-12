import * as THREE from 'three';
import { ChunkStreamingManager } from '../world/chunkSystem';
import { evaluateEcosystem } from '../world/ecosystemGenerator';
import { GeoSample } from '../world/geologyGenerator';
import {
  QUADTREE_GRID_RES,
  QUADTREE_MIN_TILE_SIZE,
  SEA_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_HORIZON_RADIUS,
  WORLD_SIZE,
} from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';
import {
  evaluateSurfaceMaterialBlend,
  WORLD_MATERIAL_PROFILES,
} from '../world/worldMaterialSystem';
import { BURGH_STREET_BOUND_RADIUS } from '../civilization/burghRoadNetwork';
import { evaluateBurghStreetAt } from '../civilization/burghStreetSurface';
import { WorldOceanMaterialHandle } from './worldOceanMaterial';
import {
  createWorldTerrainMaterial,
  WorldTerrainAtmosphereState,
  WorldTerrainMaterialHandle,
} from './worldTerrainMaterial';

interface TerrainQuadNode {
  key: string;
  x0: number;
  z0: number;
  size: number;
  depth: number;
  maxDepth: number;
  minY: number;
  maxY: number;
  terrainMesh: THREE.Mesh | null;
  oceanMesh: THREE.Mesh | null;
  boundingBox: THREE.Box3;
  built: boolean;
  revealProgress: number;
  children: TerrainQuadNode[] | null;
}

export interface QuadtreeTerrainStats {
  activeLeafNodes: number;
  renderedTerrainMeshes: number;
  renderedOceanMeshes: number;
  frustumCulledNodes: number;
  occlusionCulledNodes?: number;
  pendingTileBuilds: number;
  lastBuildMs?: number;
}

export interface TerrainMotionHint {
  vx: number;
  vz: number;
  fwdX: number;
  fwdZ: number;
  lookaheadStrength?: number;
}

const _tileN = QUADTREE_GRID_RES;
const _tileCols = _tileN + 1;
const _tileMainVertCount = _tileCols * _tileCols;
const _tileSkirtVertCount = _tileCols * 4;
const _tileTotalVerts = _tileMainVertCount + _tileSkirtVertCount;

const _tileSamplesScratch: GeoSample[] = new Array(_tileMainVertCount);
const _tileElevScratch = new Float32Array(_tileMainVertCount);
const _tileWaterIdxScratch = new Uint16Array((Math.floor(_tileN / 2) * Math.floor(_tileN / 2)) * 6);

// Single shared Uint16 index buffer for all QUADTREE_GRID_RES tiles (1221 verts < 65535)
const SHARED_QUAD_INDEX_ATTR = (() => {
  const N = _tileN;
  const cols = _tileCols;
  const mainVertCount = _tileMainVertCount;
  const indices = new Uint16Array((N * N + N * 4) * 6);
  let ptr = 0;

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const writeEdgeIdx = (skirtOffset: number, getGridIndex: (k: number) => number, flipWinding: boolean) => {
    for (let k = 0; k < N; k++) {
      const topA = getGridIndex(k);
      const topB = getGridIndex(k + 1);
      const botA = mainVertCount + skirtOffset + k;
      const botB = botA + 1;
      if (!flipWinding) {
        indices[ptr++] = topA;
        indices[ptr++] = botA;
        indices[ptr++] = topB;
        indices[ptr++] = topB;
        indices[ptr++] = botA;
        indices[ptr++] = botB;
      } else {
        indices[ptr++] = topA;
        indices[ptr++] = topB;
        indices[ptr++] = botA;
        indices[ptr++] = topB;
        indices[ptr++] = botB;
        indices[ptr++] = botA;
      }
    }
  };

  writeEdgeIdx(0, (k) => k, true);
  writeEdgeIdx(cols, (k) => N * cols + k, false);
  writeEdgeIdx(cols * 2, (k) => k * cols, false);
  writeEdgeIdx(cols * 3, (k) => k * cols + N, true);

  return new THREE.BufferAttribute(indices, 1);
})();

/**
 * Builds a skirted terrain BufferGeometry (plus matching ocean BufferGeometry if seabed < SEA_LEVEL)
 * for a single Quadtree LOD tile. Skirts prevent any cracks or T-junction gaps between adjacent LODs.
 */
function buildTileGeometries(
  x0: number,
  z0: number,
  size: number,
  world: WorldGeographicModel,
  terrainMat: THREE.Material,
  oceanMatHandle: WorldOceanMaterialHandle,
): {
  terrainMesh: THREE.Mesh;
  oceanMesh: THREE.Mesh | null;
  minY: number;
  maxY: number;
} {
  const N = _tileN;
  const cols = _tileCols;
  const mainVertCount = _tileMainVertCount;
  const totalVerts = _tileTotalVerts;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const terrainData = new Float32Array(totalVerts * 4);

  const step = size / N;
  const skirtDrop = Math.max(10, size * 0.045);

  let minY = Infinity;
  let maxY = -Infinity;
  const samples = _tileSamplesScratch;
  const elevGrid = _tileElevScratch;

  for (let iz = 0; iz <= N; iz++) {
    const wz = z0 + iz * step;
    for (let ix = 0; ix <= N; ix++) {
      const wx = x0 + ix * step;
      const idx = iz * cols + ix;
      const sample = world.sampleAt(wx, wz);
      samples[idx] = sample;
      const y = sample.elevation;
      elevGrid[idx] = y;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = wz;
    }
  }

  // Compute smooth analytical/central-difference normals across tile including boundary samples
  const burghAnchor = world.getBurghStreetAnchor();
  const checkBurghStreets =
    burghAnchor !== null &&
    x0 + size >= burghAnchor.x - BURGH_STREET_BOUND_RADIUS &&
    x0 <= burghAnchor.x + BURGH_STREET_BOUND_RADIUS &&
    z0 + size >= burghAnchor.z - BURGH_STREET_BOUND_RADIUS &&
    z0 <= burghAnchor.z + BURGH_STREET_BOUND_RADIUS;

  for (let iz = 0; iz <= N; iz++) {
    const wz = z0 + iz * step;
    for (let ix = 0; ix <= N; ix++) {
      const wx = x0 + ix * step;
      const idx = iz * cols + ix;

      const hL = ix > 0 ? elevGrid[idx - 1] : world.getElevationAt(wx - step, wz);
      const hR = ix < N ? elevGrid[idx + 1] : world.getElevationAt(wx + step, wz);
      const hD = iz > 0 ? elevGrid[idx - cols] : world.getElevationAt(wx, wz - step);
      const hU = iz < N ? elevGrid[idx + cols] : world.getElevationAt(wx, wz + step);

      const nx = hL - hR;
      const ny = 2 * step;
      const nz = hD - hU;
      const len = Math.hypot(nx, ny, nz) || 1;
      const normX = nx / len;
      const normY = ny / len;
      const normZ = nz / len;

      normals[idx * 3] = normX;
      normals[idx * 3 + 1] = normY;
      normals[idx * 3 + 2] = normZ;

      const sample = samples[idx];
      const steepness = 1 - Math.max(0, Math.min(1, normY));
      const slopeGrad = Math.sqrt(Math.max(0, 1 - normY * normY)) / Math.max(0.15, normY);
      const eco = evaluateEcosystem(wx, wz, world.tectonics, sample, slopeGrad);
      const water =
        size <= 256 || sample.isOcean || sample.hydrologyPotential > 0.16
          ? world.sampleWaterAt(wx, wz, 0, sample.elevation)
          : null;
      const streetOverlay =
        checkBurghStreets && burghAnchor
          ? evaluateBurghStreetAt(wx, wz, burghAnchor.x, burghAnchor.z, world.tectonics.seedNum)
          : null;
      const blendInfo = evaluateSurfaceMaterialBlend(
        sample,
        eco,
        steepness,
        water,
        world.tectonics.seedNum,
        streetOverlay,
      );

      colors[idx * 3] = blendInfo.tintRgb[0];
      colors[idx * 3 + 1] = blendInfo.tintRgb[1];
      colors[idx * 3 + 2] = blendInfo.tintRgb[2];

      const pProf = WORLD_MATERIAL_PROFILES[blendInfo.primary];
      terrainData[idx * 4] = blendInfo.primaryAtlas;
      terrainData[idx * 4 + 1] = blendInfo.secondaryAtlas;
      terrainData[idx * 4 + 2] = blendInfo.blend;
      terrainData[idx * 4 + 3] =
        pProf && pProf.emissiveStrength > 0.05 ? 1 + pProf.emissiveStrength : blendInfo.wetness;
    }
  }

  const writeSkirtVerts = (skirtOffset: number, getGridIndex: (k: number) => number) => {
    for (let k = 0; k < cols; k++) {
      const src = getGridIndex(k);
      const dst = mainVertCount + skirtOffset + k;
      positions[dst * 3] = positions[src * 3];
      positions[dst * 3 + 1] = positions[src * 3 + 1] - skirtDrop;
      positions[dst * 3 + 2] = positions[src * 3 + 2];
      normals[dst * 3] = normals[src * 3];
      normals[dst * 3 + 1] = normals[src * 3 + 1];
      normals[dst * 3 + 2] = normals[src * 3 + 2];
      colors[dst * 3] = colors[src * 3];
      colors[dst * 3 + 1] = colors[src * 3 + 1];
      colors[dst * 3 + 2] = colors[src * 3 + 2];
      terrainData[dst * 4] = terrainData[src * 4];
      terrainData[dst * 4 + 1] = terrainData[src * 4 + 1];
      terrainData[dst * 4 + 2] = terrainData[src * 4 + 2];
      terrainData[dst * 4 + 3] = terrainData[src * 4 + 3];
    }
  };

  // North (iz=0), South (iz=N), West (ix=0), East (ix=N)
  writeSkirtVerts(0, (k) => k);
  writeSkirtVerts(cols, (k) => N * cols + k);
  writeSkirtVerts(cols * 2, (k) => k * cols);
  writeSkirtVerts(cols * 3, (k) => k * cols + N);

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.setAttribute('aTerrainData', new THREE.BufferAttribute(terrainData, 4));
  terrainGeo.setIndex(SHARED_QUAD_INDEX_ATTR);
  terrainGeo.computeBoundingBox();
  terrainGeo.computeBoundingSphere();

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  terrainMesh.frustumCulled = true;
  terrainMesh.name = `TerrainTile_${Math.round(x0)}_${Math.round(z0)}_${Math.round(size)}`;

  // Build Ocean Surface Mesh only if any part of this tile dips near or below SEA_LEVEL
  let oceanMesh: THREE.Mesh | null = null;
  if (minY < SEA_LEVEL + 2.0) {
    const waterN = Math.max(8, Math.floor(N / 2));
    const wCols = waterN + 1;
    const wStep = size / waterN;
    const wVertCount = wCols * wCols;
    const wPos = new Float32Array(wVertCount * 3);
    const wNorm = new Float32Array(wVertCount * 3);
    const wDepth = new Float32Array(wVertCount);

    for (let iz = 0; iz <= waterN; iz++) {
      const wz = z0 + iz * wStep;
      for (let ix = 0; ix <= waterN; ix++) {
        const wx = x0 + ix * wStep;
        const idx = iz * wCols + ix;
        // Sample seabed height directly (use grid sample when aligned, else fast query)
        const gx = Math.min(N, Math.round((ix / waterN) * N));
        const gz = Math.min(N, Math.round((iz / waterN) * N));
        const seabedY = elevGrid[gz * cols + gx];

        wPos[idx * 3] = wx;
        wPos[idx * 3 + 1] = SEA_LEVEL;
        wPos[idx * 3 + 2] = wz;
        wNorm[idx * 3] = 0;
        wNorm[idx * 3 + 1] = 1;
        wNorm[idx * 3 + 2] = 0;
        wDepth[idx] = Math.max(0, SEA_LEVEL - seabedY);
      }
    }

    let wIdxCount = 0;
    for (let iz = 0; iz < waterN; iz++) {
      for (let ix = 0; ix < waterN; ix++) {
        const a = iz * wCols + ix;
        const b = a + 1;
        const c = a + wCols;
        const d = c + 1;
        // Skip dry inland water quads entirely so inland depressions stay dry!
        if (wDepth[a] <= 0.01 && wDepth[b] <= 0.01 && wDepth[c] <= 0.01 && wDepth[d] <= 0.01) {
          continue;
        }
        _tileWaterIdxScratch[wIdxCount++] = a;
        _tileWaterIdxScratch[wIdxCount++] = c;
        _tileWaterIdxScratch[wIdxCount++] = b;
        _tileWaterIdxScratch[wIdxCount++] = b;
        _tileWaterIdxScratch[wIdxCount++] = c;
        _tileWaterIdxScratch[wIdxCount++] = d;
      }
    }

    if (wIdxCount > 0) {
      const oceanGeo = new THREE.BufferGeometry();
      oceanGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
      oceanGeo.setAttribute('normal', new THREE.BufferAttribute(wNorm, 3));
      oceanGeo.setAttribute('aDepth', new THREE.BufferAttribute(wDepth, 1));
      oceanGeo.setIndex(new THREE.BufferAttribute(_tileWaterIdxScratch.slice(0, wIdxCount), 1));
      oceanGeo.computeBoundingBox();
      oceanGeo.computeBoundingSphere();

      oceanMesh = new THREE.Mesh(oceanGeo, oceanMatHandle.material);
      oceanMesh.renderOrder = 2;
      oceanMesh.frustumCulled = true;
      oceanMesh.userData.cameraIgnore = true;
      oceanMesh.name = `OceanTile_${Math.round(x0)}_${Math.round(z0)}_${Math.round(size)}`;
    }
  }

  return { terrainMesh, oceanMesh, minY, maxY };
}

/**
 * Hierarchical Quadtree LOD Terrain & Ocean Renderer for the 8192m x 8192m open world,
 * paired with an outer abyssal horizon skirt and atomic LOD 0 voxel chunk handoff.
 */
export class WorldQuadtreeTerrain {
  private readonly world: WorldGeographicModel;
  private readonly rootGroup = new THREE.Group();
  private readonly terrainMatHandle: WorldTerrainMaterialHandle;
  private readonly oceanMatHandle: WorldOceanMaterialHandle;
  private readonly chunkStreamer: ChunkStreamingManager;
  private readonly rootNode: TerrainQuadNode;

  private readonly horizonMeshes: THREE.Mesh[] = [];
  private readonly horizonSeabedMat: THREE.MeshStandardMaterial;

  private readonly pendingBuildQueue: TerrainQuadNode[] = [];
  private readonly pendingKeySet = new Set<string>();
  private readonly _tmpCamVec = new THREE.Vector3();
  private readonly _tmpAnchorVec = new THREE.Vector3();
  private readonly _tmpBoxCenter = new THREE.Vector3();
  private concealmentDurationMs = 300;
  private lastRevealClockMs = 0;

  public stats: QuadtreeTerrainStats = {
    activeLeafNodes: 0,
    renderedTerrainMeshes: 0,
    renderedOceanMeshes: 0,
    frustumCulledNodes: 0,
    occlusionCulledNodes: 0,
    pendingTileBuilds: 0,
    lastBuildMs: 0,
  };

  constructor(
    world: WorldGeographicModel,
    scene: THREE.Scene,
    oceanMatHandle: WorldOceanMaterialHandle,
    chunkStreamer: ChunkStreamingManager,
    maxAnisotropy = 1,
  ) {
    this.world = world;
    this.oceanMatHandle = oceanMatHandle;
    this.chunkStreamer = chunkStreamer;
    this.rootGroup.name = 'WorldQuadtreeTerrain';
    this.rootGroup.userData.cameraNoFade = true;
    this.rootGroup.userData.cameraEnvIgnore = true;

    this.terrainMatHandle = createWorldTerrainMaterial({
      mode: 'quadtree',
      maxAnisotropy,
    });

    this.horizonSeabedMat = new THREE.MeshStandardMaterial({
      color: 0x354752,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    // Build a single seamless non-uniform outer ocean & seabed grid extending from +-4096 out to +-32000
    // (skipping interior quads covered by the [-4096, +4096] quadtree) so there are zero seams or gaps.
    const H = WORLD_HALF_SIZE;
    const R = WORLD_HORIZON_RADIUS;
    const outerStopsNeg = [-R, -22000, -14000, -8800, -5800, -4600];
    const innerStops: number[] = [];
    const innerSteps = 16;
    for (let i = 0; i <= innerSteps; i++) {
      innerStops.push(-H + (WORLD_SIZE * i) / innerSteps);
    }
    const outerStopsPos = [4600, 5800, 8800, 14000, 22000, R];
    const axisStops = [...outerStopsNeg, ...innerStops, ...outerStopsPos];
    const gridN = axisStops.length - 1;
    const gCols = axisStops.length;
    const gVerts = gCols * gCols;

    const oceanPos = new Float32Array(gVerts * 3);
    const oceanNorm = new Float32Array(gVerts * 3);
    const oceanDepth = new Float32Array(gVerts);
    const seaPos = new Float32Array(gVerts * 3);
    const seaNorm = new Float32Array(gVerts * 3);

    for (let iz = 0; iz <= gridN; iz++) {
      const wz = axisStops[iz];
      for (let ix = 0; ix <= gridN; ix++) {
        const wx = axisStops[ix];
        const idx = iz * gCols + ix;

        const clampedX = Math.max(-H, Math.min(H, wx));
        const clampedZ = Math.max(-H, Math.min(H, wz));
        const outDist = Math.hypot(wx - clampedX, wz - clampedZ);
        const outRatio = Math.min(1, outDist / 1800);
        const edgeBedY = world.getElevationAt(clampedX, clampedZ);
        const bedY = Math.min(-4, edgeBedY * (1 - outRatio) + -68 * outRatio);

        oceanPos[idx * 3] = wx;
        oceanPos[idx * 3 + 1] = SEA_LEVEL;
        oceanPos[idx * 3 + 2] = wz;
        oceanNorm[idx * 3] = 0;
        oceanNorm[idx * 3 + 1] = 1;
        oceanNorm[idx * 3 + 2] = 0;
        oceanDepth[idx] = Math.max(0, SEA_LEVEL - bedY);

        seaPos[idx * 3] = wx;
        seaPos[idx * 3 + 1] = bedY;
        seaPos[idx * 3 + 2] = wz;
        seaNorm[idx * 3] = 0;
        seaNorm[idx * 3 + 1] = 1;
        seaNorm[idx * 3 + 2] = 0;
      }
    }

    const outerIndices: number[] = [];
    for (let iz = 0; iz < gridN; iz++) {
      const cz = (axisStops[iz] + axisStops[iz + 1]) * 0.5;
      for (let ix = 0; ix < gridN; ix++) {
        const cx = (axisStops[ix] + axisStops[ix + 1]) * 0.5;
        // Skip quads inside [-4096, +4096] — those are rendered by the Quadtree LOD tiles
        if (cx > -H && cx < H && cz > -H && cz < H) {
          continue;
        }
        const a = iz * gCols + ix;
        const b = a + 1;
        const c = a + gCols;
        const d = c + 1;
        outerIndices.push(a, c, b, b, c, d);
      }
    }

    const horizonOceanGeo = new THREE.BufferGeometry();
    horizonOceanGeo.setAttribute('position', new THREE.BufferAttribute(oceanPos, 3));
    horizonOceanGeo.setAttribute('normal', new THREE.BufferAttribute(oceanNorm, 3));
    horizonOceanGeo.setAttribute('aDepth', new THREE.BufferAttribute(oceanDepth, 1));
    horizonOceanGeo.setIndex(outerIndices);
    horizonOceanGeo.computeBoundingBox();
    horizonOceanGeo.computeBoundingSphere();

    const horizonOceanMesh = new THREE.Mesh(horizonOceanGeo, oceanMatHandle.material);
    horizonOceanMesh.renderOrder = 2;
    horizonOceanMesh.frustumCulled = false;
    horizonOceanMesh.userData.cameraIgnore = true;
    horizonOceanMesh.name = 'HorizonOceanMesh';
    this.rootGroup.add(horizonOceanMesh);
    this.horizonMeshes.push(horizonOceanMesh);

    const horizonSeaGeo = new THREE.BufferGeometry();
    horizonSeaGeo.setAttribute('position', new THREE.BufferAttribute(seaPos, 3));
    horizonSeaGeo.setAttribute('normal', new THREE.BufferAttribute(seaNorm, 3));
    horizonSeaGeo.setIndex(outerIndices);
    horizonSeaGeo.computeBoundingBox();
    horizonSeaGeo.computeBoundingSphere();

    const horizonSeabedMesh = new THREE.Mesh(horizonSeaGeo, this.horizonSeabedMat);
    horizonSeabedMesh.frustumCulled = false;
    horizonSeabedMesh.name = 'HorizonSeabedMesh';
    this.rootGroup.add(horizonSeabedMesh);
    this.horizonMeshes.push(horizonSeabedMesh);

    // Quadtree spans [-4096, +4096] (8192m) down to 16m tiles (depth 9, 1:1 with 16x16 voxel chunks)
    const maxDepth = Math.round(Math.log2(WORLD_SIZE / QUADTREE_MIN_TILE_SIZE));
    this.rootNode = this.createNode(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE, WORLD_SIZE, 0, maxDepth);

    // Pre-seed Level 3 (1024m, 8x8 = 64 tiles) synchronously so the initial frame renders all 5 continents immediately!
    this.prebuildInitialMacroGrid(this.rootNode, 3);
    scene.add(this.rootGroup);
  }

  private createNode(
    x0: number,
    z0: number,
    size: number,
    depth: number,
    maxDepth: number,
  ): TerrainQuadNode {
    return {
      key: `${depth}:${Math.round(x0)}:${Math.round(z0)}`,
      x0,
      z0,
      size,
      depth,
      maxDepth,
      minY: -200,
      maxY: 260,
      terrainMesh: null,
      oceanMesh: null,
      boundingBox: new THREE.Box3(
        new THREE.Vector3(x0, -210, z0),
        new THREE.Vector3(x0 + size, 275, z0 + size),
      ),
      built: false,
      revealProgress: 1,
      children: null,
    };
  }

  private prebuildInitialMacroGrid(node: TerrainQuadNode, targetDepth: number): void {
    if (node.depth === targetDepth) {
      this.buildNodeSync(node, true);
      return;
    }
    const half = node.size * 0.5;
    node.children = [
      this.createNode(node.x0, node.z0, half, node.depth + 1, node.maxDepth),
      this.createNode(node.x0 + half, node.z0, half, node.depth + 1, node.maxDepth),
      this.createNode(node.x0, node.z0 + half, half, node.depth + 1, node.maxDepth),
      this.createNode(node.x0 + half, node.z0 + half, half, node.depth + 1, node.maxDepth),
    ];
    for (let i = 0; i < 4; i++) {
      this.prebuildInitialMacroGrid(node.children[i], targetDepth);
    }
  }

  private buildNodeSync(node: TerrainQuadNode, instantReveal = true): void {
    if (node.built) return;
    const useTransition = !instantReveal && this.concealmentDurationMs > 1;
    node.revealProgress = useTransition ? 0.05 : 1;
    const targetMat = useTransition
      ? this.terrainMatHandle.transitionMaterial
      : this.terrainMatHandle.material;

    const built = buildTileGeometries(
      node.x0,
      node.z0,
      node.size,
      this.world,
      targetMat,
      this.oceanMatHandle,
    );
    node.terrainMesh = built.terrainMesh;
    node.terrainMesh.userData.revealProgress = node.revealProgress;
    node.oceanMesh = built.oceanMesh;
    node.minY = built.minY;
    node.maxY = built.maxY;
    node.boundingBox.min.set(node.x0, Math.min(built.minY - 12, SEA_LEVEL - 1), node.z0);
    node.boundingBox.max.set(
      node.x0 + node.size,
      Math.max(built.maxY + 2, SEA_LEVEL + 1),
      node.z0 + node.size,
    );
    node.terrainMesh.visible = false;
    this.rootGroup.add(node.terrainMesh);
    if (node.oceanMesh) {
      node.oceanMesh.visible = false;
      this.rootGroup.add(node.oceanMesh);
    }
    this.pendingKeySet.delete(node.key);
    node.built = true;
  }

  /**
   * Synchronously refines the Quadtree down to finest 16m leaves within `radiusMeters` of `(worldX, worldZ)`
   * so third-person character exploration renders crisp 16x16x16 voxel chunks immediately without LOD delay.
   */
  public refineAroundSync(worldX: number, worldZ: number, radiusMeters = 44): void {
    const minX = worldX - radiusMeters;
    const maxX = worldX + radiusMeters;
    const minZ = worldZ - radiusMeters;
    const maxZ = worldZ + radiusMeters;

    const overlaps = (n: TerrainQuadNode): boolean =>
      n.x0 + n.size >= minX && n.x0 <= maxX && n.z0 + n.size >= minZ && n.z0 <= maxZ;

    const refineNode = (node: TerrainQuadNode): void => {
      if (node.depth >= 3 && !node.built) {
        this.buildNodeSync(node);
      }
      if (node.depth >= node.maxDepth || !overlaps(node)) {
        return;
      }
      if (!node.children) {
        const half = node.size * 0.5;
        node.children = [
          this.createNode(node.x0, node.z0, half, node.depth + 1, node.maxDepth),
          this.createNode(node.x0 + half, node.z0, half, node.depth + 1, node.maxDepth),
          this.createNode(node.x0, node.z0 + half, half, node.depth + 1, node.maxDepth),
          this.createNode(node.x0 + half, node.z0 + half, half, node.depth + 1, node.maxDepth),
        ];
      }
      for (let i = 0; i < 4; i++) {
        const ch = node.children[i];
        if (ch.depth >= 3 && !ch.built) {
          this.buildNodeSync(ch);
        }
        if (overlaps(ch)) {
          refineNode(ch);
        }
      }
    };

    refineNode(this.rootNode);
  }

  private enqueueNodeBuild(node: TerrainQuadNode): void {
    if (node.built || this.pendingKeySet.has(node.key)) return;
    this.pendingKeySet.add(node.key);
    this.pendingBuildQueue.push(node);
  }

  private disposeNodeMeshes(node: TerrainQuadNode): void {
    if (node.terrainMesh) {
      this.rootGroup.remove(node.terrainMesh);
      node.terrainMesh.geometry.dispose();
      node.terrainMesh = null;
    }
    if (node.oceanMesh) {
      this.rootGroup.remove(node.oceanMesh);
      node.oceanMesh.geometry.dispose();
      node.oceanMesh = null;
    }
    node.built = false;
    if (node.children) {
      for (let i = 0; i < 4; i++) {
        this.disposeNodeMeshes(node.children[i]);
      }
    }
  }

  private hideSubtree(node: TerrainQuadNode): void {
    if (node.terrainMesh) node.terrainMesh.visible = false;
    if (node.oceanMesh) node.oceanMesh.visible = false;
    if (node.children) {
      for (let i = 0; i < 4; i++) {
        this.hideSubtree(node.children[i]);
      }
    }
  }

  /**
   * Updates quadtree LOD refinement, budgets progressive tile builds, applies frustum culling,
   * and coordinates seamless handoff to 16x16x16 voxel chunks at close range.
   */
  public update(
    camera: THREE.Camera,
    frustum: THREE.Frustum,
    isSoftwareGl: boolean,
    splitAnchor: { x: number; y: number; z: number } | null = null,
    motionHint: TerrainMotionHint | null = null,
    lodDistanceScale = 1,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    this._tmpCamVec.copy(camera.position);
    if (splitAnchor) {
      this._tmpAnchorVec.set(splitAnchor.x, splitAnchor.y, splitAnchor.z);
    }
    this.chunkStreamer.hideAllChunkGroups();

    let dirX = 0;
    let dirZ = 0;
    if (motionHint) {
      const speed = Math.hypot(motionHint.vx, motionHint.vz);
      const fLen = Math.hypot(motionHint.fwdX, motionHint.fwdZ);
      const nfX = fLen > 1e-4 ? motionHint.fwdX / fLen : 0;
      const nfZ = fLen > 1e-4 ? motionHint.fwdZ / fLen : 0;
      if (speed > 0.35) {
        dirX = (motionHint.vx / speed) * 0.65 + nfX * 0.35;
        dirZ = (motionHint.vz / speed) * 0.65 + nfZ * 0.35;
        const dLen = Math.hypot(dirX, dirZ);
        if (dLen > 1e-4) {
          dirX /= dLen;
          dirZ /= dLen;
        }
      } else if (fLen > 1e-4) {
        dirX = nfX;
        dirZ = nfZ;
      }
    }

    // 1. Process budgeted tile build queue (nearest & forward of movement/view first)
    const queueRef = splitAnchor ? this._tmpAnchorVec : this._tmpCamVec;
    let tileBuildMs = 0;
    if (this.pendingBuildQueue.length > 0) {
      if (this.pendingBuildQueue.length > 1) {
        this.pendingBuildQueue.sort((a, b) => {
          const ax = a.x0 + a.size * 0.5 - queueRef.x;
          const az = a.z0 + a.size * 0.5 - queueRef.z;
          const bx = b.x0 + b.size * 0.5 - queueRef.x;
          const bz = b.z0 + b.size * 0.5 - queueRef.z;
          const aDistSq = ax * ax + az * az;
          const bDistSq = bx * bx + bz * bz;
          if (dirX === 0 && dirZ === 0) return aDistSq - bDistSq;
          const aDist = Math.sqrt(aDistSq);
          const bDist = Math.sqrt(bDistSq);
          const aDot = aDist > 2 ? (ax * dirX + az * dirZ) / aDist : 0;
          const bDot = bDist > 2 ? (bx * dirX + bz * dirZ) / bDist : 0;
          const aScore = aDistSq * (1 - Math.max(-0.15, aDot) * 0.38);
          const bScore = bDistSq * (1 - Math.max(-0.15, bDot) * 0.38);
          return aScore - bScore;
        });
      }

      const startMs = performance.now();
      const maxTiles = splitAnchor ? (isSoftwareGl ? 8 : 10) : (isSoftwareGl ? 4 : 6);
      const budgetMs = splitAnchor ? (isSoftwareGl ? 7.0 : 8.5) : (isSoftwareGl ? 4.5 : 6.5);
      let built = 0;
      while (this.pendingBuildQueue.length > 0 && built < maxTiles) {
        if (built > 0 && performance.now() - startMs > budgetMs) break;
        const n = this.pendingBuildQueue.shift()!;
        this.pendingKeySet.delete(n.key);
        if (!n.built) {
          this.buildNodeSync(n, this.concealmentDurationMs <= 1);
          built++;
        }
      }
      tileBuildMs = performance.now() - startMs;
    }

    const nowMs = performance.now();
    const dtMs = this.lastRevealClockMs > 0 ? Math.min(80, Math.max(8, nowMs - this.lastRevealClockMs)) : 16.6;
    this.lastRevealClockMs = nowMs;
    const revealStep = this.concealmentDurationMs > 1 ? dtMs / this.concealmentDurationMs : 1;

    // 2. Traverse Quadtree & update visibility with atomic parent->child swap
    let activeLeafNodes = 0;
    let renderedTerrain = 0;
    let renderedOcean = 0;
    let frustumCulled = 0;
    let occlusionCulled = 0;

    const visit = (node: TerrainQuadNode) => {
      // Levels 0..2 are purely structural branch nodes pointing to the synchronously prebuilt depth-3 macro grid
      const minDepth = 3;
      if (node.depth < minDepth && node.children) {
        for (let i = 0; i < 4; i++) {
          visit(node.children[i]);
        }
        return;
      }

      const center = this._tmpBoxCenter.set(
        node.x0 + node.size * 0.5,
        (node.minY + node.maxY) * 0.5,
        node.z0 + node.size * 0.5,
      );
      const distToCam = this._tmpCamVec.distanceTo(center);
      const anchorHorizDist = splitAnchor
        ? Math.hypot(this._tmpAnchorVec.x - center.x, this._tmpAnchorVec.z - center.z)
        : Infinity;
      const distToFocus = splitAnchor ? Math.min(distToCam, anchorHorizDist) : distToCam;
      const splitDist = node.size * (splitAnchor ? 2.35 : 2.12) * lodDistanceScale;

      const wantsSplit = node.depth < node.maxDepth && distToFocus < splitDist;

      if (wantsSplit) {
        if (!node.children) {
          const half = node.size * 0.5;
          node.children = [
            this.createNode(node.x0, node.z0, half, node.depth + 1, node.maxDepth),
            this.createNode(node.x0 + half, node.z0, half, node.depth + 1, node.maxDepth),
            this.createNode(node.x0, node.z0 + half, half, node.depth + 1, node.maxDepth),
            this.createNode(node.x0 + half, node.z0 + half, half, node.depth + 1, node.maxDepth),
          ];
        }

        // Only swap to children when ALL 4 children are built (guarantees ZERO holes!)
        let allChildrenBuilt = true;
        for (let i = 0; i < 4; i++) {
          const ch = node.children[i];
          if (!ch.built) {
            allChildrenBuilt = false;
            this.enqueueNodeBuild(ch);
          }
        }

        if (allChildrenBuilt) {
          if (node.terrainMesh) node.terrainMesh.visible = false;
          if (node.oceanMesh) node.oceanMesh.visible = false;
          for (let i = 0; i < 4; i++) {
            visit(node.children[i]);
          }
          return;
        }
      } else if (node.children && node.depth >= minDepth && distToFocus > node.size * 2.9 * lodDistanceScale) {
        // Collapse distant deep children with hysteresis margin to prevent LOD thrashing
        for (let i = 0; i < 4; i++) {
          this.disposeNodeMeshes(node.children[i]);
        }
        node.children = null;
      }

      // Render this node as an active leaf
      if (!node.built) {
        this.enqueueNodeBuild(node);
        return;
      }
      // Advance localized Bayer reveal on newly split non-sync tiles, swapping to steady material on finish
      if (node.terrainMesh && node.revealProgress < 1) {
        node.revealProgress = Math.min(1, node.revealProgress + revealStep);
        node.terrainMesh.userData.revealProgress = node.revealProgress;
        if (node.revealProgress >= 1) {
          node.terrainMesh.material = this.terrainMatHandle.material;
        }
      }

      // Only hide parent tile once all 4 children exist AND have substantially revealed
      if (node.children) {
        for (let i = 0; i < 4; i++) {
          this.hideSubtree(node.children[i]);
        }
      }

      activeLeafNodes++;
      const nodeVis = visibility
        ? visibility.testBoxVisibility(
            node.boundingBox.min.x,
            node.boundingBox.min.y,
            node.boundingBox.min.z,
            node.boundingBox.max.x,
            node.boundingBox.max.y,
            node.boundingBox.max.z,
            frustum,
            2.0,
            24,
          )
        : frustum.intersectsBox(node.boundingBox)
          ? 'visible'
          : 'frustum';

      // Atomic 1:1 handoff at finest tile (16m): swap smooth tile for its matching 16x16x16 voxel chunk cleanly
      const coveredByVoxels =
        node.depth === node.maxDepth &&
        this.chunkStreamer.isRegionFullyLoaded(node.x0, node.z0, node.size);

      const cx = coveredByVoxels ? Math.floor(node.x0 / 16) : 0;
      const cz = coveredByVoxels ? Math.floor(node.z0 / 16) : 0;
      const loadedChunk = coveredByVoxels ? this.chunkStreamer.getLoadedChunk(cx, cz) : undefined;
      const chunkVis = loadedChunk
        ? visibility
          ? visibility.testBoxVisibility(
              loadedChunk.columnBox.min.x,
              loadedChunk.columnBox.min.y,
              loadedChunk.columnBox.min.z,
              loadedChunk.columnBox.max.x,
              loadedChunk.columnBox.max.y,
              loadedChunk.columnBox.max.z,
              frustum,
              1.5,
              18,
            )
          : frustum.intersectsBox(loadedChunk.columnBox)
            ? 'visible'
            : 'frustum'
        : 'frustum';

      if (nodeVis !== 'visible' && chunkVis !== 'visible') {
        if (nodeVis === 'occluded' || chunkVis === 'occluded') {
          occlusionCulled++;
        } else {
          frustumCulled++;
        }
        if (node.terrainMesh) node.terrainMesh.visible = false;
        if (node.oceanMesh) node.oceanMesh.visible = false;
        return;
      }

      if (coveredByVoxels && chunkVis === 'visible') {
        this.chunkStreamer.setChunkGroupVisible(cx, cz, true);
      }

      if (nodeVis !== 'visible') {
        if (nodeVis === 'occluded') occlusionCulled++;
        else frustumCulled++;
        if (node.terrainMesh) node.terrainMesh.visible = false;
        if (node.oceanMesh) node.oceanMesh.visible = false;
        return;
      }

      const settledByVoxels =
        coveredByVoxels &&
        this.chunkStreamer.isRegionTransitionSettled(node.x0, node.z0, node.size);

      if (node.terrainMesh) {
        node.terrainMesh.visible = !settledByVoxels;
        if (!settledByVoxels) renderedTerrain++;
      }
      if (node.oceanMesh) {
        node.oceanMesh.visible = true;
        renderedOcean++;
      }
    };

    visit(this.rootNode);
    this.chunkStreamer.revealUndergroundChunksInFrustum(frustum, this._tmpCamVec.y, visibility);

    this.stats.activeLeafNodes = activeLeafNodes;
    this.stats.renderedTerrainMeshes = renderedTerrain;
    this.stats.renderedOceanMeshes = renderedOcean;
    this.stats.frustumCulledNodes = frustumCulled;
    this.stats.occlusionCulledNodes = occlusionCulled;
    this.stats.pendingTileBuilds = this.pendingBuildQueue.length;
    this.stats.lastBuildMs = Number(tileBuildMs.toFixed(2));
    if (visibility) {
      visibility.metrics.quadNodesFrustumCulled = frustumCulled;
      visibility.metrics.quadNodesOcclusionCulled = occlusionCulled;
    }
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

  public getMaterials(): THREE.MeshStandardMaterial[] {
    return [...this.terrainMatHandle.getMaterials(), this.horizonSeabedMat];
  }

  public dispose(): void {
    this.pendingBuildQueue.length = 0;
    this.pendingKeySet.clear();
    this.disposeNodeMeshes(this.rootNode);
    this.terrainMatHandle.dispose();
    for (const m of this.horizonMeshes) {
      m.geometry.dispose();
    }
    this.horizonMeshes.length = 0;
    this.horizonSeabedMat.dispose();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
