import { PEDRALVA_DEFAULT_ANCHOR } from '../civilization/burghRoadNetwork';
import { MacroTectonicModel } from './continentGenerator';
import { fbm2D, gradientNoise2D, mulberry32, smoothstep } from './prng';
import { SEA_LEVEL } from './worldConfig';

export type WaterBodyType =
  | 'none'
  | 'ocean'
  | 'sea'
  | 'lake'
  | 'river'
  | 'waterfall'
  | 'marsh';

export interface WaterVolumeSample {
  hasWater: boolean;
  waterType: WaterBodyType;
  surfaceY: number;
  baseSurfaceY: number;
  bedY: number;
  depth: number;
  salinity: number; // 0 = freshwater, 0.2..0.6 = brackish/marsh, 0.85..1 = sea/ocean
  turbidity: number; // 0 = crystal clear, 1 = murky/silted
  clarity: number; // 1 - turbidity
  currentX: number;
  currentY: number;
  currentZ: number;
  currentSpeed: number;
  turbulence: number;
  tideOffset: number;
  isWaterfall: boolean;
  waterfallDropHeight: number;
  shoreDistance: number;
  shallowColor: [number, number, number];
  deepColor: [number, number, number];
  fogColor: [number, number, number];
}

export interface HydrologyLake {
  id: string;
  continentIndex: number;
  waterType: 'lake' | 'marsh';
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  cosRot: number;
  sinRot: number;
  surfaceY: number;
  bedY: number;
  maxDepth: number;
  turbidity: number;
  salinity: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface HydrologyRiverSegment {
  riverId: string;
  continentIndex: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  dx: number;
  dz: number;
  length: number;
  dirX: number;
  dirZ: number;
  surfaceY0: number;
  surfaceY1: number;
  width0: number;
  width1: number;
  bedDepth: number;
  flowSpeed: number;
  turbidity: number;
  isRapid: boolean;
  isWaterfall: boolean;
  waterfallDrop: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface HydrologyWaterfall {
  id: string;
  riverId: string;
  continentIndex: number;
  topX: number;
  topZ: number;
  topY: number;
  bottomX: number;
  bottomZ: number;
  bottomY: number;
  dirX: number;
  dirZ: number;
  width: number;
  dropHeight: number;
  plungeRadius: number;
  plungeBedY: number;
}

export interface HydrologyRiver {
  id: string;
  continentIndex: number;
  segments: HydrologyRiverSegment[];
  sourceX: number;
  sourceZ: number;
  mouthX: number;
  mouthZ: number;
}

export interface WorldHydrologyModel {
  seedNum: number;
  lakes: readonly HydrologyLake[];
  rivers: readonly HydrologyRiver[];
  waterfalls: readonly HydrologyWaterfall[];
  cellSize: number;
  gridHalfCells: number;
  buckets: Map<number, { lakes: HydrologyLake[]; segments: HydrologyRiverSegment[]; waterfalls: HydrologyWaterfall[] }>;
}

export type BaseElevationSampler = (worldX: number, worldZ: number, model: MacroTectonicModel) => number;

const HYDROLOGY_CACHE = new WeakMap<MacroTectonicModel, WorldHydrologyModel>();
const CELL_SIZE = 128;
const GRID_HALF_CELLS = 36; // covers +-4608m

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cellKey(cx: number, cz: number): number {
  return (cz + GRID_HALF_CELLS + 16) * 256 + (cx + GRID_HALF_CELLS + 16);
}

function registerBoundsToBuckets(
  buckets: WorldHydrologyModel['buckets'],
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  add: (bucket: { lakes: HydrologyLake[]; segments: HydrologyRiverSegment[]; waterfalls: HydrologyWaterfall[] }) => void,
): void {
  const cx0 = Math.floor(minX / CELL_SIZE);
  const cx1 = Math.floor(maxX / CELL_SIZE);
  const cz0 = Math.floor(minZ / CELL_SIZE);
  const cz1 = Math.floor(maxZ / CELL_SIZE);
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const k = cellKey(cx, cz);
      let b = buckets.get(k);
      if (!b) {
        b = { lakes: [], segments: [], waterfalls: [] };
        buckets.set(k, b);
      }
      add(b);
    }
  }
}

function distanceToSegmentSq(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  lenSq: number,
): { distSq: number; t: number; closestX: number; closestZ: number } {
  let t = 0;
  if (lenSq > 1e-6) {
    t = clamp(((px - x0) * dx + (pz - z0) * dz) / lenSq, 0, 1);
  }
  const cx = x0 + dx * t;
  const cz = z0 + dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return { distSq: ex * ex + ez * ez, t, closestX: cx, closestZ: cz };
}

/**
 * Computes global astronomical / regional ocean tide offset hook (meters).
 * Kept gentle so coastal docks & vegetation remain natural while enabling future dynamic tides.
 */
export function computeOceanTideOffset(worldX: number, worldZ: number, elapsed: number): number {
  return Math.sin(elapsed * 0.045 + worldX * 0.00028 - worldZ * 0.00022) * 0.22;
}

/**
 * Computes continuous multi-directional ocean surface elevation matching `worldOceanMaterial.ts`.
 */
export function sampleOceanWaveSurfaceY(
  worldX: number,
  worldZ: number,
  depth: number,
  elapsed: number,
): number {
  const tideOffset = computeOceanTideOffset(worldX, worldZ, elapsed);
  const waveAmp = clamp(depth * 0.08, 0, 0.45);
  const w1 = Math.sin(worldX * 0.045 + elapsed * 1.15) * Math.cos(worldZ * 0.038 + elapsed * 0.9);
  const w2 = Math.sin((worldX + worldZ) * 0.095 - elapsed * 1.65);
  return SEA_LEVEL + tideOffset + (w1 * 0.65 + w2 * 0.35) * waveAmp;
}

const PEDRALVA_LAKE_EXCLUSION_R = 265;
const PEDRALVA_RIVER_EXCLUSION_R = 225;

function isNearPedralva(x: number, z: number, radius: number): boolean {
  const dx = x - PEDRALVA_DEFAULT_ANCHOR.x;
  const dz = z - PEDRALVA_DEFAULT_ANCHOR.z;
  return dx * dx + dz * dz < radius * radius;
}

function getRegionalMarinePalette(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): {
  shallowColor: [number, number, number];
  deepColor: [number, number, number];
  fogColor: [number, number, number];
} {
  const skarnhal = model.continents[4];
  const ignis = model.continents[3];
  const orodun = model.continents[2];
  const cinzas = model.archipelagos[1];

  const distSkarn = skarnhal
    ? Math.hypot(worldX - skarnhal.centerX, worldZ - skarnhal.centerZ)
    : Infinity;
  const distIgnis = ignis
    ? Math.hypot(worldX - ignis.centerX, worldZ - ignis.centerZ)
    : Infinity;
  const distCinzas = cinzas
    ? Math.hypot(worldX - cinzas.centerX, worldZ - cinzas.centerZ)
    : Infinity;
  const distOrodun = orodun
    ? Math.hypot(worldX - orodun.centerX, worldZ - orodun.centerZ)
    : Infinity;

  // Arctic seas around Skarnhal & northern boreal waters
  if (distSkarn < 1750) {
    const t = clamp(1 - (distSkarn - 850) / 900, 0, 1);
    return {
      shallowColor: [0.16 + t * 0.08, 0.56 + t * 0.06, 0.72 + t * 0.06],
      deepColor: [0.02, 0.13, 0.29],
      fogColor: [0.03, 0.16, 0.30],
    };
  }

  // Dark mineral volcanic waters around Ignis Bastion & Arquipélago das Cinzas
  if (distIgnis < 1380 || distCinzas < 620) {
    return {
      shallowColor: [0.12, 0.42, 0.46],
      deepColor: [0.02, 0.10, 0.18],
      fogColor: [0.03, 0.12, 0.19],
    };
  }

  // Warm turquoise shelves around Valdris, Kaelthar, Eryndor, Coroa Partida, and Orodun bays
  if (distOrodun < 1350) {
    return {
      shallowColor: [0.13, 0.63, 0.65],
      deepColor: [0.02, 0.15, 0.32],
      fogColor: [0.03, 0.18, 0.31],
    };
  }

  return {
    shallowColor: [0.12, 0.70, 0.72],
    deepColor: [0.02, 0.15, 0.33],
    fogColor: [0.03, 0.19, 0.33],
  };
}

function getRegionalLakePalette(
  continentIndex: number,
  isMarsh: boolean,
): {
  shallowColor: [number, number, number];
  deepColor: [number, number, number];
  fogColor: [number, number, number];
} {
  if (isMarsh) {
    return {
      shallowColor: [0.16, 0.44, 0.27],
      deepColor: [0.06, 0.21, 0.15],
      fogColor: [0.07, 0.20, 0.14],
    };
  }
  if (continentIndex === 4) {
    // Skarnhal glacial lake: crisp icy sapphire-cyan
    return {
      shallowColor: [0.22, 0.68, 0.80],
      deepColor: [0.04, 0.27, 0.46],
      fogColor: [0.05, 0.26, 0.41],
    };
  }
  if (continentIndex === 3) {
    // Ignis geothermal basin lake: darker mineral slate-teal
    return {
      shallowColor: [0.16, 0.46, 0.46],
      deepColor: [0.04, 0.18, 0.23],
      fogColor: [0.05, 0.18, 0.21],
    };
  }
  if (continentIndex === 2) {
    // Orodun desert oasis: vibrant clear oasis turquoise
    return {
      shallowColor: [0.14, 0.72, 0.66],
      deepColor: [0.04, 0.33, 0.40],
      fogColor: [0.05, 0.30, 0.36],
    };
  }
  return {
    shallowColor: [0.14, 0.64, 0.62],
    deepColor: [0.04, 0.28, 0.38],
    fogColor: [0.05, 0.26, 0.34],
  };
}

/**
 * Generates deterministic lakes, marshes, sinuous downhill rivers, and dramatic waterfalls
 * across all 5 continents using the pre-carved base geological relief.
 */
export function getOrBuildWorldHydrology(
  model: MacroTectonicModel,
  sampleBaseElev: BaseElevationSampler,
): WorldHydrologyModel {
  const cached = HYDROLOGY_CACHE.get(model);
  if (cached) return cached;

  const rng = mulberry32(model.seedNum ^ 0x51a7b3c9);
  const lakes: HydrologyLake[] = [];
  const rivers: HydrologyRiver[] = [];
  const waterfalls: HydrologyWaterfall[] = [];
  const buckets: WorldHydrologyModel['buckets'] = new Map();

  for (let ci = 0; ci < model.continents.length; ci++) {
    const cont = model.continents[ci];

    // 1. Place 1-2 natural upland/plateau/oasis/glacial lakes per continent
    const lakeCandidates: { x: number; z: number; baseY: number }[] = [];
    for (let step = 0; step < 36; step++) {
      const ang = (step / 36) * Math.PI * 2 + rng() * 0.12;
      const rad = cont.boundingRadius * (0.12 + (step % 4) * 0.14);
      const lx = cont.centerX + Math.cos(ang) * rad;
      const lz = cont.centerZ + Math.sin(ang) * rad;
      if (isNearPedralva(lx, lz, PEDRALVA_LAKE_EXCLUSION_R)) continue;
      const elev = sampleBaseElev(lx, lz, model);
      const maxLakeElev = ci === 2 ? 42 : 58;
      if (elev >= 8 && elev <= maxLakeElev) {
        lakeCandidates.push({ x: lx, z: lz, baseY: elev });
      }
    }

    // For Orodun (ci=2), prioritize sheltered rift oasis basins over high arid plateaus;
    // for other continents, also probe plateau/basin midpoints.
    if (ci === 2 && cont.riftValleys[0]?.points.length) {
      const riftPts = cont.riftValleys[0].points;
      const oasisPt = riftPts[Math.min(riftPts.length - 1, 2)];
      const oasisElev = sampleBaseElev(oasisPt.x, oasisPt.z, model);
      if (oasisElev >= 6 && oasisElev <= 42) {
        lakeCandidates.unshift({ x: oasisPt.x, z: oasisPt.z, baseY: oasisElev });
      }
    } else {
      const plElev = sampleBaseElev(cont.plateauCenter.x, cont.plateauCenter.z, model);
      if (
        plElev >= 14 &&
        plElev <= 74 &&
        !isNearPedralva(cont.plateauCenter.x, cont.plateauCenter.z, PEDRALVA_LAKE_EXCLUSION_R)
      ) {
        lakeCandidates.unshift({ x: cont.plateauCenter.x, z: cont.plateauCenter.z, baseY: plElev });
      }
    }

    const maxLakesForContinent = ci === 2 || ci === 3 ? 1 : 2;
    const continentLakes: HydrologyLake[] = [];
    for (let lIdx = 0; lIdx < Math.min(maxLakesForContinent, lakeCandidates.length); lIdx++) {
      const cand = lakeCandidates[lIdx === 0 ? 0 : Math.floor(lakeCandidates.length * 0.55)];
      if (isNearPedralva(cand.x, cand.z, PEDRALVA_LAKE_EXCLUSION_R)) continue;
      // Avoid overlapping previous lake
      if (
        continentLakes.some(
          (prev) => Math.hypot(prev.centerX - cand.x, prev.centerZ - cand.z) < 220,
        )
      ) {
        continue;
      }

      const radiusX = (ci === 2 ? 28 : 36) + rng() * (ci === 2 ? 16 : 28);
      const radiusZ = (ci === 2 ? 24 : 28) + rng() * (ci === 2 ? 14 : 24);
      const rot = rng() * Math.PI;
      const maxProbeR = Math.max(radiusX, radiusZ) * 1.15;

      // Guarantee zero floating water by anchoring lake surface below the lowest perimeter rim
      let minRimY = Infinity;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const px = cand.x + Math.cos(a) * maxProbeR;
        const pz = cand.z + Math.sin(a) * maxProbeR;
        const py = sampleBaseElev(px, pz, model);
        if (py < minRimY) minRimY = py;
      }
      if (minRimY < SEA_LEVEL + 3.2) continue;

      const surfaceY = clamp(minRimY - 0.85, SEA_LEVEL + 2.2, 66);
      const maxDepth = 4.8 + rng() * 4.5;
      const pad = 26;
      const allowMarshLake = (ci === 0 || ci === 1) && lIdx === 1 && surfaceY < 14;
      const lake: HydrologyLake = {
        id: `lake-${ci}-${lIdx}`,
        continentIndex: ci,
        waterType: allowMarshLake ? 'marsh' : 'lake',
        centerX: cand.x,
        centerZ: cand.z,
        radiusX,
        radiusZ,
        cosRot: Math.cos(rot),
        sinRot: Math.sin(rot),
        surfaceY,
        bedY: surfaceY - maxDepth,
        maxDepth,
        turbidity: allowMarshLake
          ? 0.52
          : ci === 4
            ? 0.08
            : ci === 3
              ? 0.26
              : ci === 2
                ? 0.11
                : 0.14 + rng() * 0.12,
        salinity: 0,
        minX: cand.x - maxProbeR - pad,
        maxX: cand.x + maxProbeR + pad,
        minZ: cand.z - maxProbeR - pad,
        maxZ: cand.z + maxProbeR + pad,
      };
      lakes.push(lake);
      continentLakes.push(lake);
      registerBoundsToBuckets(buckets, lake.minX, lake.maxX, lake.minZ, lake.maxZ, (b) => {
        b.lakes.push(lake);
      });
    }

    // 2. Route continental rivers (sparse on arid Orodun & volcanic Ignis, rich on Valdris, Kaelthar & Skarnhal)
    const riverStarts: { x: number; z: number; startY: number; preferredDirAngle: number; widthBase: number }[] = [];
    if (continentLakes.length > 0 && ci !== 3) {
      const l0 = continentLakes[0];
      const outAng = Math.atan2(l0.centerZ - cont.centerZ, l0.centerX - cont.centerX);
      const rx = l0.centerX + Math.cos(outAng) * (l0.radiusX * 0.72);
      const rz = l0.centerZ + Math.sin(outAng) * (l0.radiusZ * 0.72);
      if (!isNearPedralva(rx, rz, PEDRALVA_RIVER_EXCLUSION_R)) {
        riverStarts.push({
          x: rx,
          z: rz,
          startY: l0.surfaceY,
          preferredDirAngle: outAng,
          widthBase: (ci === 2 ? 6.8 : 9.5) + rng() * (ci === 2 ? 2.4 : 4.5),
        });
      }
    }

    // Secondary river starting near spine/valley flowing out on an alternate bearing
    const spine = cont.mountainSpines[0];
    if (spine && spine.points.length >= 2 && (ci !== 2 || riverStarts.length === 0)) {
      const midPt = spine.points[Math.floor(spine.points.length * 0.35)];
      const altAng =
        Math.atan2(midPt.z - cont.centerZ, midPt.x - cont.centerX) + (ci % 2 === 0 ? 1.15 : -1.15);
      const sx = midPt.x + Math.cos(altAng) * 75;
      const sz = midPt.z + Math.sin(altAng) * 75;
      const sy = sampleBaseElev(sx, sz, model);
      if (sy > SEA_LEVEL + 6 && !isNearPedralva(sx, sz, PEDRALVA_RIVER_EXCLUSION_R)) {
        riverStarts.push({
          x: sx,
          z: sz,
          startY: clamp(sy - 0.8, SEA_LEVEL + 4, 58),
          preferredDirAngle: altAng,
          widthBase: 7.5 + rng() * 3.5,
        });
      }
    }

    // Kaelthar (ci=1) receives a 3rd river feeding the Vast Gulf / Pântanos Velkar delta basin
    if (ci === 1 && cont.riftValleys[0]?.points.length >= 2) {
      const rPt = cont.riftValleys[0].points[1];
      const deltaAng = Math.atan2(
        cont.riftValleys[0].points[cont.riftValleys[0].points.length - 1].z - rPt.z,
        cont.riftValleys[0].points[cont.riftValleys[0].points.length - 1].x - rPt.x,
      );
      const sy = sampleBaseElev(rPt.x, rPt.z, model);
      if (sy > SEA_LEVEL + 4) {
        riverStarts.push({
          x: rPt.x,
          z: rPt.z,
          startY: clamp(sy - 0.8, SEA_LEVEL + 3.5, 48),
          preferredDirAngle: deltaAng,
          widthBase: 8.8 + rng() * 3.2,
        });
      }
    }

    for (let rIdx = 0; rIdx < riverStarts.length; rIdx++) {
      const st = riverStarts[rIdx];
      const riverId = `river-${ci}-${rIdx}`;
      const pathPts: { x: number; z: number; rawY: number; bankMinY: number }[] = [];

      let curX = st.x;
      let curZ = st.z;
      let curDir = st.preferredDirAngle;
      const stepLen = 28;
      const maxSteps = 58;

      for (let s = 0; s < maxSteps; s++) {
        const rawY = sampleBaseElev(curX, curZ, model);
        const perpX = -Math.sin(curDir);
        const perpZ = Math.cos(curDir);
        const bankSpread = st.widthBase * 1.15 + 4;
        const leftBank = sampleBaseElev(curX + perpX * bankSpread, curZ + perpZ * bankSpread, model);
        const rightBank = sampleBaseElev(curX - perpX * bankSpread, curZ - perpZ * bankSpread, model);
        const bankMinY = Math.min(rawY, leftBank, rightBank);

        pathPts.push({ x: curX, z: curZ, rawY, bankMinY });
        if (rawY <= SEA_LEVEL - 1.5 && s >= 5) {
          break;
        }

        // Steer downhill toward coast with gentle sinuous meandering while strictly avoiding Pedralva
        let bestAngle = curDir;
        let bestScore = Infinity;
        for (let k = -4; k <= 4; k++) {
          const candAng = curDir + k * 0.24;
          const probeDist = stepLen * 1.6;
          const px = curX + Math.cos(candAng) * probeDist;
          const pz = curZ + Math.sin(candAng) * probeDist;
          const py = sampleBaseElev(px, pz, model);
          const turnPenalty = Math.abs(k) * 1.35;
          const outwardBias =
            Math.cos(candAng - st.preferredDirAngle) < 0.15 ? 24 : 0;
          const pedralvaPenalty = isNearPedralva(px, pz, PEDRALVA_RIVER_EXCLUSION_R) ? 2500 : 0;
          const score = py + turnPenalty + outwardBias + pedralvaPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestAngle = candAng;
          }
        }

        const meander = Math.sin(s * 0.42 + rIdx * 1.9 + ci) * 0.14;
        curDir = curDir * 0.45 + (bestAngle + meander) * 0.55;
        const nextX = curX + Math.cos(curDir) * stepLen;
        const nextZ = curZ + Math.sin(curDir) * stepLen;
        if (isNearPedralva(nextX, nextZ, PEDRALVA_RIVER_EXCLUSION_R - 15)) {
          break;
        }
        curX = nextX;
        curZ = nextZ;
      }

      if (pathPts.length < 4) continue;

      // Determine monotonic surface elevations + natural waterfall drop site
      const surfHeights = new Float32Array(pathPts.length);
      surfHeights[0] = clamp(
        Math.min(st.startY, pathPts[0].bankMinY - 0.35),
        SEA_LEVEL + 0.5,
        62,
      );

      // Find steepest natural drop segment (or synthesize a scenic escarpment cascade mid-course)
      let waterfallSegIdx = -1;
      let bestDropDiff = 0;
      for (let i = 1; i < pathPts.length - 2; i++) {
        const drop = surfHeights[0] > 14 ? pathPts[i - 1].rawY - pathPts[i + 1].rawY : 0;
        if (i >= 3 && i <= pathPts.length - 4 && drop > bestDropDiff) {
          bestDropDiff = drop;
          waterfallSegIdx = i;
        }
      }
      if (waterfallSegIdx < 0 && pathPts.length >= 10 && surfHeights[0] >= 12) {
        waterfallSegIdx = Math.floor(pathPts.length * 0.42);
      }

      for (let i = 1; i < pathPts.length; i++) {
        const pt = pathPts[i];
        const prevY = surfHeights[i - 1];
        const remaining = Math.max(1, pathPts.length - 1 - i);
        // Gentle monotonic slope + recessed below surrounding banks so river never floats
        let targetY = Math.min(prevY - 0.16, pt.bankMinY - 0.35);

        if (i === waterfallSegIdx && prevY >= SEA_LEVEL + 8.5) {
          const dropAmt = clamp(prevY * 0.36, 6.2, 13.5);
          targetY = Math.min(targetY, prevY - dropAmt);
        } else {
          // Ensure gentle progress toward sea level near the river mouth
          const seaApproach = (prevY - SEA_LEVEL) / (remaining + 1);
          targetY = Math.min(targetY, prevY - Math.min(0.95, seaApproach * 0.85));
        }

        surfHeights[i] = Math.max(SEA_LEVEL, targetY);
      }

      const segments: HydrologyRiverSegment[] = [];
      for (let i = 0; i < pathPts.length - 1; i++) {
        const a = pathPts[i];
        const b = pathPts[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length = Math.hypot(dx, dz) || 1;
        const dirX = dx / length;
        const dirZ = dz / length;
        const sy0 = surfHeights[i];
        const sy1 = surfHeights[i + 1];
        const drop = sy0 - sy1;
        const isWaterfall = waterfallSegIdx > 0 && i === waterfallSegIdx - 1 && drop >= 4.5;

        const progress = i / Math.max(1, pathPts.length - 1);
        const w0 = st.widthBase * (0.72 + progress * 0.78);
        const w1 = st.widthBase * (0.72 + ((i + 1) / Math.max(1, pathPts.length - 1)) * 0.78);
        const maxW = Math.max(w0, w1);
        const isRapid = !isWaterfall && drop / length > 0.045;

        const seg: HydrologyRiverSegment = {
          riverId,
          continentIndex: ci,
          x0: a.x,
          z0: a.z,
          x1: b.x,
          z1: b.z,
          dx,
          dz,
          length,
          dirX,
          dirZ,
          surfaceY0: sy0,
          surfaceY1: sy1,
          width0: isWaterfall ? w0 * 0.86 : w0,
          width1: isWaterfall ? w1 * 0.86 : w1,
          bedDepth: clamp(2.1 + progress * 2.4 + (isWaterfall ? 1.2 : 0), 1.8, 5.2),
          flowSpeed: isWaterfall ? 4.4 : isRapid ? 2.55 : 1.15 + progress * 0.65,
          turbidity: isWaterfall ? 0.36 : isRapid ? 0.32 : 0.16 + progress * 0.18,
          isRapid,
          isWaterfall,
          waterfallDrop: isWaterfall ? drop : 0,
          minX: Math.min(a.x, b.x) - maxW - 14,
          maxX: Math.max(a.x, b.x) + maxW + 14,
          minZ: Math.min(a.z, b.z) - maxW - 14,
          maxZ: Math.max(a.z, b.z) + maxW + 14,
        };
        segments.push(seg);
        registerBoundsToBuckets(buckets, seg.minX, seg.maxX, seg.minZ, seg.maxZ, (bucket) => {
          bucket.segments.push(seg);
        });

        if (isWaterfall) {
          const plungeRadius = Math.max(13, maxW * 1.18);
          const wf: HydrologyWaterfall = {
            id: `waterfall-${ci}-${rIdx}`,
            riverId,
            continentIndex: ci,
            topX: a.x + dx * 0.38,
            topZ: a.z + dz * 0.38,
            topY: sy0,
            bottomX: a.x + dx * 0.54,
            bottomZ: a.z + dz * 0.54,
            bottomY: sy1,
            dirX,
            dirZ,
            width: maxW * 0.84,
            dropHeight: drop,
            plungeRadius,
            plungeBedY: sy1 - clamp(4.8 + drop * 0.35, 5.2, 9.5),
          };
          waterfalls.push(wf);
          registerBoundsToBuckets(
            buckets,
            wf.bottomX - plungeRadius - 14,
            wf.bottomX + plungeRadius + 14,
            wf.bottomZ - plungeRadius - 14,
            wf.bottomZ + plungeRadius + 14,
            (bucket) => {
              bucket.waterfalls.push(wf);
            },
          );
        }
      }

      // Add a coastal marsh / delta near river mouth on temperate/delta continents (Valdris & Kaelthar),
      // while keeping arid Orodun, volcanic Ignis, and arctic Skarnhal free of lush swamp mouths.
      const lastPt = pathPts[pathPts.length - 1];
      const supportsDeltaMarsh = ci === 0 || ci === 1;
      if (
        supportsDeltaMarsh &&
        lastPt.rawY >= -1.5 &&
        lastPt.rawY <= 4.5 &&
        (rIdx === 0 || (ci === 1 && rIdx === 2)) &&
        !isNearPedralva(lastPt.x, lastPt.z, PEDRALVA_LAKE_EXCLUSION_R)
      ) {
        const mRadius = (ci === 1 ? 32 : 26) + rng() * 16;
        const marsh: HydrologyLake = {
          id: `marsh-${ci}-${rIdx}`,
          continentIndex: ci,
          waterType: 'marsh',
          centerX: lastPt.x,
          centerZ: lastPt.z,
          radiusX: mRadius,
          radiusZ: mRadius * 0.86,
          cosRot: Math.cos(curDir),
          sinRot: Math.sin(curDir),
          surfaceY: Math.max(SEA_LEVEL + 0.35, surfHeights[pathPts.length - 1]),
          bedY: SEA_LEVEL - 1.65,
          maxDepth: 2.0,
          turbidity: 0.62,
          salinity: 0.38,
          minX: lastPt.x - mRadius - 18,
          maxX: lastPt.x + mRadius + 18,
          minZ: lastPt.z - mRadius - 18,
          maxZ: lastPt.z + mRadius + 18,
        };
        lakes.push(marsh);
        registerBoundsToBuckets(buckets, marsh.minX, marsh.maxX, marsh.minZ, marsh.maxZ, (b) => {
          b.lakes.push(marsh);
        });
      }

      rivers.push({
        id: riverId,
        continentIndex: ci,
        segments,
        sourceX: pathPts[0].x,
        sourceZ: pathPts[0].z,
        mouthX: lastPt.x,
        mouthZ: lastPt.z,
      });
    }
  }

  const hydro: WorldHydrologyModel = {
    seedNum: model.seedNum,
    lakes,
    rivers,
    waterfalls,
    cellSize: CELL_SIZE,
    gridHalfCells: GRID_HALF_CELLS,
    buckets,
  };
  HYDROLOGY_CACHE.set(model, hydro);
  return hydro;
}

export interface HydrologyTerrainCarveResult {
  elevation: number;
  inChannel: boolean;
  inPlungePool: boolean;
  isRiverBankSand: boolean;
  isMarshBed: boolean;
}

/**
 * Deterministically carves riverbeds, lake basins, marshes, and waterfall cliff faces / plunge pools
 * into the base terrain elevation so Voxel chunks, Quadtree LODs, and water surfaces align 100%.
 */
export function evaluateHydrologyTerrainCarve(
  worldX: number,
  worldZ: number,
  baseElev: number,
  model: MacroTectonicModel,
  sampleBaseElev: BaseElevationSampler,
): HydrologyTerrainCarveResult {
  const hydro = getOrBuildWorldHydrology(model, sampleBaseElev);
  const cx = Math.floor(worldX / hydro.cellSize);
  const cz = Math.floor(worldZ / hydro.cellSize);
  const bucket = hydro.buckets.get(cellKey(cx, cz));

  if (!bucket) {
    return {
      elevation: baseElev,
      inChannel: false,
      inPlungePool: false,
      isRiverBankSand: false,
      isMarshBed: false,
    };
  }

  let elev = baseElev;
  let inChannel = false;
  let inPlungePool = false;
  let isRiverBankSand = false;
  let isMarshBed = false;

  // 1. Lakes & Marshes
  for (let i = 0; i < bucket.lakes.length; i++) {
    const lake = bucket.lakes[i];
    if (
      worldX < lake.minX ||
      worldX > lake.maxX ||
      worldZ < lake.minZ ||
      worldZ > lake.maxZ
    ) {
      continue;
    }
    const dx = worldX - lake.centerX;
    const dz = worldZ - lake.centerZ;
    const lx = dx * lake.cosRot + dz * lake.sinRot;
    const lz = -dx * lake.sinRot + dz * lake.cosRot;
    const wobble =
      gradientNoise2D(worldX * 0.032, worldZ * 0.032, hydro.seedNum + 701) * 0.16;
    const normR = Math.hypot(lx / lake.radiusX, lz / lake.radiusZ) + wobble;

    if (normR < 1.28) {
      const bankFade = 1 - smoothstep(0.32, 1.28, normR);
      const targetBed =
        normR <= 1.0
          ? lake.surfaceY - lake.maxDepth * (1 - smoothstep(0.25, 1.0, normR) * 0.88)
          : lake.surfaceY + (normR - 1.0) * 5.0;
      if (targetBed < elev) {
        elev = elev * (1 - bankFade) + targetBed * bankFade;
      }
      if (normR <= 1.02) {
        inChannel = true;
        if (lake.waterType === 'marsh') isMarshBed = true;
      } else if (normR <= 1.22) {
        isRiverBankSand = true;
      }
    }
  }

  // 2. River Channels & Waterfall Lip/Drop Carving
  for (let i = 0; i < bucket.segments.length; i++) {
    const seg = bucket.segments[i];
    if (worldX < seg.minX || worldX > seg.maxX || worldZ < seg.minZ || worldZ > seg.maxZ) {
      continue;
    }
    const lenSq = seg.dx * seg.dx + seg.dz * seg.dz;
    const { distSq, t } = distanceToSegmentSq(worldX, worldZ, seg.x0, seg.z0, seg.dx, seg.dz, lenSq);
    const width = seg.width0 * (1 - t) + seg.width1 * t;
    const outerRadius = width * 1.48;
    if (distSq > outerRadius * outerRadius) continue;

    const dist = Math.sqrt(distSq);
    const bankT = smoothstep(width * 0.52, outerRadius, dist);
    const channelSupport = 1 - bankT;

    // For a waterfall segment, hold upper plateau cliff smoothly until t = 0.40, then drop cleanly!
    let localSurfY: number;
    if (seg.isWaterfall) {
      const dropT = smoothstep(0.36, 0.56, t);
      localSurfY = seg.surfaceY0 * (1 - dropT) + seg.surfaceY1 * dropT;
    } else {
      localSurfY = seg.surfaceY0 * (1 - t) + seg.surfaceY1 * t;
    }

    const uShape = 1 - clamp(dist / Math.max(1, width), 0, 1);
    const targetCarveY = localSurfY - seg.bedDepth * (0.28 + uShape * 0.72);
    const desiredY =
      dist <= width
        ? targetCarveY
        : localSurfY + (dist - width) * 0.55;

    if (desiredY < elev) {
      elev = elev * (1 - channelSupport) + desiredY * channelSupport;
    }
    if (dist <= width * 1.04) {
      inChannel = true;
    } else if (dist <= width * 1.36) {
      isRiverBankSand = true;
    }
  }

  // 3. Waterfall Plunge Pools (deep sunken pool at cliff base)
  for (let i = 0; i < bucket.waterfalls.length; i++) {
    const wf = bucket.waterfalls[i];
    const dx = worldX - wf.bottomX;
    const dz = worldZ - wf.bottomZ;
    const r = Math.hypot(dx, dz);
    if (r < wf.plungeRadius * 1.35) {
      const poolShape = 1 - smoothstep(wf.plungeRadius * 0.3, wf.plungeRadius * 1.35, r);
      const targetPoolY = wf.plungeBedY + smoothstep(0, wf.plungeRadius, r) * (wf.bottomY - wf.plungeBedY);
      if (targetPoolY < elev) {
        elev = elev * (1 - poolShape) + targetPoolY * poolShape;
      }
      if (r <= wf.plungeRadius) {
        inChannel = true;
        inPlungePool = true;
      }
    }
  }

  return {
    elevation: elev,
    inChannel,
    inPlungePool,
    isRiverBankSand,
    isMarshBed,
  };
}

/**
 * Unified real-time water volume query at `(worldX, worldZ)` used by:
 * - Character water physics (buoyancy, swim, dive, currents, oxygen/pressure)
 * - Camera underwater atmosphere (depth fog, absorption tint, particles)
 * - Aquatic vegetation placement & ecological bounds
 * - Audio splash & waterfall proximity
 */
export function sampleWaterVolumeAt(
  worldX: number,
  worldZ: number,
  elapsed: number,
  model: MacroTectonicModel,
  terrainElev: number,
  sampleBaseElev: BaseElevationSampler,
): WaterVolumeSample {
  const hydro = getOrBuildWorldHydrology(model, sampleBaseElev);
  const cx = Math.floor(worldX / hydro.cellSize);
  const cz = Math.floor(worldZ / hydro.cellSize);
  const bucket = hydro.buckets.get(cellKey(cx, cz));

  // 1. Check inland waterfalls & plunge pools first (highest priority dynamic feature)
  if (bucket) {
    for (let i = 0; i < bucket.waterfalls.length; i++) {
      const wf = bucket.waterfalls[i];
      // Check waterfall curtain zone between top and bottom
      const abx = wf.bottomX - wf.topX;
      const abz = wf.bottomZ - wf.topZ;
      const lenSq = abx * abx + abz * abz;
      const proj = lenSq > 1e-4 ? clamp(((worldX - wf.topX) * abx + (worldZ - wf.topZ) * abz) / lenSq, 0, 1) : 0;
      const cxPt = wf.topX + abx * proj;
      const czPt = wf.topZ + abz * proj;
      const latDist = Math.hypot(worldX - cxPt, worldZ - czPt);

      if (latDist <= wf.width * 0.62 && proj > 0.02 && proj < 0.98) {
        const curtainY = wf.topY * (1 - proj) + wf.bottomY * proj;
        const depth = Math.max(0.8, curtainY - terrainElev);
        return {
          hasWater: true,
          waterType: 'waterfall',
          surfaceY: curtainY,
          baseSurfaceY: curtainY,
          bedY: terrainElev,
          depth,
          salinity: 0,
          turbidity: 0.42,
          clarity: 0.58,
          currentX: wf.dirX * 3.8,
          currentY: -5.2,
          currentZ: wf.dirZ * 3.8,
          currentSpeed: 4.5,
          turbulence: 0.95,
          tideOffset: 0,
          isWaterfall: true,
          waterfallDropHeight: wf.dropHeight,
          shoreDistance: Math.max(0, wf.width * 0.62 - latDist),
          shallowColor: [0.58, 0.86, 0.94],
          deepColor: [0.16, 0.52, 0.66],
          fogColor: [0.18, 0.48, 0.58],
        };
      }

      // Check plunge pool at waterfall base
      const plungeDist = Math.hypot(worldX - wf.bottomX, worldZ - wf.bottomZ);
      if (plungeDist <= wf.plungeRadius && wf.bottomY > terrainElev + 0.08) {
        const bob = Math.sin(elapsed * 4.2 + plungeDist * 0.5) * 0.14;
        const outAngle = Math.atan2(worldZ - wf.bottomZ, worldX - wf.bottomX);
        const pushSpeed = (1 - plungeDist / wf.plungeRadius) * 2.2;
        const depth = Math.max(0, wf.bottomY + bob - terrainElev);
        return {
          hasWater: true,
          waterType: 'river',
          surfaceY: wf.bottomY + bob,
          baseSurfaceY: wf.bottomY,
          bedY: terrainElev,
          depth,
          salinity: 0,
          turbidity: 0.34,
          clarity: 0.66,
          currentX: wf.dirX * 1.4 + Math.cos(outAngle) * pushSpeed,
          currentY: plungeDist < wf.plungeRadius * 0.35 ? -1.4 : 0,
          currentZ: wf.dirZ * 1.4 + Math.sin(outAngle) * pushSpeed,
          currentSpeed: 2.1,
          turbulence: 0.78,
          tideOffset: 0,
          isWaterfall: false,
          waterfallDropHeight: wf.dropHeight,
          shoreDistance: Math.max(0, wf.plungeRadius - plungeDist),
          shallowColor: [0.22, 0.68, 0.72],
          deepColor: [0.06, 0.34, 0.44],
          fogColor: [0.07, 0.34, 0.42],
        };
      }
    }

    // 2. Check inland lakes & marshes before river segments so river mouths draining into
    // delta marshes (e.g. Pântanos Velkar) or terminal lakes preserve lake/marsh identity
    for (let i = 0; i < bucket.lakes.length; i++) {
      const lake = bucket.lakes[i];
      if (worldX < lake.minX || worldX > lake.maxX || worldZ < lake.minZ || worldZ > lake.maxZ) {
        continue;
      }
      const dx = worldX - lake.centerX;
      const dz = worldZ - lake.centerZ;
      const lx = dx * lake.cosRot + dz * lake.sinRot;
      const lz = -dx * lake.sinRot + dz * lake.cosRot;
      const wobble =
        gradientNoise2D(worldX * 0.032, worldZ * 0.032, hydro.seedNum + 701) * 0.16;
      const normR = Math.hypot(lx / lake.radiusX, lz / lake.radiusZ) + wobble;

      if (normR <= 1.06 && lake.surfaceY > terrainElev + 0.06) {
        const ripple = Math.sin(elapsed * 1.45 + worldX * 0.14 - worldZ * 0.12) * 0.03;
        const surfaceY = lake.surfaceY + ripple;
        const depth = Math.max(0, surfaceY - terrainElev);
        const shoreDistance = Math.max(0, (1 - normR) * Math.min(lake.radiusX, lake.radiusZ));
        const isMarsh = lake.waterType === 'marsh';

        const lakePalette = getRegionalLakePalette(lake.continentIndex, isMarsh);

        return {
          hasWater: true,
          waterType: lake.waterType,
          surfaceY,
          baseSurfaceY: lake.surfaceY,
          bedY: terrainElev,
          depth,
          salinity: lake.salinity,
          turbidity: lake.turbidity,
          clarity: 1 - lake.turbidity,
          currentX: 0,
          currentY: 0,
          currentZ: 0,
          currentSpeed: 0.05,
          turbulence: 0.08,
          tideOffset: 0,
          isWaterfall: false,
          waterfallDropHeight: 0,
          shoreDistance,
          shallowColor: lakePalette.shallowColor,
          deepColor: lakePalette.deepColor,
          fogColor: lakePalette.fogColor,
        };
      }
    }

    // 3. Check inland rivers
    for (let i = 0; i < bucket.segments.length; i++) {
      const seg = bucket.segments[i];
      if (worldX < seg.minX || worldX > seg.maxX || worldZ < seg.minZ || worldZ > seg.maxZ) {
        continue;
      }
      const lenSq = seg.dx * seg.dx + seg.dz * seg.dz;
      const { distSq, t } = distanceToSegmentSq(worldX, worldZ, seg.x0, seg.z0, seg.dx, seg.dz, lenSq);
      const width = seg.width0 * (1 - t) + seg.width1 * t;
      if (distSq > width * width) continue;

      const baseSurfY = seg.isWaterfall
        ? seg.surfaceY0 * (1 - smoothstep(0.36, 0.56, t)) + seg.surfaceY1 * smoothstep(0.36, 0.56, t)
        : seg.surfaceY0 * (1 - t) + seg.surfaceY1 * t;

      // Never report inland river water above surrounding ground unless within carved channel (> 0.08m depth)
      if (baseSurfY <= terrainElev + 0.08) continue;

      const dist = Math.sqrt(distSq);
      const ripple = Math.sin(elapsed * 3.1 + worldX * 0.25 + worldZ * 0.22) * (seg.isRapid ? 0.09 : 0.035);
      const surfaceY = baseSurfY + ripple;
      const depth = Math.max(0, surfaceY - terrainElev);
      const estuaryT = baseSurfY < 1.2 ? 1 - clamp(baseSurfY / 1.2, 0, 1) : 0;
      const centerFactor = 1 - clamp(dist / Math.max(1, width), 0, 1) * 0.38;

      return {
        hasWater: true,
        waterType: 'river',
        surfaceY,
        baseSurfaceY: baseSurfY,
        bedY: terrainElev,
        depth,
        salinity: estuaryT * 0.35,
        turbidity: seg.turbidity,
        clarity: 1 - seg.turbidity,
        currentX: seg.dirX * seg.flowSpeed * centerFactor,
        currentY: 0,
        currentZ: seg.dirZ * seg.flowSpeed * centerFactor,
        currentSpeed: seg.flowSpeed * centerFactor,
        turbulence: seg.isRapid ? 0.65 : 0.24,
        tideOffset: 0,
        isWaterfall: false,
        waterfallDropHeight: 0,
        shoreDistance: Math.max(0, width - dist),
        shallowColor: [0.16, 0.62, 0.58],
        deepColor: [0.05, 0.32, 0.36],
        fogColor: [0.06, 0.28, 0.32],
      };
    }
  }

  // 4. Global Ocean & Coastal Seas (SEA_LEVEL = 0)
  const tideOffset = computeOceanTideOffset(worldX, worldZ, elapsed);
  const roughOceanDepth = Math.max(0, SEA_LEVEL + tideOffset - terrainElev);
  const animatedSurfY = sampleOceanWaveSurfaceY(worldX, worldZ, roughOceanDepth, elapsed);

  if (terrainElev < animatedSurfY - 0.04) {
    const depth = Math.max(0, animatedSurfY - terrainElev);
    const isCoastalSea = depth < 28;
    // Large-scale gentle marine currents
    const gyreAngle =
      fbm2D(worldX * 0.00045, worldZ * 0.00045, hydro.seedNum + 811, 2) * Math.PI * 2;
    const baseCur = isCoastalSea ? 0.35 + clamp(depth / 28, 0, 1) * 0.45 : 0.85;
    const shoreDist = isCoastalSea ? depth * 2.2 : 80;
    const turbidity = isCoastalSea ? 0.12 : 0.08;
    const marinePalette = getRegionalMarinePalette(worldX, worldZ, model);

    return {
      hasWater: true,
      waterType: isCoastalSea ? 'sea' : 'ocean',
      surfaceY: animatedSurfY,
      baseSurfaceY: SEA_LEVEL,
      bedY: terrainElev,
      depth,
      salinity: isCoastalSea ? 0.88 : 1.0,
      turbidity,
      clarity: 1 - turbidity,
      currentX: Math.cos(gyreAngle) * baseCur,
      currentY: 0,
      currentZ: Math.sin(gyreAngle) * baseCur,
      currentSpeed: baseCur,
      turbulence: isCoastalSea ? 0.28 : 0.18,
      tideOffset,
      isWaterfall: false,
      waterfallDropHeight: 0,
      shoreDistance: shoreDist,
      shallowColor: marinePalette.shallowColor,
      deepColor: marinePalette.deepColor,
      fogColor: marinePalette.fogColor,
    };
  }

  return {
    hasWater: false,
    waterType: 'none',
    surfaceY: SEA_LEVEL,
    baseSurfaceY: SEA_LEVEL,
    bedY: terrainElev,
    depth: 0,
    salinity: 0,
    turbidity: 0,
    clarity: 1,
    currentX: 0,
    currentY: 0,
    currentZ: 0,
    currentSpeed: 0,
    turbulence: 0,
    tideOffset,
    isWaterfall: false,
    waterfallDropHeight: 0,
    shoreDistance: 0,
    shallowColor: [0.14, 0.64, 0.68],
    deepColor: [0.02, 0.14, 0.31],
    fogColor: [0.03, 0.18, 0.31],
  };
}
