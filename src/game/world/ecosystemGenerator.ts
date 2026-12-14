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
  dense_forest: [0.13, 0.44, 0.14],
  temperate_forest: [0.22, 0.56, 0.19],
  tropical_forest: [0.10, 0.54, 0.19],
  woodland: [0.34, 0.62, 0.21],
  grassland: [0.46, 0.68, 0.22],
  savanna: [0.72, 0.57, 0.22],
  arid_scrub: [0.80, 0.50, 0.26],
  wetland: [0.16, 0.45, 0.22],
  montane_forest: [0.18, 0.44, 0.22],
  alpine_tundra: [0.78, 0.85, 0.91],
  boreal_taiga: [0.15, 0.35, 0.21],
  volcanic_barren: [0.19, 0.17, 0.19],
  coastal_dunes: [0.87, 0.77, 0.49],
};

function computeEcosystemWeights(
  temp: number,
  moisture: number,
  fertility: number,
  geo: GeoSample,
  slope: number,
  riparian: number,
  archetype: EcosystemSample['continentArchetype'],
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

  // Volcanic calderas, basalt cones & ash fields (Kaelthar remains strictly non-volcanic)
  const volcanicThreshold = archetype === 'volcanic_bastion' ? 0.26 : archetype === 'archipelago' ? 0.25 : 0.44;
  if (archetype !== 'crescent_arc' && geo.volcanicActivity > volcanicThreshold) {
    w.volcanic_barren =
      smoothstep(volcanicThreshold - 0.02, volcanicThreshold + 0.28, geo.volcanicActivity) *
      (archetype === 'volcanic_bastion' ? 3.1 : 2.5);
  }

  // Coastal shoreline band
  if (elev < 4.5 && slope < 0.38) {
    const coastFactor = (1 - smoothstep(1.2, 4.5, elev)) * (1 - riparian * 0.45);
    w.coastal_dunes += coastFactor * 1.65;
  }

  // Wetlands in low-lying moist basins, depressions & coastal deltas (suppressed on arid desert flats)
  if (elev >= 0.4 && elev < 14 && slope < 0.28) {
    const wetElev = 1 - smoothstep(2.5, 14, elev);
    const wetScore =
      wetElev *
      smoothstep(0.56, 0.84, moisture + riparian * 0.32) *
      smoothstep(0.18, 0.8, temp + 0.12);
    w.wetland += wetScore * 2.5;
  }

  // High altitude alpine tundra & montane forest belts (active volcanic cones do not accumulate alpine snow)
  const arcticColdShift = clamp((0.28 - temp) * 75, 0, 26);
  const montaneGate =
    smoothstep(48 - arcticColdShift * 0.5, 84 - arcticColdShift * 0.5, elev) *
    (1 - smoothstep(125 - arcticColdShift, 168 - arcticColdShift, elev));
  const alpineGate = smoothstep(106 - arcticColdShift * 2.4, 148 - arcticColdShift * 2.2, elev);
  const coldTundraPlains = smoothstep(0.16, 0.01, temp) * smoothstep(14, 34, elev);
  const activeVolcanoSupp =
    archetype === 'volcanic_bastion' || geo.volcanicActivity > 0.22 ? 0 : 1;
  w.montane_forest += montaneGate * smoothstep(0.28, 0.65, moisture + 0.15) * 1.45 * activeVolcanoSupp;
  w.alpine_tundra += Math.max(alpineGate * 1.95, coldTundraPlains * 1.55) * activeVolcanoSupp;

  // Low-to-midland climatic formations (modulated down at extreme alpine altitudes)
  const lowlandWeight = 1 - smoothstep(82, 138, elev);

  // Boreal Taiga: cold & moderate-to-high moisture
  w.boreal_taiga +=
    lowlandWeight *
    (1 - smoothstep(0.20, 0.44, temp)) *
    smoothstep(0.30, 0.72, moisture) *
    1.85;

  // Tropical Forest: warm & humid
  w.tropical_forest +=
    lowlandWeight *
    smoothstep(0.64, 0.88, temp) *
    smoothstep(0.58, 0.84, moisture) *
    smoothstep(0.25, 0.75, fertility) *
    1.85;

  // Dense Forest: mild-to-warm, very high moisture & fertile valleys
  w.dense_forest +=
    lowlandWeight *
    smoothstep(0.28, 0.5, temp) *
    (1 - smoothstep(0.76, 0.96, temp)) *
    smoothstep(0.62, 0.86, moisture) *
    smoothstep(0.30, 0.78, fertility) *
    1.75;

  // Temperate Forest: mild climate, balanced moisture
  w.temperate_forest +=
    lowlandWeight *
    smoothstep(0.26, 0.46, temp) *
    (1 - smoothstep(0.68, 0.88, temp)) *
    smoothstep(0.42, 0.70, moisture) *
    1.48;

  // Open Woodland (Bosque): transition moisture between forest and prairie/savanna
  w.woodland +=
    lowlandWeight *
    smoothstep(0.24, 0.42, temp) *
    smoothstep(0.28, 0.48, moisture) *
    (1 - smoothstep(0.58, 0.76, moisture)) *
    1.28;

  // Grassland / Prairie: broad sunlit plains on gentle slopes across temperate/warm zones
  const prairieMoistCeil = archetype === 'crescent_arc' ? 0.74 : 0.70;
  const prairieMoistFade = archetype === 'crescent_arc' ? 0.56 : 0.52;
  w.grassland +=
    lowlandWeight *
    smoothstep(0.20, 0.36, temp) *
    (1 - smoothstep(0.68, 0.88, temp)) *
    smoothstep(0.24, 0.40, moisture) *
    (1 - smoothstep(prairieMoistFade, prairieMoistCeil, moisture)) *
    (1 - smoothstep(0.24, 0.52, slope)) *
    (archetype === 'crescent_arc' ? 2.15 : 1.72);

  // Savanna: warm & seasonal dry-to-moderate moisture (suppressed on volcanic ashlands)
  w.savanna +=
    lowlandWeight *
    smoothstep(0.56, 0.8, temp) *
    smoothstep(0.22, 0.40, moisture) *
    (1 - smoothstep(0.50, 0.68, moisture)) *
    (archetype === 'volcanic_bastion' ? 0.32 : 1.55);

  // Arid Scrub: low moisture (hot deserts, volcanic ash margins, OR cold rain-shadow steppes)
  w.arid_scrub +=
    lowlandWeight *
    (1 - smoothstep(0.16, 0.40, moisture)) *
    smoothstep(0.25, 0.65, temp + 0.15) *
    (archetype === 'volcanic_bastion' ? 2.15 : 1.95);

  // Steep cliffs bias toward alpine/montane rock or volcanic basalt rather than lush forest
  if (slope > 0.52) {
    const cliffFactor = smoothstep(0.52, 0.95, slope);
    w.dense_forest *= 1 - cliffFactor * 0.85;
    w.temperate_forest *= 1 - cliffFactor * 0.75;
    w.tropical_forest *= 1 - cliffFactor * 0.8;
    w.grassland *= 1 - cliffFactor * 0.85;
    if (archetype !== 'crescent_arc' && (archetype === 'volcanic_bastion' || geo.volcanicActivity > 0.22)) {
      w.volcanic_barren += cliffFactor * 0.85;
    } else {
      w.alpine_tundra += cliffFactor * 0.7;
    }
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

  // Archetype climate baselines give each continent, secondary landmass & archipelago
  // a strong ecological identity while supporting rich internal micro-biomes.
  let baseTemp = 0.52;
  let baseMoisture = 0.54;
  let regionalTempBias = 0;
  let regionalMoistBias = 0;
  let coastalBoostScale = 1.0;

  if (archetype === 'heartland') {
    // Valdris Magna: lush temperate emerald forests, golden-green meadows, and snowy northern peaks
    baseTemp = 0.47;
    baseMoisture = 0.60;
    const valdris = model.continents[0];
    const vcX = valdris?.centerX ?? -1434;
    const vcZ = valdris?.centerZ ?? -1515;
    if (worldZ < vcZ - 850) {
      regionalTempBias -= smoothstep(vcZ - 850, vcZ - 1450, worldZ) * 0.18;
    }
    if (worldZ > vcZ - 420 && worldX > vcX - 400 && regionalMoist < 0.08) {
      // Bacia Auren & Campos Edras sunlit meadow corridors
      regionalMoistBias -= 0.12;
    }
  } else if (archetype === 'crescent_arc') {
    // Kaelthar Arco: broad sunlit prairies + dense east forests (Selvas Orun) + Vast Gulf & Velkar deltas
    baseTemp = 0.61;
    baseMoisture = 0.50;
    const kaelthar = model.continents[1];
    const kcX = kaelthar?.centerX ?? 369;
    const kcZ = kaelthar?.centerZ ?? 492;
    if (worldX > kcX + 760) {
      const eastWarm = smoothstep(kcX + 760, kcX + 1350, worldX);
      regionalTempBias += eastWarm * 0.16;
      regionalMoistBias += eastWarm * 0.24;
    }
    if (worldZ > kcZ + 620 && worldX < kcX + 520 && geo.elevation < 15) {
      // Pântanos Velkar & delta distributaries
      regionalMoistBias += 0.24;
    }
  } else if (archetype === 'highland_rift') {
    // Orodun Platô: arid desert plateau & canyon cliffs with lush green oasis pockets near drainage basins
    baseTemp = 0.75;
    baseMoisture = 0.19;
    coastalBoostScale = 0.28;
  } else if (archetype === 'volcanic_bastion') {
    // Ignis Bastion: hot volcanic core + cooled basalt plains supporting hardy pioneer scrub/woodland
    baseTemp = 0.76;
    baseMoisture = 0.34;
    coastalBoostScale = 0.45;
  } else if (archetype === 'boreal_fjord') {
    // Skarnhal Fiordes: arctic/glacial peaks, snow-clad plateaus, and sheltered boreal taiga
    baseTemp = 0.13;
    baseMoisture = 0.56;
  } else {
    // Secondary landmasses & archipelagos: classify Eryndor, Veyr, Cinzas, and Coroa Partida cleanly
    const eryndor = model.secondaryLandmasses[0];
    const veyr = model.secondaryLandmasses[1];
    const cinzas = model.archipelagos[1];
    const ignis = model.continents[3];
    const isEryndor =
      eryndor &&
      Math.hypot(worldX - eryndor.centerX, worldZ - eryndor.centerZ) <= eryndor.boundingRadius;
    const isVeyr =
      veyr &&
      Math.hypot(worldX - veyr.centerX, worldZ - veyr.centerZ) <= veyr.boundingRadius;
    const isCinzas =
      (cinzas &&
        Math.hypot(worldX - cinzas.centerX, worldZ - cinzas.centerZ) <= cinzas.boundingRadius) ||
      (ignis &&
        Math.hypot(worldX - ignis.centerX, worldZ - ignis.centerZ) <= ignis.boundingRadius * 1.15);

    if (isEryndor) {
      // Eryndor: verdant misty maritime woodland & temperate island
      baseTemp = 0.46;
      baseMoisture = 0.72;
    } else if (isVeyr) {
      // Veyr: cool rugged boreal-temperate maritime highland
      baseTemp = 0.30;
      baseMoisture = 0.62;
    } else if (isCinzas) {
      // Arquipélago das Cinzas: active volcanic cones grading into cooled green/scrub aprons
      baseTemp = 0.72;
      baseMoisture = 0.44;
      coastalBoostScale = 0.65;
    } else {
      // Coroa Partida & oceanic islets vary smoothly by Z latitude
      const latWarmth = clamp(0.5 - (worldZ / WORLD_HALF_SIZE) * 0.28, 0.25, 0.88);
      baseTemp = latWarmth + 0.14;
      baseMoisture = 0.68;
    }
  }

  // Global Z-latitude subtle gradient + elevation lapse rate
  const latitudeDelta = clamp((worldZ / WORLD_HALF_SIZE) * 0.14, -0.14, 0.14);
  const altitudeCooling = Math.max(0, geo.elevation - 18) * 0.0038;
  const geothermalWarmth = geo.volcanicActivity * 0.26;
  const temperature = clamp(
    baseTemp +
      regionalTempBias +
      latitudeDelta +
      macroClimate * 0.17 +
      localPatch * 0.06 -
      altitudeCooling +
      geothermalWarmth,
    -0.25,
    1.15,
  );

  // Coastal proximity boosts air humidity; high tectonic rain shadows dry inland slopes
  const coastalHumidity =
    (1 - smoothstep(0.05, 0.45, Math.max(0, geo.continentalness))) * 0.16 * coastalBoostScale;
  const riparianFactor = clamp(
    geo.hydrologyPotential * 0.82 + (geo.landform === 'valley' || geo.landform === 'depression' ? 0.26 : 0),
    0,
    1,
  );
  // Desert oases in Orodun (riparianFactor > 0.22) receive strong localized oasis humidity
  const oasisBoost = archetype === 'highland_rift' ? smoothstep(0.18, 0.55, riparianFactor) * 0.36 : 0;
  const rainShadow = geo.tectonicStress * 0.14 * Math.max(0, -macroClimate);
  const moisture = clamp(
    baseMoisture +
      regionalMoistBias +
      regionalMoist * 0.24 +
      localPatch * 0.11 +
      coastalHumidity +
      riparianFactor * 0.28 +
      oasisBoost -
      rainShadow -
      geo.volcanicActivity * 0.20,
    0.04,
    0.98,
  );

  const fertility = clamp(
    moisture * 0.55 +
      riparianFactor * 0.3 +
      (1 - smoothstep(0.28, 0.85, slope)) * 0.25 -
      geo.volcanicActivity * 0.38 -
      smoothstep(105, 185, geo.elevation) * 0.45,
    0,
    1,
  );

  const weights = computeEcosystemWeights(
    temperature,
    moisture,
    fertility,
    geo,
    slope,
    riparianFactor,
    archetype,
  );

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
    archG = 0.028;
  } else if (archetype === 'crescent_arc') {
    archR = 0.012;
    archG = 0.036;
    archB = -0.008;
  } else if (archetype === 'highland_rift') {
    archR = 0.056;
    archG = 0.012;
    archB = -0.028;
  } else if (archetype === 'volcanic_bastion') {
    archR = 0.008;
    archG = -0.006;
    archB = -0.004;
  } else if (archetype === 'boreal_fjord') {
    archR = 0.006;
    archG = 0.010;
    archB = 0.018;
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
