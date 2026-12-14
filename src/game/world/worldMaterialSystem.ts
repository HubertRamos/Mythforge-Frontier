import type { BurghStreetSample } from '../civilization/burghStreetSurface';
import { EcosystemSample, evaluateEcosystem } from './ecosystemGenerator';
import { GeoSample } from './geologyGenerator';
import { WaterVolumeSample } from './hydrologyGenerator';
import { fbm2D, gradientNoise2D, hash3i, smoothstep } from './prng';
import { VoxelMaterialId } from './worldConfig';

export interface MaterialVisualProfile {
  id: VoxelMaterialId;
  name: string;
  atlasIndex: number; // Index 0..15 into 4x4 procedural terrain atlas
  baseRgb: readonly [number, number, number];
  roughness: number;
  metalness: number;
  emissiveStrength: number;
  isRockStrata: boolean;
  isSubterranean: boolean;
  isSubaquatic: boolean;
}

export type SubterraneanLayer =
  | 'superficial'
  | 'intermediaria'
  | 'profunda'
  | 'abissal';

/**
 * 16-tile (4x4) stylized RPG material profiles mapped to VoxelMaterialId 2..21.
 */
export const WORLD_MATERIAL_PROFILES: Record<number, MaterialVisualProfile> = {
  2: {
    id: 2,
    name: 'Gramado / Relva',
    atlasIndex: 0,
    baseRgb: [0.28, 0.58, 0.22],
    roughness: 0.9,
    metalness: 0.02,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: false,
  },
  3: {
    id: 3,
    name: 'Areia Costeira / Dunas',
    atlasIndex: 2,
    baseRgb: [0.86, 0.76, 0.49],
    roughness: 0.86,
    metalness: 0.02,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: false,
  },
  4: {
    id: 4,
    name: 'Solo Fértil / Terra Úmida',
    atlasIndex: 1,
    baseRgb: [0.46, 0.30, 0.17],
    roughness: 0.92,
    metalness: 0.02,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: false,
  },
  5: {
    id: 5,
    name: 'Rocha Sedimentar / Calcário',
    atlasIndex: 5,
    baseRgb: [0.60, 0.54, 0.43],
    roughness: 0.88,
    metalness: 0.04,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: false,
    isSubaquatic: false,
  },
  6: {
    id: 6,
    name: 'Granito Alpino',
    atlasIndex: 6,
    baseRgb: [0.27, 0.32, 0.40],
    roughness: 0.86,
    metalness: 0.06,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: false,
    isSubaquatic: false,
  },
  7: {
    id: 7,
    name: 'Neve e Gelo Alpino',
    atlasIndex: 7,
    baseRgb: [0.76, 0.81, 0.87],
    roughness: 0.78,
    metalness: 0.02,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: false,
  },
  8: {
    id: 8,
    name: 'Basalto Vulcânico',
    atlasIndex: 8,
    baseRgb: [0.16, 0.15, 0.19],
    roughness: 0.86,
    metalness: 0.08,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: false,
    isSubaquatic: false,
  },
  9: {
    id: 9,
    name: 'Obsidiana / Crosta Ígnea',
    atlasIndex: 8,
    baseRgb: [0.18, 0.12, 0.13],
    roughness: 0.64,
    metalness: 0.14,
    emissiveStrength: 0.08,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  10: {
    id: 10,
    name: 'Sedimento Abissal',
    atlasIndex: 13,
    baseRgb: [0.10, 0.21, 0.31],
    roughness: 0.93,
    metalness: 0.03,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: true,
  },
  11: {
    id: 11,
    name: 'Crosta Hidrotermal',
    atlasIndex: 13,
    baseRgb: [0.54, 0.42, 0.24],
    roughness: 0.78,
    metalness: 0.12,
    emissiveStrength: 0.09,
    isRockStrata: true,
    isSubterranean: false,
    isSubaquatic: true,
  },
  12: {
    id: 12,
    name: 'Lama / Turfa de Pântano',
    atlasIndex: 3,
    baseRgb: [0.22, 0.27, 0.17],
    roughness: 0.72,
    metalness: 0.04,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: true,
  },
  13: {
    id: 13,
    name: 'Cascalho / Seixos Fluviais',
    atlasIndex: 4,
    baseRgb: [0.49, 0.46, 0.40],
    roughness: 0.87,
    metalness: 0.05,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: true,
  },
  14: {
    id: 14,
    name: 'Terra Árida / Terracota',
    atlasIndex: 9,
    baseRgb: [0.76, 0.44, 0.24],
    roughness: 0.91,
    metalness: 0.02,
    emissiveStrength: 0,
    isRockStrata: false,
    isSubterranean: false,
    isSubaquatic: false,
  },
  15: {
    id: 15,
    name: 'Ardósia Profunda / Rocha Matriz',
    atlasIndex: 14,
    baseRgb: [0.23, 0.27, 0.35],
    roughness: 0.82,
    metalness: 0.1,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  16: {
    id: 16,
    name: 'Veio Mineral / Minério',
    atlasIndex: 10,
    baseRgb: [0.58, 0.46, 0.26],
    roughness: 0.54,
    metalness: 0.48,
    emissiveStrength: 0.06,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  17: {
    id: 17,
    name: 'Cristal / Fungo Bioluminescente',
    atlasIndex: 11,
    baseRgb: [0.18, 0.66, 0.74],
    roughness: 0.38,
    metalness: 0.18,
    emissiveStrength: 0.45,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  18: {
    id: 18,
    name: 'Rocha com Algas / Recife',
    atlasIndex: 12,
    baseRgb: [0.22, 0.52, 0.37],
    roughness: 0.78,
    metalness: 0.04,
    emissiveStrength: 0.02,
    isRockStrata: true,
    isSubterranean: false,
    isSubaquatic: true,
  },
  19: {
    id: 19,
    name: 'Travertino / Espeleotema Calcário',
    atlasIndex: 5,
    baseRgb: [0.68, 0.58, 0.45],
    roughness: 0.76,
    metalness: 0.05,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  20: {
    id: 20,
    name: 'Gnaisse / Xisto Metamórfico',
    atlasIndex: 14,
    baseRgb: [0.28, 0.31, 0.40],
    roughness: 0.80,
    metalness: 0.11,
    emissiveStrength: 0,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
  21: {
    id: 21,
    name: 'Quartzo / Ametista Abissal',
    atlasIndex: 11,
    baseRgb: [0.42, 0.48, 0.88],
    roughness: 0.32,
    metalness: 0.22,
    emissiveStrength: 0.54,
    isRockStrata: true,
    isSubterranean: true,
    isSubaquatic: false,
  },
};

export interface SurfaceMaterialBlend {
  primary: VoxelMaterialId;
  secondary: VoxelMaterialId;
  /** 0 = pure primary, 1 = pure secondary */
  blend: number;
  /** 0 = dry, 1 = wet/saturated shore/mud */
  wetness: number;
  /** Packed atlas index for primary material (0..15) */
  primaryAtlas: number;
  /** Packed atlas index for secondary material (0..15) */
  secondaryAtlas: number;
  /** Tint color RGB [0..1] combining biome ground tint, geological rock hue, and moisture */
  tintRgb: [number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function getAtlasIndexForMaterial(matId: number): number {
  return WORLD_MATERIAL_PROFILES[matId]?.atlasIndex ?? 5;
}

/**
 * Classifies rich terrestrial & subaquatic surface material blends based on
 * altitude, slope, temperature, moisture, geology, ecosystem, and water proximity.
 * Guarantees natural gradual transitions across Grass↔Soil, Soil↔Sand, Grass↔Rock,
 * Snow↔Rock, Sand↔Water, and Wetland Mud↔Flora without sharp checkerboard cutoffs.
 */
export function evaluateSurfaceMaterialBlend(
  geo: GeoSample,
  eco: EcosystemSample,
  slopeSteepness: number, // 0 = flat, 1 = vertical cliff
  water: WaterVolumeSample | null,
  seedNum: number,
  burghStreetOverlay?: BurghStreetSample | null,
): SurfaceMaterialBlend {
  const wx = geo.worldX;
  const wz = geo.worldZ;
  const elev = geo.elevation;
  const noiseMicro = gradientNoise2D(wx * 0.045, wz * 0.045, seedNum + 911);
  const noisePatch = fbm2D(wx * 0.014, wz * 0.014, seedNum + 977, 2);

  let primary: VoxelMaterialId = geo.surfaceMaterial;
  let secondary: VoxelMaterialId = geo.subsurfaceMaterial;
  let blend = 0;
  let wetness = 0;

  const profileTint = (mat: VoxelMaterialId): readonly [number, number, number] =>
    WORLD_MATERIAL_PROFILES[mat]?.baseRgb ?? [0.5, 0.5, 0.5];

  // === 1. SUBAQUATIC MATERIALS (Ocean, Sea, River, Lake, Marsh, Reefs, Trenches) ===
  if (geo.isOcean || (water && water.hasWater && water.depth > 0.12)) {
    const depth = water?.hasWater ? water.depth : Math.max(0.2, -elev);
    const salinity = water?.hasWater ? water.salinity : 1.0;
    wetness = 1.0;

    if (geo.isHydrothermal) {
      primary = 11;
      secondary = 8;
      blend = clamp(0.18 + noisePatch * 0.25, 0, 0.6);
    } else if (geo.landform === 'ocean_trench' || elev < -112) {
      primary = 10;
      secondary = 15;
      blend = clamp(0.2 + slopeSteepness * 0.7, 0, 0.85);
    } else if (water?.waterType === 'marsh' || (salinity < 0.5 && eco.primary === 'wetland')) {
      primary = 12; // Marsh mud / peat
      secondary = 13; // Gravel patches
      blend = clamp((noisePatch * 0.5 + 0.5) * 0.35 + slopeSteepness * 0.4, 0, 0.75);
    } else if (water?.waterType === 'river') {
      // Fast rivers expose cobbles/gravel + sandbars
      const cobbleBias = smoothstep(0.9, 2.2, water.currentSpeed) * 0.7 + slopeSteepness * 0.45;
      primary = cobbleBias > 0.42 ? 13 : 3;
      secondary = cobbleBias > 0.42 ? 5 : 13;
      blend = clamp(0.25 + noiseMicro * 0.2 + slopeSteepness * 0.35, 0, 0.85);
    } else if (
      geo.landform === 'mid_ocean_ridge' ||
      geo.landform === 'seamount' ||
      geo.volcanicActivity > 0.35
    ) {
      primary = 8;
      secondary = depth < 24 ? 18 : 10;
      blend = clamp(0.22 + (depth < 24 ? 0.35 : 0.25) + noisePatch * 0.2, 0, 0.8);
    } else if (depth < 24 && (slopeSteepness > 0.22 || noisePatch > 0.22)) {
      // Shallow rocky coral/algae reef pockets & shelf sand
      primary = slopeSteepness > 0.3 ? 18 : 3;
      secondary = slopeSteepness > 0.3 ? 3 : 18;
      blend = clamp(smoothstep(0.1, 0.45, slopeSteepness + noisePatch * 0.28), 0, 0.85);
    } else if (depth < 28) {
      primary = 3; // Shelf sand
      secondary = 13; // Gravel / sediment
      blend = clamp(smoothstep(8, 28, depth) * 0.65 + noisePatch * 0.2, 0, 0.85);
    } else {
      primary = 10; // Abyssal silt
      secondary = slopeSteepness > 0.28 ? 6 : 13;
      blend = clamp(slopeSteepness * 0.7 + noisePatch * 0.15, 0, 0.8);
    }

    const pRgb = profileTint(primary);
    const sRgb = profileTint(secondary);
    return {
      primary,
      secondary,
      blend,
      wetness,
      primaryAtlas: getAtlasIndexForMaterial(primary),
      secondaryAtlas: getAtlasIndexForMaterial(secondary),
      tintRgb: [
        clamp(lerp(pRgb[0], sRgb[0], blend) + noiseMicro * 0.03, 0.04, 0.96),
        clamp(lerp(pRgb[1], sRgb[1], blend) + noiseMicro * 0.03, 0.04, 0.96),
        clamp(lerp(pRgb[2], sRgb[2], blend) + noiseMicro * 0.03, 0.04, 0.96),
      ],
    };
  }

  // === 2. TERRESTRIAL VOLCANIC & HYDROTHERMAL ZONES ===
  if (geo.isHydrothermal || geo.volcanicActivity > 0.46 || geo.surfaceMaterial === 9) {
    const volcT = smoothstep(0.42, 0.88, geo.volcanicActivity);
    const isLavaSeam = geo.surfaceMaterial === 9;
    if (geo.isHydrothermal) {
      primary = 11;
      secondary = 8;
      blend = clamp(0.28 + noisePatch * 0.25, 0.12, 0.68);
    } else if (isLavaSeam) {
      primary = 9;
      secondary = 8;
      blend = clamp(0.32 + slopeSteepness * 0.28 + noisePatch * 0.14, 0.15, 0.65);
    } else {
      // Cones, slopes & crater rims remain dark volcanic basalt (8) + ash slate (15) / granite (6)
      primary = 8;
      secondary = slopeSteepness > 0.34 ? 6 : 15;
      blend = clamp((1 - volcT) * 0.45 + slopeSteepness * 0.36 + (noisePatch * 0.5 + 0.5) * 0.22, 0, 0.78);
    }
    const pRgb =
      primary === 9
        ? ([0.24, 0.13, 0.11] as const)
        : profileTint(primary);
    const sRgb = profileTint(secondary);
    return {
      primary,
      secondary,
      blend,
      wetness: 0,
      primaryAtlas: getAtlasIndexForMaterial(primary),
      secondaryAtlas: getAtlasIndexForMaterial(secondary),
      tintRgb: [
        clamp(lerp(pRgb[0], sRgb[0], blend) + noiseMicro * 0.025, 0.05, 0.95),
        clamp(lerp(pRgb[1], sRgb[1], blend) + noiseMicro * 0.02, 0.05, 0.95),
        clamp(lerp(pRgb[2], sRgb[2], blend) + noiseMicro * 0.02, 0.05, 0.95),
      ],
    };
  }

  // === 3. TERRESTRIAL CLIMATIC, TOPOGRAPHIC & MOISTURE SURFACE ===
  const shoreDist = water && water.hasWater ? water.shoreDistance : Math.max(0, elev);
  wetness = clamp(
    (eco.primary === 'wetland' ? 0.65 : 0) +
      (1 - smoothstep(0.4, 4.5, elev)) * 0.45 +
      (eco.riparianFactor * 0.35) -
      (eco.primary === 'arid_scrub' ? 0.4 : 0),
    0,
    1,
  );

  const isAridRegion = eco.continentArchetype === 'highland_rift';
  const isArcticRegion = eco.continentArchetype === 'boreal_fjord' || eco.temperature < 0.17;
  const isCooledVolcanic =
    (eco.continentArchetype === 'volcanic_bastion' || geo.volcanicActivity > 0.22) &&
    geo.volcanicActivity <= 0.48;

  // Determine base soil/turf pair by biome, geology & moisture
  if (isCooledVolcanic && (geo.volcanicActivity > 0.22 || eco.primary === 'volcanic_barren')) {
    // Cooled basalt & dark ash aprons grading gradually into sparse pioneer moss/soil
    primary = 8;
    secondary = eco.moisture > 0.48 && geo.volcanicActivity < 0.28 ? 2 : 15;
    blend = clamp(smoothstep(0.46, 0.20, geo.volcanicActivity) * 0.65 + noisePatch * 0.15, 0.08, 0.75);
  } else if (eco.continentArchetype === 'volcanic_bastion' && eco.primary === 'arid_scrub') {
    primary = 8;
    secondary = 4;
    blend = clamp(0.25 + (noisePatch * 0.5 + 0.5) * 0.42, 0.1, 0.72);
  } else if (eco.primary === 'arid_scrub' || (isAridRegion && eco.primary === 'savanna')) {
    primary = noisePatch > 0.15 ? 3 : 14;
    secondary = noisePatch > 0.15 ? 14 : 5;
    blend = clamp(0.28 + (noisePatch * 0.5 + 0.5) * 0.52, 0, 0.85);
  } else if (eco.primary === 'coastal_dunes' || elev < 2.8) {
    const grassInvasion = smoothstep(1.1, 4.2, elev) * (1 - slopeSteepness * 0.7);
    primary =
      eco.continentArchetype === 'volcanic_bastion'
        ? 8
        : isArcticRegion && elev > 1.8
          ? 6
          : 3;
    secondary =
      eco.continentArchetype === 'volcanic_bastion'
        ? 15
        : isArcticRegion
          ? 7
          : isAridRegion
            ? 14
            : eco.moisture > 0.58
              ? 4
              : 2;
    blend = clamp(grassInvasion * 0.75 + noiseMicro * 0.1, 0, 0.85);
  } else if (eco.primary === 'wetland') {
    primary = wetness > 0.55 ? 12 : 4;
    secondary = 2;
    blend = clamp(0.28 + (1 - wetness) * 0.45 + noisePatch * 0.15, 0, 0.8);
  } else if (eco.primary === 'savanna') {
    primary = 2;
    secondary = 14;
    blend = clamp(0.24 + (1 - eco.moisture) * 0.45 + noisePatch * 0.2, 0, 0.75);
  } else if (eco.primary === 'alpine_tundra' && elev < 146) {
    const snowAllow = isArcticRegion
      ? smoothstep(6.5, 16.0, elev) * (1 - smoothstep(0.24, 0.46, slopeSteepness))
      : smoothstep(108, 138, elev) * (1 - slopeSteepness * 0.6);
    if (snowAllow > 0.42) {
      primary = 7;
      secondary = 6;
      blend = clamp((1 - snowAllow) * 0.45 + slopeSteepness * 0.35, 0, 0.34);
    } else {
      primary = 6;
      secondary = isArcticRegion && elev > 10 ? 7 : 2;
      blend = clamp(snowAllow * 0.6 + (noisePatch * 0.5 + 0.5) * 0.15, 0, 0.35);
    }
  } else if (isArcticRegion && eco.primary === 'boreal_taiga') {
    // Crisp contrast between snow-draped clearings/ridges and deep dark boreal pine-moss pockets (no muddy aqua smear)
    const snowBias = smoothstep(8.0, 26.0, elev) * 0.65 + (noisePatch * 0.5 + 0.5) * 0.48 - slopeSteepness * 0.45;
    if (snowBias > 0.54) {
      primary = 7;
      secondary = slopeSteepness > 0.24 ? 6 : 2;
      blend = clamp((0.68 - snowBias) * 0.65 + slopeSteepness * 0.3, 0, 0.24);
    } else {
      primary = 2;
      secondary = snowBias > 0.42 ? 7 : 4;
      blend = clamp(snowBias > 0.42 ? (snowBias - 0.36) * 1.1 : 0.18 + (noiseMicro * 0.5 + 0.5) * 0.16, 0.06, 0.30);
    }
  } else {
    // Forests, woodlands, grasslands: lush grass transitioning naturally into moist soil/loam
    primary = 2;
    secondary = 4;
    const soilExpose =
      smoothstep(0.14, 0.36, slopeSteepness) * 0.65 +
      (eco.primary === 'dense_forest' ? 0.18 : 0.08) +
      noisePatch * 0.16;
    blend = clamp(soilExpose, 0, 0.72);
  }

  // Elevation rock & alpine/glacial snow strata (snowline sits low on arctic Skarnhal plateaus & peaks)
  const snowBaseElev = isArcticRegion ? 24 : eco.temperature < 0.28 ? 114 : 144;
  const rockBaseElev = isArcticRegion ? 16 : 88;
  if (elev >= snowBaseElev + 2) {
    const snowAllow =
      smoothstep(snowBaseElev, snowBaseElev + 22, elev) *
      (1 - smoothstep(0.24, 0.50, slopeSteepness));
    if (snowAllow > 0.44) {
      primary = 7;
      secondary = 6;
      blend = clamp((1 - snowAllow) * 0.45 + slopeSteepness * 0.45, 0, 0.36);
    } else {
      primary = 6;
      secondary = 7;
      blend = clamp(snowAllow * 0.65, 0, 0.38);
    }
  } else if (elev > rockBaseElev) {
    const rockClimb = smoothstep(rockBaseElev, snowBaseElev + 2, elev);
    if (isArcticRegion && slopeSteepness < 0.24) {
      // Flat/gentle mid-arctic terrain stays snowy rather than gray rock
      primary = 7;
      secondary = 6;
      blend = clamp(slopeSteepness * 0.8 + (noisePatch * 0.5 + 0.5) * 0.12, 0, 0.28);
    } else if (rockClimb > 0.45) {
      secondary = primary;
      primary = isAridRegion ? 14 : 6;
      blend = clamp(1 - rockClimb * 0.85, 0.08, 0.65);
    } else {
      secondary = isAridRegion ? 14 : 6;
      blend = Math.max(blend, rockClimb * 0.75);
    }
  }

  // Steep cliff faces always transition into exposed rock strata (terracotta/sandstone on Orodun, basalt on Ignis, granite/limestone elsewhere)
  if (slopeSteepness > 0.24) {
    const cliffRock: VoxelMaterialId = isAridRegion
      ? slopeSteepness > 0.46
        ? 14
        : 5
      : geo.landform === 'volcanic_region' || isCooledVolcanic
        ? 8
        : elev > 82 || isArcticRegion
          ? 6
          : 5;
    const cliffWeight = smoothstep(0.22, 0.50, slopeSteepness);
    if (cliffWeight > 0.54) {
      secondary = primary;
      primary = cliffRock;
      blend = clamp((1 - cliffWeight) * 0.65, 0.04, 0.34);
    } else {
      secondary = cliffRock;
      blend = Math.max(blend, cliffWeight * 0.82);
    }
  }

  // Waterline shore transition (sand/mud wet collar near lakes & rivers)
  if (shoreDist > 0 && shoreDist < 2.2 && primary === 2) {
    secondary = eco.moisture > 0.62 ? 12 : 3;
    blend = Math.max(blend, (1 - shoreDist / 2.2) * 0.65);
  }

  // Compute unified RPG stylized tint harmonizing ecosystem flora groundTint & rock/snow/terracotta tones
  const useEcoP = primary === 2 || primary === 4;
  const useEcoS = secondary === 2 || secondary === 4;
  const aridLimestoneBoost: readonly [number, number, number] = [0.78, 0.52, 0.30];
  const pRgb = useEcoP
    ? eco.groundTint
    : isAridRegion && primary === 5
      ? aridLimestoneBoost
      : profileTint(primary);
  const sRgb = useEcoS
    ? eco.groundTint
    : isAridRegion && secondary === 5
      ? aridLimestoneBoost
      : profileTint(secondary);

  const wetDarken = 1 - wetness * 0.14;
  const tintRgb: [number, number, number] = [
    clamp((lerp(pRgb[0], sRgb[0], blend) + noiseMicro * 0.03) * wetDarken, 0.04, 0.96),
    clamp((lerp(pRgb[1], sRgb[1], blend) + noiseMicro * 0.03) * wetDarken, 0.04, 0.96),
    clamp((lerp(pRgb[2], sRgb[2], blend) + noiseMicro * 0.025) * wetDarken, 0.04, 0.96),
  ];

  const basePrimaryAtlas = getAtlasIndexForMaterial(primary);
  const baseSecondaryAtlas = getAtlasIndexForMaterial(secondary);

  if (burghStreetOverlay && burghStreetOverlay.pavingStrength > 0.04 && slopeSteepness < 0.36) {
    const pStr = clamp(burghStreetOverlay.pavingStrength * (1 - smoothstep(0.24, 0.36, slopeSteepness)), 0, 1);
    if (pStr > 0.04) {
      const sTint = burghStreetOverlay.tintRgb;
      const mixedTint: [number, number, number] = [
        clamp(lerp(tintRgb[0], sTint[0], pStr), 0.04, 0.96),
        clamp(lerp(tintRgb[1], sTint[1], pStr), 0.04, 0.96),
        clamp(lerp(tintRgb[2], sTint[2], pStr), 0.04, 0.96),
      ];
      if (burghStreetOverlay.isCorePaving) {
        return {
          primary: burghStreetOverlay.primaryMaterial,
          secondary: primary,
          blend: burghStreetOverlay.atlasBlend,
          wetness: Math.max(wetness * 0.35, 0.04),
          primaryAtlas: burghStreetOverlay.primaryAtlas,
          secondaryAtlas: burghStreetOverlay.secondaryAtlas,
          tintRgb: mixedTint,
        };
      }
      return {
        primary: pStr > 0.48 ? burghStreetOverlay.primaryMaterial : primary,
        secondary: pStr > 0.48 ? primary : burghStreetOverlay.primaryMaterial,
        blend: clamp(lerp(blend, burghStreetOverlay.primaryAtlas === 15 ? 0.55 : 0.45, pStr), 0, 0.95),
        wetness: Math.max(wetness * 0.5, 0.03),
        primaryAtlas: pStr > 0.46 ? burghStreetOverlay.primaryAtlas : basePrimaryAtlas,
        secondaryAtlas: pStr > 0.46 ? basePrimaryAtlas : burghStreetOverlay.primaryAtlas,
        tintRgb: mixedTint,
      };
    }
  }

  return {
    primary,
    secondary,
    blend,
    wetness,
    primaryAtlas: basePrimaryAtlas,
    secondaryAtlas: baseSecondaryAtlas,
    tintRgb,
  };
}

/**
 * Maps depth below surface & absolute subterranean altitude to the 4 gradual geological layers.
 */
export function resolveSubterraneanLayer(wy: number, depth: number): SubterraneanLayer {
  if (depth <= 42 && wy >= -36) {
    return 'superficial';
  }
  if (depth <= 98 && wy >= -96) {
    return 'intermediaria';
  }
  if (wy >= -156) {
    return 'profunda';
  }
  return 'abissal';
}

/**
 * Deterministic 3D mineral vein / crystal cluster evaluator.
 * Forms connected, elongated ore seams & crystal geodes in 3D space anchored to
 * 6m/10m macro cells warped by local rock coordinates and world seed.
 */
function evaluateConnectedMineralVein(
  wx: number,
  wy: number,
  wz: number,
  seedNum: number,
  cellSize: number,
  thickness: number,
  salt: number,
): number {
  const gx = Math.floor(wx / cellSize);
  const gy = Math.floor(wy / cellSize);
  const gz = Math.floor(wz / cellSize);
  const lx = wx - gx * cellSize;
  const ly = wy - gy * cellSize;
  const lz = wz - gz * cellSize;

  let bestScore = 0;
  // Check neighboring 2x2x2 lattice anchors near cell corners so veins cross chunk & cell boundaries seamlessly
  for (let dz = 0; dz <= 1; dz++) {
    const cz = gz + dz;
    for (let dy = 0; dy <= 1; dy++) {
      const cy = gy + dy;
      for (let dx = 0; dx <= 1; dx++) {
        const cx = gx + dx;
        const hGate = hash3i(cx, cy, cz, seedNum + salt);
        if (hGate < 0.72) continue;

        const hOffX = hash3i(cx, cy, cz, seedNum + salt + 101);
        const hOffY = hash3i(cx, cy, cz, seedNum + salt + 211);
        const hOffZ = hash3i(cx, cy, cz, seedNum + salt + 307);
        const ax = (dx + 0.15 + hOffX * 0.7) * cellSize;
        const ay = (dy + 0.15 + hOffY * 0.7) * cellSize;
        const az = (dz + 0.15 + hOffZ * 0.7) * cellSize;

        // Deterministic vein strike direction vector (dip & strike angled by geology)
        const dirX = (hash3i(cx, cy, cz, seedNum + salt + 401) - 0.5) * 2.0;
        const dirY = (hash3i(cx, cy, cz, seedNum + salt + 503) - 0.35) * 1.4;
        const dirZ = (hash3i(cx, cy, cz, seedNum + salt + 607) - 0.5) * 2.0;
        const dirLen = Math.hypot(dirX, dirY, dirZ) || 1;
        const nx = dirX / dirLen;
        const ny = dirY / dirLen;
        const nz = dirZ / dirLen;

        const rx = lx - ax;
        const ry = ly - ay;
        const rz = lz - az;
        const along = rx * nx + ry * ny + rz * nz;
        const halfLen = cellSize * (0.45 + (hGate - 0.72) * 1.65);
        const clampedAlong = Math.max(-halfLen, Math.min(halfLen, along));

        const px = rx - nx * clampedAlong;
        const py = ry - ny * clampedAlong;
        const pz = rz - nz * clampedAlong;
        const dist = Math.hypot(px, py, pz);
        if (dist < thickness) {
          const s = 1 - dist / thickness;
          if (s > bestScore) bestScore = s;
        }
      }
    }
  }
  return bestScore;
}

/**
 * Classifies subterranean voxel layers by depth below surface, geological landform,
 * tectonic stress, volcanic activity, and connected deterministic 3D mineral/crystal veins.
 * Supports smooth transitions across Superficial -> Intermediaria -> Profunda -> Abissal strata.
 */
export function classifySubterraneanVoxel(
  wx: number,
  wy: number,
  wz: number,
  surfaceY: number,
  surfaceMat: VoxelMaterialId,
  subsurfaceMat: VoxelMaterialId,
  geo: Pick<GeoSample, 'volcanicActivity' | 'isOcean' | 'landform' | 'tectonicStress'>,
  seedNum: number,
  featureRole: 'rock' | 'speleothem' | 'pillar' | 'crystal' | 'abyss_rim' = 'rock',
): VoxelMaterialId {
  const depth = surfaceY - wy;
  if (depth <= 0) return surfaceMat;

  // Immediate topsoil / subsoil / sand collar (1..3m)
  if (depth <= 3 && featureRole === 'rock') {
    if (surfaceMat === 7 && depth === 1) return 7;
    if (surfaceMat === 3 && depth <= 2) return 3;
    if (surfaceMat === 12 && depth <= 2) return 12;
    return subsurfaceMat;
  }

  const layer = resolveSubterraneanLayer(wy, depth);

  if (featureRole === 'crystal') {
    return layer === 'profunda' || layer === 'abissal' ? 21 : 17;
  }
  if (featureRole === 'speleothem') {
    return layer === 'abissal' ? 9 : layer === 'profunda' ? 20 : 19;
  }
  if (featureRole === 'pillar') {
    return layer === 'abissal'
      ? 9
      : layer === 'profunda'
        ? 15
        : layer === 'intermediaria'
          ? 20
          : 6;
  }
  if (featureRole === 'abyss_rim') {
    return layer === 'abissal' ? 9 : 15;
  }

  const tectonicRichness = clamp(geo.tectonicStress * 0.8 + geo.volcanicActivity * 0.55, 0, 1);

  // Connected 3D ore seams & crystal geodes (higher frequency/density in high tectonic stress & deep strata)
  const oreThickness =
    layer === 'abissal'
      ? 1.95 + tectonicRichness * 0.45
      : layer === 'profunda'
        ? 1.75 + tectonicRichness * 0.4
        : layer === 'intermediaria'
          ? 1.55 + tectonicRichness * 0.35
          : 1.32 + tectonicRichness * 0.28;
  const oreVein =
    depth >= 5
      ? evaluateConnectedMineralVein(wx, wy, wz, seedNum, 8, oreThickness, 1301)
      : 0;
  const crystalVein =
    depth >= 12
      ? evaluateConnectedMineralVein(wx, wy, wz, seedNum, 10, 1.38 + tectonicRichness * 0.38, 2909)
      : 0;

  // Volcanic thermal zones: basalt columns transitioning into obsidian/ember crust at depth + thermal crystal pockets
  if (geo.volcanicActivity > 0.44 || (layer === 'abissal' && wy < -176)) {
    const obsidianGate = hash3i(wx >> 1, wy >> 1, wz >> 1, seedNum + 409);
    if (crystalVein > 0.36 && (depth > 16 || wy < -150)) {
      return 21;
    }
    if (oreVein > 0.42 && depth > 10) {
      return 16;
    }
    if (layer === 'abissal' && obsidianGate > 0.62) {
      return 9;
    }
    if (depth > 14 && obsidianGate > 0.80) {
      return 9;
    }
    if (wy < -186 && obsidianGate > 0.88) {
      return 21;
    }
    return 8;
  }

  const cellNoise = hash3i(Math.floor(wx / 2), Math.floor(wy / 2), Math.floor(wz / 2), seedNum + 773);
  const fineNoise = hash3i(wx, wy, wz, seedNum + 997);
  const strataWave = Math.sin(wx * 0.055 + wz * 0.048) * 3.5 + Math.cos(wx * 0.024 - wz * 0.031) * 2.5;

  // Bioluminescent crystal & quartz veins + ore seams scale cleanly across depth strata
  if (layer === 'abissal') {
    if (crystalVein > 0.24 || (cellNoise > 0.85 && fineNoise > 0.36)) {
      return crystalVein > 0.48 || fineNoise > 0.56 ? 21 : 17;
    }
    if (oreVein > 0.24 || (cellNoise > 0.74 && fineNoise > 0.42)) {
      return 16;
    }
    if (wy <= -196 || fineNoise < 0.28) {
      return 9; // Obsidian / scorched abyssal crust near bedrock floor
    }
    return 15; // Deep slate / bedrock matrix
  }

  if (layer === 'profunda') {
    if (crystalVein > 0.28 || (cellNoise > 0.88 && fineNoise > 0.38)) {
      return crystalVein > 0.52 || fineNoise > 0.58 ? 21 : 17;
    }
    if (oreVein > 0.26 || (cellNoise > 0.79 && fineNoise > 0.4)) {
      return 16;
    }
    if (wy + strataWave < -124) {
      return 15; // Dense deep slate
    }
    return cellNoise > 0.48 ? 20 : 15;
  }

  if (layer === 'intermediaria') {
    if (depth >= 22 && (crystalVein > 0.35 || (cellNoise > 0.91 && fineNoise > 0.38))) {
      return 17; // Connected cavern quartz crystals
    }
    if (oreVein > 0.28 || (cellNoise > 0.82 && fineNoise > 0.4)) {
      return 16; // Continuous granite/gneiss ore seams
    }
    if (depth > 48 + strataWave || geo.tectonicStress > 0.42) {
      return cellNoise > 0.42 ? 20 : 15; // Metamorphic gneiss / deep slate transition
    }
    return 6; // Granite / compacted rock
  }

  // Superficial layer (3..42m): sedimentary limestone, sandstone/travertine pockets, granite cores, shallow connected ore seams
  if (depth >= 14 && (crystalVein > 0.44 || (cellNoise > 0.94 && fineNoise > 0.42))) {
    return 17;
  }
  if (depth >= 5 && (oreVein > 0.32 || (cellNoise > 0.86 && fineNoise > 0.42))) {
    return 16;
  }
  if (depth >= 15 && (geo.tectonicStress > 0.34 || depth > 26 + strataWave) && cellNoise < 0.44) {
    return 15; // Fractured deep slate roots below ridges & tectonic zones
  }
  if (surfaceY > 74 || geo.tectonicStress > 0.34 || depth > 18 + strataWave) {
    return 6;
  }
  if (depth > 9 && cellNoise > 0.72) {
    return 19; // Sedimentary travertine collar
  }
  return 5; // Sedimentary limestone
}
