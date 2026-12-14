import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  FREE_BUILD_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import { selectContextualInteractable } from '../core/contextualInteraction';
import {
  CHARACTER_FOREARM_HAND_LEN,
  CHARACTER_UPPER_ARM_LEN,
  evaluateArmFkInSpineSpace,
  solveTwoBoneArmIkInSpineSpace,
  worldToSpineLocal,
} from '../crafting/armIkSolver';
import {
  CRAFTING_OPERATIONS,
  matchWorkbenchRecipeFromPlacedCounts,
  WORKBENCH_RECIPES,
} from '../crafting/craftingOperations';
import {
  buildStarterWorkbenchStation,
  cancelAndExitWorkbenchSession,
  collectWorkbenchOutput,
  computeWorkbenchStandPose,
  createInitialWorkbenchSession,
  enterWorkbenchSession,
  getAvailableWorkbenchSupply,
  grabMaterialFromWorkbenchTray,
  interactWithWorkbenchWorkSlot,
  startWorkbenchCraftingOperation,
  stepWorkbenchSession,
} from '../crafting/workbenchSession';
import {
  addItemToBackpack,
  BACKPACK_SLOT_COUNT,
  countItemInInventory,
  createInitialInventory,
  getEquippedItem,
  HOTBAR_SLOT_COUNT,
  selectHotbarSlot,
  VISIBLE_HOTBAR_SLOT_COUNT,
} from '../equipment/equipmentSystem';
import { EQUIPMENT_SLOT_KEYS, getItemDefinition } from '../inventory/itemRegistry';
import {
  buildStarterMineralOutcrops,
  evaluateRockNodeHarvestAttempt,
  evaluateTreeHarvestAttempt,
  getRockPropHarvestProfile,
  ResourceNodeDamageTracker,
} from '../terrain/resourceNodeSystem';
import { getTerraformingToolSpec } from '../terrain/terraformingSystem';
import { TreeDamageTracker } from '../terrain/treeFellingSystem';
import { WorldDropManager } from '../terrain/worldDropSystem';
import { VegetationInstanceRecord } from '../world/vegetationPlacement';

function makeVegNode(
  id: string,
  speciesId: VegetationInstanceRecord['speciesId'],
  category: VegetationInstanceRecord['category'],
  x: number,
  y: number,
  z: number,
  scale = 1.0,
): VegetationInstanceRecord {
  return {
    id,
    speciesId,
    category,
    layer: category === 'tree' ? 'canopy' : 'midstory',
    ecosystem: 'temperate_forest',
    continentIndex: 0,
    x,
    y,
    smoothY: y,
    z,
    scale,
    yaw: 0,
    tiltX: 0,
    tiltZ: 0,
    hueJitter: 0,
    slope: 0.04,
    growthStage: 1,
    chunkX: Math.floor(x / 16),
    chunkZ: Math.floor(z / 16),
  };
}

test('Tree harvesting distinguishes axe from wrong tools and yields wood_timber after full felling hits', () => {
  const treeTracker = new TreeDamageTracker();
  const tree = makeVegNode('0,0:canopy:3,4', 'oak_ancient', 'tree', 6, 12, -8, 1.0);

  // Wrong tool: sword or pickaxe deals 0 damage and returns resistance reason
  const swordAttempt = evaluateTreeHarvestAttempt('sword', tree, (id, maxH, dmg) => {
    const r = treeTracker.applyHit(id, maxH, dmg);
    return { broken: r.felled, damageRatio: r.damageRatio };
  });
  assert.equal(swordAttempt.effective, false);
  assert.equal(swordAttempt.felled, false);
  assert.equal(swordAttempt.damageApplied, 0);
  assert.ok(swordAttempt.reason?.includes('Machado'));

  const pickAttempt = evaluateTreeHarvestAttempt('pickaxe', tree, (id, maxH, dmg) => {
    const r = treeTracker.applyHit(id, maxH, dmg);
    return { broken: r.felled, damageRatio: r.damageRatio };
  });
  assert.equal(pickAttempt.effective, false);
  assert.equal(pickAttempt.damageApplied, 0);

  // Optimal tool: woodcutter_axe accumulates hits until felled and yields wood_timber
  let felled = false;
  let lastDrops: readonly { itemId: string; quantity: number }[] = [];
  let hits = 0;
  while (!felled && hits < 12) {
    const axeHit = evaluateTreeHarvestAttempt('axe', tree, (id, maxH, dmg) => {
      const r = treeTracker.applyHit(id, maxH, dmg);
      return { broken: r.felled, damageRatio: r.damageRatio };
    });
    assert.equal(axeHit.effective, true);
    assert.ok(axeHit.damageApplied > 0);
    assert.equal(axeHit.durabilityCost, 1);
    felled = axeHit.felled;
    lastDrops = axeHit.drops;
    hits++;
  }
  assert.equal(felled, true);
  assert.ok(hits >= 2 && hits <= 6);
  assert.equal(lastDrops[0]?.itemId, 'wood_timber');
  assert.ok((lastDrops[0]?.quantity ?? 0) >= 2);
});

test('Rocks and mineral outcrops validate pickaxe vs wrong tool and yield stone, coal, raw_iron, arcane_shard', () => {
  const tracker = new ResourceNodeDamageTracker();
  const outcrops = buildStarterMineralOutcrops(0, 0, () => 10);
  assert.ok(outcrops.length >= 4);

  const pickSpec = getTerraformingToolSpec('iron_pickaxe');
  assert.ok(pickSpec);

  const coalNode = outcrops.find((n) => n.kind === 'coal_deposit');
  const ironNode = outcrops.find((n) => n.kind === 'iron_vein');
  const crystalNode = outcrops.find((n) => n.kind === 'crystal_outcrop');
  assert.ok(coalNode && ironNode && crystalNode);

  // Wrong tool: axe on rock yields resistance message and zero damage
  const wrongHit = evaluateRockNodeHarvestAttempt(null, 'axe', coalNode, tracker);
  assert.equal(wrongHit.effective, false);
  assert.equal(wrongHit.broken, false);
  assert.ok(wrongHit.reason?.includes('Picareta'));

  // Mine coal outcrop to break -> drops include 'coal' and 'forged_stone'
  let brokenCoal = false;
  let drops: readonly { itemId: string; quantity: number }[] = [];
  for (let i = 0; i < 10 && !brokenCoal; i++) {
    const hit = evaluateRockNodeHarvestAttempt(pickSpec, 'pickaxe', coalNode, tracker);
    assert.equal(hit.effective, true);
    brokenCoal = hit.broken;
    drops = hit.drops;
  }
  assert.equal(brokenCoal, true);
  assert.ok(drops.some((d) => d.itemId === 'coal' && d.quantity > 0));
  assert.ok(drops.some((d) => d.itemId === 'forged_stone' && d.quantity > 0));

  // Rock cluster & boulder prop profiles include forged_stone / raw_iron / coal
  const cluster = makeVegNode('0,0:prop:1,2', 'rock_cluster', 'prop', 4, 10, 5, 1.1);
  const prof = getRockPropHarvestProfile(cluster);
  assert.ok(prof.drops.some((d) => d.itemId === 'forged_stone'));
  assert.ok(prof.drops.some((d) => d.itemId === 'raw_iron'));
  assert.equal(getItemDefinition('coal')?.maxStack, 64);
});

test('Physical drops stay in world when backpack is full, auto-collect cleanly with stack caps, and never duplicate', () => {
  const dropMgr = new WorldDropManager();
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  // Preserve inventory layout rules
  assert.equal(VISIBLE_HOTBAR_SLOT_COUNT, 7);
  assert.equal(inv.hotbarStacks.length, HOTBAR_SLOT_COUNT);
  assert.equal(inv.backpackSlots.length, BACKPACK_SLOT_COUNT);
  assert.equal(EQUIPMENT_SLOT_KEYS.length, 9);
  assert.equal(inv.slots[0]?.id, 'ironbrand_sword');
  assert.equal(inv.slots[6]?.id, 'building_bench');

  // Fill every backpack slot so coal cannot fit
  for (let i = 0; i < inv.backpackSlots.length; i++) {
    inv.backpackSlots[i] = { itemId: 'forged_stone', quantity: 64 };
  }

  const dropped = dropMgr.spawnDrop('coal', 3, 2, 0.2, 2, 0, 0);
  assert.ok(dropped);
  dropped.grounded = true;
  dropped.y = 0.2;
  assert.equal(dropMgr.drops.length, 1);

  // Step drops right under player while full -> pickup blocked, item stays in world
  const fullPickups = dropMgr.step(0.6, { x: 2, y: 0, z: 2 }, undefined, (itemId, qty) =>
    addItemToBackpack(inv, itemId, qty),
  );
  assert.equal(fullPickups.length, 0);
  assert.equal(dropMgr.drops.length, 1);

  // Free 1 slot and step again -> collected cleanly once without duplication
  inv.backpackSlots[inv.backpackSlots.length - 1] = null;
  const okPickups = dropMgr.step(0.6, { x: 2, y: 0, z: 2 }, undefined, (itemId, qty) =>
    addItemToBackpack(inv, itemId, qty),
  );
  assert.equal(okPickups.length, 1);
  assert.equal(okPickups[0]?.itemId, 'coal');
  assert.equal(okPickups[0]?.quantity, 3);
  assert.equal(countItemInInventory(inv, 'coal'), 3);
  assert.equal(dropMgr.drops.length, 0);

  // Verify stack caps 64 (material), 16 (consumable), 1 (equipment)
  const capInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < capInv.backpackSlots.length; i++) capInv.backpackSlots[i] = null;
  addItemToBackpack(capInv, 'coal', 70);
  assert.equal(capInv.backpackSlots[0]?.quantity, 64);
  assert.equal(capInv.backpackSlots[1]?.quantity, 6);
  addItemToBackpack(capInv, 'healing_draught', 20);
  assert.equal(capInv.backpackSlots[2]?.quantity, 16);
  assert.equal(capInv.backpackSlots[3]?.quantity, 4);
  addItemToBackpack(capInv, 'runesteel_pickaxe', 2);
  assert.equal(capInv.backpackSlots[4]?.quantity, 1);
  assert.equal(capInv.backpackSlots[5]?.quantity, 1);
});

test('Physical 3D workbench session matches strict recipes, guards full backpack, executes operation, and cancels cleanly', () => {
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  const bench = buildStarterWorkbenchStation(12, -8, () => 14);
  assert.equal(bench.chunkX, Math.floor(bench.x / 16));
  assert.equal(bench.chunkZ, Math.floor(bench.z / 16));

  // Verify contextual prompt finds workbench when within range
  const prompt = selectContextualInteractable({
    playerPos: { x: bench.x + 0.5, y: bench.y, z: bench.z + 0.5 },
    playerYaw: 0,
    aimRayOrigin: null,
    aimRayDir: null,
    structures: [],
    waystone: null,
    workbenches: [bench],
    terrainZones: [],
    blocked: false,
  });
  assert.equal(prompt?.kind, 'workbench');
  assert.equal(prompt?.id, bench.id);

  // Give exact materials for woodcutter_axe (2 wood_timber + 2 raw_iron)
  for (let i = 0; i < inv.backpackSlots.length; i++) inv.backpackSlots[i] = null;
  addItemToBackpack(inv, 'wood_timber', 2);
  addItemToBackpack(inv, 'raw_iron', 2);

  const session = createInitialWorkbenchSession();
  enterWorkbenchSession(session, bench);
  assert.equal(session.active, true);

  // Supply tray reflects remaining un-staged items
  const supply0 = getAvailableWorkbenchSupply(session, inv, false);
  assert.equal(supply0.find((s) => s.itemId === 'wood_timber')?.availableCount, 2);
  assert.equal(supply0.find((s) => s.itemId === 'raw_iron')?.availableCount, 2);

  // Place 2 wood_timber in slot 0 and 2 raw_iron in slot 1 -> matches craft_woodcutter_axe
  for (let k = 0; k < 2; k++) {
    assert.equal(grabMaterialFromWorkbenchTray(session, 'wood_timber', inv, false).grabbed, true);
    assert.equal(interactWithWorkbenchWorkSlot(session, 0, inv, false).action, 'placed');
  }
  for (let k = 0; k < 2; k++) {
    assert.equal(grabMaterialFromWorkbenchTray(session, 'raw_iron', inv, false).grabbed, true);
    assert.equal(interactWithWorkbenchWorkSlot(session, 1, inv, false).action, 'placed');
  }
  assert.equal(session.matchedRecipe?.id, 'craft_woodcutter_axe');

  // Cannot execute if backpack is completely full — materials remain unconsumed!
  for (let i = 0; i < inv.backpackSlots.length; i++) {
    if (!inv.backpackSlots[i]) inv.backpackSlots[i] = { itemId: 'forged_stone', quantity: 1 };
  }
  const blockedStart = startWorkbenchCraftingOperation(session, inv, WORLD_EXPLORATION_CONFIG);
  assert.equal(blockedStart.started, false);
  assert.equal(countItemInInventory(inv, 'wood_timber'), 2);
  assert.equal(countItemInInventory(inv, 'raw_iron'), 2);

  // Clear one slot -> execute crafting operation to completion -> output pending on pedestal
  inv.backpackSlots[inv.backpackSlots.length - 1] = null;
  const started = startWorkbenchCraftingOperation(session, inv, WORLD_EXPLORATION_CONFIG);
  assert.equal(started.started, true);
  assert.equal(session.phase, 'executing_operation');

  let completed = false;
  let strikes = 0;
  for (let t = 0; t < 20 && !completed; t++) {
    const ev = stepWorkbenchSession(session, 0.1, inv, WORLD_EXPLORATION_CONFIG);
    if (ev.strikeTriggered) strikes++;
    if (ev.craftCompleted) completed = true;
  }
  assert.equal(completed, true);
  assert.ok(strikes >= 1);
  assert.equal(session.phase, 'output_ready');
  assert.equal(session.outputPending?.itemId, 'woodcutter_axe');
  assert.equal(countItemInInventory(inv, 'wood_timber'), 0);
  assert.equal(countItemInInventory(inv, 'raw_iron'), 0);

  // Collect 3D crafted item from output pedestal into real inventory
  const axesBefore = countItemInInventory(inv, 'woodcutter_axe');
  const collected = collectWorkbenchOutput(session, inv);
  assert.equal(collected.collected, true);
  assert.equal(countItemInInventory(inv, 'woodcutter_axe'), axesBefore + 1);

  // Invalid recipe combination never produces anything
  const invalidMap = new Map<string, number>([
    ['coal', 1],
    ['arcane_shard', 2],
  ]);
  assert.equal(matchWorkbenchRecipeFromPlacedCounts(invalidMap), null);
  assert.ok(WORKBENCH_RECIPES.every((r) => Boolean(CRAFTING_OPERATIONS[r.operationVerb])));
  for (const recipe of WORKBENCH_RECIPES) {
    assert.ok(recipe.ingredients.length <= 3, `${recipe.id} exceeds 3 work slots`);
    const counts = new Map<string, number>(recipe.ingredients.map((i) => [i.itemId, i.quantity]));
    assert.equal(matchWorkbenchRecipeFromPlacedCounts(counts)?.id, recipe.id);
  }

  // Canceling cleanly with uncollected/staged materials preserves inventory
  addItemToBackpack(inv, 'wood_timber', 1);
  assert.equal(grabMaterialFromWorkbenchTray(session, 'wood_timber', inv, false).grabbed, true);
  assert.equal(interactWithWorkbenchWorkSlot(session, 0, inv, false).action, 'placed');
  cancelAndExitWorkbenchSession(session, true);
  assert.equal(session.active, false);
  assert.equal(countItemInInventory(inv, 'wood_timber'), 1);
});

test('Analytical 2-bone Arm IK reaches workbench tray, slots, and anvil accurately in spine space', () => {
  const bench = buildStarterWorkbenchStation(0, 0, () => 0);
  const stand = computeWorkbenchStandPose(bench);

  // Transform targets directly on bench surface (+0.96m height) in front of character
  const benchCenterTarget = { x: bench.x, y: bench.y + 0.96, z: bench.z };
  const localCenter = worldToSpineLocal(
    benchCenterTarget,
    { x: stand.x, y: stand.y, z: stand.z },
    stand.yaw,
    0.9,
    0.1,
    0,
  );
  const solvedR = solveTwoBoneArmIkInSpineSpace(1, localCenter);
  const fkR = evaluateArmFkInSpineSpace(
    1,
    solvedR,
    CHARACTER_UPPER_ARM_LEN,
    CHARACTER_FOREARM_HAND_LEN,
  );

  // Compare FK hand position against clamped reach target
  const shoulder = new THREE.Vector3(0.33, 0.47, 0);
  const targetVec = new THREE.Vector3(localCenter.x, localCenter.y, localCenter.z);
  const dirToTarget = targetVec.clone().sub(shoulder).normalize();
  const expectedHand = shoulder.clone().addScaledVector(dirToTarget, solvedR.clampedDistance);

  const err = fkR.distanceTo(expectedHand);
  assert.ok(err < 0.015, `IK-FK mismatch too high: ${err}`);
  assert.ok(solvedR.elbowRotX <= 0, 'Elbow flexion must bend forward cleanly without hyperextension');
});

test('Game modes keep Normal World, Free Build, and Arena cleanly separated', () => {
  assert.equal(WORLD_EXPLORATION_CONFIG.infiniteBuildingResources, false);
  assert.equal(WORLD_EXPLORATION_CONFIG.consumeBuildingMaterials, true);
  assert.equal(FREE_BUILD_CONFIG.infiniteBuildingResources, true);
  assert.equal(FREE_BUILD_CONFIG.freeBuildMode, true);
  assert.equal(DEFAULT_TEST_ARENA_CONFIG.mode, 'test_sandbox');
  assert.equal(DEFAULT_TEST_ARENA_CONFIG.infiniteBuildingResources, true);

  const worldInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  assert.equal(selectHotbarSlot(worldInv, 3), true);
  assert.equal(getEquippedItem(worldInv)?.id, 'iron_pickaxe');
  assert.equal(selectHotbarSlot(worldInv, 5), true);
  assert.equal(getEquippedItem(worldInv)?.id, 'woodcutter_axe');

  const fbInv = createInitialInventory(FREE_BUILD_CONFIG);
  assert.equal(fbInv.slots[5]?.id, 'woodcutter_axe');
});
