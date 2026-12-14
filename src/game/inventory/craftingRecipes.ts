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
  categoryLabel: 'Materiais' | 'Armaduras' | 'Armas' | 'Ferramentas' | 'Suprimentos';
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
  // === MATERIAIS & REFINO ===
  {
    id: 'craft_plant_cordage',
    outputItemId: 'plant_cordage',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [{ itemId: 'plant_fiber', quantity: 3 }],
  },
  {
    id: 'craft_vine_cordage',
    outputItemId: 'plant_cordage',
    outputQuantity: 3,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'vine_rope', quantity: 2 },
      { itemId: 'dry_thatch', quantity: 1 },
    ],
  },
  {
    id: 'craft_tanned_leather',
    outputItemId: 'tanned_leather',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'raw_hide', quantity: 2 },
      { itemId: 'tree_bark', quantity: 1 },
    ],
  },
  {
    id: 'craft_copper_ingot',
    outputItemId: 'copper_ingot',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'raw_copper', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_bronze_ingot',
    outputItemId: 'bronze_ingot',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'copper_ingot', quantity: 2 },
      { itemId: 'raw_tin', quantity: 1 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_iron_ingot',
    outputItemId: 'iron_ingot',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'raw_iron', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_silver_ingot',
    outputItemId: 'silver_ingot',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'raw_silver', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_gold_ingot',
    outputItemId: 'gold_ingot',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'raw_gold', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_runesteel_ingot',
    outputItemId: 'runesteel_ingot',
    outputQuantity: 1,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 2 },
      { itemId: 'silver_ingot', quantity: 1 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  },
  {
    id: 'craft_alchemical_reagent',
    outputItemId: 'alchemical_reagent',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'wild_mushroom', quantity: 1 },
      { itemId: 'medicinal_herb', quantity: 1 },
      { itemId: 'tree_resin', quantity: 1 },
      { itemId: 'raw_quartz', quantity: 1 },
    ],
  },
  {
    id: 'craft_arcane_distillate',
    outputItemId: 'arcane_shard',
    outputQuantity: 2,
    categoryLabel: 'Materiais',
    ingredients: [
      { itemId: 'ancient_relic_fragment', quantity: 1 },
      { itemId: 'amber_fossil', quantity: 1 },
      { itemId: 'abyssal_crystal', quantity: 1 },
    ],
  },

  // === FERRAMENTAS ===
  {
    id: 'craft_flint_hatchet',
    outputItemId: 'flint_hatchet',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'flint', quantity: 2 },
      { itemId: 'wood_twigs', quantity: 2 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
  },
  {
    id: 'craft_stone_pickaxe',
    outputItemId: 'stone_pickaxe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'forged_stone', quantity: 2 },
      { itemId: 'flint', quantity: 1 },
      { itemId: 'wood_twigs', quantity: 2 },
    ],
  },
  {
    id: 'craft_foraging_knife',
    outputItemId: 'foraging_knife',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'flint', quantity: 1 },
      { itemId: 'animal_bone', quantity: 1 },
      { itemId: 'plant_cordage', quantity: 1 },
    ],
  },
  {
    id: 'craft_woodcutter_axe',
    outputItemId: 'woodcutter_axe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'iron_ingot', quantity: 2 },
    ],
  },
  {
    id: 'craft_camp_shovel',
    outputItemId: 'camp_shovel',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'iron_ingot', quantity: 1 },
      { itemId: 'plant_cordage', quantity: 1 },
    ],
  },
  {
    id: 'craft_reinforced_shovel',
    outputItemId: 'reinforced_shovel',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'iron_ingot', quantity: 2 },
      { itemId: 'bronze_ingot', quantity: 1 },
    ],
  },
  {
    id: 'craft_iron_pickaxe',
    outputItemId: 'iron_pickaxe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'iron_ingot', quantity: 3 },
    ],
  },
  {
    id: 'craft_runesteel_pickaxe',
    outputItemId: 'runesteel_pickaxe',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'runesteel_ingot', quantity: 2 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  },
  {
    id: 'craft_terrain_leveler',
    outputItemId: 'terrain_leveler',
    outputQuantity: 1,
    categoryLabel: 'Ferramentas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'forged_stone', quantity: 2 },
      { itemId: 'iron_ingot', quantity: 2 },
    ],
  },

  // === SUPRIMENTOS & SOBREVIVÊNCIA ===
  {
    id: 'craft_berry_ration',
    outputItemId: 'berry_ration',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'wild_berries', quantity: 2 },
      { itemId: 'wild_seeds', quantity: 1 },
    ],
  },
  {
    id: 'craft_cooked_meat',
    outputItemId: 'cooked_meat',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'raw_meat', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
    ],
  },
  {
    id: 'craft_roasted_fish',
    outputItemId: 'roasted_fish',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'raw_fish', quantity: 2 },
      { itemId: 'sea_kelp', quantity: 1 },
    ],
  },
  {
    id: 'craft_herbal_salve',
    outputItemId: 'herbal_salve',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'medicinal_herb', quantity: 2 },
      { itemId: 'tree_resin', quantity: 1 },
      { itemId: 'seashell', quantity: 1 },
    ],
  },
  {
    id: 'craft_healing_draught',
    outputItemId: 'healing_draught',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'alchemical_reagent', quantity: 1 },
      { itemId: 'aquatic_lotus', quantity: 1 },
      { itemId: 'wild_berries', quantity: 1 },
    ],
  },
  {
    id: 'craft_hunting_arrows',
    outputItemId: 'hunting_arrows',
    outputQuantity: 12,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'flint', quantity: 1 },
      { itemId: 'wood_twigs', quantity: 2 },
      { itemId: 'bird_feather', quantity: 2 },
    ],
  },
  {
    id: 'craft_blasting_charge',
    outputItemId: 'blasting_charge',
    outputQuantity: 2,
    categoryLabel: 'Suprimentos',
    ingredients: [
      { itemId: 'sulfur', quantity: 2 },
      { itemId: 'coal', quantity: 1 },
      { itemId: 'forged_stone', quantity: 1 },
      { itemId: 'plant_cordage', quantity: 1 },
    ],
  },

  // === ARMAS ===
  {
    id: 'craft_ironbrand_sword',
    outputItemId: 'ironbrand_sword',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 3 },
      { itemId: 'wood_timber', quantity: 1 },
      { itemId: 'tanned_leather', quantity: 1 },
    ],
  },
  {
    id: 'craft_runesteel_sword',
    outputItemId: 'runesteel_sword',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'runesteel_ingot', quantity: 2 },
      { itemId: 'silver_ingot', quantity: 1 },
      { itemId: 'arcane_shard', quantity: 1 },
      { itemId: 'tanned_leather', quantity: 1 },
    ],
  },
  {
    id: 'craft_oak_longbow',
    outputItemId: 'oak_longbow',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 3 },
      { itemId: 'plant_cordage', quantity: 2 },
    ],
  },
  {
    id: 'craft_ashwood_bow',
    outputItemId: 'ashwood_bow',
    outputQuantity: 1,
    categoryLabel: 'Armas',
    ingredients: [
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'animal_tendon', quantity: 2 },
      { itemId: 'horn_antler', quantity: 1 },
      { itemId: 'copper_ingot', quantity: 1 },
    ],
  },

  // === ARMADURAS & ACESSÓRIOS ===
  {
    id: 'craft_iron_helm',
    outputItemId: 'iron_helm',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 4 },
      { itemId: 'tanned_leather', quantity: 1 },
    ],
  },
  {
    id: 'craft_vanguard_chestplate',
    outputItemId: 'vanguard_chestplate',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 4 },
      { itemId: 'runesteel_ingot', quantity: 2 },
      { itemId: 'creature_scale', quantity: 1 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  },
  {
    id: 'craft_leather_gloves',
    outputItemId: 'leather_gloves',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'tanned_leather', quantity: 3 },
      { itemId: 'plant_cordage', quantity: 2 },
    ],
  },
  {
    id: 'craft_iron_greaves',
    outputItemId: 'iron_greaves',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 4 },
      { itemId: 'tanned_leather', quantity: 2 },
    ],
  },
  {
    id: 'craft_scout_boots',
    outputItemId: 'scout_boots',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'tanned_leather', quantity: 3 },
      { itemId: 'bronze_ingot', quantity: 1 },
      { itemId: 'plant_cordage', quantity: 1 },
    ],
  },
  {
    id: 'craft_vanguard_buckler',
    outputItemId: 'vanguard_buckler',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'iron_ingot', quantity: 3 },
      { itemId: 'wood_timber', quantity: 2 },
      { itemId: 'bronze_ingot', quantity: 1 },
    ],
  },
  {
    id: 'craft_hunter_quiver',
    outputItemId: 'hunter_quiver',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'tanned_leather', quantity: 2 },
      { itemId: 'beast_fang', quantity: 1 },
      { itemId: 'animal_tendon', quantity: 1 },
      { itemId: 'bird_feather', quantity: 1 },
    ],
  },
  {
    id: 'craft_bronze_signet',
    outputItemId: 'bronze_signet',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'bronze_ingot', quantity: 2 },
      { itemId: 'silver_ingot', quantity: 1 },
      { itemId: 'ember_core', quantity: 1 },
    ],
  },
  {
    id: 'craft_sky_amulet',
    outputItemId: 'sky_amulet',
    outputQuantity: 1,
    categoryLabel: 'Armaduras',
    ingredients: [
      { itemId: 'gold_ingot', quantity: 2 },
      { itemId: 'raw_quartz', quantity: 1 },
      { itemId: 'river_pearl', quantity: 1 },
      { itemId: 'abyssal_crystal', quantity: 1 },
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
