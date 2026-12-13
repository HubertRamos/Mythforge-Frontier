import {
  distanceToPolylineSq,
  evaluateContinentalMask,
  MacroTectonicModel,
  PolylineCurve,
} from './continentGenerator';
import {
  evaluateHydrologyTerrainCarve,
  getOrBuildWorldHydrology,
  sampleWaterVolumeAt,
  WaterVolumeSample,
  WorldHydrologyModel,
} from './hydrologyGenerator';
import { fbm2D, gradientNoise2D, ridgedFbm2D, smoothstep } from './prng';
import {
  DEFAULT_WORLD_SEED,
  LandformType,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  SEA_LEVEL,
  VoxelMaterialId,
} from './worldConfig';

export interface GeoSample {
  worldX: number;
  worldZ: number;
  elevation: number;
  continentalness: number;
  tectonicStress: number;
  volcanicActivity: number;
  hydrologyPotential: number;
  isHydrothermal: boolean;
  isOcean: boolean;
  oceanDepth: number;
  continentId: string | null;
  continentIndex: number;
  landform: LandformType;
  surfaceMaterial: VoxelMaterialId;
  subsurfaceMaterial: VoxelMaterialId;
}

interface EllipticalFeature {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cosRot: number;
  sinRot: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  innerT: number;
  outerT: number;
  targetHeight: number;
  blendStrength: number;
  undulationAmp: number;
  isBasin: boolean;
}

interface GeologyRegionCache {
  isDefaultSeed: boolean;
  seedVarA: number;
  seedVarB: number;
  seedVarC: number;

  // Continent 0: Valdris Magna
  valdrisCordillera: PolylineCurve;
  valdrisNorthRim: PolylineCurve;
  valdrisBaciaAuren: EllipticalFeature;
  valdrisCamposEdras: EllipticalFeature;
  valdrisLythienHills: EllipticalFeature;

  // Continent 1: Kaelthar Arco
  kaeltharAltosKharumRidge: PolylineCurve;
  kaeltharAltosKharumPlateau: EllipticalFeature;
  kaeltharTerrasSairath: EllipticalFeature;
  kaeltharBaciaNamar: EllipticalFeature;
  kaeltharPantanosVelkar: EllipticalFeature;
  kaeltharSelvasOrun: EllipticalFeature;

  // Continent 2: Orodun Platô
  orodunCordilleraOeste: PolylineCurve;
  orodunPlanaltoOros: EllipticalFeature;
  orodunSavanasTharum: EllipticalFeature;
  orodunBaciaSular: EllipticalFeature;
  orodunValeKord: PolylineCurve;
  orodunEastKordRidge: PolylineCurve;

  // Continent 3: Ignis Bastion
  ignisPlaniciesIgnara: EllipticalFeature;
  ignisCamposVhar: EllipticalFeature;
  ignisGeothermalBasin: EllipticalFeature;
  ignisLagosEmber: readonly EllipticalFeature[];

  // Continent 4: Skarnhal Fiordes
  skarnhalNorthMassif: PolylineCurve;
  skarnhalAltosHaldren: PolylineCurve;
  skarnhalTaigaNyr: EllipticalFeature;
  skarnhalGlacialValleys: readonly PolylineCurve[];

  // Secondary landmasses (continentIndex === -1)
  eryndorCenter: { x: number; z: number; boundingRadius: number };
  eryndorRidge: PolylineCurve;
  eryndorValley: EllipticalFeature;

  veyrCenter: { x: number; z: number; boundingRadius: number };
  veyrPlateau: EllipticalFeature;
  veyrNorthCrest: PolylineCurve;
  veyrSouthCrest: PolylineCurve;
  veyrBasin: EllipticalFeature;
}

const MAP_SPAN_X = 8480;
const MAP_SPAN_Z = 4770;

const CANONICAL_CORE_UV: readonly (readonly [number, number, number])[] = [
  [0.300, 0.320, 1.32], // 0: Valdris Magna
  [0.648, 0.680, 1.08], // 1: Kaelthar Arco
  [0.200, 0.715, 0.88], // 2: Orodun Platô
  [0.875, 0.775, 0.62], // 3: Ignis Bastion
  [0.785, 0.245, 0.85], // 4: Skarnhal Fiordes
];

const CANONICAL_SECONDARY_UV: readonly (readonly [number, number])[] = [
  [0.360, 0.628], // 0: Eryndor
  [0.784, 0.476], // 1: Veyr
];

const GEOLOGY_REGION_CACHE = new WeakMap<MacroTectonicModel, GeologyRegionCache>();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function uvRaw(u: number, v: number): { x: number; z: number } {
  return {
    x: (u - 0.5) * MAP_SPAN_X,
    z: (v - 0.5) * MAP_SPAN_Z,
  };
}

function makeContinentMapper(
  model: MacroTectonicModel,
  ci: number,
  shiftX = 0,
  shiftZ = 0,
): (u: number, v: number) => { x: number; z: number } {
  const cont = model.continents[ci];
  const [cu, cv, baseScale] = CANONICAL_CORE_UV[ci];
  const canon = uvRaw(cu, cv);
  const relScale = cont ? cont.baseScale / baseScale : 1;
  const cx = (cont?.centerX ?? canon.x) + shiftX;
  const cz = (cont?.centerZ ?? canon.z) + shiftZ;
  return (u: number, v: number) => {
    const raw = uvRaw(u, v);
    return {
      x: cx + (raw.x - canon.x) * relScale,
      z: cz + (raw.z - canon.z) * relScale,
    };
  };
}

function makeSecondaryMapper(
  model: MacroTectonicModel,
  si: number,
): (u: number, v: number) => { x: number; z: number } {
  const sec = model.secondaryLandmasses[si];
  const [su, sv] = CANONICAL_SECONDARY_UV[si];
  const canon = uvRaw(su, sv);
  const cx = sec?.centerX ?? canon.x;
  const cz = sec?.centerZ ?? canon.z;
  return (u: number, v: number) => {
    const raw = uvRaw(u, v);
    return {
      x: cx + (raw.x - canon.x),
      z: cz + (raw.z - canon.z),
    };
  };
}

function makeCurve(
  points: { x: number; z: number }[],
  width: number,
  intensity: number,
): PolylineCurve {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const pad = width * 1.65;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    points,
    minX: minX - pad,
    maxX: maxX + pad,
    minZ: minZ - pad,
    maxZ: maxZ + pad,
    width,
    intensity,
  };
}

function makeEllipse(
  center: { x: number; z: number },
  rx: number,
  rz: number,
  rotRad: number,
  innerT: number,
  outerT: number,
  targetHeight: number,
  blendStrength: number,
  undulationAmp: number,
  isBasin = false,
): EllipticalFeature {
  const maxR = Math.max(rx, rz) * outerT + 40;
  return {
    x: center.x,
    z: center.z,
    rx,
    rz,
    cosRot: Math.cos(rotRad),
    sinRot: Math.sin(rotRad),
    minX: center.x - maxR,
    maxX: center.x + maxR,
    minZ: center.z - maxR,
    maxZ: center.z + maxR,
    innerT,
    outerT,
    targetHeight,
    blendStrength,
    undulationAmp,
    isBasin,
  };
}

function evalEllipticalWeight(
  wx: number,
  wz: number,
  f: EllipticalFeature,
  warp = 0,
): { weight: number; normDist: number } {
  if (wx < f.minX || wx > f.maxX || wz < f.minZ || wz > f.maxZ) {
    return { weight: 0, normDist: 99 };
  }
  const dx = wx - f.x;
  const dz = wz - f.z;
  const lx = dx * f.cosRot + dz * f.sinRot;
  const lz = -dx * f.sinRot + dz * f.cosRot;
  const normDist = Math.hypot(lx / f.rx, lz / f.rz) + warp;
  if (normDist >= f.outerT) {
    return { weight: 0, normDist };
  }
  const weight = (1 - smoothstep(f.innerT, f.outerT, normDist)) * f.blendStrength;
  return { weight, normDist };
}

function getOrBuildGeologyRegions(model: MacroTectonicModel): GeologyRegionCache {
  const cached = GEOLOGY_REGION_CACHE.get(model);
  if (cached) return cached;

  const isDefaultSeed =
    model.seedString.trim() === DEFAULT_WORLD_SEED || model.seedString.trim() === '';
  const seed = model.seedNum;
  const seedVarA = isDefaultSeed ? 0 : ((seed % 997) / 997 - 0.5) * 2;
  const seedVarB = isDefaultSeed ? 0 : (((seed >> 5) % 991) / 991 - 0.5) * 2;
  const seedVarC = isDefaultSeed ? 0 : (((seed >> 11) % 983) / 983 - 0.5) * 2;

  const mValdris = makeContinentMapper(model, 0, seedVarA * 24, seedVarB * 18);
  const mKaelthar = makeContinentMapper(model, 1, seedVarB * 24, seedVarC * 18);
  const mOrodun = makeContinentMapper(model, 2, seedVarC * 22, seedVarA * 18);
  const mIgnis = makeContinentMapper(model, 3, seedVarA * 14, seedVarC * 14);
  const mSkarnhal = makeContinentMapper(model, 4, seedVarB * 22, seedVarA * 16);
  const mEryndor = makeSecondaryMapper(model, 0);
  const mVeyr = makeSecondaryMapper(model, 1);

  // ---------------------------------------------------------------------------
  // 1. VALDRIS MAGNA (NW)
  // ---------------------------------------------------------------------------
  const valdrisCordillera = makeCurve(
    [
      mValdris(0.194, 0.140),
      mValdris(0.178, 0.212),
      mValdris(0.184, 0.282),
      mValdris(0.192, 0.358),
      mValdris(0.174, 0.432),
      mValdris(0.186, 0.492),
    ],
    215,
    1.04,
  );
  const valdrisNorthRim = makeCurve(
    [
      mValdris(0.286, 0.160),
      mValdris(0.324, 0.184),
      mValdris(0.370, 0.168),
      mValdris(0.394, 0.185),
    ],
    132,
    0.64,
  );
  const valdrisBaciaAuren = makeEllipse(
    mValdris(0.278, 0.210),
    360,
    245,
    0.18,
    0.34,
    1.15,
    7.5,
    0.92,
    2.4,
    true,
  );
  const valdrisCamposEdras = makeEllipse(
    mValdris(0.362, 0.320),
    510,
    350,
    -0.08,
    0.44,
    1.20,
    16.0 + seedVarA * 2.0,
    0.92,
    4.0,
    false,
  );
  const valdrisLythienHills = makeEllipse(
    mValdris(0.358, 0.445),
    420,
    255,
    0.35,
    0.26,
    1.18,
    28.5 + seedVarB * 3.0,
    0.85,
    8.5,
    false,
  );

  // ---------------------------------------------------------------------------
  // 2. KAELTHAR ARCO (Center-SE)
  // ---------------------------------------------------------------------------
  const kaeltharAltosKharumRidge = makeCurve(
    [
      mKaelthar(0.660, 0.565),
      mKaelthar(0.695, 0.602),
      mKaelthar(0.735, 0.642),
      mKaelthar(0.752, 0.682),
    ],
    175,
    0.94,
  );
  const kaeltharAltosKharumPlateau = makeEllipse(
    mKaelthar(0.695, 0.620),
    365,
    235,
    0.46,
    0.42,
    1.15,
    66 + seedVarB * 4,
    0.95,
    4.5,
    false,
  );
  const kaeltharTerrasSairath = makeEllipse(
    mKaelthar(0.695, 0.775),
    560,
    295,
    -0.25,
    0.45,
    1.25,
    13.5 + seedVarC * 2.5,
    0.92,
    3.0,
    false,
  );
  const kaeltharBaciaNamar = makeEllipse(
    mKaelthar(0.630, 0.708),
    310,
    210,
    -0.32,
    0.28,
    1.18,
    9.0,
    0.92,
    2.6,
    true,
  );
  const kaeltharPantanosVelkar = makeEllipse(
    mKaelthar(0.555, 0.645),
    365,
    215,
    0.24,
    0.36,
    1.18,
    2.8,
    0.96,
    1.4,
    true,
  );
  const kaeltharSelvasOrun = makeEllipse(
    mKaelthar(0.495, 0.785),
    460,
    340,
    -0.55,
    0.32,
    1.22,
    25.5 + seedVarA * 3,
    0.85,
    9.0,
    false,
  );

  // ---------------------------------------------------------------------------
  // 3. ORODUN PLATÔ (SW)
  // ---------------------------------------------------------------------------
  const orodunCordilleraOeste = makeCurve(
    [
      mOrodun(0.140, 0.625),
      mOrodun(0.136, 0.695),
      mOrodun(0.146, 0.768),
      mOrodun(0.172, 0.822),
    ],
    145,
    0.95,
  );
  const orodunPlanaltoOros = makeEllipse(
    mOrodun(0.194, 0.665),
    350,
    228,
    -0.18,
    0.68, // Sharp flat-topped mesa plateau core
    1.03, // Crisp sloped escarpment drop between 0.68 and 1.03
    76 + seedVarA * 4,
    0.98,
    3.4,
    false,
  );
  const orodunSavanasTharum = makeEllipse(
    mOrodun(0.258, 0.668),
    265,
    190,
    0.22,
    0.34,
    1.18,
    25.5 + seedVarB * 2.5,
    0.88,
    5.5,
    false,
  );
  const orodunBaciaSular = makeEllipse(
    mOrodun(0.242, 0.736),
    255,
    145,
    0.1,
    0.32,
    1.12,
    8.5,
    0.94,
    2.4,
    true,
  );
  const orodunValeKord = makeCurve(
    [
      mOrodun(0.178, 0.790),
      mOrodun(0.205, 0.825),
      mOrodun(0.222, 0.875),
    ],
    130,
    1.05,
  );
  const orodunEastKordRidge = makeCurve(
    [
      mOrodun(0.252, 0.778),
      mOrodun(0.264, 0.818),
      mOrodun(0.244, 0.854),
    ],
    125,
    0.65,
  );

  // ---------------------------------------------------------------------------
  // 4. IGNIS BASTION (SE)
  // ---------------------------------------------------------------------------
  const ignisPlaniciesIgnara = makeEllipse(
    mIgnis(0.832, 0.725),
    250,
    185,
    -0.3,
    0.34,
    1.16,
    12.5 + seedVarC * 2,
    0.90,
    3.4,
    false,
  );
  const ignisCamposVhar = makeEllipse(
    mIgnis(0.912, 0.742),
    245,
    185,
    0.28,
    0.42,
    1.12,
    46 + seedVarB * 4,
    0.92,
    9.5,
    false,
  );
  const ignisGeothermalBasin = makeEllipse(
    mIgnis(0.912, 0.828),
    210,
    155,
    -0.4,
    0.32,
    1.14,
    7.0,
    0.90,
    2.5,
    true,
  );
  const ignisLagosEmber: EllipticalFeature[] = [
    makeEllipse(mIgnis(0.836, 0.852), 115, 88, 0.25, 0.28, 1.05, 2.2, 0.96, 1.2, true),
    makeEllipse(mIgnis(0.868, 0.852), 105, 82, -0.35, 0.28, 1.05, 2.8, 0.96, 1.2, true),
  ];

  // ---------------------------------------------------------------------------
  // 5. SKARNHAL FIORDES (NE)
  // ---------------------------------------------------------------------------
  const skarnhalNorthMassif = makeCurve(
    [
      mSkarnhal(0.692, 0.188),
      mSkarnhal(0.746, 0.155),
      mSkarnhal(0.816, 0.152),
      mSkarnhal(0.878, 0.178),
    ],
    180,
    1.02,
  );
  const skarnhalAltosHaldren = makeCurve(
    [
      mSkarnhal(0.888, 0.188),
      mSkarnhal(0.908, 0.252),
      mSkarnhal(0.918, 0.338),
    ],
    162,
    0.96,
  );
  const skarnhalTaigaNyr = makeEllipse(
    mSkarnhal(0.752, 0.268),
    620,
    260,
    -0.08,
    0.45,
    1.22,
    16.5 + seedVarA * 2.2,
    0.90,
    4.5,
    false,
  );
  const skarnhalGlacialValleys: PolylineCurve[] = [
    makeCurve(
      [mSkarnhal(0.735, 0.205), mSkarnhal(0.708, 0.252), mSkarnhal(0.680, 0.295)],
      115,
      0.85,
    ),
    makeCurve(
      [mSkarnhal(0.818, 0.215), mSkarnhal(0.805, 0.275), mSkarnhal(0.808, 0.325)],
      115,
      0.92,
    ),
  ];

  // ---------------------------------------------------------------------------
  // 6. SECONDARY LANDMASSES: ERYNDOR & VEYR (Independent from 5 main continents)
  // ---------------------------------------------------------------------------
  const erySec = model.secondaryLandmasses[0];
  const eryndorCenter = {
    x: erySec?.centerX ?? uvRaw(0.360, 0.628).x,
    z: erySec?.centerZ ?? uvRaw(0.360, 0.628).z,
    boundingRadius: erySec?.boundingRadius ?? 720,
  };
  const eryndorRidge = makeCurve(
    [mEryndor(0.348, 0.598), mEryndor(0.344, 0.630), mEryndor(0.352, 0.658)],
    115,
    0.84,
  );
  const eryndorValley = makeEllipse(
    mEryndor(0.372, 0.632),
    155,
    120,
    0.35,
    0.28,
    1.15,
    14.5,
    0.84,
    3.5,
    true,
  );

  const veyrSec = model.secondaryLandmasses[1];
  const veyrCenter = {
    x: veyrSec?.centerX ?? uvRaw(0.784, 0.476).x,
    z: veyrSec?.centerZ ?? uvRaw(0.784, 0.476).z,
    boundingRadius: veyrSec?.boundingRadius ?? 720,
  };
  const veyrPlateau = makeEllipse(
    mVeyr(0.786, 0.466),
    245,
    154,
    -0.14,
    0.58,
    1.08,
    42 + seedVarB * 3,
    0.94,
    4.0,
    false,
  );
  const veyrNorthCrest = makeCurve(
    [mVeyr(0.774, 0.432), mVeyr(0.802, 0.436), mVeyr(0.822, 0.456)],
    98,
    0.78,
  );
  const veyrSouthCrest = makeCurve(
    [mVeyr(0.754, 0.468), mVeyr(0.764, 0.496)],
    84,
    0.64,
  );
  const veyrBasin = makeEllipse(
    mVeyr(0.778, 0.504),
    125,
    88,
    0.2,
    0.30,
    1.12,
    9.5,
    0.88,
    2.2,
    true,
  );

  const cache: GeologyRegionCache = {
    isDefaultSeed,
    seedVarA,
    seedVarB,
    seedVarC,
    valdrisCordillera,
    valdrisNorthRim,
    valdrisBaciaAuren,
    valdrisCamposEdras,
    valdrisLythienHills,
    kaeltharAltosKharumRidge,
    kaeltharAltosKharumPlateau,
    kaeltharTerrasSairath,
    kaeltharBaciaNamar,
    kaeltharPantanosVelkar,
    kaeltharSelvasOrun,
    orodunCordilleraOeste,
    orodunPlanaltoOros,
    orodunSavanasTharum,
    orodunBaciaSular,
    orodunValeKord,
    orodunEastKordRidge,
    ignisPlaniciesIgnara,
    ignisCamposVhar,
    ignisGeothermalBasin,
    ignisLagosEmber,
    skarnhalNorthMassif,
    skarnhalAltosHaldren,
    skarnhalTaigaNyr,
    skarnhalGlacialValleys,
    eryndorCenter,
    eryndorRidge,
    eryndorValley,
    veyrCenter,
    veyrPlateau,
    veyrNorthCrest,
    veyrSouthCrest,
    veyrBasin,
  };
  GEOLOGY_REGION_CACHE.set(model, cache);
  return cache;
}

function evalCordilleraBoost(
  wx: number,
  wz: number,
  curve: PolylineCurve,
  landSupport: number,
  ridgedMacro: number,
  ridgedLocal: number,
  regionalFbm: number,
  peakAmp: number,
  foothillAmp: number,
): { boost: number; stress: number; foothill: number } {
  if (wx < curve.minX || wx > curve.maxX || wz < curve.minZ || wz > curve.maxZ) {
    return { boost: 0, stress: 0, foothill: 0 };
  }
  const { distSq, t } = distanceToPolylineSq(wx, wz, curve);
  const foothillR = curve.width * 1.55;
  if (distSq >= foothillR * foothillR) {
    return { boost: 0, stress: 0, foothill: 0 };
  }
  const d = Math.sqrt(distSq);
  // Natural passes & saddles along the mountain spine strike
  const strikeMod = 0.72 + 0.28 * Math.sin(t * Math.PI * 3.4 + regionalFbm * 1.8);
  const coreR = curve.width * 0.78;
  const coreProx = d < coreR ? 1 - smoothstep(0, coreR, d) : 0;
  const foothillProx = 1 - smoothstep(0, foothillR, d);
  const coreShape = coreProx * coreProx * (0.62 + ridgedMacro * 0.56 + ridgedLocal * 0.22);
  const foothillShape = foothillProx * (0.48 + (regionalFbm * 0.5 + 0.5) * 0.52);

  const boost =
    landSupport *
    curve.intensity *
    (coreShape * peakAmp * strikeMod + foothillShape * foothillAmp);
  return {
    boost,
    stress: coreProx * curve.intensity,
    foothill: foothillProx * curve.intensity,
  };
}

/**
 * Evaluates raw pre-hydrology terrain relief for routing rivers and anchoring lake rims.
 */
function sampleGeographyCore(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
  applyHydrologyCarve: boolean,
): GeoSample {
  const seed = model.seedNum;
  const reg = getOrBuildGeologyRegions(model);
  const mask = evaluateContinentalMask(worldX, worldZ, model);
  const cont = mask.continentalness;
  const wx = mask.warpedX;
  const wz = mask.warpedZ;

  // Multi-scale coherent geological noise
  const regionalFbm = fbm2D(worldX * 0.0017, worldZ * 0.0017, seed + 1103, 4);
  const localHill = fbm2D(worldX * 0.0068, worldZ * 0.0068, seed + 1307, 3);
  const microDetail = gradientNoise2D(worldX * 0.026, worldZ * 0.026, seed + 1609);
  const ridgedMacro = ridgedFbm2D(wx * 0.0025, wz * 0.0025, seed + 1901, 4);
  const ridgedLocal = ridgedFbm2D(worldX * 0.0082, worldZ * 0.0082, seed + 2203, 3);
  const featureWarp = regionalFbm * 0.095 + localHill * 0.04;

  // Deep Ocean vs Central Ocean differentiation (North/South/Outer edges sink deeper)
  const uNorm = worldX / MAP_SPAN_X + 0.5;
  const vNorm = worldZ / MAP_SPAN_Z + 0.5;
  const outerNS = smoothstep(0.24, 0.04, vNorm) + smoothstep(0.76, 0.96, vNorm);
  const outerEW = smoothstep(0.14, 0.02, uNorm) + smoothstep(0.87, 0.98, uNorm);
  const outerSEBasin =
    smoothstep(0.74, 0.90, vNorm) * smoothstep(0.45, 0.74, uNorm) * 0.92;
  const deepOceanFactor = clamp(Math.max(outerNS, outerEW, outerSEBasin), 0, 1);

  // 1. Base Continental Shelf -> Slope -> Central / Deep Abyssal Plain curve
  let elevation: number;
  if (cont >= 0) {
    // Clean, habitable coastal rise: smooth shore (0.4..4m) -> gentle inland baseline (9..26m)
    const coastRise = smoothstep(0.0, 0.08, cont);
    const inland = smoothstep(0.06, 0.56, cont);
    const rawLand =
      0.45 +
      coastRise * 4.5 +
      inland * 17.5 +
      regionalFbm * (2.2 + inland * 3.4) +
      localHill * (1.2 + inland * 2.2) +
      microDetail * 0.7;
    // Keep Stage-1 coastlines intact above sea level
    elevation = Math.max(cont > 0.015 ? 0.35 : 0.08, rawLand);
  } else if (cont > -0.105) {
    // Continental Shelf (0m down to -21m hugging continents & islands)
    const shelfT = smoothstep(0.0, -0.105, cont);
    const shelfBar = localHill * 1.6 + microDetail * 0.5;
    elevation = -1.0 - shelfT * (19.5 + deepOceanFactor * 3.5) + shelfBar * smoothstep(0.0, 0.35, shelfT);
  } else {
    // Continental Slope (-21m to -68m) -> Central Abyssal Plain (-62..-88m) vs Deep Ocean (-96..-134m)
    const slopeT = smoothstep(-0.105, -0.245, cont);
    const abyssTarget = -64 - deepOceanFactor * 42;
    const abyssNoise = regionalFbm * (8.0 + deepOceanFactor * 5.0) + localHill * 3.2 + microDetail * 1.1;
    elevation = -20.5 + slopeT * (abyssTarget + 20.5) + abyssNoise;
  }

  // Apply archipelago island boost (Coroa Partida, Arquipélago das Cinzas, oceanic islets)
  if (mask.islandElevationBoost > 0) {
    elevation = Math.max(elevation, mask.islandElevationBoost - 3.5 + localHill * 2.8);
  }

  let tectonicStress = 0;
  let valleyFactor = 0;
  let plateauFactor = 0;
  let volcanicActivity = 0;
  if (mask.islandIsVolcanic) {
    // Vary volcanic activity across Arquipélago das Cinzas so active cones/craters contrast with cooled green aprons
    const islandCoolNoise = fbm2D(worldX * 0.0044, worldZ * 0.0044, seed + 4711, 2) * 0.5 + 0.5;
    const heightHeat = smoothstep(14, 38, elevation) * 0.34;
    volcanicActivity = clamp(0.18 + islandCoolNoise * 0.32 + heightHeat, 0.14, 0.78);
  }
  let isHydrothermal = false;
  let isLocalizedVolcanicFissure = false;
  let isTrench = false;
  let isMidOceanRidge = false;
  let isSubmarineCanyon = false;
  let isIsolatedPeak = false;

  // ===========================================================================
  // 2. REGIONAL CONTINENTAL GEOLOGY (Stage 2 Contrasting Relief)
  // ===========================================================================
  if (mask.continentIndex >= 0 && cont > -0.10) {
    const continent = model.continents[mask.continentIndex];
    const landSupport = smoothstep(-0.04, 0.10, cont);

    if (mask.continentIndex === 0) {
      // -----------------------------------------------------------------------
      // VALDRIS MAGNA (NW): Cordillera Oeste, Campos Edras, Bacia Auren, Florestas Lythien
      // -----------------------------------------------------------------------
      // Campos Edras: wide flat-to-gently-rolling habitable center/east plains
      const edras = evalEllipticalWeight(wx, wz, reg.valdrisCamposEdras, featureWarp * 0.8);
      if (edras.weight > 0.01) {
        const target =
          reg.valdrisCamposEdras.targetHeight +
          regionalFbm * reg.valdrisCamposEdras.undulationAmp +
          localHill * 2.2;
        elevation = elevation * (1 - edras.weight) + target * edras.weight;
      }
      if (edras.weight < 0.99) {
        // Natural rolling foothills bridging Cordilheira Oeste and Campos Edras
        const rollSlope = fbm2D(worldX * 0.016, worldZ * 0.016, seed + 1451, 3);
        const foothillRidge = ridgedLocal * 7.5 + Math.max(0, rollSlope + 0.25) * 11.5;
        elevation += foothillRidge * landSupport * (1 - edras.weight);
      }

      // Bacia Auren: northern basin framed by highlands
      const auren = evalEllipticalWeight(wx, wz, reg.valdrisBaciaAuren, featureWarp * 0.7);
      if (auren.weight > 0.01) {
        const target =
          reg.valdrisBaciaAuren.targetHeight + regionalFbm * 2.2 + localHill * 1.1;
        elevation = elevation * (1 - auren.weight) + target * auren.weight;
        valleyFactor = Math.max(valleyFactor, auren.weight * 0.72);
      }

      // Florestas Lythien (SE): moderate rolling forested hills & sheltered valleys
      const lythien = evalEllipticalWeight(wx, wz, reg.valdrisLythienHills, featureWarp);
      if (lythien.weight > 0.01) {
        const hillWave = (localHill * 0.5 + 0.5) * 14 + (regionalFbm * 0.5 + 0.5) * 11;
        const target = reg.valdrisLythienHills.targetHeight + hillWave - 8;
        elevation = elevation * (1 - lythien.weight * 0.75) + target * (lythien.weight * 0.75);
      }

      // Cordilheira Oeste de Valdris + Foothills
      const cord = evalCordilleraBoost(
        wx,
        wz,
        reg.valdrisCordillera,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        142,
        34,
      );
      elevation += cord.boost;
      tectonicStress = Math.max(tectonicStress, cord.stress);

      // Moderate highlands framing the north of Bacia Auren
      const nRim = evalCordilleraBoost(
        wx,
        wz,
        reg.valdrisNorthRim,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        46,
        16,
      );
      elevation += nRim.boost;
      tectonicStress = Math.max(tectonicStress, nRim.stress * 0.75);

      // SE rift valley shaping Lythien drainage without sinking below coast
      const rv = continent.riftValleys[0];
      if (rv && wx >= rv.minX && wx <= rv.maxX && wz >= rv.minZ && wz <= rv.maxZ) {
        const { distSq } = distanceToPolylineSq(wx, wz, rv);
        const maxR = rv.width * 1.15;
        if (distSq < maxR * maxR) {
          const carve = (1 - smoothstep(0, maxR, Math.sqrt(distSq))) * 0.65 * landSupport;
          valleyFactor = Math.max(valleyFactor, carve);
          elevation -= carve * (7.5 + Math.max(0, elevation - 6) * 0.25);
        }
      }
    } else if (mask.continentIndex === 1) {
      // -----------------------------------------------------------------------
      // KAELTHAR ARCO (Center-SE): Altos Kharum, Bacia Namar, Pântanos Velkar, Selvas Orun, Terras Sairath
      // -----------------------------------------------------------------------
      // Terras Sairath: extensive gently rolling plains
      const sairath = evalEllipticalWeight(wx, wz, reg.kaeltharTerrasSairath, featureWarp * 0.8);
      if (sairath.weight > 0.01) {
        const target =
          reg.kaeltharTerrasSairath.targetHeight +
          regionalFbm * reg.kaeltharTerrasSairath.undulationAmp +
          localHill * 1.5;
        elevation = elevation * (1 - sairath.weight) + target * sairath.weight;
      }

      // Selvas Orun (NW & SW crescent): lush hills & valleys without high alpine walls
      const orun = evalEllipticalWeight(wx, wz, reg.kaeltharSelvasOrun, featureWarp);
      if (orun.weight > 0.01) {
        const hills = (localHill * 0.5 + 0.5) * 16 + ridgedLocal * 10;
        const target = 14 + hills;
        elevation = elevation * (1 - orun.weight * 0.82) + target * (orun.weight * 0.82);
      }

      // Bacia Namar (central depression)
      const namar = evalEllipticalWeight(wx, wz, reg.kaeltharBaciaNamar, featureWarp * 0.7);
      if (namar.weight > 0.01) {
        const target = reg.kaeltharBaciaNamar.targetHeight + regionalFbm * 2.2 + localHill * 1.1;
        elevation = elevation * (1 - namar.weight) + target * namar.weight;
        valleyFactor = Math.max(valleyFactor, namar.weight * 0.85);
      }

      // Pântanos Velkar (low flood-prone apron along Vast Gulf shore)
      const velkar = evalEllipticalWeight(wx, wz, reg.kaeltharPantanosVelkar, featureWarp * 0.65);
      if (velkar.weight > 0.01 && cont > 0.01) {
        const target = clamp(1.1 + (localHill * 0.5 + 0.5) * 2.8, 0.5, 5.2);
        elevation = elevation * (1 - velkar.weight) + target * velkar.weight;
        valleyFactor = Math.max(valleyFactor, velkar.weight * 0.68);
      }

      // Altos Kharum (NE plateau + ridge massif tapering gradually SW)
      const kharumPlat = evalEllipticalWeight(
        wx,
        wz,
        reg.kaeltharAltosKharumPlateau,
        featureWarp * 0.65,
      );
      if (kharumPlat.weight > 0.01) {
        plateauFactor = Math.max(plateauFactor, kharumPlat.weight);
        const flatTop =
          reg.kaeltharAltosKharumPlateau.targetHeight +
          regionalFbm * 4.2 +
          localHill * 2.2;
        elevation = Math.max(
          elevation,
          elevation * (1 - kharumPlat.weight) + flatTop * kharumPlat.weight,
        );
      }
      const kharumRidge = evalCordilleraBoost(
        wx,
        wz,
        reg.kaeltharAltosKharumRidge,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        92,
        24,
      );
      elevation += kharumRidge.boost;
      tectonicStress = Math.max(tectonicStress, kharumRidge.stress);

      // Central-west valley channel feeding Vast Gulf / Bacia Namar
      const rv = continent.riftValleys[0];
      if (rv && wx >= rv.minX && wx <= rv.maxX && wz >= rv.minZ && wz <= rv.maxZ) {
        const { distSq } = distanceToPolylineSq(wx, wz, rv);
        const maxR = rv.width * 1.15;
        if (distSq < maxR * maxR) {
          const carve = (1 - smoothstep(0, maxR, Math.sqrt(distSq))) * 0.72 * landSupport;
          valleyFactor = Math.max(valleyFactor, carve);
          elevation -= carve * (9 + Math.max(0, elevation - 5) * 0.28);
        }
      }
    } else if (mask.continentIndex === 2) {
      // -----------------------------------------------------------------------
      // ORODUN PLATÔ (SW): Planalto Oros, Savanas Tharum, Bacia Sular, Vale Kord, Cordilheira Oeste
      // -----------------------------------------------------------------------
      // Savanas Tharum (rolling hills east of Planalto)
      const tharum = evalEllipticalWeight(wx, wz, reg.orodunSavanasTharum, featureWarp * 0.85);
      if (tharum.weight > 0.01) {
        const target =
          reg.orodunSavanasTharum.targetHeight + regionalFbm * 4.8 + localHill * 2.8;
        elevation = elevation * (1 - tharum.weight) + target * tharum.weight;
      }

      // Planalto Oros: unmistakable flat-topped highland plateau with crisp escarpment walls
      const oros = evalEllipticalWeight(wx, wz, reg.orodunPlanaltoOros, featureWarp * 0.55);
      if (oros.weight > 0.01) {
        plateauFactor = Math.max(plateauFactor, oros.weight);
        // Subtle mesa crown undulation + crisp rocky rim detail along the escarpment edge
        const mesaSurface =
          reg.orodunPlanaltoOros.targetHeight + regionalFbm * 2.8 + localHill * 1.4;
        const blended = elevation * (1 - oros.weight) + mesaSurface * oros.weight;
        elevation = Math.max(elevation, blended);
      }

      // Bacia Sular (well-defined deep interior depression)
      const sular = evalEllipticalWeight(wx, wz, reg.orodunBaciaSular, featureWarp * 0.65);
      if (sular.weight > 0.01) {
        const target = reg.orodunBaciaSular.targetHeight + regionalFbm * 2.0 + localHill * 1.2;
        elevation = elevation * (1 - sular.weight) + target * sular.weight;
        valleyFactor = Math.max(valleyFactor, sular.weight * 0.88);
      }

      // Cordilheira Oeste continuation + southern flanking ridge beside Vale Kord
      const cordW = evalCordilleraBoost(
        wx,
        wz,
        reg.orodunCordilleraOeste,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        106,
        24,
      );
      elevation += cordW.boost;
      tectonicStress = Math.max(tectonicStress, cordW.stress);

      const eastKord = evalCordilleraBoost(
        wx,
        wz,
        reg.orodunEastKordRidge,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        58,
        18,
      );
      elevation += eastKord.boost;
      tectonicStress = Math.max(tectonicStress, eastKord.stress * 0.72);

      // Vale Kord: deep dramatic valley carved between western/southern highlands
      if (
        wx >= reg.orodunValeKord.minX &&
        wx <= reg.orodunValeKord.maxX &&
        wz >= reg.orodunValeKord.minZ &&
        wz <= reg.orodunValeKord.maxZ
      ) {
        const { distSq } = distanceToPolylineSq(wx, wz, reg.orodunValeKord);
        const maxR = reg.orodunValeKord.width * 1.25;
        if (distSq < maxR * maxR) {
          const carve = (1 - smoothstep(0, maxR, Math.sqrt(distSq))) * landSupport;
          valleyFactor = Math.max(valleyFactor, carve);
          const floorTarget = 11.5 + localHill * 2.2;
          elevation = elevation * (1 - carve * 0.88) + floorTarget * (carve * 0.88);
        }
      }

      // Localized rocky mesa/outcrop formations in western Orodun (smooth rounded sandstone tors)
      const mesaSignal = fbm2D(worldX * 0.0052, worldZ * 0.0052, seed + 2909, 2);
      if (mesaSignal > 0.42 && cont > 0.14) {
        const rockW =
          smoothstep(0.42, 0.74, mesaSignal) *
          landSupport *
          (1 - smoothstep(0.10, 0.35, plateauFactor)) *
          (1 - smoothstep(0.10, 0.35, valleyFactor));
        elevation += rockW * 26;
        if (rockW > 0.32) isIsolatedPeak = true;
      }

      // Stepped arid plateau terraces & sandstone canyon shelves along Orodun escarpments
      if (plateauFactor > 0.08 && plateauFactor < 0.72) {
        const terraceBand = Math.sin(elevation * 0.32) * 1.4;
        elevation += terraceBand * (1 - plateauFactor * 0.85) * 0.55;
      }
    } else if (mask.continentIndex === 3) {
      // -----------------------------------------------------------------------
      // IGNIS BASTION (SE): Real 3D Volcano + Crater/Caldera, Ignara, Vhar, Geothermal SE, Lagos Ember
      // -----------------------------------------------------------------------
      // Planícies Ignara (NW cooled volcanic apron plains where hardy vegetation takes root)
      const ignara = evalEllipticalWeight(wx, wz, reg.ignisPlaniciesIgnara, featureWarp * 0.75);
      if (ignara.weight > 0.01) {
        const target = reg.ignisPlaniciesIgnara.targetHeight + regionalFbm * 3.0 + localHill * 1.5;
        elevation = elevation * (1 - ignara.weight) + target * ignara.weight;
        volcanicActivity = Math.max(volcanicActivity, ignara.weight * 0.22);
      }

      // Campos Vhar (NE rocky highland fields & dark basalt volcanic ridges)
      const vhar = evalEllipticalWeight(wx, wz, reg.ignisCamposVhar, featureWarp * 0.65);
      if (vhar.weight > 0.01) {
        plateauFactor = Math.max(plateauFactor, vhar.weight * 0.85);
        const crag = ridgedLocal * 20 + regionalFbm * 5.0;
        const target = reg.ignisCamposVhar.targetHeight + 6 + crag;
        elevation = Math.max(elevation, elevation * (1 - vhar.weight) + target * vhar.weight);
        volcanicActivity = Math.max(volcanicActivity, vhar.weight * 0.44);
      }

      // Geothermal SE basin (subtle vents, warm mineral flats, dark volcanic stone)
      const geoBasin = evalEllipticalWeight(wx, wz, reg.ignisGeothermalBasin, featureWarp * 0.7);
      if (geoBasin.weight > 0.01) {
        const target = reg.ignisGeothermalBasin.targetHeight + 3.5 + localHill * 2.0;
        elevation = elevation * (1 - geoBasin.weight) + target * geoBasin.weight;
        valleyFactor = Math.max(valleyFactor, geoBasin.weight * 0.72);
        volcanicActivity = Math.max(volcanicActivity, geoBasin.weight * 0.56);
        if (geoBasin.weight > 0.52 && gradientNoise2D(worldX * 0.046, worldZ * 0.046, seed + 4411) > 0.34) {
          isHydrothermal = true;
        }
      }

      // Lagos Ember (distinct southern volcanic crater/depression basins with cooled basalt rims)
      for (let eIdx = 0; eIdx < reg.ignisLagosEmber.length; eIdx++) {
        const ember = reg.ignisLagosEmber[eIdx];
        const ew = evalEllipticalWeight(wx, wz, ember, featureWarp * 0.55);
        if (ew.weight > 0.01) {
          const rimFactor =
            ew.normDist > 0.78 && ew.normDist < 1.05
              ? (1 - Math.abs(ew.normDist - 0.92) / 0.14) * 14
              : 0;
          const target = ember.targetHeight + localHill * 1.1 + Math.max(0, rimFactor);
          elevation = elevation * (1 - ew.weight) + target * ew.weight;
          if (ew.normDist < 0.72) {
            valleyFactor = Math.max(valleyFactor, ew.weight * 0.85);
            volcanicActivity = Math.max(volcanicActivity, 0.52 * ew.weight);
          }
        }
      }

      // Outer cooled basaltic plains baseline so Ignis mixes rugged dark basalt, ash ridges & pioneer flora
      const outerAsh = smoothstep(-0.28, 0.42, regionalFbm + localHill * 0.4) * 0.28 + 0.18;
      volcanicActivity = Math.max(volcanicActivity, outerAsh * landSupport * (1 - ignara.weight * 0.60));
      elevation += landSupport * (1 - ignara.weight * 0.7) * (7.5 + ridgedMacro * 9.0);
    } else if (mask.continentIndex === 4) {
      // -----------------------------------------------------------------------
      // SKARNHAL FIORDES (NE): Northern Massifs, Altos Haldren, Broad Moderate Taiga Nyr, Glacial Valleys
      // -----------------------------------------------------------------------
      // Taiga Nyr: broad moderate/flat boreal plains & gentle moraines in interior/west
      const taiga = evalEllipticalWeight(wx, wz, reg.skarnhalTaigaNyr, featureWarp * 0.8);
      if (taiga.weight > 0.01) {
        const target =
          reg.skarnhalTaigaNyr.targetHeight +
          regionalFbm * reg.skarnhalTaigaNyr.undulationAmp +
          localHill * 1.8;
        elevation = elevation * (1 - taiga.weight) + target * taiga.weight;
      }

      // Northern Massifs & Altos Haldren (East)
      const nMassif = evalCordilleraBoost(
        wx,
        wz,
        reg.skarnhalNorthMassif,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        126,
        25,
      );
      elevation += nMassif.boost;
      tectonicStress = Math.max(tectonicStress, nMassif.stress);

      const haldren = evalCordilleraBoost(
        wx,
        wz,
        reg.skarnhalAltosHaldren,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        116,
        23,
      );
      elevation += haldren.boost;
      tectonicStress = Math.max(tectonicStress, haldren.stress);

      // Deep glacial U-valleys & fjord-bordering troughs with distinct glacial shoulder walls
      for (let gIdx = 0; gIdx < reg.skarnhalGlacialValleys.length; gIdx++) {
        const gv = reg.skarnhalGlacialValleys[gIdx];
        if (wx < gv.minX || wx > gv.maxX || wz < gv.minZ || wz > gv.maxZ) continue;
        const { distSq } = distanceToPolylineSq(wx, wz, gv);
        const maxR = gv.width * 1.32;
        if (distSq < maxR * maxR) {
          const dist = Math.sqrt(distSq);
          const carve = (1 - smoothstep(0, gv.width * 1.15, dist)) * gv.intensity * landSupport;
          const shoulder = Math.exp(-Math.pow((dist - gv.width * 1.05) / (gv.width * 0.24), 2)) * 9.5 * landSupport;
          valleyFactor = Math.max(valleyFactor, carve);
          const uFloor = 6.8 + localHill * 1.4;
          elevation = elevation * (1 - carve * 0.84) + uFloor * (carve * 0.84) + shoulder;
        }
      }
    }

    // Occasional rounded inselberg crag outside plateaus/valleys (smooth slopes, no vertical spikes)
    if (mask.continentIndex === 0 || mask.continentIndex === 1) {
      const isoSignal = fbm2D(worldX * 0.0038, worldZ * 0.0038, seed + 2909, 2);
      if (isoSignal > 0.48 && cont > 0.16) {
        const peakWeight =
          smoothstep(0.48, 0.78, isoSignal) *
          landSupport *
          (1 - smoothstep(0.08, 0.26, tectonicStress)) *
          (1 - smoothstep(0.08, 0.26, valleyFactor));
        elevation += peakWeight * 24;
        if (peakWeight > 0.34) isIsolatedPeak = true;
      }
    }
  } else if (mask.continentIndex === -1 && cont > -0.06 && mask.islandElevationBoost === 0) {
    // =========================================================================
    // 2B. SECONDARY LANDMASSES: ERYNDOR & VEYR (Independent Regional Relief!)
    // =========================================================================
    const landSupport = smoothstep(-0.02, 0.10, cont);
    const dVeyr = Math.hypot(wx - reg.veyrCenter.x, wz - reg.veyrCenter.z);
    const dEry = Math.hypot(wx - reg.eryndorCenter.x, wz - reg.eryndorCenter.z);

    if (dVeyr < reg.veyrCenter.boundingRadius) {
      // Veyr: independent boreal island with central plateau, hills, localized crests & low coastal benches
      const vPlat = evalEllipticalWeight(wx, wz, reg.veyrPlateau, featureWarp * 0.65);
      if (vPlat.weight > 0.01) {
        plateauFactor = Math.max(plateauFactor, vPlat.weight);
        const target = reg.veyrPlateau.targetHeight + regionalFbm * 3.5 + localHill * 2.0;
        elevation = elevation * (1 - vPlat.weight) + target * vPlat.weight;
      }
      const nCrest = evalCordilleraBoost(
        wx,
        wz,
        reg.veyrNorthCrest,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        42,
        10,
      );
      const sCrest = evalCordilleraBoost(
        wx,
        wz,
        reg.veyrSouthCrest,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        34,
        8,
      );
      elevation += nCrest.boost + sCrest.boost;
      tectonicStress = Math.max(tectonicStress, nCrest.stress * 0.72, sCrest.stress * 0.62);

      const vBasin = evalEllipticalWeight(wx, wz, reg.veyrBasin, featureWarp * 0.6);
      if (vBasin.weight > 0.01) {
        const target = reg.veyrBasin.targetHeight + localHill * 1.4;
        elevation = elevation * (1 - vBasin.weight) + target * vBasin.weight;
        valleyFactor = Math.max(valleyFactor, vBasin.weight * 0.78);
      }
    } else if (dEry < reg.eryndorCenter.boundingRadius) {
      // Eryndor: independent W-Center island with western ridge, central-east valley, gentle coasts
      const eRidge = evalCordilleraBoost(
        wx,
        wz,
        reg.eryndorRidge,
        landSupport,
        ridgedMacro,
        ridgedLocal,
        regionalFbm,
        48,
        12,
      );
      elevation += eRidge.boost;
      tectonicStress = Math.max(tectonicStress, eRidge.stress * 0.75);

      const eVal = evalEllipticalWeight(wx, wz, reg.eryndorValley, featureWarp * 0.65);
      if (eVal.weight > 0.01) {
        const target = reg.eryndorValley.targetHeight + localHill * 1.6;
        elevation = elevation * (1 - eVal.weight) + target * eVal.weight;
        valleyFactor = Math.max(valleyFactor, eVal.weight * 0.75);
      }
    }
  }

  // ===========================================================================
  // 3. VOLCANIC HOTSPOTS (Ignis 3D Stratovolcano + Caldera & Submarine Seamounts)
  // ===========================================================================
  for (let h = 0; h < model.volcanicHotspots.length; h++) {
    const hs = model.volcanicHotspots[h];
    const dx = worldX - hs.x;
    const dz = worldZ - hs.z;
    const rSq = dx * dx + dz * dz;
    const outerR = hs.radius * 1.32;
    if (rSq > outerR * outerR) continue;
    const d = Math.sqrt(rSq);

    if (hs.isSubmarine) {
      const cone = 1 - smoothstep(hs.calderaRadius * 0.65, hs.radius, d);
      const crater = 1 - smoothstep(0, hs.calderaRadius, d);
      const volcShape = cone * hs.peakHeight - crater * (hs.peakHeight * 0.30);
      elevation = Math.max(elevation, -92 + volcShape + microDetail * 2.4);
      volcanicActivity = Math.max(volcanicActivity, cone);
    } else {
      // Proportional volcanic stratovolcanoes & secondary cones: dark basalt apron -> sculpted flanks -> crater rim -> caldera pit
      const rimWidth = Math.max(7.5, hs.calderaRadius * 0.42);
      const apronT = 1 - smoothstep(hs.calderaRadius * 0.9, outerR, d);
      const coneT = 1 - smoothstep(hs.calderaRadius * 0.92, hs.radius, d);
      const rimRing = Math.exp(-Math.pow((d - hs.calderaRadius * 1.05) / rimWidth, 2));
      const craterT = 1 - smoothstep(0, hs.calderaRadius * 0.95, d);

      // Radial basalt ribs & erosional gullies around the volcanic cone
      const ang = Math.atan2(dz, dx);
      const radialRib =
        Math.sin(ang * 9 + regionalFbm * 2.2) * 0.055 + ridgedLocal * 0.08;
      const coneProfile = Math.pow(coneT, 0.84) * (1 + radialRib * coneT);
      const craterDepth = hs.peakHeight * 0.42;
      const rimBoost = hs.peakHeight * 0.10;

      const targetVolcanoY =
        16 +
        apronT * 20 +
        coneProfile * (hs.peakHeight * 0.75) +
        rimRing * rimBoost -
        craterT * craterDepth +
        microDetail * 1.6;

      const blendW = smoothstep(0.05, 0.42, apronT);
      elevation = elevation * (1 - blendW) + Math.max(elevation * 0.45, targetVolcanoY) * blendW;
      // Subtle discrete geothermal/fissure seams confined strictly inside deep crater floors
      const fissureNoise = Math.abs(fbm2D(worldX * 0.036, worldZ * 0.036, seed + 5113, 2));
      if (craterT > 0.52 && fissureNoise < 0.055) {
        isLocalizedVolcanicFissure = true;
      }
      if (craterT > 0.56 && fissureNoise < 0.10) {
        isHydrothermal = true;
      }
      volcanicActivity = Math.max(volcanicActivity, clamp(coneT * 0.94 + apronT * 0.22, 0, 1));
    }
  }

  // ===========================================================================
  // 4. SUBMARINE RELIEF: Oceanic Trenches, Mid-Ocean Ridges, Canyons & Volcanic Aprons
  // ===========================================================================
  if (cont < 0.08) {
    const oceanWeight = smoothstep(0.05, -0.16, cont);

    // Deep Oceanic Trenches (-145m to -196m)
    for (let t = 0; t < model.oceanTrenches.length; t++) {
      const tr = model.oceanTrenches[t];
      if (wx < tr.minX || wx > tr.maxX || wz < tr.minZ || wz > tr.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, tr);
      if (distSq < tr.width * tr.width) {
        const d = Math.sqrt(distSq);
        const trenchDepth = (1 - smoothstep(0, tr.width, d)) * oceanWeight;
        if (trenchDepth > 0.12) isTrench = true;
        elevation -= trenchDepth * (88 + ridgedLocal * 22);
      }
    }

    // Mid-Ocean Ridges (-22m to -54m) with clear axial rift valley & hydrothermal fields
    for (let r = 0; r < model.midOceanRidges.length; r++) {
      const mr = model.midOceanRidges[r];
      if (wx < mr.minX || wx > mr.maxX || wz < mr.minZ || wz > mr.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, mr);
      if (distSq < mr.width * mr.width) {
        const d = Math.sqrt(distSq);
        const ridgeSlope = 1 - smoothstep(0, mr.width, d);
        const axialRift = 1 - smoothstep(0, mr.width * 0.26, d);
        const ridgeLift = ridgeSlope * (44 + ridgedLocal * 14) - axialRift * 24;
        if (ridgeSlope > 0.2) isMidOceanRidge = true;
        if (
          axialRift > 0.44 &&
          gradientNoise2D(worldX * 0.025, worldZ * 0.025, seed + 4409) > 0.12
        ) {
          isHydrothermal = true;
        }
        elevation += ridgeLift * oceanWeight;
      }
    }

    // Submarine Canyons cutting across continental shelves & slopes
    for (let c = 0; c < model.submarineCanyons.length; c++) {
      const sc = model.submarineCanyons[c];
      if (wx < sc.minX || wx > sc.maxX || wz < sc.minZ || wz > sc.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, sc);
      if (distSq < sc.width * sc.width) {
        const d = Math.sqrt(distSq);
        const canyonFactor = (1 - smoothstep(0, sc.width, d)) * oceanWeight;
        if (canyonFactor > 0.22 && cont < -0.04) isSubmarineCanyon = true;
        elevation -= canyonFactor * 34;
      }
    }
  }

  // Guard Stage-1 coastlines & Pedralva submerged channel: never let submerged channel points
  // drift above SEA_LEVEL due to inland uplift spill, and keep inland points cleanly dry
  if (cont < -0.03 && mask.islandElevationBoost === 0 && elevation >= -0.35) {
    elevation = -0.45 - Math.abs(localHill) * 0.8;
  }

  let hydroCarvedChannel = false;
  let hydroBankSand = false;
  let hydroMarshBed = false;

  if (applyHydrologyCarve) {
    const carve = evaluateHydrologyTerrainCarve(
      worldX,
      worldZ,
      elevation,
      model,
      sampleRawBaseElevation,
    );
    elevation = carve.elevation;
    hydroCarvedChannel = carve.inChannel;
    hydroBankSand = carve.isRiverBankSand;
    hydroMarshBed = carve.isMarshBed;
  }

  // Clamp elevation safely within global vertical bounds
  elevation = clamp(elevation, MIN_WORLD_Y + 4, MAX_WORLD_Y - 6);

  // Pre-hydrographic drainage potential (higher in valleys, foothills & depressions)
  const hydrologyPotential = clamp(
    (hydroCarvedChannel ? 0.95 : 0) +
      valleyFactor * 0.65 +
      (elevation > 0 && elevation < 38 ? (1 - elevation / 38) * 0.35 : 0) +
      tectonicStress * 0.25,
    0,
    1,
  );

  const isOcean = elevation < SEA_LEVEL;
  const oceanDepth = isOcean ? SEA_LEVEL - elevation : 0;

  // Classify Landform & Surface/Subsurface Geological Materials
  let landform: LandformType;
  let surfaceMaterial: VoxelMaterialId;
  let subsurfaceMaterial: VoxelMaterialId = 5;

  if (isOcean) {
    if (isHydrothermal) {
      landform = 'hydrothermal_field';
      surfaceMaterial = 11;
      subsurfaceMaterial = 8;
    } else if (isTrench || elevation < -124) {
      landform = 'ocean_trench';
      surfaceMaterial = 10;
      subsurfaceMaterial = 8;
    } else if (isMidOceanRidge) {
      landform = 'mid_ocean_ridge';
      surfaceMaterial = 8;
      subsurfaceMaterial = 8;
    } else if (isSubmarineCanyon) {
      landform = 'submarine_canyon';
      surfaceMaterial = 5;
      subsurfaceMaterial = 6;
    } else if (volcanicActivity > 0.35) {
      landform = 'seamount';
      surfaceMaterial = 8;
      subsurfaceMaterial = 8;
    } else if (elevation > -26) {
      landform = 'continental_shelf';
      surfaceMaterial = 3;
      subsurfaceMaterial = 5;
    } else {
      landform = 'abyssal_plain';
      surfaceMaterial = 10;
      subsurfaceMaterial = 5;
    }
  } else {
    const isArcticContinent = mask.continentIndex === 4;
    const isAridContinent = mask.continentIndex === 2;
    const snowCapElev = isArcticContinent ? 22 : 164;

    if (volcanicActivity > (mask.continentIndex === 3 ? 0.30 : 0.36)) {
      landform = 'volcanic_region';
      // Volcanic cones, ridges & slopes are dark basalt (8); only rare localized crater floor fissures get 9 or 11
      surfaceMaterial = isLocalizedVolcanicFissure ? 9 : isHydrothermal ? 11 : 8;
      subsurfaceMaterial = 8;
    } else if (elevation >= 165 || (tectonicStress > 0.34 && elevation >= 88)) {
      landform = 'mountain_range';
      surfaceMaterial = elevation >= snowCapElev ? 7 : 6;
      subsurfaceMaterial = 6;
    } else if (isIsolatedPeak && elevation >= 56) {
      landform = 'isolated_peak';
      surfaceMaterial = elevation >= (isArcticContinent ? 20 : 158) ? 7 : isAridContinent ? 14 : 6;
      subsurfaceMaterial = isAridContinent ? 5 : 6;
    } else if (plateauFactor > 0.38 && elevation >= 32) {
      landform = 'plateau';
      surfaceMaterial = isAridContinent ? 14 : elevation >= 66 ? 5 : 2;
      subsurfaceMaterial = 5;
    } else if (valleyFactor > 0.32) {
      landform = elevation < 10 ? 'depression' : 'valley';
      surfaceMaterial = isAridContinent ? (elevation < 8 ? 3 : 14) : isArcticContinent && elevation > 7.5 ? 7 : (elevation < 3.2 ? 3 : 4);
      subsurfaceMaterial = isAridContinent ? 5 : 4;
    } else if (elevation < 3.8) {
      landform = 'coastline';
      surfaceMaterial = isArcticContinent && elevation > 1.4 ? 6 : 3;
      subsurfaceMaterial = 4;
    } else {
      landform = 'plains';
      surfaceMaterial = isAridContinent ? 14 : isArcticContinent && elevation > 10.5 ? 7 : 2;
      subsurfaceMaterial = isAridContinent ? 5 : 4;
    }
  }

  if (!isOcean) {
    if (hydroMarshBed) {
      landform = 'depression';
      surfaceMaterial = 4;
      subsurfaceMaterial = 4;
    } else if (hydroCarvedChannel) {
      landform = elevation < 12 ? 'depression' : 'valley';
      surfaceMaterial = elevation < 18 ? 3 : 4;
      subsurfaceMaterial = 5;
    } else if (hydroBankSand && surfaceMaterial === 2) {
      surfaceMaterial = elevation < 22 ? 3 : 4;
    }
  }

  return {
    worldX,
    worldZ,
    elevation,
    continentalness: cont,
    tectonicStress,
    volcanicActivity,
    hydrologyPotential,
    isHydrothermal,
    isOcean,
    oceanDepth,
    continentId: mask.continentId,
    continentIndex: mask.continentIndex,
    landform,
    surfaceMaterial,
    subsurfaceMaterial,
  };
}

export function sampleRawBaseElevation(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): number {
  return sampleGeographyCore(worldX, worldZ, model, false).elevation;
}

/**
 * Evaluates deterministic continental, regional, and local geological relief + submarine topography
 * + carved hydrology beds (rivers, lakes, marshes, waterfall plunge pools).
 */
export function sampleGeography(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): GeoSample {
  return sampleGeographyCore(worldX, worldZ, model, true);
}

/**
 * Fast elevation-only query for terrain mesh vertices and raycasting.
 */
export function sampleElevationAt(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): number {
  return sampleGeographyCore(worldX, worldZ, model, true).elevation;
}

export function getWorldHydrologyModel(model: MacroTectonicModel): WorldHydrologyModel {
  return getOrBuildWorldHydrology(model, sampleRawBaseElevation);
}

export function sampleWaterAtPoint(
  worldX: number,
  worldZ: number,
  elapsed: number,
  model: MacroTectonicModel,
  terrainElev?: number,
): WaterVolumeSample {
  const groundY = terrainElev ?? sampleElevationAt(worldX, worldZ, model);
  return sampleWaterVolumeAt(worldX, worldZ, elapsed, model, groundY, sampleRawBaseElevation);
}
