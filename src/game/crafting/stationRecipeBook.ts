import { countItemInInventory, EquipmentInventoryState } from '../equipment/equipmentSystem';
import { getItemDefinition } from '../inventory/itemRegistry';
import {
  CRAFTING_OPERATIONS,
  CraftingOperationVerb,
  getRecipesForStation,
  Pattern3x3,
  RecipeCraftingStepDef,
} from './craftingOperations';
import {
  CraftingStationDefinition,
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
  getCraftingStationDef,
} from './craftingStations';
import {
  getRecipeDiscoveryHint,
  getStarterDiscoveredRecipeIds,
} from './recipeDiscovery';

export interface StationRecipeBookIngredientEntry {
  itemId: string;
  itemName: string;
  required: number;
  available: number;
  missing: number;
  satisfied: boolean;
}

export interface StationRecipeBookPatternCell {
  slotIndex: number;
  itemId: string | null;
  itemName: string | null;
}

export interface StationRecipeBookEntry {
  recipeId: string;
  stationType: CraftingStationType;
  discovered: boolean;
  discoveryHint: string;
  outputItemId: string;
  outputSilhouetteItemId: string;
  outputName: string;
  outputDescription: string;
  outputIconId: string;
  outputQuantity: number;
  categoryLabel: string;
  operationVerb: CraftingOperationVerb;
  operationLabel: string;
  requiredToolLabel: string;
  ingredients: readonly StationRecipeBookIngredientEntry[];
  pattern3x3: readonly StationRecipeBookPatternCell[];
  craftingSteps: readonly RecipeCraftingStepDef[];
  allMaterialsAvailable: boolean;
}

export interface StationRecipeBookSnapshot {
  station: CraftingStationDefinition;
  infiniteResources: boolean;
  totalRecipes: number;
  discoveredCount: number;
  entries: readonly StationRecipeBookEntry[];
}

export function getDefaultDiscoveredRecipeIds(
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): ReadonlySet<string> {
  const starter = getStarterDiscoveredRecipeIds(stationType);
  const stationRecipes = getRecipesForStation(stationType);
  const filtered = new Set<string>();
  for (const r of stationRecipes) {
    if (starter.has(r.id)) filtered.add(r.id);
  }
  return filtered;
}

function buildPatternCells(pattern: Pattern3x3): StationRecipeBookPatternCell[] {
  return pattern.map((itemId, slotIndex) => ({
    slotIndex,
    itemId,
    itemName: itemId ? (getItemDefinition(itemId)?.name ?? itemId) : null,
  }));
}

/**
 * Builds a strictly read-only, station-isolated Recipe Book view from player inventory,
 * station registry, and real recipe discovery state.
 * Never mutates inventory or auto-crafts any item — serves purely as a craft-time reference guide.
 */
export function buildStationRecipeBookSnapshot(
  stationType: CraftingStationType,
  inventory: EquipmentInventoryState,
  infiniteResources: boolean,
  discoveredRecipeIds?: ReadonlySet<string>,
): StationRecipeBookSnapshot {
  const station = getCraftingStationDef(stationType);
  const stationRecipes = getRecipesForStation(stationType);
  const discoveredSet = discoveredRecipeIds ?? getDefaultDiscoveredRecipeIds(stationType);

  let discoveredCount = 0;
  const entries: StationRecipeBookEntry[] = stationRecipes.map((recipe) => {
    const discovered = discoveredSet.has(recipe.id);
    if (discovered) discoveredCount++;

    const outputDef = getItemDefinition(recipe.outputItemId);
    const opSpec = CRAFTING_OPERATIONS[recipe.operationVerb];

    const ingredients: StationRecipeBookIngredientEntry[] = discovered
      ? recipe.ingredients.map((ing) => {
          const ingDef = getItemDefinition(ing.itemId);
          const available = infiniteResources ? 99 : countItemInInventory(inventory, ing.itemId);
          const missing = infiniteResources ? 0 : Math.max(0, ing.quantity - available);
          return {
            itemId: ing.itemId,
            itemName: ingDef?.name ?? ing.itemId,
            required: ing.quantity,
            available,
            missing,
            satisfied: infiniteResources || available >= ing.quantity,
          };
        })
      : [];

    const allMaterialsAvailable =
      discovered &&
      (infiniteResources || ingredients.every((ing) => ing.satisfied));

    return {
      recipeId: recipe.id,
      stationType: recipe.stationType,
      discovered,
      discoveryHint: getRecipeDiscoveryHint(recipe.id),
      outputItemId: discovered ? recipe.outputItemId : 'unknown_recipe',
      outputSilhouetteItemId: recipe.outputItemId,
      outputName: discovered
        ? (outputDef?.name ?? recipe.outputItemId)
        : 'Receita Não Descoberta',
      outputDescription: discovered
        ? (outputDef?.description ?? '')
        : getRecipeDiscoveryHint(recipe.id),
      outputIconId: discovered ? (outputDef?.iconId ?? recipe.outputItemId) : 'unknown_recipe',
      outputQuantity: recipe.outputQuantity,
      categoryLabel: recipe.categoryLabel,
      operationVerb: recipe.operationVerb,
      operationLabel: opSpec.label,
      requiredToolLabel: discovered ? recipe.requiredToolLabel : 'Desconhecida',
      ingredients,
      pattern3x3: discovered
        ? buildPatternCells(recipe.pattern3x3)
        : Array.from({ length: 9 }, (_, slotIndex) => ({
            slotIndex,
            itemId: null,
            itemName: null,
          })),
      craftingSteps: discovered ? recipe.craftingSteps : [],
      allMaterialsAvailable,
    };
  });

  return {
    station,
    infiniteResources,
    totalRecipes: entries.length,
    discoveredCount,
    entries,
  };
}
