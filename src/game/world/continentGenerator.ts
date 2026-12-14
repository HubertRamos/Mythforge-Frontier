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
 * 1:1 square cartographic composition spanning the full 8192x8192 world.
 * Leaves deep ocean margins along all four borders.
 */
export const CARTOGRAPHIC_FRAME: CartographicFrame = {
  minX: -4096,
  maxX: 4096,
  minZ: -4096,
  maxZ: 4096,
  width: 8192,
  height: 8192,
};

// Isotropic projection from normalized 1:1 square map coordinates (u, v in [0..1]) into world meters.
// Uses identical meters-per-unit (8192m) along X and Z so zero distortion occurs.
export const MAP_SPAN = 8192;

type UVPoint = readonly [number, number];

export function uvToWorld(
  u: number,
  v: number,
  shiftX = 0,
  shiftZ = 0,
): { x: number; z: number } {
  return {
    x: (u - 0.5) * MAP_SPAN + shiftX,
    z: (v - 0.5) * MAP_SPAN + shiftZ,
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
// CANONICAL 1:1 SQUARE CARTOGRAPHIC BLUEPRINTS (calibrated directly from reference map)
// Coordinates in normalized 1:1 square UV space [0..1] x [0..1] (N=top, W=left)
// ============================================================================

const VALDRIS_OUTLINE_UV: readonly UVPoint[] = [
  [0.142, 0.116],
  [0.194, 0.074],
  [0.242, 0.106],
  [0.270, 0.072],
  [0.318, 0.104],
  [0.350, 0.072],
  [0.398, 0.108],
  [0.434, 0.152],
  [0.458, 0.186],
  [0.428, 0.214],
  [0.458, 0.236],
  [0.496, 0.258], // Eastern cape (Península Thalor)
  [0.466, 0.308],
  [0.424, 0.328],
  [0.436, 0.376],
  [0.448, 0.422], // SE headland north of Coroa Partida
  [0.402, 0.426],
  [0.378, 0.396],
  [0.348, 0.416],
  [0.310, 0.424],
  [0.288, 0.390],
  [0.262, 0.406],
  [0.244, 0.452], // South-central peninsula
  [0.212, 0.462],
  [0.178, 0.438],
  [0.152, 0.462], // SW peninsula north of Eryndor channel
  [0.116, 0.442],
  [0.122, 0.402],
  [0.092, 0.378],
  [0.070, 0.336],
  [0.104, 0.308],
  [0.072, 0.262], // Far western cape
  [0.088, 0.208],
  [0.118, 0.190],
  [0.110, 0.144],
];

// Enclosed inland sea "Mar de Valdris" framed cleanly by northern/southern Valdris lands
const VALDRIS_MAR_DE_VALDRIS_UV: readonly UVPoint[] = [
  [0.234, 0.208],
  [0.278, 0.202],
  [0.314, 0.216],
  [0.310, 0.258],
  [0.276, 0.272],
  [0.236, 0.260],
  [0.224, 0.234],
];

const ORODUN_OUTLINE_UV: readonly UVPoint[] = [
  [0.110, 0.646],
  [0.168, 0.624],
  [0.228, 0.634],
  [0.288, 0.624],
  [0.340, 0.650],
  [0.388, 0.648], // NE savannah point facing Kaelthar strait
  [0.402, 0.694],
  [0.360, 0.732],
  [0.372, 0.770], // East cape beside Vast Gulf
  [0.338, 0.808],
  [0.324, 0.854],
  [0.282, 0.878],
  [0.246, 0.914], // Southernmost tip below Vale Kord
  [0.194, 0.900],
  [0.160, 0.866],
  [0.118, 0.860],
  [0.084, 0.818],
  [0.094, 0.778], // West bay indentation
  [0.068, 0.742],
  [0.084, 0.692],
];

const SKARNHAL_OUTLINE_UV: readonly UVPoint[] = [
  [0.598, 0.142],
  [0.648, 0.108],
  [0.684, 0.124],
  [0.720, 0.078],
  [0.770, 0.068], // Northernmost cape
  [0.814, 0.098],
  [0.862, 0.076], // NE snowy headland
  [0.902, 0.110],
  [0.944, 0.142],
  [0.954, 0.214],
  [0.928, 0.272],
  [0.946, 0.342], // SE headland (Altos Haldren)
  [0.908, 0.382],
  [0.878, 0.348],
  [0.858, 0.390],
  [0.834, 0.342], // Bacia Skarn east shore
  [0.802, 0.268], // Bacia Skarn inner north shore
  [0.738, 0.270],
  [0.714, 0.356],
  [0.672, 0.338],
  [0.638, 0.362], // SW fjord headland
  [0.606, 0.328],
  [0.652, 0.276],
  [0.628, 0.242],
  [0.578, 0.244], // Westernmost peninsula
  [0.584, 0.190],
];

const SKARNHAL_BACIA_SKARN_UV: readonly UVPoint[] = [
  [0.724, 0.272],
  [0.798, 0.268],
  [0.828, 0.334],
  [0.832, 0.402],
  [0.718, 0.402],
];

const SKARNHAL_FIORDES_VEYSKAR_UV: readonly UVPoint[] = [
  [0.580, 0.246],
  [0.648, 0.248],
  [0.656, 0.282],
  [0.614, 0.304],
  [0.576, 0.284],
];

const KAELTHAR_OUTLINE_UV: readonly UVPoint[] = [
  [0.328, 0.530], // Western arm east of Coroa Partida
  [0.396, 0.498],
  [0.458, 0.506],
  [0.496, 0.454], // North-central peninsula
  [0.548, 0.398], // Altos Kharum NW flank
  [0.620, 0.382], // Altos Kharum northern massif
  [0.692, 0.402],
  [0.746, 0.464], // NE coast well south of Skarnhal
  [0.788, 0.518], // Selvas Orun east headland west of Veyr
  [0.782, 0.598],
  [0.748, 0.646],
  [0.700, 0.674],
  [0.664, 0.718], // SE delta coast facing Cinzas
  [0.612, 0.748],
  [0.566, 0.778], // Pântanos Velkar southern delta point
  [0.506, 0.752],
  [0.494, 0.690], // Vast Gulf east mouth
  [0.468, 0.635], // Vast Gulf north shore
  [0.412, 0.628],
  [0.370, 0.606],
  [0.334, 0.568],
];

const KAELTHAR_VAST_GULF_UV: readonly UVPoint[] = [
  [0.358, 0.625],
  [0.464, 0.635],
  [0.494, 0.692],
  [0.474, 0.772],
  [0.358, 0.768],
];

const IGNIS_OUTLINE_UV: readonly UVPoint[] = [
  [0.794, 0.728],
  [0.848, 0.708],
  [0.904, 0.724],
  [0.944, 0.758],
  [0.954, 0.816],
  [0.928, 0.874],
  [0.892, 0.916],
  [0.848, 0.898], // Lagos Ember south embayment
  [0.802, 0.924],
  [0.760, 0.882],
  [0.768, 0.824],
  [0.748, 0.772],
];

const ERYNDOR_OUTLINE_UV: readonly UVPoint[] = [
  [0.088, 0.508],
  [0.132, 0.516],
  [0.162, 0.544],
  [0.158, 0.584],
  [0.126, 0.604],
  [0.088, 0.594],
  [0.066, 0.562],
  [0.070, 0.526],
];

const VEYR_OUTLINE_UV: readonly UVPoint[] = [
  [0.858, 0.496],
  [0.898, 0.494],
  [0.928, 0.526],
  [0.930, 0.574],
  [0.904, 0.614],
  [0.864, 0.616],
  [0.836, 0.582],
  [0.836, 0.532],
];

/**
 * Generates the deterministic 5-continent macro-tectonic blueprint from a world seed,
 * anchored to the official 1:1 square cartographic reference (~44% land / ~56% ocean
 * across the 8192x8192 square world, surrounded by deep outer ocean margins).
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
      anchorUV: [0.275, 0.285],
      coreLandUV: [0.325, 0.315],
      plateauUV: [0.375, 0.285],
      spineUVs: [
        [0.205, 0.118],
        [0.165, 0.165],
        [0.148, 0.240],
        [0.158, 0.315],
        [0.172, 0.385],
      ],
      riftUVs: [
        [0.215, 0.295],
        [0.275, 0.325],
        [0.335, 0.345],
        [0.382, 0.375],
      ],
      outlineUV: VALDRIS_OUTLINE_UV,
      carveUVs: [VALDRIS_MAR_DE_VALDRIS_UV],
    },
    {
      id: 'continent-2',
      index: 1,
      name: 'Kaelthar Arco',
      archetype: 'crescent_arc',
      baseScale: 1.08,
      anchorUV: [0.560, 0.565],
      coreLandUV: [0.545, 0.560],
      plateauUV: [0.625, 0.455],
      spineUVs: [
        [0.545, 0.455],
        [0.605, 0.430],
        [0.665, 0.452],
        [0.708, 0.495],
      ],
      riftUVs: [
        [0.445, 0.555],
        [0.515, 0.585],
        [0.560, 0.640],
        [0.565, 0.705],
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
      anchorUV: [0.228, 0.758],
      coreLandUV: [0.225, 0.745],
      plateauUV: [0.192, 0.708],
      spineUVs: [
        [0.125, 0.680],
        [0.118, 0.735],
        [0.132, 0.798],
        [0.168, 0.848],
      ],
      riftUVs: [
        [0.205, 0.818],
        [0.232, 0.848],
        [0.262, 0.875],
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
      anchorUV: [0.858, 0.810],
      coreLandUV: [0.850, 0.805],
      plateauUV: [0.905, 0.772],
      spineUVs: [
        [0.822, 0.768],
        [0.872, 0.795],
        [0.908, 0.812],
        [0.892, 0.855],
      ],
      riftUVs: [
        [0.845, 0.825],
        [0.855, 0.858],
        [0.840, 0.885],
      ],
      outlineUV: IGNIS_OUTLINE_UV,
      carveUVs: [],
      hasVolcano: {
        uv: [0.872, 0.798],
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
      anchorUV: [0.755, 0.200],
      coreLandUV: [0.692, 0.215],
      plateauUV: [0.878, 0.228],
      spineUVs: [
        [0.655, 0.145],
        [0.735, 0.125],
        [0.815, 0.125],
        [0.885, 0.165],
        [0.905, 0.255],
      ],
      riftUVs: [
        [0.745, 0.215],
        [0.708, 0.258],
        [0.765, 0.295],
      ],
      outlineUV: SKARNHAL_OUTLINE_UV,
      carveUVs: [SKARNHAL_BACIA_SKARN_UV, SKARNHAL_FIORDES_VEYSKAR_UV],
    },
  ];

  const continents: ContinentDescriptor[] = [];
  const volcanicHotspots: VolcanicHotspot[] = [];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const dx = jitterFactor * randRange(-90, 90);
    const dz = jitterFactor * randRange(-90, 90);
    const rotRad = jitterFactor * randRange(-0.05, 0.05);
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

    const spineWidth = 175 * sp.baseScale;
    const mountainSpines: PolylineCurve[] = [
      {
        points: spinePts,
        ...computeCurveBounds(spinePts, spineWidth * 1.5),
        width: spineWidth,
        intensity: sp.archetype === 'volcanic_bastion' ? 0.92 : 1.05,
      },
    ];

    const valleyWidth = 120 * sp.baseScale;
    const riftValleys: PolylineCurve[] = [
      {
        points: riftPts,
        ...computeCurveBounds(riftPts, valleyWidth * 1.5),
        width: valleyWidth,
        intensity: sp.archetype === 'highland_rift' ? 1.12 : 0.78,
      },
    ];

    const lobes: TectonicLobe[] = [
      makeRotatedLobe(coreCenter.x, coreCenter.z, 250 * sp.baseScale, 210 * sp.baseScale, rotRad, 1.0),
      makeRotatedLobe(plateauPt.x, plateauPt.z, 210 * sp.baseScale, 175 * sp.baseScale, rotRad + 0.4, 0.92),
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
        { uv: [0.822, 0.805], radius: 90, calderaRadius: 15, peakHeight: 112 },
        { uv: [0.908, 0.762], radius: 86, calderaRadius: 14, peakHeight: 106 },
        { uv: [0.856, 0.852], radius: 82, calderaRadius: 14, peakHeight: 98 },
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
        rx: 265 * sp.baseScale,
        rz: 215 * sp.baseScale,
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
      anchorUV: [0.115, 0.556],
      outlineUV: ERYNDOR_OUTLINE_UV,
    },
    {
      id: 'subcontinent-veyr',
      name: 'Veyr',
      anchorUV: [0.884, 0.556],
      outlineUV: VEYR_OUTLINE_UV,
    },
  ];

  const secondaryLandmasses: SecondaryLandmassDescriptor[] = secondarySpecs.map((sec) => {
    const dx = jitterFactor * randRange(-40, 40);
    const dz = jitterFactor * randRange(-40, 40);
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
  // 1) Northern channel separating Valdris SW from Eryndor
  // 2) Southern channel separating Eryndor from Orodun NW
  // 3) Western channel separating Orodun NE from Kaelthar western arm
  // 4) Northern Fiordes Veyskar channel separating Skarnhal from Veyr & Kaelthar
  // 5) Eastern ocean channel separating Kaelthar East from Veyr
  const straitCurvesUV: { pts: readonly UVPoint[]; width: number }[] = [
    {
      pts: [
        [0.068, 0.482],
        [0.125, 0.482],
        [0.185, 0.484],
      ],
      width: 82,
    },
    {
      pts: [
        [0.068, 0.618],
        [0.125, 0.618],
        [0.185, 0.614],
      ],
      width: 68,
    },
    {
      pts: [
        [0.310, 0.592],
        [0.338, 0.616],
        [0.376, 0.628],
      ],
      width: 74,
    },
    {
      pts: [
        [0.640, 0.375],
        [0.720, 0.388],
        [0.835, 0.435],
        [0.925, 0.448],
      ],
      width: 92,
    },
    {
      pts: [
        [0.806, 0.485],
        [0.808, 0.555],
        [0.806, 0.625],
      ],
      width: 96,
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
        { uv: [0.352, 0.456], rx: 105, rz: 66, rot: -0.35, peak: 30, volcanic: false },
        { uv: [0.388, 0.448], rx: 76, rz: 48, rot: 0.25, peak: 24, volcanic: false },
        { uv: [0.425, 0.464], rx: 84, rz: 52, rot: -0.25, peak: 26, volcanic: false },
        { uv: [0.328, 0.482], rx: 64, rz: 42, rot: 0.45, peak: 20, volcanic: false },
        { uv: [0.372, 0.486], rx: 68, rz: 44, rot: -0.4, peak: 22, volcanic: false },
        { uv: [0.408, 0.494], rx: 58, rz: 40, rot: 0.2, peak: 19, volcanic: false },
        { uv: [0.452, 0.448], rx: 56, rz: 38, rot: -0.5, peak: 20, volcanic: false },
        { uv: [0.292, 0.452], rx: 52, rz: 36, rot: 0.3, peak: 18, volcanic: false },
      ],
    },
    {
      id: 'archipelago-2',
      name: 'Arquipélago das Cinzas',
      islands: [
        { uv: [0.715, 0.742], rx: 82, rz: 60, rot: -0.45, peak: 48, volcanic: true },
        { uv: [0.688, 0.724], rx: 66, rz: 48, rot: 0.3, peak: 42, volcanic: true },
        { uv: [0.662, 0.768], rx: 74, rz: 54, rot: -0.2, peak: 44, volcanic: true },
        { uv: [0.695, 0.785], rx: 62, rz: 44, rot: 0.5, peak: 38, volcanic: true },
        { uv: [0.735, 0.795], rx: 56, rz: 40, rot: -0.35, peak: 34, volcanic: true },
        { uv: [0.645, 0.812], rx: 54, rz: 38, rot: 0.2, peak: 30, volcanic: true },
        { uv: [0.708, 0.832], rx: 60, rz: 42, rot: -0.6, peak: 36, volcanic: true },
        { uv: [0.742, 0.842], rx: 52, rz: 38, rot: 0.15, peak: 32, volcanic: true },
      ],
    },
    {
      id: 'archipelago-3',
      name: 'Ilhas do Poente',
      islands: [
        { uv: [0.062, 0.415], rx: 54, rz: 38, rot: 0.4, peak: 20, volcanic: false },
        { uv: [0.085, 0.442], rx: 46, rz: 34, rot: -0.3, peak: 18, volcanic: false },
        { uv: [0.056, 0.455], rx: 40, rz: 30, rot: 0.2, peak: 16, volcanic: false },
        { uv: [0.062, 0.642], rx: 44, rz: 32, rot: -0.5, peak: 17, volcanic: false },
      ],
    },
    {
      id: 'archipelago-4',
      name: 'Ilhotas do Mar Central',
      islands: [
        { uv: [0.498, 0.298], rx: 50, rz: 34, rot: -0.2, peak: 19, volcanic: false },
        { uv: [0.538, 0.258], rx: 46, rz: 32, rot: 0.5, peak: 18, volcanic: false },
        { uv: [0.565, 0.312], rx: 42, rz: 30, rot: -0.4, peak: 16, volcanic: false },
        { uv: [0.502, 0.155], rx: 44, rz: 30, rot: 0.25, peak: 18, volcanic: false },
        { uv: [0.228, 0.516], rx: 52, rz: 34, rot: -0.35, peak: 20, volcanic: false },
      ],
    },
    {
      id: 'archipelago-5',
      name: 'Ilhas do Mar Austral',
      islands: [
        { uv: [0.445, 0.818], rx: 52, rz: 36, rot: 0.35, peak: 20, volcanic: false },
        { uv: [0.508, 0.848], rx: 48, rz: 34, rot: -0.25, peak: 18, volcanic: false },
        { uv: [0.578, 0.832], rx: 50, rz: 36, rot: 0.15, peak: 19, volcanic: false },
        { uv: [0.618, 0.868], rx: 44, rz: 32, rot: -0.45, peak: 17, volcanic: false },
      ],
    },
  ];

  const archipelagos: ArchipelagoDescriptor[] = archDefinitions.map((arch) => {
    const islands: ArchipelagoIsland[] = [];
    let sumX = 0;
    let sumZ = 0;
    for (let k = 0; k < arch.islands.length; k++) {
      const isl = arch.islands[k];
      const offX = jitterFactor * randRange(-50, 50);
      const offZ = jitterFactor * randRange(-50, 50);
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

  // Submarine Mid-Ocean Ridges placed strictly in Oceano Central, Oceano Fronteiriço & deep channels
  const ridgeUVs: readonly (readonly UVPoint[])[] = [
    [
      [0.220, 0.530],
      [0.275, 0.575],
      [0.390, 0.690],
      [0.460, 0.770],
      [0.468, 0.875],
    ],
    [
      [0.525, 0.215],
      [0.555, 0.315],
      [0.645, 0.365],
      [0.755, 0.425],
    ],
    [
      [0.595, 0.895],
      [0.685, 0.908],
      [0.765, 0.935],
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

  // Deep Oceanic Trenches in Oceano Fronteiriço, outer West, and outer North oceanic abysses
  const trenchUVs: readonly (readonly UVPoint[])[] = [
    [
      [0.385, 0.925],
      [0.495, 0.945],
      [0.605, 0.935],
      [0.705, 0.950],
    ],
    [
      [0.038, 0.145],
      [0.042, 0.295],
      [0.038, 0.465],
      [0.042, 0.645],
    ],
    [
      [0.455, 0.045],
      [0.545, 0.042],
      [0.625, 0.048],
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
    [0.215, 0.555],
    [0.275, 0.585],
    [0.425, 0.715],
    [0.515, 0.195],
    [0.575, 0.345],
    [0.755, 0.445],
    [0.805, 0.455],
    [0.815, 0.665],
    [0.955, 0.455],
    [0.048, 0.675],
    [0.375, 0.895],
    [0.675, 0.915],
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
    [[0.465, 0.295], [0.515, 0.345]],
    [[0.185, 0.525], [0.245, 0.565]],
    [[0.495, 0.725], [0.435, 0.745]],
    [[0.625, 0.355], [0.585, 0.365]],
    [[0.775, 0.895], [0.735, 0.935]],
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
