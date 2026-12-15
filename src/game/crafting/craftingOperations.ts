import { CRAFTING_RECIPES, CraftingIngredient, CraftingRecipeDef } from '../inventory/craftingRecipes';
import {
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
  getCraftingStationDef,
} from './craftingStations';

export type CraftingOperationVerb =
  | 'cut'
  | 'hammer'
  | 'hold'
  | 'fit'
  | 'mix'
  | 'heat'
  | 'sew'
  | 'assemble';

export type WorkbenchToolVisualKind = 'forging_hammer' | 'carving_hatchet' | 'hand_grip';

export interface CraftingOperationSpec {
  verb: CraftingOperationVerb;
  label: string;
  actionPrompt: string;
  toolKind: WorkbenchToolVisualKind;
  requiresOffHandHold: boolean;
  twoHanded: boolean;
  durationSeconds: number;
  strikeCount: number;
  sparkColorHex: number;
}

export const CRAFTING_OPERATIONS: Record<CraftingOperationVerb, CraftingOperationSpec> = {
  cut: {
    verb: 'cut',
    label: 'Cortar',
    actionPrompt: 'Cortar e entalhar madeira na bancada',
    toolKind: 'carving_hatchet',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 1.1,
    strikeCount: 3,
    sparkColorHex: 0xb67d46,
  },
  hammer: {
    verb: 'hammer',
    label: 'Martelar',
    actionPrompt: 'Forjar e martelar na bigorna da bancada',
    toolKind: 'forging_hammer',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 1.2,
    strikeCount: 3,
    sparkColorHex: 0xf59e0b,
  },
  hold: {
    verb: 'hold',
    label: 'Segurar',
    actionPrompt: 'Firmar e alinhar a peça',
    toolKind: 'hand_grip',
    requiresOffHandHold: true,
    twoHanded: false,
    durationSeconds: 0.7,
    strikeCount: 1,
    sparkColorHex: 0xcbd5e1,
  },
  fit: {
    verb: 'fit',
    label: 'Encaixar',
    actionPrompt: 'Encaixar e ajustar os componentes',
    toolKind: 'hand_grip',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 0.9,
    strikeCount: 2,
    sparkColorHex: 0x94a3b8,
  },
  mix: {
    verb: 'mix',
    label: 'Misturar',
    actionPrompt: 'Misturar e infundir essência',
    toolKind: 'hand_grip',
    requiresOffHandHold: true,
    twoHanded: false,
    durationSeconds: 0.95,
    strikeCount: 2,
    sparkColorHex: 0x38bdf8,
  },
  heat: {
    verb: 'heat',
    label: 'Aquecer',
    actionPrompt: 'Aquecer e processar em alta temperatura',
    toolKind: 'forging_hammer',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 1.15,
    strikeCount: 2,
    sparkColorHex: 0xf97316,
  },
  sew: {
    verb: 'sew',
    label: 'Costurar',
    actionPrompt: 'Costurar e reforçar tiras e encaixes',
    toolKind: 'hand_grip',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 0.95,
    strikeCount: 3,
    sparkColorHex: 0xfde047,
  },
  assemble: {
    verb: 'assemble',
    label: 'Montar',
    actionPrompt: 'Montar e fixar cabo e lâmina',
    toolKind: 'forging_hammer',
    requiresOffHandHold: true,
    twoHanded: true,
    durationSeconds: 1.05,
    strikeCount: 3,
    sparkColorHex: 0xfbbf24,
  },
};

export interface RecipeCraftingStepDef {
  stepNumber: number;
  verb: CraftingOperationVerb;
  label: string;
  description: string;
}

export type Pattern3x3 = readonly [
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
];

export interface WorkbenchRecipeDef {
  id: string;
  stationType: CraftingStationType;
  outputItemId: string;
  outputQuantity: number;
  categoryLabel: CraftingRecipeDef['categoryLabel'];
  operationVerb: CraftingOperationVerb;
  requiredToolLabel: string;
  pattern3x3: Pattern3x3;
  craftingSteps: readonly RecipeCraftingStepDef[];
  ingredients: readonly CraftingIngredient[];
}

const RECIPE_OPERATION_MAP: Record<string, CraftingOperationVerb> = {
  // Materiais & Refino
  craft_plant_cordage: 'sew',
  craft_vine_cordage: 'sew',
  craft_tanned_leather: 'mix',
  craft_copper_ingot: 'heat',
  craft_bronze_ingot: 'heat',
  craft_iron_ingot: 'heat',
  craft_silver_ingot: 'heat',
  craft_gold_ingot: 'heat',
  craft_runesteel_ingot: 'heat',
  craft_alchemical_reagent: 'mix',
  craft_arcane_distillate: 'mix',
  // Ferramentas
  craft_flint_hatchet: 'assemble',
  craft_stone_pickaxe: 'assemble',
  craft_foraging_knife: 'fit',
  craft_woodcutter_axe: 'assemble',
  craft_camp_shovel: 'assemble',
  craft_reinforced_shovel: 'hammer',
  craft_iron_pickaxe: 'hammer',
  craft_runesteel_pickaxe: 'heat',
  craft_terrain_leveler: 'assemble',
  // Suprimentos
  craft_berry_ration: 'mix',
  craft_cooked_meat: 'heat',
  craft_roasted_fish: 'heat',
  craft_herbal_salve: 'mix',
  craft_healing_draught: 'mix',
  craft_hunting_arrows: 'fit',
  craft_blasting_charge: 'mix',
  // Armas
  craft_ironbrand_sword: 'hammer',
  craft_runesteel_sword: 'heat',
  craft_oak_longbow: 'cut',
  craft_ashwood_bow: 'cut',
  // Armaduras & Acessórios
  craft_iron_helm: 'hammer',
  craft_vanguard_chestplate: 'hammer',
  craft_leather_gloves: 'sew',
  craft_iron_greaves: 'hammer',
  craft_scout_boots: 'sew',
  craft_vanguard_buckler: 'hammer',
  craft_hunter_quiver: 'sew',
  craft_bronze_signet: 'heat',
  craft_sky_amulet: 'mix',
};

const RECIPE_TOOL_MAP: Record<CraftingOperationVerb, string> = {
  hammer: 'Martelo de Forja',
  heat: 'Tenaz e Braseiro',
  cut: 'Serrote e Machadinha',
  sew: 'Agulha e Sovelão de Couro',
  fit: 'Mãos de Ajuste e Encaixe',
  mix: 'Mãos e Almofariz',
  hold: 'Apoio Manual',
  assemble: 'Martelo e Cunha de Montagem',
};

const RECIPE_PATTERN_MAP: Record<string, Pattern3x3> = {
  // === TEAR DE ALFAIATARIA (3×2: índices 0..5) ===
  craft_plant_cordage: [
    'plant_fiber', 'plant_fiber', 'plant_fiber',
    null, null, null,
    null, null, null,
  ],
  craft_vine_cordage: [
    'vine_rope', 'dry_thatch', 'vine_rope',
    null, null, null,
    null, null, null,
  ],
  craft_tanned_leather: [
    'raw_hide', 'tree_bark', 'raw_hide',
    null, null, null,
    null, null, null,
  ],
  craft_leather_gloves: [
    'tanned_leather', 'plant_cordage', 'tanned_leather',
    'plant_cordage', 'tanned_leather', null,
    null, null, null,
  ],
  craft_scout_boots: [
    'tanned_leather', null, 'tanned_leather',
    'tanned_leather', 'plant_cordage', 'bronze_ingot',
    null, null, null,
  ],
  craft_hunter_quiver: [
    'bird_feather', 'animal_tendon', 'beast_fang',
    'tanned_leather', null, 'tanned_leather',
    null, null, null,
  ],

  // === FORJA DE FUNDIÇÃO (2×2: índices 0,1,3,4) ===
  craft_copper_ingot: [
    'raw_copper', 'raw_copper', null,
    'coal', null, null,
    null, null, null,
  ],
  craft_bronze_ingot: [
    'copper_ingot', 'raw_tin', null,
    'copper_ingot', 'coal', null,
    null, null, null,
  ],
  craft_iron_ingot: [
    'raw_iron', 'raw_iron', null,
    'coal', null, null,
    null, null, null,
  ],
  craft_silver_ingot: [
    'raw_silver', 'raw_silver', null,
    'coal', null, null,
    null, null, null,
  ],
  craft_gold_ingot: [
    'raw_gold', 'raw_gold', null,
    'coal', null, null,
    null, null, null,
  ],
  craft_runesteel_ingot: [
    'iron_ingot', 'arcane_shard', null,
    'iron_ingot', 'silver_ingot', null,
    null, null, null,
  ],
  craft_bronze_signet: [
    'bronze_ingot', 'ember_core', null,
    'bronze_ingot', 'silver_ingot', null,
    null, null, null,
  ],

  // === MESA DE ALQUIMIA (2×2: índices 0,1,3,4) ===
  craft_alchemical_reagent: [
    'wild_mushroom', 'medicinal_herb', null,
    'tree_resin', 'raw_quartz', null,
    null, null, null,
  ],
  craft_arcane_distillate: [
    'ancient_relic_fragment', 'amber_fossil', null,
    'abyssal_crystal', null, null,
    null, null, null,
  ],
  craft_herbal_salve: [
    'medicinal_herb', 'tree_resin', null,
    'medicinal_herb', 'seashell', null,
    null, null, null,
  ],
  craft_healing_draught: [
    'alchemical_reagent', 'aquatic_lotus', null,
    'wild_berries', null, null,
    null, null, null,
  ],

  // === FOGUEIRA DE ACAMPAMENTO (2×2: índices 0,1,3,4) ===
  craft_berry_ration: [
    'wild_berries', 'wild_seeds', null,
    'wild_berries', null, null,
    null, null, null,
  ],
  craft_cooked_meat: [
    'raw_meat', 'raw_meat', null,
    'wood_twigs', null, null,
    null, null, null,
  ],
  craft_roasted_fish: [
    'raw_fish', 'sea_kelp', null,
    'raw_fish', 'wood_twigs', null,
    null, null, null,
  ],

  // === MESA DE CARPINTARIA (3×2: índices 0..5) ===
  craft_hunting_arrows: [
    'flint', 'wood_twigs', 'bird_feather',
    null, 'wood_twigs', 'bird_feather',
    null, null, null,
  ],
  craft_oak_longbow: [
    'wood_timber', 'wood_timber', 'plant_cordage',
    null, 'wood_timber', 'plant_cordage',
    null, null, null,
  ],
  craft_ashwood_bow: [
    'wood_timber', 'horn_antler', 'animal_tendon',
    'wood_timber', 'copper_ingot', 'animal_tendon',
    null, null, null,
  ],

  // === MESA DE ENGENHARIA (3×2: índices 0..5) ===
  craft_reinforced_shovel: [
    'iron_ingot', 'bronze_ingot', 'iron_ingot',
    'wood_timber', 'wood_timber', null,
    null, null, null,
  ],
  craft_runesteel_pickaxe: [
    'runesteel_ingot', 'arcane_shard', 'runesteel_ingot',
    'wood_timber', null, 'wood_timber',
    null, null, null,
  ],
  craft_terrain_leveler: [
    'iron_ingot', 'wood_timber', 'iron_ingot',
    'forged_stone', 'wood_timber', 'forged_stone',
    null, null, null,
  ],
  craft_blasting_charge: [
    'sulfur', 'coal', 'sulfur',
    'forged_stone', 'plant_cordage', null,
    null, null, null,
  ],

  // === BANCADA DE ARTESÃO (3×3: índices 0..8) ===
  craft_flint_hatchet: [
    'flint', 'flint', null,
    'wood_twigs', 'plant_fiber', null,
    'wood_twigs', null, null,
  ],
  craft_stone_pickaxe: [
    'forged_stone', 'flint', 'forged_stone',
    null, 'wood_twigs', null,
    null, 'wood_twigs', null,
  ],
  craft_foraging_knife: [
    null, 'flint', null,
    null, 'plant_cordage', null,
    null, 'animal_bone', null,
  ],
  craft_woodcutter_axe: [
    'iron_ingot', 'iron_ingot', null,
    'wood_timber', null, null,
    'wood_timber', null, null,
  ],
  craft_camp_shovel: [
    'iron_ingot', 'plant_cordage', null,
    'wood_timber', null, null,
    'wood_timber', null, null,
  ],
  craft_iron_pickaxe: [
    'iron_ingot', 'iron_ingot', 'iron_ingot',
    null, 'wood_timber', null,
    null, 'wood_timber', null,
  ],
  craft_ironbrand_sword: [
    null, 'iron_ingot', null,
    'iron_ingot', 'iron_ingot', null,
    null, 'wood_timber', 'tanned_leather',
  ],
  craft_runesteel_sword: [
    null, 'runesteel_ingot', null,
    'arcane_shard', 'runesteel_ingot', 'silver_ingot',
    null, 'tanned_leather', null,
  ],
  craft_iron_helm: [
    'iron_ingot', 'tanned_leather', 'iron_ingot',
    'iron_ingot', null, 'iron_ingot',
    null, null, null,
  ],
  craft_vanguard_chestplate: [
    'runesteel_ingot', 'creature_scale', 'runesteel_ingot',
    'iron_ingot', 'arcane_shard', 'iron_ingot',
    'iron_ingot', null, 'iron_ingot',
  ],
  craft_iron_greaves: [
    'tanned_leather', null, 'tanned_leather',
    'iron_ingot', null, 'iron_ingot',
    'iron_ingot', null, 'iron_ingot',
  ],
  craft_vanguard_buckler: [
    null, 'iron_ingot', null,
    'wood_timber', 'bronze_ingot', 'wood_timber',
    'iron_ingot', null, 'iron_ingot',
  ],
  craft_sky_amulet: [
    'gold_ingot', 'raw_quartz', 'gold_ingot',
    null, 'river_pearl', null,
    null, 'abyssal_crystal', null,
  ],
};

function getStationPrepDescription(stationType: CraftingStationType): string {
  switch (stationType) {
    case 'campfire':
      return 'Posicionar ingredientes e gravetos na grelha 3×3 sobre as brasas da fogueira.';
    case 'forge_hearth':
      return 'Carregar minérios e combustível nos moldes 3×3 junto ao cadinho da forja.';
    case 'alchemy_table':
      return 'Distribuir ervas e reagentes na grade 3×3 para mistura no alambique.';
    case 'carpentry_bench':
      return 'Alinhar madeiras e cordas nos apoios 3×3 da bancada de carpintaria.';
    case 'tailoring_loom':
      return 'Prender couros e fibras na grade 3×3 sob o bastidor do tear.';
    case 'engineering_bench':
      return 'Dispor componentes e engrenagens na prancheta técnica 3×3 de engenharia.';
    default:
      return 'Posicionar os materiais na grade 3×3 e firmar a peça na bancada.';
  }
}

function getStationToolLabel(verb: CraftingOperationVerb, stationType: CraftingStationType): string {
  if (stationType === 'campfire' && verb === 'heat') {
    return 'Espeto e Braseiro de Fogueira';
  }
  if (stationType === 'forge_hearth' && verb === 'heat') {
    return 'Tenaz e Fole de Forja';
  }
  if (stationType === 'alchemy_table') {
    return 'Almofariz, Pipeta e Cadinho';
  }
  if (stationType === 'engineering_bench') {
    return 'Lima, Compasso e Chave Técnica';
  }
  return RECIPE_TOOL_MAP[verb];
}

function buildStepsForRecipe(
  verb: CraftingOperationVerb,
  stationType: CraftingStationType,
): readonly RecipeCraftingStepDef[] {
  const main = CRAFTING_OPERATIONS[verb];
  return [
    {
      stepNumber: 1,
      verb: 'hold',
      label: CRAFTING_OPERATIONS.hold.label,
      description: getStationPrepDescription(stationType),
    },
    {
      stepNumber: 2,
      verb,
      label: main.label,
      description: main.actionPrompt,
    },
    {
      stepNumber: 3,
      verb: 'fit',
      label: CRAFTING_OPERATIONS.fit.label,
      description: 'Finalizar acabamento e recolher o item pronto do pedestal.',
    },
  ];
}

export const WORKBENCH_RECIPES: readonly WorkbenchRecipeDef[] = CRAFTING_RECIPES.map((r) => {
  const verb = RECIPE_OPERATION_MAP[r.id] ?? 'assemble';
  return {
    id: r.id,
    stationType: r.stationType,
    outputItemId: r.outputItemId,
    outputQuantity: r.outputQuantity,
    categoryLabel: r.categoryLabel,
    operationVerb: verb,
    requiredToolLabel: getStationToolLabel(verb, r.stationType),
    pattern3x3: RECIPE_PATTERN_MAP[r.id] ?? [
      null, null, null,
      null, null, null,
      null, null, null,
    ],
    craftingSteps: buildStepsForRecipe(verb, r.stationType),
    ingredients: r.ingredients,
  };
});

export function getCraftingOperationSpec(verb: CraftingOperationVerb): CraftingOperationSpec {
  return CRAFTING_OPERATIONS[verb];
}

export function getWorkbenchRecipeById(recipeId: string): WorkbenchRecipeDef | null {
  return WORKBENCH_RECIPES.find((r) => r.id === recipeId) ?? null;
}

export function getRecipesForStation(
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): readonly WorkbenchRecipeDef[] {
  return WORKBENCH_RECIPES.filter((r) => r.stationType === stationType);
}

interface NormalizedGrid {
  rows: number;
  cols: number;
  cells: (string | null)[];
}

function normalize3x3Grid(grid: readonly (string | null)[]): NormalizedGrid | null {
  let minR = 3;
  let maxR = -1;
  let minC = 3;
  let maxC = -1;

  for (let i = 0; i < 9; i++) {
    if (grid[i]) {
      const r = Math.floor(i / 3);
      const c = i % 3;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
  }
  if (maxR < minR || maxC < minC) return null;

  const rows = maxR - minR + 1;
  const cols = maxC - minC + 1;
  const cells: (string | null)[] = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      cells.push(grid[r * 3 + c] ?? null);
    }
  }
  return { rows, cols, cells };
}

function gridsMatchNormalized(a: NormalizedGrid, b: NormalizedGrid): boolean {
  if (a.rows !== b.rows || a.cols !== b.cols || a.cells.length !== b.cells.length) {
    return false;
  }
  for (let i = 0; i < a.cells.length; i++) {
    if (a.cells[i] !== b.cells[i]) return false;
  }
  return true;
}

/**
 * Matches a physical station slot grid against registered recipes belonging strictly to `stationType`:
 * - Enforces station-active grid bounds (`gridCols × gridRows`)
 * - Enforces normalized spatial pattern alignment (allowing valid sub-region offsets)
 * - Enforces exact total material quantities per ingredient
 * - Rejects incompatible station recipes, arbitrary placements, stray items, or incomplete combinations
 */
export function matchWorkbenchRecipeFromGrid(
  workSlots: readonly ({ itemId: string; quantity: number } | null)[],
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): WorkbenchRecipeDef | null {
  if (workSlots.length !== 9) return null;

  const stationDef = getCraftingStationDef(stationType);
  const placedIds: (string | null)[] = new Array<string | null>(9).fill(null);
  const placedCounts = new Map<string, number>();

  for (let i = 0; i < 9; i++) {
    const sl = workSlots[i];
    if (sl && sl.quantity > 0) {
      const r = Math.floor(i / 3);
      const c = i % 3;
      if (r >= stationDef.gridRows || c >= stationDef.gridCols) {
        return null;
      }
      placedIds[i] = sl.itemId;
      placedCounts.set(sl.itemId, (placedCounts.get(sl.itemId) ?? 0) + sl.quantity);
    }
  }

  const placedNorm = normalize3x3Grid(placedIds);
  if (!placedNorm || placedCounts.size === 0) return null;

  for (let i = 0; i < WORKBENCH_RECIPES.length; i++) {
    const recipe = WORKBENCH_RECIPES[i];
    if (recipe.stationType !== stationType) continue;
    if (recipe.ingredients.length !== placedCounts.size) continue;

    let countsOk = true;
    for (let j = 0; j < recipe.ingredients.length; j++) {
      const ing = recipe.ingredients[j];
      if ((placedCounts.get(ing.itemId) ?? 0) !== ing.quantity) {
        countsOk = false;
        break;
      }
    }
    if (!countsOk) continue;

    const patternNorm = normalize3x3Grid(recipe.pattern3x3);
    if (!patternNorm) continue;

    if (gridsMatchNormalized(placedNorm, patternNorm)) {
      return recipe;
    }
  }
  return null;
}

/**
 * Legacy multiset helper kept for diagnostics; real 3×3 crafting always uses `matchWorkbenchRecipeFromGrid`.
 */
export function matchWorkbenchRecipeFromPlacedCounts(
  placedCounts: ReadonlyMap<string, number>,
): WorkbenchRecipeDef | null {
  if (placedCounts.size === 0) return null;

  for (let i = 0; i < WORKBENCH_RECIPES.length; i++) {
    const recipe = WORKBENCH_RECIPES[i];
    if (recipe.ingredients.length !== placedCounts.size) continue;

    let allMatch = true;
    for (let j = 0; j < recipe.ingredients.length; j++) {
      const ing = recipe.ingredients[j];
      if ((placedCounts.get(ing.itemId) ?? 0) !== ing.quantity) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return recipe;
    }
  }
  return null;
}
