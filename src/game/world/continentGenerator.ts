import { fbm2D, gradientNoise2D, hashSeed, mulberry32, smoothstep } from './prng';
import { DEFAULT_WORLD_SEED, WORLD_HALF_SIZE } from './worldConfig';

export interface TectonicLobe {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cosRot: number;
  sinRot: number;
  weight: number;
}

export interface PolylineCurve {
  points: readonly { x: number; z: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  intensity: number;
}

export interface VolcanicHotspot {
  x: number;
  z: number;
  radius: number;
  calderaRadius: number;
  peakHeight: number;
  isSubmarine: boolean;
}

export interface ArchipelagoIsland {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cosRot: number;
  sinRot: number;
  peakHeight: number;
  isVolcanic: boolean;
}

export interface ArchipelagoDescriptor {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  boundingRadius: number;
  islands: readonly ArchipelagoIsland[];
}

export interface PolygonRing {
  points: readonly { x: number; z: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SecondaryLandmassDescriptor {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  boundingRadius: number;
  polygon: PolygonRing;
  carves: readonly PolygonRing[];
}

export interface CartographicFrame {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
}

export interface ContinentDescriptor {
  id: string;
  index: number;
  name: string;
  archetype: 'heartland' | 'crescent_arc' | 'highland_rift' | 'volcanic_bastion' | 'boreal_fjord';
  centerX: number;
  centerZ: number;
  baseScale: number;
  boundingRadius: number;
  /** Positive tectonic lobes / interior anchors */
  lobes: readonly TectonicLobe[];
  /** Negative gulf/inland-sea lobes carving deep bays, fjords, and inland seas */
  gulfs: readonly TectonicLobe[];
  /** Primary cordillera mountain spines anchored inside the continent */
  mountainSpines: readonly PolylineCurve[];
  /** Continental rift / drainage valley spines */
  riftValleys: readonly PolylineCurve[];
  /** Broad elevated plateau center */
  plateauCenter: { x: number; z: number; rx: number; rz: number; strength: number };
  /** Estimated representative peak coordinate for camera presets */
  landmarkPeak: { x: number; z: number };
  /** Cartographic outer coastline polygon */
  polygon: PolygonRing;
  /** Explicit negative bay/gulf polygons carved inside the landmass */
  carves: readonly PolygonRing[];
}

export interface MacroTectonicModel {
  seedString: string;
  seedNum: number;
  cartographicFrame: CartographicFrame;
  continents: readonly ContinentDescriptor[];
  secondaryLandmasses: readonly SecondaryLandmassDescriptor[];
  straitGuards: readonly PolylineCurve[];
  archipelagos: readonly ArchipelagoDescriptor[];
  oceanTrenches: readonly PolylineCurve[];
  midOceanRidges: readonly PolylineCurve[];
  volcanicHotspots: readonly VolcanicHotspot[];
  submarineCanyons: readonly PolylineCurve[];
}

/**
 * 16:9 panoramic cartographic composition centered inside the 8192x8192 world.
 * Leaves deep ocean margins all around (especially North and South).
 */
export const CARTOGRAPHIC_FRAME: CartographicFrame = {
  minX: -3680,
  maxX: 3680,
  minZ: -2070,
  maxZ: 2070,
  width: 7360,
  height: 4140,
};

// Isotropic projection from normalized 16:9 map coordinates (u, v in [0..1]) into world meters.
// Uses identical meters-per-aspect-unit along X and Z so zero distortion occurs, calibrated so the
// continental + insular composition yields ~45% land / ~55% ocean inside CARTOGRAPHIC_FRAME.
const MAP_SPAN_X = 8480;
const MAP_SPAN_Z = 4770; // 8480 * 9 / 16 = 4770 exact 16:9

type UVPoint = readonly [number, number];

function uvToWorld(
  u: number,
  v: number,
  shiftX = 0,
  shiftZ = 0,
): { x: number; z: number } {
  return {
    x: (u - 0.5) * MAP_SPAN_X + shiftX,
    z: (v - 0.5) * MAP_SPAN_Z + shiftZ,
  };
}

function computePolygonBounds(
  points: readonly { x: number; z: number }[],
): PolygonRing {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { points, minX, maxX, minZ, maxZ };
}

function computeCurveBounds(
  points: readonly { x: number; z: number }[],
  pad: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
  };
}

export function distanceToPolylineSq(
  px: number,
  pz: number,
  curve: PolylineCurve,
): { distSq: number; t: number } {
  let bestDistSq = Infinity;
  let bestT = 0;
  const pts = curve.points;
  const segCount = Math.max(1, pts.length - 1);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    let localT = 0;
    if (lenSq > 1e-6) {
      localT = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / lenSq));
    }
    const cx = a.x + abx * localT;
    const cz = a.z + abz * localT;
    const dx = px - cx;
    const dz = pz - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = (i + localT) / segCount;
    }
  }
  return { distSq: bestDistSq, t: bestT };
}

/**
 * Signed Euclidean distance from point (px, pz) to a closed polygon ring.
 * Positive inside the polygon, negative outside.
 */
function signedDistancePolygon(px: number, pz: number, ring: PolygonRing): number {
  const pts = ring.points;
  const n = pts.length;
  let bestDistSq = Infinity;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = pts[j];
    const b = pts[i];

    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / lenSq));
    }
    const dx = px - (a.x + abx * t);
    const dz = pz - (a.z + abz * t);
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) bestDistSq = dSq;

    if ((a.z > pz) !== (b.z > pz)) {
      const hitX = a.x + ((pz - a.z) * (b.x - a.x)) / (b.z - a.z);
      if (px < hitX) inside = !inside;
    }
  }

  const dist = Math.sqrt(bestDistSq);
  return inside ? dist : -dist;
}

function evaluateLandmassSDF(
  px: number,
  pz: number,
  ring: PolygonRing,
  carves: readonly PolygonRing[],
): number {
  let sdf = signedDistancePolygon(px, pz, ring);
  for (let c = 0; c < carves.length; c++) {
    const carve = carves[c];
    if (
      px < carve.minX - 280 ||
      px > carve.maxX + 280 ||
      pz < carve.minZ - 280 ||
      pz > carve.maxZ + 280
    ) {
      continue;
    }
    const carveSdf = signedDistancePolygon(px, pz, carve);
    sdf = Math.min(sdf, -carveSdf);
  }
  return sdf;
}

function makeRotatedLobe(
  x: number,
  z: number,
  rx: number,
  rz: number,
  rotRad: number,
  weight: number,
): TectonicLobe {
  return {
    x,
    z,
    rx,
    rz,
    cosRot: Math.cos(rotRad),
    sinRot: Math.sin(rotRad),
    weight,
  };
}

function transformRing(
  uvs: readonly UVPoint[],
  anchorU: number,
  anchorV: number,
  dx: number,
  dz: number,
  rotRad: number,
  scale: number,
  rng: () => number,
  jitterMeters: number,
): PolygonRing {
  const anchor = uvToWorld(anchorU, anchorV);
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const pts: { x: number; z: number }[] = [];

  for (let i = 0; i < uvs.length; i++) {
    const raw = uvToWorld(uvs[i][0], uvs[i][1]);
    const rx = (raw.x - anchor.x) * scale;
    const rz = (raw.z - anchor.z) * scale;
    const jx = jitterMeters > 0 ? (rng() * 2 - 1) * jitterMeters : 0;
    const jz = jitterMeters > 0 ? (rng() * 2 - 1) * jitterMeters : 0;
    pts.push({
      x: anchor.x + dx + (rx * cosR - rz * sinR) + jx,
      z: anchor.z + dz + (rx * sinR + rz * cosR) + jz,
    });
  }
  return computePolygonBounds(pts);
}

// ============================================================================
// CANONICAL CARTOGRAPHIC BLUEPRINTS (calibrated directly from reference map)
// Coordinates in normalized 16:9 image UV space [0..1] x [0..1] (N=top, W=left)
// ============================================================================

const VALDRIS_OUTLINE_UV: readonly UVPoint[] = [
  [0.172, 0.118],
  [0.214, 0.106],
  [0.246, 0.128],
  [0.252, 0.162],
  [0.270, 0.162],
  [0.280, 0.136],
  [0.312, 0.158],
  [0.342, 0.190],
  [0.368, 0.168],
  [0.394, 0.146],
  [0.402, 0.192],
  [0.386, 0.242],
  [0.422, 0.258],
  [0.488, 0.282], // Península Thalor tip
  [0.456, 0.324],
  [0.424, 0.348],
  [0.436, 0.400],
  [0.448, 0.438],
  [0.426, 0.474],
  [0.438, 0.520], // SE cape northeast of Eryndor
  [0.404, 0.506],
  [0.390, 0.460],
  [0.366, 0.448],
  [0.354, 0.486],
  [0.320, 0.494],
  [0.308, 0.452],
  [0.272, 0.444],
  [0.250, 0.486],
  [0.230, 0.522], // SW tail north of narrow strait
  [0.194, 0.542],
  [0.158, 0.554],
  [0.138, 0.525],
  [0.156, 0.492],
  [0.124, 0.468],
  [0.096, 0.456],
  [0.112, 0.415],
  [0.094, 0.362],
  [0.125, 0.335],
  [0.102, 0.292],
  [0.080, 0.254], // Far western cape
  [0.120, 0.240],
  [0.148, 0.212],
  [0.140, 0.162],
];

const VALDRIS_BACIA_AUREN_UV: readonly UVPoint[] = [
  [0.244, 0.110],
  [0.274, 0.112],
  [0.282, 0.196],
  [0.266, 0.240],
  [0.232, 0.248],
  [0.212, 0.215],
  [0.236, 0.178],
];

const ORODUN_OUTLINE_UV: readonly UVPoint[] = [
  [0.160, 0.586],
  [0.205, 0.574],
  [0.238, 0.600],
  [0.278, 0.628],
  [0.296, 0.662],
  [0.290, 0.704],
  [0.252, 0.728], // Deep Bacia Sular eastern mouth
  [0.298, 0.758],
  [0.312, 0.808],
  [0.280, 0.824],
  [0.260, 0.850],
  [0.236, 0.858],
  [0.228, 0.898], // Southernmost point below Vale Kord
  [0.192, 0.878],
  [0.168, 0.842],
  [0.140, 0.822],
  [0.116, 0.782],
  [0.124, 0.758], // West bay indentation
  [0.094, 0.738],
  [0.104, 0.692],
  [0.132, 0.662], // NW concavity
  [0.116, 0.620],
  [0.142, 0.598],
];

const SKARNHAL_OUTLINE_UV: readonly UVPoint[] = [
  [0.618, 0.195],
  [0.654, 0.168],
  [0.678, 0.178], // North-west fjord indentation
  [0.706, 0.148],
  [0.744, 0.120], // Northernmost cape
  [0.778, 0.146],
  [0.818, 0.118], // NE snowy cape
  [0.854, 0.146],
  [0.896, 0.136],
  [0.928, 0.184],
  [0.942, 0.248],
  [0.924, 0.304],
  [0.938, 0.370], // SE headland (Altos Haldren)
  [0.906, 0.388],
  [0.878, 0.352],
  [0.858, 0.386],
  [0.835, 0.340], // Fiordes Veyskar east shore
  [0.808, 0.312], // Fiordes Veyskar inner north shore
  [0.782, 0.344],
  [0.750, 0.334],
  [0.714, 0.352],
  [0.684, 0.324],
  [0.652, 0.314],
  [0.638, 0.280],
  [0.696, 0.258],
  [0.686, 0.228],
  [0.626, 0.232],
];

const SKARNHAL_BACIA_SKARN_UV: readonly UVPoint[] = [
  [0.610, 0.218],
  [0.690, 0.222],
  [0.706, 0.254],
  [0.644, 0.280],
  [0.612, 0.264],
];

const SKARNHAL_FIORDES_VEYSKAR_UV: readonly UVPoint[] = [
  [0.776, 0.342],
  [0.808, 0.312],
  [0.842, 0.336],
  [0.856, 0.392],
  [0.768, 0.392],
];

// Kaelthar shifted slightly south along its NE shore (v = 0.56..0.62) so Veyr (v <= 0.545)
// remains a 100% separate island-subcontinent across the open channel!
const KAELTHAR_OUTLINE_UV: readonly UVPoint[] = [
  [0.492, 0.618], // Far NW pincer tip (Selvas Orun)
  [0.525, 0.582],
  [0.568, 0.578],
  [0.608, 0.568],
  [0.658, 0.532], // Northern promontory west of Veyr
  [0.698, 0.558],
  [0.735, 0.598], // NE coast well south of Veyr
  [0.776, 0.612],
  [0.794, 0.656], // Eastern cape above Terras Sairath
  [0.778, 0.696],
  [0.786, 0.732], // SE corner facing Arquipélago das Cinzas
  [0.745, 0.746],
  [0.718, 0.780],
  [0.686, 0.795],
  [0.654, 0.828],
  [0.616, 0.816],
  [0.576, 0.854],
  [0.530, 0.868],
  [0.480, 0.874],
  [0.436, 0.896], // Far SW tip
  [0.406, 0.854],
  [0.448, 0.808],
  [0.424, 0.766], // SW secondary horn
  [0.474, 0.754],
  [0.518, 0.732],
  [0.564, 0.712],
  [0.582, 0.674], // Innermost Vast Gulf east shore
  [0.548, 0.654],
  [0.506, 0.642],
];

const KAELTHAR_VAST_GULF_UV: readonly UVPoint[] = [
  [0.460, 0.632],
  [0.532, 0.646],
  [0.586, 0.674],
  [0.562, 0.718],
  [0.506, 0.740],
  [0.452, 0.722],
];

const IGNIS_OUTLINE_UV: readonly UVPoint[] = [
  [0.842, 0.696],
  [0.878, 0.674],
  [0.916, 0.702],
  [0.942, 0.736],
  [0.946, 0.788],
  [0.926, 0.842],
  [0.896, 0.880],
  [0.862, 0.864], // Lagos Ember south embayment
  [0.824, 0.894],
  [0.802, 0.858],
  [0.812, 0.814],
  [0.798, 0.768],
  [0.816, 0.728],
];

const ERYNDOR_OUTLINE_UV: readonly UVPoint[] = [
  [0.330, 0.560],
  [0.362, 0.580],
  [0.390, 0.576],
  [0.402, 0.618],
  [0.394, 0.668],
  [0.362, 0.690],
  [0.332, 0.668],
  [0.318, 0.624],
  [0.324, 0.582],
];

const VEYR_OUTLINE_UV: readonly UVPoint[] = [
  [0.750, 0.422],
  [0.786, 0.414],
  [0.820, 0.428],
  [0.836, 0.460],
  [0.828, 0.498],
  [0.798, 0.512],
  [0.776, 0.540], // Veyr southern tip (separated from Kaelthar by open channel!)
  [0.748, 0.522],
  [0.734, 0.482],
  [0.740, 0.448],
];

/**
 * Generates the deterministic 5-continent macro-tectonic blueprint from a world seed,
 * anchored to the official conceptual world map reference (`~45%` land / `~55%` ocean
 * across the 16:9 panoramic cartographic frame, surrounded by deep oceans).
 */
export function buildMacroTectonicModel(seedString: string): MacroTectonicModel {
  const seedNum = hashSeed(seedString);
  const rng = mulberry32(seedNum);
  const isDefaultSeed = seedString.trim() === DEFAULT_WORLD_SEED || seedString.trim() === '';

  const randRange = (min: number, max: number) => min + rng() * (max - min);
  // Default seed reproduces the exact canonical layout; alternate seeds add bounded
  // deterministic coastal/position/tilt variations without scrambling continents.
  const jitterFactor = isDefaultSeed ? 0 : 1;

  interface BlueprintSpec {
    id: string;
    index: number;
    name: string;
    archetype: ContinentDescriptor['archetype'];
    baseScale: number;
    anchorUV: UVPoint;
    coreLandUV: UVPoint;
    plateauUV: UVPoint;
    spineUVs: readonly UVPoint[];
    riftUVs: readonly UVPoint[];
    outlineUV: readonly UVPoint[];
    carveUVs: readonly (readonly UVPoint[])[];
    hasVolcano?: { uv: UVPoint; radius: number; calderaRadius: number; peakHeight: number };
  }

  const specs: BlueprintSpec[] = [
    {
      id: 'continent-1',
      index: 0,
      name: 'Valdris Magna',
      archetype: 'heartland',
      baseScale: 1.32,
      anchorUV: [0.275, 0.330],
      coreLandUV: [0.300, 0.320],
      plateauUV: [0.340, 0.305],
      spineUVs: [
        [0.192, 0.142],
        [0.178, 0.215],
        [0.188, 0.285],
        [0.195, 0.365],
        [0.175, 0.440],
        [0.185, 0.495],
      ],
      riftUVs: [
        [0.210, 0.300],
        [0.268, 0.335],
        [0.325, 0.372],
        [0.365, 0.422],
      ],
      outlineUV: VALDRIS_OUTLINE_UV,
      carveUVs: [VALDRIS_BACIA_AUREN_UV],
    },
    {
      id: 'continent-2',
      index: 1,
      name: 'Kaelthar Arco',
      archetype: 'crescent_arc',
      baseScale: 1.08,
      anchorUV: [0.630, 0.720],
      coreLandUV: [0.648, 0.680],
      plateauUV: [0.695, 0.620],
      spineUVs: [
        [0.662, 0.585],
        [0.702, 0.622],
        [0.735, 0.660],
        [0.688, 0.720],
        [0.618, 0.776],
      ],
      riftUVs: [
        [0.685, 0.658],
        [0.632, 0.698],
        [0.582, 0.712],
        [0.532, 0.788],
      ],
      outlineUV: KAELTHAR_OUTLINE_UV,
      carveUVs: [KAELTHAR_VAST_GULF_UV],
    },
    {
      id: 'continent-3',
      index: 2,
      name: 'Orodun Platô',
      archetype: 'highland_rift',
      baseScale: 0.88,
      anchorUV: [0.205, 0.735],
      coreLandUV: [0.200, 0.715],
      plateauUV: [0.188, 0.665],
      spineUVs: [
        [0.148, 0.635],
        [0.142, 0.705],
        [0.158, 0.778],
        [0.195, 0.832],
        [0.242, 0.818],
      ],
      riftUVs: [
        [0.175, 0.742],
        [0.215, 0.752],
        [0.258, 0.738],
      ],
      outlineUV: ORODUN_OUTLINE_UV,
      carveUVs: [],
    },
    {
      id: 'continent-4',
      index: 3,
      name: 'Ignis Bastion',
      archetype: 'volcanic_bastion',
      baseScale: 0.62,
      anchorUV: [0.870, 0.785],
      coreLandUV: [0.875, 0.775],
      plateauUV: [0.902, 0.760],
      spineUVs: [
        [0.855, 0.735],
        [0.878, 0.768],
        [0.908, 0.782],
        [0.902, 0.822],
      ],
      riftUVs: [
        [0.872, 0.798],
        [0.878, 0.832],
        [0.865, 0.860],
      ],
      outlineUV: IGNIS_OUTLINE_UV,
      carveUVs: [],
      hasVolcano: {
        uv: [0.876, 0.778],
        radius: 136,
        calderaRadius: 21,
        peakHeight: 234,
      },
    },
    {
      id: 'continent-5',
      index: 4,
      name: 'Skarnhal Fiordes',
      archetype: 'boreal_fjord',
      baseScale: 0.85,
      anchorUV: [0.790, 0.245],
      coreLandUV: [0.785, 0.245],
      plateauUV: [0.878, 0.265],
      spineUVs: [
        [0.688, 0.195],
        [0.752, 0.175],
        [0.825, 0.172],
        [0.888, 0.215],
        [0.902, 0.295],
      ],
      riftUVs: [
        [0.820, 0.235],
        [0.775, 0.285],
        [0.825, 0.335],
      ],
      outlineUV: SKARNHAL_OUTLINE_UV,
      carveUVs: [SKARNHAL_BACIA_SKARN_UV, SKARNHAL_FIORDES_VEYSKAR_UV],
    },
  ];

  const continents: ContinentDescriptor[] = [];
  const volcanicHotspots: VolcanicHotspot[] = [];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const dx = jitterFactor * randRange(-105, 105);
    const dz = jitterFactor * randRange(-75, 75);
    const rotRad = jitterFactor * randRange(-0.055, 0.055);
    const scale = isDefaultSeed ? 1 : randRange(0.96, 1.04);
    const vertJitter = isDefaultSeed ? 0 : 28;

    const polygon = transformRing(
      sp.outlineUV,
      sp.anchorUV[0],
      sp.anchorUV[1],
      dx,
      dz,
      rotRad,
      scale,
      rng,
      vertJitter,
    );
    const carves = sp.carveUVs.map((cuv) =>
      transformRing(cuv, sp.anchorUV[0], sp.anchorUV[1], dx, dz, rotRad, scale, rng, vertJitter * 0.5),
    );

    const anchorWorld = uvToWorld(sp.anchorUV[0], sp.anchorUV[1]);
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const mapPt = (uv: UVPoint) => {
      const p = uvToWorld(uv[0], uv[1]);
      const rx = (p.x - anchorWorld.x) * scale;
      const rz = (p.z - anchorWorld.z) * scale;
      return {
        x: anchorWorld.x + dx + (rx * cosR - rz * sinR),
        z: anchorWorld.z + dz + (rx * sinR + rz * cosR),
      };
    };

    const coreCenter = mapPt(sp.coreLandUV);
    const plateauPt = mapPt(sp.plateauUV);
    const spinePts = sp.spineUVs.map(mapPt);
    const riftPts = sp.riftUVs.map(mapPt);

    let maxRadius = 0;
    for (let k = 0; k < polygon.points.length; k++) {
      const d = Math.hypot(
        polygon.points[k].x - coreCenter.x,
        polygon.points[k].z - coreCenter.z,
      );
      if (d > maxRadius) maxRadius = d;
    }

    const spineWidth = 210 * sp.baseScale;
    const mountainSpines: PolylineCurve[] = [
      {
        points: spinePts,
        ...computeCurveBounds(spinePts, spineWidth * 1.5),
        width: spineWidth,
        intensity: sp.archetype === 'volcanic_bastion' ? 0.92 : 1.05,
      },
    ];

    const valleyWidth = 125 * sp.baseScale;
    const riftValleys: PolylineCurve[] = [
      {
        points: riftPts,
        ...computeCurveBounds(riftPts, valleyWidth * 1.5),
        width: valleyWidth,
        intensity: sp.archetype === 'highland_rift' ? 1.12 : 0.78,
      },
    ];

    const lobes: TectonicLobe[] = [
      makeRotatedLobe(coreCenter.x, coreCenter.z, 260 * sp.baseScale, 200 * sp.baseScale, rotRad, 1.0),
      makeRotatedLobe(plateauPt.x, plateauPt.z, 220 * sp.baseScale, 175 * sp.baseScale, rotRad + 0.4, 0.92),
    ];

    const gulfs: TectonicLobe[] = carves.map((cRing) => {
      const gx = (cRing.minX + cRing.maxX) * 0.5;
      const gz = (cRing.minZ + cRing.maxZ) * 0.5;
      return makeRotatedLobe(
        gx,
        gz,
        (cRing.maxX - cRing.minX) * 0.5,
        (cRing.maxZ - cRing.minZ) * 0.5,
        0,
        1.1,
      );
    });

    if (sp.hasVolcano) {
      const vp = mapPt(sp.hasVolcano.uv);
      volcanicHotspots.push({
        x: vp.x,
        z: vp.z,
        radius: sp.hasVolcano.radius,
        calderaRadius: sp.hasVolcano.calderaRadius,
        peakHeight: sp.hasVolcano.peakHeight,
        isSubmarine: false,
      });

      // Distributed smaller secondary volcanic cones & craters across Ignis Bastion
      const secondaryCones: { uv: UVPoint; radius: number; calderaRadius: number; peakHeight: number }[] = [
        { uv: [0.844, 0.790], radius: 92, calderaRadius: 15, peakHeight: 112 },
        { uv: [0.910, 0.748], radius: 88, calderaRadius: 14, peakHeight: 106 },
        { uv: [0.860, 0.834], radius: 84, calderaRadius: 14, peakHeight: 98 },
      ];
      for (const sc of secondaryCones) {
        const spPt = mapPt(sc.uv);
        volcanicHotspots.push({
          x: spPt.x,
          z: spPt.z,
          radius: sc.radius,
          calderaRadius: sc.calderaRadius,
          peakHeight: sc.peakHeight,
          isSubmarine: false,
        });
      }
    }

    const midSpine = spinePts[Math.floor(spinePts.length / 2)];

    continents.push({
      id: sp.id,
      index: sp.index,
      name: sp.name,
      archetype: sp.archetype,
      centerX: coreCenter.x,
      centerZ: coreCenter.z,
      baseScale: Number((sp.baseScale * scale).toFixed(3)),
      boundingRadius: maxRadius + 460,
      lobes,
      gulfs,
      mountainSpines,
      riftValleys,
      plateauCenter: {
        x: plateauPt.x,
        z: plateauPt.z,
        rx: 280 * sp.baseScale,
        rz: 220 * sp.baseScale,
        strength: sp.archetype === 'highland_rift' ? 1.12 : 0.82,
      },
      landmarkPeak: {
        x: midSpine.x,
        z: midSpine.z,
      },
      polygon,
      carves,
    });
  }

  // Independent Secondary Landmasses (Eryndor & Veyr — NOT counted among the 5 main continents)
  const secondarySpecs: {
    id: string;
    name: string;
    anchorUV: UVPoint;
    outlineUV: readonly UVPoint[];
  }[] = [
    {
      id: 'subcontinent-eryndor',
      name: 'Eryndor',
      anchorUV: [0.360, 0.628],
      outlineUV: ERYNDOR_OUTLINE_UV,
    },
    {
      id: 'subcontinent-veyr',
      name: 'Veyr',
      anchorUV: [0.784, 0.476],
      outlineUV: VEYR_OUTLINE_UV,
    },
  ];

  const secondaryLandmasses: SecondaryLandmassDescriptor[] = secondarySpecs.map((sec) => {
    const dx = jitterFactor * randRange(-45, 45);
    const dz = jitterFactor * randRange(-35, 35);
    const rotRad = jitterFactor * randRange(-0.07, 0.07);
    const scale = isDefaultSeed ? 1 : randRange(0.95, 1.05);
    const poly = transformRing(
      sec.outlineUV,
      sec.anchorUV[0],
      sec.anchorUV[1],
      dx,
      dz,
      rotRad,
      scale,
      rng,
      isDefaultSeed ? 0 : 18,
    );
    const center = uvToWorld(sec.anchorUV[0], sec.anchorUV[1], dx, dz);
    let maxR = 0;
    for (let k = 0; k < poly.points.length; k++) {
      const d = Math.hypot(poly.points[k].x - center.x, poly.points[k].z - center.z);
      if (d > maxR) maxR = d;
    }
    return {
      id: sec.id,
      name: sec.name,
      centerX: center.x,
      centerZ: center.z,
      boundingRadius: maxR + 420,
      polygon: poly,
      carves: [],
    };
  });

  // Explicit Strait Guards ensure narrow sea channels remain navigable open sea on every seed:
  // 1) SW strait between Valdris Magna and Orodun
  // 2) Fiordes Veyskar channel separating Skarnhal from Veyr
  // 3) Open Ocean Channel separating Veyr from Kaelthar NE
  // 4) Mar de Valdris opening between Eryndor, Valdris SE and Orodun
  const straitCurvesUV: { pts: readonly UVPoint[]; width: number }[] = [
    {
      pts: [
        [0.140, 0.568],
        [0.195, 0.564],
        [0.248, 0.548],
      ],
      width: 68,
    },
    {
      pts: [
        [0.720, 0.378],
        [0.785, 0.382],
        [0.865, 0.398],
      ],
      width: 78,
    },
    {
      pts: [
        [0.700, 0.538],
        [0.768, 0.574],
        [0.835, 0.582],
      ],
      width: 96,
    },
    {
      pts: [
        [0.295, 0.528],
        [0.312, 0.610],
        [0.320, 0.695],
      ],
      width: 95,
    },
  ];
  const straitGuards: PolylineCurve[] = straitCurvesUV.map((sc) => {
    const pts = sc.pts.map((uv) => uvToWorld(uv[0], uv[1]));
    return {
      points: pts,
      ...computeCurveBounds(pts, sc.width * 2),
      width: sc.width,
      intensity: 1,
    };
  });

  // 5 Archipelagos (2 major named reference archipelagos + 3 asymmetric oceanic islet groups)
  const archDefinitions: {
    id: string;
    name: string;
    islands: { uv: UVPoint; rx: number; rz: number; rot: number; peak: number; volcanic: boolean }[];
  }[] = [
    {
      id: 'archipelago-1',
      name: 'Coroa Partida',
      islands: [
        { uv: [0.532, 0.296], rx: 138, rz: 88, rot: -0.35, peak: 34, volcanic: false },
        { uv: [0.556, 0.272], rx: 68, rz: 44, rot: 0.25, peak: 22, volcanic: false },
        { uv: [0.584, 0.284], rx: 84, rz: 48, rot: -0.2, peak: 26, volcanic: false },
        { uv: [0.558, 0.338], rx: 60, rz: 42, rot: 0.6, peak: 19, volcanic: false },
        { uv: [0.594, 0.344], rx: 88, rz: 52, rot: -0.4, peak: 28, volcanic: false },
        { uv: [0.622, 0.318], rx: 72, rz: 46, rot: 0.15, peak: 23, volcanic: false },
        { uv: [0.650, 0.346], rx: 80, rz: 48, rot: -0.5, peak: 25, volcanic: false },
        { uv: [0.678, 0.356], rx: 64, rz: 42, rot: 0.4, peak: 20, volcanic: false },
        { uv: [0.640, 0.382], rx: 58, rz: 40, rot: -0.25, peak: 18, volcanic: false },
        { uv: [0.696, 0.396], rx: 62, rz: 44, rot: 0.3, peak: 21, volcanic: false },
        { uv: [0.514, 0.328], rx: 48, rz: 34, rot: 0.1, peak: 16, volcanic: false },
      ],
    },
    {
      id: 'archipelago-2',
      name: 'Arquipélago das Cinzas',
      islands: [
        { uv: [0.778, 0.784], rx: 76, rz: 58, rot: -0.45, peak: 48, volcanic: true },
        { uv: [0.762, 0.764], rx: 64, rz: 46, rot: 0.3, peak: 42, volcanic: true },
        { uv: [0.750, 0.804], rx: 72, rz: 52, rot: -0.2, peak: 44, volcanic: true },
        { uv: [0.734, 0.778], rx: 58, rz: 44, rot: 0.5, peak: 36, volcanic: true },
        { uv: [0.720, 0.812], rx: 52, rz: 38, rot: -0.35, peak: 32, volcanic: true },
        { uv: [0.704, 0.798], rx: 48, rz: 36, rot: 0.2, peak: 28, volcanic: true },
        { uv: [0.744, 0.838], rx: 54, rz: 40, rot: -0.6, peak: 34, volcanic: true },
        { uv: [0.772, 0.832], rx: 60, rz: 42, rot: 0.15, peak: 38, volcanic: true },
        { uv: [0.790, 0.844], rx: 48, rz: 36, rot: -0.25, peak: 30, volcanic: true },
      ],
    },
    {
      id: 'archipelago-3',
      name: 'Ilhas do Poente',
      islands: [
        { uv: [0.068, 0.486], rx: 62, rz: 42, rot: 0.4, peak: 22, volcanic: false },
        { uv: [0.086, 0.514], rx: 50, rz: 36, rot: -0.3, peak: 18, volcanic: false },
        { uv: [0.065, 0.538], rx: 44, rz: 32, rot: 0.2, peak: 16, volcanic: false },
        { uv: [0.092, 0.562], rx: 46, rz: 34, rot: -0.5, peak: 18, volcanic: false },
        { uv: [0.116, 0.168], rx: 42, rz: 32, rot: 0.3, peak: 17, volcanic: false },
      ],
    },
    {
      id: 'archipelago-4',
      name: 'Ilhotas do Mar Central',
      islands: [
        { uv: [0.402, 0.704], rx: 50, rz: 36, rot: -0.2, peak: 19, volcanic: false },
        { uv: [0.422, 0.635], rx: 46, rz: 32, rot: 0.5, peak: 17, volcanic: false },
        { uv: [0.458, 0.576], rx: 42, rz: 32, rot: -0.4, peak: 16, volcanic: false },
        { uv: [0.495, 0.362], rx: 44, rz: 30, rot: 0.25, peak: 18, volcanic: false },
        { uv: [0.278, 0.512], rx: 52, rz: 34, rot: -0.35, peak: 20, volcanic: false },
      ],
    },
    {
      id: 'archipelago-5',
      name: 'Ilhas do Mar Austral',
      islands: [
        { uv: [0.326, 0.842], rx: 50, rz: 36, rot: 0.35, peak: 20, volcanic: false },
        { uv: [0.368, 0.878], rx: 46, rz: 32, rot: -0.25, peak: 18, volcanic: false },
        { uv: [0.618, 0.878], rx: 48, rz: 34, rot: 0.15, peak: 19, volcanic: false },
        { uv: [0.876, 0.568], rx: 52, rz: 38, rot: -0.45, peak: 22, volcanic: false },
        { uv: [0.924, 0.518], rx: 44, rz: 32, rot: 0.25, peak: 18, volcanic: false },
      ],
    },
  ];

  const archipelagos: ArchipelagoDescriptor[] = archDefinitions.map((arch) => {
    const islands: ArchipelagoIsland[] = [];
    let sumX = 0;
    let sumZ = 0;
    for (let k = 0; k < arch.islands.length; k++) {
      const isl = arch.islands[k];
      const offX = jitterFactor * randRange(-55, 55);
      const offZ = jitterFactor * randRange(-45, 45);
      const pos = uvToWorld(isl.uv[0], isl.uv[1], offX, offZ);
      const s = isDefaultSeed ? 1 : randRange(0.88, 1.14);
      const rot = isl.rot + jitterFactor * randRange(-0.4, 0.4);
      islands.push({
        x: pos.x,
        z: pos.z,
        rx: isl.rx * s,
        rz: isl.rz * s,
        cosRot: Math.cos(rot),
        sinRot: Math.sin(rot),
        peakHeight: isl.peak * (isDefaultSeed ? 1 : randRange(0.9, 1.15)),
        isVolcanic: isl.volcanic,
      });
      sumX += pos.x;
      sumZ += pos.z;
    }
    const cx = sumX / islands.length;
    const cz = sumZ / islands.length;
    let maxR = 0;
    for (let k = 0; k < islands.length; k++) {
      const d = Math.hypot(islands[k].x - cx, islands[k].z - cz) + Math.max(islands[k].rx, islands[k].rz) * 2.2;
      if (d > maxR) maxR = d;
    }
    return {
      id: arch.id,
      name: arch.name,
      centerX: cx,
      centerZ: cz,
      boundingRadius: maxR + 220,
      islands,
    };
  });

  // Submarine Mid-Ocean Ridges placed strictly in Oceano Central, Oceano Profundo & outer ocean basins
  const ridgeUVs: readonly (readonly UVPoint[])[] = [
    [
      [0.455, 0.425],
      [0.478, 0.495],
      [0.445, 0.565],
      [0.402, 0.655],
      [0.372, 0.765],
      [0.352, 0.895],
    ],
    [
      [0.545, 0.405],
      [0.615, 0.425],
      [0.682, 0.458],
      [0.728, 0.492],
    ],
    [
      [0.665, 0.878],
      [0.735, 0.908],
      [0.815, 0.942],
      [0.910, 0.935],
    ],
  ];
  const midOceanRidges: PolylineCurve[] = ridgeUVs.map((ptsUv) => {
    const pts = ptsUv.map((uv) => uvToWorld(uv[0], uv[1], jitterFactor * randRange(-45, 45), jitterFactor * randRange(-45, 45)));
    const w = 210;
    return {
      points: pts,
      ...computeCurveBounds(pts, w * 1.5),
      width: w,
      intensity: 1.0,
    };
  });

  // Deep Oceanic Trenches in Oceano Profundo, outer NW, and outer NE oceanic abysses
  const trenchUVs: readonly (readonly UVPoint[])[] = [
    [
      [0.485, 0.925],
      [0.575, 0.945],
      [0.665, 0.935],
      [0.745, 0.955],
    ],
    [
      [0.045, 0.165],
      [0.048, 0.285],
      [0.052, 0.415],
      [0.046, 0.565],
    ],
    [
      [0.445, 0.055],
      [0.545, 0.045],
      [0.645, 0.058],
    ],
  ];
  const oceanTrenches: PolylineCurve[] = trenchUVs.map((ptsUv) => {
    const pts = ptsUv.map((uv) => uvToWorld(uv[0], uv[1], jitterFactor * randRange(-40, 40), jitterFactor * randRange(-40, 40)));
    const w = 175;
    return {
      points: pts,
      ...computeCurveBounds(pts, w * 1.5),
      width: w,
      intensity: 1.0,
    };
  });

  // Submarine Seamounts & Hydrothermal Vents along deep oceanic basins
  const seamountUVs: readonly UVPoint[] = [
    [0.485, 0.465],
    [0.525, 0.515],
    [0.595, 0.455],
    [0.655, 0.445],
    [0.415, 0.775],
    [0.545, 0.915],
    [0.695, 0.895],
    [0.865, 0.595],
    [0.955, 0.485],
    [0.055, 0.645],
    [0.325, 0.935],
    [0.525, 0.125],
  ];
  for (let sIdx = 0; sIdx < seamountUVs.length; sIdx++) {
    const p = uvToWorld(
      seamountUVs[sIdx][0],
      seamountUVs[sIdx][1],
      jitterFactor * randRange(-60, 60),
      jitterFactor * randRange(-60, 60),
    );
    volcanicHotspots.push({
      x: p.x,
      z: p.z,
      radius: 135,
      calderaRadius: 24,
      peakHeight: 62,
      isSubmarine: true,
    });
  }

  // Submarine Canyons along continental slopes
  const canyonPairs: readonly [UVPoint, UVPoint][] = [
    [[0.465, 0.305], [0.515, 0.345]],
    [[0.295, 0.505], [0.285, 0.565]],
    [[0.510, 0.665], [0.445, 0.645]],
    [[0.645, 0.255], [0.585, 0.245]],
    [[0.825, 0.875], [0.785, 0.925]],
  ];
  const submarineCanyons: PolylineCurve[] = canyonPairs.map(([a, b]) => {
    const p0 = uvToWorld(a[0], a[1]);
    const p1 = uvToWorld(b[0], b[1]);
    const mid = { x: (p0.x + p1.x) * 0.5, z: (p0.z + p1.z) * 0.5 };
    const pts = [p0, mid, p1];
    return {
      points: pts,
      ...computeCurveBounds(pts, 120),
      width: 85,
      intensity: 1.0,
    };
  });

  return {
    seedString,
    seedNum,
    cartographicFrame: CARTOGRAPHIC_FRAME,
    continents,
    secondaryLandmasses,
    straitGuards,
    archipelagos,
    oceanTrenches,
    midOceanRidges,
    volcanicHotspots,
    submarineCanyons,
  };
}

/**
 * Evaluates raw continentalness and continent affiliation at (worldX, worldZ).
 * Uses cartographic polygon SDF + negative bay/gulf carving + controlled multi-scale domain warp
 * so coastlines are organic while preserving the canonical 5 continents, secondary landmasses,
 * named archipelagos, straits, and ~45/55 land/ocean distribution.
 */
export function evaluateContinentalMask(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): {
  continentalness: number; // > 0 = land, 0 = coast, < 0 = shelf/ocean
  continentId: string | null;
  continentIndex: number;
  warpedX: number;
  warpedZ: number;
  islandElevationBoost: number;
  islandIsVolcanic: boolean;
} {
  const seed = model.seedNum;

  // Controlled two-stage domain warp: organic bays & peninsulas without closing narrow straits
  const macroWarpX = fbm2D(worldX * 0.0014, worldZ * 0.0014, seed + 101, 3) * 72;
  const macroWarpZ = fbm2D(worldX * 0.0014, worldZ * 0.0014, seed + 203, 3) * 72;
  const microWarpX = gradientNoise2D(worldX * 0.0062, worldZ * 0.0062, seed + 307) * 34;
  const microWarpZ = gradientNoise2D(worldX * 0.0062, worldZ * 0.0062, seed + 409) * 34;

  const wx = worldX + macroWarpX + microWarpX;
  const wz = worldZ + macroWarpZ + microWarpZ;

  let bestSdf = -1200;
  let bestContinentId: string | null = null;
  let bestContinentIndex = -1;

  // 1. Five primary continents
  for (let i = 0; i < model.continents.length; i++) {
    const c = model.continents[i];
    const poly = c.polygon;
    if (
      wx < poly.minX - 750 ||
      wx > poly.maxX + 750 ||
      wz < poly.minZ - 750 ||
      wz > poly.maxZ + 750
    ) {
      continue;
    }
    const sdf = evaluateLandmassSDF(wx, wz, poly, c.carves);
    if (sdf > bestSdf) {
      bestSdf = sdf;
      if (sdf > -160) {
        bestContinentId = c.id;
        bestContinentIndex = c.index;
      }
    }
  }

  // 2. Secondary independent landmasses (Eryndor & Veyr — do NOT register as main continents)
  let secondarySdf = -1200;
  for (let i = 0; i < model.secondaryLandmasses.length; i++) {
    const sec = model.secondaryLandmasses[i];
    const poly = sec.polygon;
    if (
      wx < poly.minX - 650 ||
      wx > poly.maxX + 650 ||
      wz < poly.minZ - 650 ||
      wz > poly.maxZ + 650
    ) {
      continue;
    }
    const sdf = evaluateLandmassSDF(wx, wz, poly, sec.carves);
    if (sdf > secondarySdf) secondarySdf = sdf;
  }

  if (secondarySdf > bestSdf) {
    bestSdf = secondarySdf;
    if (secondarySdf > -90) {
      bestContinentId = null;
      bestContinentIndex = -1;
    }
  }

  // 3. Explicit strait guards ensure narrow channels remain navigable open sea
  let straitCarved = false;
  for (let s = 0; s < model.straitGuards.length; s++) {
    const sg = model.straitGuards[s];
    if (worldX < sg.minX || worldX > sg.maxX || worldZ < sg.minZ || worldZ > sg.maxZ) continue;
    const { distSq } = distanceToPolylineSq(worldX, worldZ, sg);
    if (distSq < sg.width * sg.width * 2.2) {
      const d = Math.sqrt(distSq);
      const straitSdf = d - sg.width;
      if (straitSdf < bestSdf) {
        bestSdf = straitSdf;
        if (straitSdf < 0) straitCarved = true;
      }
    }
  }

  // Convert signed Euclidean coast distance (meters) into continuous continentalness
  let baseCont: number;
  if (bestSdf >= 0) {
    baseCont = smoothstep(0, 400, bestSdf) * 0.66 + smoothstep(0, 65, bestSdf) * 0.08;
  } else if (bestSdf > -185) {
    baseCont = -smoothstep(0, 185, -bestSdf) * 0.22;
  } else {
    baseCont = -0.22 - smoothstep(185, 720, -bestSdf) * 0.42;
  }

  // Coastal fractal roughness confined to shoreline/shelf band
  const coastEnvelope = 1 - smoothstep(45, 310, Math.abs(bestSdf));
  const coastNoise = fbm2D(worldX * 0.0042, worldZ * 0.0042, seed + 509, 4) * 0.085;
  const microCoastNoise = gradientNoise2D(worldX * 0.014, worldZ * 0.014, seed + 613) * 0.032;

  // Outer world border ocean basin fade
  const edgeDist = Math.max(Math.abs(worldX), Math.abs(worldZ));
  const edgeFade =
    edgeDist > WORLD_HALF_SIZE - 180
      ? smoothstep(WORLD_HALF_SIZE - 180, WORLD_HALF_SIZE - 20, edgeDist) * 0.72
      : 0;

  let continentalness = baseCont + 0.014 + (coastNoise + microCoastNoise) * coastEnvelope - edgeFade;

  // 4. Evaluate Archipelagos (Coroa Partida, Arquipélago das Cinzas & oceanic island groups)
  let islandElevationBoost = 0;
  let islandIsVolcanic = false;
  if (!straitCarved) {
    const islWarpX = macroWarpX * 0.85 + microWarpX * 1.15;
    const islWarpZ = macroWarpZ * 0.85 + microWarpZ * 1.15;
    const islShapeNoise = fbm2D(worldX * 0.0052, worldZ * 0.0052, seed + 719, 3) * 0.34;
    const islCoastNoise = gradientNoise2D(worldX * 0.015, worldZ * 0.015, seed + 823) * 0.14;
    const islNoise = islShapeNoise + islCoastNoise;

    for (let a = 0; a < model.archipelagos.length; a++) {
      const arch = model.archipelagos[a];
      const adx = worldX - arch.centerX;
      const adz = worldZ - arch.centerZ;
      if (adx * adx + adz * adz > arch.boundingRadius * arch.boundingRadius) {
        continue;
      }
      for (let k = 0; k < arch.islands.length; k++) {
        const isl = arch.islands[k];
        const idx = worldX + islWarpX - isl.x;
        const idz = worldZ + islWarpZ - isl.z;
        const lx = idx * isl.cosRot + idz * isl.sinRot;
        const lz = -idx * isl.sinRot + idz * isl.cosRot;
        const rSq = (lx / isl.rx) * (lx / isl.rx) + (lz / isl.rz) * (lz / isl.rz);
        if (rSq < 2.6) {
          const shelfBoost = Math.max(0, 1 - rSq * 0.52);
          const islandMask = smoothstep(0.32, 0.82, shelfBoost + islNoise);
          if (islandMask > 0.02) {
            continentalness = Math.max(continentalness, -0.03 + islandMask * 0.34);
            const elev = islandMask * isl.peakHeight;
            if (elev > islandElevationBoost) {
              islandElevationBoost = elev;
              islandIsVolcanic = isl.isVolcanic;
            }
          }
        }
      }
    }
  }

  return {
    continentalness,
    continentId: bestContinentId,
    continentIndex: bestContinentIndex,
    warpedX: wx,
    warpedZ: wz,
    islandElevationBoost,
    islandIsVolcanic,
  };
}
