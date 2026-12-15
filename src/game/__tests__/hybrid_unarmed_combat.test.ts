import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  applyDamageToPlayer,
  commandAttack,
  commandDodge,
  commandJump,
  commandSetDefending,
  commandSpecialPress,
  commandSpecialRelease,
  createPlayerCharacter,
  stepPlayerCharacter,
} from '../character/playerCharacter';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { stepCombatSimulation } from '../combat/combatSystem';
import { createProjectileWorld } from '../combat/projectileSystem';
import {
  assignUnarmedTechniqueToSlot,
  createInitialUnarmedProgressionState,
  discoverUnarmedScroll,
  getEquippedUnarmedSpecialForSlot,
  hasUnlockedUnarmedTechnique,
  learnTechniqueFromTrainer,
  recordUnarmedPracticeHit,
  sanitizeUnarmedProgressionState,
  serializeUnarmedProgression,
  STARTER_UNARMED_TECHNIQUE_IDS,
  UNARMED_AERIAL_STRIKE_STEP,
  UNARMED_COUNTER_STRIKE_STEP,
  UNARMED_TECHNIQUE_CATALOG,
  unlockUnarmedTechnique,
} from '../combat/unarmedTechniques';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { EnemyState } from '../core/types';
import { createEnemyFromArchetype, createSentinelEnemy } from '../enemies/sentinelEnemy';
import {
  addItemToBackpack,
  BUILDING_BENCH_SLOT_INDEX,
  buildEquippedAbilitiesHudView,
  equippedItemHasSpecial,
  getEffectiveCombatWeaponDefinition,
  getEquippedWeaponDefinition,
  selectHotbarSlot,
  serializePlayerInventory,
  setInventorySlotDirect,
} from '../equipment/equipmentSystem';
import { AnimationController } from '../rendering/animationController';
import { buildCharacterRig } from '../rendering/characterModel';
import { UNARMED_FISTS_DEF } from '../weapons/weaponRegistry';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import {
  getWorldPlayerStorageKey,
  loadWorldPlayerState,
  saveWorldPlayerStateWithResult,
  WORLD_PLAYER_SAVE_VERSION,
  WorldPlayerStorageAdapter,
} from '../world/worldPlayerPersistence';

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

test('Empty-handed open-world start activates unarmed_fists profile cleanly with 6 starter techniques', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  assert.equal(getEquippedWeaponDefinition(player.inventory), null);
  assert.equal(getEffectiveCombatWeaponDefinition(player.inventory)?.id, UNARMED_FISTS_DEF.id);
  assert.equal(player.unarmed.practiceHits, 0);
  for (const starterId of STARTER_UNARMED_TECHNIQUE_IDS) {
    assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, starterId), true);
  }
  // Intermediate Z/X/C techniques start locked
  assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, 'unarmed_powerful_hook'), false);
  assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, 'unarmed_spinning_kick'), false);
  assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, 'unarmed_knee_strike'), false);
  assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, 'unarmed_charged_punch'), false);
  assert.equal(hasUnlockedUnarmedTechnique(player.unarmed, 'unarmed_body_charge'), false);
  assert.equal(equippedItemHasSpecial(player.inventory, 'z', player.unarmed), false);
});

test('5-step unarmed martial combo chains Soco Direito -> Soco Esquerdo -> Chute Frontal -> Cotovelada / Gancho -> Chute Lateral Finalizador and wraps cleanly', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  const expectedNames = [
    'Soco Direito',
    'Soco Esquerdo',
    'Chute Frontal',
    'Cotovelada / Gancho',
    'Chute Lateral Finalizador',
  ];
  const expectedStates = ['attack1', 'attack2', 'attack3', 'attack4', 'attack5'];
  const observedNames: string[] = [];
  const observedStates: string[] = [];

  for (let hit = 0; hit < 6; hit++) {
    assert.equal(commandAttack(player), true, `Combo strike ${hit + 1} should trigger`);
    const stepDef = COMBAT_BALANCE.weapons.unarmed.steps[player.sword.currentStepIndex]!;
    if (hit < 5) {
      observedNames.push(stepDef.name);
      observedStates.push(stepDef.stateName);
    } else {
      // 6th attack after finisher recovery wraps back to Step 1
      assert.equal(stepDef.step, 1);
      assert.equal(stepDef.name, 'Soco Direito');
    }

    // Advance through windup + active + recovery so combo chain resets next step cleanly inside comboWindow
    const timeToFinishStep = stepDef.windup + stepDef.activeDuration + stepDef.recovery + 0.015;
    const ticks = Math.ceil(timeToFinishStep / 0.016);
    for (let t = 0; t < ticks; t++) {
      stepPlayerCharacter(player, 0.016, [], { radius: 30 }, []);
    }
  }

  assert.deepEqual(observedNames, expectedNames);
  assert.deepEqual(observedStates, expectedStates);
});

test('Unarmed kicks (steps 3 & 5) have longer reach and knockback than initial punches (steps 1 & 2)', () => {
  const steps = COMBAT_BALANCE.weapons.unarmed.steps;
  const punch1 = steps[0]!;
  const punch2 = steps[1]!;
  const frontKick = steps[2]!;
  const sideKick = steps[4]!;

  assert.equal(frontKick.strikeKind, 'front_kick');
  assert.equal(sideKick.strikeKind, 'side_kick');
  assert.ok(frontKick.range > punch1.range && frontKick.range > punch2.range);
  assert.ok(sideKick.range > frontKick.range);
  assert.ok(frontKick.knockback > punch1.knockback);
  assert.ok(sideKick.knockback > frontKick.knockback);
});

test('Unarmed RMB arm guard activates, blocks ~60% frontal damage, and fails against rear attacks', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  commandSetDefending(player, true);
  stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);
  assert.equal(player.isDefending, true);
  assert.equal(player.state, 'defend');

  // Frontal enemy (+Z when yaw=0)
  const blockedRes = applyDamageToPlayer(player, 20, { x: 0, z: 2.0 });
  assert.equal(blockedRes.blocked, true);
  assert.equal(blockedRes.guardBroken, false);
  // 20 * 0.4 = 8 (60% mitigated)
  assert.equal(blockedRes.finalDamage, 8);

  // Rear enemy (-Z when yaw=0) bypasses guard completely
  const rearRes = applyDamageToPlayer(player, 20, { x: 0, z: -2.0 });
  assert.equal(rearRes.blocked, false);
  assert.equal(rearRes.finalDamage, 20);
});

test('Depleting unarmed guardPoise triggers Guard Break and interrupts defense', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  commandSetDefending(player, true);
  stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);
  assert.equal(player.isDefending, true);
  assert.equal(player.maxGuardPoise, 36);

  // Two heavy hits drain 36 poise cleanly
  const first = applyDamageToPlayer(player, 24, { x: 0, z: 2.0 }, { isHeavy: true });
  assert.equal(first.blocked, true);
  assert.equal(first.guardBroken, false);
  assert.ok(player.guardPoise < 36);

  const second = applyDamageToPlayer(player, 24, { x: 0, z: 2.0 }, { isHeavy: true });
  assert.equal(second.guardBroken, true);
  assert.equal(second.blocked, false);
  assert.equal(player.isDefending, false);
  assert.ok(player.guardBreakTimer > 0);
  assert.ok(player.hurtTimer > 0);

  // Cannot immediately re-raise guard while guardBroken
  commandSetDefending(player, true);
  assert.equal(player.isDefending, false);
});

test('Blocking frontally opens timed unarmed Counter-Attack window and executes interrupting counter strike', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  commandSetDefending(player, true);
  stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);

  const blockRes = applyDamageToPlayer(player, 14, { x: 0, z: 1.5 });
  assert.equal(blockRes.blocked, true);
  assert.equal(blockRes.counterWindowGranted, true);
  assert.ok(player.counterWindowTimer > 0);

  // Pressing LMB even while RMB is still held fires Contra-Ataque Corporal
  assert.equal(commandAttack(player), true);
  assert.equal(player.sword.isCounterAttack, true);
  assert.equal(player.state, 'counterAttack');
  assert.equal(player.isDefending, false);

  const enemy = createEnemyFromArchetype(
    'skirmisher-counter-target',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: 0, z: 1.35 },
    [],
  );
  enemy.state = 'windup';
  enemy.attackType = 'quick';
  enemy.stateTimer = 0.2;

  let counterHit = false;
  for (let i = 0; i < 20; i++) {
    const ev = stepCombatSimulation(player, [enemy], 0.016, [], { radius: 20 }, [], () => 0, {
      projectiles: createProjectileWorld(),
      suppressCrits: true,
    });
    if (ev.playerCounterHit) {
      counterHit = true;
    }
  }
  assert.equal(counterHit, true, 'Counter-attack should hit and emit playerCounterHit');
  const postState = (enemy as { state: EnemyState }).state;
  assert.ok(
    postState === 'hurt' || enemy.lastHitReaction === 'flinch' || enemy.lastHitReaction === 'stagger',
  );
  assert.ok(enemy.hp < enemy.maxHp);
});

test('Dodge (Q) preserves unarmed combo momentum window while cancelling active animation cleanly', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  assert.equal(commandAttack(player), true);
  // Advance to recovery phase of step 1
  for (let i = 0; i < 12; i++) {
    stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);
  }
  assert.equal(player.sword.phase, 'recovery');
  const nextStepBeforeDodge = player.sword.nextComboStepIndex;

  assert.equal(commandDodge(player, { x: 1, z: 0 }), true);
  assert.equal(player.movement.isDodging, true);
  assert.ok(
    player.sword.comboResetTimer >= 0.7,
    `Expected combo window >= 0.7s after dodge, got ${player.sword.comboResetTimer}`,
  );
  assert.equal(player.sword.nextComboStepIndex, nextStepBeforeDodge);
});

test('Airborne unarmed LMB triggers descending kick once per jump with combo landing transition, while sword remains grounded-only', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  assert.equal(commandJump(player), true);
  stepPlayerCharacter(player, 0.05, [], { radius: 20 }, []);
  assert.equal(player.movement.isGrounded, false);

  assert.equal(commandAttack(player), true);
  assert.equal(player.sword.isAerialAttack, true);
  assert.equal(player.state, 'airAttack');
  assert.equal(player.airAttackUsedInAir, true);

  // Advance until landing — second air attack in same jump must be rejected
  for (let i = 0; i < 16; i++) {
    stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);
  }
  if (!player.movement.isGrounded && !player.sword.isAttacking) {
    assert.equal(commandAttack(player), false, 'Air strike limited to once per jump');
  }
  // Finish landing
  for (let i = 0; i < 80; i++) {
    stepPlayerCharacter(player, 0.016, [], { radius: 20 }, []);
    if (player.movement.isGrounded) break;
  }
  assert.equal(player.movement.isGrounded, true);
  assert.equal(player.airAttackUsedInAir, false);

  // Sword attacks remain grounded-only
  setInventorySlotDirect(player.inventory, { area: 'hotbar', index: 0 }, { itemId: 'ironbrand_sword', quantity: 1 });
  selectHotbarSlot(player.inventory, 0);
  assert.equal(commandJump(player), true);
  stepPlayerCharacter(player, 0.05, [], { radius: 20 }, []);
  assert.equal(player.movement.isGrounded, false);
  assert.equal(commandAttack(player), false, 'Sword attacks must remain grounded-only');
});

test('Unlock progression paths (practice hits, trainer coins, scroll discovery, slot assignment) enforce prerequisites and future hooks remain locked', () => {
  const prog = createInitialUnarmedProgressionState();

  // Practice hits unlock Gancho Poderoso at 12 hits and auto-equip to [Z]
  const noneYet = recordUnarmedPracticeHit(prog, 11);
  assert.equal(noneYet.length, 0);
  assert.equal(hasUnlockedUnarmedTechnique(prog, 'unarmed_powerful_hook'), false);

  const unlockedAt12 = recordUnarmedPracticeHit(prog, 1);
  assert.equal(unlockedAt12.length, 1);
  assert.equal(unlockedAt12[0]!.technique?.id, 'unarmed_powerful_hook');
  assert.equal(unlockedAt12[0]!.autoEquippedSlot, 'z');
  assert.equal(getEquippedUnarmedSpecialForSlot(prog, 'z')?.id, 'unarmed_powerful_hook');

  // Trainer purchase checks insufficient coins and succeeds when affordable
  const tooExpensive = learnTechniqueFromTrainer(prog, 'unarmed_spinning_kick', 10);
  assert.equal(tooExpensive.ok, false);
  assert.equal(tooExpensive.coinsRemaining, 10);

  const bought = learnTechniqueFromTrainer(prog, 'unarmed_spinning_kick', 50);
  assert.equal(bought.ok, true);
  assert.equal(bought.coinsRemaining, 15);
  assert.equal(bought.autoEquippedSlot, 'x');

  // World scroll discovery unlocks Investida Corporal and records scroll ID
  const scrollRes = discoverUnarmedScroll(prog, 'shrine_pedralva_scroll_1', 'unarmed_body_charge');
  assert.equal(scrollRes.unlocked, true);
  assert.ok(prog.discoveredScrollIds.includes('shrine_pedralva_scroll_1'));

  // Slot compatibility & duplicate prevention
  const badSlot = assignUnarmedTechniqueToSlot(prog, 'c', 'unarmed_powerful_hook');
  assert.equal(badSlot.ok, false);
  const moveOk = assignUnarmedTechniqueToSlot(prog, 'x', 'unarmed_body_charge');
  assert.equal(moveOk.ok, true);
  assert.equal(prog.equippedSlots.x, 'unarmed_body_charge');

  // Advanced future hook techniques cannot be unlocked yet
  for (const advId of Object.keys(UNARMED_TECHNIQUE_CATALOG).filter(
    (id) => UNARMED_TECHNIQUE_CATALOG[id]!.tier === 'advanced_hook',
  )) {
    const attempt = unlockUnarmedTechnique(prog, advId, true);
    assert.equal(attempt.unlocked, false);
    assert.equal(hasUnlockedUnarmedTechnique(prog, advId), false);
  }
});

test('Executing unlocked Z/X/C unarmed specials handles chargeable Soco Carregado and keeps unarmed cooldowns isolated from sword', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  assert.equal(unlockUnarmedTechnique(player.unarmed, 'unarmed_powerful_hook', true).unlocked, true);
  assert.equal(unlockUnarmedTechnique(player.unarmed, 'unarmed_spinning_kick', true).unlocked, true);
  assert.equal(unlockUnarmedTechnique(player.unarmed, 'unarmed_charged_punch', true).unlocked, true);

  // Instant [Z] Gancho Poderoso executes and starts unarmed cooldown without touching sword cooldown
  const pressZ = commandSpecialPress(player, 'z');
  assert.equal(pressZ.started, true);
  assert.equal(pressZ.isCharging, false);
  assert.equal(player.special.weaponSet, 'unarmed');
  assert.equal(player.special.activeUnarmedSpec?.id, 'unarmed_powerful_hook');

  for (let i = 0; i < 40; i++) {
    stepPlayerCharacter(player, 0.02, [], { radius: 20 }, []);
  }
  assert.ok(player.special.cooldownsByWeapon.unarmed.z > 0);
  assert.equal(player.special.cooldownsByWeapon.sword.z, 0);

  // Chargeable [C] Soco Carregado enters charging state, charges up cleanly, releases, and damages enemy
  const pressC = commandSpecialPress(player, 'c');
  assert.equal(pressC.started, true);
  assert.equal(pressC.isCharging, true);
  assert.equal(player.special.phase, 'charging');

  for (let i = 0; i < 32; i++) {
    stepPlayerCharacter(player, 0.02, [], { radius: 20 }, []);
  }
  assert.ok(player.special.chargeRatio > 0.5, `Expected chargeRatio > 0.5, got ${player.special.chargeRatio}`);
  assert.equal(commandSpecialRelease(player, 'c'), true);

  const enemy = createEnemyFromArchetype(
    'skirmisher-special-c',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: player.movement.x, z: player.movement.z + 1.5 },
    [],
  );

  let hitByC = false;
  for (let i = 0; i < 35; i++) {
    const ev = stepCombatSimulation(player, [enemy], 0.02, [], { radius: 20 }, [], () => 0, {
      projectiles: createProjectileWorld(),
      suppressCrits: true,
    });
    if (ev.playerSpecialHitEnemy?.key === 'c') {
      hitByC = true;
    }
  }
  assert.equal(hitByC, true, 'Charged Soco Carregado [C] must connect on release');
  assert.ok(enemy.hp < enemy.maxHp);
});

test('Enemy balance: unarmed strikes deal noticeably less damage vs armored heavy Sentinels than light skirmishers, and tools/weapons swap cleanly', () => {
  const lightPlayer = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);
  const heavyPlayer = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);

  const lightEnemy = createEnemyFromArchetype(
    'light-enemy',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: 0, z: 1.25 },
    [],
  );
  const heavyEnemy = createSentinelEnemy({ x: 0, z: 1.25 }, 0.48, [], 'heavy-enemy');

  commandAttack(lightPlayer);
  commandAttack(heavyPlayer);
  for (let i = 0; i < 20; i++) {
    stepCombatSimulation(lightPlayer, [lightEnemy], 0.016, [], { radius: 20 }, [], () => 0, {
      projectiles: createProjectileWorld(),
      suppressCrits: true,
    });
    stepCombatSimulation(heavyPlayer, [heavyEnemy], 0.016, [], { radius: 20 }, [], () => 0, {
      projectiles: createProjectileWorld(),
      suppressCrits: true,
    });
  }

  const dmgLight = lightEnemy.maxHp - lightEnemy.hp;
  const dmgHeavy = heavyEnemy.maxHp - heavyEnemy.hp;
  assert.ok(dmgLight > dmgHeavy, `Expected light dmg (${dmgLight}) > heavy armored dmg (${dmgHeavy})`);

  // Equipping stone_pickaxe disables unarmed attacks/guard; unequipping restores unarmed_fists
  addItemToBackpack(lightPlayer.inventory, 'stone_pickaxe', 1);
  setInventorySlotDirect(lightPlayer.inventory, { area: 'hotbar', index: 1 }, { itemId: 'stone_pickaxe', quantity: 1 });
  selectHotbarSlot(lightPlayer.inventory, 1);
  assert.equal(getEffectiveCombatWeaponDefinition(lightPlayer.inventory), null);
  selectHotbarSlot(lightPlayer.inventory, BUILDING_BENCH_SLOT_INDEX);
  assert.equal(getEffectiveCombatWeaponDefinition(lightPlayer.inventory), null);
  selectHotbarSlot(lightPlayer.inventory, 0);
  assert.equal(getEffectiveCombatWeaponDefinition(lightPlayer.inventory)?.id, UNARMED_FISTS_DEF.id);
});

test('Persistence round-trip saves/restores unarmedProgression and safely migrates legacy saves without it', () => {
  const storage = createMemoryStorage();
  const prog = createInitialUnarmedProgressionState();
  recordUnarmedPracticeHit(prog, 14);
  discoverUnarmedScroll(prog, 'scroll_alpha', 'unarmed_knee_strike');
  assignUnarmedTechniqueToSlot(prog, 'x', 'unarmed_knee_strike');

  const inv = serializePlayerInventory(createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG).inventory);

  const saveRes = saveWorldPlayerStateWithResult(
    DEFAULT_WORLD_SEED,
    {
      x: 5,
      y: 2,
      z: -3,
      yaw: 0.2,
      cameraAzimuthDeg: 10,
      hp: 95,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      inventory: inv,
      unarmedProgression: serializeUnarmedProgression(prog),
    },
    storage,
  );
  assert.equal(saveRes.ok, true);

  const loaded = loadWorldPlayerState(DEFAULT_WORLD_SEED, storage);
  assert.ok(loaded);
  const restored = sanitizeUnarmedProgressionState(loaded.unarmedProgression);
  assert.equal(restored.practiceHits, 14);
  assert.equal(hasUnlockedUnarmedTechnique(restored, 'unarmed_powerful_hook'), true);
  assert.equal(hasUnlockedUnarmedTechnique(restored, 'unarmed_knee_strike'), true);
  assert.equal(restored.equippedSlots.z, 'unarmed_powerful_hook');
  assert.equal(restored.equippedSlots.x, 'unarmed_knee_strike');
  assert.deepEqual(restored.discoveredScrollIds, ['scroll_alpha']);

  // Legacy save without unarmedProgression defaults safely to initial 6 starter techniques
  const legacyKey = getWorldPlayerStorageKey(DEFAULT_WORLD_SEED + 77);
  storage.setItem(
    legacyKey,
    JSON.stringify({
      version: WORLD_PLAYER_SAVE_VERSION,
      seed: DEFAULT_WORLD_SEED + 77,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      cameraAzimuthDeg: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      inventory: inv,
      savedAt: 1700000000000,
    }),
  );
  const legacyLoaded = loadWorldPlayerState(DEFAULT_WORLD_SEED + 77, storage);
  assert.ok(legacyLoaded);
  const sanitizedLegacy = sanitizeUnarmedProgressionState(legacyLoaded.unarmedProgression);
  assert.deepEqual(sanitizedLegacy.unlockedIds, [...STARTER_UNARMED_TECHNIQUE_IDS]);
  assert.equal(sanitizedLegacy.equippedSlots.z, null);
});

test('buildEquippedAbilitiesHudView dynamically swaps between unlocked unarmed Z/X/C specials and equipped sword abilities', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.42, [], WORLD_EXPLORATION_CONFIG);

  // Locked initially -> empty ability bar when unarmed
  assert.equal(buildEquippedAbilitiesHudView(player.inventory, player.special, player.unarmed).length, 0);

  // Unlock 2 unarmed specials -> projected into HUD Z and X
  unlockUnarmedTechnique(player.unarmed, 'unarmed_powerful_hook', true);
  unlockUnarmedTechnique(player.unarmed, 'unarmed_spinning_kick', true);
  const unarmedHud = buildEquippedAbilitiesHudView(player.inventory, player.special, player.unarmed);
  assert.equal(unarmedHud.length, 2);
  assert.equal(unarmedHud[0]!.key, 'z');
  assert.equal(unarmedHud[0]!.id, 'unarmed_powerful_hook');
  assert.equal(unarmedHud[1]!.key, 'x');
  assert.equal(unarmedHud[1]!.id, 'unarmed_spinning_kick');

  // Equipping ironbrand_sword switches HUD immediately to sword's 3 specials
  setInventorySlotDirect(player.inventory, { area: 'hotbar', index: 0 }, { itemId: 'ironbrand_sword', quantity: 1 });
  selectHotbarSlot(player.inventory, 0);
  const swordHud = buildEquippedAbilitiesHudView(player.inventory, player.special, player.unarmed);
  assert.equal(swordHud.length, 3);
  assert.equal(swordHud[0]!.id, 'sword_special_z');
});

test('AnimationController drives distinct voxel poses for combo steps 4 & 5, aerial strike, counter attack, and all 5 unarmed Z/X/C styles with empty hands', () => {
  const tex = new THREE.Texture();
  const scene = new THREE.Scene();
  const rig = buildCharacterRig(tex, tex);
  const anim = new AnimationController(scene);
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.36, [], WORLD_EXPLORATION_CONFIG);

  const drive = (state: typeof player.state, setup: () => void) => {
    player.state = state;
    setup();
    for (let i = 0; i < 16; i++) {
      anim.updatePlayerRig(rig, player, 0.03);
    }
    assert.equal(rig.swordPivot.visible, false, `Sword must stay hidden in ${state}`);
  };

  // Step 4: Cotovelada / Gancho
  drive('attack4', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 3;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.06;
  });
  assert.ok(rig.shoulderR.rotation.x < -0.9 && rig.elbowR.rotation.x < -1.2);

  // Step 5: Chute Lateral Finalizador
  drive('attack5', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 4;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.08;
  });
  assert.ok(rig.hipR.rotation.z > 0.5 && rig.spine.rotation.z > 0.25);

  // Aerial Strike
  drive('airAttack', () => {
    player.sword.isAttacking = true;
    player.sword.overrideStep = UNARMED_AERIAL_STRIKE_STEP;
    player.sword.isAerialAttack = true;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.1;
  });
  assert.ok(rig.hipR.rotation.x < -0.8 && rig.hipL.rotation.x < -0.4);

  // Counter Attack
  drive('counterAttack', () => {
    player.sword.isAttacking = true;
    player.sword.overrideStep = UNARMED_COUNTER_STRIKE_STEP;
    player.sword.isAerialAttack = false;
    player.sword.isCounterAttack = true;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.09;
  });
  assert.ok(rig.shoulderR.rotation.x < -1.2 && rig.spine.rotation.y > 0.4);

  // All 5 special animation styles execute cleanly without errors and drive articulated joints
  unlockUnarmedTechnique(player.unarmed, 'unarmed_powerful_hook', false);
  unlockUnarmedTechnique(player.unarmed, 'unarmed_spinning_kick', false);
  unlockUnarmedTechnique(player.unarmed, 'unarmed_knee_strike', false);
  unlockUnarmedTechnique(player.unarmed, 'unarmed_charged_punch', false);
  unlockUnarmedTechnique(player.unarmed, 'unarmed_body_charge', false);

  for (const techId of [
    'unarmed_powerful_hook',
    'unarmed_spinning_kick',
    'unarmed_knee_strike',
    'unarmed_charged_punch',
    'unarmed_body_charge',
  ]) {
    const spec = UNARMED_TECHNIQUE_CATALOG[techId]!.specialSpec!;
    drive('specialZ', () => {
      player.sword.isAttacking = false;
      player.sword.overrideStep = null;
      player.sword.isCounterAttack = false;
      player.special.isExecuting = true;
      player.special.weaponSet = 'unarmed';
      player.special.activeKey = 'z';
      player.special.activeUnarmedSpec = spec;
      player.special.phase = 'active';
      player.special.phaseElapsed = 0.08;
      player.special.isCharging = false;
    });
    const maxJointMove = Math.max(
      Math.abs(rig.shoulderR.rotation.x),
      Math.abs(rig.shoulderL.rotation.x),
      Math.abs(rig.hipR.rotation.x),
      Math.abs(rig.hipR.rotation.z),
      Math.abs(rig.spine.rotation.y),
    );
    assert.ok(maxJointMove > 0.4, `Expected articulated special pose for ${spec.animationStyle}`);
  }

  anim.dispose();
  rig.dispose();
  tex.dispose();
});
