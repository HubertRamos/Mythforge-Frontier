import { MIN_WORLD_Y, VoxelMaterialId } from '../world/worldConfig';

export interface VoxelIntegrityQuery {
  isSolidVoxel(ix: number, iy: number, iz: number): boolean;
  getVoxelMaterialAt?(ix: number, iy: number, iz: number): VoxelMaterialId;
}

export interface TerrainEditableVoxelAccess extends VoxelIntegrityQuery {
  excavateVoxelAt(
    ix: number,
    iy: number,
    iz: number,
  ): { modified: boolean; previousMaterial: VoxelMaterialId; flooded?: boolean };
}

export type TerrainSupportClass =
  | 'solid_bedrock'
  | 'cavern_ceiling'
  | 'natural_pillar'
  | 'tunnel_arch'
  | 'unstable_overhang'
  | 'thin_shell';

export interface TerrainIntegrityReport {
  ix: number;
  iy: number;
  iz: number;
  supportClass: TerrainSupportClass;
  roofThickness: number;
  floorThickness: number;
  lateralNeighbors: number;
  verticalSupportCount: number;
  stabilityScore: number;
  riskWarning: string | null;
}

export interface CleanedSliverRecord {
  ix: number;
  iy: number;
  iz: number;
  previousMaterial: VoxelMaterialId;
}

const CARDINAL_4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBORS_6: readonly [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Measures continuous solid thickness upward (for cavern roofs & arches)
 * and downward (for floor slab thickness & pillar support).
 */
export function measureColumnThickness(
  ix: number,
  iy: number,
  iz: number,
  query: VoxelIntegrityQuery,
  maxScan = 10,
): { upwardSolid: number; downwardSolid: number; hasAirBelow: boolean; hasAirAbove: boolean } {
  let upwardSolid = 0;
  let hasAirAbove = false;
  for (let dy = 1; dy <= maxScan; dy++) {
    if (query.isSolidVoxel(ix, iy + dy, iz)) {
      upwardSolid++;
    } else {
      hasAirAbove = true;
      break;
    }
  }

  let downwardSolid = 0;
  let hasAirBelow = false;
  for (let dy = 1; dy <= maxScan; dy++) {
    if (iy - dy <= MIN_WORLD_Y) {
      downwardSolid += maxScan - dy;
      break;
    }
    if (query.isSolidVoxel(ix, iy - dy, iz)) {
      downwardSolid++;
    } else {
      hasAirBelow = true;
      break;
    }
  }

  return { upwardSolid, downwardSolid, hasAirBelow, hasAirAbove };
}

/**
 * Evaluates geological & structural integrity around an edited/mined voxel `(ix, iy, iz)`.
 * Prepares the foundation for cavern roofs, natural pillars, tunnel arches, thin overhangs,
 * and future structural collapse gameplay without arbitrary building bans.
 */
export function analyzeTerrainIntegrityAt(
  ix: number,
  iy: number,
  iz: number,
  query: VoxelIntegrityQuery,
): TerrainIntegrityReport {
  if (iy <= MIN_WORLD_Y + 2) {
    return {
      ix,
      iy,
      iz,
      supportClass: 'solid_bedrock',
      roofThickness: 10,
      floorThickness: 10,
      lateralNeighbors: 4,
      verticalSupportCount: 2,
      stabilityScore: 1,
      riskWarning: null,
    };
  }

  let lateralNeighbors = 0;
  for (let i = 0; i < CARDINAL_4.length; i++) {
    const [dx, dz] = CARDINAL_4[i];
    if (query.isSolidVoxel(ix + dx, iy, iz + dz)) {
      lateralNeighbors++;
    }
  }

  const aboveSolid = query.isSolidVoxel(ix, iy + 1, iz);
  const belowSolid = query.isSolidVoxel(ix, iy - 1, iz);
  const verticalSupportCount = (aboveSolid ? 1 : 0) + (belowSolid ? 1 : 0);

  // Measure roof above if player is standing/mining inside an excavated cavity
  let probeY = iy;
  if (!query.isSolidVoxel(ix, iy, iz)) {
    for (let dy = 1; dy <= 8; dy++) {
      if (query.isSolidVoxel(ix, iy + dy, iz)) {
        probeY = iy + dy;
        break;
      }
    }
  }

  let roofLateralNeighbors = lateralNeighbors;
  if (probeY !== iy) {
    roofLateralNeighbors = 0;
    for (let i = 0; i < CARDINAL_4.length; i++) {
      const [dx, dz] = CARDINAL_4[i];
      if (query.isSolidVoxel(ix + dx, probeY, iz + dz)) {
        roofLateralNeighbors++;
      }
    }
  }

  const thickness = measureColumnThickness(ix, probeY, iz, query, 8);
  const roofThickness = thickness.upwardSolid + (query.isSolidVoxel(ix, probeY, iz) ? 1 : 0);
  const floorThickness = measureColumnThickness(ix, iy, iz, query, 8).downwardSolid;

  let supportClass: TerrainSupportClass = 'solid_bedrock';
  let stabilityScore = 1.0;
  let riskWarning: string | null = null;

  if (belowSolid && aboveSolid && lateralNeighbors <= 1) {
    supportClass = 'natural_pillar';
    stabilityScore = lateralNeighbors === 0 ? 0.58 : 0.72;
  } else if (thickness.hasAirBelow && query.isSolidVoxel(ix, probeY, iz)) {
    if (roofThickness <= 1 && roofLateralNeighbors <= 2) {
      supportClass = 'thin_shell';
      stabilityScore = 0.25;
      riskWarning = 'Teto fino detectado: escavação adicional pode fragilizar a abóbada.';
    } else if (roofLateralNeighbors <= 1) {
      supportClass = 'unstable_overhang';
      stabilityScore = 0.34;
      riskWarning = 'Saliência rochosa instável sem apoio lateral completo.';
    } else if (roofLateralNeighbors === 2) {
      supportClass = 'tunnel_arch';
      stabilityScore = 0.76;
    } else {
      supportClass = 'cavern_ceiling';
      stabilityScore = Math.min(1, 0.55 + roofThickness * 0.09);
    }
  } else if (lateralNeighbors <= 1 && !belowSolid) {
    supportClass = 'unstable_overhang';
    stabilityScore = 0.3;
    riskWarning = 'Apoio estrutural reduzido neste ponto.';
  } else if (floorThickness <= 1 && thickness.hasAirBelow) {
    supportClass = 'thin_shell';
    stabilityScore = 0.35;
    riskWarning = 'Piso fino sobre cavidade inferior.';
  } else {
    supportClass = 'solid_bedrock';
    stabilityScore = Math.min(1, 0.7 + lateralNeighbors * 0.075);
  }

  return {
    ix,
    iy,
    iz,
    supportClass,
    roofThickness,
    floorThickness,
    lateralNeighbors,
    verticalSupportCount,
    stabilityScore,
    riskWarning,
  };
}

/**
 * Cleans up tiny 1–2 voxel detached floating islands/slivers left behind after digging or blasts,
 * while preserving genuine natural arches, cavern roofs, pillars, and connected overhangs.
 */
export function cleanupIsolatedTerrainSlivers(
  centerIx: number,
  centerIy: number,
  centerIz: number,
  radius: number,
  terrain: TerrainEditableVoxelAccess,
  maxClusterSize = 2,
): CleanedSliverRecord[] {
  const cleaned: CleanedSliverRecord[] = [];
  const safeAnchored = new Set<string>();
  const r = Math.max(1, Math.min(5, Math.ceil(radius)));

  const coordKey = (x: number, y: number, z: number) => `${x},${y},${z}`;

  for (let dy = -r; dy <= r; dy++) {
    const iy = centerIy + dy;
    if (iy <= MIN_WORLD_Y + 2) continue;
    for (let dz = -r; dz <= r; dz++) {
      const iz = centerIz + dz;
      for (let dx = -r; dx <= r; dx++) {
        const ix = centerIx + dx;
        const startKey = coordKey(ix, iy, iz);
        if (safeAnchored.has(startKey)) continue;
        if (!terrain.isSolidVoxel(ix, iy, iz)) continue;

        // Per-candidate bounded BFS (up to maxClusterSize + 1) with isolated visited set
        const queue: Array<[number, number, number]> = [[ix, iy, iz]];
        const cluster: Array<[number, number, number]> = [];
        const probeVisited = new Set<string>([startKey]);
        let anchored = false;

        while (queue.length > 0 && cluster.length <= maxClusterSize) {
          const [cx, cy, cz] = queue.shift()!;
          cluster.push([cx, cy, cz]);
          if (cy <= MIN_WORLD_Y + 2) {
            anchored = true;
            break;
          }

          for (let n = 0; n < NEIGHBORS_6.length; n++) {
            const [nx, ny, nz] = NEIGHBORS_6[n];
            const tx = cx + nx;
            const ty = cy + ny;
            const tz = cz + nz;
            if (!terrain.isSolidVoxel(tx, ty, tz)) continue;
            const nKey = coordKey(tx, ty, tz);
            if (safeAnchored.has(nKey)) {
              anchored = true;
              break;
            }
            if (!probeVisited.has(nKey)) {
              if (cluster.length + queue.length >= maxClusterSize) {
                anchored = true;
                break;
              }
              probeVisited.add(nKey);
              queue.push([tx, ty, tz]);
            }
          }
          if (anchored) break;
        }

        if (anchored) {
          safeAnchored.add(startKey);
        } else if (cluster.length > 0 && cluster.length <= maxClusterSize) {
          for (let c = 0; c < cluster.length; c++) {
            const [sx, sy, sz] = cluster[c];
            const res = terrain.excavateVoxelAt(sx, sy, sz);
            if (res.modified && res.previousMaterial > 1) {
              cleaned.push({
                ix: sx,
                iy: sy,
                iz: sz,
                previousMaterial: res.previousMaterial,
              });
            }
          }
        }
      }
    }
  }

  return cleaned;
}
