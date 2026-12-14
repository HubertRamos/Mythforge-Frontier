import { CRAFTING_RECIPES } from '../inventory/craftingRecipes';
import { CraftingStationType, DEFAULT_WORKBENCH_STATION_TYPE } from './craftingStations';

export interface RecipeDiscoveryRule {
  recipeId: string;
  initiallyKnown: boolean;
  unlockMaterialTrigger?: string;
  hintText: string;
}

/**
 * Data-driven registry controlling which recipes start known vs. undiscovered
 * (rendering as incomplete/silhouette parchment pages until discovered).
 */
export const RECIPE_DISCOVERY_RULES: Record<string, RecipeDiscoveryRule> = {
  craft_woodcutter_axe: {
    recipeId: 'craft_woodcutter_axe',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_camp_shovel: {
    recipeId: 'craft_camp_shovel',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_pickaxe: {
    recipeId: 'craft_iron_pickaxe',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_oak_longbow: {
    recipeId: 'craft_oak_longbow',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_hunting_arrows: {
    recipeId: 'craft_hunting_arrows',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_healing_draught: {
    recipeId: 'craft_healing_draught',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_leather_gloves: {
    recipeId: 'craft_leather_gloves',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_scout_boots: {
    recipeId: 'craft_scout_boots',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_helm: {
    recipeId: 'craft_iron_helm',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_vanguard_buckler: {
    recipeId: 'craft_vanguard_buckler',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_greaves: {
    recipeId: 'craft_iron_greaves',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_terrain_leveler: {
    recipeId: 'craft_terrain_leveler',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_runesteel_sword: {
    recipeId: 'craft_runesteel_sword',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  // Advanced / arcane-infused recipes begin as silhouette/incomplete pages until discovered
  craft_reinforced_shovel: {
    recipeId: 'craft_reinforced_shovel',
    initiallyKnown: false,
    unlockMaterialTrigger: 'forged_stone',
    hintText: 'Extraia Pedra Forjada para desvendar este projeto.',
  },
  craft_ashwood_bow: {
    recipeId: 'craft_ashwood_bow',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    hintText: 'Obtenha um Fragmento Arcano para revelar o traçado.',
  },
  craft_vanguard_chestplate: {
    recipeId: 'craft_vanguard_chestplate',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    hintText: 'Obtenha um Fragmento Arcano para completar esta folha.',
  },
  craft_runesteel_pickaxe: {
    recipeId: 'craft_runesteel_pickaxe',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    hintText: 'Obtenha um Fragmento Arcano para desvendar a têmpera rúnica.',
  },
  craft_blasting_charge: {
    recipeId: 'craft_blasting_charge',
    initiallyKnown: false,
    unlockMaterialTrigger: 'coal',
    hintText: 'Minere Carvão Mineral ou Fragmento Arcano para revelar a fórmula.',
  },
};

export interface RecipeDiscoveryState {
  discoveredIds: Set<string>;
  version: number;
}

export function getRecipeDiscoveryHint(recipeId: string): string {
  return (
    RECIPE_DISCOVERY_RULES[recipeId]?.hintText ??
    'Explore novos recursos ou experimente combinações na bancada para revelar esta receita.'
  );
}

export function getStarterDiscoveredRecipeIds(
  _stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): Set<string> {
  const out = new Set<string>();
  for (const r of CRAFTING_RECIPES) {
    const rule = RECIPE_DISCOVERY_RULES[r.id];
    if (!rule || rule.initiallyKnown) {
      out.add(r.id);
    }
  }
  return out;
}

export function createInitialRecipeDiscoveryState(
  mode: 'initial' | 'all' = 'initial',
): RecipeDiscoveryState {
  const discoveredIds =
    mode === 'all'
      ? new Set(CRAFTING_RECIPES.map((r) => r.id))
      : getStarterDiscoveredRecipeIds(DEFAULT_WORKBENCH_STATION_TYPE);
  return {
    discoveredIds,
    version: 1,
  };
}

export function isRecipeDiscovered(state: RecipeDiscoveryState, recipeId: string): boolean {
  return state.discoveredIds.has(recipeId);
}

export function unlockRecipeDiscovery(state: RecipeDiscoveryState, recipeId: string): boolean {
  if (state.discoveredIds.has(recipeId)) return false;
  state.discoveredIds.add(recipeId);
  state.version++;
  return true;
}

export function unlockRecipesTriggeredByItem(
  state: RecipeDiscoveryState,
  itemId: string,
): string[] {
  const unlocked: string[] = [];
  for (const r of CRAFTING_RECIPES) {
    const rule = RECIPE_DISCOVERY_RULES[r.id];
    if (!rule || rule.initiallyKnown) continue;
    if (
      rule.unlockMaterialTrigger === itemId ||
      (itemId === 'arcane_shard' && r.id === 'craft_blasting_charge')
    ) {
      if (unlockRecipeDiscovery(state, r.id)) {
        unlocked.push(r.id);
      }
    }
  }
  return unlocked;
}

const RECIPE_DISCOVERY_STORAGE_PREFIX = 'mythforge_recipe_discovery_v1:';

export function saveRecipeDiscoveryState(
  seed: string,
  state: RecipeDiscoveryState,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !seed) return;
    window.localStorage.setItem(
      `${RECIPE_DISCOVERY_STORAGE_PREFIX}${seed}`,
      JSON.stringify(Array.from(state.discoveredIds)),
    );
  } catch {
    // Ignore storage errors cleanly
  }
}

export function loadRecipeDiscoveryState(
  seed: string,
  mode: 'initial' | 'all' = 'initial',
): RecipeDiscoveryState {
  const base = createInitialRecipeDiscoveryState(mode);
  if (mode === 'all') return base;
  try {
    if (typeof window === 'undefined' || !window.localStorage || !seed) return base;
    const raw = window.localStorage.getItem(`${RECIPE_DISCOVERY_STORAGE_PREFIX}${seed}`);
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === 'string') {
          base.discoveredIds.add(entry);
        }
      }
      base.version++;
    }
  } catch {
    // Ignore parse/storage errors cleanly
  }
  return base;
}
