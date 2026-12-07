import { EcosystemSample, EcosystemType } from './ecosystemGenerator';

export type VegetationCategory = 'tree' | 'understory' | 'prop';

export type VegetationSpeciesId =
  // Trees (9)
  | 'oak_ancient'
  | 'pine_tall'
  | 'spruce_boreal'
  | 'tropical_emergent'
  | 'coastal_palm'
  | 'acacia_savanna'
  | 'birch_silver'
  | 'cypress_wetland'
  | 'juniper_gnarled'
  // Understory / Rasteira (7)
  | 'grass_lush'
  | 'grass_dry'
  | 'wildflower_cluster'
  | 'fern_broad'
  | 'shrub_berry'
  | 'wetland_reeds'
  | 'desert_cactus'
  // Natural Props (4)
  | 'boulder_mossy'
  | 'rock_cluster'
  | 'fallen_log'
  | 'exposed_roots';

export type VegetationCollisionKind =
  | 'none'
  | 'trunk_cylinder'
  | 'boulder_cylinder'
  | 'fallen_log_box'
  | 'conditional_shrub_cylinder';

export interface VegetationCollisionProfile {
  kind: VegetationCollisionKind;
  /** Horizontal collider radius (or half-depth along local Z for fallen_log_box) at scale = 1.0 */
  radius: number;
  /** Oriented box half-length along local X at scale = 1.0 (used for fallen_log_box) */
  halfLength?: number;
  /** Vertical collider height at scale = 1.0 */
  height: number;
  /** Minimum instance scale required to emit collision (for conditional shrubs) */
  minScaleForCollision?: number;
  /** Whether this species participates in per-unit OcclusionFader camera transparency */
  cameraOccludes: boolean;
  /** Whether solid core (trunk / boulder / rock) physically stops the camera lens from clipping inside */
  cameraSolidStop: boolean;
}

export interface VegetationSpeciesDef {
  id: VegetationSpeciesId;
  name: string;
  category: VegetationCategory;
  /** Weight per ecosystem formation */
  ecosystemWeights: Partial<Record<EcosystemType, number>>;
  /** Continental archetype multipliers for regional identity & endemism */
  archetypeBiases: Partial<Record<EcosystemSample['continentArchetype'], number>>;
  minElevation: number;
  maxElevation: number;
  maxSlope: number;
  minMoisture: number;
  maxMoisture: number;
  minTemp: number;
  maxTemp: number;
  /** Minimum center-to-center spacing against same layer (m) */
  minSpacing: number;
  baseHeight: number;
  baseRadius: number;
  scaleMin: number;
  scaleMax: number;
  /** Selective physical collision & camera occlusion profile */
  collision: VegetationCollisionProfile;
  /** Whether wind sway animates foliage vertices */
  windSwayStrength: number;
  barkColorHex: number;
  foliageColorHex: number;
  secondaryColorHex: number;
  /** Regional foliage palette adjustments by continent archetype */
  regionalFoliageHex?: Partial<Record<EcosystemSample['continentArchetype'], number>>;
}

export const VEGETATION_CATALOG: Record<VegetationSpeciesId, VegetationSpeciesDef> = {
  oak_ancient: {
    id: 'oak_ancient',
    name: 'Carvalho Ancestral',
    category: 'tree',
    ecosystemWeights: {
      temperate_forest: 1.5,
      woodland: 1.7,
      dense_forest: 0.9,
      grassland: 0.9,
      wetland: 0.25,
    },
    archetypeBiases: {
      heartland: 1.45,
      crescent_arc: 0.55,
      highland_rift: 0.7,
      volcanic_bastion: 0.25,
      boreal_fjord: 0.35,
      archipelago: 0.8,
    },
    minElevation: 1.8,
    maxElevation: 95,
    maxSlope: 0.45,
    minMoisture: 0.34,
    maxMoisture: 0.95,
    minTemp: 0.22,
    maxTemp: 0.86,
    minSpacing: 5.4,
    baseHeight: 8.6,
    baseRadius: 3.4,
    scaleMin: 0.78,
    scaleMax: 1.38,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.56,
      height: 4.8,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.14,
    barkColorHex: 0x5c4331,
    foliageColorHex: 0x3b6e32,
    secondaryColorHex: 0x4f843a,
    regionalFoliageHex: {
      heartland: 0x3c7132,
      highland_rift: 0x627335,
      boreal_fjord: 0x4e6c38,
    },
  },

  pine_tall: {
    id: 'pine_tall',
    name: 'Pinheiro da Serra',
    category: 'tree',
    ecosystemWeights: {
      dense_forest: 1.6,
      montane_forest: 1.7,
      temperate_forest: 0.9,
      boreal_taiga: 0.95,
      woodland: 0.5,
    },
    archetypeBiases: {
      heartland: 1.0,
      boreal_fjord: 1.25,
      highland_rift: 1.15,
      volcanic_bastion: 0.65,
      crescent_arc: 0.3,
    },
    minElevation: 3.0,
    maxElevation: 156,
    maxSlope: 0.62,
    minMoisture: 0.24,
    maxMoisture: 0.94,
    minTemp: -0.1,
    maxTemp: 0.76,
    minSpacing: 4.0,
    baseHeight: 11.2,
    baseRadius: 2.3,
    scaleMin: 0.72,
    scaleMax: 1.42,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.4,
      height: 6.5,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.12,
    barkColorHex: 0x4c372a,
    foliageColorHex: 0x265432,
    secondaryColorHex: 0x32693e,
    regionalFoliageHex: {
      boreal_fjord: 0x234c3a,
      highland_rift: 0x335c37,
      volcanic_bastion: 0x2b422d,
    },
  },

  spruce_boreal: {
    id: 'spruce_boreal',
    name: 'Abeto Boreal',
    category: 'tree',
    ecosystemWeights: {
      boreal_taiga: 1.9,
      montane_forest: 1.35,
      alpine_tundra: 1.1,
      dense_forest: 0.55,
    },
    archetypeBiases: {
      boreal_fjord: 1.9,
      heartland: 0.45,
      highland_rift: 0.85,
      volcanic_bastion: 0.45,
      crescent_arc: 0.08,
    },
    minElevation: 2.5,
    maxElevation: 162,
    maxSlope: 0.65,
    minMoisture: 0.26,
    maxMoisture: 0.95,
    minTemp: -0.25,
    maxTemp: 0.48,
    minSpacing: 3.7,
    baseHeight: 9.8,
    baseRadius: 1.9,
    scaleMin: 0.7,
    scaleMax: 1.32,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.34,
      height: 6.0,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.1,
    barkColorHex: 0x3f3028,
    foliageColorHex: 0x1e4a3b,
    secondaryColorHex: 0x356151,
    regionalFoliageHex: {
      boreal_fjord: 0x224c41,
      highland_rift: 0x29503b,
    },
  },

  tropical_emergent: {
    id: 'tropical_emergent',
    name: 'Samaúma Tropical',
    category: 'tree',
    ecosystemWeights: {
      tropical_forest: 2.0,
      dense_forest: 0.9,
      wetland: 0.75,
    },
    archetypeBiases: {
      crescent_arc: 1.95,
      archipelago: 1.4,
      heartland: 0.25,
      boreal_fjord: 0.0,
      highland_rift: 0.15,
    },
    minElevation: 1.4,
    maxElevation: 82,
    maxSlope: 0.46,
    minMoisture: 0.52,
    maxMoisture: 0.98,
    minTemp: 0.58,
    maxTemp: 1.1,
    minSpacing: 5.6,
    baseHeight: 12.6,
    baseRadius: 4.2,
    scaleMin: 0.82,
    scaleMax: 1.42,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.72,
      height: 8.0,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.15,
    barkColorHex: 0x6b5642,
    foliageColorHex: 0x216b2f,
    secondaryColorHex: 0x39873b,
    regionalFoliageHex: {
      crescent_arc: 0x1f6e33,
      archipelago: 0x297837,
    },
  },

  coastal_palm: {
    id: 'coastal_palm',
    name: 'Palmeira Costeira',
    category: 'tree',
    ecosystemWeights: {
      coastal_dunes: 1.85,
      tropical_forest: 1.15,
      savanna: 0.45,
      wetland: 0.55,
    },
    archetypeBiases: {
      crescent_arc: 1.75,
      archipelago: 1.85,
      highland_rift: 0.55,
      heartland: 0.35,
      boreal_fjord: 0.0,
    },
    minElevation: 0.75,
    maxElevation: 26,
    maxSlope: 0.38,
    minMoisture: 0.28,
    maxMoisture: 0.96,
    minTemp: 0.48,
    maxTemp: 1.1,
    minSpacing: 4.0,
    baseHeight: 8.2,
    baseRadius: 2.8,
    scaleMin: 0.76,
    scaleMax: 1.28,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.3,
      height: 6.2,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.24,
    barkColorHex: 0x7c6348,
    foliageColorHex: 0x3a7d31,
    secondaryColorHex: 0x5d9c3d,
  },

  acacia_savanna: {
    id: 'acacia_savanna',
    name: 'Acácia de Savana',
    category: 'tree',
    ecosystemWeights: {
      savanna: 2.0,
      woodland: 0.7,
      grassland: 0.65,
      arid_scrub: 0.75,
    },
    archetypeBiases: {
      highland_rift: 1.75,
      crescent_arc: 1.25,
      volcanic_bastion: 0.85,
      heartland: 0.35,
      boreal_fjord: 0.0,
    },
    minElevation: 1.8,
    maxElevation: 98,
    maxSlope: 0.4,
    minMoisture: 0.14,
    maxMoisture: 0.62,
    minTemp: 0.46,
    maxTemp: 1.05,
    minSpacing: 6.0,
    baseHeight: 7.4,
    baseRadius: 4.1,
    scaleMin: 0.75,
    scaleMax: 1.32,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.42,
      height: 4.5,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.14,
    barkColorHex: 0x574234,
    foliageColorHex: 0x5c732e,
    secondaryColorHex: 0x788533,
  },

  birch_silver: {
    id: 'birch_silver',
    name: 'Bétula Prateada',
    category: 'tree',
    ecosystemWeights: {
      temperate_forest: 1.25,
      woodland: 1.25,
      boreal_taiga: 1.05,
      montane_forest: 0.85,
      grassland: 0.55,
    },
    archetypeBiases: {
      heartland: 1.25,
      boreal_fjord: 1.35,
      highland_rift: 0.5,
      volcanic_bastion: 0.35,
      crescent_arc: 0.15,
    },
    minElevation: 2.0,
    maxElevation: 125,
    maxSlope: 0.48,
    minMoisture: 0.32,
    maxMoisture: 0.88,
    minTemp: -0.05,
    maxTemp: 0.68,
    minSpacing: 4.0,
    baseHeight: 7.8,
    baseRadius: 2.1,
    scaleMin: 0.75,
    scaleMax: 1.25,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.36,
      height: 4.6,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.18,
    barkColorHex: 0xd9d4cb,
    foliageColorHex: 0x5e8c39,
    secondaryColorHex: 0x86a340,
    regionalFoliageHex: {
      boreal_fjord: 0x9aa33c,
      heartland: 0x588a38,
    },
  },

  cypress_wetland: {
    id: 'cypress_wetland',
    name: 'Cipreste do Brejo',
    category: 'tree',
    ecosystemWeights: {
      wetland: 2.1,
      tropical_forest: 0.7,
      dense_forest: 0.55,
    },
    archetypeBiases: {
      heartland: 1.15,
      crescent_arc: 1.35,
      archipelago: 1.1,
      boreal_fjord: 0.45,
      highland_rift: 0.45,
    },
    minElevation: 0.55,
    maxElevation: 22,
    maxSlope: 0.32,
    minMoisture: 0.58,
    maxMoisture: 0.99,
    minTemp: 0.16,
    maxTemp: 1.02,
    minSpacing: 4.6,
    baseHeight: 9.2,
    baseRadius: 2.9,
    scaleMin: 0.8,
    scaleMax: 1.34,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.68,
      height: 6.5,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.19,
    barkColorHex: 0x4b4236,
    foliageColorHex: 0x355f38,
    secondaryColorHex: 0x4b7444,
  },

  juniper_gnarled: {
    id: 'juniper_gnarled',
    name: 'Zimbro Retorcido',
    category: 'tree',
    ecosystemWeights: {
      arid_scrub: 1.85,
      volcanic_barren: 1.75,
      alpine_tundra: 1.2,
      montane_forest: 0.75,
      coastal_dunes: 0.8,
    },
    archetypeBiases: {
      volcanic_bastion: 1.75,
      highland_rift: 1.65,
      boreal_fjord: 0.7,
      archipelago: 0.9,
      heartland: 0.35,
    },
    minElevation: 1.4,
    maxElevation: 168,
    maxSlope: 0.74,
    minMoisture: 0.04,
    maxMoisture: 0.58,
    minTemp: 0.02,
    maxTemp: 1.15,
    minSpacing: 4.3,
    baseHeight: 4.6,
    baseRadius: 2.1,
    scaleMin: 0.65,
    scaleMax: 1.35,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.34,
      height: 3.1,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.09,
    barkColorHex: 0x52443a,
    foliageColorHex: 0x4b633c,
    secondaryColorHex: 0x677242,
    regionalFoliageHex: {
      volcanic_bastion: 0x474f38,
      highland_rift: 0x5a6d3c,
    },
  },

  // === UNDERSTORY ===
  grass_lush: {
    id: 'grass_lush',
    name: 'Capim Verdejante',
    category: 'understory',
    ecosystemWeights: {
      grassland: 1.85,
      woodland: 1.6,
      temperate_forest: 1.45,
      dense_forest: 1.15,
      tropical_forest: 1.15,
      wetland: 1.1,
      boreal_taiga: 0.75,
      montane_forest: 0.9,
    },
    archetypeBiases: {
      heartland: 1.3,
      crescent_arc: 1.1,
      boreal_fjord: 0.9,
      archipelago: 1.1,
      highland_rift: 0.6,
    },
    minElevation: 1.2,
    maxElevation: 138,
    maxSlope: 0.58,
    minMoisture: 0.32,
    maxMoisture: 0.98,
    minTemp: 0.02,
    maxTemp: 1.05,
    minSpacing: 1.25,
    baseHeight: 0.68,
    baseRadius: 0.45,
    scaleMin: 0.68,
    scaleMax: 1.42,
    collision: {
      kind: 'none',
      radius: 0,
      height: 0,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.34,
    barkColorHex: 0x47732c,
    foliageColorHex: 0x4a8632,
    secondaryColorHex: 0x6ea63e,
  },

  grass_dry: {
    id: 'grass_dry',
    name: 'Capim Dourado de Savana',
    category: 'understory',
    ecosystemWeights: {
      savanna: 1.95,
      arid_scrub: 1.5,
      coastal_dunes: 1.35,
      grassland: 0.7,
      alpine_tundra: 1.15,
      volcanic_barren: 0.55,
    },
    archetypeBiases: {
      highland_rift: 1.55,
      volcanic_bastion: 1.2,
      crescent_arc: 0.95,
      boreal_fjord: 0.75,
    },
    minElevation: 0.75,
    maxElevation: 162,
    maxSlope: 0.66,
    minMoisture: 0.04,
    maxMoisture: 0.62,
    minTemp: -0.1,
    maxTemp: 1.15,
    minSpacing: 1.25,
    baseHeight: 0.65,
    baseRadius: 0.48,
    scaleMin: 0.65,
    scaleMax: 1.35,
    collision: {
      kind: 'none',
      radius: 0,
      height: 0,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.32,
    barkColorHex: 0x87773c,
    foliageColorHex: 0xa48e42,
    secondaryColorHex: 0xbfa754,
  },

  wildflower_cluster: {
    id: 'wildflower_cluster',
    name: 'Flores Silvestres',
    category: 'understory',
    ecosystemWeights: {
      grassland: 1.6,
      woodland: 1.4,
      temperate_forest: 1.1,
      tropical_forest: 0.95,
      alpine_tundra: 0.7,
    },
    archetypeBiases: {
      heartland: 1.45,
      crescent_arc: 1.25,
      archipelago: 1.1,
      boreal_fjord: 0.7,
    },
    minElevation: 1.8,
    maxElevation: 132,
    maxSlope: 0.44,
    minMoisture: 0.32,
    maxMoisture: 0.92,
    minTemp: 0.14,
    maxTemp: 0.96,
    minSpacing: 1.65,
    baseHeight: 0.54,
    baseRadius: 0.38,
    scaleMin: 0.72,
    scaleMax: 1.28,
    collision: {
      kind: 'none',
      radius: 0,
      height: 0,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.28,
    barkColorHex: 0x3b722f,
    foliageColorHex: 0xe6b84c,
    secondaryColorHex: 0xe0748a,
    regionalFoliageHex: {
      crescent_arc: 0xf06d59,
      boreal_fjord: 0x88a8e6,
      heartland: 0xf2c94c,
    },
  },

  fern_broad: {
    id: 'fern_broad',
    name: 'Samambaia Florestal',
    category: 'understory',
    ecosystemWeights: {
      dense_forest: 1.75,
      tropical_forest: 1.9,
      temperate_forest: 1.3,
      wetland: 1.25,
      boreal_taiga: 0.85,
      volcanic_barren: 0.3,
    },
    archetypeBiases: {
      crescent_arc: 1.5,
      heartland: 1.2,
      boreal_fjord: 0.9,
      archipelago: 1.35,
    },
    minElevation: 1.2,
    maxElevation: 105,
    maxSlope: 0.54,
    minMoisture: 0.45,
    maxMoisture: 0.99,
    minTemp: 0.08,
    maxTemp: 1.08,
    minSpacing: 1.5,
    baseHeight: 0.88,
    baseRadius: 0.85,
    scaleMin: 0.7,
    scaleMax: 1.38,
    collision: {
      kind: 'none',
      radius: 0,
      height: 0,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.24,
    barkColorHex: 0x2c5c26,
    foliageColorHex: 0x2e752f,
    secondaryColorHex: 0x45913c,
  },

  shrub_berry: {
    id: 'shrub_berry',
    name: 'Arbusto Silvestre',
    category: 'understory',
    ecosystemWeights: {
      temperate_forest: 1.45,
      woodland: 1.5,
      dense_forest: 1.25,
      boreal_taiga: 1.1,
      montane_forest: 1.0,
      savanna: 0.6,
      arid_scrub: 0.75,
    },
    archetypeBiases: {
      heartland: 1.3,
      boreal_fjord: 1.15,
      highland_rift: 0.9,
      volcanic_bastion: 0.65,
    },
    minElevation: 1.6,
    maxElevation: 148,
    maxSlope: 0.56,
    minMoisture: 0.18,
    maxMoisture: 0.94,
    minTemp: -0.1,
    maxTemp: 0.95,
    minSpacing: 2.1,
    baseHeight: 1.25,
    baseRadius: 1.05,
    scaleMin: 0.68,
    scaleMax: 1.35,
    collision: {
      kind: 'conditional_shrub_cylinder',
      radius: 0.52,
      height: 1.05,
      minScaleForCollision: 1.12,
      cameraOccludes: true,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.14,
    barkColorHex: 0x594230,
    foliageColorHex: 0x3b6c30,
    secondaryColorHex: 0x5c853b,
  },

  wetland_reeds: {
    id: 'wetland_reeds',
    name: 'Juncos de Pântano',
    category: 'understory',
    ecosystemWeights: {
      wetland: 2.2,
      tropical_forest: 0.7,
      coastal_dunes: 0.65,
    },
    archetypeBiases: {
      heartland: 1.2,
      crescent_arc: 1.4,
      archipelago: 1.2,
    },
    minElevation: 0.4,
    maxElevation: 16,
    maxSlope: 0.25,
    minMoisture: 0.58,
    maxMoisture: 1.0,
    minTemp: 0.1,
    maxTemp: 1.05,
    minSpacing: 1.2,
    baseHeight: 1.55,
    baseRadius: 0.42,
    scaleMin: 0.72,
    scaleMax: 1.35,
    collision: {
      kind: 'none',
      radius: 0,
      height: 0,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0.36,
    barkColorHex: 0x5a4028,
    foliageColorHex: 0x4a7533,
    secondaryColorHex: 0x6f8b3e,
  },

  desert_cactus: {
    id: 'desert_cactus',
    name: 'Cacto de Planalto',
    category: 'understory',
    ecosystemWeights: {
      arid_scrub: 2.0,
      savanna: 0.85,
      volcanic_barren: 0.45,
    },
    archetypeBiases: {
      highland_rift: 1.9,
      volcanic_bastion: 1.0,
      crescent_arc: 0.45,
      heartland: 0.0,
      boreal_fjord: 0.0,
    },
    minElevation: 2.0,
    maxElevation: 105,
    maxSlope: 0.42,
    minMoisture: 0.04,
    maxMoisture: 0.4,
    minTemp: 0.44,
    maxTemp: 1.15,
    minSpacing: 2.9,
    baseHeight: 2.35,
    baseRadius: 0.65,
    scaleMin: 0.68,
    scaleMax: 1.38,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.42,
      height: 2.15,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0.02,
    barkColorHex: 0x456b38,
    foliageColorHex: 0x4b7d3b,
    secondaryColorHex: 0x669648,
  },

  // === NATURAL PROPS ===
  boulder_mossy: {
    id: 'boulder_mossy',
    name: 'Matacão Musgoso',
    category: 'prop',
    ecosystemWeights: {
      montane_forest: 1.25,
      boreal_taiga: 1.1,
      wetland: 0.95,
      dense_forest: 0.85,
      temperate_forest: 0.7,
      tropical_forest: 0.7,
      woodland: 0.55,
    },
    archetypeBiases: {
      heartland: 1.1,
      boreal_fjord: 1.4,
      crescent_arc: 0.95,
    },
    minElevation: 0.8,
    maxElevation: 165,
    maxSlope: 0.82,
    minMoisture: 0.36,
    maxMoisture: 0.99,
    minTemp: -0.25,
    maxTemp: 1.05,
    minSpacing: 3.8,
    baseHeight: 1.25,
    baseRadius: 1.35,
    scaleMin: 0.58,
    scaleMax: 1.55,
    collision: {
      kind: 'boulder_cylinder',
      radius: 1.12,
      height: 1.22,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0,
    barkColorHex: 0x64686d,
    foliageColorHex: 0x3f6934,
    secondaryColorHex: 0x73777c,
  },

  rock_cluster: {
    id: 'rock_cluster',
    name: 'Afloramento Rochoso',
    category: 'prop',
    ecosystemWeights: {
      alpine_tundra: 1.75,
      volcanic_barren: 1.85,
      arid_scrub: 1.4,
      montane_forest: 1.25,
      savanna: 0.58,
      coastal_dunes: 0.7,
      grassland: 0.28,
    },
    archetypeBiases: {
      volcanic_bastion: 1.6,
      highland_rift: 1.4,
      boreal_fjord: 1.2,
    },
    minElevation: 0.8,
    maxElevation: 240,
    maxSlope: 0.95,
    minMoisture: 0.04,
    maxMoisture: 0.92,
    minTemp: -0.25,
    maxTemp: 1.15,
    minSpacing: 3.6,
    baseHeight: 1.15,
    baseRadius: 1.25,
    scaleMin: 0.6,
    scaleMax: 1.58,
    collision: {
      kind: 'boulder_cylinder',
      radius: 1.08,
      height: 1.05,
      cameraOccludes: true,
      cameraSolidStop: true,
    },
    windSwayStrength: 0,
    barkColorHex: 0x6c6862,
    foliageColorHex: 0x52504c,
    secondaryColorHex: 0x827d75,
    regionalFoliageHex: {
      volcanic_bastion: 0x2d292a,
      highland_rift: 0x84745c,
      boreal_fjord: 0x5e6770,
    },
  },

  fallen_log: {
    id: 'fallen_log',
    name: 'Tronco Caído',
    category: 'prop',
    ecosystemWeights: {
      dense_forest: 1.05,
      temperate_forest: 0.85,
      tropical_forest: 0.95,
      boreal_taiga: 0.82,
      wetland: 0.75,
      woodland: 0.55,
    },
    archetypeBiases: {
      heartland: 1.15,
      boreal_fjord: 1.15,
      crescent_arc: 1.1,
    },
    minElevation: 1.2,
    maxElevation: 120,
    maxSlope: 0.34,
    minMoisture: 0.35,
    maxMoisture: 0.98,
    minTemp: -0.1,
    maxTemp: 1.05,
    minSpacing: 4.8,
    baseHeight: 0.58,
    baseRadius: 1.65,
    scaleMin: 0.72,
    scaleMax: 1.35,
    collision: {
      kind: 'fallen_log_box',
      radius: 0.36,
      halfLength: 1.48,
      height: 0.56,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0,
    barkColorHex: 0x4b382a,
    foliageColorHex: 0x3b6630,
    secondaryColorHex: 0x5c4636,
  },

  exposed_roots: {
    id: 'exposed_roots',
    name: 'Toco e Raízes Expostas',
    category: 'prop',
    ecosystemWeights: {
      dense_forest: 0.9,
      wetland: 1.05,
      tropical_forest: 0.9,
      temperate_forest: 0.7,
      woodland: 0.45,
    },
    archetypeBiases: {
      crescent_arc: 1.25,
      heartland: 1.1,
      boreal_fjord: 0.9,
    },
    minElevation: 1.0,
    maxElevation: 105,
    maxSlope: 0.42,
    minMoisture: 0.4,
    maxMoisture: 0.98,
    minTemp: 0.0,
    maxTemp: 1.05,
    minSpacing: 4.6,
    baseHeight: 1.05,
    baseRadius: 1.1,
    scaleMin: 0.7,
    scaleMax: 1.3,
    collision: {
      kind: 'trunk_cylinder',
      radius: 0.54,
      height: 0.92,
      cameraOccludes: false,
      cameraSolidStop: false,
    },
    windSwayStrength: 0,
    barkColorHex: 0x513b2b,
    foliageColorHex: 0x396630,
    secondaryColorHex: 0x624a38,
  },
};

export const ALL_VEGETATION_SPECIES: readonly VegetationSpeciesDef[] = Object.values(VEGETATION_CATALOG);
export const TREE_SPECIES: readonly VegetationSpeciesDef[] = ALL_VEGETATION_SPECIES.filter(
  (s) => s.category === 'tree',
);
export const UNDERSTORY_SPECIES: readonly VegetationSpeciesDef[] = ALL_VEGETATION_SPECIES.filter(
  (s) => s.category === 'understory',
);
export const PROP_SPECIES: readonly VegetationSpeciesDef[] = ALL_VEGETATION_SPECIES.filter(
  (s) => s.category === 'prop',
);
