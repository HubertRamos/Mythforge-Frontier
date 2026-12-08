/**
 * Global World Configuration & Constants for Mythforge Frontier.
 * Establishes consistent 3D coordinates, chunk dimensions, sea level, and LOD thresholds.
 */

export const DEFAULT_WORLD_SEED = 'MYTHFORGE-AETHERIA-01';

/** Core continuous geographical span in world meters (8192m x 8192m = 512 x 512 chunks). */
export const WORLD_SIZE = 8192;
export const WORLD_HALF_SIZE = WORLD_SIZE / 2; // 4096

/** Ocean horizon skirt extends far past the core world so atmospheric fog dissolves the horizon seamlessly. */
export const WORLD_HORIZON_RADIUS = 32000;

/** Reference sea level (y = 0m). */
export const SEA_LEVEL = 0;

/** Vertical elevation extremes (meters / voxels). */
export const MIN_WORLD_Y = -208;
export const MAX_WORLD_Y = 272;

/** Preserved Mythforge Frontier chunk architecture: 16x16 horizontal, 16x16x16 vertical sections. */
export const CHUNK_SIZE_X = 16;
export const CHUNK_SIZE_Z = 16;
export const SECTION_SIZE = 16;

export const MIN_SECTION_Y = Math.floor(MIN_WORLD_Y / SECTION_SIZE); // -13
export const MAX_SECTION_Y = Math.floor(MAX_WORLD_Y / SECTION_SIZE); // 17

/** Quadtree LOD configuration covering the 8192m world down to 16m tiles (1:1 with 16x16 voxel chunks). */
export const QUADTREE_MIN_TILE_SIZE = 16;
export const QUADTREE_GRID_RES = 32; // Crisp macro coastlines & smooth regional ridges

/** Altitude below which LOD 0 (16x16x16 voxel detail chunks) progressively streams in around camera focus. */
export const VOXEL_STREAM_ALTITUDE_THRESHOLD = 260;
export const VOXEL_STREAM_RADIUS_CHUNKS = 5; // (2*5 + 1)^2 = 121 chunks max around camera focus

export type LandformType =
  | 'ocean_trench'
  | 'abyssal_plain'
  | 'mid_ocean_ridge'
  | 'hydrothermal_field'
  | 'seamount'
  | 'continental_shelf'
  | 'submarine_canyon'
  | 'coastline'
  | 'plains'
  | 'valley'
  | 'depression'
  | 'plateau'
  | 'mountain_range'
  | 'isolated_peak'
  | 'volcanic_region';

export type VoxelMaterialId =
  | 0 // Air
  | 1 // Sea / Inland Water
  | 2 // Grass / Highland Turf
  | 3 // Coastal / River / Arid Sand
  | 4 // Soil / Alluvial Loam
  | 5 // Sedimentary Stone / Limestone
  | 6 // Granite / Mountain Rock
  | 7 // Alpine Snow / Ice Cap
  | 8 // Basalt / Volcanic Rock
  | 9 // Obsidian / Scorched Ember Strata
  | 10 // Abyssal Silt / Deep Seabed
  | 11 // Hydrothermal Mineral Crust
  | 12 // Wetland Mud / Peat
  | 13 // River Cobble / Coarse Gravel
  | 14 // Arid Red Earth / Terracotta Clay
  | 15 // Deep Slate / Bedrock
  | 16 // Subterranean Mineral Ore Vein
  | 17 // Cavern Crystal / Bioluminescent Crust
  | 18 // Submerged Algae / Coral Reef Rock
  | 19 // Cavern Speleothem / Travertine Limestone
  | 20 // Metamorphic Gneiss / Schist Strata
  | 21; // Deep Abyssal Amethyst / Luminous Quartz

export interface WorldConfig {
  seed: string;
  worldSize: number;
  seaLevel: number;
}

export function createWorldConfig(seed: string = DEFAULT_WORLD_SEED): WorldConfig {
  return {
    seed: seed.trim() || DEFAULT_WORLD_SEED,
    worldSize: WORLD_SIZE,
    seaLevel: SEA_LEVEL,
  };
}

export const LANDFORM_LABELS: Record<LandformType, string> = {
  ocean_trench: 'Fossa Oceânica',
  abyssal_plain: 'Planície Abissal',
  mid_ocean_ridge: 'Dorsal Submarina',
  hydrothermal_field: 'Região Hidrotermal',
  seamount: 'Vulcão Submarino',
  continental_shelf: 'Plataforma Continental',
  submarine_canyon: 'Cânion Submarino',
  coastline: 'Costa Litorânea',
  plains: 'Planície Extensa',
  valley: 'Vale Continental',
  depression: 'Depressão Tectônica',
  plateau: 'Planalto Elevado',
  mountain_range: 'Cordilheira',
  isolated_peak: 'Montanha Isolada',
  volcanic_region: 'Região Vulcânica',
};
