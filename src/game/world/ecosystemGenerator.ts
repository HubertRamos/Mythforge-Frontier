import { MacroTectonicModel } from './continentGenerator';
import { GeoSample, sampleElevationAt, sampleGeography } from './geologyGenerator';
import { fbm2D, gradientNoise2D, smoothstep } from './prng';
import { SEA_LEVEL, WORLD_HALF_SIZE } from './worldConfig';

export type EcosystemType =
  | 'dense_forest'
  | 'temperate_forest'
  | 'tropical_forest'
  | 'woodland'
  | 'grassland'
  | 'savanna'
  | 'arid_scrub'
  | 'wetland'
  | 'montane_forest'
  | 'alpine_tundra'
  | 'boreal_taiga'
  | 'volcanic_barren'
  | 'coastal_dunes';

export const ECOSYSTEM_LABELS: Record<EcosystemType, string> = {
  dense_forest: 'Floresta Densa',
  temperate_forest: 'Floresta Temperada',
  tropical_forest: 'Floresta Tropical',
  woodland: 'Bosque Aberto',
  grassland: 'Campos e Pradarias',
  savanna: 'Savana Dourada',
  arid_scrub: 'Vegetação Árida',
  wetland: 'Pântano e Alagadiço',
  montane_forest: 'Mata Montanhosa',
  alpine_tundra: 'Tundra Alpina',
  boreal_taiga: 'Floresta Boreal',
  volcanic_barren: 'Encosta Vulcânica',
  coastal_dunes: 'Orla Costeira',
};

export interface EcosystemSample {
  worldX: number;
  worldZ: number;
  continentIndex: number;
  continentArchetype:
    | 'heartland'
    | 'crescent_arc'
    | 'highland_rift'
    | 'volcanic_bastion'
    | 'boreal_fjord'
    | 'archipelago';
  primary: EcosystemType;
  secondary: EcosystemType;
  /** 0 = pure primary, up to 0.5 = 50/50 natural ecotone transition */
  ecotoneBlend: number;
  /** Regional temperature (approx -0.25 arctic .. 1.15 hot volcanic/tropical) */
  temperature: number;
  /** Regional moisture (0 arid .. 1 saturated wetland/rainforest) */
  moisture: number;
  /** Soil fertility (0 bare rock/ash .. 1 rich valley loam) */
  fertility: number;
  /** Terrain slope gradient (0 flat .. 1+ steep cliff) */
  slope: number;
  /** Organic tree canopy density [0..1] combining macro biome, clumping & natural clearings */
  treeDensity: number;
  /** Understory density (grass, ferns, flowers, scrub) [0..1] */
  understoryDensity: number;
  /** Natural clearing mask [0..1] (1 = open natural glade inside woodland/forest) */
  clearingFactor: number;
  /** Proximity boost to wet basins / drainage channels [0..1] */
  riparianFactor: number;
  /** Ground biome tint RGB [0..1] used to harmonize macro quadtree & voxel surface colors */
  groundTint: readonly [number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Estimates terrain surface gradient (rise / run) deterministically around (worldX, worldZ).
 */
export function estimateTerrainSlope(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
  sampleStep = 2.0,
): number {
  const hL = sampleElevationAt(worldX - sampleStep, worldZ, model);
  const hR = sampleElevationAt(worldX + sampleStep, worldZ, model);
  const hD = sampleElevationAt(worldX, worldZ - sampleStep, model);
  const hU = sampleElevationAt(worldX, worldZ + sampleStep, model);
  const dx = (hR - hL) / (2 * sampleStep);
  const dz = (hU - hD) / (2 * sampleStep);
  return Math.hypot(dx, dz);
}

const ECOSYSTEM_GROUND_RGB: Record<EcosystemType, readonly [number, number, number]> = {
  dense_forest: [0.15, 0.43, 0.14],
  temperate_forest: [0.23, 0.54, 0.19],
  tropical_forest: [0.12, 0.53, 0.18],
  woodland: [0.33, 0.59, 0.21],
  grassland: [0.43, 0.65, 0.21],
  savanna: [0.69, 0.56, 0.21],
  arid_scrub: [0.76, 0.51, 0.28],
  wetland: [0.17, 0.42, 0.21],
  montane_forest: [0.21, 0.45, 0.23],
  alpine_tundra: [0.41, 0.49, 0.42],
  boreal_taiga: [0.17, 0.42, 0.30],
  volcanic_barren: [0.25, 0.19, 0.20],
  coastal_dunes: [0.85, 0.75, 0.47],
};

function computeEcosystemWeights(
  temp: number,
  moisture: number,
  fertility: number,
  geo: GeoSample,
  slope: number,
  riparian: number,
): Record<EcosystemType, number> {
  const elev = geo.elevation;
  const w: Record<EcosystemType, number> = {
    dense_forest: 0,
    temperate_forest: 0,
    tropical_forest: 0,
    woodland: 0,
    grassland: 0,
    savanna: 0,
    arid_scrub: 0,
    wetland: 0,
    montane_forest: 0,
    alpine_tundra: 0,
    boreal_taiga: 0,
    volcanic_barren: 0,
    coastal_dunes: 0,
  };

  if (geo.isOcean || elev < SEA_LEVEL + 0.35) {
    w.coastal_dunes = 1;
    return w;
  }

  // Volcanic calderas & fresh ash cones
  if (geo.volcanicActivity > 0.46) {
    w.volcanic_barren = smoothstep(0.42, 0.72, geo.volcanicActivity) * 2.2;
  }

  // Coastal shoreline band
  if (elev < 4.5 && slope < 0.38) {
    const coastFactor = (1 - smoothstep(1.2, 4.5, elev)) * (1 - riparian * 0.45);
    w.coastal_dunes += coastFactor * 1.65;
  }

  // Wetlands in low-lying moist basins, depressions & coastal deltas
  if (elev >= 0.4 && elev < 14 && slope < 0.28) {
    const wetElev = 1 - smoothstep(2.5, 14, elev);
    const wetScore = wetElev * smoothstep(0.56, 0.85, moisture + riparian * 0.32) * smoothstep(0.15, 0.8, temp + 0.15);
    w.wetland += wetScore * 2.4;
  }

  // High altitude alpine tundra & montane forest belts
  const montaneGate = smoothstep(48, 86, elev) * (1 - smoothstep(125, 168, elev));
  const alpineGate = smoothstep(106, 148, elev);
  w.montane_forest += montaneGate * smoothstep(0.28, 0.65, moisture + 0.15) * 1.45;
  w.alpine_tundra += alpineGate * 1.9;

  // Low-to-midland climatic formations (modulated down at extreme alpine altitudes)
  const lowlandWeight = 1 - smoothstep(82, 138, elev);

  // Boreal Taiga: cold & moderate-to-high moisture
  w.boreal_taiga +=
    lowlandWeight *
    (1 - smoothstep(0.22, 0.46, temp)) *
    smoothstep(0.32, 0.74, moisture) *
    1.75;

  // Tropical Forest: warm & humid
  w.tropical_forest +=
    lowlandWeight *
    smoothstep(0.64, 0.88, temp) *
    smoothstep(0.56, 0.84, moisture) *
    smoothstep(0.25, 0.75, fertility) *
    1.85;

  // Dense Forest: mild-to-warm, very high moisture & fertile valleys
  w.dense_forest +=
    lowlandWeight *
    smoothstep(0.28, 0.5, temp) *
    (1 - smoothstep(0.76, 0.96, temp)) *
    smoothstep(0.64, 0.88, moisture) *
    smoothstep(0.32, 0.8, fertility) *
    1.7;

  // Temperate Forest: mild climate, balanced moisture
  w.temperate_forest +=
    lowlandWeight *
    smoothstep(0.26, 0.46, temp) *
    (1 - smoothstep(0.66, 0.86, temp)) *
    smoothstep(0.42, 0.72, moisture) *
    1.45;

  // Open Woodland (Bosque): transition moisture between forest and prairie/savanna
  w.woodland +=
    lowlandWeight *
    smoothstep(0.24, 0.42, temp) *
    smoothstep(0.3, 0.5, moisture) *
    (1 - smoothstep(0.58, 0.78, moisture)) *
    1.25;

  // Grassland / Prairie: moderate temperature, moderate-low moisture, gentle slope
  w.grassland +=
    lowlandWeight *
    smoothstep(0.18, 0.36, temp) *
    (1 - smoothstep(0.62, 0.84, temp)) *
    smoothstep(0.22, 0.4, moisture) *
    (1 - smoothstep(0.48, 0.7, moisture)) *
    (1 - smoothstep(0.25, 0.55, slope)) *
    1.45;

  // Savanna: warm & seasonal dry-to-moderate moisture
  w.savanna +=
    lowlandWeight *
    smoothstep(0.56, 0.8, temp) *
    smoothstep(0.24, 0.42, moisture) *
    (1 - smoothstep(0.5, 0.7, moisture)) *
    1.55;

  // Arid Scrub: low moisture (hot deserts OR cold rain-shadow steppes)
  w.arid_scrub +=
    lowlandWeight *
    (1 - smoothstep(0.16, 0.42, moisture)) *
    smoothstep(0.25, 0.65, temp + 0.15) *
    1.85;

  // Steep cliffs bias toward alpine/montane rock or scrub rather than lush forest
  if (slope > 0.52) {
    const cliffFactor = smoothstep(0.52, 0.95, slope);
    w.dense_forest *= 1 - cliffFactor * 0.85;
    w.temperate_forest *= 1 - cliffFactor * 0.75;
    w.tropical_forest *= 1 - cliffFactor * 0.8;
    w.grassland *= 1 - cliffFactor * 0.85;
    w.alpine_tundra += cliffFactor * 0.7;
  }

  return w;
}

/**
 * Evaluates full ecological, climatic, spatial-density, and ecotone transition profile at (worldX, worldZ).
 * Built directly over `sampleGeography` so continental archetypes, coastlines, mountains, and hydrology remain unified.
 */
export function evaluateEcosystem(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
  precomputedGeo?: GeoSample,
  precomputedSlope?: number,
): EcosystemSample {
  const geo = precomputedGeo ?? sampleGeography(worldX, worldZ, model);
  const seed = model.seedNum;

  const continent =
    geo.continentIndex >= 0 ? model.continents[geo.continentIndex] : undefined;
  const archetype: EcosystemSample['continentArchetype'] = continent
    ? continent.archetype
    : 'archipelago';

  const slope =
    precomputedSlope ?? (geo.isOcean ? 0 : estimateTerrainSlope(worldX, worldZ, model, 2.5));

  // Domain-warped organic noise so climate and ecotone transitions are never straight lines
  const warpX = fbm2D(worldX * 0.00085, worldZ * 0.00085, seed + 6101, 3) * 260;
  const warpZ = fbm2D(worldX * 0.00085, worldZ * 0.00085, seed + 6203, 3) * 260;
  const cx = worldX + warpX;
  const cz = worldZ + warpZ;

  const macroClimate = fbm2D(cx * 0.00055, cz * 0.00055, seed + 6311, 4);
  const regionalMoist = fbm2D(cx * 0.0014, cz * 0.0014, seed + 6421, 3);
  const localPatch = fbm2D(worldX * 0.0068, worldZ * 0.0068, seed + 6553, 3);
  const microDetail = gradientNoise2D(worldX * 0.024, worldZ * 0.024, seed + 6679);

  // Archetype climate baselines give each continent a strong ecological identity
  // while still supporting rich internal micro-biomes!
  let baseTemp = 0.52;
  let baseMoisture = 0.54;

  if (archetype === 'heartland') {
    baseTemp = 0.51;
    baseMoisture = 0.62;
  } else if (archetype === 'crescent_arc') {
    baseTemp = 0.81;
    baseMoisture = 0.71;
  } else if (archetype === 'highland_rift') {
    baseTemp = 0.68;
    baseMoisture = 0.32;
  } else if (archetype === 'volcanic_bastion') {
    baseTemp = 0.72;
    baseMoisture = 0.41;
  } else if (archetype === 'boreal_fjord') {
    baseTemp = 0.21;
    baseMoisture = 0.58;
  } else {
    // Archipelagos vary smoothly by Z latitude
    const latWarmth = clamp(0.5 - (worldZ / WORLD_HALF_SIZE) * 0.28, 0.25, 0.88);
    baseTemp = latWarmth + 0.14;
    baseMoisture = 0.68;
  }

  // Global Z-latitude subtle gradient + elevation lapse rate
  const latitudeDelta = clamp((worldZ / WORLD_HALF_SIZE) * 0.14, -0.14, 0.14);
  const altitudeCooling = Math.max(0, geo.elevation - 18) * 0.0038;
  const geothermalWarmth = geo.volcanicActivity * 0.26;
  const temperature = clamp(
    baseTemp + latitudeDelta + macroClimate * 0.17 + localPatch * 0.06 - altitudeCooling + geothermalWarmth,
    -0.25,
    1.15,
  );

  // Coastal proximity boosts air humidity; high tectonic rain shadows dry inland slopes
  const coastalHumidity = (1 - smoothstep(0.05, 0.45, Math.max(0, geo.continentalness))) * 0.16;
  const riparianFactor = clamp(
    geo.hydrologyPotential * 0.82 + (geo.landform === 'valley' || geo.landform === 'depression' ? 0.26 : 0),
    0,
    1,
  );
  const rainShadow = geo.tectonicStress * 0.14 * Math.max(0, -macroClimate);
  const moisture = clamp(
    baseMoisture +
      regionalMoist * 0.24 +
      localPatch * 0.11 +
      coastalHumidity +
      riparianFactor * 0.28 -
      rainShadow -
      geo.volcanicActivity * 0.22,
    0.04,
    0.98,
  );

  const fertility = clamp(
    moisture * 0.55 +
      riparianFactor * 0.3 +
      (1 - smoothstep(0.28, 0.85, slope)) * 0.25 -
      geo.volcanicActivity * 0.48 -
      smoothstep(105, 185, geo.elevation) * 0.45,
    0,
    1,
  );

  const weights = computeEcosystemWeights(temperature, moisture, fertility, geo, slope, riparianFactor);

  let primary: EcosystemType = 'temperate_forest';
  let secondary: EcosystemType = 'woodland';
  let bestW = -1;
  let secondW = -1;

  for (const key in weights) {
    const k = key as EcosystemType;
    const val = weights[k];
    if (val > bestW) {
      secondW = bestW;
      secondary = primary;
      bestW = val;
      primary = k;
    } else if (val > secondW) {
      secondW = val;
      secondary = k;
    }
  }

  const totalTop = Math.max(1e-4, bestW + Math.max(0, secondW));
  const ecotoneBlend = clamp(Math.max(0, secondW) / totalTop, 0, 0.5);

  // Multi-scale organic spatial modulation (clumps, natural clearings/clareiras, open meadows, thickets)
  const groveClusterNoise = fbm2D(cx * 0.0082, cz * 0.0082, seed + 7109, 3);
  const copseNoise = fbm2D(worldX * 0.022, worldZ * 0.022, seed + 7331, 3);
  const clearingNoise = fbm2D(cx * 0.0098, cz * 0.0098, seed + 7547, 3);

  // Larger, cleaner natural clearings appear organically inside forested zones
  const rawClearing = smoothstep(0.16, 0.48, clearingNoise + microDetail * 0.1);

  // Balanced, ecosystem-specific tree density (preserving clear biome hierarchy while reducing visual clutter)
  const baseTreeByEco: Record<EcosystemType, number> = {
    dense_forest: 0.78,
    tropical_forest: 0.74,
    temperate_forest: 0.56,
    boreal_taiga: 0.58,
    wetland: 0.36,
    montane_forest: 0.42,
    woodland: 0.24,
    savanna: 0.11,
    grassland: 0.04,
    arid_scrub: 0.05,
    alpine_tundra: 0.025,
    coastal_dunes: 0.1,
    volcanic_barren: 0.02,
  };

  const blendedBaseTree = lerp(
    baseTreeByEco[primary],
    baseTreeByEco[secondary],
    ecotoneBlend,
  );

  // Modulate trees into distinct organic groves, breathable woodlands & clean clearings
  const clumpingMod = clamp(0.32 + (groveClusterNoise * 0.5 + 0.5) * 0.72 + copseNoise * 0.18, 0.05, 1.08);
  const isolatedCopseBoost =
    primary === 'grassland' || primary === 'savanna'
      ? smoothstep(0.46, 0.8, groveClusterNoise + riparianFactor * 0.32) * 0.32
      : 0;

  const slopePenalty = 1 - smoothstep(0.42, 0.95, slope);
  const altitudePenalty = geo.elevation > 152 ? 1 - smoothstep(152, 178, geo.elevation) : 1;

  let treeDensity = clamp(
    (blendedBaseTree * clumpingMod + isolatedCopseBoost) *
      (1 - rawClearing * (blendedBaseTree > 0.25 ? 0.92 : 0.45)) *
      slopePenalty *
      altitudePenalty,
    0,
    1,
  );

  if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.55) {
    treeDensity = 0;
  }

  // Balanced understory density: clean meadows & forest floors without excessive ground visual noise
  const baseUnderByEco: Record<EcosystemType, number> = {
    dense_forest: 0.54,
    tropical_forest: 0.64,
    temperate_forest: 0.56,
    woodland: 0.55,
    grassland: 0.62,
    savanna: 0.52,
    arid_scrub: 0.28,
    wetland: 0.66,
    montane_forest: 0.4,
    alpine_tundra: 0.22,
    boreal_taiga: 0.36,
    volcanic_barren: 0.1,
    coastal_dunes: 0.24,
  };
  const blendedBaseUnder = lerp(baseUnderByEco[primary], baseUnderByEco[secondary], ecotoneBlend);
  const understoryDensity =
    geo.isOcean || geo.elevation < SEA_LEVEL + 0.35
      ? 0
      : clamp(
          blendedBaseUnder *
            (0.58 + (copseNoise * 0.5 + 0.5) * 0.42) *
            (1 - smoothstep(0.52, 1.1, slope)),
          0,
          1,
        );

  const rgbA = ECOSYSTEM_GROUND_RGB[primary];
  const rgbB = ECOSYSTEM_GROUND_RGB[secondary];

  // Chromatic organic variation driven by moisture, sunlight/warmth, fertility, and continent archetype
  const lushMoist = clamp((moisture - 0.52) * 0.14 + riparianFactor * 0.08, -0.04, 0.09);
  const sunWarmth = clamp(localPatch * 0.065 + (temperature - 0.5) * 0.05 - lushMoist * 0.45, -0.05, 0.08);
  const microWave = microDetail * 0.042 + localPatch * 0.032;

  let archR = 0;
  let archG = 0;
  let archB = 0;
  if (archetype === 'heartland') {
    archG = 0.025;
  } else if (archetype === 'crescent_arc') {
    archR = -0.015;
    archG = 0.032;
    archB = 0.012;
  } else if (archetype === 'highland_rift') {
    archR = 0.042;
    archG = 0.014;
    archB = -0.02;
  } else if (archetype === 'volcanic_bastion') {
    archR = 0.028;
    archG = -0.018;
    archB = -0.01;
  } else if (archetype === 'boreal_fjord') {
    archR = -0.024;
    archG = 0.01;
    archB = 0.036;
  }

  const baseR = lerp(rgbA[0], rgbB[0], ecotoneBlend);
  const baseG = lerp(rgbA[1], rgbB[1], ecotoneBlend);
  const baseB = lerp(rgbA[2], rgbB[2], ecotoneBlend);

  const groundTint: [number, number, number] = [
    clamp(baseR + microWave + sunWarmth * 0.9 - lushMoist * 0.45 + archR, 0.04, 0.96),
    clamp(baseG + microWave * 0.95 + lushMoist * 0.55 + sunWarmth * 0.42 + archG, 0.04, 0.96),
    clamp(baseB + microWave * 0.45 + lushMoist * 0.25 - sunWarmth * 0.35 + archB, 0.04, 0.96),
  ];

  return {
    worldX,
    worldZ,
    continentIndex: geo.continentIndex,
    continentArchetype: archetype,
    primary,
    secondary,
    ecotoneBlend,
    temperature,
    moisture,
    fertility,
    slope,
    treeDensity,
    understoryDensity,
    clearingFactor: rawClearing,
    riparianFactor,
    groundTint,
  };
}
