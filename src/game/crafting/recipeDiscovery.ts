import { CRAFTING_RECIPES } from '../inventory/craftingRecipes';
import { CraftingStationType, DEFAULT_WORKBENCH_STATION_TYPE } from './craftingStations';

export interface RecipeDiscoveryRule {
  recipeId: string;
  initiallyKnown: boolean;
  unlockMaterialTrigger?: string;
  unlockMaterialTriggers?: readonly string[];
  hintText: string;
}

/**
 * Data-driven registry controlling which recipes start known vs. undiscovered
 * (rendering as incomplete/silhouette parchment pages until discovered).
 */
export const RECIPE_DISCOVERY_RULES: Record<string, RecipeDiscoveryRule> = {
  // Conhecidas desde o início (base de sobrevivência, ferramentas iniciais, ferro & couro)
  craft_plant_cordage: {
    recipeId: 'craft_plant_cordage',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_tanned_leather: {
    recipeId: 'craft_tanned_leather',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_copper_ingot: {
    recipeId: 'craft_copper_ingot',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_ingot: {
    recipeId: 'craft_iron_ingot',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_flint_hatchet: {
    recipeId: 'craft_flint_hatchet',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_stone_pickaxe: {
    recipeId: 'craft_stone_pickaxe',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_foraging_knife: {
    recipeId: 'craft_foraging_knife',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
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
  craft_terrain_leveler: {
    recipeId: 'craft_terrain_leveler',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_berry_ration: {
    recipeId: 'craft_berry_ration',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_cooked_meat: {
    recipeId: 'craft_cooked_meat',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_hunting_arrows: {
    recipeId: 'craft_hunting_arrows',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_ironbrand_sword: {
    recipeId: 'craft_ironbrand_sword',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_runesteel_sword: {
    recipeId: 'craft_runesteel_sword',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_oak_longbow: {
    recipeId: 'craft_oak_longbow',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_helm: {
    recipeId: 'craft_iron_helm',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_leather_gloves: {
    recipeId: 'craft_leather_gloves',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_iron_greaves: {
    recipeId: 'craft_iron_greaves',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_scout_boots: {
    recipeId: 'craft_scout_boots',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },
  craft_vanguard_buckler: {
    recipeId: 'craft_vanguard_buckler',
    initiallyKnown: true,
    hintText: 'Conhecida desde o início da jornada.',
  },

  // Desbloqueadas ao coletar/refinar novos materiais do mundo
  craft_vine_cordage: {
    recipeId: 'craft_vine_cordage',
    initiallyKnown: false,
    unlockMaterialTrigger: 'vine_rope',
    unlockMaterialTriggers: ['vine_rope', 'dry_thatch'],
    hintText: 'Colete Cipó Flexível ou Palha Seca para trançar cordas reforçadas.',
  },
  craft_bronze_ingot: {
    recipeId: 'craft_bronze_ingot',
    initiallyKnown: false,
    unlockMaterialTrigger: 'raw_tin',
    unlockMaterialTriggers: ['raw_tin', 'copper_ingot'],
    hintText: 'Minere Estanho Bruto ou funda Cobre para aprender a liga de bronze.',
  },
  craft_silver_ingot: {
    recipeId: 'craft_silver_ingot',
    initiallyKnown: false,
    unlockMaterialTrigger: 'raw_silver',
    hintText: 'Minere Prata Bruta em camadas profundas para purificar lingotes.',
  },
  craft_gold_ingot: {
    recipeId: 'craft_gold_ingot',
    initiallyKnown: false,
    unlockMaterialTrigger: 'raw_gold',
    hintText: 'Minere Ouro Bruto para dominar a fundição áurea.',
  },
  craft_runesteel_ingot: {
    recipeId: 'craft_runesteel_ingot',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    unlockMaterialTriggers: ['arcane_shard', 'silver_ingot'],
    hintText: 'Obtenha um Fragmento Arcano para temperar o aço rúnico.',
  },
  craft_alchemical_reagent: {
    recipeId: 'craft_alchemical_reagent',
    initiallyKnown: false,
    unlockMaterialTrigger: 'medicinal_herb',
    unlockMaterialTriggers: ['medicinal_herb', 'wild_mushroom', 'raw_quartz'],
    hintText: 'Forrageie Ervas Medicinais ou Cogumelos Silvestres para destilar essências.',
  },
  craft_arcane_distillate: {
    recipeId: 'craft_arcane_distillate',
    initiallyKnown: false,
    unlockMaterialTrigger: 'ancient_relic_fragment',
    unlockMaterialTriggers: ['ancient_relic_fragment', 'amber_fossil', 'abyssal_crystal'],
    hintText: 'Recupere Fragmentos de Relíquia ou Âmbar Antigo para sintetizar energia arcana.',
  },
  craft_reinforced_shovel: {
    recipeId: 'craft_reinforced_shovel',
    initiallyKnown: false,
    unlockMaterialTrigger: 'forged_stone',
    unlockMaterialTriggers: ['forged_stone', 'bronze_ingot'],
    hintText: 'Extraia Pedra Forjada ou funda Bronze para desvendar este projeto.',
  },
  craft_runesteel_pickaxe: {
    recipeId: 'craft_runesteel_pickaxe',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    unlockMaterialTriggers: ['arcane_shard', 'runesteel_ingot'],
    hintText: 'Obtenha um Fragmento Arcano para desvendar a têmpera rúnica.',
  },
  craft_roasted_fish: {
    recipeId: 'craft_roasted_fish',
    initiallyKnown: false,
    unlockMaterialTrigger: 'raw_fish',
    unlockMaterialTriggers: ['raw_fish', 'sea_kelp'],
    hintText: 'Pesque Peixe Fresco ou colha Alga Marinha para preparar rações costeiras.',
  },
  craft_herbal_salve: {
    recipeId: 'craft_herbal_salve',
    initiallyKnown: false,
    unlockMaterialTrigger: 'medicinal_herb',
    unlockMaterialTriggers: ['medicinal_herb', 'tree_resin'],
    hintText: 'Colha Erva Medicinal e Resina Natural para preparar unguentos.',
  },
  craft_healing_draught: {
    recipeId: 'craft_healing_draught',
    initiallyKnown: false,
    unlockMaterialTrigger: 'aquatic_lotus',
    unlockMaterialTriggers: ['aquatic_lotus', 'alchemical_reagent'],
    hintText: 'Colha Lótus Aquático ou prepare Essência Alquímica para destilar poções.',
  },
  craft_blasting_charge: {
    recipeId: 'craft_blasting_charge',
    initiallyKnown: false,
    unlockMaterialTrigger: 'coal',
    unlockMaterialTriggers: ['coal', 'sulfur', 'arcane_shard'],
    hintText: 'Minere Enxofre Vulcânico ou Carvão Mineral para revelar a fórmula explosiva.',
  },
  craft_ashwood_bow: {
    recipeId: 'craft_ashwood_bow',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    unlockMaterialTriggers: ['arcane_shard', 'animal_tendon', 'horn_antler'],
    hintText: 'Colete Tendão Fibroso, Galhadas ou Fragmento Arcano para revelar o arco composto.',
  },
  craft_vanguard_chestplate: {
    recipeId: 'craft_vanguard_chestplate',
    initiallyKnown: false,
    unlockMaterialTrigger: 'arcane_shard',
    unlockMaterialTriggers: ['arcane_shard', 'runesteel_ingot', 'creature_scale'],
    hintText: 'Obtenha um Fragmento Arcano ou Escama Espessa para completar esta folha.',
  },
  craft_hunter_quiver: {
    recipeId: 'craft_hunter_quiver',
    initiallyKnown: false,
    unlockMaterialTrigger: 'animal_tendon',
    unlockMaterialTriggers: ['animal_tendon', 'beast_fang', 'tanned_leather'],
    hintText: 'Obtenha Tendão Fibroso ou Presa Afiada da fauna para costurar a aljava.',
  },
  craft_bronze_signet: {
    recipeId: 'craft_bronze_signet',
    initiallyKnown: false,
    unlockMaterialTrigger: 'ember_core',
    unlockMaterialTriggers: ['ember_core', 'bronze_ingot'],
    hintText: 'Encontre um Núcleo Ígneo ou funda Bronze para forjar o selo.',
  },
  craft_sky_amulet: {
    recipeId: 'craft_sky_amulet',
    initiallyKnown: false,
    unlockMaterialTrigger: 'river_pearl',
    unlockMaterialTriggers: ['river_pearl', 'abyssal_crystal', 'gold_ingot'],
    hintText: 'Encontre Pérola Fluvial, Cristal Abissal ou Ouro para revelar o amuleto.',
  },
};

export interface RecipeDiscoveryState {
  discoveredIds: Set<string>;
  version: number;
}

export function getRecipeDiscoveryHint(recipeId: string): string {
  return (
    RECIPE_DISCOVERY_RULES[recipeId]?.hintText ??
    'Explore novos recursos ou experimente combinações na estação adequada para revelar esta receita.'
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
    const matchesSingle = rule.unlockMaterialTrigger === itemId;
    const matchesMulti = Boolean(rule.unlockMaterialTriggers?.includes(itemId));
    if (matchesSingle || matchesMulti) {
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
