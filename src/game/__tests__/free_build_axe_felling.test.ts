import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  FREE_BUILD_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import { ObstacleShape } from '../core/types';
import {
  createInitialInventory,
  getEquippedItem,
  HOTBAR_SLOT_COUNT,
  isTerraformingToolEquipped,
  selectHotbarSlot,
  VISIBLE_HOTBAR_SLOT_COUNT,
} from '../equipment/equipmentSystem';
import {
  getTreeFellingMaxHealth,
  raycastTreeRecords,
  TreeDamageTracker,
  WOODCUTTER_AXE_SPEC,
} from '../terrain/treeFellingSystem';
import {
  collectVegetationObstaclesFromRecords,
  VegetationInstanceRecord,
  VegetationModificationStore,
} from '../world/vegetationPlacement';

function makeVegRecord(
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
    slope: 0.05,
    growthStage: 1,
    chunkX: Math.floor(x / 16),
    chunkZ: Math.floor(z / 16),
  };
}

test('Free Build inventory places woodcutter_axe in the 7-slot hotbar without replacing pickaxe', () => {
  assert.equal(VISIBLE_HOTBAR_SLOT_COUNT, 7);

  const fbInv = createInitialInventory(FREE_BUILD_CONFIG);
  assert.equal(fbInv.hotbarStacks.length, HOTBAR_SLOT_COUNT);
  assert.equal(fbInv.slots[3]?.id, 'iron_pickaxe');
  assert.equal(fbInv.slots[5]?.id, 'woodcutter_axe');
  assert.equal(fbInv.slots[6]?.id, 'building_bench');
  assert.equal(fbInv.backpackSlots[19]?.itemId, 'blasting_charge');

  assert.equal(selectHotbarSlot(fbInv, 5), true);
  const equipped = getEquippedItem(fbInv);
  assert.equal(equipped?.id, 'woodcutter_axe');
  assert.equal(equipped?.kind, 'axe');
  assert.equal(isTerraformingToolEquipped(fbInv), true);

  // Pickaxe remains selectable and distinct in slot 4 (index 3)
  assert.equal(selectHotbarSlot(fbInv, 3), true);
  assert.equal(getEquippedItem(fbInv)?.id, 'iron_pickaxe');
  assert.equal(getEquippedItem(fbInv)?.kind, 'pickaxe');

  // Normal World exploration places pickaxe in slot 2 (index 1) and keeps axe in slot 6 (index 5)
  const exploreInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  assert.equal(exploreInv.slots[0]?.id, 'ironbrand_sword');
  assert.equal(exploreInv.slots[1]?.id, 'iron_pickaxe');
  assert.equal(exploreInv.slots[5]?.id, 'woodcutter_axe');
  assert.equal(exploreInv.slots[6]?.id, 'building_bench');

  const arenaInv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(arenaInv.slots[5], null);
});

test('raycastTreeRecords strictly targets standing trees and ignores shrubs, boulders, neighbors, and removed trees', () => {
  const modStore = new VegetationModificationStore();
  const shrubInFront = makeVegRecord('0,0:surface:1,1', 'shrub_berry', 'understory', 0, 10, -3.5, 1.0);
  const boulderInFront = makeVegRecord('0,0:surface:1,2', 'boulder_mossy', 'prop', 0, 10, -4.0, 1.0);
  const targetTree = makeVegRecord('0,0:canopy:2,2', 'oak_ancient', 'tree', 0, 10, -6.0, 1.0);
  const neighborTree = makeVegRecord('0,0:canopy:3,2', 'pine_tall', 'tree', 4.5, 10, -6.2, 1.0);

  const records = [shrubInFront, boulderInFront, targetTree, neighborTree];

  // Aim horizontally at targetTree trunk center (y = 11.2, z = -6.0)
  const hit = raycastTreeRecords(
    0,
    11.2,
    -1.0,
    0,
    0,
    -1,
    15,
    records,
    true,
    (id) => modStore.isRemoved(id),
  );
  assert.ok(hit, 'expected raycast to hit targetTree');
  assert.equal(hit.record.id, targetTree.id);
  assert.equal(hit.hitZone, 'trunk');

  // Remove targetTree in modStore: same ray no longer hits targetTree or neighborTree
  modStore.markRemoved(targetTree.id);
  const hitAfter = raycastTreeRecords(
    0,
    11.2,
    -1.0,
    0,
    0,
    -1,
    15,
    records,
    true,
    (id) => modStore.isRemoved(id),
  );
  assert.equal(hitAfter, null);
});

test('TreeDamageTracker supports progressive multi-hit felling and single-tree collision/persistence clearing', () => {
  const tracker = new TreeDamageTracker();
  const modStore = new VegetationModificationStore();

  const treeA = makeVegRecord('1,1:canopy:5,5', 'pine_tall', 'tree', 18, 12, 22, 1.1);
  const treeB = makeVegRecord('1,1:canopy:6,5', 'oak_ancient', 'tree', 23, 12, 22, 1.0);
  const records = [treeA, treeB];

  // Before chopping, both trees emit solid trunk obstacles
  const obsBefore: ObstacleShape[] = [];
  collectVegetationObstaclesFromRecords(records, 20, 22, 12, 12, 1.8, false, true, obsBefore, modStore);
  assert.equal(obsBefore.length, 2);

  const maxHp = getTreeFellingMaxHealth(treeA);
  assert.ok(maxHp > WOODCUTTER_AXE_SPEC.power, 'pine_tall should require multiple axe hits');

  let felled = false;
  let hits = 0;
  while (!felled && hits < 12) {
    const res = tracker.applyHit(treeA.id, maxHp, WOODCUTTER_AXE_SPEC.power);
    hits++;
    felled = res.felled;
    if (!felled) {
      assert.ok(res.damageRatio > 0 && res.damageRatio < 1);
    }
  }
  assert.equal(felled, true);
  assert.ok(hits >= 2 && hits <= 6, `expected 2-6 hits, got ${hits}`);
  assert.equal(tracker.getDamageRatio(treeB.id), 0);

  // Removing treeA marks only treeA in modStore and clears only treeA's trunk obstacle
  modStore.markRemoved(treeA.id);
  const obsAfter: ObstacleShape[] = [];
  collectVegetationObstaclesFromRecords(records, 20, 22, 12, 12, 1.8, false, true, obsAfter, modStore);
  assert.equal(obsAfter.length, 1);
  assert.ok(Math.abs(obsAfter[0].x - treeB.x) < 0.01);

  // Export & re-import persistence keeps treeA removed while preserving treeB
  const savedIds = modStore.exportRemovedIds();
  assert.deepEqual(savedIds, [treeA.id]);

  const reloadedStore = new VegetationModificationStore();
  reloadedStore.importRemovedIds(savedIds);
  assert.equal(reloadedStore.isRemoved(treeA.id), true);
  assert.equal(reloadedStore.isRemoved(treeB.id), false);
});
