import assert from 'node:assert/strict';
import test from 'node:test';
import { BuildingManager } from '../building/buildingManager';
import { BuildingInstance } from '../building/buildingTypes';
import { createPlayerCharacter, syncPlayerEquipmentStats } from '../character/playerCharacter';
import { selectContextualInteractable } from '../core/contextualInteraction';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import {
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  clampOfficialHotbarIndex,
  consumeItemFromInventory,
  countItemInInventory,
  createInitialInventory,
  HOTBAR_SLOT_COUNT,
  OFFICIAL_HOTBAR_SLOT_COUNT,
  restorePlayerInventoryFromSerialized,
  selectHotbarSlot,
  serializePlayerInventory,
  setInventorySlotDirect,
  VISIBLE_HOTBAR_SLOT_COUNT,
} from '../equipment/equipmentSystem';
import { FREE_BUILD_PLAYER_STORAGE_PREFIX } from '../learning/freeBuildEnvironment';
import {
  DeathBackpackStore,
  extractDroppableItemsOnDeath,
  resolveSafeDeathBackpackPosition,
} from '../world/deathBackpack';
import { OpenWorldBuildingStore } from '../world/worldBuildingPersistence';
import { DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  loadWorldPlayerState,
  loadWorldPlayerStateDetailed,
  saveWorldPlayerState,
  saveWorldPlayerStateWithResult,
  WORLD_PLAYER_LEGACY_V1_VERSION,
  WORLD_PLAYER_STORAGE_PREFIX,
  WorldPlayerStorageAdapter,
} from '../world/worldPlayerPersistence';
import { resolveOpenWorldRespawnPose } from '../world/worldRespawn';

function createMemoryStorage(): WorldPlayerStorageAdapter & { rawMap: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    rawMap: map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function makeBuildingPiece(
  id: string,
  pieceId: BuildingInstance['pieceId'],
  x: number,
  y: number,
  z: number,
  overrides?: Partial<BuildingInstance>,
): BuildingInstance {
  return {
    id,
    pieceId,
    materialTier: 'wood',
    position: { x, y, z },
    yaw: 0,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
    ...overrides,
  };
}

test('1. Player state, full inventory, equipment bonuses, and custom durability survive reload', () => {
  const storage = createMemoryStorage();
  const seed = 'phase1-player-roundtrip';
  const player = createPlayerCharacter({ x: 420, z: -310 }, 1.25, 0.42, [], WORLD_EXPLORATION_CONFIG);

  setInventorySlotDirect(
    player.inventory,
    { area: 'hotbar', index: 1 },
    { itemId: 'iron_pickaxe', quantity: 1, durability: 73, maxDurability: 160 },
  );
  setInventorySlotDirect(
    player.inventory,
    { area: 'hotbar', index: 2 },
    { itemId: 'healing_draught', quantity: 4 },
  );
  setInventorySlotDirect(
    player.inventory,
    { area: 'backpack', index: 5 },
    { itemId: 'wood_timber', quantity: 19 },
  );
  setInventorySlotDirect(
    player.inventory,
    { area: 'equipment', slotKey: 'chest' },
    { itemId: 'vanguard_chestplate', quantity: 1 },
  );
  setInventorySlotDirect(
    player.inventory,
    { area: 'equipment', slotKey: 'accessory2' },
    { itemId: 'sky_amulet', quantity: 1 },
  );
  selectHotbarSlot(player.inventory, 1);
  syncPlayerEquipmentStats(player);

  const expectedMaxHp = player.maxHp;
  assert.ok(expectedMaxHp > 100, 'Equipped chestplate and amulet should grant maxHp bonus');
  player.hp = expectedMaxHp - 18;

  const saveRes = saveWorldPlayerStateWithResult(
    seed,
    {
      x: 425.5,
      y: 18.25,
      z: -312.75,
      yaw: 1.42,
      cameraAzimuthDeg: 81.5,
      hp: player.hp,
      maxHp: player.maxHp,
      alive: true,
      hotbarIndex: player.inventory.selectedSlotIndex,
      inventory: serializePlayerInventory(player.inventory),
      respawnAnchor: { kind: 'starter_camp', x: 10, y: 12, z: 14, label: 'Pedralva' },
    },
    storage,
  );
  assert.equal(saveRes.ok, true);

  const loaded = loadWorldPlayerStateDetailed(seed, storage);
  assert.equal(loaded.status, 'ok');
  assert.ok(loaded.state);
  assert.equal(loaded.state.x, 425.5);
  assert.equal(loaded.state.y, 18.25);
  assert.equal(loaded.state.z, -312.75);
  assert.equal(loaded.state.alive, true);
  assert.equal(loaded.state.hotbarIndex, 1);

  const restoredPlayer = createPlayerCharacter(
    { x: loaded.state.x, z: loaded.state.z },
    loaded.state.yaw,
    0.42,
    [],
    WORLD_EXPLORATION_CONFIG,
  );
  restorePlayerInventoryFromSerialized(restoredPlayer.inventory, loaded.state.inventory);
  syncPlayerEquipmentStats(restoredPlayer);
  restoredPlayer.hp = Math.min(restoredPlayer.maxHp, loaded.state.hp);

  assert.equal(restoredPlayer.maxHp, expectedMaxHp);
  assert.equal(restoredPlayer.hp, expectedMaxHp - 18);
  assert.equal(restoredPlayer.inventory.selectedSlotIndex, 1);
  assert.equal(restoredPlayer.inventory.hotbarStacks[1]?.durability, 73);
  assert.equal(restoredPlayer.inventory.hotbarStacks[1]?.maxDurability, 160);
  assert.equal(restoredPlayer.inventory.hotbarStacks[2]?.quantity, 4);
  assert.equal(restoredPlayer.inventory.backpackSlots[5]?.itemId, 'wood_timber');
  assert.equal(restoredPlayer.inventory.backpackSlots[5]?.quantity, 19);
  assert.equal(restoredPlayer.inventory.equipmentSlots.chest?.itemId, 'vanguard_chestplate');
  assert.equal(restoredPlayer.inventory.equipmentSlots.accessory2?.itemId, 'sky_amulet');
  assert.equal(
    restoredPlayer.inventory.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId,
    BUILDING_BENCH_ITEM.id,
  );
});

test('2. Hotbar is standardized to 7 official slots while preserving Arena internal constant', () => {
  assert.equal(OFFICIAL_HOTBAR_SLOT_COUNT, 7);
  assert.equal(VISIBLE_HOTBAR_SLOT_COUNT, 7);
  assert.equal(BUILDING_BENCH_SLOT_INDEX, 6);
  assert.equal(HOTBAR_SLOT_COUNT, 9);

  assert.equal(clampOfficialHotbarIndex(-3), 0);
  assert.equal(clampOfficialHotbarIndex(0), 0);
  assert.equal(clampOfficialHotbarIndex(6), 6);
  assert.equal(clampOfficialHotbarIndex(7), 6);
  assert.equal(clampOfficialHotbarIndex(8), 6);
  assert.equal(clampOfficialHotbarIndex(Number.NaN), 0);

  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  // Inject orphan stacks into legacy indices 7 and 8 to ensure inventory logic ignores them
  inv.hotbarStacks[7] = { itemId: 'wood_timber', quantity: 10 };
  inv.hotbarStacks[8] = { itemId: 'raw_iron', quantity: 5 };
  inv.backpackSlots.fill(null);
  inv.backpackSlots[0] = { itemId: 'wood_timber', quantity: 3 };
  inv.hotbarStacks[2] = { itemId: 'wood_timber', quantity: 2 };

  assert.equal(countItemInInventory(inv, 'wood_timber'), 5);
  assert.equal(consumeItemFromInventory(inv, 'wood_timber', 6), false);
  assert.equal(consumeItemFromInventory(inv, 'wood_timber', 4), true);
  assert.equal(countItemInInventory(inv, 'wood_timber'), 1);

  // Serialization strips slots >= 7 and preserves Slot 7 building_bench
  const serialized = serializePlayerInventory(inv);
  assert.equal(serialized.hotbarStacks.length, 7);
  assert.equal(serialized.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId, BUILDING_BENCH_ITEM.id);

  restorePlayerInventoryFromSerialized(inv, serialized);
  assert.equal(inv.hotbarStacks[7], null);
  assert.equal(inv.hotbarStacks[8], null);

  // Selecting hotbar preserves custom mainHand durability on matching weapon
  setInventorySlotDirect(
    inv,
    { area: 'hotbar', index: 0 },
    { itemId: 'ironbrand_sword', quantity: 1, durability: 88, maxDurability: 120 },
  );
  setInventorySlotDirect(
    inv,
    { area: 'equipment', slotKey: 'mainHand' },
    { itemId: 'ironbrand_sword', quantity: 1, durability: 45, maxDurability: 120 },
  );
  selectHotbarSlot(inv, 0);
  assert.equal(inv.equipmentSlots.mainHand?.durability, 45);
  assert.equal(DEFAULT_TEST_ARENA_CONFIG.mode, 'test_sandbox');
});

test('3. Independent Open-World player buildings persist outside settlements and avoid ID collisions', () => {
  const storage = createMemoryStorage();
  const seed = 'phase1-buildings-seed';
  const store = new OpenWorldBuildingStore(seed, storage);

  const foundation = makeBuildingPiece('build_12', 'foundation', 520, 14, 540, {
    materialTier: 'stone',
    connections: ['build_13', 'build_14'],
    supportDepth: 0,
    stability: 1,
  });
  const wall = makeBuildingPiece('build_13', 'wall', 520, 15.2, 538.5, {
    yaw: Math.PI / 2,
    connections: ['build_12'],
    supportDepth: 1,
    stability: 0.92,
  });
  const door = makeBuildingPiece('build_14', 'door', 521.5, 15.2, 540, {
    yaw: 0,
    isOpen: true,
    connections: ['build_12'],
    supportDepth: 1,
    stability: 0.9,
  });
  // Settlement-owned building must NEVER be stored in player persistence
  const settlementWall = makeBuildingPiece('set_1', 'wall', 10, 12, 10, {
    settlementId: 'set_pedralva_burgh',
  });

  store.upsertPiece(foundation, false);
  store.upsertPiece(wall, false);
  store.upsertPiece(door, true);
  store.upsertPiece(settlementWall, true);
  assert.equal(store.getCount(), 3);

  // Reload in a fresh store & mount into a fresh BuildingManager
  const reloadedStore = new OpenWorldBuildingStore(seed, storage);
  assert.equal(reloadedStore.getCount(), 3);

  const mgr = new BuildingManager(WORLD_EXPLORATION_CONFIG);
  const res = reloadedStore.syncStreamingAround(mgr, 520, 540, 320, 400, true);
  assert.equal(res.mounted, 3);
  assert.equal(mgr.structures.length, 3);

  // Running streaming again near same point must not duplicate structures
  const res2 = reloadedStore.syncStreamingAround(mgr, 522, 542, 320, 400, true);
  assert.equal(res2.mounted, 0);
  assert.equal(mgr.structures.length, 3);

  const mountedDoor = mgr.structures.find((s) => s.id === 'build_14');
  const mountedFoundation = mgr.structures.find((s) => s.id === 'build_12');
  assert.equal(mountedDoor?.isOpen, true);
  assert.equal(mountedFoundation?.materialTier, 'stone');
  assert.deepEqual(mountedFoundation?.connections, ['build_13', 'build_14']);

  // Verify nextIdCounter synced past build_14
  const nextPlaced = mgr.mountExternalStructures([
    makeBuildingPiece('build_15', 'floor', 520, 18.2, 540),
  ]);
  assert.equal(nextPlaced, 1);
  // Check private nextIdCounter indirectly via syncIdCounterFromIds behavior + public placement check:
  // If we place or allocate via manager, ID must be >= build_16; verify through JSON-safe inspection
  assert.ok((mgr as unknown as { nextIdCounter: number }).nextIdCounter >= 16);
});

test('4. Removed and collapsed buildings are purged from persistence and do not return on reload', () => {
  const storage = createMemoryStorage();
  const seed = 'phase1-building-removal';
  const store = new OpenWorldBuildingStore(seed, storage);
  const mgr = new BuildingManager(WORLD_EXPLORATION_CONFIG);

  const f1 = makeBuildingPiece('build_1', 'foundation', 300, 10, 300, {
    connections: ['build_2'],
  });
  const w1 = makeBuildingPiece('build_2', 'wall', 300, 11.2, 298.5, {
    connections: ['build_1'],
    supported: true,
    supportDepth: 1,
    stability: 0.9,
  });
  const f2 = makeBuildingPiece('build_3', 'foundation', 303, 10, 300, {
    connections: [],
  });

  mgr.mountExternalStructures([f1, w1, f2]);
  store.upsertPiece(f1, false);
  store.upsertPiece(w1, false);
  store.upsertPiece(f2, true);

  // Remove f1 -> w1 loses foundation support and collapses in BuildingManager
  const removeRes = mgr.removeBuildingById('build_1', [], () => 10);
  assert.equal(removeRes.removed?.id, 'build_1');
  const droppedIds = [
    ...(removeRes.removed ? [removeRes.removed.id] : []),
    ...removeRes.collapsed.map((c) => c.id),
  ];
  assert.ok(droppedIds.includes('build_1'));
  assert.ok(droppedIds.includes('build_2'), 'Dependent wall without support should collapse');

  store.removePiecesByIds(droppedIds, false);
  store.syncModifiedFromLiveStructures(mgr.structures, true);

  // Reload in fresh session
  const reloadedStore = new OpenWorldBuildingStore(seed, storage);
  assert.equal(reloadedStore.getCount(), 1);
  assert.equal(reloadedStore.getById('build_1'), null);
  assert.equal(reloadedStore.getById('build_2'), null);
  assert.ok(reloadedStore.getById('build_3'));
});

test('5. Chunk/region streaming unmounts distant player buildings and remounts cleanly on return', () => {
  const storage = createMemoryStorage();
  const seed = 'phase1-streaming';
  const store = new OpenWorldBuildingStore(seed, storage);
  const mgr = new BuildingManager(WORLD_EXPLORATION_CONFIG);

  store.upsertPiece(makeBuildingPiece('build_1', 'foundation', 200, 10, 200), false);
  store.upsertPiece(makeBuildingPiece('build_2', 'foundation', 950, 10, 950), true);

  // Spawn near region A (200, 200)
  const atA = store.syncStreamingAround(mgr, 200, 200, 320, 400, true);
  assert.equal(atA.mounted, 1);
  assert.equal(mgr.structures.map((s) => s.id).join(','), 'build_1');

  // Travel far away to region B (950, 950): A unmounts, B mounts, store keeps both
  const atB = store.syncStreamingAround(mgr, 950, 950, 320, 400, true);
  assert.equal(atB.unmounted, 1);
  assert.equal(atB.mounted, 1);
  assert.equal(mgr.structures.map((s) => s.id).join(','), 'build_2');
  assert.equal(store.getCount(), 2);

  // Travel back to region A: B unmounts, A remounts without duplication
  const backAtA = store.syncStreamingAround(mgr, 200, 200, 320, 400, true);
  assert.equal(backAtA.unmounted, 1);
  assert.equal(backAtA.mounted, 1);
  assert.equal(mgr.structures.map((s) => s.id).join(','), 'build_1');
});

test('6. Death backpack creation drops items once, preserves Slot 7 bench, and handles deep water', () => {
  const storage = createMemoryStorage();
  const store = new DeathBackpackStore('phase1-death-drop', storage);
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  // Equip bow + arrows + armor + partially worn pickaxe; hotbar[0] + mainHand mirror sword
  setInventorySlotDirect(
    inv,
    { area: 'hotbar', index: 0 },
    { itemId: 'ironbrand_sword', quantity: 1, durability: 90, maxDurability: 120 },
  );
  setInventorySlotDirect(
    inv,
    { area: 'equipment', slotKey: 'mainHand' },
    { itemId: 'ironbrand_sword', quantity: 1, durability: 90, maxDurability: 120 },
  );
  setInventorySlotDirect(
    inv,
    { area: 'hotbar', index: 1 },
    { itemId: 'iron_pickaxe', quantity: 1, durability: 55, maxDurability: 160 },
  );
  setInventorySlotDirect(
    inv,
    { area: 'equipment', slotKey: 'head' },
    { itemId: 'iron_helm', quantity: 1 },
  );
  setInventorySlotDirect(
    inv,
    { area: 'backpack', index: 4 },
    { itemId: 'hunting_arrows', quantity: 18 },
  );

  const safeWaterPos = resolveSafeDeathBackpackPosition(
    { x: 180, y: 2.1, z: 220 },
    () => 0.5,
    () => ({ hasWater: true, surfaceY: 4.5, bedY: 1.2 }),
  );
  assert.equal(safeWaterPos.floatingOnWater, true);
  assert.ok(Math.abs(safeWaterPos.y - 4.45) < 0.01);

  const created = store.createFromPlayerDeath(inv, safeWaterPos);
  assert.equal(created.created, true);
  assert.ok(created.pack);

  // Sword should appear only once despite mirroring hotbar[0] and mainHand
  const swordEntries = created.pack.items.filter((e) => e.itemId === 'ironbrand_sword');
  assert.equal(swordEntries.length, 1);
  assert.equal(swordEntries[0].quantity, 1);
  assert.equal(swordEntries[0].durability, 90);

  // Building bench never drops and stays in Slot 7 (index 6)
  assert.equal(
    created.pack.items.some((e) => e.itemId === BUILDING_BENCH_ITEM.id),
    false,
  );
  assert.equal(inv.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId, BUILDING_BENCH_ITEM.id);

  // Player inventory other than Slot 7 is emptied
  assert.equal(inv.hotbarStacks[0], null);
  assert.equal(inv.hotbarStacks[1], null);
  assert.equal(inv.equipmentSlots.mainHand, null);
  assert.equal(inv.equipmentSlots.head, null);
  assert.equal(inv.backpackSlots[4], null);

  // Also test weapon held ONLY in equipment.mainHand (no copy in hotbar) still drops
  const mainHandOnlyInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
    if (i !== BUILDING_BENCH_SLOT_INDEX) setInventorySlotDirect(mainHandOnlyInv, { area: 'hotbar', index: i }, null);
  }
  mainHandOnlyInv.backpackSlots.fill(null);
  setInventorySlotDirect(
    mainHandOnlyInv,
    { area: 'equipment', slotKey: 'mainHand' },
    { itemId: 'hunter_bow', quantity: 1 },
  );
  const extracted = extractDroppableItemsOnDeath(mainHandOnlyInv);
  assert.equal(extracted.filter((e) => e.itemId === 'hunter_bow').length, 1);
});

test('7. Death backpacks persist across reload and stay strictly isolated per seed', () => {
  const storage = createMemoryStorage();
  const invA = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  invA.backpackSlots[10] = { itemId: 'arcane_shard', quantity: 7 };

  const storeA = new DeathBackpackStore('seed-alpha', storage);
  const res = storeA.createFromPlayerDeath(invA, { x: 240, y: 15, z: -120 });
  assert.equal(res.created, true);

  const reloadedA = new DeathBackpackStore('seed-alpha', storage);
  assert.equal(reloadedA.getPacks().length, 1);
  assert.equal(reloadedA.getPacks()[0].x, 240);
  assert.ok(
    reloadedA.getPacks()[0].items.some((it) => it.itemId === 'arcane_shard' && it.quantity === 7),
  );

  const storeB = new DeathBackpackStore('seed-beta', storage);
  assert.equal(storeB.getPacks().length, 0);
});

test('8. Contextual targeting [F] and full death backpack recovery restore exact items & durability', () => {
  const storage = createMemoryStorage();
  const store = new DeathBackpackStore('phase1-full-recover', storage);
  const deadInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  setInventorySlotDirect(
    deadInv,
    { area: 'hotbar', index: 1 },
    { itemId: 'iron_pickaxe', quantity: 1, durability: 31, maxDurability: 160 },
  );
  setInventorySlotDirect(
    deadInv,
    { area: 'equipment', slotKey: 'chest' },
    { itemId: 'vanguard_chestplate', quantity: 1 },
  );
  setInventorySlotDirect(
    deadInv,
    { area: 'backpack', index: 3 },
    { itemId: 'forged_stone', quantity: 22 },
  );

  const { pack } = store.createFromPlayerDeath(deadInv, { x: 150, y: 12, z: 180 });
  assert.ok(pack);

  const contextual = selectContextualInteractable({
    playerPos: { x: 148.8, y: 12, z: 180 },
    playerYaw: Math.PI / 2,
    aimRayOrigin: { x: 148.8, y: 13.4, z: 180 },
    aimRayDir: { x: 1, y: -0.25, z: 0 },
    structures: [],
    waystone: null,
    deathBackpacks: [
      { id: pack.id, x: pack.x, y: pack.y, z: pack.z, itemCount: pack.items.length },
    ],
    terrainZones: [],
    blocked: false,
  });
  assert.equal(contextual?.kind, 'death_backpack');
  assert.equal(contextual?.actionLabel, 'Recuperar Itens');
  assert.equal(contextual?.triggerKeyLabel, '[F]');

  // Clear deadInv to simulate freshly respawned player returning with empty hands (+ bench in slot 7)
  const rec = store.recoverPackIntoInventory(pack.id, deadInv);
  assert.equal(rec.recoveredAny, true);
  assert.equal(rec.emptied, true);
  assert.equal(rec.partialBecauseFull, false);
  assert.equal(deadInv.hotbarStacks[1]?.itemId, 'iron_pickaxe');
  assert.equal(deadInv.hotbarStacks[1]?.durability, 31);
  assert.equal(deadInv.hotbarStacks[1]?.maxDurability, 160);
  assert.equal(deadInv.equipmentSlots.chest?.itemId, 'vanguard_chestplate');
  assert.equal(deadInv.backpackSlots[3]?.itemId, 'forged_stone');
  assert.equal(deadInv.backpackSlots[3]?.quantity, 22);
  assert.equal(store.getPacks().length, 0);

  // Reloading store confirms storage entry was cleaned up
  const reloaded = new DeathBackpackStore('phase1-full-recover', storage);
  assert.equal(reloaded.getPacks().length, 0);
});

test('9. Partial death backpack recovery when inventory is full preserves remaining items on disk', () => {
  const storage = createMemoryStorage();
  const store = new DeathBackpackStore('phase1-partial-recover', storage);
  const deadInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  deadInv.backpackSlots.fill(null);
  for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
    if (i !== BUILDING_BENCH_SLOT_INDEX) setInventorySlotDirect(deadInv, { area: 'hotbar', index: i }, null);
  }
  setInventorySlotDirect(deadInv, { area: 'equipment', slotKey: 'mainHand' }, null);
  setInventorySlotDirect(deadInv, { area: 'backpack', index: 0 }, { itemId: 'wood_timber', quantity: 10 });
  setInventorySlotDirect(deadInv, { area: 'backpack', index: 1 }, { itemId: 'forged_stone', quantity: 15 });

  const { pack } = store.createFromPlayerDeath(deadInv, { x: 110, y: 12, z: 95 });
  assert.ok(pack);

  // Fill respawned player's hotbar 0..5 and 26 of 27 backpack slots, leaving only 1 backpack slot free
  const fullInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
    if (i !== BUILDING_BENCH_SLOT_INDEX) {
      setInventorySlotDirect(fullInv, { area: 'hotbar', index: i }, { itemId: 'raw_iron', quantity: 1 });
    }
  }
  for (let b = 0; b < BACKPACK_SLOT_COUNT - 1; b++) {
    setInventorySlotDirect(fullInv, { area: 'backpack', index: b }, { itemId: 'raw_iron', quantity: 1 });
  }
  fullInv.backpackSlots[BACKPACK_SLOT_COUNT - 1] = null;

  const rec = store.recoverPackIntoInventory(pack.id, fullInv);
  assert.equal(rec.recoveredAny, true);
  assert.equal(rec.emptied, false);
  assert.equal(rec.partialBecauseFull, true);
  assert.equal(fullInv.backpackSlots[BACKPACK_SLOT_COUNT - 1]?.itemId, 'wood_timber');
  assert.equal(fullInv.backpackSlots[BACKPACK_SLOT_COUNT - 1]?.quantity, 10);

  // Remaining forged_stone x15 must persist in pack
  const reloaded = new DeathBackpackStore('phase1-partial-recover', storage);
  assert.equal(reloaded.getPacks().length, 1);
  assert.equal(reloaded.getPacks()[0].items.length, 1);
  assert.equal(reloaded.getPacks()[0].items[0].itemId, 'forged_stone');
  assert.equal(reloaded.getPacks()[0].items[0].quantity, 15);
});

test('10. Atomic recovery prevents duplicate items and ignores empty-inventory deaths', () => {
  const storage = createMemoryStorage();
  const store = new DeathBackpackStore('phase1-atomic', storage);
  const emptyInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  for (let i = 0; i < OFFICIAL_HOTBAR_SLOT_COUNT; i++) {
    if (i !== BUILDING_BENCH_SLOT_INDEX) setInventorySlotDirect(emptyInv, { area: 'hotbar', index: i }, null);
  }
  emptyInv.backpackSlots.fill(null);
  setInventorySlotDirect(emptyInv, { area: 'equipment', slotKey: 'mainHand' }, null);

  const noPack = store.createFromPlayerDeath(emptyInv, { x: 90, y: 12, z: 90 });
  assert.equal(noPack.created, false);
  assert.equal(noPack.pack, null);

  // Now create a real pack and attempt double recovery
  setInventorySlotDirect(emptyInv, { area: 'backpack', index: 0 }, { itemId: 'healing_draught', quantity: 3 });
  const created = store.createFromPlayerDeath(emptyInv, { x: 90, y: 12, z: 90 });
  assert.ok(created.pack);

  const first = store.recoverPackIntoInventory(created.pack.id, emptyInv);
  const second = store.recoverPackIntoInventory(created.pack.id, emptyInv);
  assert.equal(first.recoveredAny, true);
  assert.equal(first.recoveredItemUnits, 3);
  assert.equal(second.recoveredAny, false);
  assert.equal(second.recoveredItemUnits, 0);
  assert.equal(countItemInInventory(emptyInv, 'healing_draught'), 3);
});

test('11. Non-destructive respawn resolves starter camp or bed anchor and preserves dead state across reload', () => {
  const storage = createMemoryStorage();
  const seed = DEFAULT_WORLD_SEED;
  const world = new WorldGeographicModel(seed);

  const starterPose = resolveOpenWorldRespawnPose(world);
  assert.equal(starterPose.kind, 'starter_camp');
  const starterGeo = world.sampleAt(starterPose.x, starterPose.z);
  const starterWater = world.sampleWaterAt(starterPose.x, starterPose.z, 0, starterGeo.elevation);
  assert.equal(starterGeo.isOcean, false);
  assert.equal(starterWater.hasWater, false);
  assert.ok(starterGeo.elevation >= SEA_LEVEL + 0.5);

  // Validated dry bed anchor wins; invalid/rejected bed falls back to starter camp
  const dryBedPose = resolveOpenWorldRespawnPose(world, {
    savedAnchor: { kind: 'bed', x: starterPose.x + 2, y: starterPose.y, z: starterPose.z + 2, yaw: 0.5 },
    validateBedAnchor: () => true,
  });
  assert.equal(dryBedPose.kind, 'bed');

  const brokenBedFallback = resolveOpenWorldRespawnPose(world, {
    savedAnchor: { kind: 'bed', x: starterPose.x + 2, y: starterPose.y, z: starterPose.z + 2 },
    validateBedAnchor: () => false,
  });
  assert.equal(brokenBedFallback.kind, 'starter_camp');

  // Persist buildings and death backpack alongside alive:false state (player died & refreshed before respawning)
  const bStore = new OpenWorldBuildingStore(seed, storage);
  bStore.upsertPiece(makeBuildingPiece('build_99', 'foundation', 450, 14, 450), true);
  const dStore = new DeathBackpackStore(seed, storage);
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  setInventorySlotDirect(inv, { area: 'backpack', index: 0 }, { itemId: 'stone_pickaxe', quantity: 1 });
  setInventorySlotDirect(inv, { area: 'backpack', index: 1 }, { itemId: 'coal', quantity: 4 });
  const deathPack = dStore.createFromPlayerDeath(inv, { x: 452, y: 14, z: 452 });
  assert.equal(deathPack.created, true);

  const deadSaved = saveWorldPlayerState(
    seed,
    {
      x: 452,
      y: 14,
      z: 452,
      yaw: 0.4,
      cameraAzimuthDeg: 25,
      hp: 0,
      maxHp: 120,
      alive: false,
      deathPosition: { x: 452, y: 14, z: 452 },
      hotbarIndex: 0,
      inventory: serializePlayerInventory(inv),
    },
    storage,
  );
  assert.equal(deadSaved, true);

  const reloadedDead = loadWorldPlayerState(seed, storage);
  assert.ok(reloadedDead);
  assert.equal(reloadedDead.alive, false);
  assert.equal(reloadedDead.hp, 0);
  assert.equal(reloadedDead.deathPosition?.x, 452);

  // Simulate non-destructive respawn save: buildings and death packs remain intact!
  saveWorldPlayerState(
    seed,
    {
      x: starterPose.x,
      y: starterPose.y,
      z: starterPose.z,
      yaw: starterPose.yaw,
      cameraAzimuthDeg: starterPose.cameraAzimuthDeg,
      hp: 100,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      inventory: serializePlayerInventory(inv),
    },
    storage,
  );
  assert.equal(new OpenWorldBuildingStore(seed, storage).getCount(), 1);
  assert.equal(new DeathBackpackStore(seed, storage).getPacks().length, 1);
});

test('12. Storage corruption, quota errors, legacy v1 migration, and Free Build isolation behave safely', () => {
  const storage = createMemoryStorage();
  const seed = 'phase1-resilience';

  // Corrupted JSON
  storage.setItem(`${WORLD_PLAYER_STORAGE_PREFIX}${seed}`, '{broken_json');
  const corruptedRes = loadWorldPlayerStateDetailed(seed, storage);
  assert.equal(corruptedRes.status, 'corrupted');
  assert.equal(corruptedRes.state, null);

  // Legacy v1 with hp <= 0 remains rejected (preserves existing v1 safety contract)
  storage.setItem(
    `${WORLD_PLAYER_STORAGE_PREFIX}${seed}`,
    JSON.stringify({
      version: WORLD_PLAYER_LEGACY_V1_VERSION,
      seed,
      x: 10,
      y: 12,
      z: 10,
      yaw: 0,
      cameraAzimuthDeg: 0,
      hp: 0,
      maxHp: 100,
      hotbarIndex: 0,
      savedAt: Date.now(),
    }),
  );
  assert.equal(loadWorldPlayerState(seed, storage), null);

  // Save valid state first, then simulate write failure / quota exceeded -> previous valid save preserved
  const okSave = saveWorldPlayerStateWithResult(
    seed,
    {
      x: 33,
      y: 15,
      z: 44,
      yaw: 0.2,
      cameraAzimuthDeg: 10,
      hp: 95,
      maxHp: 100,
      hotbarIndex: 1,
    },
    storage,
  );
  assert.equal(okSave.ok, true);
  const validSnapshotBeforeFailure = storage.getItem(`${WORLD_PLAYER_STORAGE_PREFIX}${seed}`);

  const quotaStorage: WorldPlayerStorageAdapter = {
    getItem: (k) => storage.getItem(k),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: (k) => storage.removeItem(k),
  };
  const failSave = saveWorldPlayerStateWithResult(
    seed,
    {
      x: 55,
      y: 16,
      z: 66,
      yaw: 0.3,
      cameraAzimuthDeg: 20,
      hp: 80,
      maxHp: 100,
      hotbarIndex: 2,
    },
    quotaStorage,
  );
  assert.equal(failSave.ok, false);
  assert.equal(failSave.errorKind, 'write_error');
  assert.ok(failSave.errorMessage?.includes('QuotaExceededError'));
  assert.equal(
    storage.getItem(`${WORLD_PLAYER_STORAGE_PREFIX}${seed}`),
    validSnapshotBeforeFailure,
  );

  // Invalid numeric payload leaves prior valid save untouched
  const invalidSave = saveWorldPlayerStateWithResult(
    seed,
    {
      x: Number.NaN,
      y: 15,
      z: 44,
      yaw: 0,
      cameraAzimuthDeg: 0,
      hp: 50,
      maxHp: 100,
      hotbarIndex: 0,
    },
    storage,
  );
  assert.equal(invalidSave.ok, false);
  assert.equal(invalidSave.errorKind, 'invalid');
  assert.equal(
    storage.getItem(`${WORLD_PLAYER_STORAGE_PREFIX}${seed}`),
    validSnapshotBeforeFailure,
  );

  // Free Build storage prefix stays isolated from Open World prefix for the same seed
  saveWorldPlayerState(
    seed,
    {
      x: 99,
      y: 30,
      z: -88,
      yaw: 1,
      cameraAzimuthDeg: 45,
      hp: 100,
      maxHp: 100,
      hotbarIndex: 3,
    },
    storage,
    FREE_BUILD_PLAYER_STORAGE_PREFIX,
  );
  const openWorldRead = loadWorldPlayerState(seed, storage, WORLD_PLAYER_STORAGE_PREFIX);
  const freeBuildRead = loadWorldPlayerState(seed, storage, FREE_BUILD_PLAYER_STORAGE_PREFIX);
  assert.equal(openWorldRead?.x, 33);
  assert.equal(freeBuildRead?.x, 99);
});
