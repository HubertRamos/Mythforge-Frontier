import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  applyDamageToPlayer,
  commandSetDefending,
  commandSpecialPress,
  commandSpecialRelease,
  commandCancelSpecialCharge,
  commandUseEquippedConsumable,
  createPlayerCharacter,
  syncPlayerEquipmentStats,
} from '../character/playerCharacter';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { stepCombatSimulation } from '../combat/combatSystem';
import { createProjectileWorld } from '../combat/projectileSystem';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import {
  CAMPAIGN_STANDARD_CONFIG,
  DEFAULT_TEST_ARENA_CONFIG,
} from '../core/environmentConfig';
import {
  advanceFixedAccumulator,
  FIXED_SIM_DT,
  getTerrainHeightAt,
  raycastTerrainHeight,
  resolveCircleObstacles,
} from '../core/math';
import { InputManager } from '../input/inputManager';
import { createPracticeTargetActor, createSentinelEnemy } from '../enemies/sentinelEnemy';
import {
  addItemToBackpack,
  BACKPACK_SLOT_COUNT,
  BUILDING_BENCH_SLOT_INDEX,
  buildCharacterArmorVisualState,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  buildInventoryHudSnapshot,
  canFitItemInBackpack,
  computeEquippedStatSummary,
  countItemInInventory,
  craftRecipeInInventory,
  createEquipmentItemDefFromId,
  createInitialInventory,
  equipItemInSlot,
  getEquippedWeaponDefinition,
  moveOrSwapInventorySlots,
  quickTransferInventorySlot,
  selectHotbarSlot,
  splitInventoryStack,
  VISIBLE_HOTBAR_SLOT_COUNT,
} from '../equipment/equipmentSystem';
import { getMaxStackForItem } from '../inventory/itemRegistry';
import { computeScaledChargeValues } from '../weapons/specialAttacks';
import {
  ARENA_BOUNDS,
  ARENA_OBSTACLES,
  ENEMY_RADIUS,
  ENEMY_SPAWN,
  PLAYER_INITIAL_YAW,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  PRACTICE_TARGETS,
  resolveArenaZoneAt,
  TERRAIN_ZONES,
} from '../world/arenaData';

// ---------------------------------------------------------------------------
// PART 1: FULL INVENTORY SYSTEM (27 BACKPACK SLOTS, 7 HOTBAR SLOTS, 9 EQUIP)
// ---------------------------------------------------------------------------

test('1.1 Inventory keeps 27 backpack slots, 7 visible hotbar slots, and slot 7 locked to Mesa de Construcao', () => {
  const inv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(inv.backpackSlots.length, BACKPACK_SLOT_COUNT);
  assert.equal(BACKPACK_SLOT_COUNT, 27);
  assert.equal(VISIBLE_HOTBAR_SLOT_COUNT, 7);
  assert.equal(inv.hotbarStacks[BUILDING_BENCH_SLOT_INDEX]?.itemId, 'building_bench');

  const hotbarView = buildHotbarHudView(inv).slice(0, VISIBLE_HOTBAR_SLOT_COUNT);
  assert.equal(hotbarView.length, 7);
  assert.equal(hotbarView[6].itemId, 'building_bench');

  const moveLocked = moveOrSwapInventorySlots(
    inv,
    { area: 'hotbar', index: BUILDING_BENCH_SLOT_INDEX },
    { area: 'backpack', index: 20 },
  );
  assert.equal(moveLocked.moved, false);
});

test('1.2 Item stacking respects category caps, merges compatible items, and never mixes incompatible items', () => {
  const inv = createInitialInventory(CAMPAIGN_STANDARD_CONFIG);
  assert.equal(getMaxStackForItem('raw_iron'), 64);
  assert.equal(getMaxStackForItem('hunting_arrows'), 64);
  assert.equal(getMaxStackForItem('healing_draught'), 16);
  assert.equal(getMaxStackForItem('iron_helm'), 1);

  // Seed backpackSlots[1] = wood_timber x1 and backpackSlots[2] = raw_iron x4; adding 70 merges up to 64 + creates 10 overflow
  inv.backpackSlots[1] = { itemId: 'wood_timber', quantity: 1 };
  inv.backpackSlots[2] = { itemId: 'raw_iron', quantity: 4 };
  const res = addItemToBackpack(inv, 'raw_iron', 70);
  assert.equal(res.added, 70);
  assert.equal(inv.backpackSlots[2]?.quantity, 64);
  assert.equal(countItemInInventory(inv, 'raw_iron'), 74);

  // Moving wood_timber onto raw_iron swaps instead of mixing stacks
  const swapRes = moveOrSwapInventorySlots(
    inv,
    { area: 'backpack', index: 1 }, // wood_timber
    { area: 'backpack', index: 2 }, // raw_iron
  );
  assert.equal(swapRes.moved, true);
  assert.equal(inv.backpackSlots[2]?.itemId, 'wood_timber');
  assert.equal(inv.backpackSlots[1]?.itemId, 'raw_iron');
});

test('1.3 Splitting stacks divides quantity cleanly and rejects non-stackable equipment', () => {
  const inv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  // backpackSlots[9] = hunting_arrows x32
  assert.equal(inv.backpackSlots[9]?.itemId, 'hunting_arrows');
  assert.equal(inv.backpackSlots[9]?.quantity, 32);

  const splitRes = splitInventoryStack(inv, { area: 'backpack', index: 9 });
  assert.equal(splitRes.split, true);
  assert.equal(splitRes.movedQuantity, 16);
  assert.equal(inv.backpackSlots[9]?.quantity, 16);
  assert.equal(countItemInInventory(inv, 'hunting_arrows'), 32);

  // Equipment slot (quantity 1) cannot be split
  const badSplit = splitInventoryStack(inv, { area: 'backpack', index: 0 });
  assert.equal(badSplit.split, false);
});

test('1.4 Backpack capacity rejects excess non-stackable items when all 27 slots are occupied', () => {
  const inv = createInitialInventory(CAMPAIGN_STANDARD_CONFIG);
  for (let i = 0; i < BACKPACK_SLOT_COUNT; i++) {
    if (!inv.backpackSlots[i]) {
      inv.backpackSlots[i] = { itemId: 'iron_helm', quantity: 1 };
    }
  }
  assert.equal(canFitItemInBackpack(inv, 'iron_helm', 1), false);
  const fullAdd = addItemToBackpack(inv, 'iron_helm', 1);
  assert.equal(fullAdd.added, 0);
  assert.equal(fullAdd.leftover, 1);
});

test('1.5 Equipment slots enforce compatibility, update 3D visual flags, stats, and player survivability', () => {
  const player = createPlayerCharacter(
    PLAYER_SPAWN,
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  const baseHp = player.maxHp;
  const baseSpeed = player.movement.maxMoveSpeed;

  // Reject placing boots into head slot
  const invalidEquip = moveOrSwapInventorySlots(
    player.inventory,
    { area: 'backpack', index: 4 }, // scout_boots
    { area: 'equipment', slotKey: 'head' },
  );
  assert.equal(invalidEquip.moved, false);

  // Equip full armor + shield + accessories
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 0 }).transferred, true); // iron_helm
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 1 }).transferred, true); // vanguard_chestplate
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 2 }).transferred, true); // leather_gloves
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 3 }).transferred, true); // iron_greaves
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 4 }).transferred, true); // scout_boots
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 5 }).transferred, true); // vanguard_buckler
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 6 }).transferred, true); // bronze_signet
  assert.equal(quickTransferInventorySlot(player.inventory, { area: 'backpack', index: 7 }).transferred, true); // sky_amulet

  syncPlayerEquipmentStats(player);

  const stats = computeEquippedStatSummary(player.inventory);
  assert.ok(stats.defenseBonus > 0.3, 'Armor + buckler should raise defense mitigation');
  assert.ok(stats.maxHpBonus >= 70, 'Armor + sky amulet should boost max HP');
  assert.ok(stats.attackBonus >= 5, 'Gloves + bronze signet should boost attack');
  assert.ok(stats.moveSpeedBonus >= 0.08, 'Scout boots should increase move speed');
  assert.equal(player.maxHp, baseHp + stats.maxHpBonus);
  assert.ok(player.movement.maxMoveSpeed > baseSpeed);

  const visual = buildCharacterArmorVisualState(player.inventory);
  assert.equal(visual.hasHeadArmor, true);
  assert.equal(visual.hasChestArmor, true);
  assert.equal(visual.hasGlovesArmor, true);
  assert.equal(visual.hasLegsArmor, true);
  assert.equal(visual.hasBootsArmor, true);
  assert.equal(visual.hasOffHandShield, true);

  // Defense mitigates incoming damage
  const dmg = applyDamageToPlayer(player, 40, { x: 0, z: -2 });
  assert.ok(dmg.finalDamage < 40, `Expected armor mitigation < 40, got ${dmg.finalDamage}`);
});

test('1.6 Weapon swapping between Sword and Bow updates equipped weapon, attacks, and Z/X/C HUD abilities', () => {
  const player = createPlayerCharacter(
    PLAYER_SPAWN,
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  assert.equal(getEquippedWeaponDefinition(player.inventory)?.category, 'melee');
  let abilities = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(abilities[0].id, 'sword_special_z');
  assert.equal(abilities[2].activationMode, 'chargeable');

  // Switch hotbar slot 2 -> oak_longbow
  selectHotbarSlot(player.inventory, 1);
  assert.equal(getEquippedWeaponDefinition(player.inventory)?.category, 'ranged');
  abilities = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(abilities[0].id, 'bow_special_z');
  assert.equal(abilities[2].id, 'bow_special_c');
  assert.equal(abilities[2].activationMode, 'chargeable');

  // Equip forged ashwood_bow in hotbar slot 3 and verify weapon upgrade syncs cleanly
  const ashwood = createEquipmentItemDefFromId('ashwood_bow');
  assert.ok(ashwood);
  equipItemInSlot(player.inventory, 2, ashwood);
  selectHotbarSlot(player.inventory, 2);
  const wDef = getEquippedWeaponDefinition(player.inventory);
  assert.equal(wDef?.id, 'ashwood_bow');
  assert.equal(wDef?.category, 'ranged');
});

test('1.7 Crafting is infinite in test sandbox and verifies/consumes real materials in campaign mode', () => {
  const sandboxInv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  const ironBefore = countItemInInventory(sandboxInv, 'raw_iron');
  const craftSandbox = craftRecipeInInventory(sandboxInv, 'craft_runesteel_sword', DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(craftSandbox.crafted, true);
  assert.equal(countItemInInventory(sandboxInv, 'raw_iron'), ironBefore);
  assert.equal(countItemInInventory(sandboxInv, 'runesteel_sword'), 1);

  const campaignInv = createInitialInventory(CAMPAIGN_STANDARD_CONFIG);
  // Campaign lacks arcane_shard initially -> runesteel_sword should fail
  const failCraft = craftRecipeInInventory(campaignInv, 'craft_runesteel_sword', CAMPAIGN_STANDARD_CONFIG);
  assert.equal(failCraft.crafted, false);

  // Provide exact ingredients for hunting arrows (flint x1, wood_twigs x2, bird_feather x2)
  addItemToBackpack(campaignInv, 'flint', 1);
  addItemToBackpack(campaignInv, 'wood_twigs', 2);
  addItemToBackpack(campaignInv, 'bird_feather', 2);
  const flintBefore = countItemInInventory(campaignInv, 'flint');
  const twigsBefore = countItemInInventory(campaignInv, 'wood_twigs');
  const feathersBefore = countItemInInventory(campaignInv, 'bird_feather');
  const okCraft = craftRecipeInInventory(campaignInv, 'craft_hunting_arrows', CAMPAIGN_STANDARD_CONFIG);
  assert.equal(okCraft.crafted, true);
  assert.equal(countItemInInventory(campaignInv, 'flint'), flintBefore - 1);
  assert.equal(countItemInInventory(campaignInv, 'wood_twigs'), twigsBefore - 2);
  assert.equal(countItemInInventory(campaignInv, 'bird_feather'), feathersBefore - 2);
  assert.equal(countItemInInventory(campaignInv, 'hunting_arrows'), 12);
});

test('1.8 Consumable potion in hotbar heals player and consumes 1 stack charge', () => {
  const player = createPlayerCharacter(
    PLAYER_SPAWN,
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  // Transfer healing_draught (backpackSlots[8]) into hotbar slot 3 (index 2)
  const moveRes = moveOrSwapInventorySlots(
    player.inventory,
    { area: 'backpack', index: 8 },
    { area: 'hotbar', index: 2 },
  );
  assert.equal(moveRes.moved, true);
  selectHotbarSlot(player.inventory, 2);

  player.hp = 55;
  const qtyBefore = countItemInInventory(player.inventory, 'healing_draught');
  const useRes = commandUseEquippedConsumable(player);
  assert.equal(useRes.used, true);
  assert.equal(useRes.healedAmount, 35);
  assert.equal(player.hp, 90);
  assert.equal(countItemInInventory(player.inventory, 'healing_draught'), qtyBefore - 1);

  const hudSnap = buildInventoryHudSnapshot(player.inventory);
  assert.equal(hudSnap.backpackCapacity, 27);
});

// ---------------------------------------------------------------------------
// PART 2: CHARGEABLE & INSTANT SPECIAL ABILITIES (Z / X / C)
// ---------------------------------------------------------------------------

test('2.1 Instant specials (Z/X) execute immediately on key press while chargeable special (C) charges on hold and fires on release', () => {
  const player = createPlayerCharacter(
    PLAYER_SPAWN,
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  const dummy = createPracticeTargetActor(PRACTICE_TARGETS[0], TERRAIN_ZONES);
  const projectiles = createProjectileWorld();

  // Instant Sword Z executes immediately without charging
  const pressZ = commandSpecialPress(player, 'z');
  assert.equal(pressZ.started, true);
  assert.equal(pressZ.isCharging, false);
  assert.equal(player.special.phase, 'windup');
  assert.ok(player.special.cooldowns.z > 0);

  // Advance until Sword Z finishes
  for (let i = 0; i < 60; i++) {
    stepCombatSimulation(player, dummy, 0.03, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  assert.equal(player.special.isExecuting, false);

  // Chargeable Sword C enters charging phase on key press and does NOT trigger cooldown until released
  const pressC = commandSpecialPress(player, 'c');
  assert.equal(pressC.started, true);
  assert.equal(pressC.isCharging, true);
  assert.equal(player.special.isCharging, true);
  assert.equal(player.special.phase, 'charging');
  assert.equal(player.special.cooldowns.c, 0);

  // Hold for ~1.1s to reach full capped charge (chargeRatio clamped at 1.0)
  for (let i = 0; i < 40; i++) {
    stepCombatSimulation(player, dummy, 0.03, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  assert.equal(player.special.isCharging, true);
  assert.equal(player.special.chargeRatio, 1);
  assert.equal(player.special.isFullCharge, true);

  // HUD reflects live charge
  const chargingHud = buildEquippedAbilitiesHudView(player.inventory, player.special);
  const slotC = chargingHud.find((a) => a.key === 'c');
  assert.equal(slotC?.isCharging, true);
  assert.equal(slotC?.chargeRatio, 1);
  assert.equal(slotC?.isFullCharge, true);

  // Release fires the attack & starts cooldown
  assert.equal(commandSpecialRelease(player, 'c'), true);
  assert.equal(player.special.isCharging, false);
  assert.ok(player.special.cooldowns.c > 0);
});

test('2.2 Charge scaling amplifies damage/range proportionally and cancellation aborts cleanly without cooldown', () => {
  const swordLow = computeScaledChargeValues('sword', 'c', 0);
  const swordFull = computeScaledChargeValues('sword', 'c', 1);
  assert.ok(swordFull.damageScale > swordLow.damageScale);
  assert.ok(swordFull.rangeScale > swordLow.rangeScale);

  const player = createPlayerCharacter(
    PLAYER_SPAWN,
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  // Switch to Bow and test Bow [C] Flecha Perfurante charge + cancel
  selectHotbarSlot(player.inventory, 1);
  const pressBowC = commandSpecialPress(player, 'c');
  assert.equal(pressBowC.started, true);
  assert.equal(pressBowC.isCharging, true);
  assert.equal(player.special.cooldowns.c, 0);

  // Cancelling via RMB/dash/defend aborts without cooldown and without firing projectiles
  commandSetDefending(player, true);
  commandSetDefending(player, false);
  // Explicit cancel test
  assert.equal(commandCancelSpecialCharge(player), false); // already cancelled by defend or if not charging
  assert.equal(player.special.isExecuting, false);
  assert.equal(player.special.cooldowns.c, 0);

  // Re-press Bow C, charge partially, release -> fires piercing projectile
  const enemy = createSentinelEnemy({ x: 0, z: -8 }, ENEMY_RADIUS, TERRAIN_ZONES);
  const projectiles = createProjectileWorld();
  assert.equal(commandSpecialPress(player, 'c').started, true);
  for (let i = 0; i < 12; i++) {
    stepCombatSimulation(player, enemy, 0.03, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  const midCharge = player.special.chargeRatio;
  assert.ok(midCharge > 0.25 && midCharge < 1);
  assert.equal(commandSpecialRelease(player, 'c'), true);
  for (let i = 0; i < 10; i++) {
    stepCombatSimulation(player, enemy, 0.03, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  assert.ok(projectiles.projectiles.some((p) => p.behavior === 'piercing') || enemy.hp < enemy.maxHp);
});

// ---------------------------------------------------------------------------
// PART 3: EXPANDED TEST ARENA (ZONES A-F, TERRAIN, COLLISIONS, PRACTICE TARGETS)
// ---------------------------------------------------------------------------

test('3.1 Expanded test arena preserves central courtyard and maps Areas A-G cleanly', () => {
  assert.equal(ARENA_BOUNDS.radius, 145);
  assert.equal(resolveArenaZoneAt(PLAYER_SPAWN.x, PLAYER_SPAWN.z).code, 'CENTER');
  assert.equal(resolveArenaZoneAt(36, -4).code, 'AREA_A');
  assert.equal(resolveArenaZoneAt(0, -39).code, 'AREA_B');
  assert.equal(resolveArenaZoneAt(-36, 6).code, 'AREA_C');
  assert.equal(resolveArenaZoneAt(30, 27).code, 'AREA_D');
  assert.equal(resolveArenaZoneAt(-31, -31).code, 'AREA_E');
  assert.equal(resolveArenaZoneAt(-8, 39).code, 'AREA_F');
  assert.equal(resolveArenaZoneAt(44, -84).code, 'AREA_G');

  // Area C construction pad is uniformly flat across its 25x25m interior
  const areaCBase = getTerrainHeightAt(-36, 6, TERRAIN_ZONES);
  assert.equal(areaCBase, getTerrainHeightAt(-42, 0, TERRAIN_ZONES));
  assert.equal(areaCBase, getTerrainHeightAt(-30, 12, TERRAIN_ZONES));
  // Area D stepped parkour pads escalate in height
  assert.ok(getTerrainHeightAt(24, 24, TERRAIN_ZONES) >= 0.9);
  assert.ok(getTerrainHeightAt(31, 27.5, TERRAIN_ZONES) >= 1.8);
  assert.ok(getTerrainHeightAt(38, 31, TERRAIN_ZONES) >= 2.6);
  // Area E pit dips below 0 and ridge climbs above 1.8
  assert.ok(getTerrainHeightAt(-23, -25.5, TERRAIN_ZONES) < -0.5);
  assert.ok(getTerrainHeightAt(-34.5, -33.5, TERRAIN_ZONES) >= 1.8);

  // Corridor walls in Area E enforce collision around -22.8, -36.5
  const pushed = resolveCircleObstacles(
    { x: -24.3, z: -36.5 },
    PLAYER_RADIUS,
    ARENA_OBSTACLES,
    ARENA_BOUNDS,
  );
  assert.ok(pushed.x > -24.1, 'Narrow corridor left wall should push actor back into walkable lane');
});

test('3.2 Practice dummies & archery targets take damage, stay stationary, and respawn automatically', () => {
  const player = createPlayerCharacter(
    { x: 35.5, z: -4.0 },
    Math.PI / 2,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  const dummyDef = PRACTICE_TARGETS[0];
  const dummy = createPracticeTargetActor(dummyDef, TERRAIN_ZONES);
  const boss = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
  const projectiles = createProjectileWorld();

  assert.equal(dummy.isPracticeDummy, true);
  const startX = dummy.x;
  const startZ = dummy.z;

  // Lethal burst on dummy should transition to death without ending simulation and respawn after 3.2s
  dummy.hp = 10;
  commandSpecialPress(player, 'z');
  for (let i = 0; i < 15; i++) {
    stepCombatSimulation(player, [boss, dummy], 0.03, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  assert.equal(dummy.state, 'death');

  // Step 3.5 seconds so dummy auto-respawns at full HP and exact anchor spot
  for (let i = 0; i < 75; i++) {
    stepCombatSimulation(player, [boss, dummy], 0.05, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, {
      projectiles,
      projectileObstacles: ARENA_OBSTACLES,
    });
  }
  assert.equal(dummy.state, 'idle');
  assert.equal(dummy.hp, dummy.maxHp);
  assert.ok(Math.hypot(dummy.x - startX, dummy.z - startZ) < 0.01);
});

// ---------------------------------------------------------------------------
// PART 4: PERFORMANCE OPTIMIZATIONS, FIXED TIMESTEP & E/F/ESC KEYBINDS
// ---------------------------------------------------------------------------

test('4.1 Analytical raycastTerrainHeight matches heightfield across courtyard, pads, and ramps', () => {
  // Ray straight down onto flat courtyard (y = 0)
  const hitCenter = raycastTerrainHeight(0, 12, 8, 0, -1, 0, 40, TERRAIN_ZONES, 1.25);
  assert.ok(hitCenter !== null);
  assert.ok(Math.abs(hitCenter.y - 0) < 0.01);

  // Ray angled onto elevated Area C construction pad (-36, 6)
  const areaCHeight = getTerrainHeightAt(-36, 6, TERRAIN_ZONES);
  const hitAreaC = raycastTerrainHeight(-36, 15, 16, 0, -0.75, -0.5, 45, TERRAIN_ZONES, 1.25);
  assert.ok(hitAreaC !== null);
  assert.ok(Math.abs(hitAreaC.y - areaCHeight) < 0.05);

  // Upward ray above max elevation exits cleanly without raymarching
  const hitUp = raycastTerrainHeight(0, 12, 8, 0, 0.25, -1, 60, TERRAIN_ZONES, 1.25);
  assert.equal(hitUp, null);
});

test('4.2 Fixed simulation accumulator snaps 60Hz jitter, substeps cleanly, and clamps spikes to 3 steps', () => {
  // 60Hz jitter snap around FIXED_SIM_DT produces deterministic 1 step and 0 leftover accumulator
  const vsync = advanceFixedAccumulator(0, 0.0168, FIXED_SIM_DT, 3);
  assert.equal(vsync.steps, 1);
  assert.equal(vsync.accumulator, 0);

  // Sub-frame delta (~120Hz) accumulates cleanly without stepping prematurely
  const half = advanceFixedAccumulator(0, 0.008, FIXED_SIM_DT, 3);
  assert.equal(half.steps, 0);
  const next = advanceFixedAccumulator(half.accumulator, 0.009, FIXED_SIM_DT, 3);
  assert.equal(next.steps, 1);

  // Frame spike (250ms) clamps cleanly to maxSubsteps = 3 without spiral of death
  const spike = advanceFixedAccumulator(0, 0.25, FIXED_SIM_DT, 3);
  assert.equal(spike.steps, 3);
  assert.ok(Math.abs(spike.accumulator) < 1e-12);
});

test('4.3 Equipment HUD views & stat summaries reuse cached references until inventory version increments', () => {
  const inv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  const snapA = buildInventoryHudSnapshot(inv);
  const snapB = buildInventoryHudSnapshot(inv);
  const hotbarA = buildHotbarHudView(inv);
  const hotbarB = buildHotbarHudView(inv);
  const statsA = computeEquippedStatSummary(inv);
  const statsB = computeEquippedStatSummary(inv);
  const visualA = buildCharacterArmorVisualState(inv);
  const visualB = buildCharacterArmorVisualState(inv);

  assert.equal(snapA, snapB);
  assert.equal(hotbarA, hotbarB);
  assert.equal(statsA, statsB);
  assert.equal(visualA, visualB);

  // Mutating inventory increments version and invalidates cached snapshots cleanly
  quickTransferInventorySlot(inv, { area: 'backpack', index: 0 });
  const snapC = buildInventoryHudSnapshot(inv);
  const statsC = computeEquippedStatSummary(inv);
  assert.notEqual(snapC, snapA);
  assert.notEqual(statsC, statsA);
  assert.equal(snapC.armorVisual.hasHeadArmor, true);
});

test('4.4 SceneCameraEnvironment excludes arena terrain/perimeter meshes and pulls camera forward from nearby obstacle', () => {
  const env = new SceneCameraEnvironment();
  const scene = new THREE.Scene();
  const wallGeo = new THREE.BoxGeometry(4, 4, 1);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x666666 });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.set(0, 2, 4);
  scene.add(wall);

  const farGeo = new THREE.BoxGeometry(2, 2, 2);
  const farMesh = new THREE.Mesh(farGeo, wallMat);
  farMesh.position.set(45, 1, 45);
  farMesh.userData.cameraEnvIgnore = true;
  scene.add(farMesh);
  scene.updateMatrixWorld(true);

  const state = env.update(
    scene,
    { x: 0, y: 0, z: 0 },
    0,
    -1,
    { x: 0, y: 6, z: 8 },
    10.0,
    0.05,
    TERRAIN_ZONES,
  );

  assert.equal(env.lastProbes.occluderCount, 1);
  assert.equal(env.fader.getActiveFadedCount(), 1);
  assert.ok(env.lastProbes.backUpDist < 6.0, `Expected wall occlusion hit < 6m, got ${env.lastProbes.backUpDist}`);
  assert.ok(state.effectiveTpDistance < 17.0);

  env.reset();
  wallGeo.dispose();
  farGeo.dispose();
  wallMat.dispose();
});

test('4.5 InputManager binds E to inventory, removes I, preserves Esc close, and moves Interact to F without build conflict', () => {
  const events: string[] = [];
  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const docListeners = new Map<string, Array<(e: unknown) => void>>();

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;

  (globalThis as Record<string, unknown>).window = {
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      const list = winListeners.get(type) ?? [];
      winListeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
  };
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    pointerLockElement: null,
    visibilityState: 'visible',
    body: { dataset: { state: 'playing' } },
    hasFocus: () => true,
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      const list = docListeners.get(type) ?? [];
      docListeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
  };

  const domStub = {
    style: { cursor: 'default' },
    addEventListener() {},
    removeEventListener() {},
  } as unknown as HTMLElement;

  let mgr: InputManager | null = null;
  try {
    mgr = new InputManager(domStub, {
      onCameraRotate: () => {},
      onAttackPressed: () => {},
      onSpecialPressed: () => {},
      onDefendChanged: () => {},
      onDashPressed: () => {},
      onJumpPressed: () => {},
      onShiftChanged: () => {},
      onInteractPressed: () => events.push('interact'),
      onPauseToggle: () => events.push('pause'),
      onMuteToggle: () => {},
      onZoom: () => {},
      onTitleStartKey: () => {},
      onInventoryToggle: () => events.push('inventory_toggle'),
      onBuildRemovePressed: () => events.push('build_remove'),
    });
    mgr.setPhaseState(false, true);

    const dispatchKey = (code: string) => {
      const handlers = winListeners.get('keydown') ?? [];
      for (const h of handlers) {
        h({ code, repeat: false, shiftKey: false, preventDefault() {} });
      }
    };

    // I must NOT open inventory
    dispatchKey('KeyI');
    assert.deepEqual(events, []);

    // E opens inventory, E closes it again, Esc closes it without pausing
    dispatchKey('KeyE');
    mgr.setInventoryOpen(true);
    dispatchKey('KeyE');
    mgr.setInventoryOpen(false);
    mgr.setInventoryOpen(true);
    dispatchKey('Escape');
    mgr.setInventoryOpen(false);
    assert.deepEqual(events, ['inventory_toggle', 'inventory_toggle', 'inventory_toggle']);

    // Outside build mode: F triggers interact (NOT build_remove)
    events.length = 0;
    dispatchKey('KeyF');
    assert.deepEqual(events, ['interact']);

    // Inside build mode: F triggers build_remove (NOT interact), E still toggles inventory
    events.length = 0;
    mgr.setBuildingState(true, false, false);
    dispatchKey('KeyF');
    dispatchKey('KeyE');
    assert.deepEqual(events, ['build_remove', 'inventory_toggle']);
  } finally {
    mgr?.dispose();
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
  }
});
