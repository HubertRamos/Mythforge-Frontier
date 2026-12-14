import { CRAFTING_RECIPES, CraftingIngredient, CraftingRecipeDef } from '../inventory/craftingRecipes';

export type CraftingOperationVerb =
  | 'cut'
  | 'hammer'
  | 'hold'
  | 'fit'
  | 'mix'
  | 'heat'
  | 'assemble';

export type WorkbenchToolVisualKind = 'forging_hammer' | 'carving_hatchet' | 'hand_grip';

export interface CraftingOperationSpec {
  verb: CraftingOperationVerb;
  label: string;
  actionPrompt: string;
  toolKind: WorkbenchToolVisualKind;
  requiresOffHandHold: boolean;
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
    durationSeconds: 1.15,
    strikeCount: 2,
    sparkColorHex: 0xf97316,
  },
  assemble: {
    verb: 'assemble',
    label: 'Montar',
    actionPrompt: 'Montar e fixar cabo e lâmina',
    toolKind: 'forging_hammer',
    requiresOffHandHold: true,
    durationSeconds: 1.05,
    strikeCount: 3,
    sparkColorHex: 0xfbbf24,
  },
};

export interface WorkbenchRecipeDef {
  id: string;
  outputItemId: string;
  outputQuantity: number;
  categoryLabel: CraftingRecipeDef['categoryLabel'];
  operationVerb: CraftingOperationVerb;
  ingredients: readonly CraftingIngredient[];
}

const RECIPE_OPERATION_MAP: Record<string, CraftingOperationVerb> = {
  craft_iron_helm: 'hammer',
  craft_vanguard_chestplate: 'hammer',
  craft_leather_gloves: 'fit',
  craft_iron_greaves: 'hammer',
  craft_scout_boots: 'fit',
  craft_vanguard_buckler: 'hammer',
  craft_runesteel_sword: 'hammer',
  craft_oak_longbow: 'cut',
  craft_ashwood_bow: 'cut',
  craft_healing_draught: 'mix',
  craft_hunting_arrows: 'fit',
  craft_camp_shovel: 'hammer',
  craft_reinforced_shovel: 'hammer',
  craft_iron_pickaxe: 'hammer',
  craft_runesteel_pickaxe: 'hammer',
  craft_woodcutter_axe: 'assemble',
  craft_terrain_leveler: 'assemble',
  craft_blasting_charge: 'assemble',
};

export const WORKBENCH_RECIPES: readonly WorkbenchRecipeDef[] = CRAFTING_RECIPES.map((r) => ({
  id: r.id,
  outputItemId: r.outputItemId,
  outputQuantity: r.outputQuantity,
  categoryLabel: r.categoryLabel,
  operationVerb: RECIPE_OPERATION_MAP[r.id] ?? 'assemble',
  ingredients: r.ingredients,
}));

export function getCraftingOperationSpec(verb: CraftingOperationVerb): CraftingOperationSpec {
  return CRAFTING_OPERATIONS[verb];
}

export function getWorkbenchRecipeById(recipeId: string): WorkbenchRecipeDef | null {
  return WORKBENCH_RECIPES.find((r) => r.id === recipeId) ?? null;
}

/**
 * Matches an unordered multiset of placed work-slot materials against registered recipes.
 * Arbitrary or incomplete combinations return null so invalid crafts are never allowed.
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
