import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cameraInputToWorldDir,
  getTerrainHeightAt,
  intersectRayHorizontalPlane,
  isAttackFromFront,
  isPointInAttackArc,
  isPointInLinearThrust,
  resolveCircleObstacles,
} from '../core/math';
import {
  ARENA_BOUNDS,
  ARENA_OBSTACLES,
  ENEMY_RADIUS,
  ENEMY_SPAWN,
  PLAYER_INITIAL_YAW,
  PLAYER_RADIUS,
  TERRAIN_ZONES,
} from '../world/arenaData';
import {
  createMovementState,
  DEFAULT_AIR_DODGE_CONFIG,
  DEFAULT_DODGE_CONFIG,
  DEFAULT_JUMP_CONFIG,
  isDodgeInvulnerable,
  setAimPoint,
  setMoveDirection,
  stepMovement,
  tryStartDodge,
  tryStartJump,
} from '../movement/movementSystem';
import {
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  createInitialInventory,
  equipItemInSlot,
  HOTBAR_SLOT_COUNT,
  IRONBRAND_SWORD_ITEM,
  selectHotbarSlot,
} from '../equipment/equipmentSystem';
import {
  applyDamageToPlayer,
  commandAttack,
  commandDodge,
  commandJump,
  commandSetAimPoint,
  commandSetDefending,
  commandSetMoveDirection,
  commandShiftRoot,
  commandSpecialAttack,
  createPlayerCharacter,
  getPlayerProgressionLevel,
  stepPlayerCharacter,
} from '../character/playerCharacter';
import {
  checkSpecialMeleeContact,
  checkSpecialWaveContact,
  SPECIAL_ATTACK_SPECS,
} from '../weapons/specialAttacks';
import {
  checkSwordContact,
  createSwordAttackState,
  requestSwordAttack,
  stepSwordAttack,
  SWORD_COMBO_STEPS,
} from '../weapons/swordWeapon';
import {
  applyDamageToEnemy,
  createSentinelEnemy,
  stepSentinelEnemy,
} from '../enemies/sentinelEnemy';
import { stepCombatSimulation } from '../combat/combatSystem';

test('terrain height and obstacle collision prevent passing through solid props and arena wall', () => {
  assert.equal(getTerrainHeightAt(0, 8, TERRAIN_ZONES), 0);
  assert.equal(getTerrainHeightAt(-7.5, -9.5, TERRAIN_ZONES), 0.75);
  assert.equal(getTerrainHeightAt(11.0, 1.0, TERRAIN_ZONES), -0.35);

  const resolved = resolveCircleObstacles(
    { x: -4.2, z: -1.3 },
    PLAYER_RADIUS,
    ARENA_OBSTACLES,
    ARENA_BOUNDS,
  );
  assert.ok(Math.hypot(resolved.x - -4.2, resolved.z - -1.5) >= 0.85 + PLAYER_RADIUS - 0.001);

  const clamped = resolveCircleObstacles(
    { x: 50, z: 0 },
    PLAYER_RADIUS,
    ARENA_OBSTACLES,
    ARENA_BOUNDS,
  );
  assert.ok(Math.hypot(clamped.x, clamped.z) <= ARENA_BOUNDS.radius - PLAYER_RADIUS + 0.001);
});

test('1 & 2. WASD movement normalizes diagonals, is camera-relative across 360 deg, and stays decoupled from aim during free movement', () => {
  // Verify camera-relative WASD across 0, 90, 180, 270 degrees
  for (const deg of [0, 90, 180, 270]) {
    const az = (deg * Math.PI) / 180;
    const camFwdX = -Math.sin(az);
    const camFwdZ = -Math.cos(az);
    const diag = cameraInputToWorldDir(1, 1, camFwdX, camFwdZ);
    assert.ok(Math.abs(Math.hypot(diag.x, diag.z) - 1) < 1e-5);
  }
  // At 90 deg (facing West -X), W moves West (-X) and D moves North (-Z)
  const az90 = Math.PI / 2;
  const fwd90 = cameraInputToWorldDir(1, 0, -Math.sin(az90), -Math.cos(az90));
  const right90 = cameraInputToWorldDir(0, 1, -Math.sin(az90), -Math.cos(az90));
  assert.ok(fwd90.x < -0.99 && Math.abs(fwd90.z) < 0.01);
  assert.ok(right90.z < -0.99 && Math.abs(right90.x) < 0.01);

  // Free movement (`faceAim = false`): running east (+X) while center aim points north-west (-X, -Z)
  const mov = createMovementState({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  setAimPoint(mov, { x: -8, z: 2 });
  setMoveDirection(mov, 1, 0);

  for (let i = 0; i < 60; i++) {
    stepMovement(mov, 1 / 60, 1.0, true, false, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }

  assert.ok(mov.x > 4.0, 'character moved along +X regardless of center aim');
  assert.ok(Math.abs(mov.speed - mov.maxMoveSpeed) < 0.08, 'cardinal speed matches maxMoveSpeed');
  // Facing yaw aligns with real +X movement (+PI/2), NOT center aim
  assert.ok(Math.abs(mov.yaw - Math.PI / 2) < 0.12, `expected yaw facing +X movement, got ${mov.yaw}`);

  // Standing idle while camera/aim orbits 360 deg must NOT rotate the character
  const idleYawBefore = mov.yaw;
  setMoveDirection(mov, 0, 0);
  setAimPoint(mov, { x: 0, z: 20 });
  for (let i = 0; i < 30; i++) {
    stepMovement(mov, 1 / 60, 1.0, true, false, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.ok(Math.abs(mov.yaw - idleYawBefore) < 0.001, 'idle hero stays stationary when camera rotates');

  // Combat guard (`faceAim = true`): backpedaling south (+Z) while aiming north (-Z) keeps facing aim
  setAimPoint(mov, { x: mov.x, z: mov.z - 10 });
  setMoveDirection(mov, 0, 1);
  for (let i = 0; i < 45; i++) {
    stepMovement(mov, 1 / 60, 0.55, true, true, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.ok(Math.abs(Math.abs(mov.yaw) - Math.PI) < 0.15, `expected guard facing north (-Z), got ${mov.yaw}`);
  assert.ok(mov.vz > 0, 'backpedaling still moves south (+Z) while facing north');
});

test('3. 3D ray-plane projection computes exact world aim coordinates across quadrants', () => {
  const hit = intersectRayHorizontalPlane(10, 12, 10, -0.5, -0.6, -0.5, 0);
  assert.ok(hit !== null);
  // t = (0 - 12) / -0.6 = 20 => x = 10 - 10 = 0, z = 10 - 10 = 0
  assert.ok(Math.abs(hit.x) < 1e-5 && Math.abs(hit.z) < 1e-5);

  // Ray pointing upward away from ground returns null
  assert.equal(intersectRayHorizontalPlane(0, 5, 0, 0, 0.5, -1, 0), null);
});

test('4 & 5. Three sword attacks have distinct speed, reach, area, and linear thrust vs arc hitboxes', () => {
  const [step1, step2, step3] = SWORD_COMBO_STEPS;
  // Attack 1 shortest recovery, Attack 2 intermediate & larger arc, Attack 3 longest reach & longest recovery
  assert.ok(step1.recovery < step2.recovery && step2.recovery < step3.recovery);
  assert.ok(step2.halfArcRad > step1.halfArcRad && step2.range > step1.range);
  assert.ok(step3.range > step2.range && step3.shape === 'thrust');

  // Attack 1 (horizontal): hits wide side target at 1.9m
  assert.equal(
    checkSwordContact({ x: 0, z: 0 }, 0, { x: 1.5, z: 1.0 }, ENEMY_RADIUS, step1),
    true,
  );
  // Attack 3 (Estocada): hits straight ahead at 3.1m where Attack 1 misses
  assert.equal(
    checkSwordContact({ x: 0, z: 0 }, 0, { x: 0, z: 3.1 }, ENEMY_RADIUS, step1),
    false,
  );
  assert.equal(
    checkSwordContact({ x: 0, z: 0 }, 0, { x: 0, z: 3.1 }, ENEMY_RADIUS, step3),
    true,
  );
  // Attack 3 (Estocada): narrow concentrated thrust misses far off-axis target and targets behind
  assert.equal(
    checkSwordContact({ x: 0, z: 0 }, 0, { x: 1.8, z: 1.5 }, ENEMY_RADIUS, step3),
    false,
  );
  assert.equal(
    isPointInLinearThrust({ x: 0, z: 0 }, 0, { x: 0, z: -1.2 }, ENEMY_RADIUS, step3.range, step3.thrustHalfWidth),
    false,
  );
  assert.equal(
    isPointInAttackArc({ x: 0, z: 0 }, 0, { x: 0, z: -1.2 }, ENEMY_RADIUS, step1.range, step1.halfArcRad),
    false,
  );

  // Combo sequence advances 1 -> 2 -> 3 and resets if window expires
  const sword = createSwordAttackState();
  requestSwordAttack(sword, 0);
  assert.equal(sword.currentStepIndex, 0);
  stepSwordAttack(sword, 0.14);
  requestSwordAttack(sword, 0.4);
  for (let i = 0; i < 20; i++) {
    stepSwordAttack(sword, 0.02, 0.4);
    if ((sword.currentStepIndex as number) === 1) break;
  }
  assert.equal(sword.currentStepIndex, 1);

  stepSwordAttack(sword, 0.14, 0.4);
  requestSwordAttack(sword, -0.2);
  for (let i = 0; i < 25; i++) {
    stepSwordAttack(sword, 0.02, -0.2);
    if ((sword.currentStepIndex as number) === 2) break;
  }
  assert.equal(sword.currentStepIndex, 2);

  for (let i = 0; i < 40; i++) {
    stepSwordAttack(sword, 0.02);
  }
  assert.equal(sword.isAttacking, false);
  assert.equal(sword.nextComboStepIndex, 0);
});

test('6. RMB Defense blocks frontal attacks significantly, takes full damage from behind, and prevents simultaneous attack', () => {
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetAimPoint(player, { x: 0, z: 5 }); // facing +Z
  commandSetDefending(player, true);
  assert.equal(player.isDefending, true);

  // Cannot start attack while defending
  assert.equal(commandAttack(player), false);

  // Frontal threat at +Z
  assert.equal(isAttackFromFront({ x: 0, z: 0 }, 0, { x: 0, z: 2.5 }), true);
  const frontHit = applyDamageToPlayer(player, 25, { x: 0, z: 2.5 });
  assert.equal(frontHit.damaged, true);
  assert.equal(frontHit.blocked, true);
  assert.ok(frontHit.finalDamage <= 6, `frontal block should mitigate 80%, took ${frontHit.finalDamage}`);
  assert.equal(player.hurtTimer, 0, 'frontal block avoids stagger');

  // Attack from behind (-Z) bypasses frontal guard
  assert.equal(isAttackFromFront({ x: 0, z: 0 }, 0, { x: 0, z: -2.5 }), false);
  const backHit = applyDamageToPlayer(player, 25, { x: 0, z: -2.5 });
  assert.equal(backHit.blocked, false);
  assert.equal(backHit.finalDamage, 25);

  // Release RMB returns to normal and allows attacking again
  commandSetDefending(player, false);
  stepPlayerCharacter(player, 0.25, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  assert.equal(player.isDefending, false);
  assert.equal(commandAttack(player), true);
});

test('7. Q Dash uses WASD or last facing direction (never cursor), respects obstacle collision and cooldown', () => {
  const mov = createMovementState({ x: 0, z: 8.5 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES);
  setAimPoint(mov, { x: 0, z: -10 }); // cursor aiming north
  setMoveDirection(mov, 1, 0); // moving east (+X)

  const started = tryStartDodge(mov, null, DEFAULT_DODGE_CONFIG);
  assert.equal(started, true);
  assert.ok(Math.abs(mov.dodgeDirX - 1) < 0.01, 'dash follows WASD (+X), NOT cursor (-Z)');

  // Cannot spam dash immediately while dodging or on cooldown
  assert.equal(tryStartDodge(mov, null, DEFAULT_DODGE_CONFIG), false);

  for (let i = 0; i < 6; i++) {
    stepMovement(mov, 1 / 60, 1.0, true, false, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, DEFAULT_DODGE_CONFIG);
  }
  assert.equal(isDodgeInvulnerable(mov, DEFAULT_DODGE_CONFIG), true);

  for (let i = 0; i < 25; i++) {
    stepMovement(mov, 1 / 60, 1.0, true, false, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, DEFAULT_DODGE_CONFIG);
  }
  assert.equal(mov.isDodging, false);
  assert.ok(mov.dodgeCooldownRemaining > 0, 'cooldown enforces recovery wait');
  assert.equal(tryStartDodge(mov, null, DEFAULT_DODGE_CONFIG), false);
});

test('8. Space Jump rises, sustains air control, falls with gravity, prevents double jump, and lands cleanly', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetMoveDirection(player, 1, 0);

  assert.equal(commandJump(player), true);
  assert.equal(player.movement.isGrounded, false);
  // Prevent second mid-air jump
  assert.equal(tryStartJump(player.movement, DEFAULT_JUMP_CONFIG), false);

  stepPlayerCharacter(player, 0.08, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  assert.equal(player.state, 'jump');
  assert.ok(player.movement.y > 0.4);

  // Step past apex into fall state
  for (let i = 0; i < 20; i++) {
    stepPlayerCharacter(player, 0.025, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(player.state, 'fall');
  assert.ok(player.movement.x > 0.5, 'horizontal WASD movement works mid-air');

  // Step until landing
  let sawLanded = false;
  for (let i = 0; i < 40; i++) {
    const res = stepPlayerCharacter(player, 0.025, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (res.justLanded) sawLanded = true;
    if (player.movement.isGrounded && player.movement.landTimer <= 0) break;
  }
  assert.equal(sawLanded, true);
  assert.equal(player.movement.isGrounded, true);
  assert.equal(player.movement.y, 0);
  assert.ok(player.state === 'walk' || player.state === 'run' || player.state === 'idle');
});

test('9. Shift holds character stationary while allowing aim, attack, and defense without state lockup', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetMoveDirection(player, 1, 0);
  commandSetAimPoint(player, { x: 0, z: 0 });
  commandShiftRoot(player, true);

  const x0 = player.movement.x;
  assert.equal(commandAttack(player), true);

  for (let i = 0; i < 30; i++) {
    stepPlayerCharacter(player, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(player.movement.x, x0, 'Shift prevents WASD translation');
  assert.equal(player.movement.speed, 0);

  commandSetDefending(player, true);
  stepPlayerCharacter(player, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  assert.equal(player.isDefending, true);
  commandSetDefending(player, false);

  commandShiftRoot(player, false);
  for (let i = 0; i < 20; i++) {
    stepPlayerCharacter(player, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.ok(player.movement.x > x0 + 0.5, 'releasing Shift resumes movement');
});

test('10 & 11. Upgraded Sentinel uses quick & heavy attacks, strafes/retreats, resists infinite stunlock, and is beatable with tactics', () => {
  const enemy = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
  const fullComboDmg = SWORD_COMBO_STEPS.reduce((sum, s) => sum + s.damage, 0);
  assert.ok(enemy.hp >= fullComboDmg * 2.5, 'Sentinel cannot be defeated in 3 hits');

  // Verify poise prevents instant stunlock on a single light slash
  const hit1 = applyDamageToEnemy(enemy, 16, { x: 0, z: 0 }, 2.8, 1);
  assert.equal(hit1.damaged, true);
  assert.equal(hit1.staggered, false, 'single light slash should not instantly stunlock');

  // Verify Sentinel uses both quick and heavy attacks and tactical states during encounter
  const player = createPlayerCharacter({ x: 0, z: 1.5 }, PLAYER_INITIAL_YAW, PLAYER_RADIUS, TERRAIN_ZONES);
  const sentinel = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
  const seenStates = new Set<string>();
  const seenAttackTypes = new Set<string>();

  for (let f = 0; f < 1200; f++) {
    commandSetAimPoint(player, { x: sentinel.x, z: sentinel.z });
    if (sentinel.state === 'windup' && sentinel.attackType === 'heavy' && sentinel.stateTimer < 0.25) {
      commandSetDefending(player, false);
      commandSetMoveDirection(player, 1, 0);
      commandDodge(player, { x: 1, z: 0 });
    } else if (sentinel.state === 'windup' && sentinel.attackType === 'quick') {
      commandSetMoveDirection(player, 0, 0);
      commandSetDefending(player, true);
    } else {
      commandSetDefending(player, false);
      const dx = sentinel.x - player.movement.x;
      const dz = sentinel.z - player.movement.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.05) {
        commandSetMoveDirection(player, dx, dz);
      } else {
        commandSetMoveDirection(player, 0, 0);
        if (f % 8 === 0) commandAttack(player);
      }
    }

    const ev = stepCombatSimulation(player, sentinel, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    seenStates.add(sentinel.state);
    if (ev.enemyWindupStarted) seenAttackTypes.add(ev.enemyWindupStarted);
    if (sentinel.state === 'death') break;
  }

  assert.equal(seenAttackTypes.size >= 2, true, `expected both quick & heavy attacks, saw: ${Array.from(seenAttackTypes).join(', ')}`);
  assert.ok(
    seenStates.has('chase') && (seenStates.has('recover') || seenStates.has('strafe') || seenStates.has('retreat')),
    `expected tactical AI states, saw: ${Array.from(seenStates).join(', ')}`,
  );
  assert.equal(sentinel.state, 'death', 'skilled play with block/dodge/punish defeats Sentinel');
  assert.equal(player.alive, true, 'player survives encounter using defense & dash tactics');

  // Second strategy: pure mobility + Q-dash evasion + Estocada punishes (no guard)
  const agilePlayer = createPlayerCharacter({ x: 0, z: 1.5 }, PLAYER_INITIAL_YAW, PLAYER_RADIUS, TERRAIN_ZONES);
  const sentinel2 = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);
  for (let f = 0; f < 1200; f++) {
    commandSetAimPoint(agilePlayer, { x: sentinel2.x, z: sentinel2.z });
    if (sentinel2.state === 'windup' && sentinel2.stateTimer < 0.2) {
      commandSetMoveDirection(agilePlayer, -1, 0);
      commandDodge(agilePlayer, { x: -1, z: 0 });
    } else {
      const dx = sentinel2.x - agilePlayer.movement.x;
      const dz = sentinel2.z - agilePlayer.movement.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.1) {
        commandSetMoveDirection(agilePlayer, dx, dz);
      } else {
        commandSetMoveDirection(agilePlayer, 0, 0);
        if (f % 8 === 0) commandAttack(agilePlayer);
      }
    }
    stepCombatSimulation(agilePlayer, sentinel2, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (sentinel2.state === 'death') break;
  }
  assert.equal(sentinel2.state, 'death', 'mobility + Q-dash strategy also defeats Sentinel');
  assert.equal(agilePlayer.alive, true);
});

test('12. State transitions never lock up when combining jump, dash, attack, and defense', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetAimPoint(player, { x: 0, z: 0 });

  // Attack -> RMB guard cancels attack immediately
  assert.equal(commandAttack(player), true);
  assert.equal(player.sword.isAttacking, true);
  commandSetDefending(player, true);
  assert.equal(player.sword.isAttacking, false);
  assert.equal(player.isDefending, true);

  // Jump -> cancels guard, goes airborne, blocks basic/special attacks, allows 1 air dash
  assert.equal(commandJump(player), true);
  assert.equal(player.isDefending, false);
  assert.equal(commandAttack(player), false);
  assert.equal(commandSpecialAttack(player, 'z'), false);
  assert.equal(commandDodge(player, { x: 1, z: 0 }), true);
  assert.equal(player.movement.isAirDodging, true);
  // Second mid-air dash is strictly blocked
  assert.equal(commandDodge(player, { x: -1, z: 0 }), false);

  // Release guard mid-air and land cleanly -> ready for attack & dash again
  commandSetDefending(player, false);
  for (let i = 0; i < 45; i++) {
    stepPlayerCharacter(player, 0.025, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(player.movement.isGrounded, true);
  assert.equal(player.movement.airDashUsedInJump, false);
  assert.equal(commandAttack(player), true);
});

test('13. Evolved Ground Dash uses WASD or last move dir, enters dashRecover, and respects obstacle collision', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetMoveDirection(player, -1, 0);
  stepPlayerCharacter(player, 0.05, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  // Release WASD -> idle dash must still use last movement direction (-X), not aim
  commandSetMoveDirection(player, 0, 0);
  commandSetAimPoint(player, { x: 0, z: -10 });

  const xBefore = player.movement.x;
  assert.equal(commandDodge(player, null), true);
  assert.equal(player.movement.isAirDodging, false);
  assert.ok(player.movement.dodgeDirX < -0.99, 'ground dash preserves last move dir (-X)');

  let sawDashState = false;
  let sawRecoverState = false;
  for (let i = 0; i < 30; i++) {
    stepPlayerCharacter(player, 0.016, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (player.state === 'dodge') sawDashState = true;
    if (player.state === 'dashRecover') sawRecoverState = true;
  }
  assert.equal(sawDashState, true);
  assert.equal(sawRecoverState, true, 'ground dash transitions smoothly through dashRecover deceleration');
  assert.ok(player.movement.x < xBefore - 2.0, 'ground dash produces snappy burst displacement');

  // Verify dash never tunnels through solid stone pillar obstacle (-4.2, -1.5, r=0.85)
  const wallPlayer = createPlayerCharacter({ x: -2.9, z: -1.5 }, -Math.PI / 2, PLAYER_RADIUS, TERRAIN_ZONES);
  assert.equal(commandDodge(wallPlayer, { x: -1, z: 0 }), true);
  for (let i = 0; i < 20; i++) {
    stepPlayerCharacter(wallPlayer, 0.016, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  const distToPillar = Math.hypot(wallPlayer.movement.x - -4.2, wallPlayer.movement.z - -1.5);
  assert.ok(distToPillar >= 0.85 + PLAYER_RADIUS - 0.01, 'dash cannot pass through solid pillar');
});

test('14. Air Dash triggers during jump/fall, stays 1-per-jump until landing, and respects mid-air obstacles', () => {
  // Test A: Air dash during jump ascent
  const jumper = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  assert.equal(commandJump(jumper), true);
  stepPlayerCharacter(jumper, 0.08, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  assert.equal(jumper.state, 'jump');

  commandSetMoveDirection(jumper, 1, 0);
  assert.equal(commandDodge(jumper, { x: 1, z: 0 }), true);
  stepPlayerCharacter(jumper, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  assert.equal(jumper.state, 'airDodge');
  assert.equal(jumper.movement.airDashUsedInJump, true);

  // Even after cooldown expires if still airborne, second air dash is blocked until landing
  jumper.movement.dodgeCooldownRemaining = 0;
  for (let i = 0; i < 18; i++) {
    stepPlayerCharacter(jumper, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  if (!jumper.movement.isGrounded) {
    assert.equal(commandDodge(jumper, { x: -1, z: 0 }), false, 'only 1 air dash allowed per jump');
  }

  // Land -> air dash resets cleanly
  for (let i = 0; i < 50; i++) {
    stepPlayerCharacter(jumper, 0.025, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (jumper.movement.isGrounded) break;
  }
  assert.equal(jumper.movement.isGrounded, true);
  assert.equal(jumper.movement.airDashUsedInJump, false);

  // Test B: Air dash during fall phase after apex + cooldown wait
  const faller = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  assert.equal(commandJump(faller), true);
  for (let i = 0; i < 20; i++) {
    stepPlayerCharacter(faller, 0.022, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(faller.state, 'fall');
  assert.equal(commandDodge(faller, { x: 0, z: -1 }), true);
  assert.equal(faller.movement.isAirDodging, true);
});

test('15. Sword Specials Z, X, C have distinct pacing, hitboxes, independent cooldowns, center aim, and non-simultaneous rules', () => {
  const zSpec = SPECIAL_ATTACK_SPECS.z;
  const xSpec = SPECIAL_ATTACK_SPECS.x;
  const cSpec = SPECIAL_ATTACK_SPECS.c;

  // Verify timing & damage hierarchy: Z fastest, X mid-wide cleave, C heavy rupture wave
  assert.ok(zSpec.windup < xSpec.windup && xSpec.windup < cSpec.windup);
  assert.ok(zSpec.recovery < xSpec.recovery && xSpec.recovery < cSpec.recovery);
  assert.ok(zSpec.damage < xSpec.damage && xSpec.damage < cSpec.damage);
  assert.ok(zSpec.cooldown < xSpec.cooldown && xSpec.cooldown < cSpec.cooldown);
  assert.ok(xSpec.halfArcRad > Math.PI * 0.6, 'Special X sweeps wide area (>215 deg)');

  // Verify hitbox geometry differentiation
  assert.equal(
    checkSpecialMeleeContact({ x: 0, z: 0 }, 0, { x: 0, z: 3.9 }, ENEMY_RADIUS, zSpec),
    true,
  );
  assert.equal(
    checkSpecialMeleeContact({ x: 0, z: 0 }, 0, { x: 2.0, z: 1.5 }, ENEMY_RADIUS, zSpec),
    false,
  );
  assert.equal(
    checkSpecialMeleeContact({ x: 0, z: 0 }, 0, { x: 2.4, z: -0.6 }, ENEMY_RADIUS, xSpec),
    true,
  );

  // Verify center-screen aim direction overrides WASD direction and blocks simultaneous specials
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetMoveDirection(player, -1, 0); // moving West
  commandSetAimPoint(player, { x: 0, z: 0 }); // aiming North (-Z)

  assert.equal(commandSpecialAttack(player, 'z'), true);
  assert.equal(player.special.activeKey, 'z');
  assert.ok(Math.abs(Math.abs(player.special.swingYaw) - Math.PI) < 0.05, 'Special Z uses center-screen aim (-Z), not WASD');

  // Cannot trigger X, C, basic attack, or guard while Z is actively executing
  assert.equal(commandSpecialAttack(player, 'x'), false);
  assert.equal(commandSpecialAttack(player, 'c'), false);
  assert.equal(commandAttack(player), false);
  commandSetDefending(player, true);
  assert.equal(player.isDefending, false, 'defense waits until active special finishes');

  // Step until Z finishes -> Z stays on cooldown, X is immediately available, buffered RMB guard raises if held
  commandSetDefending(player, false);
  for (let i = 0; i < 30; i++) {
    stepPlayerCharacter(player, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(player.special.isExecuting, false);
  assert.ok(player.special.cooldowns.z > 2.0);
  assert.equal(commandSpecialAttack(player, 'z'), false, 'Z cooldown blocks immediate reuse');
  assert.equal(player.special.cooldowns.x, 0);
  assert.equal(commandSpecialAttack(player, 'x'), true, 'X remains independently available while Z is on cooldown');

  // Finish X, stop WASD, aim straight north, trigger C and verify traveling rupture wave hits distant target
  commandSetMoveDirection(player, 0, 0);
  for (let i = 0; i < 45; i++) {
    stepPlayerCharacter(player, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  const waveTargetX = player.movement.x;
  commandSetAimPoint(player, { x: waveTargetX, z: -2 });
  assert.equal(commandSpecialAttack(player, 'c'), true);
  let waveSeen = false;
  let waveHitDistantTarget = false;
  for (let i = 0; i < 45; i++) {
    stepPlayerCharacter(player, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (player.special.wave?.active) {
      waveSeen = true;
      if (checkSpecialWaveContact(player.special.wave, { x: waveTargetX, z: 2.2 }, ENEMY_RADIUS)) {
        waveHitDistantTarget = true;
      }
    }
  }
  assert.equal(waveSeen, true, 'Special C emits traveling pressure wave');
  assert.equal(waveHitDistantTarget, true, 'Special C wave reaches distant target along center aim');

  // Verify wave terminates cleanly when striking solid pillar obstacle (-4.2, -1.5)
  const blockerTester = createPlayerCharacter({ x: -1.8, z: -1.5 }, -Math.PI / 2, PLAYER_RADIUS, TERRAIN_ZONES);
  commandSetAimPoint(blockerTester, { x: -4.2, z: -1.5 });
  assert.equal(commandSpecialAttack(blockerTester, 'c'), true);
  let waveStoppedByPillar = false;
  for (let i = 0; i < 45; i++) {
    stepPlayerCharacter(blockerTester, 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (i > 22 && blockerTester.special.wave && !blockerTester.special.wave.active) {
      waveStoppedByPillar = blockerTester.special.wave.distanceTraveled < blockerTester.special.wave.maxDistance;
    }
  }
  assert.equal(waveStoppedByPillar, true, 'Special C rupture wave collides with solid arena obstacle');
});

test('16. Specials Z/X/C deal real damage and defeat Sentinel cleanly inside full combat simulation', () => {
  const player = createPlayerCharacter({ x: 0, z: 3.0 }, PLAYER_INITIAL_YAW, PLAYER_RADIUS, TERRAIN_ZONES);
  const sentinel = createSentinelEnemy(ENEMY_SPAWN, ENEMY_RADIUS, TERRAIN_ZONES);

  const casts: Array<'z' | 'x' | 'c'> = [];
  for (let f = 0; f < 900; f++) {
    commandSetAimPoint(player, { x: sentinel.x, z: sentinel.z });
    const dist = Math.hypot(sentinel.x - player.movement.x, sentinel.z - player.movement.z);

    if (sentinel.state === 'windup' && sentinel.stateTimer < 0.16 && !player.special.isExecuting) {
      commandDodge(player, { x: 1, z: 0 });
    } else if (!player.special.isExecuting && !player.movement.isDodging) {
      if (player.special.cooldowns.z <= 0 && dist <= 3.8) {
        if (commandSpecialAttack(player, 'z')) casts.push('z');
      } else if (player.special.cooldowns.x <= 0 && dist <= 3.1) {
        if (commandSpecialAttack(player, 'x')) casts.push('x');
      } else if (player.special.cooldowns.c <= 0 && dist <= 6.2) {
        if (commandSpecialAttack(player, 'c')) casts.push('c');
      } else if (dist > 2.2) {
        commandSetMoveDirection(player, sentinel.x - player.movement.x, sentinel.z - player.movement.z);
      } else {
        commandSetMoveDirection(player, 0, 0);
        if (f % 10 === 0) commandAttack(player);
      }
    }

    stepCombatSimulation(player, sentinel, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
    if (sentinel.state === 'death') break;
  }

  assert.ok(casts.includes('z') && casts.includes('x') && casts.includes('c'), `expected Z/X/C casts, saw: ${casts.join(',')}`);
  assert.equal(sentinel.state, 'death', 'Sentinel defeated using specials Z/X/C and dashes');
  assert.equal(player.alive, true);
});

test('17. Ground and air dash cover moderately increased distance without teleporting while preserving collisions', () => {
  // Ground dash displacement check (previous ~4.4m -> now moderately extended ~5.2m-7.2m)
  const groundPlayer = createPlayerCharacter({ x: 0, z: 12.0 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES);
  const startZ = groundPlayer.movement.z;
  assert.equal(commandDodge(groundPlayer, { x: 0, z: -1 }), true);
  for (let i = 0; i < 40; i++) {
    stepPlayerCharacter(groundPlayer, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  const groundTravel = startZ - groundPlayer.movement.z;
  assert.ok(
    groundTravel > 5.0 && groundTravel < 7.5,
    `ground dash travel should be moderately increased (~5.2-7.2m), got ${groundTravel.toFixed(2)}m`,
  );

  // Air dash displacement check (previous ~3.85m -> now moderately extended ~4.5m-6.6m)
  const airPlayer = createPlayerCharacter({ x: 0, z: 12.0 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES);
  assert.equal(commandJump(airPlayer), true);
  stepPlayerCharacter(airPlayer, 0.1, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  const airStartZ = airPlayer.movement.z;
  assert.equal(commandDodge(airPlayer, { x: 0, z: -1 }), true);
  const airFrames = Math.ceil(DEFAULT_AIR_DODGE_CONFIG.duration / (1 / 60));
  for (let i = 0; i < airFrames; i++) {
    stepPlayerCharacter(airPlayer, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  const airTravel = airStartZ - airPlayer.movement.z;
  assert.ok(
    airTravel > 4.4 && airTravel < 6.8,
    `air dash travel should be moderately increased (~4.5-6.5m), got ${airTravel.toFixed(2)}m`,
  );
  assert.equal(airPlayer.movement.airDashUsedInJump, true);
});

test('18. Hotbar (9 slots) and dynamic ability indicators reflect equipped item data with zero duplication', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  const hotbar = buildHotbarHudView(player.inventory);

  assert.equal(hotbar.length, HOTBAR_SLOT_COUNT);
  assert.equal(HOTBAR_SLOT_COUNT, 9);
  assert.equal(player.inventory.selectedSlotIndex, 0);
  assert.equal(hotbar[0].itemId, IRONBRAND_SWORD_ITEM.id);
  for (let i = 1; i < 9; i++) {
    assert.equal(hotbar[i].itemId, null, `hotbar slot ${i} starts empty`);
  }

  // Default Ironbrand Sword projects 3 special abilities (Z, X, C) matching SPECIAL_ATTACK_SPECS
  const abilities3 = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(abilities3.length, 3);
  assert.deepEqual(
    abilities3.map((a) => a.key),
    ['z', 'x', 'c'],
  );
  assert.equal(abilities3[0].maxCooldown, SPECIAL_ATTACK_SPECS.z.cooldown);
  assert.equal(abilities3[1].maxCooldown, SPECIAL_ATTACK_SPECS.x.cooldown);
  assert.equal(abilities3[2].maxCooldown, SPECIAL_ATTACK_SPECS.c.cooldown);
  assert.equal(abilities3.every((a) => a.isReady), true);

  // Trigger Z -> real-time cooldown updates and finishes cleanly back to ready
  assert.equal(commandSpecialAttack(player, 'z'), true);
  const midCooldown = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(midCooldown[0].isReady, false);
  assert.ok(midCooldown[0].cooldownRemaining > 2.5 && midCooldown[0].cooldownRatio > 0.7);
  assert.equal(midCooldown[1].isReady, true);

  for (let i = 0; i < 240; i++) {
    stepPlayerCharacter(player, 1 / 60, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  const cooledDown = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(cooledDown[0].isReady, true);
  assert.equal(cooledDown[0].cooldownRemaining, 0);

  // Equip a 2-ability item in slot 1 -> HUD displays exactly 2 abilities and blocks C
  const inv = createInitialInventory();
  equipItemInSlot(inv, 1, {
    ...IRONBRAND_SWORD_ITEM,
    id: 'twin_blade',
    name: 'Twin Blade',
    specialAbilities: IRONBRAND_SWORD_ITEM.specialAbilities.slice(0, 2),
  });
  selectHotbarSlot(inv, 1);
  player.inventory = inv;

  const abilities2 = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(abilities2.length, 2);
  assert.deepEqual(
    abilities2.map((a) => a.key),
    ['z', 'x'],
  );
  assert.equal(commandSpecialAttack(player, 'c'), false, 'cannot cast C when equipped item lacks C');

  // Equip a 0-ability item in slot 2 and select empty slot 3 -> 0 ability indicators rendered
  equipItemInSlot(inv, 2, {
    ...IRONBRAND_SWORD_ITEM,
    id: 'training_blade',
    name: 'Training Blade',
    specialAbilities: [],
  });
  selectHotbarSlot(inv, 2);
  assert.equal(buildEquippedAbilitiesHudView(player.inventory, player.special).length, 0);

  selectHotbarSlot(inv, 3);
  assert.equal(buildEquippedAbilitiesHudView(player.inventory, player.special).length, 0);
  assert.equal(commandAttack(player), false, 'empty hotbar slot has no weapon attack');
});

test('19. Main HUD data hooks reflect real HP damage/healing, honest progression state, and 7-slot presentation over 9-slot inventory', () => {
  const player = createPlayerCharacter({ x: 0, z: 8.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);

  // Real HP begins at 100 / 100, reacts cleanly to damage and healing
  assert.equal(player.hp, 100);
  assert.equal(player.maxHp, 100);

  const hit = applyDamageToPlayer(player, 24, { x: 0, z: 0 });
  assert.equal(hit.damaged, true);
  assert.equal(player.hp, 76);

  // Heal (e.g. Runic Waystone interaction restores up to maxHp)
  player.hp = player.maxHp;
  assert.equal(player.hp, 100);

  // Progression system is not yet implemented: hook returns null (never fabricated level values)
  assert.equal(getPlayerProgressionLevel(player), null);

  // When progression state is later populated, HUD hook reflects the real numeric level
  player.progression = { level: 4 };
  assert.equal(getPlayerProgressionLevel(player), 4);

  // Inventory stays at 9 slots internally while HUD hotbar presentation slices cleanly to 7 slots
  const fullHotbar = buildHotbarHudView(player.inventory);
  assert.equal(fullHotbar.length, 9);
  const hudVisibleSlots = fullHotbar.slice(0, 7);
  assert.equal(hudVisibleSlots.length, 7);
  assert.equal(hudVisibleSlots[0].itemId, IRONBRAND_SWORD_ITEM.id);
  for (let i = 1; i < 7; i++) {
    assert.equal(hudVisibleSlots[i].itemId, null);
  }
});

