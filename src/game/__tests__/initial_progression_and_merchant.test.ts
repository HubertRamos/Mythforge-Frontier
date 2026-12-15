import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commandAttack,
  commandSetDefending,
  commandSpecialPress,
  createPlayerCharacter,
  syncPlayerEquipmentStats,
} from '../character/playerCharacter';
import { stepCombatSimulation } from '../combat/combatSystem';
import { createProjectileWorld } from '../combat/projectileSystem';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  FREE_BUILD_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import { createSentinelEnemy } from '../enemies/sentinelEnemy';
import {
  addItemToBackpack,
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  buildCharacterArmorVisualState,
  countItemInInventory,
  createInitialInventory,
  getEffectiveCombatWeaponDefinition,
  getEquippedItem,
  getEquippedWeaponDefinition,
  restorePlayerInventoryFromSerialized,
  selectHotbarSlot,
  serializePlayerInventory,
  setInventorySlotDirect,
} from '../equipment/equipmentSystem';
import {
  abandonStarterQuest,
  acceptStarterQuest,
  collectStarterParcel,
  completeStarterQuest,
  createInitialStarterProgressionState,
  purchaseStarterMerchantItem,
  resolvePedralvaProgressionPlacements,
  sanitizeStarterProgressionSave,
  STARTER_MERCHANT_AXE_ID,
  STARTER_MERCHANT_ITEMS,
  STARTER_MERCHANT_PICKAXE_ID,
  STARTER_QUEST_REWARD_COINS,
} from '../progression/starterProgression';
import {
  evaluateRockNodeHarvestAttempt,
  evaluateTreeHarvestAttempt,
  ResourceNodeDamageTracker,
} from '../terrain/resourceNodeSystem';
import { TERRAFORMING_TOOL_SPECS } from '../terrain/terraformingSystem';
import { UNARMED_FISTS_DEF } from '../weapons/weaponRegistry';
import { DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  getWorldPlayerStorageKey,
  loadWorldPlayerState,
  saveWorldPlayerStateWithResult,
  WORLD_PLAYER_SAVE_VERSION,
  WorldPlayerStorageAdapter,
} from '../world/worldPlayerPersistence';
import { resolveOpenWorldRespawnPose } from '../world/worldRespawn';

function createMemoryStorage(): WorldPlayerStorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

test('Open-world campaign starts empty-handed (no weapons, tools, resources, consumables, or coins)', () => {
  assert.equal(WORLD_EXPLORATION_CONFIG.starterTerraformingKit, false);

  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < BUILDING_BENCH_SLOT_INDEX; i++) {
    assert.equal(inv.hotbarStacks[i], null, `Hotbar slot ${i + 1} must be empty`);
  }
  assert.equal(inv.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId, BUILDING_BENCH_ITEM.id);
  for (let i = 0; i < inv.backpackSlots.length; i++) {
    assert.equal(inv.backpackSlots[i], null, `Backpack slot ${i} must be empty`);
  }
  for (const val of Object.values(inv.equipmentSlots)) {
    assert.equal(val, null, 'All equipment slots must start empty');
  }

  for (const forbidden of [
    'ironbrand_sword',
    'camp_shovel',
    'iron_pickaxe',
    'terrain_leveler',
    'woodcutter_axe',
    'wood_timber',
    'raw_iron',
    'healing_draught',
    'stone_pickaxe',
    'flint_hatchet',
  ]) {
    assert.equal(countItemInInventory(inv, forbidden), 0, `${forbidden} must not be granted`);
  }

  const prog = createInitialStarterProgressionState();
  assert.equal(prog.coins, 0);
  assert.equal(prog.quest.status, 'not_started');
  assert.equal(prog.quest.rewardClaimed, false);

  // Character rig visuals remain completely normal when empty-handed
  const rigVisuals = buildCharacterArmorVisualState(inv);
  assert.equal(rigVisuals.equippedWeaponId, null);
  assert.equal(rigVisuals.hasOffHandShield, false);
  assert.equal(rigVisuals.hasOffHandQuiver, false);
  assert.equal(rigVisuals.hasHeadArmor, false);
  assert.equal(rigVisuals.hasChestArmor, false);

  // Preserve Arena and Free Build setups untouched
  const arenaInv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(arenaInv.hotbarStacks[0]?.itemId, 'ironbrand_sword');
  const freeBuildInv = createInitialInventory(FREE_BUILD_CONFIG);
  assert.equal(freeBuildInv.hotbarStacks[3]?.itemId, 'iron_pickaxe');
  assert.equal(freeBuildInv.hotbarStacks[5]?.itemId, 'woodcutter_axe');
});

test('Legacy player saves preserve existing tools/weapons/inventory without resetting and default missing coins/quest', () => {
  const storage = createMemoryStorage();
  const legacyInv = createInitialInventory(); // legacy arena setup with sword & bow
  addItemToBackpack(legacyInv, 'iron_pickaxe', 1);
  const serializedInv = serializePlayerInventory(legacyInv);

  // Simulate a pre-update legacy save JSON lacking coins & starterQuest fields
  storage.setItem(
    getWorldPlayerStorageKey(DEFAULT_WORLD_SEED),
    JSON.stringify({
      version: WORLD_PLAYER_SAVE_VERSION,
      seed: DEFAULT_WORLD_SEED,
      x: 120,
      y: 12,
      z: -80,
      yaw: 0.4,
      cameraAzimuthDeg: 25,
      hp: 88,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      inventory: serializedInv,
      savedAt: 1700000000000,
    }),
  );

  const loaded = loadWorldPlayerState(DEFAULT_WORLD_SEED, storage);
  assert.ok(loaded);
  assert.equal(loaded.coins, 0);
  assert.equal(loaded.starterQuest?.status, 'not_started');
  assert.equal(loaded.starterQuest?.rewardClaimed, false);

  const restoredInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  restorePlayerInventoryFromSerialized(restoredInv, loaded.inventory!);
  assert.equal(countItemInInventory(restoredInv, 'ironbrand_sword'), 1);
  assert.equal(countItemInInventory(restoredInv, 'iron_pickaxe'), 1);

  const restoredProg = sanitizeStarterProgressionSave(loaded.coins, loaded.starterQuest);
  assert.equal(restoredProg.coins, 0);
  assert.equal(restoredProg.quest.status, 'not_started');
  assert.equal(restoredProg.quest.rewardClaimed, false);
});

test('Unarmed fist combat deals real melee damage with combo steps, supports RMB arm guard, blocks locked Z/X/C specials, and stays isolated from tools', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  assert.equal(getEquippedItem(player.inventory), null);
  assert.equal(getEquippedWeaponDefinition(player.inventory), null);
  assert.equal(getEffectiveCombatWeaponDefinition(player.inventory)?.id, UNARMED_FISTS_DEF.id);

  // Unarmed RMB arm guard activates immediately, while locked Z/X/C specials stay unavailable
  commandSetDefending(player, true);
  assert.equal(player.isDefending, true);
  commandSetDefending(player, false);
  assert.equal(player.isDefending, false);
  const spec = commandSpecialPress(player, 'z');
  assert.equal(spec.started, false);

  // Close enemy directly in front (+Z when yaw=0) takes unarmed fist damage
  const origRandom = Math.random;
  Math.random = () => 0.99;
  try {
    const closeEnemy = createSentinelEnemy({ x: 0, z: 1.25 }, 0.48, [], 'close-sentinel');
    const farEnemy = createSentinelEnemy({ x: 0, z: 3.1 }, 0.48, [], 'far-sentinel');
    const projectiles = createProjectileWorld();
    const started = commandAttack(player);
    assert.equal(started, true);
    assert.equal(player.sword.isAttacking, true);

    let hitClose = false;
    let hitFar = false;
    for (let i = 0; i < 24; i++) {
      const res = stepCombatSimulation(
        player,
        [closeEnemy, farEnemy],
        0.016,
        [],
        { radius: 20 },
        [],
        () => 0,
        { projectiles },
      );
      if (res.playerSwordHitEnemy?.enemyId === closeEnemy.id) {
        hitClose = true;
      }
      if (res.playerSwordHitEnemy?.enemyId === farEnemy.id) {
        hitFar = true;
      }
    }
    assert.equal(hitClose, true, 'Unarmed punch must hit enemy within fist reach');
    assert.equal(hitFar, false, 'Unarmed punch must respect short fist reach');
    assert.ok(closeEnemy.hp < closeEnemy.maxHp, 'Enemy HP must decrease after unarmed punch');

    // Equipment attack bonus scales unarmed damage cleanly
    const hpBeforePlain = closeEnemy.maxHp - closeEnemy.hp;
    const glovePlayer = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
    setInventorySlotDirect(
      glovePlayer.inventory,
      { area: 'equipment', slotKey: 'gloves' },
      { itemId: 'leather_gloves', quantity: 1 },
    );
    syncPlayerEquipmentStats(glovePlayer);
    const enemy2 = createSentinelEnemy({ x: 0, z: 1.25 }, 0.48, [], 'glove-sentinel');
    commandAttack(glovePlayer);
    for (let i = 0; i < 24; i++) {
      stepCombatSimulation(
        glovePlayer,
        [enemy2],
        0.016,
        [],
        { radius: 20 },
        [],
        () => 0,
        { projectiles: createProjectileWorld() },
      );
    }
    const hpWithGloves = enemy2.maxHp - enemy2.hp;
    assert.ok(hpWithGloves > hpBeforePlain, 'Glove attack bonus should increase unarmed hit damage');
  } finally {
    Math.random = origRandom;
  }

  // Holding a non-weapon item in hotbar must NOT fall back to unarmed sword combat or unarmed guard
  selectHotbarSlot(player.inventory, BUILDING_BENCH_SLOT_INDEX);
  assert.equal(getEffectiveCombatWeaponDefinition(player.inventory), null);
  commandSetDefending(player, true);
  assert.equal(player.isDefending, false);
});

test('Starter quest places NPCs & parcel on dry Pedralva ground and supports accept, abandon, retake, collect, and single 80-coin payout', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = resolveOpenWorldRespawnPose(world);
  const pedralva = world.getCivilizations().getSettlementById('set_pedralva_burgh');
  assert.ok(pedralva, 'Pedralva settlement should exist');

  const placements = resolvePedralvaProgressionPlacements({
    spawnX: spawn.x,
    spawnY: spawn.y,
    spawnZ: spawn.z,
    plazaX: pedralva.physicalLayout?.plazaX ?? pedralva.x,
    plazaZ: pedralva.physicalLayout?.plazaZ ?? pedralva.z,
    sampleGroundY: (x, z) => world.getElevationAt(x, z),
    isDryWalkable: (x, z) => {
      const geo = world.sampleAt(x, z);
      const water = world.sampleWaterAt(x, z, 0, geo.elevation);
      return !geo.isOcean && geo.elevation >= SEA_LEVEL + 0.4 && !water.hasWater;
    },
    isSpotClear: () => true,
  });

  for (const [label, pt] of [
    ['questGiver', placements.questGiver],
    ['merchant', placements.merchant],
    ['parcel', placements.parcel],
  ] as const) {
    const geo = world.sampleAt(pt.x, pt.z);
    const water = world.sampleWaterAt(pt.x, pt.z, 0, geo.elevation);
    assert.equal(geo.isOcean, false, `${label} must be on dry land`);
    assert.equal(water.hasWater, false, `${label} must not be underwater`);
    assert.ok(
      Math.hypot(pt.x - spawn.x, pt.z - spawn.z) <= 65,
      `${label} should be safely reachable near Pedralva start`,
    );
  }

  let state = createInitialStarterProgressionState();

  // Cannot collect parcel before accepting quest
  const earlyCollect = collectStarterParcel(state);
  assert.equal(earlyCollect.ok, false);

  // Accept -> Abandon -> Re-accept -> Collect -> Abandon -> Re-accept -> Collect -> Complete
  const acc1 = acceptStarterQuest(state);
  assert.equal(acc1.ok, true);
  assert.equal(acc1.state.quest.status, 'active');
  state = acc1.state;

  const ab1 = abandonStarterQuest(state);
  assert.equal(ab1.ok, true);
  assert.equal(ab1.state.quest.status, 'not_started');
  state = ab1.state;

  const acc2 = acceptStarterQuest(state);
  assert.equal(acc2.ok, true);
  state = acc2.state;

  const col1 = collectStarterParcel(state);
  assert.equal(col1.ok, true);
  assert.equal(col1.state.quest.status, 'parcel_collected');
  state = col1.state;

  const ab2 = abandonStarterQuest(state);
  assert.equal(ab2.ok, true);
  assert.equal(ab2.state.quest.status, 'not_started');
  state = ab2.state;

  // Re-accept & complete
  state = acceptStarterQuest(state).state;
  state = collectStarterParcel(state).state;
  const done = completeStarterQuest(state);
  assert.equal(done.ok, true);
  assert.equal(done.coinsAwarded, STARTER_QUEST_REWARD_COINS);
  assert.equal(done.state.coins, 80);
  assert.equal(done.state.quest.status, 'completed');
  assert.equal(done.state.quest.rewardClaimed, true);
  state = done.state;

  // Strictly single-claim: repeated completions/accepts/abandons cannot duplicate reward
  assert.equal(completeStarterQuest(state).ok, false);
  assert.equal(completeStarterQuest(state).coinsAwarded, 0);
  assert.equal(acceptStarterQuest(state).ok, false);
  assert.equal(abandonStarterQuest(state).ok, false);
  assert.equal(state.coins, 80);
});

test('Merchant sells stone_pickaxe & flint_hatchet for exact quest reward, validates coins & full backpack, and tools harvest cleanly', () => {
  const sumPrice = STARTER_MERCHANT_ITEMS.reduce((acc, it) => acc + it.price, 0);
  assert.equal(sumPrice, STARTER_QUEST_REWARD_COINS);
  assert.equal(STARTER_QUEST_REWARD_COINS, 80);

  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  // Insufficient coins rejected cleanly
  const brokeAttempt = purchaseStarterMerchantItem(inv, 0, STARTER_MERCHANT_PICKAXE_ID);
  assert.equal(brokeAttempt.ok, false);
  assert.equal(brokeAttempt.coins, 0);
  assert.equal(countItemInInventory(inv, STARTER_MERCHANT_PICKAXE_ID), 0);

  // Full backpack rejected cleanly without deducting coins
  const fullInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < fullInv.backpackSlots.length; i++) {
    fullInv.backpackSlots[i] = { itemId: 'wood_timber', quantity: 1 };
  }
  const fullAttempt = purchaseStarterMerchantItem(fullInv, 80, STARTER_MERCHANT_PICKAXE_ID);
  assert.equal(fullAttempt.ok, false);
  assert.equal(fullAttempt.coins, 80);

  // Buy pickaxe (80 -> 40) and axe (40 -> 0)
  const buyPick = purchaseStarterMerchantItem(inv, 80, STARTER_MERCHANT_PICKAXE_ID);
  assert.equal(buyPick.ok, true);
  assert.equal(buyPick.coins, 40);
  assert.equal(countItemInInventory(inv, STARTER_MERCHANT_PICKAXE_ID), 1);

  const buyAxe = purchaseStarterMerchantItem(inv, buyPick.coins, STARTER_MERCHANT_AXE_ID);
  assert.equal(buyAxe.ok, true);
  assert.equal(buyAxe.coins, 0);
  assert.equal(countItemInInventory(inv, STARTER_MERCHANT_AXE_ID), 1);

  // Verify coins exhaustion blocks further buys
  const thirdBuy = purchaseStarterMerchantItem(inv, buyAxe.coins, STARTER_MERCHANT_PICKAXE_ID);
  assert.equal(thirdBuy.ok, false);
  assert.equal(thirdBuy.coins, 0);

  // Purchased tools actually harvest rocks & trees
  const tracker = new ResourceNodeDamageTracker();
  const rockNode = {
    id: 'boulder_test_1',
    label: 'Bloco de Pedra',
    maxHealth: 20,
    requiredTier: 1 as const,
    particleColorHex: 0x888888,
    drops: [{ itemId: 'raw_stone', quantity: 2 }],
  };
  const rockHit1 = evaluateRockNodeHarvestAttempt(
    TERRAFORMING_TOOL_SPECS[STARTER_MERCHANT_PICKAXE_ID]!,
    'pickaxe',
    rockNode,
    tracker,
  );
  assert.equal(rockHit1.effective, true);
  assert.equal(rockHit1.broken, false);
  const rockHit2 = evaluateRockNodeHarvestAttempt(
    TERRAFORMING_TOOL_SPECS[STARTER_MERCHANT_PICKAXE_ID]!,
    'pickaxe',
    rockNode,
    tracker,
  );
  assert.equal(rockHit2.effective, true);
  assert.equal(rockHit2.broken, true);
  assert.ok(rockHit2.drops.length > 0);

  const treeHarvest = evaluateTreeHarvestAttempt(
    'axe',
    {
      id: 'tree_test_1',
      speciesId: 'oak_ancient',
      category: 'tree',
      layer: 'canopy',
      chunkX: 0,
      chunkZ: 0,
      x: 4,
      y: 10,
      smoothY: 10,
      z: 4,
      yaw: 0,
      scale: 1,
      tiltX: 0,
      tiltZ: 0,
      hueJitter: 0,
      slope: 0,
      ecosystem: 'temperate_forest',
      continentIndex: 0,
      growthStage: 1,
    },
    () => ({ broken: true, damageRatio: 1 }),
    STARTER_MERCHANT_AXE_ID,
  );
  assert.equal(treeHarvest.effective, true);
  assert.equal(treeHarvest.felled, true);
  assert.ok(treeHarvest.drops.length > 0);

  // Persistence roundtrip preserves coins + completed quest + purchased tools
  const storage = createMemoryStorage();
  const saveRes = saveWorldPlayerStateWithResult(
    DEFAULT_WORLD_SEED,
    {
      x: 10,
      y: 8,
      z: 10,
      yaw: 0,
      cameraAzimuthDeg: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      inventory: serializePlayerInventory(inv),
      coins: buyAxe.coins,
      starterQuest: {
        questId: 'lost_parcel_pedralva',
        status: 'completed',
        rewardClaimed: true,
      },
    },
    storage,
  );
  assert.equal(saveRes.ok, true);
  const reloaded = loadWorldPlayerState(DEFAULT_WORLD_SEED, storage);
  assert.ok(reloaded);
  assert.equal(reloaded.coins, 0);
  assert.equal(reloaded.starterQuest?.status, 'completed');
  assert.equal(reloaded.starterQuest?.rewardClaimed, true);
  assert.equal(
    reloaded.inventory?.backpackSlots.some((s) => s?.itemId === STARTER_MERCHANT_PICKAXE_ID),
    true,
  );
  assert.equal(
    reloaded.inventory?.backpackSlots.some((s) => s?.itemId === STARTER_MERCHANT_AXE_ID),
    true,
  );
  void addItemToBackpack;
});
