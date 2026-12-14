import { fbm2D, gradientNoise2D } from '../world/prng';
import { DEFAULT_WORLD_SEED, SEA_LEVEL, VoxelMaterialId, WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import { evaluateGeographicSite, GeographicSiteEvaluation } from './civilizationGeography';
import { PEDRALVA_DEFAULT_ANCHOR } from './burghRoadNetwork';

export type BurghStreetTier = 'primary' | 'secondary' | 'alley';

export interface BurghRoadPolylineDef {
  id: string;
  tier: BurghStreetTier;
  halfWidth: number;
  waypoints: ReadonlyArray<{ dx: number; dz: number }>;
  lanternStride: number;
  excludeRadius: number;
}

export interface BurghPavedPocketDef {
  id: string;
  tier: BurghStreetTier;
  dx: number;
  dz: number;
  rx: number;
  rz: number;
  yaw: number;
  /** Optional smooth target offset relative to raw center elevation to keep thresholds flush */
  maxGradeDelta?: number;
  /** Optional subtle elevation bias (in meters) to align doorway apron step with house foundation */
  targetBias?: number;
}

interface BuiltSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  lenSq: number;
  y0: number;
  y1: number;
  halfWidth: number;
  tier: BurghStreetTier;
}

interface BuiltPocket {
  id: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  cos: number;
  sin: number;
  targetY: number;
  tier: BurghStreetTier;
}

export interface BurghRoadNetworkData {
  anchorX: number;
  anchorZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  segments: BuiltSegment[];
  pockets: BuiltPocket[];
}

export interface BurghTerrainPavingSample {
  /** Gently smoothed surface elevation aligned with walkable stone street / threshold grade */
  gradedElev: number;
  /** Voxel surface primary material (13 = Voronoi stone cobble, 4 = loam edge, etc.) */
  primaryMaterial: VoxelMaterialId;
  secondaryMaterial: VoxelMaterialId;
  blend: number;
  wetness: number;
  tintRgb: [number, number, number];
  /** True inside paved carriageway or plaza/apron (false on soft earth/grass verge skirt) */
  isPavedStone: boolean;
  tier: BurghStreetTier;
}

const BURGH_ANCHOR_CACHE = new WeakMap<WorldGeographicModel, { x: number; z: number }>();
const BURGH_NETWORK_CACHE = new WeakMap<WorldGeographicModel, BurghRoadNetworkData>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampCoord(v: number): number {
  return clamp(v, -WORLD_HALF_SIZE + 28, WORLD_HALF_SIZE - 28);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure geographic burgh anchor lookup matching `generateWorldCivilizations`
 * without calling `world.getCivilizations()` (zero circular recursion during chunk/LOD terrain generation).
 */
export function resolvePrimaryBurghAnchor(world: WorldGeographicModel): { x: number; z: number } {
  const cached = BURGH_ANCHOR_CACHE.get(world);
  if (cached) return cached;

  const seed = world.getSeed();
  let result: { x: number; z: number };

  if (seed === DEFAULT_WORLD_SEED) {
    result = { x: PEDRALVA_DEFAULT_ANCHOR.x, z: PEDRALVA_DEFAULT_ANCHOR.z };
  } else {
    const continents = world.getContinents();
    const hydro = world.getHydrology();
    const candidates: Array<{ site: GeographicSiteEvaluation; score: number }> = [];

    for (let ci = 0; ci < continents.length; ci++) {
      const cont = continents[ci];
      const probePoints: Array<{ x: number; z: number }> = [];

      for (const river of hydro.rivers) {
        if (river.continentIndex !== ci || river.segments.length === 0) continue;
        const mid = river.segments[Math.floor(river.segments.length * 0.55)];
        const end = river.segments[river.segments.length - 1];
        probePoints.push({ x: mid.x0 + 36, z: mid.z0 + 36 });
        probePoints.push({ x: end.x1 - 44, z: end.z1 + 38 });
      }
      for (const lake of hydro.lakes) {
        if (lake.continentIndex !== ci) continue;
        probePoints.push({
          x: lake.centerX + lake.radiusX + 48,
          z: lake.centerZ + 22,
        });
      }
      for (let r = 130; r <= cont.boundingRadius * 0.85; r += 220) {
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2 + ci * 0.43;
          probePoints.push({
            x: clamp(cont.centerX + Math.cos(ang) * r, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32),
            z: clamp(cont.centerZ + Math.sin(ang) * r, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32),
          });
        }
      }

      for (let p = 0; p < probePoints.length; p++) {
        const pt = probePoints[p];
        const site = evaluateGeographicSite(world, pt.x, pt.z);
        if (site.geo.isOcean || site.water.hasWater || site.livabilityScore < 0.34) continue;
        if (site.geo.elevation < SEA_LEVEL + 2.5 || site.geo.elevation > 76) continue;

        const scenicBonus =
          (site.freshWaterDistance <= 140 ? 0.14 : 0) +
          (site.coastDistance <= 180 ? 0.16 : 0) +
          (site.geo.landform === 'plateau' || site.geo.landform === 'valley' ? 0.12 : 0);
        candidates.push({
          site,
          score: site.livabilityScore * 0.65 + site.defensibilityScore * 0.35 + scenicBonus,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const chosen = candidates[0]?.site ?? evaluateGeographicSite(world, world.findCharacterSpawnPoint().x, world.findCharacterSpawnPoint().z);
    result = {
      x: round2(clampCoord(chosen.x)),
      z: round2(clampCoord(chosen.z)),
    };
  }

  BURGH_ANCHOR_CACHE.set(world, result);
  return result;
}

/**
 * Single source of truth for Burgo de Pedralva's 3-tier street hierarchy:
 * - Primary spine (~4.5m wide): arrival road through Porta Sul, trading spine, Paço climb
 * - Secondary streets (~3.2m wide): Old Core loop, Eastern & Northern craft loops, Residential quarters & Arrabalde spurs
 * - Alleys (~2.2m wide): irregular pedestrian vielas linking every house entrance directly to paved streets
 */
export const BURGH_STREET_DEFS: readonly BurghRoadPolylineDef[] = [
  // === PRIMARY STREETS ===
  {
    id: 'arr_south',
    tier: 'primary',
    halfWidth: 2.35,
    lanternStride: 5,
    excludeRadius: 4.6,
    waypoints: [
      { dx: 12, dz: 128 },
      { dx: 7, dz: 108 },
      { dx: 3, dz: 88 },
      { dx: 0, dz: 72 },
      { dx: 0, dz: 60 }, // Porta Sul
      { dx: 0, dz: 50 },
      { dx: -2, dz: 44 }, // Gate Courtyard
    ],
  },
  {
    id: 'merc_spine',
    tier: 'primary',
    halfWidth: 2.25,
    lanternStride: 4,
    excludeRadius: 3.9,
    waypoints: [
      { dx: -2, dz: 44 },
      { dx: 4, dz: 34 },
      { dx: 12, dz: 24 }, // Largo da Balança
      { dx: 11, dz: 10 },
      { dx: 6, dz: -6 }, // Pátio dos Mercadores
      { dx: 8, dz: -22 },
      { dx: 7, dz: -36 },
      { dx: 4, dz: -46 }, // Miradouro Norte
    ],
  },
  {
    id: 'civic_climb',
    tier: 'primary',
    halfWidth: 2.1,
    lanternStride: 3,
    excludeRadius: 3.0,
    waypoints: [
      { dx: 6, dz: -6 },
      { dx: -4, dz: -12 },
      { dx: -12, dz: -18 },
      { dx: -17.6, dz: -21.6 }, // Paço do Burgo ceremonial stair base
    ],
  },

  // === SECONDARY STREETS ===
  {
    id: 'old_core_lane',
    tier: 'secondary',
    halfWidth: 1.65,
    lanternStride: 4,
    excludeRadius: 2.8,
    waypoints: [
      { dx: -2, dz: 44 },
      { dx: -12, dz: 36 },
      { dx: -21, dz: 24 },
      { dx: -25.5, dz: 12 },
      { dx: -27, dz: 0 },
      { dx: -24, dz: -12 },
      { dx: -17.6, dz: -18 },
      { dx: -12, dz: -18 }, // Loops cleanly into civic_climb (no dead end)
    ],
  },
  {
    id: 'craft_east',
    tier: 'secondary',
    halfWidth: 1.65,
    lanternStride: 4,
    excludeRadius: 2.8,
    waypoints: [
      { dx: 12, dz: 24 },
      { dx: 24, dz: 16 },
      { dx: 28, dz: 4 },
      { dx: 34, dz: -5 },
      { dx: 46, dz: -6 }, // Postigo Leste
      { dx: 59, dz: -8 },
      { dx: 71, dz: -10 },
    ],
  },
  {
    id: 'craft_north_loop',
    tier: 'secondary',
    halfWidth: 1.55,
    lanternStride: 4,
    excludeRadius: 2.7,
    waypoints: [
      { dx: 28, dz: 4 },
      { dx: 28.5, dz: -8 },
      { dx: 29, dz: -18 }, // Carpintaria yard
      { dx: 23.5, dz: -28.5 }, // Celeiro stair foot
      { dx: 16.5, dz: -32 }, // Casa 6 & Casa 11 access
      { dx: 7, dz: -36 }, // Closes loop back into merc_spine
    ],
  },
  {
    id: 'res_lanes',
    tier: 'secondary',
    halfWidth: 1.55,
    lanternStride: 0,
    excludeRadius: 2.6,
    waypoints: [
      { dx: 4, dz: 34 },
      { dx: -5, dz: 39 }, // Solar dos Alvarenga stair & Casa 8 lane
      { dx: -18, dz: 42 }, // Casa 3 north front
      { dx: -25.5, dz: 38 },
      { dx: -26, dz: 28 },
      { dx: -21, dz: 24 }, // Loops cleanly into old_core_lane (no dead end)
    ],
  },
  {
    id: 'se_potter_lane',
    tier: 'secondary',
    halfWidth: 1.5,
    lanternStride: 0,
    excludeRadius: 2.5,
    waypoints: [
      { dx: 4, dz: 34 },
      { dx: 12.5, dz: 35.5 }, // Casa 8 courtyard
      { dx: 20.5, dz: 36.5 }, // Casa 4 stair
      { dx: 22.5, dz: 32 },
      { dx: 17.5, dz: 27.5 },
      { dx: 12, dz: 24 }, // Loops back to Largo da Balança
    ],
  },
  {
    id: 'arrabalde_spur',
    tier: 'secondary',
    halfWidth: 1.55,
    lanternStride: 0,
    excludeRadius: 2.6,
    waypoints: [
      { dx: 3, dz: 88 },
      { dx: 10, dz: 86.5 },
      { dx: 16.2, dz: 86.8 }, // Casa 7 entrance forecourt
    ],
  },
  {
    id: 'arrabalde_west_spur',
    tier: 'secondary',
    halfWidth: 1.5,
    lanternStride: 0,
    excludeRadius: 2.6,
    waypoints: [
      { dx: 0, dz: 72 },
      { dx: -4.2, dz: 74.6 },
      { dx: -7.8, dz: 76.8 }, // Feeds cleanly into apron_casa12
    ],
  },

  // === ALLEYS / VIELAS ===
  {
    id: 'viela_casa9_oldcore',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.1,
    waypoints: [
      { dx: -21, dz: 24 },
      { dx: -14.5, dz: 24.5 }, // Casa 9 front
      { dx: -7.5, dz: 21.5 },
      { dx: 4.5, dz: 14.5 }, // Empório front -> merc_spine
      { dx: 11, dz: 10 },
    ],
  },
  {
    id: 'viela_casa10_terrace',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.1,
    waypoints: [
      { dx: -27, dz: 0 },
      { dx: -18.5, dz: 1.5 }, // Casa 10 front
      { dx: -8, dz: -1.5 },
      { dx: 6, dz: -6 }, // Pátio dos Mercadores
    ],
  },
  {
    id: 'viela_casa5',
    tier: 'alley',
    halfWidth: 1.25,
    lanternStride: 0,
    excludeRadius: 2.2,
    waypoints: [
      { dx: 8, dz: -22 },
      { dx: 2.5, dz: -28.5 },
      { dx: -1.2, dz: -33.2 }, // Casa 5 stair
      { dx: 7, dz: -36 },
    ],
  },
  {
    id: 'viela_casa11',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.0,
    waypoints: [
      { dx: 23.5, dz: -28.5 },
      { dx: 26.8, dz: -30.5 }, // Casa 11 stair
      { dx: 16.5, dz: -32 },
    ],
  },
  {
    id: 'viela_casa1',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.0,
    waypoints: [
      { dx: -25.5, dz: 12 },
      { dx: -18.5, dz: 11.4 }, // Casa 1 stair
    ],
  },
  {
    id: 'viela_guarda_capela',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.0,
    waypoints: [
      { dx: -21, dz: 24 },
      { dx: -31.5, dz: 24 }, // Guarda Velha east stair
      { dx: -30.5, dz: 14 },
      { dx: -30.0, dz: 4 }, // Capela east stair
      { dx: -27, dz: 0 },
    ],
  },
  {
    id: 'viela_casa3',
    tier: 'alley',
    halfWidth: 1.15,
    lanternStride: 0,
    excludeRadius: 2.0,
    waypoints: [
      { dx: -18, dz: 42 },
      { dx: -21.4, dz: 43.6 }, // Casa 3 north entrance
    ],
  },
  {
    id: 'viela_casa8',
    tier: 'alley',
    halfWidth: 1.25,
    lanternStride: 0,
    excludeRadius: 2.1,
    waypoints: [
      { dx: 12.5, dz: 35.5 },
      { dx: 9.2, dz: 39.2 },
      { dx: 8.9, dz: 42.1 }, // Casa 8 north stair
    ],
  },
  {
    id: 'viela_ferraria_cambista',
    tier: 'alley',
    halfWidth: 1.25,
    lanternStride: 0,
    excludeRadius: 2.2,
    waypoints: [
      { dx: 24, dz: 16 },
      { dx: 27.6, dz: 12.4 }, // Ferraria colonnade
      { dx: 28, dz: 4 },
    ],
  },
  {
    id: 'viela_cambista',
    tier: 'alley',
    halfWidth: 1.25,
    lanternStride: 0,
    excludeRadius: 2.2,
    waypoints: [
      { dx: 6, dz: -6 },
      { dx: 13.8, dz: -5.2 }, // Cambista stair
    ],
  },
  {
    id: 'viela_estalagem',
    tier: 'alley',
    halfWidth: 1.3,
    lanternStride: 0,
    excludeRadius: 2.2,
    waypoints: [
      { dx: 12, dz: 24 },
      { dx: 16.8, dz: 25.2 }, // Estalagem stair
    ],
  },
];

/**
 * Paved trading pockets, entry courtyard, and flush building threshold aprons.
 */
export const BURGH_POCKET_DEFS: readonly BurghPavedPocketDef[] = [
  { id: 'porta_sul_apron', tier: 'primary', dx: 0, dz: 60, rx: 3.3, rz: 4.8, yaw: 0 },
  { id: 'gate_courtyard', tier: 'primary', dx: -1.0, dz: 47.5, rx: 4.8, rz: 5.0, yaw: 0.12 },
  { id: 'pocket_balanca', tier: 'primary', dx: 12.2, dz: 24, rx: 5.4, rz: 4.9, yaw: 0.18 },
  { id: 'pocket_mercadores', tier: 'primary', dx: 6.2, dz: -6, rx: 5.4, rz: 4.8, yaw: -0.22 },
  { id: 'civic_forecourt', tier: 'primary', dx: -17.6, dz: -21.6, rx: 3.4, rz: 3.4, yaw: -1.86 },
  { id: 'east_postern_apron', tier: 'secondary', dx: 46, dz: -6, rx: 3.8, rz: 2.9, yaw: 0 },
  // Building threshold aprons so every doorway & stair rests flush on cobble paving
  { id: 'apron_guarda_velha', tier: 'alley', dx: -31.7, dz: 24.0, rx: 2.1, rz: 2.1, yaw: 0 },
  { id: 'apron_casa1', tier: 'alley', dx: -18.3, dz: 11.4, rx: 2.1, rz: 2.1, yaw: 0 },
  { id: 'apron_casa2', tier: 'secondary', dx: -8.3, dz: 37.5, rx: 2.2, rz: 2.2, yaw: 0 },
  { id: 'apron_casa3', tier: 'alley', dx: -21.6, dz: 43.8, rx: 2.1, rz: 2.1, yaw: 0 },
  { id: 'apron_casa4', tier: 'secondary', dx: 21.3, dz: 36.4, rx: 2.2, rz: 2.2, yaw: 0 },
  { id: 'apron_casa5', tier: 'alley', dx: -1.3, dz: -33.5, rx: 2.4, rz: 2.4, yaw: 0, targetBias: 0.22 },
  { id: 'apron_casa6', tier: 'alley', dx: 15.8, dz: -32, rx: 2.1, rz: 2.1, yaw: 0 },
  { id: 'apron_casa7', tier: 'secondary', dx: 16.4, dz: 86.9, rx: 2.4, rz: 2.4, yaw: 0 },
  { id: 'apron_casa8', tier: 'alley', dx: 8.9, dz: 42.3, rx: 2.3, rz: 2.3, yaw: 0 },
  { id: 'apron_casa9', tier: 'alley', dx: -12.5, dz: 24.7, rx: 2.2, rz: 2.2, yaw: 0 },
  { id: 'apron_casa10', tier: 'alley', dx: -11.4, dz: -1.1, rx: 2.2, rz: 2.2, yaw: 0 },
  { id: 'apron_casa11', tier: 'alley', dx: 27.7, dz: -31.2, rx: 2.2, rz: 2.2, yaw: 0 },
  { id: 'apron_casa12', tier: 'secondary', dx: -10.3, dz: 78.0, rx: 2.4, rz: 2.4, yaw: 0, targetBias: 0.42 },
  { id: 'apron_carpintaria', tier: 'secondary', dx: 31.6, dz: -18.0, rx: 2.4, rz: 2.4, yaw: 0 },
  { id: 'apron_celeiro', tier: 'secondary', dx: 23.0, dz: -28.0, rx: 2.3, rz: 2.3, yaw: 0 },
];

function filletAndDensify(
  waypoints: ReadonlyArray<{ x: number; z: number }>,
  stepMeters = 2.4,
): Array<{ x: number; z: number }> {
  if (waypoints.length < 2) return [...waypoints];
  const smoothed: Array<{ x: number; z: number }> = [waypoints[0]];
  for (let w = 1; w < waypoints.length - 1; w++) {
    const pPrev = waypoints[w - 1];
    const pCurr = waypoints[w];
    const pNext = waypoints[w + 1];
    const d1 = Math.hypot(pCurr.x - pPrev.x, pCurr.z - pPrev.z);
    const d2 = Math.hypot(pNext.x - pCurr.x, pNext.z - pCurr.z);
    const t1 = d1 > 0.5 ? Math.min(0.28, 2.2 / d1) : 0.2;
    const t2 = d2 > 0.5 ? Math.min(0.28, 2.2 / d2) : 0.2;
    smoothed.push({
      x: pCurr.x - (pCurr.x - pPrev.x) * t1,
      z: pCurr.z - (pCurr.z - pPrev.z) * t1,
    });
    smoothed.push({
      x: pCurr.x + (pNext.x - pCurr.x) * t2,
      z: pCurr.z + (pNext.z - pCurr.z) * t2,
    });
  }
  smoothed.push(waypoints[waypoints.length - 1]);

  const out: Array<{ x: number; z: number }> = [];
  for (let w = 0; w < smoothed.length - 1; w++) {
    const a = smoothed[w];
    const b = smoothed[w + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.max(1, Math.round(segLen / stepMeters));
    for (let k = w === 0 ? 0 : 1; k <= count; k++) {
      const t = k / count;
      out.push({
        x: clampCoord(a.x + (b.x - a.x) * t),
        z: clampCoord(a.z + (b.z - a.z) * t),
      });
    }
  }
  return out;
}

/**
 * Builds and caches the burgh's smoothed road grading network for this `WorldGeographicModel`.
 * Uses ONLY raw geographic elevation (`world.getElevationAt`) to prevent any circular dependency.
 */
export function getBurghRoadNetwork(world: WorldGeographicModel): BurghRoadNetworkData {
  const cached = BURGH_NETWORK_CACHE.get(world);
  if (cached) return cached;

  const anchor = resolvePrimaryBurghAnchor(world);
  const ax = anchor.x;
  const az = anchor.z;

  const segments: BuiltSegment[] = [];
  const pockets: BuiltPocket[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const expandBounds = (x: number, z: number, pad: number) => {
    if (x - pad < minX) minX = x - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (z - pad < minZ) minZ = z - pad;
    if (z + pad > maxZ) maxZ = z + pad;
  };

  for (const def of BURGH_STREET_DEFS) {
    const worldWaypoints = def.waypoints.map((w) => ({
      x: clampCoord(ax + w.dx),
      z: clampCoord(az + w.dz),
    }));
    const pts = filletAndDensify(worldWaypoints, 2.5);
    if (pts.length < 2) continue;

    const rawY = pts.map((p) => world.getElevationAt(p.x, p.z));
    const smoothY = [...rawY];
    // Gentle moving-average + slope clamp so street stays natural without jagged steps
    for (let pass = 0; pass < 4; pass++) {
      const next = [...smoothY];
      for (let i = 1; i < smoothY.length - 1; i++) {
        const avg = (smoothY[i - 1] + smoothY[i] * 2 + smoothY[i + 1]) * 0.25;
        // Never deviate more than +-0.85m from raw terrain to avoid scars
        next[i] = clamp(avg, rawY[i] - 0.85, rawY[i] + 0.85);
      }
      for (let i = 0; i < smoothY.length; i++) smoothY[i] = next[i];
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      segments.push({
        x0: p0.x,
        z0: p0.z,
        x1: p1.x,
        z1: p1.z,
        lenSq,
        y0: smoothY[i],
        y1: smoothY[i + 1],
        halfWidth: def.halfWidth,
        tier: def.tier,
      });
      const margin = def.halfWidth + 3.4;
      expandBounds(p0.x, p0.z, margin);
      expandBounds(p1.x, p1.z, margin);
    }
  }

  for (const pDef of BURGH_POCKET_DEFS) {
    const cx = clampCoord(ax + pDef.dx);
    const cz = clampCoord(az + pDef.dz);
    const cRaw = world.getElevationAt(cx, cz);
    // Average 5 local points gently so pocket plazas & aprons level out micro-bumps
    const avgRaw =
      (cRaw * 2 +
        world.getElevationAt(cx - 1.5, cz) +
        world.getElevationAt(cx + 1.5, cz) +
        world.getElevationAt(cx, cz - 1.5) +
        world.getElevationAt(cx, cz + 1.5)) /
      6;
    const maxD = pDef.maxGradeDelta ?? 0.65;
    const targetY = clamp(avgRaw + (pDef.targetBias ?? 0), cRaw - maxD, cRaw + maxD);
    pockets.push({
      id: pDef.id,
      cx,
      cz,
      rx: pDef.rx,
      rz: pDef.rz,
      cos: Math.cos(pDef.yaw),
      sin: Math.sin(pDef.yaw),
      targetY,
      tier: pDef.tier,
    });
    expandBounds(cx, cz, Math.max(pDef.rx, pDef.rz) + 3.4);
  }

  const data: BurghRoadNetworkData = {
    anchorX: ax,
    anchorZ: az,
    minX,
    maxX,
    minZ,
    maxZ,
    segments,
    pockets,
  };
  BURGH_NETWORK_CACHE.set(world, data);
  return data;
}

const VERGE_FEATHER_METERS = 2.6;

/**
 * Evaluates burgh stone street paving and gentle terrain grading at world `(wx, wz)`.
 * Returns `null` immediately in O(1) for the 99.9% of world coordinates outside the burgh road envelope.
 */
export function evaluateBurghTerrainPavingAt(
  world: WorldGeographicModel,
  wx: number,
  wz: number,
  rawElev?: number,
  isOcean?: boolean,
): BurghTerrainPavingSample | null {
  if (isOcean) return null;

  const net = getBurghRoadNetwork(world);
  if (wx < net.minX || wx > net.maxX || wz < net.minZ || wz > net.maxZ) {
    return null;
  }

  const baseRaw = rawElev ?? world.getElevationAt(wx, wz);
  if (baseRaw < SEA_LEVEL + 0.5) return null;

  const seedNum = world.tectonics.seedNum;
  // Subtle organic border noise so cobbled edges curve naturally without voxel staircase artifacts
  const edgeNoise = gradientNoise2D(wx * 0.22, wz * 0.22, seedNum + 4133) * 0.42;

  let bestNormDist = Infinity;
  let bestTargetY = baseRaw;
  let bestTier: BurghStreetTier = 'alley';
  let bestPaveRadius = 1.4;

  // 1. Check paved pockets & doorway aprons
  for (let i = 0; i < net.pockets.length; i++) {
    const pk = net.pockets[i];
    const dx = wx - pk.cx;
    const dz = wz - pk.cz;
    const maxR = Math.max(pk.rx, pk.rz) + VERGE_FEATHER_METERS + 0.6;
    if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;

    // Rotate into pocket local axes
    const lx = dx * pk.cos - dz * pk.sin;
    const lz = dx * pk.sin + dz * pk.cos;
    const ell = Math.hypot(lx / pk.rx, lz / pk.rz);
    const effectiveR = (pk.rx + pk.rz) * 0.5;
    const signedDistMeters = (ell - 1.0) * effectiveR + edgeNoise * 0.75;
    const normDist = 1.0 + signedDistMeters / effectiveR;

    if (normDist < bestNormDist) {
      bestNormDist = normDist;
      bestTargetY = pk.targetY;
      bestTier = pk.tier;
      bestPaveRadius = effectiveR;
    }
  }

  // 2. Check polyline street segments
  for (let i = 0; i < net.segments.length; i++) {
    const s = net.segments[i];
    const pad = s.halfWidth + VERGE_FEATHER_METERS + 0.6;
    if (
      wx < Math.min(s.x0, s.x1) - pad ||
      wx > Math.max(s.x0, s.x1) + pad ||
      wz < Math.min(s.z0, s.z1) - pad ||
      wz > Math.max(s.z0, s.z1) + pad
    ) {
      continue;
    }

    const vx = s.x1 - s.x0;
    const vz = s.z1 - s.z0;
    const t = clamp(((wx - s.x0) * vx + (wz - s.z0) * vz) / s.lenSq, 0, 1);
    const px = s.x0 + vx * t;
    const pz = s.z0 + vz * t;
    const dist = Math.hypot(wx - px, wz - pz) + edgeNoise * (s.tier === 'alley' ? 0.62 : 0.85);
    const normDist = dist / s.halfWidth;

    if (normDist < bestNormDist) {
      bestNormDist = normDist;
      bestTargetY = s.y0 + (s.y1 - s.y0) * t;
      bestTier = s.tier;
      bestPaveRadius = s.halfWidth;
    }
  }

  const distOutsideEdge = (bestNormDist - 1.0) * bestPaveRadius;
  if (distOutsideEdge > VERGE_FEATHER_METERS) {
    return null;
  }

  // Smooth grading fades cleanly out to VERGE_FEATHER_METERS so outside topography is untouched
  const gradeAlpha = 1.0 - smoothstep(-0.35, VERGE_FEATHER_METERS, distOutsideEdge);
  const gradedElev = lerp(baseRaw, bestTargetY, gradeAlpha);

  // Stone material mixing: rich medieval multi-tone flagstones & cobbles in center, earth-grass edge feathering
  const patchFbm = fbm2D(wx * 0.085, wz * 0.085, seedNum + 6101, 2); // [-1..1]
  const microStone = gradientNoise2D(wx * 0.28, wz * 0.28, seedNum + 6229); // [-1..1]
  const warmCool = fbm2D(wx * 0.045, wz * 0.045, seedNum + 6353, 2); // [-1..1]

  const isPavedStone = distOutsideEdge <= 0.28;
  let primaryMaterial: VoxelMaterialId = 13; // Cobble / gravel Voronoi relief (atlas 4)
  let secondaryMaterial: VoxelMaterialId = 5; // Warm limestone (atlas 5)
  let blend = 0.22;
  let r = 0.56;
  let g = 0.54;
  let b = 0.49;

  if (distOutsideEdge <= -0.18) {
    // Inner street / pocket carriageway: authentic medieval cobblestone & limestone flagstone mix
    if (bestTier === 'primary') {
      // Main spine: laid limestone + cobble joints with warm ochre/slate drift
      primaryMaterial = 13;
      secondaryMaterial = warmCool > 0.1 ? 5 : 6;
      blend = clamp(0.24 + (patchFbm * 0.5 + 0.5) * 0.26, 0.14, 0.54);
      r = 0.59 + warmCool * 0.045 + microStone * 0.028;
      g = 0.56 + warmCool * 0.032 + microStone * 0.024;
      b = 0.51 - warmCool * 0.025 + microStone * 0.022;
    } else if (bestTier === 'secondary') {
      // Secondary streets: weathered cobbles + granite/earth variation
      primaryMaterial = 13;
      secondaryMaterial = patchFbm > 0.18 ? 4 : 6;
      blend = clamp(0.20 + (patchFbm * 0.5 + 0.5) * 0.30, 0.12, 0.56);
      r = 0.55 + warmCool * 0.04 + microStone * 0.028;
      g = 0.52 + warmCool * 0.028 + microStone * 0.025;
      b = 0.48 - warmCool * 0.015 + microStone * 0.02;
    } else {
      // Alleys (vielas): rustic cobbles stepping into beaten earth margins
      primaryMaterial = 13;
      secondaryMaterial = 4;
      blend = clamp(0.28 + (patchFbm * 0.5 + 0.5) * 0.28, 0.18, 0.60);
      r = 0.52 + warmCool * 0.035 + microStone * 0.026;
      g = 0.48 + warmCool * 0.025 + microStone * 0.024;
      b = 0.43 + microStone * 0.02;
    }
  } else if (distOutsideEdge <= 0.42) {
    // Curbless shoulder band: worn cobbles + beaten loam soil
    const edgeT = smoothstep(-0.18, 0.42, distOutsideEdge);
    primaryMaterial = 13;
    secondaryMaterial = 4;
    blend = clamp(0.45 + edgeT * 0.45, 0.35, 0.92);
    r = lerp(0.54, 0.45, edgeT) + microStone * 0.024;
    g = lerp(0.51, 0.40, edgeT) + microStone * 0.02;
    b = lerp(0.46, 0.33, edgeT) + microStone * 0.018;
  } else {
    // Outer soft verge feathering cleanly from loam path shoulder into natural turf
    const turfT = smoothstep(0.42, VERGE_FEATHER_METERS, distOutsideEdge);
    primaryMaterial = 4;
    secondaryMaterial = 2;
    blend = clamp(0.2 + turfT * 0.78, 0.15, 0.98);
    r = lerp(0.44, 0.39, turfT) + microStone * 0.02;
    g = lerp(0.39, 0.49, turfT) + microStone * 0.022;
    b = lerp(0.32, 0.28, turfT) + microStone * 0.016;
  }

  return {
    gradedElev,
    primaryMaterial,
    secondaryMaterial,
    blend,
    wetness: 0.04,
    tintRgb: [clamp(r, 0.08, 0.92), clamp(g, 0.08, 0.92), clamp(b, 0.08, 0.92)],
    isPavedStone,
    tier: bestTier,
  };
}

/**
 * Returns the effective ground elevation at `(wx, wz)`, combining natural macro geography
 * with gentle street/threshold grading inside Burgo de Pedralva.
 */
export function getEffectiveSurfaceElevationAt(
  world: WorldGeographicModel,
  wx: number,
  wz: number,
): number {
  const raw = world.getElevationAt(wx, wz);
  const paving = evaluateBurghTerrainPavingAt(world, wx, wz, raw);
  return paving ? paving.gradedElev : raw;
}
