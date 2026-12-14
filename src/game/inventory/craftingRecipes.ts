import { GameEnvironmentConfig } from '../core/environmentConfig';
import { getItemDefinition } from './itemRegistry';

export interface CraftingIngredient {
  itemId: string;
  quantity: number;
}

export interface CraftingRecipeDef {
  id: string;
  outputItemId: string;
  outputQuantity: number;
  categoryLabel: 'Armaduras' | 'Armas' | 'Ferramentas' | 'Suprimentos';
  ingredients: readonly CraftingIngredient[];
}

export interface CraftingIngredientStatus {
  itemId: string;
  itemName: string;
  required: number;
  available: number;
  satisfied: boolean;
}

export interface CraftingRecipeStatusView {
  recipe: CraftingRecipeDef;
  outputName: string;
  outputDescription: string;
  infiniteMaterials: boolean;
  canCraft: boolean;
  hasSpaceForOutput: boolean;
  ingredients: CraftingIngredientStatus[];
}

export const CRAFTING_RECIPES: readonly CraftingRecipeDef[] = [
  {
    id: 'craft_iron_helm',
    outputItemId: 'iron_helm',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'raw_iron', quantity: 4 },
      { itemId: 'forged_stone', quantity: 1 },
    ],
  },
  {
    id: 'craft_vanguard_chestplate',
    outputItemId: 'vanguard_chestplate',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'raw_iron', quantity: 6 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  },
  {
    id: 'craft_leather_gloves',
    outputItemId: 'leather_gloves',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'raw_iron', quantity: 1 },
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_iron_greaves',
    outputItemId: 'iron_greaves',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'raw_iron', quantity: 4 },
      { itemId: 'wood_timber', quantity: 1 },
    ],
  },
  {
    id: 'craft_scout_boots',
    outputItemId: 'scout_boots',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'wood_timber', quantity: 3 },
      { itemId: 'raw_iron', quantity: 2 },
    ],
  },
  {
    id: 'craft_vanguard_buckler',
    outputItemId: 'vanguard_buckler',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'raw_iron', quantity: 4 },
      { itemId: 'wood_timber', quantity: 2 },
    ],
  },
  {
    id: 'craft_runesteel_sword',
    outputItemId: 'runesteel_sword',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'raw_iron', quantity: 6 },
      { itemId: 'arcane_shard', quantity: 2 },
    ],
  },
  {
    id: 'craft_oak_longbow',
    outputItemId: 'oak_longbow',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 4 },
    ],
  },
  {
    id: 'craft_ashwood_bow',
    outputItemId: 'ashwood_bow',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 6 },
      { itemId: 'raw_iron', quantity: 2 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  },
  {
    id: 'craft_healing_draught',
    outputItemId: 'healing_draught',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'arcane_shard', quantity: 1 },
      { itemId: 'wood_timber', quantity: 2 },
    ],
  },
  {
    id: 'craft_hunting_arrows',
    outputItemId: 'hunting_arrows',
    outputQuantity: 12,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 1 },
    ],
  },
  {
    id: 'craft_camp_shovel',
    outputItemId: 'camp_shovel',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 1 },
      { itemId: 'forged_stone', quantity: 1 },
    ],
  },
  {
    id: 'craft_reinforced_shovel',
    outputItemId: 'reinforced_shovel',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 3 },
      { itemId: 'forged_stone', quantity: 2 },
    ],
  },
  {
    id: 'craft_iron_pickaxe',
    outputItemId: 'iron_pickaxe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 3 },
    ],
  },
  {
    id: 'craft_runesteel_pickaxe',
    outputItemId: 'runesteel_pickaxe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 4 },
      { itemId: 'arcane_shard', quantity: 2 },
    ],
  },
  {
    id: 'craft_woodcutter_axe',
    outputItemId: 'woodcutter_axe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'raw_iron', quantity: 2 },
    ],
  },
  {
    id: 'craft_terrain_leveler',
    outputItemId: 'terrain_leveler',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 3 },
      { itemId: 'forged_stone', quantity: 3 },
      { itemId: 'raw_iron', quantity: 2 },
    ],
  },
  {
    id: 'craft_blasting_charge',
    outputItemId: 'blasting_charge',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'arcane_shard', quantity: 1 },
      { itemId: 'forged_stone', quantity: 2 },
      { itemId: 'raw_iron', quantity: 1 },
    ],
  },
];

export function getCraftingRecipeById(recipeId: string): CraftingRecipeDef | null {
  return CRAFTING_RECIPES.find((r) => r.id === recipeId) ?? null;
}

export function isCraftingInfiniteForEnvironment(
  environment?: Pick<GameEnvironmentConfig, 'infiniteBuildingResources'>,
): boolean {
  return Boolean(environment?.infiniteBuildingResources);
}

export function buildCraftingIngredientStatuses(
  recipe: CraftingRecipeDef,
  getAvailableCount: (itemId: string) => number,
  infiniteMaterials: boolean,
): CraftingIngredientStatus[] {
  return recipe.ingredients.map((ing) => {
    const def = getItemDefinition(ing.itemId);
    const available = getAvailableCount(ing.itemId);
    return {
      itemId: ing.itemId,
      itemName: def?.name ?? ing.itemId,
      required: ing.quantity,
      available,
      satisfied: infiniteMaterials || available >= ing.quantity,
    };
  });
}
