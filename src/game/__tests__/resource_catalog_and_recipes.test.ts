import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  FREE_BUILD_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import {
  addItemToBackpack,
  countItemInInventory,
  craftRecipeInInventory,
  createInitialInventory,
} from '../equipment/equipmentSystem';
import {
  CRAFTING_OPERATIONS,
  matchWorkbenchRecipeFromGrid,
  WORKBENCH_RECIPES,
} from '../crafting/craftingOperations';
import {
  ALL_CRAFTING_STATION_TYPES,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import {
  createInitialRecipeDiscoveryState,
  RECIPE_DISCOVERY_RULES,
  unlockRecipesTriggeredByItem,
} from '../crafting/recipeDiscovery';
import { buildStationRecipeBookSnapshot } from '../crafting/stationRecipeBook';
import {
  buildStarterCampStations,
  isSlotIndexActiveForStation,
  WORKBENCH_CRAFTABLE_MATERIAL_IDS,
} from '../crafting/workbenchSession';
import { WorldDropManager } from '../terrain/worldDropSystem';
import { FAUNA_CATALOG } from '../fauna/faunaCatalog';
import {
  FAUNA_DROP_TABLES,
  resolveFaunaKillDrops,
  resolveSentinelKillDrops,
} from '../fauna/faunaDrops';
import { CRAFTING_RECIPES } from '../inventory/craftingRecipes';
import {
  COLLECTIBLE_RAW_RESOURCE_CATEGORIES,
  COLLECTIBLE_RAW_RESOURCE_IDS,
  getItemDefinition,
  ITEM_REGISTRY,
  REFINED_MATERIAL_IDS,
} from '../inventory/itemRegistry';
import { BOOK_CATEGORY_TABS } from '../rendering/physicalRecipeBook3d';
import {
  BookSurfaceHandle,
  paintBookLeftPageCanvas,
  paintBookRightPageCanvas,
} from '../rendering/recipeBookPagePainter';
import {
  buildBiomeMineralOutcropsForRegion,
  evaluateFloraForageAttempt,
  evaluateRockNodeHarvestAttempt,
  evaluateTreeHarvestAttempt,
  FORAGEABLE_FLORA_PROFILES,
  isForageableFloraSpecies,
  MineralOutcropNode,
  ResourceNodeDamageTracker,
} from '../terrain/resourceNodeSystem';
import {
  evaluateToolCompatibility,
  getMaterialMiningProfile,
  getTerraformingToolSpec,
  resolveCoordinateGeologicalDrops,
} from '../terrain/terraformingSystem';
import { getTreeAxeSpec } from '../terrain/treeFellingSystem';
import { VEGETATION_CATALOG, VegetationSpeciesId } from '../world/vegetationCatalog';
import { VegetationInstanceRecord } from '../world/vegetationPlacement';

test('Resource catalog provides 35-45+ collectible raw materials across 5 thematic categories plus 9 refined intermediates', () => {
  assert.ok(
    COLLECTIBLE_RAW_RESOURCE_IDS.length >= 35,
    `Expected >=35 collectible raw resources, got ${COLLECTIBLE_RAW_RESOURCE_IDS.length}`,
  );
  assert.equal(COLLECTIBLE_RAW_RESOURCE_IDS.length, 43);
  assert.equal(REFINED_MATERIAL_IDS.length, 9);

  const uniqueIds = new Set(COLLECTIBLE_RAW_RESOURCE_IDS);
  assert.equal(uniqueIds.size, COLLECTIBLE_RAW_RESOURCE_IDS.length);

  for (const [cat, ids] of Object.entries(COLLECTIBLE_RAW_RESOURCE_CATEGORIES)) {
    assert.ok(ids.length >= 5, `Category ${cat} must have >=5 collectible items`);
    for (const id of ids) {
      const def = getItemDefinition(id);
      assert.ok(def, `Missing ITEM_REGISTRY definition for raw resource "${id}"`);
      assert.equal(def.category, 'material');
      assert.equal(def.maxStack, 64);
      assert.ok(def.name.length >= 3);
      assert.ok(def.description.length >= 10);
      assert.ok(WORKBENCH_CRAFTABLE_MATERIAL_IDS.includes(id));
    }
  }

  for (const refinedId of REFINED_MATERIAL_IDS) {
    const def = getItemDefinition(refinedId);
    assert.ok(def, `Missing ITEM_REGISTRY definition for refined material "${refinedId}"`);
    assert.equal(def.category, 'material');
    assert.equal(def.maxStack, 64);
    assert.ok(WORKBENCH_CRAFTABLE_MATERIAL_IDS.includes(refinedId));
  }

  for (const def of Object.values(ITEM_REGISTRY)) {
    if (def.category === 'material' || def.category === 'ammo') {
      assert.equal(def.maxStack, 64, `${def.id} stack limit`);
    } else if (def.category === 'consumable' || def.category === 'explosive') {
      assert.equal(def.maxStack, 16, `${def.id} stack limit`);
    } else {
      assert.equal(def.maxStack, 1, `${def.id} stack limit`);
    }
  }
});

test('All non-tree vegetation species, rock nodes, geological strata, fauna, and sentinels map to authentic world drops and tool specialization', () => {
  // 1. Flora species coverage
  const floraSpeciesIds = Object.keys(VEGETATION_CATALOG) as VegetationSpeciesId[];
  for (const sp of floraSpeciesIds) {
    const spec = VEGETATION_CATALOG[sp];
    if (spec.category === 'tree' || sp === 'boulder_mossy' || sp === 'rock_cluster') {
      continue;
    }
    assert.equal(
      isForageableFloraSpecies(sp),
      true,
      `Non-tree flora species "${sp}" must have a foraging drop profile`,
    );
    const bare = evaluateFloraForageAttempt(sp, null, { x: 12, z: 24 });
    const knife = evaluateFloraForageAttempt(sp, 'knife', { x: 12, z: 24 });
    assert.ok(bare.drops.length >= 1, `${sp} must yield drops bare-handed`);
    const bareSum = bare.drops.reduce((s, d) => s + d.quantity, 0);
    const knifeSum = knife.drops.reduce((s, d) => s + d.quantity, 0);
    assert.ok(
      knifeSum >= bareSum,
      `foraging_knife must never yield less than bare hands on ${sp}`,
    );
    for (const d of knife.drops) {
      assert.ok(getItemDefinition(d.itemId), `Invalid flora drop item "${d.itemId}"`);
    }
  }
  assert.ok(Object.keys(FORAGEABLE_FLORA_PROFILES).length >= 15);

  // 2. Tree axes & species secondary drops
  const oakTree: VegetationInstanceRecord = {
    id: 'test_oak',
    speciesId: 'oak_ancient',
    category: 'tree',
    layer: 'canopy',
    chunkX: 0,
    chunkZ: 0,
    x: 0,
    y: 0,
    smoothY: 0,
    z: 0,
    yaw: 0,
    scale: 1,
    tiltX: 0,
    tiltZ: 0,
    hueJitter: 0,
    slope: 0,
    ecosystem: 'temperate_forest',
    continentIndex: 0,
    growthStage: 1,
  };
  assert.equal(
    evaluateTreeHarvestAttempt('pickaxe', oakTree, () => ({ broken: false, damageRatio: 0 })).effective,
    false,
  );
  const flintChop = evaluateTreeHarvestAttempt(
    'axe',
    oakTree,
    () => ({ broken: true, damageRatio: 1 }),
    'flint_hatchet',
  );
  const ironChop = evaluateTreeHarvestAttempt(
    'axe',
    oakTree,
    () => ({ broken: true, damageRatio: 1 }),
    'woodcutter_axe',
  );
  assert.equal(flintChop.effective, true);
  assert.equal(flintChop.felled, true);
  assert.equal(ironChop.effective, true);
  assert.equal(ironChop.felled, true);
  assert.equal(getTreeAxeSpec('flint_hatchet').yieldTier, 1);
  assert.equal(getTreeAxeSpec('woodcutter_axe').yieldTier, 2);

  // 3. Rock outcrops & tool tiering
  const stonePick = getTerraformingToolSpec('stone_pickaxe')!;
  const ironPick = getTerraformingToolSpec('iron_pickaxe')!;
  const runesteelPick = getTerraformingToolSpec('runesteel_pickaxe')!;
  const knifeSpec = getTerraformingToolSpec('foraging_knife')!;
  const tracker = new ResourceNodeDamageTracker();

  const copperVein: MineralOutcropNode = {
    id: 'test_cu',
    kind: 'copper_vein',
    label: 'Veio de Cobre',
    x: 10,
    y: 5,
    z: 10,
    radius: 0.9,
    height: 1.0,
    yaw: 0,
    maxHealth: 24,
    requiredTier: 1,
    allowBareHand: false,
    particleColorHex: 0xc2410c,
    drops: [{ itemId: 'raw_copper', quantity: 3 }],
  };
  assert.equal(evaluateRockNodeHarvestAttempt(null, null, copperVein, tracker).effective, false);
  assert.equal(
    evaluateRockNodeHarvestAttempt(stonePick, 'pickaxe', copperVein, tracker).effective,
    true,
  );

  const goldVein: MineralOutcropNode = {
    id: 'test_au',
    kind: 'gold_vein',
    label: 'Veio Aurífero',
    x: 20,
    y: 4,
    z: 20,
    radius: 0.9,
    height: 1.0,
    yaw: 0,
    maxHealth: 40,
    requiredTier: 2,
    allowBareHand: false,
    particleColorHex: 0xfbbf24,
    drops: [{ itemId: 'raw_gold', quantity: 2 }],
  };
  assert.equal(
    evaluateRockNodeHarvestAttempt(stonePick, 'pickaxe', goldVein, tracker).effective,
    false,
  );
  assert.equal(
    evaluateRockNodeHarvestAttempt(ironPick, 'pickaxe', goldVein, tracker).effective,
    false,
  );
  assert.equal(
    evaluateRockNodeHarvestAttempt(runesteelPick, 'pickaxe', goldVein, tracker).effective,
    true,
  );

  const flintNodule: MineralOutcropNode = {
    id: 'test_flint',
    kind: 'flint_nodule',
    label: 'Nódulo de Sílex',
    x: 2,
    y: 1,
    z: 2,
    radius: 0.7,
    height: 0.7,
    yaw: 0,
    maxHealth: 18,
    requiredTier: 1,
    allowBareHand: true,
    particleColorHex: 0x64748b,
    drops: [{ itemId: 'flint', quantity: 2 }],
  };
  assert.equal(evaluateRockNodeHarvestAttempt(null, null, flintNodule, tracker).effective, true);

  // 4. Biome outcrop generation & geological strata drops
  const regionOutcrops = buildBiomeMineralOutcropsForRegion(
    0,
    0,
    420,
    () => 4,
    (x, z) => ({
      ecosystem: {
        primary: x > 60 ? 'volcanic_barren' : z < 0 ? 'coastal_dunes' : 'temperate_forest',
      },
      volcanicActivity: x > 60 ? 0.65 : 0.05,
    }),
    1337,
  );
  assert.ok(regionOutcrops.length >= 10, 'Biome outcrop generator should populate mineral outcrops');
  assert.ok(
    regionOutcrops.some((n) => n.drops.some((d) => d.itemId === 'river_pearl')),
    'Coastal outcrops should provide river_pearl drops',
  );
  assert.ok(
    regionOutcrops.some((n) => n.drops.some((d) => d.itemId === 'ember_core')),
    'Volcanic outcrops should provide ember_core drops',
  );
  assert.ok(
    regionOutcrops.some((n) => n.drops.some((d) => d.itemId === 'ancient_relic_fragment')),
    'Surface outcrops should provide ancient_relic_fragment drops',
  );

  // Buoyant water drops stay afloat near water surface instead of sinking to abyssal seafloor
  const dropMgr = new WorldDropManager();
  const pearlDrop = dropMgr.spawnDrop('river_pearl', 1, 0, 0.2, 0, 0, 0, 0.0);
  assert.ok(pearlDrop);
  for (let i = 0; i < 30; i++) {
    dropMgr.step(0.05, null, undefined, () => ({ added: 0, leftover: 1 }));
  }
  assert.equal(pearlDrop.grounded, true);
  assert.ok(pearlDrop.y >= -0.15, `Buoyant drop must stay near water surface, got y=${pearlDrop.y}`);

  assert.equal(evaluateToolCompatibility(stonePick, getMaterialMiningProfile(5)).allowed, true);
  assert.equal(evaluateToolCompatibility(knifeSpec, getMaterialMiningProfile(2)).allowed, true);
  assert.equal(evaluateToolCompatibility(knifeSpec, getMaterialMiningProfile(9)).allowed, false);

  const deepDrops = resolveCoordinateGeologicalDrops(
    16,
    1,
    -70,
    22,
    { volcanicActivity: 0.55, tectonicStress: 0.75 },
    runesteelPick,
  );
  assert.ok(deepDrops.length >= 1);
  for (const d of deepDrops) {
    assert.ok(getItemDefinition(d.itemId), `Invalid geo drop "${d.itemId}"`);
  }

  // 5. All 14 fauna species + Sentinel drops
  const faunaIds = Object.keys(FAUNA_CATALOG) as (keyof typeof FAUNA_CATALOG)[];
  assert.equal(faunaIds.length, 14);
  for (const sp of faunaIds) {
    assert.ok(FAUNA_DROP_TABLES[sp].length >= 2, `${sp} must have >=2 drop entries`);
    const normalDrops = resolveFaunaKillDrops(sp, 11, 19, false);
    const knifeDrops = resolveFaunaKillDrops(sp, 11, 19, true);
    assert.ok(normalDrops.length >= 1, `${sp} must drop >=1 item on defeat`);
    const normalSum = normalDrops.reduce((s, d) => s + d.quantity, 0);
    const knifeSum = knifeDrops.reduce((s, d) => s + d.quantity, 0);
    assert.ok(knifeSum >= normalSum, `${sp} knife bonus must never drop below normal`);
    for (const d of knifeDrops) {
      assert.ok(getItemDefinition(d.itemId), `Invalid fauna drop "${d.itemId}"`);
    }
  }
  const sentinelDrops = resolveSentinelKillDrops(42, -18, true);
  assert.ok(sentinelDrops.some((d) => d.itemId === 'arcane_shard'));
  assert.ok(sentinelDrops.some((d) => d.itemId === 'ancient_relic_fragment'));
});

test('All 40 crafting recipes are coherent, acyclic from raw collectibles, uniquely patterned in 3x3, and unlockable', () => {
  assert.equal(CRAFTING_RECIPES.length, 40);
  assert.equal(WORKBENCH_RECIPES.length, 40);

  // Every previously uncraftable equipment/accessory item now has a recipe
  for (const requiredId of ['ironbrand_sword', 'hunter_quiver', 'bronze_signet', 'sky_amulet']) {
    assert.ok(
      CRAFTING_RECIPES.some((r) => r.outputItemId === requiredId),
      `Expected recipe producing "${requiredId}"`,
    );
  }

  // Acyclic craftability check starting strictly from raw collectible resources
  const knownMaterials = new Set<string>(COLLECTIBLE_RAW_RESOURCE_IDS);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const r of CRAFTING_RECIPES) {
      if (knownMaterials.has(r.outputItemId)) continue;
      if (r.ingredients.every((ing) => knownMaterials.has(ing.itemId))) {
        knownMaterials.add(r.outputItemId);
        progressed = true;
      }
    }
  }
  for (const r of CRAFTING_RECIPES) {
    assert.ok(
      knownMaterials.has(r.outputItemId),
      `Recipe "${r.id}" cannot be crafted starting from collectible raw world resources`,
    );
  }

  // 3x3 grid pattern invariants: unique normalized grid, 1-4 ingredients, total units <= 9, exact 1:1 count match
  const seenNormalizedSignatures = new Set<string>();
  for (const recipe of WORKBENCH_RECIPES) {
    assert.ok(CRAFTING_OPERATIONS[recipe.operationVerb]);
    assert.ok(
      recipe.ingredients.length >= 1 && recipe.ingredients.length <= 4,
      `${recipe.id} must have 1-4 distinct ingredients (book left page shows up to 4)`,
    );

    const patternCounts = new Map<string, number>();
    let minR = 3, maxR = -1, minC = 3, maxC = -1;
    for (let i = 0; i < 9; i++) {
      const id = recipe.pattern3x3[i];
      if (!id) continue;
      assert.ok(getItemDefinition(id), `Invalid pattern ingredient "${id}" in ${recipe.id}`);
      patternCounts.set(id, (patternCounts.get(id) ?? 0) + 1);
      const r = Math.floor(i / 3);
      const c = i % 3;
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minC = Math.min(minC, c);
      maxC = Math.max(maxC, c);
    }

    const totalSlots = Array.from(patternCounts.values()).reduce((a, b) => a + b, 0);
    const totalIngredients = recipe.ingredients.reduce((a, ing) => a + ing.quantity, 0);
    assert.ok(totalIngredients <= 9, `${recipe.id} total units must fit in 3x3`);
    assert.equal(totalSlots, totalIngredients, `${recipe.id} pattern slot count must match ingredient units`);
    assert.equal(patternCounts.size, recipe.ingredients.length, `${recipe.id} distinct ingredient mismatch`);
    for (const ing of recipe.ingredients) {
      assert.equal(
        patternCounts.get(ing.itemId),
        ing.quantity,
        `${recipe.id} pattern count mismatch for ${ing.itemId}`,
      );
    }

    const normCells: string[] = [];
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        normCells.push(recipe.pattern3x3[r * 3 + c] ?? '_');
      }
    }
    const sig = `${maxR - minR + 1}x${maxC - minC + 1}:${normCells.join(',')}`;
    assert.equal(
      seenNormalizedSignatures.has(sig),
      false,
      `Duplicate normalized 3x3 pattern detected for ${recipe.id}: ${sig}`,
    );
    seenNormalizedSignatures.add(sig);

    const gridSlots = recipe.pattern3x3.map((id) => (id ? { itemId: id, quantity: 1 } : null));
    for (let slotIdx = 0; slotIdx < 9; slotIdx++) {
      if (recipe.pattern3x3[slotIdx]) {
        assert.equal(
          isSlotIndexActiveForStation(slotIdx, recipe.stationType),
          true,
          `Pattern slot ${slotIdx} for ${recipe.id} exceeds ${recipe.stationType} grid bounds`,
        );
      }
    }
    const matched = matchWorkbenchRecipeFromGrid(gridSlots, recipe.stationType);
    assert.equal(matched?.id, recipe.id, `Grid match failed for ${recipe.id}`);
    const wrongStation = ALL_CRAFTING_STATION_TYPES.find((s) => s !== recipe.stationType)!;
    assert.equal(
      matchWorkbenchRecipeFromGrid(gridSlots, wrongStation),
      null,
      `Recipe ${recipe.id} must NOT craft on wrong station ${wrongStation}`,
    );
  }

  // Every crafting station must preserve a full 3x3 (9-slot) crafting grid
  for (const stType of ALL_CRAFTING_STATION_TYPES) {
    const def = getCraftingStationDef(stType);
    assert.equal(def.slotCount, 9, `${stType} must keep 9 slots`);
    assert.equal(def.gridCols, 3, `${stType} must keep 3 columns`);
    assert.equal(def.gridRows, 3, `${stType} must keep 3 rows`);
    for (let idx = 0; idx < 9; idx++) {
      assert.equal(isSlotIndexActiveForStation(idx, stType), true, `Slot ${idx} must be active on ${stType}`);
    }
  }

  // Lower/right cells in 3x3 match specialized station recipes cleanly via pattern normalization while staying station-gated
  const meatRecipe = WORKBENCH_RECIPES.find((r) => r.id === 'craft_cooked_meat')!;
  const shiftedMeatGrid = new Array(9).fill(null);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const id = meatRecipe.pattern3x3[r * 3 + c];
      if (id) shiftedMeatGrid[(r + 1) * 3 + (c + 1)] = { itemId: id, quantity: 1 };
    }
  }
  assert.equal(matchWorkbenchRecipeFromGrid(shiftedMeatGrid, 'campfire')?.id, 'craft_cooked_meat');
  assert.equal(matchWorkbenchRecipeFromGrid(shiftedMeatGrid, 'workbench_3x3'), null);

  // Starter camp builds all 7 stations spaced apart cleanly
  const campStations = buildStarterCampStations(0, 0, () => 2.5);
  assert.equal(campStations.length, 7);
  assert.equal(new Set(campStations.map((s) => s.stationType)).size, 7);
  for (let i = 0; i < campStations.length; i++) {
    for (let j = i + 1; j < campStations.length; j++) {
      assert.ok(
        Math.hypot(campStations[i].x - campStations[j].x, campStations[i].z - campStations[j].z) >= 2.3,
        `Camp stations ${campStations[i].id} and ${campStations[j].id} overlap`,
      );
    }
  }

  // Discovery rules cover every recipe and unlock multi-trigger recipes properly
  const discovery = createInitialRecipeDiscoveryState('initial');
  for (const r of CRAFTING_RECIPES) {
    assert.ok(RECIPE_DISCOVERY_RULES[r.id], `Missing discovery rule for ${r.id}`);
  }
  assert.ok(unlockRecipesTriggeredByItem(discovery, 'raw_tin').includes('craft_bronze_ingot'));
  assert.ok(unlockRecipesTriggeredByItem(discovery, 'raw_fish').includes('craft_roasted_fish'));
  assert.ok(unlockRecipesTriggeredByItem(discovery, 'ember_core').includes('craft_bronze_signet'));
  assert.ok(unlockRecipesTriggeredByItem(discovery, 'river_pearl').includes('craft_sky_amulet'));
  assert.ok(
    unlockRecipesTriggeredByItem(discovery, 'ancient_relic_fragment').includes(
      'craft_arcane_distillate',
    ),
  );
});

test('Inventory crafting enforces resource consumption, station proximity gating, infinite Free Build, and overflow protection', () => {
  const normalInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < normalInv.backpackSlots.length; i++) normalInv.backpackSlots[i] = null;
  addItemToBackpack(normalInv, 'wild_berries', 2);
  addItemToBackpack(normalInv, 'wild_seeds', 1);
  addItemToBackpack(normalInv, 'raw_iron', 2);
  addItemToBackpack(normalInv, 'coal', 1);

  // Hand-craftable ration succeeds anywhere without nearby station
  const craftNormal = craftRecipeInInventory(
    normalInv,
    'craft_berry_ration',
    WORLD_EXPLORATION_CONFIG,
    { enforceStationRequirement: true, availableStationTypes: [] },
  );
  assert.equal(craftNormal.crafted, true);
  assert.equal(countItemInInventory(normalInv, 'berry_ration'), 2);
  assert.equal(countItemInInventory(normalInv, 'wild_berries'), 0);
  assert.equal(countItemInInventory(normalInv, 'wild_seeds'), 0);

  // Forge recipe blocked when forge_hearth is not nearby, succeeds when forge_hearth is nearby
  const blockedStation = craftRecipeInInventory(
    normalInv,
    'craft_iron_ingot',
    WORLD_EXPLORATION_CONFIG,
    { enforceStationRequirement: true, availableStationTypes: ['workbench_3x3'] },
  );
  assert.equal(blockedStation.crafted, false);
  assert.ok(blockedStation.reason?.includes('Requer'));

  const allowedStation = craftRecipeInInventory(
    normalInv,
    'craft_iron_ingot',
    WORLD_EXPLORATION_CONFIG,
    { enforceStationRequirement: true, availableStationTypes: ['forge_hearth'] },
  );
  assert.equal(allowedStation.crafted, true);
  assert.equal(countItemInInventory(normalInv, 'iron_ingot'), 2);

  // Crafting second ration fails cleanly when ingredients are gone
  const craftFail = craftRecipeInInventory(normalInv, 'craft_berry_ration', WORLD_EXPLORATION_CONFIG);
  assert.equal(craftFail.crafted, false);

  // Free Build mode crafts without consuming inventory or station requirement
  const fbInv = createInitialInventory(FREE_BUILD_CONFIG);
  for (let i = 0; i < fbInv.backpackSlots.length; i++) fbInv.backpackSlots[i] = null;
  const craftFb = craftRecipeInInventory(fbInv, 'craft_sky_amulet', FREE_BUILD_CONFIG);
  assert.equal(craftFb.crafted, true);
  assert.equal(countItemInInventory(fbInv, 'sky_amulet'), 1);

  // Backpack completely full prevents crafting and preserves materials
  for (let i = 0; i < normalInv.backpackSlots.length; i++) {
    normalInv.backpackSlots[i] = { itemId: 'forged_stone', quantity: 1 };
  }
  const blockedFull = craftRecipeInInventory(normalInv, 'craft_berry_ration', FREE_BUILD_CONFIG);
  assert.equal(blockedFull.crafted, false);
});

test('Physical 3D Recipe Book renders all 5 category tabs and every recipe page across all 7 stations without font <32px or ellipsis truncation', () => {
  assert.equal(BOOK_CATEGORY_TABS[0]?.categoryLabel, 'Materiais');
  assert.equal(BOOK_CATEGORY_TABS.length, 5);

  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  const discovery = createInitialRecipeDiscoveryState('all');
  const snapshots = ALL_CRAFTING_STATION_TYPES.map((st) =>
    buildStationRecipeBookSnapshot(st, inv, false, discovery.discoveredIds),
  );
  const totalAcrossAllStations = snapshots.reduce((sum, s) => sum + s.totalRecipes, 0);
  assert.equal(totalAcrossAllStations, 40);
  for (const snap of snapshots) {
    assert.ok(snap.totalRecipes >= 3, `Station ${snap.station.type} should have >=3 recipes`);
  }

  const drawCalls: { text: string; sizePx: number }[] = [];
  const createRec = (): BookSurfaceHandle => {
    const data = new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
    const noop = () => {};
    const ctxState: Record<string, unknown> = {
      font: '700 36px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 2,
      textAlign: 'left',
      textBaseline: 'middle',
      save: noop,
      restore: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      ellipse: noop,
      fill: noop,
      stroke: noop,
      fillRect: noop,
      strokeRect: noop,
      setLineDash: noop,
      createLinearGradient: () => ({ addColorStop: noop }),
      measureText: (txt: string) => {
        const m = /(\d+)px/.exec(String(ctxState.font ?? ''));
        const px = m ? Number(m[1]) : 32;
        return { width: txt.length * px * 0.52 };
      },
      fillText: (txt: string) => {
        const m = /(\d+)px/.exec(String(ctxState.font ?? ''));
        drawCalls.push({ text: txt, sizePx: m ? Number(m[1]) : 0 });
      },
    };
    return {
      texture: tex,
      canvas: null,
      ctx: ctxState as unknown as CanvasRenderingContext2D,
      width: 1536,
      height: 2048,
      size: 2048,
      lastRenderKey: '',
      dispose: () => tex.dispose(),
    };
  };

  const left = createRec();
  const right = createRec();
  for (const snap of snapshots) {
    snap.entries.forEach((entry, idx) => {
      paintBookLeftPageCanvas(left, snap.station, entry, idx, snap.totalRecipes, false, false);
      paintBookRightPageCanvas(right, snap.station, entry, idx, snap.totalRecipes);
    });
  }
  void getCraftingStationDef;

  assert.ok(drawCalls.length >= 200);
  for (const call of drawCalls) {
    assert.ok(call.sizePx >= 32, `Small font ${call.sizePx}px on "${call.text}"`);
    assert.equal(call.text.includes('…'), false, `Unexpected ellipsis on "${call.text}"`);
  }

  left.dispose();
  right.dispose();
});
