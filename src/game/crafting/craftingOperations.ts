import { CRAFTING_RECIPES, CraftingIngredient, CraftingRecipeDef } from '../inventory/craftingRecipes';
import {
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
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
    actionPrompt: 'Aquecer e temperar o metal',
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
  craft_iron_helm: 'hammer',
  craft_vanguard_chestplate: 'hammer',
  craft_leather_gloves: 'sew',
  craft_iron_greaves: 'hammer',
  craft_scout_boots: 'sew',
  craft_vanguard_buckler: 'hammer',
  craft_runesteel_sword: 'heat',
  craft_oak_longbow: 'cut',
  craft_ashwood_bow: 'cut',
  craft_healing_draught: 'mix',
  craft_hunting_arrows: 'fit',
  craft_camp_shovel: 'assemble',
  craft_reinforced_shovel: 'hammer',
  craft_iron_pickaxe: 'hammer',
  craft_runesteel_pickaxe: 'heat',
  craft_woodcutter_axe: 'assemble',
  craft_terrain_leveler: 'assemble',
  craft_blasting_charge: 'mix',
};

const RECIPE_TOOL_MAP: Record<CraftingOperationVerb, string> = {
  hammer: 'Martelo de Forja',
  heat: 'Martelo e Têmpera de Bigorna',
  cut: 'Machadinha de Entalhe',
  sew: 'Agulha e Sovelão de Couro',
  fit: 'Mãos de Ajuste e Encaixe',
  mix: 'Mãos e Almofariz de Bancada',
  hold: 'Apoio Manual',
  assemble: 'Martelo e Cunha de Montagem',
};

const RECIPE_PATTERN_MAP: Record<string, Pattern3x3> = {
  craft_iron_helm: [
    'raw_iron', 'forged_stone', 'raw_iron',
    'raw_iron', null, 'raw_iron',
    null, null, null,
  ],
  craft_vanguard_chestplate: [
    'raw_iron', null, 'raw_iron',
    'raw_iron', 'arcane_shard', 'raw_iron',
    'raw_iron', null, 'raw_iron',
  ],
  craft_leather_gloves: [
    'wood_timber', 'raw_iron', null,
    'wood_timber', 'coal', null,
    null, null, null,
  ],
  craft_iron_greaves: [
    null, 'wood_timber', null,
    'raw_iron', null, 'raw_iron',
    'raw_iron', null, 'raw_iron',
  ],
  craft_scout_boots: [
    'wood_timber', null, 'wood_timber',
    'raw_iron', 'wood_timber', 'raw_iron',
    null, null, null,
  ],
  craft_vanguard_buckler: [
    'raw_iron', 'wood_timber', 'raw_iron',
    'raw_iron', 'wood_timber', 'raw_iron',
    null, null, null,
  ],
  craft_runesteel_sword: [
    'raw_iron', null, 'raw_iron',
    'arcane_shard', 'raw_iron', 'arcane_shard',
    'raw_iron', 'raw_iron', 'raw_iron',
  ],
  craft_oak_longbow: [
    null, 'wood_timber', null,
    'wood_timber', null, 'wood_timber',
    null, 'wood_timber', null,
  ],
  craft_ashwood_bow: [
    'wood_timber', 'raw_iron', 'wood_timber',
    'wood_timber', 'arcane_shard', 'wood_timber',
    'wood_timber', 'raw_iron', 'wood_timber',
  ],
  craft_healing_draught: [
    null, 'arcane_shard', null,
    'wood_timber', null, 'wood_timber',
    null, null, null,
  ],
  craft_hunting_arrows: [
    null, 'raw_iron', null,
    null, 'wood_timber', null,
    null, 'wood_timber', null,
  ],
  craft_camp_shovel: [
    'raw_iron', 'forged_stone', null,
    'wood_timber', null, null,
    'wood_timber', null, null,
  ],
  craft_reinforced_shovel: [
    'forged_stone', 'raw_iron', 'forged_stone',
    'raw_iron', 'wood_timber', 'raw_iron',
    null, 'wood_timber', null,
  ],
  craft_iron_pickaxe: [
    'raw_iron', 'raw_iron', 'raw_iron',
    null, 'wood_timber', null,
    null, 'wood_timber', null,
  ],
  craft_runesteel_pickaxe: [
    'raw_iron', 'arcane_shard', 'raw_iron',
    'raw_iron', 'wood_timber', 'raw_iron',
    null, 'wood_timber', 'arcane_shard',
  ],
  craft_woodcutter_axe: [
    'raw_iron', 'raw_iron', null,
    'wood_timber', null, null,
    'wood_timber', null, null,
  ],
  craft_terrain_leveler: [
    'wood_timber', null, 'wood_timber',
    'raw_iron', 'wood_timber', 'raw_iron',
    'forged_stone', 'forged_stone', 'forged_stone',
  ],
  craft_blasting_charge: [
    null, 'raw_iron', null,
    'forged_stone', 'arcane_shard', 'forged_stone',
    null, null, null,
  ],
};

function buildStepsForRecipe(verb: CraftingOperationVerb): readonly RecipeCraftingStepDef[] {
  const main = CRAFTING_OPERATIONS[verb];
  return [
    {
      stepNumber: 1,
      verb: 'hold',
      label: CRAFTING_OPERATIONS.hold.label,
      description: 'Posicionar os materiais na grade 3×3 e firmar a peça na bancada.',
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
    stationType: DEFAULT_WORKBENCH_STATION_TYPE,
    outputItemId: r.outputItemId,
    outputQuantity: r.outputQuantity,
    categoryLabel: r.categoryLabel,
    operationVerb: verb,
    requiredToolLabel: RECIPE_TOOL_MAP[verb],
    pattern3x3: RECIPE_PATTERN_MAP[r.id] ?? [
      null, null, null,
      null, null, null,
      null, null, null,
    ],
    craftingSteps: buildStepsForRecipe(verb),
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
 * Matches a physical 3×3 workbench grid against registered recipes for the given station:
 * - Enforces normalized 3×3 spatial pattern alignment (like a real 3×3 grid, allowing valid sub-region offsets)
 * - Enforces exact total material quantities per ingredient
 * - Rejects arbitrary placements, stray items, or incomplete combinations
 */
export function matchWorkbenchRecipeFromGrid(
  workSlots: readonly ({ itemId: string; quantity: number } | null)[],
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): WorkbenchRecipeDef | null {
  if (workSlots.length !== 9) return null;

  const placedIds: (string | null)[] = new Array<string | null>(9).fill(null);
  const placedCounts = new Map<string, number>();

  for (let i = 0; i < 9; i++) {
    const sl = workSlots[i];
    if (sl && sl.quantity > 0) {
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
