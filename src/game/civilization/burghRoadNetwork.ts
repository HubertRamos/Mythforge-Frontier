import { WORLD_HALF_SIZE } from '../world/worldConfig';

export type BurghRoadTier = 'main' | 'secondary' | 'alley';

export interface BurghRoadPolylineSpec {
  id: string;
  tier: BurghRoadTier;
  /** Center half-width in meters before organic edge variation. */
  halfWidth: number;
  /** World-offset waypoints relative to burgh anchor (anchorX, anchorZ). */
  points: ReadonlyArray<readonly [number, number]>;
  lanternStride: number;
  skipNear?: ReadonlyArray<readonly [number, number, number]>;
}

export interface BurghPocketRegionSpec {
  id: string;
  center: readonly [number, number];
  yaw: number;
  /** Elliptical / lobed organic footprint around pocket center (in local rotated coords). */
  rx: number;
  rz: number;
  lobeAmp: number;
}

export const PEDRALVA_DEFAULT_ANCHOR = {
  x: -1760,
  z: -1744,
} as const;

export const BURGH_STREET_BOUND_RADIUS = 152;

export const BURGH_ROAD_WIDTHS: Record<BurghRoadTier, number> = {
  main: 2.35,      // ~4.7m walkable cobble carriageway
  secondary: 1.58, // ~3.15m neighborhood stone lane
  alley: 1.12,     // ~2.25m narrow medieval alley / entrance spur
};

/**
 * Relative polyline graph for Burgo de Pedralva.
 * Shared by both `burghLayoutGenerator` (lighting, minimal terrain stairs, veg exclusions)
 * and `burghStreetSurface` (voxel + quadtree cobblestone paving integration).
 */
export const BURGH_ROAD_SPECS: ReadonlyArray<BurghRoadPolylineSpec> = [
  // Main arrival road climbing from southern plain through Porta Sul to gate courtyard
  {
    id: 'arr_south',
    tier: 'main',
    halfWidth: BURGH_ROAD_WIDTHS.main,
    points: [
      [12, 128],
      [7, 108],
      [3, 88],
      [1, 80],
      [0, 72],
      [0, 60], // Porta Sul
      [0, 52],
      [-2, 44], // Gate courtyard
    ],
    lanternStride: 4,
  },
  // Main mercantile spine inside walls: Gate Courtyard -> Largo da Balança -> Pátio Mercadores -> Postigo Norte
  {
    id: 'merc_spine',
    tier: 'main',
    halfWidth: BURGH_ROAD_WIDTHS.main,
    points: [
      [-2, 44],
      [4, 34],
      [12, 24], // Largo da Balança
      [11, 10],
      [6, -6], // Pátio dos Mercadores
      [10, -22],
      [7, -36],
      [4, -46], // Postigo Norte
    ],
    lanternStride: 4,
    skipNear: [
      [-2, 44, 2.2],
      [12, 24, 4.4],
      [6, -6, 4.4],
    ],
  },
  // Main civic approach climbing west ridge from Pátio dos Mercadores to Paço do Burgo forecourt
  // Threads cleanly north of Banca de Cerâmica (1.8, -9.2) and south of Banca de Couros (2.0, -2.0)
  {
    id: 'civic_climb',
    tier: 'main',
    halfWidth: 2.1,
    points: [
      [6, -6],
      [0.5, -5.5],
      [-4.2, -6.8],
      [-11.5, -16.8],
      [-18, -21.6],
    ],
    lanternStride: 3,
    skipNear: [
      [6, -6, 4.0],
      [-18, -21.6, 2.0],
    ],
  },
  // Secondary lane climbing Old Core hillside outside Solar dos Alvarenga & Sobrado Estreito, connecting into Paço forecourt
  {
    id: 'old_core_lane',
    tier: 'secondary',
    halfWidth: BURGH_ROAD_WIDTHS.secondary,
    points: [
      [-2, 44],
      [-10, 42.5],
      [-18.2, 39.5],
      [-19.5, 31.5],
      [-21, 24],
      [-27.6, 13.5],
      [-28.5, 4.0],
      [-28.2, -2.5],
      [-24.5, -11.5],
      [-17.2, -17.5],
      [-16.8, -21.6],
    ],
    lanternStride: 3,
    skipNear: [
      [-2, 44, 2.2],
      [-18.2, -21.6, 2.0],
    ],
  },
  // Upper west-north ridge link closing circulation behind Paço do Burgo & Casa do Mercador de Lã to merc_spine
  {
    id: 'north_ridge_link',
    tier: 'secondary',
    halfWidth: BURGH_ROAD_WIDTHS.secondary,
    points: [
      [-16.8, -21.6],
      [-14.5, -28.0],
      [-10.5, -36.2],
      [-1.5, -37.5],
      [7, -36],
    ],
    lanternStride: 4,
    skipNear: [
      [-18.2, -21.6, 2.2],
      [7, -36, 2.0],
    ],
  },
  // Northern coastal plateau walk linking merc_spine terminus (Postigo Norte) directly to Torre do Farol Marinho
  {
    id: 'north_cliff_walk',
    tier: 'secondary',
    halfWidth: 1.45,
    points: [
      [4, -46],
      [11.5, -47.5],
      [22.0, -45.5],
      [31.5, -42.5],
      [35.5, -39.5],
    ],
    lanternStride: 4,
    skipNear: [
      [4, -46, 1.8],
      [35.5, -39.5, 1.8],
    ],
  },
  // Secondary eastern craft axis exiting cleanly past Estalagem through Postigo Leste into eastern meadow
  {
    id: 'craft_east',
    tier: 'secondary',
    halfWidth: 1.85,
    points: [
      [12, 24],
      [17.0, 17.8],
      [24, 16],
      [28, 4],
      [34, -5],
      [46, -6], // Postigo Leste
      [60, -8],
      [72, -10],
    ],
    lanternStride: 4,
    skipNear: [[12, 24, 4.4]],
  },
  // Secondary SW residential lane passing Solar dos Alvarenga & south front of Casa da Muralha Sul, looping around Baluarte SW to Guarda Velha
  {
    id: 'res_sw_lane',
    tier: 'secondary',
    halfWidth: BURGH_ROAD_WIDTHS.secondary,
    points: [
      [4, 34],
      [-6.2, 37.8],
      [-9.0, 42.2],
      [-16.5, 44.5],
      [-21.5, 50.2],
      [-27.8, 48.2],
      [-29.0, 42.2],
      [-36.2, 38.2],
      [-38.6, 30.0],
      [-38.2, 24.0],
    ],
    lanternStride: 0,
    skipNear: [
      [4, 34, 2.2],
      [-36.8, 24.0, 1.5],
    ],
  },
  // Secondary SE residential lane serving Morada do Alpendre Sul, curving cleanly around Pátio dos Oleiros and linking north into Ferraria / craft_east
  {
    id: 'res_se_lane',
    tier: 'secondary',
    halfWidth: BURGH_ROAD_WIDTHS.secondary,
    points: [
      [4, 34],
      [12.5, 35.1],
      [20.0, 35.9],
      [20.4, 32.6],
      [28.0, 31.8],
      [33.2, 32.5],
      [34.5, 23.5],
      [27.8, 19.5],
      [27.6, 11.5],
      [28, 4],
    ],
    lanternStride: 4,
    skipNear: [
      [4, 34, 2.2],
      [28, 4, 2.0],
    ],
  },
  // Secondary NE craft & granary loop rounding east of Oficina de Cantaria, north of Celeiro, and south-west of Morada do Miradouro Norte
  {
    id: 'craft_ne_loop',
    tier: 'secondary',
    halfWidth: BURGH_ROAD_WIDTHS.secondary,
    points: [
      [34, -5],
      [34.2, -13.2],
      [38.4, -16.5],
      [37.5, -22.5],
      [28.5, -29.2],
      [22.8, -30.2],
      [19.5, -28.0],
      [14.0, -29.2],
      [13.5, -32.2],
      [7, -36],
    ],
    lanternStride: 4,
    skipNear: [
      [34, -5, 1.8],
      [7, -36, 1.8],
    ],
  },
  // Inner SW courtyard cross-alley linking Old Core lane, Casa das Vigas Enxaimel, Empório & Merc Spine
  {
    id: 'inner_sw_alley',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [-21, 24],
      [-14.2, 22.5],
      [-13.5, 26.2],
      [-5, 27],
      [4, 34],
    ],
    lanternStride: 0,
    skipNear: [
      [-21, 24, 1.6],
      [4, 34, 1.8],
    ],
  },
  // Doorway spurs ensuring every monument, craft, market & dwelling entrance connects seamlessly
  {
    id: 'alley_guard_tower',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [-21, 24],
      [-25, 29],
      [-35.8, 29],
      [-38.0, 24], // Casa-Torre da Guarda Velha west entrance (-36.25, 24)
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_sobrado',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [-21, 24],
      [-17.3, 17],
      [-17.0, 11.5], // Serves Sobrado Estreito east stair without cutting foundation
      [-18.2, 5.5],
      [-24.5, 4.2],
      [-28.5, 4.0], // Rejoins old_core_lane beside Capela da Rocha
    ],
    lanternStride: 0,
    skipNear: [
      [-21, 24, 1.8],
      [-28.5, 4.0, 1.8],
    ],
  },
  {
    id: 'alley_capela_escada',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [-29.8, 4.0], // Capela da Rocha double door stair (-30.2, 4)
      [-28.2, 3.5],
      [-28.2, -2.5],
      [-22.4, -3.7], // Casa da Escadaria da Capela stair
    ],
    lanternStride: 0,
    skipNear: [
      [-28.5, 4.0, 1.4],
      [-28.2, -2.5, 1.4],
    ],
  },
  {
    id: 'alley_smith_emporio',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [28, 4],
      [28.6, 11.2], // Ferraria open colonnade
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_emporio_door',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [11, 14],
      [4.9, 14.2], // Empório front stair
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_cambista_door',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [8, -5.5],
      [14.1, -4.8], // Casa do Cambista stair
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_north_dwellings',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [7, -36],
      [-0.8, -33.5], // Casa do Mercador de Lã stair
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_north_mid_house',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [10, -22],
      [6.2, -20.6], // Sobrado do Pátio dos Mercadores stair
    ],
    lanternStride: 0,
  },
  {
    id: 'alley_lighthouse_spur',
    tier: 'alley',
    halfWidth: BURGH_ROAD_WIDTHS.alley,
    points: [
      [25, -28],
      [31, -35],
      [35.5, -39.5], // Torre do Farol Marinho NE door
    ],
    lanternStride: 0,
  },
  // Exterior East & West Arrabalde street spurs
  {
    id: 'arrabalde_east_spur',
    tier: 'secondary',
    halfWidth: 1.48,
    points: [
      [3, 88],
      [10, 86.5],
      [15.9, 86.7], // Pouso do Arrabalde Sul stair
    ],
    lanternStride: 0,
    skipNear: [[3, 88, 2.2]],
  },
  {
    id: 'arrabalde_west_spur',
    tier: 'secondary',
    halfWidth: 1.42,
    points: [
      [1, 80],
      [-5, 79.8],
      [-9.1, 79.6], // Casa da Tecelã do Arrabalde stair
    ],
    lanternStride: 0,
    skipNear: [[1, 80, 2.2]],
  },
];

export const BURGH_POCKET_REGIONS: ReadonlyArray<BurghPocketRegionSpec> = [
  {
    id: 'pocket_gate_court',
    center: [-1.5, 44],
    yaw: 0.12,
    rx: 4.2,
    rz: 3.8,
    lobeAmp: 0.45,
  },
  {
    id: 'pocket_balanca',
    center: [12.5, 24.2],
    yaw: 0.18,
    rx: 5.5,
    rz: 5.1,
    lobeAmp: 0.55,
  },
  {
    id: 'pocket_mercadores',
    center: [7.4, -5.2],
    yaw: -0.22,
    rx: 4.8,
    rz: 4.5,
    lobeAmp: 0.52,
  },
  {
    id: 'civic_forecourt',
    center: [-18.2, -21.6],
    yaw: Math.atan2(-10, -3),
    rx: 3.6,
    rz: 3.4,
    lobeAmp: 0.3,
  },
];

function clampCoord(v: number): number {
  const min = -WORLD_HALF_SIZE + 28;
  const max = WORLD_HALF_SIZE - 28;
  return v < min ? min : v > max ? max : v;
}

export interface ResolvedBurghRoadSegment {
  id: string;
  tier: BurghRoadTier;
  halfWidth: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface ResolvedBurghPocket {
  id: string;
  cx: number;
  cz: number;
  cosYaw: number;
  sinYaw: number;
  rx: number;
  rz: number;
  lobeAmp: number;
}

export interface ResolvedBurghRoadGraph {
  anchorX: number;
  anchorZ: number;
  segments: ResolvedBurghRoadSegment[];
  pockets: ResolvedBurghPocket[];
}

function filletPolyline(
  pts: ReadonlyArray<readonly [number, number]>,
  anchorX: number,
  anchorZ: number,
): Array<{ x: number; z: number }> {
  if (pts.length <= 2) {
    return pts.map(([dx, dz]) => ({
      x: clampCoord(anchorX + dx),
      z: clampCoord(anchorZ + dz),
    }));
  }
  const worldPts = pts.map(([dx, dz]) => ({
    x: clampCoord(anchorX + dx),
    z: clampCoord(anchorZ + dz),
  }));
  const out: Array<{ x: number; z: number }> = [worldPts[0]];
  for (let i = 1; i < worldPts.length - 1; i++) {
    const prev = worldPts[i - 1];
    const curr = worldPts[i];
    const next = worldPts[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.z - prev.z);
    const d2 = Math.hypot(next.x - curr.x, next.z - curr.z);
    const t1 = d1 > 0.5 ? Math.min(0.28, 2.2 / d1) : 0.2;
    const t2 = d2 > 0.5 ? Math.min(0.28, 2.2 / d2) : 0.2;
    out.push({
      x: curr.x - (curr.x - prev.x) * t1,
      z: curr.z - (curr.z - prev.z) * t1,
    });
    out.push({
      x: curr.x + (next.x - curr.x) * t2,
      z: curr.z + (next.z - curr.z) * t2,
    });
  }
  out.push(worldPts[worldPts.length - 1]);
  return out;
}

const graphCache = new Map<string, ResolvedBurghRoadGraph>();

export function getResolvedBurghRoadGraph(anchorX: number, anchorZ: number): ResolvedBurghRoadGraph {
  const rx = Math.round(anchorX * 100) / 100;
  const rz = Math.round(anchorZ * 100) / 100;
  const key = `${rx},${rz}`;
  const cached = graphCache.get(key);
  if (cached) return cached;

  const segments: ResolvedBurghRoadSegment[] = [];
  for (const spec of BURGH_ROAD_SPECS) {
    const smooth = filletPolyline(spec.points, rx, rz);
    for (let i = 0; i < smooth.length - 1; i++) {
      segments.push({
        id: spec.id,
        tier: spec.tier,
        halfWidth: spec.halfWidth,
        x0: smooth[i].x,
        z0: smooth[i].z,
        x1: smooth[i + 1].x,
        z1: smooth[i + 1].z,
      });
    }
  }

  const pockets: ResolvedBurghPocket[] = BURGH_POCKET_REGIONS.map((p) => ({
    id: p.id,
    cx: clampCoord(rx + p.center[0]),
    cz: clampCoord(rz + p.center[1]),
    cosYaw: Math.cos(-p.yaw),
    sinYaw: Math.sin(-p.yaw),
    rx: p.rx,
    rz: p.rz,
    lobeAmp: p.lobeAmp,
  }));

  const graph: ResolvedBurghRoadGraph = {
    anchorX: rx,
    anchorZ: rz,
    segments,
    pockets,
  };
  if (graphCache.size > 16) graphCache.clear();
  graphCache.set(key, graph);
  return graph;
}

export function getDistanceToBurghRoadNetwork(
  wx: number,
  wz: number,
  anchorX: number,
  anchorZ: number,
): { distance: number; tier: BurghRoadTier | 'pocket' | null } {
  const graph = getResolvedBurghRoadGraph(anchorX, anchorZ);
  let minDist = Infinity;
  let bestTier: BurghRoadTier | 'pocket' | null = null;

  for (let i = 0; i < graph.pockets.length; i++) {
    const p = graph.pockets[i];
    const d = Math.hypot(wx - p.cx, wz - p.cz) - Math.min(p.rx, p.rz) * 0.65;
    if (d < minDist) {
      minDist = d;
      bestTier = 'pocket';
    }
  }

  for (let i = 0; i < graph.segments.length; i++) {
    const s = graph.segments[i];
    const dx = s.x1 - s.x0;
    const dz = s.z1 - s.z0;
    const lenSq = dx * dx + dz * dz;
    const t =
      lenSq > 1e-6
        ? Math.max(0, Math.min(1, ((wx - s.x0) * dx + (wz - s.z0) * dz) / lenSq))
        : 0;
    const px = s.x0 + dx * t;
    const pz = s.z0 + dz * t;
    const d = Math.hypot(wx - px, wz - pz);
    if (d < minDist) {
      minDist = d;
      bestTier = s.tier;
    }
  }

  return { distance: Math.max(0, minDist), tier: bestTier };
}
