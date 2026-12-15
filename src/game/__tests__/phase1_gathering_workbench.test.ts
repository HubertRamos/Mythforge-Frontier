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
  matchWorkbenchRecipeFromGrid,
  matchWorkbenchRecipeFromPlacedCounts,
  WORKBENCH_RECIPES,
  WorkbenchRecipeDef,
} from '../crafting/craftingOperations';
import {
  buildStarterWorkbenchStation,
  cancelAndExitWorkbenchSession,
  clearWorkbenchGridSlots,
  collectWorkbenchOutput,
  computeWorkbenchStandPose,
  createInitialWorkbenchSession,
  enterWorkbenchSession,
  interactWithWorkbenchWorkSlot,
  returnGrabbedMaterialToInventory,
  returnMaterialFromWorkbenchSlot,
  startWorkbenchCraftingOperation,
  stepWorkbenchSession,
  withdrawMaterialFromHotbarSlot,
  WORKBENCH_WORK_SLOT_COUNT,
} from '../crafting/workbenchSession';
import {
  addItemToBackpack,
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_SLOT_INDEX,
  countItemInInventory,
  createInitialInventory,
  getEquippedItem,
  HOTBAR_SLOT_COUNT,
  moveOrSwapInventorySlots,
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
  for (let i = 0; i < 6; i++) {
    assert.equal(inv.slots[i], null);
  }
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

  // Give exact materials for woodcutter_axe (2 wood_timber + 2 raw_iron) and move them to hotbar slots 2 and 3
  for (let i = 0; i < inv.backpackSlots.length; i++) inv.backpackSlots[i] = null;
  addItemToBackpack(inv, 'wood_timber', 2);
  addItemToBackpack(inv, 'iron_ingot', 2);
  assert.equal(
    moveOrSwapInventorySlots(inv, { area: 'backpack', index: 0 }, { area: 'hotbar', index: 2 }).moved,
    true,
  );
  assert.equal(
    moveOrSwapInventorySlots(inv, { area: 'backpack', index: 1 }, { area: 'hotbar', index: 3 }).moved,
    true,
  );

  // Equip a sword in slot 0 and verify 7-slot hotbar preserves weapon + material stacks
  inv.backpackSlots[2] = { itemId: 'ironbrand_sword', quantity: 1 };
  assert.equal(
    moveOrSwapInventorySlots(inv, { area: 'backpack', index: 2 }, { area: 'hotbar', index: 0 }).moved,
    true,
  );
  assert.equal(inv.slots[0]?.id, 'ironbrand_sword');
  assert.equal(inv.slots[2]?.id, 'wood_timber');
  assert.equal(inv.slots[2]?.kind, 'material');
  assert.equal(inv.hotbarStacks[2]?.quantity, 2);
  assert.equal(inv.slots[3]?.id, 'iron_ingot');
  assert.equal(inv.hotbarStacks[3]?.quantity, 2);
  assert.equal(inv.slots[BUILDING_BENCH_SLOT_INDEX]?.id, 'building_bench');

  const session = createInitialWorkbenchSession();
  enterWorkbenchSession(session, bench);
  assert.equal(session.active, true);
  assert.equal(WORKBENCH_WORK_SLOT_COUNT, 9);
  assert.equal(session.workSlots.length, 9);

  // Reject withdrawing non-material slots (sword, empty slot, building_bench slot 7)
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 0, false).grabbed, false);
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 4, false).grabbed, false);
  assert.equal(
    withdrawMaterialFromHotbarSlot(session, inv, BUILDING_BENCH_SLOT_INDEX, false).grabbed,
    false,
  );

  // Withdrawing 1 unit decrements hotbar stack 1-for-1 (zero duplication) and holds item in hand
  const firstGrab = withdrawMaterialFromHotbarSlot(session, inv, 2, false);
  assert.equal(firstGrab.grabbed, true);
  assert.equal(session.grabbedItemId, 'wood_timber');
  assert.equal(inv.hotbarStacks[2]?.quantity, 1);

  // Right-clicking held item returns it cleanly back to original hotbar slot 2
  assert.equal(returnGrabbedMaterialToInventory(session, inv, false), true);
  assert.equal(session.grabbedItemId, null);
  assert.equal(inv.hotbarStacks[2]?.quantity, 2);

  // Place arbitrary mismatched 3x3 positions (0,1 = raw_iron; 7,8 = wood_timber) -> MUST NOT match
  for (const [slotIdx, hbIdx] of [
    [0, 3],
    [1, 3],
    [7, 2],
    [8, 2],
  ] as const) {
    assert.equal(withdrawMaterialFromHotbarSlot(session, inv, hbIdx, false).grabbed, true);
    assert.equal(interactWithWorkbenchWorkSlot(session, slotIdx, inv, false).action, 'placed');
  }
  assert.equal(session.matchedRecipe, null);
  assert.equal(inv.hotbarStacks[2], null);
  assert.equal(inv.hotbarStacks[3], null);

  const getHb = (idx: number) => inv.hotbarStacks[idx];
  // Right-click return + clear grid restores all staged pieces back into original hotbar slots!
  assert.equal(returnMaterialFromWorkbenchSlot(session, 8, inv, false).changed, true);
  assert.equal(getHb(2)?.itemId, 'wood_timber');
  assert.equal(getHb(2)?.quantity, 1);
  clearWorkbenchGridSlots(session, inv, false);
  assert.equal(session.workSlots.every((s) => s === null), true);
  assert.equal(getHb(2)?.quantity, 2);
  assert.equal(getHb(3)?.itemId, 'iron_ingot');
  assert.equal(getHb(3)?.quantity, 2);

  // Place craft_woodcutter_axe in shifted 3x3 sub-region (1,2 = raw_iron; 4,7 = wood_timber) -> matches!
  for (const [slotIdx, hbIdx] of [
    [1, 3],
    [2, 3],
    [4, 2],
    [7, 2],
  ] as const) {
    assert.equal(withdrawMaterialFromHotbarSlot(session, inv, hbIdx, false).grabbed, true);
    assert.equal(interactWithWorkbenchWorkSlot(session, slotIdx, inv, false).action, 'placed');
  }
  const getMatchedRecipe = (): WorkbenchRecipeDef | null => session.matchedRecipe;
  assert.equal(getMatchedRecipe()?.id, 'craft_woodcutter_axe');
  assert.equal(countItemInInventory(inv, 'wood_timber'), 0);
  assert.equal(countItemInInventory(inv, 'iron_ingot'), 0);

  // Repositioning one piece out & back in 3x3 grid updates recipe live without losing items or source slot
  const picked = interactWithWorkbenchWorkSlot(session, 7, inv, false);
  assert.equal(picked.action, 'picked');
  assert.equal(session.grabbedItemId, 'wood_timber');
  assert.equal(session.grabbedSourceHotbarIndex, 2);
  assert.equal(getMatchedRecipe(), null);
  assert.equal(interactWithWorkbenchWorkSlot(session, 7, inv, false).action, 'placed');
  assert.equal(getMatchedRecipe()?.id, 'craft_woodcutter_axe');

  // Cannot execute if backpack is completely full — staged materials stay intact!
  for (let i = 0; i < inv.backpackSlots.length; i++) {
    if (!inv.backpackSlots[i]) inv.backpackSlots[i] = { itemId: 'forged_stone', quantity: 1 };
  }
  const blockedStart = startWorkbenchCraftingOperation(session, inv, WORLD_EXPLORATION_CONFIG);
  assert.equal(blockedStart.started, false);
  assert.equal(session.workSlots[1]?.itemId, 'iron_ingot');
  assert.equal(session.workSlots[4]?.itemId, 'wood_timber');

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
  assert.equal(countItemInInventory(inv, 'iron_ingot'), 0);

  // Collect 3D crafted item from output pedestal into real inventory
  const axesBefore = countItemInInventory(inv, 'woodcutter_axe');
  const collected = collectWorkbenchOutput(session, inv);
  assert.equal(collected.collected, true);
  assert.equal(countItemInInventory(inv, 'woodcutter_axe'), axesBefore + 1);

  // Every recipe defines a valid 3x3 spatial pattern matching its ingredients
  const invalidMap = new Map<string, number>([
    ['coal', 1],
    ['arcane_shard', 2],
  ]);
  assert.equal(matchWorkbenchRecipeFromPlacedCounts(invalidMap), null);
  assert.ok(WORKBENCH_RECIPES.every((r) => Boolean(CRAFTING_OPERATIONS[r.operationVerb])));
  for (const recipe of WORKBENCH_RECIPES) {
    const totalUnits = recipe.ingredients.reduce((sum, ing) => sum + ing.quantity, 0);
    assert.ok(totalUnits <= 9, `${recipe.id} exceeds 9 3x3 cells`);
    const gridSlots = recipe.pattern3x3.map((itemId) =>
      itemId ? { itemId, quantity: 1 } : null,
    );
    assert.equal(
      matchWorkbenchRecipeFromGrid(gridSlots, recipe.stationType)?.id,
      recipe.id,
      `3x3 pattern mismatch on ${recipe.id}`,
    );
  }

  // Canceling cleanly with unconsumed held/placed materials returns them to original hotbar slots (or backpack fallback)
  inv.backpackSlots.fill(null);
  addItemToBackpack(inv, 'wood_timber', 2);
  const timberIdx = inv.backpackSlots.findIndex((s) => s?.itemId === 'wood_timber');
  assert.ok(timberIdx >= 0);
  assert.equal(
    moveOrSwapInventorySlots(inv, { area: 'backpack', index: timberIdx }, { area: 'hotbar', index: 2 }).moved,
    true,
  );
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 2, false).grabbed, true);
  assert.equal(interactWithWorkbenchWorkSlot(session, 0, inv, false).action, 'placed');
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 2, false).grabbed, true);
  assert.equal(inv.hotbarStacks[2], null);
  const returnedOnExit = cancelAndExitWorkbenchSession(session, true, inv, false);
  assert.equal(returnedOnExit, true);
  assert.equal(session.active, false);
  assert.equal(getHb(2)?.itemId, 'wood_timber');
  assert.equal(getHb(2)?.quantity, 2);
  assert.equal(countItemInInventory(inv, 'wood_timber'), 2);

  // Backpack fallback if original hotbar slot was later filled before returning
  enterWorkbenchSession(session, bench);
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 2, false).grabbed, true);
  assert.equal(interactWithWorkbenchWorkSlot(session, 4, inv, false).action, 'placed');
  assert.equal(withdrawMaterialFromHotbarSlot(session, inv, 2, false).grabbed, true);
  // Occupy slot 2 with healing_draught while bench holds wood_timber
  addItemToBackpack(inv, 'healing_draught', 1);
  const potionIdx = inv.backpackSlots.findIndex((s) => s?.itemId === 'healing_draught');
  assert.ok(potionIdx >= 0);
  assert.equal(
    moveOrSwapInventorySlots(
      inv,
      { area: 'backpack', index: potionIdx },
      { area: 'hotbar', index: 2 },
    ).moved,
    true,
  );
  cancelAndExitWorkbenchSession(session, true, inv, false);
  assert.equal(getHb(2)?.itemId, 'healing_draught');
  assert.equal(countItemInInventory(inv, 'wood_timber'), 2);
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
  assert.equal(selectHotbarSlot(worldInv, 1), true);
  assert.equal(getEquippedItem(worldInv), null);
  assert.equal(selectHotbarSlot(worldInv, 5), true);
  assert.equal(getEquippedItem(worldInv), null);

  const fbInv = createInitialInventory(FREE_BUILD_CONFIG);
  assert.equal(fbInv.slots[5]?.id, 'woodcutter_axe');
});
