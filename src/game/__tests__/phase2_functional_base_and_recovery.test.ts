import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_PIECE_LIST,
  BUILDING_PIECES,
  CRAFTING_STATION_PIECE_IDS,
  getBuildingPieceMaterialCost,
  getCraftingStationTypeForPiece,
  isBedPiece,
  isChestPiece,
} from '../building/buildingCatalog';
import { BuildingManager, BuildingManagerSyncContext } from '../building/buildingManager';
import { BuildingRayHit } from '../building/buildingRaycast';
import { selectContextualInteractable } from '../core/contextualInteraction';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import {
  CRAFTING_STATION_REGISTRY,
  CraftingStationType,
} from '../crafting/craftingStations';
import { buildStarterCampStations } from '../crafting/workbenchSession';
import {
  addItemToBackpack,
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  countItemInInventory,
  createInitialInventory,
  EquipmentInventoryState,
  setInventorySlotDirect,
} from '../equipment/equipmentSystem';
import { ITEM_REGISTRY } from '../inventory/itemRegistry';
import {
  CAMPFIRE_FUEL_SECONDS,
  CampfireStore,
  COOKING_FUEL_COST_SECONDS,
  DEFAULT_STARTER_CAMPFIRE_EMBERS_SEC,
} from '../world/campfireSystem';
import {
  DeathBackpackStore,
  resolveSafeDeathBackpackPosition,
} from '../world/deathBackpack';
import { OpenWorldBuildingStore } from '../world/worldBuildingPersistence';
import { CHEST_SLOT_COUNT, OpenWorldChestStore } from '../world/worldChestPersistence';
import { SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  loadWorldPlayerState,
  SavedRespawnAnchor,
  saveWorldPlayerStateWithResult,
  WorldPlayerStorageAdapter,
} from '../world/worldPlayerPersistence';
import { resolveOpenWorldRespawnPose } from '../world/worldRespawn';

function createMemoryStorage(): WorldPlayerStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createEmptyTestInventory(): EquipmentInventoryState {
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < 6; i++) {
    setInventorySlotDirect(inv, { area: 'hotbar', index: i }, null);
  }
  for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
    setInventorySlotDirect(inv, { area: 'backpack', index: i }, null);
  }
  for (const key of ['head', 'chest', 'gloves', 'legs', 'boots', 'mainHand', 'offHand', 'accessory1', 'accessory2'] as const) {
    setInventorySlotDirect(inv, { area: 'equipment', slotKey: key }, null);
  }
  return inv;
}

function makeHit(
  x: number,
  y: number,
  z: number,
  distanceToPlayer: number,
  hitBuildingId: string | null = null,
): BuildingRayHit {
  return {
    point: { x, y, z },
    normal: { x: 0, y: 1, z: 0 },
    distanceToPlayer,
    hitBuildingId,
    hitTerrain: hitBuildingId === null,
  };
}

function makeBuildSyncContext(playerPos = { x: 0, y: 0, z: 10 }): BuildingManagerSyncContext {
  return {
    playerPos,
    playerRadius: 0.55,
    enemyPos: { x: 999, y: 0, z: 999 },
    enemyRadius: 0.72,
    cameraYaw: 0,
    obstacles: [],
    bounds: { radius: 400 },
    zones: [],
  };
}

test('1. DeathBackpackModal transactional entry-take & full/partial recovery never lose or duplicate items across reloads', () => {
  const storage = createMemoryStorage();
  const seed = 'phase2-pack-seed';
  const store = new DeathBackpackStore(seed, storage);

  const deadInv = createEmptyTestInventory();
  setInventorySlotDirect(deadInv, { area: 'hotbar', index: 0 }, {
    itemId: 'ironbrand_sword',
    quantity: 1,
    durability: 77,
    maxDurability: 120,
  });
  setInventorySlotDirect(deadInv, { area: 'backpack', index: 0 }, {
    itemId: 'wood_timber',
    quantity: 12,
  });
  setInventorySlotDirect(deadInv, { area: 'backpack', index: 1 }, {
    itemId: 'forged_stone',
    quantity: 10,
  });
  setInventorySlotDirect(deadInv, { area: 'equipment', slotKey: 'head' }, {
    itemId: 'iron_helm',
    quantity: 1,
    durability: 92,
    maxDurability: 110,
  });

  const safePos = resolveSafeDeathBackpackPosition(
    { x: 18.4, y: 4.5, z: -22.2 },
    () => 4.2,
    () => ({ hasWater: true, surfaceY: SEA_LEVEL, bedY: SEA_LEVEL - 3.5 }),
  );
  assert.equal(safePos.floatingOnWater, true);

  const created = store.createFromPlayerDeath(deadInv, safePos);
  assert.equal(created.created, true);
  assert.ok(created.pack);
  assert.equal(deadInv.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId, BUILDING_BENCH_ITEM.id);
  assert.equal(deadInv.backpackSlots[0], null);

  // Contextual selection must expose death_backpack with [F] prompt
  const ctx = selectContextualInteractable({
    playerPos: { x: safePos.x, y: safePos.y, z: safePos.z + 1.2 },
    playerYaw: Math.PI,
    aimRayOrigin: { x: safePos.x, y: safePos.y + 1.4, z: safePos.z + 1.2 },
    aimRayDir: { x: 0, y: -0.45, z: -0.89 },
    structures: [],
    waystone: null,
    deathBackpacks: [
      {
        id: created.pack.id,
        x: created.pack.x,
        y: created.pack.y,
        z: created.pack.z,
        itemCount: created.pack.items.reduce((a, b) => a + b.quantity, 0),
      },
    ],
    terrainZones: [],
    blocked: false,
  });
  assert.ok(ctx);
  assert.equal(ctx.kind, 'death_backpack');
  assert.equal(ctx.triggerKeyLabel, '[F]');

  // Reload from storage to confirm persistence
  const reloadedStore = new DeathBackpackStore(seed, storage);
  const packReloaded = reloadedStore.getPackById(created.pack.id);
  assert.ok(packReloaded);
  assert.equal(packReloaded.floatingOnWater, true);
  assert.equal(packReloaded.items.length, 4);

  // Fill player's backpack completely except 1 slot, take just 1 entry ("Pegar"), then try "Recuperar Tudo"
  const recoveryInv = createEmptyTestInventory();
  for (let i = 0; i < BACKPACK_SLOT_COUNT - 1; i++) {
    setInventorySlotDirect(recoveryInv, { area: 'backpack', index: i }, {
      itemId: 'medicinal_herb',
      quantity: 1,
    });
  }
  // Fill hotbar 0..5 so only backpack[BACKPACK_SLOT_COUNT - 1] & head equipment slot are available
  for (let h = 0; h < 6; h++) {
    setInventorySlotDirect(recoveryInv, { area: 'hotbar', index: h }, {
      itemId: 'medicinal_herb',
      quantity: 1,
    });
  }

  // Entry 1 is wood_timber x12 -> fits into the 1 free backpack slot
  const takeTimber = reloadedStore.recoverEntryFromPack(
    created.pack.id,
    1,
    recoveryInv,
  );
  assert.equal(takeTimber.recoveredAny, true);
  assert.equal(takeTimber.recoveredItemUnits, 12);
  assert.equal(takeTimber.emptied, false);
  assert.equal(countItemInInventory(recoveryInv, 'wood_timber'), 12);

  // Now backpack and hotbar are full; Recuperar Tudo should still re-equip iron_helm into head slot,
  // while leaving ironbrand_sword and forged_stone intact in the pack!
  const recoverPartial = reloadedStore.recoverPackIntoInventory(created.pack.id, recoveryInv);
  assert.equal(recoverPartial.recoveredAny, true);
  assert.equal(recoverPartial.partialBecauseFull, true);
  assert.equal(recoverPartial.emptied, false);
  assert.equal(recoveryInv.equipmentSlots.head?.itemId, 'iron_helm');
  assert.equal(recoveryInv.equipmentSlots.head?.durability, 92);

  // Reload again and verify remaining items stayed saved
  const reloadedStore2 = new DeathBackpackStore(seed, storage);
  const remainingPack = reloadedStore2.getPackById(created.pack.id);
  assert.ok(remainingPack);
  assert.equal(remainingPack.items.length, 2);

  // Free 2 slots and finish recovering all remaining items cleanly
  setInventorySlotDirect(recoveryInv, { area: 'backpack', index: 0 }, null);
  setInventorySlotDirect(recoveryInv, { area: 'backpack', index: 1 }, null);
  const recoverFinish = reloadedStore2.recoverPackIntoInventory(created.pack.id, recoveryInv);
  assert.equal(recoverFinish.recoveredAny, true);
  assert.equal(recoverFinish.emptied, true);
  assert.equal(reloadedStore2.getPacks().length, 0);
  assert.equal(countItemInInventory(recoveryInv, 'forged_stone'), 10);
  assert.equal(countItemInInventory(recoveryInv, 'ironbrand_sword'), 1);
  // Confirm zero duplication of ironbrand_sword durability
  const recoveredSword = recoveryInv.backpackSlots.find((s) => s?.itemId === 'ironbrand_sword');
  assert.equal(recoveredSword?.durability, 77);
});

test('2. Storage chests provide 20 independent persistent slots, safe moves/splits/quick-transfer, and item rescue on dismantle', () => {
  const storage = createMemoryStorage();
  const seed = 'phase2-chest-seed';
  const chests = new OpenWorldChestStore(seed, storage);
  const inv = createEmptyTestInventory();

  setInventorySlotDirect(inv, { area: 'backpack', index: 0 }, {
    itemId: 'wood_timber',
    quantity: 14,
  });
  setInventorySlotDirect(inv, { area: 'hotbar', index: 2 }, {
    itemId: 'raw_copper',
    quantity: 8,
  });

  const c1 = chests.ensureChest('chest_1', { x: 4, y: 0, z: 4 }, 0);
  const c2 = chests.ensureChest('chest_2', { x: 8, y: 0, z: 4 }, 0);
  assert.equal(c1.slots.length, CHEST_SLOT_COUNT);
  assert.equal(c2.slots.length, CHEST_SLOT_COUNT);

  // Cannot transfer Slot 7 building_bench into chest
  const benchMove = chests.moveOrSwapSlot(
    'chest_1',
    { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
    { area: 'chest', index: 0 },
    inv,
  );
  assert.equal(benchMove.moved, false);

  // Quick transfer wood_timber from backpack -> chest_1
  const qt1 = chests.quickTransfer('chest_1', { area: 'backpack', index: 0 }, inv);
  assert.equal(qt1.transferred, true);
  assert.equal(inv.backpackSlots[0], null);
  assert.equal(chests.getChest('chest_1')?.slots[0]?.itemId, 'wood_timber');
  assert.equal(chests.getChest('chest_1')?.slots[0]?.quantity, 14);

  // Split stack inside chest_1
  const sp = chests.splitStack('chest_1', { area: 'chest', index: 0 }, undefined, inv);
  assert.equal(sp.split, true);
  assert.equal(chests.getChest('chest_1')?.slots[0]?.quantity, 7);
  assert.equal(chests.getChest('chest_1')?.slots[1]?.quantity, 7);

  // Move raw_copper into chest_2 (independent inventory)
  const mv2 = chests.moveOrSwapSlot(
    'chest_2',
    { area: 'hotbar', index: 2 },
    { area: 'chest', index: 5 },
    inv,
  );
  assert.equal(mv2.moved, true);
  assert.equal(chests.getChest('chest_1')?.slots[5], null);
  assert.equal(chests.getChest('chest_2')?.slots[5]?.itemId, 'raw_copper');

  // Reload from storage & verify seed isolation
  const chestsReloaded = new OpenWorldChestStore(seed, storage);
  assert.equal(chestsReloaded.getChest('chest_1')?.slots[0]?.quantity, 7);
  assert.equal(chestsReloaded.getChest('chest_1')?.slots[1]?.quantity, 7);
  assert.equal(chestsReloaded.getChest('chest_2')?.slots[5]?.quantity, 8);
  const otherSeedChests = new OpenWorldChestStore('other-seed', storage);
  assert.equal(otherSeedChests.getAll().length, 0);

  // Dismantle rescue extracts stored stacks safely
  const extracted = chestsReloaded.removeChestAndExtractItems('chest_1');
  assert.equal(extracted.length, 2);
  assert.equal(chestsReloaded.getChest('chest_1'), null);
  for (const st of extracted) {
    addItemToBackpack(inv, st.itemId, st.quantity);
  }
  assert.equal(countItemInInventory(inv, 'wood_timber'), 14);
});

test('3. All 7 buildable crafting stations exist, build on ground/foundations, persist, and preserve starter camp stations', () => {
  assert.equal(CRAFTING_STATION_PIECE_IDS.length, 7);
  const mappedTypes = new Set(
    CRAFTING_STATION_PIECE_IDS.map((pid) => getCraftingStationTypeForPiece(pid)),
  );
  for (const stType of Object.keys(CRAFTING_STATION_REGISTRY) as CraftingStationType[]) {
    assert.ok(mappedTypes.has(stType), `missing buildable piece for station type ${stType}`);
  }

  const storage = createMemoryStorage();
  const seed = 'phase2-stations-seed';
  const buildingStore = new OpenWorldBuildingStore(seed, storage);

  const mgr = new BuildingManager({
    ...WORLD_EXPLORATION_CONFIG,
    infiniteBuildingResources: true,
  });
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 10 });

  // Place a foundation and place stations on ground + top_center of foundation
  mgr.selectPieceFromCatalog('foundation');
  mgr.updateAimAndPreview(makeHit(0, 0, 4, 6, null), ctx);
  const fnd = mgr.confirmPlacement(ctx);
  assert.equal(fnd.placed, true);

  for (let i = 0; i < CRAFTING_STATION_PIECE_IDS.length; i++) {
    const pid = CRAFTING_STATION_PIECE_IDS[i];
    mgr.selectPieceFromCatalog(pid);
    if (i === 0) {
      mgr.updateAimAndPreview(makeHit(0, 0.65, 4, 6, fnd.instance!.id), ctx);
    } else {
      const px = -7.5 + (i - 1) * 3;
      const pz = 14;
      const dist = Math.hypot(px - ctx.playerPos.x, pz - ctx.playerPos.z);
      mgr.updateAimAndPreview(makeHit(px, 0, pz, dist, null), ctx);
    }
    const res = mgr.confirmPlacement(ctx);
    assert.equal(res.placed, true, `failed to place ${pid}: ${res.reason}`);
    buildingStore.upsertPiece(res.instance!, false);
  }
  buildingStore.upsertPiece(fnd.instance!, false);
  assert.equal(buildingStore.save().ok, true);

  // Reload and confirm all 7 stations + foundation survive
  const reloadedBuildingStore = new OpenWorldBuildingStore(seed, storage);
  const loaded = reloadedBuildingStore.getAll();
  assert.equal(loaded.length, 8);
  for (const pid of CRAFTING_STATION_PIECE_IDS) {
    assert.ok(loaded.some((p) => p.pieceId === pid), `reloaded buildings missing ${pid}`);
  }

  // Starter camp stations remain intact
  const starterStations = buildStarterCampStations(10, 10, () => 2.0);
  assert.equal(starterStations.length, 7);
  assert.ok(starterStations.some((s) => s.stationType === 'workbench_3x3'));
  assert.ok(starterStations.some((s) => s.stationType === 'campfire'));
  assert.ok(starterStations.some((s) => s.stationType === 'forge_hearth'));
});

test('4. Bed respawn binds, persists across reload, respawns on elevated/pier foundations, and falls back when dismantled', () => {
  const storage = createMemoryStorage();
  const seed = 'phase2-bed-seed';
  const world = new WorldGeographicModel(seed, 'exploration');

  assert.equal(isBedPiece('bed_camp'), true);
  assert.equal(isChestPiece('chest_storage'), true);

  const mgr = new BuildingManager({
    ...WORLD_EXPLORATION_CONFIG,
    infiniteBuildingResources: true,
  });
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12 });

  mgr.selectPieceFromCatalog('bed_camp');
  mgr.updateAimAndPreview(makeHit(3.5, 0, 3.5, 9, null), ctx);
  const bedPlace = mgr.confirmPlacement(ctx);
  assert.equal(bedPlace.placed, true, `bed placement failed: ${bedPlace.reason}`);
  const bedInst = bedPlace.instance!;

  // Elevated pier bed above sea level should still be valid for respawn
  const safeLand = world.findCharacterSpawnPoint();
  const pierBedAnchor: SavedRespawnAnchor = {
    kind: 'bed',
    x: safeLand.x,
    y: SEA_LEVEL + 1.2,
    z: safeLand.z,
    yaw: bedInst.yaw,
    bedStructureId: bedInst.id,
    label: 'Cama da Base',
  };

  const inv = createEmptyTestInventory();
  const saveRes = saveWorldPlayerStateWithResult(
    seed,
    {
      x: 12,
      y: 3,
      z: 14,
      yaw: 0.4,
      cameraAzimuthDeg: 45,
      hp: 100,
      maxHp: 100,
      hotbarIndex: 0,
      inventory: {
        hotbarIndex: 0,
        hotbarStacks: inv.hotbarStacks,
        backpackSlots: inv.backpackSlots,
        equipmentSlots: inv.equipmentSlots,
      },
      respawnAnchor: pierBedAnchor,
    },
    storage,
  );
  assert.equal(saveRes.ok, true);

  const loadedPlayer = loadWorldPlayerState(seed, storage);
  assert.ok(loadedPlayer);
  assert.equal(loadedPlayer.respawnAnchor?.kind, 'bed');
  assert.equal(loadedPlayer.respawnAnchor?.bedStructureId, bedInst.id);

  // When bed exists, respawn resolves to bed
  const poseAtBed = resolveOpenWorldRespawnPose(world, {
    savedAnchor: loadedPlayer.respawnAnchor ?? null,
    validateBedAnchor: (a) => a.bedStructureId === bedInst.id,
  });
  assert.equal(poseAtBed.kind, 'bed');
  assert.ok(Math.abs(poseAtBed.x - safeLand.x) < 0.05);
  assert.ok(Math.abs(poseAtBed.z - safeLand.z) < 0.05);

  // When bed is dismantled/removed, respawn falls back cleanly to starter_camp
  const poseFallback = resolveOpenWorldRespawnPose(world, {
    savedAnchor: loadedPlayer.respawnAnchor ?? null,
    validateBedAnchor: () => false,
  });
  assert.equal(poseFallback.kind, 'starter_camp');
});

test('5. Functional campfire consumes valid fuels, ticks burn countdown, gates cooking when unlit, and persists state', () => {
  const storage = createMemoryStorage();
  const seed = 'phase2-campfire-seed';
  const campfires = new CampfireStore(seed, storage);
  const inv = createEmptyTestInventory();

  addItemToBackpack(inv, 'wood_twigs', 2);
  addItemToBackpack(inv, 'coal', 1);
  addItemToBackpack(inv, 'forged_stone', 3);

  // Starter camp campfire starts with embers; player-built starts unlit (0s)
  campfires.ensureCampfire('starter_camp_cf', DEFAULT_STARTER_CAMPFIRE_EMBERS_SEC);
  assert.equal(campfires.isLit('starter_camp_cf'), true);

  campfires.ensureCampfire('player_cf_1', 0);
  assert.equal(campfires.isLit('player_cf_1'), false);
  assert.equal(campfires.canCook('player_cf_1'), false);

  // Invalid fuel rejected
  const invalidFuel = campfires.addFuel('player_cf_1', inv, 'forged_stone', false);
  assert.equal(invalidFuel.added, false);
  assert.equal(countItemInInventory(inv, 'forged_stone'), 3);

  // Valid fuel lights campfire & consumes 1 unit
  const twigFuel = campfires.addFuel('player_cf_1', inv, 'wood_twigs', false);
  assert.equal(twigFuel.added, true);
  assert.equal(twigFuel.addedSeconds, CAMPFIRE_FUEL_SECONDS.wood_twigs);
  assert.equal(countItemInInventory(inv, 'wood_twigs'), 1);
  assert.equal(campfires.isLit('player_cf_1'), true);
  assert.equal(campfires.canCook('player_cf_1'), true);

  // Cooking deducts COOKING_FUEL_COST_SECONDS
  const cooked = campfires.consumeBurnForCooking('player_cf_1', COOKING_FUEL_COST_SECONDS);
  assert.equal(cooked, true);
  const afterCookSec = campfires.getState('player_cf_1')!.fuelSecondsRemaining;
  assert.ok(Math.abs(afterCookSec - (CAMPFIRE_FUEL_SECONDS.wood_twigs - COOKING_FUEL_COST_SECONDS)) < 0.05);

  // Reload persists remaining fuel
  const reloadedCampfires = new CampfireStore(seed, storage);
  assert.equal(reloadedCampfires.isLit('player_cf_1'), true);

  // Tick past remaining seconds extinguishes campfire
  reloadedCampfires.tick(10);
  assert.equal(reloadedCampfires.isLit('player_cf_1'), false);
  assert.equal(reloadedCampfires.canCook('player_cf_1'), false);

  // Coal relights with 60s
  const coalFuel = reloadedCampfires.addFuel('player_cf_1', inv, 'coal', false);
  assert.equal(coalFuel.added, true);
  assert.equal(coalFuel.addedSeconds, 60);
  assert.equal(reloadedCampfires.isLit('player_cf_1'), true);
});

test('6. All 120 building pieces have explicit multi-unit materialCost and exact paidMaterials refunds on dismantle without duplication', () => {
  // Every single catalog piece must declare explicit valid material costs
  assert.equal(BUILDING_PIECE_LIST.length, 120);
  for (const piece of BUILDING_PIECE_LIST) {
    const cost = getBuildingPieceMaterialCost(piece.id);
    assert.ok(cost.length >= 1, `${piece.id} must have at least 1 materialCost entry`);
    for (const c of cost) {
      assert.ok(ITEM_REGISTRY[c.itemId], `${piece.id} references unknown itemId ${c.itemId}`);
      assert.ok(Number.isInteger(c.quantity) && c.quantity >= 1);
    }
  }

  const inv = createEmptyTestInventory();
  const mgr = new BuildingManager(WORLD_EXPLORATION_CONFIG);
  mgr.setItemStockReader((itemId) => countItemInInventory(inv, itemId));
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 10 });

  // Chest costs 4x wood_timber + 1x raw_iron
  const chestCost = getBuildingPieceMaterialCost('chest_storage');
  assert.ok(chestCost.some((c) => c.itemId === 'wood_timber' && c.quantity === 4));
  assert.ok(chestCost.some((c) => c.itemId === 'raw_iron' && c.quantity === 1));

  // Only wood_timber in inventory (missing raw_iron) -> placement must be rejected!
  addItemToBackpack(inv, 'wood_timber', 4);
  mgr.selectPieceFromCatalog('chest_storage');
  mgr.updateAimAndPreview(makeHit(2, 0, 2, 8, null), ctx);
  const blocked = mgr.confirmPlacement(ctx);
  assert.equal(blocked.placed, false);

  // Add 1 raw_iron -> placement succeeds and paidMaterials stores exact cost
  addItemToBackpack(inv, 'raw_iron', 1);
  mgr.updateAimAndPreview(makeHit(2, 0, 2, 8, null), ctx);
  const placed = mgr.confirmPlacement(ctx);
  assert.equal(placed.placed, true);
  assert.ok(placed.instance?.paidMaterials);
  assert.equal(placed.instance?.paidMaterials?.length, 2);

  // Persist and reload paidMaterials via OpenWorldBuildingStore
  const storage = createMemoryStorage();
  const bStore = new OpenWorldBuildingStore('phase2-cost-seed', storage);
  bStore.upsertPiece(placed.instance!, true);
  const bStoreReloaded = new OpenWorldBuildingStore('phase2-cost-seed', storage);
  const loadedChest = bStoreReloaded.getAll()[0];
  assert.ok(loadedChest?.paidMaterials);
  assert.deepEqual(loadedChest.paidMaterials, placed.instance!.paidMaterials);

  // Simulate exact refund once on dismantle without duplication
  const removed = mgr.removeBuildingById(placed.instance!.id, []);
  assert.ok(removed.removed);
  const refundedOnce = removed.removed.paidMaterials ?? [];
  assert.equal(refundedOnce.length, 2);
  const removedAgain = mgr.removeBuildingById(placed.instance!.id, []);
  assert.equal(removedAgain.removed, null);
});
