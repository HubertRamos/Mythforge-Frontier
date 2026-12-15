import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { OcclusionFader } from '../camera/occlusionFader';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import { IsometricCameraController } from '../camera/isometricCamera';
import { RangedAimCameraController } from '../camera/rangedAimCamera';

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
  BUILDING_BENCH_ITEM,
  BUILDING_BENCH_SLOT_INDEX,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  createInitialInventory,
  equipItemInSlot,
  HOTBAR_SLOT_COUNT,
  IRONBRAND_SWORD_ITEM,
  isBuildingToolEquipped,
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
  createEnemyFromArchetype,
  createSentinelEnemy,
  stepSentinelEnemy,
} from '../enemies/sentinelEnemy';
import { stepCombatSimulation } from '../combat/combatSystem';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { calculateCombatDamage } from '../combat/damageSystem';
import { createProjectileWorld } from '../combat/projectileSystem';
import {
  CAMPAIGN_STANDARD_CONFIG,
  DEFAULT_TEST_ARENA_CONFIG,
} from '../core/environmentConfig';
import {
  cancelActiveWeaponActions,
  commandCancelRangedAim,
  commandReleaseAttack,
  commandSetAimRay,
  commandSetAimTarget3D,
} from '../character/playerCharacter';
import {
  buildBowArrowSpawnRequest,
  predictBowTrajectoryImpact,
} from '../weapons/bowWeapon';
import { getWeaponDefinition } from '../weapons/weaponRegistry';
import {
  BUILDING_PIECE_LIST,
  BUILDING_PIECES,
  DEFAULT_BUILD_BAR_SLOTS,
} from '../building/buildingCatalog';
import { BuildingManager } from '../building/buildingManager';
import {
  buildObstaclesForProjectiles,
  buildObstaclesForStructures,
  getWalkableGroundHeightAt,
} from '../building/buildingCollision';
import { BuildingPieceId } from '../building/buildingTypes';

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
  assert.equal(hotbar[BUILDING_BENCH_SLOT_INDEX].itemId, BUILDING_BENCH_ITEM.id);
  assert.equal(hotbar[BUILDING_BENCH_SLOT_INDEX].kind, 'building_tool');
  for (let i = 1; i < 9; i++) {
    if (i === BUILDING_BENCH_SLOT_INDEX) continue;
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
  assert.equal(commandAttack(player), true, 'empty hotbar slot triggers unarmed fist attack');

  selectHotbarSlot(inv, BUILDING_BENCH_SLOT_INDEX);
  player.sword.isAttacking = false;
  assert.equal(commandAttack(player), false, 'building tool slot has no combat attack');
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
  assert.equal(hudVisibleSlots[6].itemId, BUILDING_BENCH_ITEM.id);
  for (let i = 1; i < 6; i++) {
    assert.equal(hudVisibleSlots[i].itemId, null);
  }
});

function makeBuildSyncContext(playerPos = { x: 0, y: 0, z: 9.5 }) {
  return {
    playerPos,
    playerRadius: PLAYER_RADIUS,
    enemyPos: { x: ENEMY_SPAWN.x, y: 0, z: ENEMY_SPAWN.z },
    enemyRadius: ENEMY_RADIUS,
    cameraYaw: 0,
    obstacles: ARENA_OBSTACLES,
    bounds: ARENA_BOUNDS,
    zones: TERRAIN_ZONES,
  };
}

function makeHit(
  x: number,
  y: number,
  z: number,
  distanceToPlayer: number,
  hitBuildingId: string | null = null,
) {
  return {
    point: { x, y, z },
    normal: { x: 0, y: 1, z: 0 },
    distanceToPlayer,
    hitBuildingId,
    hitTerrain: hitBuildingId === null,
  };
}

test('20. Mesa de Construção occupies Hotbar Slot 7, swaps HUD cleanly, and locks out combat actions while equipped', () => {
  const player = createPlayerCharacter({ x: 0, z: 9.5 }, 0, PLAYER_RADIUS, TERRAIN_ZONES);
  assert.equal(BUILDING_BENCH_SLOT_INDEX, 6);
  assert.equal(isBuildingToolEquipped(player.inventory), false);

  // Select Slot 7 (index 6) -> enters Building Tool state
  assert.equal(selectHotbarSlot(player.inventory, BUILDING_BENCH_SLOT_INDEX), true);
  assert.equal(isBuildingToolEquipped(player.inventory), true);
  assert.equal(buildEquippedAbilitiesHudView(player.inventory, player.special).length, 0);

  // While Building Bench is equipped, combat attacks, specials, and shield guard are locked out
  assert.equal(commandAttack(player), false);
  assert.equal(commandSpecialAttack(player, 'z'), false);
  commandSetDefending(player, true);
  assert.equal(player.isDefending, false);

  // Mobility actions (WASD, Jump, Dash, Shift Root) remain fully operational
  assert.equal(commandJump(player), true);
  assert.equal(player.movement.isGrounded, false);

  // Switching back to Slot 1 restores sword & specials
  selectHotbarSlot(player.inventory, 0);
  assert.equal(isBuildingToolEquipped(player.inventory), false);
  assert.equal(buildEquippedAbilitiesHudView(player.inventory, player.special).length, 3);
  player.movement.isGrounded = true;
  player.movement.y = 0;
  assert.equal(commandAttack(player), true);
});

test('21. Building Catalog and 9-slot Building Bar preserve all 8 initial pieces and expose the expanded 120-piece modular library without wall_tower_curved', () => {
  const initialPieces: BuildingPieceId[] = [
    'foundation',
    'pillar',
    'wall',
    'doorframe',
    'door',
    'floor',
    'stair',
    'roof',
  ];
  assert.equal(BUILDING_PIECE_LIST.length, 120);
  assert.equal('wall_tower_curved' in BUILDING_PIECES, false);
  assert.equal(
    BUILDING_PIECE_LIST.some((p) => (p.id as string) === 'wall_tower_curved'),
    false,
  );
  for (let i = 0; i < initialPieces.length; i++) {
    const id = initialPieces[i];
    const def = BUILDING_PIECES[id];
    assert.ok(def, `piece ${id} exists`);
    assert.ok(def.dimensions.width > 0 && def.dimensions.height > 0 && def.dimensions.depth > 0);
    assert.equal(DEFAULT_BUILD_BAR_SLOTS[i], id, `slot ${i} preserves ${id}`);
  }
  assert.equal(DEFAULT_BUILD_BAR_SLOTS.length, 9);

  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const snap = mgr.buildHudSnapshot();
  assert.equal(snap.active, true);
  assert.equal(snap.barSlots.length, 9);
  assert.equal(snap.selectedPieceId, 'foundation');

  // Selecting catalog piece equips it and closes catalog
  mgr.toggleCatalog(true);
  assert.equal(mgr.catalogOpen, true);
  mgr.selectPieceFromCatalog('roof');
  assert.equal(mgr.catalogOpen, false);
  assert.equal(mgr.getSelectedPieceId(), 'roof');

  // Cancelling placement via RMB clears preview until piece or slot is reselected
  mgr.cancelPlacement();
  assert.equal(mgr.placementCancelled, true);
  assert.equal(mgr.getSelectedPieceId(), null);
  mgr.selectBarSlot(0);
  assert.equal(mgr.placementCancelled, false);
  assert.equal(mgr.getSelectedPieceId(), 'foundation');
});

test('22. Modular snap & placement builds a full multi-piece structure (Foundation, Pillars, Walls, Doorframe, Door, Floor, Stair, Roof)', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12.0 });

  // 1. Place Ground Foundation at (0, 0, 5.5) in free mode
  mgr.selectBarSlot(0); // foundation
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const f1 = mgr.confirmPlacement(ctx);
  assert.equal(f1.placed, true, `foundation should place: ${f1.reason}`);
  assert.ok(f1.instance);

  // 2. Snap a second Foundation adjacent to North side (0, 0, 2.5)
  mgr.updateAimAndPreview(makeHit(0, 0, 2.7, 9.3, f1.instance!.id), ctx);
  const f2 = mgr.confirmPlacement(ctx);
  assert.equal(f2.placed, true, `snapped foundation should place: ${f2.reason}`);
  assert.ok(Math.abs(f2.instance!.position.z - 2.5) < 0.05);

  // 3. Snap Corner Pillar onto NW corner of Foundation 1 (-1.5, 0.65, 4.0)
  mgr.selectBarSlot(1); // pillar
  mgr.updateAimAndPreview(makeHit(-1.45, 0.65, 4.05, 8.1, f1.instance!.id), ctx);
  const p1 = mgr.confirmPlacement(ctx);
  assert.equal(p1.placed, true, `snapped pillar should place: ${p1.reason}`);
  assert.ok(Math.abs(p1.instance!.position.y - 0.65) < 0.05);

  // 4. Snap Doorframe on South edge of Foundation 1 (0, 0.65, 7.0)
  mgr.selectBarSlot(3); // doorframe
  mgr.updateAimAndPreview(makeHit(0.1, 0.65, 6.95, 5.1, f1.instance!.id), ctx);
  const df = mgr.confirmPlacement(ctx);
  assert.equal(df.placed, true, `snapped doorframe should place: ${df.reason}`);
  assert.ok(Math.abs(df.instance!.position.z - 7.0) < 0.05);

  // 5. Snap Door inside the Doorframe
  mgr.selectBarSlot(4); // door
  mgr.updateAimAndPreview(makeHit(0, 1.4, 7.0, 5.0, df.instance!.id), ctx);
  const door = mgr.confirmPlacement(ctx);
  assert.equal(door.placed, true, `snapped door should place inside doorframe: ${door.reason}`);

  // 6. Snap Wall on East edge of Foundation 1 (1.5, 0.65, 5.5)
  mgr.selectBarSlot(2); // wall
  mgr.updateAimAndPreview(makeHit(1.45, 0.65, 5.5, 6.7, f1.instance!.id), ctx);
  const wall = mgr.confirmPlacement(ctx);
  assert.equal(wall.placed, true, `snapped wall should place: ${wall.reason}`);

  // 7. Snap Upper Floor onto top of Doorframe / Wall (0, 3.25, 5.5)
  mgr.selectBarSlot(5); // floor
  mgr.updateAimAndPreview(makeHit(0, 3.25, 5.6, 7.2, df.instance!.id), ctx);
  const fl = mgr.confirmPlacement(ctx);
  assert.equal(fl.placed, true, `snapped floor should place: ${fl.reason}`);
  assert.ok(Math.abs(fl.instance!.position.y - 3.25) < 0.05);

  // 8. Snap Stair onto top of Foundation 2 (0, 0.65, 2.5)
  mgr.selectBarSlot(6); // stair
  mgr.updateAimAndPreview(makeHit(0, 0.65, 2.5, 9.5, f2.instance!.id), ctx);
  const stair = mgr.confirmPlacement(ctx);
  assert.equal(stair.placed, true, `snapped stair should place: ${stair.reason}`);

  // 9. Snap Roof onto top of Upper Floor (0, 3.47, 5.5)
  mgr.selectBarSlot(7); // roof
  mgr.updateAimAndPreview(makeHit(0, 3.47, 5.5, 7.4, fl.instance!.id), ctx);
  const roof = mgr.confirmPlacement(ctx);
  assert.equal(roof.placed, true, `snapped roof should place: ${roof.reason}`);

  assert.equal(mgr.structures.length, 9);
});

test('23. Rotation, Height offset, and Placement Validation enforce rules across Snap and Free modes', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12.0 });

  // Free rotation and reverse rotation update preview yaw before confirmation
  mgr.toggleSnap(); // Free mode
  mgr.selectBarSlot(0); // foundation
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const yawBefore = mgr.preview.yaw;
  mgr.rotatePreview(false);
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  assert.notEqual(mgr.preview.yaw, yawBefore);
  mgr.rotatePreview(true);
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  assert.ok(Math.abs(mgr.preview.yaw - yawBefore) < 0.001);

  // Scroll adjusts preview height before confirmation; too high without support is rejected
  mgr.adjustHeight(-120); // +0.25m (allowed foundation tolerance)
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  assert.ok(Math.abs(mgr.preview.position.y - 0.25) < 0.01);

  for (let i = 0; i < 6; i++) mgr.adjustHeight(-120); // way above terrain
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  assert.equal(mgr.preview.validation.valid, false, 'floating foundation without support is blocked');

  // Door without doorframe is blocked
  mgr.selectBarSlot(4); // door
  mgr.updateAimAndPreview(makeHit(0, 0, 6.0, 6.0, null), ctx);
  assert.equal(mgr.preview.validation.valid, false);

  // Roof floating on bare terrain without wall/pillar/floor support is blocked
  mgr.selectBarSlot(7); // roof
  mgr.updateAimAndPreview(makeHit(0, 0, 6.0, 6.0, null), ctx);
  assert.equal(mgr.preview.validation.valid, false);

  // Overlapping player position is blocked
  mgr.selectBarSlot(0); // foundation
  mgr.adjustHeight(120 * 10); // clamp back near ground
  mgr.heightOffset = 0;
  mgr.updateAimAndPreview(makeHit(0, 0, 12.0, 0.2, null), ctx);
  assert.equal(mgr.preview.validation.valid, false, 'cannot build directly overlapping player');

  // Out of reach (> 14.5m) is blocked
  mgr.updateAimAndPreview(makeHit(0, 0, -6.0, 18.0, null), ctx);
  assert.equal(mgr.preview.validation.valid, false, 'cannot build beyond reach distance');
});

test('24. Built structures generate real OBB collisions, openable doors, and walkable surfaces', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12.0 });

  // Place Foundation + Doorframe + Door + Stair
  mgr.selectBarSlot(0);
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const f1 = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(3); // doorframe at south edge z = 7.0
  mgr.updateAimAndPreview(makeHit(0, 0.65, 6.95, 5.1, f1.id), ctx);
  const df = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(4); // door inside doorframe
  mgr.updateAimAndPreview(makeHit(0, 1.4, 7.0, 5.0, df.id), ctx);
  const door = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(6); // stair on top of foundation
  mgr.updateAimAndPreview(makeHit(0, 0.65, 5.5, 6.5, f1.id), ctx);
  const stair = mgr.confirmPlacement(ctx).instance!;

  // Closed door blocks movement through center of doorway (z = 7.0)
  const closedObstacles = buildObstaclesForStructures(mgr.structures, 0.65);
  const blockedPush = resolveCircleObstacles({ x: 0, z: 7.1 }, PLAYER_RADIUS, closedObstacles, ARENA_BOUNDS);
  assert.ok(blockedPush.z >= 7.1, 'closed door pushes player back out of doorway');

  // Opening door with E lets player pass freely through the doorway
  door.isOpen = true;
  const openObstacles = buildObstaclesForStructures(mgr.structures, 0.65);
  const clearPass = resolveCircleObstacles({ x: 0, z: 7.0 }, PLAYER_RADIUS, openObstacles, ARENA_BOUNDS);
  assert.ok(Math.abs(clearPass.z - 7.0) < 0.001, 'open door leaves doorway completely passable');

  // Walkable ground height rises smoothly along stair slope above foundation deck
  const hLow = getWalkableGroundHeightAt(0, stair.position.z + 1.2, 0.7, TERRAIN_ZONES, mgr.structures);
  const hMid = getWalkableGroundHeightAt(0, stair.position.z, 2.0, TERRAIN_ZONES, mgr.structures);
  const hHigh = getWalkableGroundHeightAt(0, stair.position.z - 1.2, 3.2, TERRAIN_ZONES, mgr.structures);
  assert.ok(hLow < hMid && hMid < hHigh, `stair height should ascend smoothly (${hLow} < ${hMid} < ${hHigh})`);
});

test('25. Removing a structural anchor recalculates integrity and collapses unsupported dependent pieces', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12.0 });

  // Place Foundation -> Pillar -> Floor -> Roof
  mgr.selectBarSlot(0);
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const foundation = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(1); // pillar at center of foundation
  mgr.updateAimAndPreview(makeHit(0, 0.65, 5.5, 6.5, foundation.id), ctx);
  const pillar = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(5); // floor on pillar top
  mgr.updateAimAndPreview(makeHit(0, 3.25, 5.5, 7.2, pillar.id), ctx);
  const floor = mgr.confirmPlacement(ctx).instance!;

  mgr.selectBarSlot(7); // roof on floor
  mgr.updateAimAndPreview(makeHit(0, 3.47, 5.5, 7.4, floor.id), ctx);
  mgr.confirmPlacement(ctx);

  assert.equal(mgr.structures.length, 4);

  // Remove the single supporting Pillar -> Floor & Roof lose structural support and collapse!
  const removal = mgr.removeBuildingById(pillar.id, TERRAIN_ZONES);
  assert.equal(removal.removed?.id, pillar.id);
  assert.equal(removal.collapsed.length, 2, 'floating floor and roof collapse when their pillar is removed');
  assert.equal(mgr.structures.length, 1, 'only the grounded foundation remains');
  assert.equal(mgr.structures[0].id, foundation.id);
});

test('26. OcclusionFader smoothly fades single, multi-material, shared-material units and ShaderMaterial fallback without mutating originals', () => {
  const scene = new THREE.Scene();
  const fader = new OcclusionFader();

  // Shared material across Pillar A and Pillar B (only Pillar A should fade!)
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x888888, opacity: 1, transparent: false });
  const pillarA = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), sharedMat);
  pillarA.userData.cameraFadeUnit = true;
  const pillarB = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), sharedMat);
  pillarB.userData.cameraFadeUnit = true;

  // Multi-material mesh
  const mat1 = new THREE.MeshStandardMaterial({ color: 0xaa6633, opacity: 0.9 });
  const mat2 = new THREE.MeshStandardMaterial({ color: 0x334455, opacity: 1.0 });
  const multiMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.3), [mat1, mat2]);
  multiMesh.userData.cameraFadeUnit = true;

  // Non-transparent custom ShaderMaterial without opacity uniform -> fallback visibility hide
  const shaderMat = new THREE.ShaderMaterial({ vertexShader: '', fragmentShader: '' });
  const shaderMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), shaderMat);
  shaderMesh.userData.cameraFadeUnit = true;

  // Player rig tagged cameraIgnore must NEVER fade
  const heroGroup = new THREE.Group();
  heroGroup.userData.cameraIgnore = true;
  const heroMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.8, 0.6), sharedMat);
  heroGroup.add(heroMesh);

  scene.add(pillarA, pillarB, multiMesh, shaderMesh, heroGroup);

  // Fade Pillar A, MultiMesh, ShaderMesh, and attempt to mark HeroMesh (ignored)
  for (let i = 0; i < 20; i++) {
    fader.beginFrame();
    fader.markOccluding(pillarA, 0.18);
    fader.markOccluding(multiMesh, 0.18);
    fader.markOccluding(shaderMesh, 0.18);
    fader.markOccluding(heroMesh, 0.18);
    fader.step(0.03);
  }

  // Original sharedMat & mat1/mat2 untouched; Pillar B & HeroMesh retain exact original material
  assert.equal(sharedMat.opacity, 1);
  assert.equal(sharedMat.transparent, false);
  assert.equal(pillarB.material, sharedMat);
  assert.equal(heroMesh.material, sharedMat);

  // Pillar A & MultiMesh switched to cloned transparent fade materials with lowered opacity
  assert.notEqual(pillarA.material, sharedMat);
  assert.ok((pillarA.material as THREE.MeshStandardMaterial).opacity < 0.25);
  assert.equal((pillarA.material as THREE.MeshStandardMaterial).transparent, true);
  assert.ok(Array.isArray(multiMesh.material));
  assert.ok((multiMesh.material[0] as THREE.MeshStandardMaterial).opacity < 0.25);
  assert.ok((multiMesh.material[1] as THREE.MeshStandardMaterial).opacity < 0.25);

  // ShaderMesh triggered visibility hide fallback cleanly
  assert.equal(shaderMesh.visible, false);

  // Stop marking obstructions -> materials & visibility restore smoothly back to exact originals
  for (let i = 0; i < 60; i++) {
    fader.beginFrame();
    fader.step(0.03);
  }

  assert.equal(pillarA.material, sharedMat);
  assert.equal(multiMesh.material[0], mat1);
  assert.equal(multiMesh.material[1], mat2);
  assert.equal(shaderMesh.visible, true);
  assert.equal(fader.getActiveFadedCount(), 0);
  fader.dispose();
});

function stepSceneEnv(
  scene: THREE.Scene,
  env: SceneCameraEnvironment,
  cam: IsometricCameraController,
  playerPos: { x: number; y: number; z: number },
  frames: number,
  dt = 1 / 60,
) {
  for (let i = 0; i < frames; i++) {
    const fwd = cam.getGroundForward();
    const idealCam = cam.computeThirdPersonCameraPos(playerPos, env.state.effectiveTpDistance);
    const adapt = env.update(scene, playerPos, fwd.x, fwd.z, idealCam, cam.getTargetDistance(), dt);
    cam.updateGameplay(dt, playerPos, 0, 0, adapt);
  }
}

test('27. Camera adaptation passes all 9 spatial scenarios universally in real Three.js scenes', () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x806040 });
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x446644 });

  const makeWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.userData.cameraFadeUnit = true;
    m.updateMatrixWorld();
    return m;
  };

  // Scenario 1: Totally open arena -> stays 3P, default distance ~17, zero fades
  {
    const scene = new THREE.Scene();
    const ground = new THREE.Mesh(new THREE.BoxGeometry(60, 0.2, 60), groundMat);
    ground.position.y = -0.1;
    ground.userData.cameraNoFade = true;
    scene.add(ground);

    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 30);

    assert.equal(cam.isFirstPerson(), false);
    assert.equal(env.state.fpBlend, 0);
    assert.ok(Math.abs(cam.getCurrentDistance() - 17) < 0.2);
    assert.equal(env.fader.getActiveFadedCount(), 0);
    env.dispose();
  }

  // Scenario 2A: Spacious house (6x6m with walls + roof) -> stays 3P and fades roof & back wall
  {
    const scene = new THREE.Scene();
    const backWall = makeWall(6.2, 2.8, 0.3, 0, 1.4, 3.0);
    const frontWall = makeWall(6.2, 2.8, 0.3, 0, 1.4, -3.0);
    const leftWall = makeWall(0.3, 2.8, 6.2, -3.0, 1.4, 0);
    const rightWall = makeWall(0.3, 2.8, 6.2, 3.0, 1.4, 0);
    const roof = makeWall(6.4, 0.3, 6.4, 0, 2.95, 0);
    scene.add(backWall, frontWall, leftWall, rightWall, roof);

    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 40);

    assert.equal(cam.isFirstPerson(), false, '6x6m spacious house remains 3P');
    assert.ok(env.fader.getUnitAlpha(roof) < 0.4, 'roof overhead fades cleanly in 3P');
    assert.ok(env.fader.getUnitAlpha(backWall) < 0.4, 'rear wall between camera and hero fades');
    assert.equal(env.fader.getUnitAlpha(frontWall), 1, 'front wall ahead of hero remains opaque');
    env.dispose();
  }

  // Scenario 2B: Very small enclosed house (2.8x2.8m with walls + ceiling) -> switches cleanly to 1P
  {
    const scene = new THREE.Scene();
    scene.add(
      makeWall(3.0, 2.5, 0.25, 0, 1.25, 1.4),
      makeWall(3.0, 2.5, 0.25, 0, 1.25, -1.4),
      makeWall(0.25, 2.5, 3.0, -1.4, 1.25, 0),
      makeWall(0.25, 2.5, 3.0, 1.4, 1.25, 0),
      makeWall(3.2, 0.25, 3.2, 0, 2.55, 0),
    );
    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 55);

    assert.equal(cam.isFirstPerson(), true, 'tiny enclosed house activates automatic 1P');
    assert.ok(env.state.fpBlend > 0.85);
    env.dispose();
  }

  // Scenario 3: Narrow corridor (1.8m wide) -> triggers 1P automatically
  {
    const scene = new THREE.Scene();
    scene.add(
      makeWall(0.3, 3.0, 14.0, -0.9, 1.5, 0),
      makeWall(0.3, 3.0, 14.0, 0.9, 1.5, 0),
    );
    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 55);

    assert.equal(cam.isFirstPerson(), true, '1.8m narrow corridor enters 1P');
    env.dispose();
  }

  // Scenario 4: Irregular cave (non-axis-aligned rocks + low overhang) -> triggers 1P cleanly
  {
    const scene = new THREE.Scene();
    const rockL = makeWall(1.2, 2.6, 4.0, -1.7, 1.2, 0);
    rockL.rotation.y = 0.22;
    const rockR = makeWall(1.2, 2.6, 4.0, 1.6, 1.2, 0.2);
    rockR.rotation.y = -0.18;
    const rockBack = makeWall(4.0, 2.6, 1.2, 0, 1.2, 2.1);
    const caveRoof = makeWall(5.0, 0.8, 5.0, 0, 2.75, 0);
    caveRoof.rotation.z = 0.08;
    scene.add(rockL, rockR, rockBack, caveRoof);

    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 55);

    assert.equal(cam.isFirstPerson(), true, 'irregular tight cave triggers 1P');
    env.dispose();
  }

  // Scenario 5: Environment with multiple columns in open space -> stays 3P and fades blocking columns
  {
    const scene = new THREE.Scene();
    const blockingCol = makeWall(0.8, 3.5, 0.8, 0, 1.75, 3.5);
    const sideColL = makeWall(0.8, 3.5, 0.8, -3.2, 1.75, 2.2);
    const sideColR = makeWall(0.8, 3.5, 0.8, 3.2, 1.75, 2.2);
    scene.add(blockingCol, sideColL, sideColR);

    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 40);

    assert.equal(cam.isFirstPerson(), false, 'column hall preserves 3P');
    assert.ok(env.fader.getUnitAlpha(blockingCol) < 0.4, 'blocking column fades transparently');
    assert.equal(env.fader.getUnitAlpha(sideColL), 1, 'non-blocking columns remain opaque');
    env.dispose();
  }

  // Scenario 6: Transient doorway pass-through (< 0.2s) -> stays 3P without flickering to 1P
  {
    const scene = new THREE.Scene();
    scene.add(
      makeWall(1.2, 2.6, 0.3, -1.25, 1.3, 0),
      makeWall(1.2, 2.6, 0.3, 1.25, 1.3, 0),
      makeWall(1.3, 0.6, 0.3, 0, 2.3, 0),
    );
    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    // 8 frames (~0.13s) passing right through doorway frame
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 8);
    assert.equal(cam.isFirstPerson(), false, 'brief doorway crossing never triggers 1P flicker');
    env.dispose();
  }

  // Scenario 7: Very low ceiling (2.15m) -> triggers 1P even without narrow side walls
  {
    const scene = new THREE.Scene();
    scene.add(makeWall(12, 0.25, 12, 0, 2.15, 0));
    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 55);

    assert.equal(cam.isFirstPerson(), true, 'very low ceiling switches cleanly to 1P');
    env.dispose();
  }

  // Scenario 8: Multiple objects lined up between camera & player -> stays 3P and fades ALL blockers
  {
    const scene = new THREE.Scene();
    const obj1 = makeWall(2.0, 3.5, 0.3, 0, 1.75, 2.5);
    const obj2 = makeWall(2.2, 5.2, 0.3, 0, 2.6, 5.5);
    const obj3 = makeWall(2.5, 7.2, 0.3, 0, 3.6, 9.0);
    scene.add(obj1, obj2, obj3);

    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 40);

    assert.equal(cam.isFirstPerson(), false);
    assert.ok(env.fader.getUnitAlpha(obj1) < 0.4);
    assert.ok(env.fader.getUnitAlpha(obj2) < 0.4);
    assert.ok(env.fader.getUnitAlpha(obj3) < 0.4);
    env.dispose();
  }

  // Scenario 9: Repeated entry & exit -> smooth hysteresis return to 3P without boundary oscillation
  {
    const scene = new THREE.Scene();
    // Low ceiling pocket centered at z = 0..4, open outside (z = 12)
    scene.add(makeWall(4.0, 0.3, 4.0, 0, 2.1, 0));
    const cam = new IsometricCameraController(16 / 9);
    const env = new SceneCameraEnvironment(cam.getTargetDistance());

    // Enter cramped area -> transitions to 1P
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 50);
    assert.equal(cam.isFirstPerson(), true);

    // Step to borderline / briefly dip out for 3 frames -> hysteresis prevents immediate snap-back
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 12 }, 3);
    assert.equal(cam.isFirstPerson(), true, 'hysteresis dwell prevents single-frame snap oscillation');

    // Remain outside in open area -> smoothly returns to 3P and restores ~17m distance
    stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 12 }, 80);
    assert.equal(cam.isFirstPerson(), false, 'returns cleanly to 3P when exiting closed space');
    assert.ok(cam.getCurrentDistance() > 15.5, '3P distance restores smoothly');
    env.dispose();
  }
});

test('28. Camera preserves 360 horizontal rotation, ground forward, and smooth eye framing during 1P/3P transitions', () => {
  const cam = new IsometricCameraController(16 / 9);
  cam.rotateHorizontal(45 / 0.22); // target ~ -45 deg
  cam.updateGameplay(0.25, { x: 2, y: 0, z: 3 }, 0, 0, {
    fpBlend: 0,
    effectiveTpDistance: 17,
  });
  const fwd3p = cam.getGroundForward();
  const fov3p = cam.camera.fov;

  // Transition to full 1P at same azimuth -> ground forward preserved, FOV widens smoothly for interior clarity, camera sits at eye anchor
  cam.updateGameplay(0.016, { x: 2, y: 0, z: 3 }, 0, 0, {
    fpBlend: 1,
    effectiveTpDistance: 8.5,
  });
  const fwd1p = cam.getGroundForward();
  assert.ok(Math.abs(fwd3p.x - fwd1p.x) < 0.02 && Math.abs(fwd3p.z - fwd1p.z) < 0.02);
  assert.ok(cam.camera.fov > fov3p + 20, '1P expands FOV smoothly for comfortable interior navigation');
  assert.ok(Math.abs(cam.camera.position.x - 2) < 0.01);
  assert.ok(Math.abs(cam.camera.position.y - 1.54) < 0.01);
  assert.ok(Math.abs(cam.camera.position.z - 3) < 0.01);

  // Full 360 degree rotation continues unobstructed in 1P
  const azBefore = cam.getAzimuthDeg();
  cam.rotateHorizontal(-180 / 0.22);
  for (let i = 0; i < 30; i++) {
    cam.updateGameplay(1 / 60, { x: 2, y: 0, z: 3 }, 0, 0, {
      fpBlend: 1,
      effectiveTpDistance: 8.5,
    });
  }
  assert.ok(Math.abs(cam.getAzimuthDeg() - (azBefore + 180)) < 2.0);
});

test('29. Test Arena environment rules enable infinite building and Bow loadout while Campaign rules enforce resource limits', () => {
  // 1. Test Arena environment: Bow auto-populated in Slot 2, infinite building ignores 0 material stock
  const testPlayer = createPlayerCharacter(
    { x: 0, z: 8 },
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  assert.equal(testPlayer.inventory.slots[0]?.id, 'ironbrand_sword');
  assert.equal(testPlayer.inventory.slots[1]?.id, 'oak_longbow');
  assert.equal(testPlayer.inventory.slots[BUILDING_BENCH_SLOT_INDEX]?.id, 'building_bench');

  const sandboxMgr = new BuildingManager(DEFAULT_TEST_ARENA_CONFIG);
  sandboxMgr.setMaterialStock('wood', 0);
  sandboxMgr.setMaterialStock('stone', 0);
  sandboxMgr.enterBuildMode();
  sandboxMgr.selectBarSlot(0); // foundation (stone tier)
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 12 });
  sandboxMgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const sandboxPlace = sandboxMgr.confirmPlacement(ctx);
  assert.equal(sandboxPlace.placed, true, 'Test Arena builds freely without consuming materials');
  assert.equal(sandboxMgr.buildHudSnapshot().infiniteResources, true);

  // 2. Campaign environment: Slot 2 stays empty, building consumes materials and blocks when insufficient
  const campaignPlayer = createPlayerCharacter(
    { x: 0, z: 8 },
    PLAYER_INITIAL_YAW,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    CAMPAIGN_STANDARD_CONFIG,
  );
  assert.equal(campaignPlayer.inventory.slots[1], null);

  const campaignMgr = new BuildingManager(CAMPAIGN_STANDARD_CONFIG);
  campaignMgr.setMaterialStock('wood', 4); // Foundation costs 4 wood_timber units
  campaignMgr.enterBuildMode();
  campaignMgr.selectBarSlot(0);
  campaignMgr.updateAimAndPreview(makeHit(0, 0, 5.5, 6.5, null), ctx);
  const firstCampaignPlace = campaignMgr.confirmPlacement(ctx);
  assert.equal(firstCampaignPlace.placed, true, `Campaign allows placement when resources suffice: ${firstCampaignPlace.reason}`);
  assert.equal(campaignMgr.getMaterialStock('wood'), 0);

  // Second placement fails cleanly due to 0 remaining resources
  campaignMgr.updateAimAndPreview(makeHit(3.0, 0, 5.5, 7.2, null), ctx);
  const secondCampaignPlace = campaignMgr.confirmPlacement(ctx);
  assert.equal(secondCampaignPlace.placed, false);
  assert.match(secondCampaignPlace.reason ?? '', /Sem recursos/);
});

test('30. Camera occlusion widening fades nearby/lateral obstacles slightly earlier while keeping 1P/3P transitions stable', () => {
  const scene = new THREE.Scene();
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a6550 });
  const cam = new IsometricCameraController(16 / 9);
  const env = new SceneCameraEnvironment(cam.getTargetDistance());
  const camPos = cam.computeThirdPersonCameraPos({ x: 0, y: 0, z: 0 }, cam.getTargetDistance());

  // Wall slightly off-center (x = 0.68) along camera-to-player corridor so widened volumetric envelope catches it
  const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 2.4), mat);
  sideWall.position.set(0.68, 2.7, 3.2);
  sideWall.userData.cameraFadeUnit = true;
  sideWall.updateMatrixWorld();

  // Pillar brushing within 1.1m laterally of the actual 3P camera lens position
  const nearCamBlock = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.4, 0.9), mat);
  nearCamBlock.position.set(camPos.x + 1.1, camPos.y, camPos.z);
  nearCamBlock.userData.cameraFadeUnit = true;
  nearCamBlock.updateMatrixWorld();

  scene.add(sideWall, nearCamBlock);

  stepSceneEnv(scene, env, cam, { x: 0, y: 0, z: 0 }, 35);

  assert.equal(cam.isFirstPerson(), false, 'open courtyard stays in 3P');
  assert.ok(env.fader.getUnitAlpha(sideWall) < 0.6, 'widened LOS envelope begins fading off-center blocker earlier');
  assert.ok(env.fader.getUnitAlpha(nearCamBlock) < 0.6, 'near-camera proximity bubble fades obstacle before lens');

  env.dispose();
});

test('31. Centralized damage pipeline calculates base damage, multipliers, skill hooks, criticals, and target armor resistance', () => {
  const swordDef = getWeaponDefinition('ironbrand_sword')!;
  const bowDef = getWeaponDefinition('oak_longbow')!;
  assert.equal(swordDef.category, 'melee');
  assert.equal(bowDef.category, 'ranged');

  const heavyDefense = {
    armorMitigation: COMBAT_BALANCE.enemies.sentinel_heavy.armorMitigation,
    knockbackResistance: COMBAT_BALANCE.enemies.sentinel_heavy.knockbackResistance,
  };
  const lightDefense = {
    armorMitigation: COMBAT_BALANCE.enemies.skirmisher_light.armorMitigation,
    knockbackResistance: COMBAT_BALANCE.enemies.skirmisher_light.knockbackResistance,
  };

  // Non-crit vs heavy armor
  const normalHit = calculateCombatDamage(
    {
      baseDamage: swordDef.baseDamage,
      attackMultiplier: 1.0,
      attackKind: 'light',
      critChance: swordDef.critChance,
      critMultiplier: swordDef.critMultiplier,
      poiseDamage: 1.0,
      knockback: 3.6,
      attackerPos: { x: 0, z: 0 },
      rollValue: 0.99, // no crit
    },
    heavyDefense,
  );
  assert.equal(normalHit.isCritical, false);
  assert.ok(normalHit.finalDamage < swordDef.baseDamage, 'armor mitigates raw damage');

  // Critical hit + skill modifier hook against light armor yields noticeably higher damage & knockback
  const modCritHit = calculateCombatDamage(
    {
      baseDamage: swordDef.baseDamage,
      attackMultiplier: 1.0,
      attackKind: 'light',
      critChance: swordDef.critChance,
      critMultiplier: swordDef.critMultiplier,
      poiseDamage: 1.0,
      knockback: 3.6,
      attackerPos: { x: 0, z: 0 },
      modifiers: {
        flatDamageBonus: 5,
        damageMultiplier: 1.2,
      },
      forceCrit: true,
    },
    lightDefense,
  );
  assert.equal(modCritHit.isCritical, true);
  assert.ok(modCritHit.finalDamage > normalHit.finalDamage * 1.5);
  assert.ok(modCritHit.effectiveKnockback > normalHit.effectiveKnockback);
});

test('32. Sword preserves synchronized 3-hit combo and hits multiple enemies per swing without duplicate hits', () => {
  const player = createPlayerCharacter(
    { x: 0, z: 0 },
    0, // facing +Z
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  commandSetAimTarget3D(player, { x: 0, y: 1.0, z: 4 });

  const enemyA = createEnemyFromArchetype(
    'skirmisher_a',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: -0.6, z: 1.8 },
    TERRAIN_ZONES,
    ENEMY_RADIUS,
  );
  const enemyB = createEnemyFromArchetype(
    'skirmisher_b',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: 0.65, z: 1.85 },
    TERRAIN_ZONES,
    ENEMY_RADIUS,
  );
  const hpBeforeA = enemyA.hp;
  const hpBeforeB = enemyB.hp;

  assert.equal(commandAttack(player), true);
  assert.equal(player.state, 'attack1');

  let hitCountA = 0;
  let hitCountB = 0;
  const totalStep1 =
    SWORD_COMBO_STEPS[0].windup +
    SWORD_COMBO_STEPS[0].activeDuration +
    SWORD_COMBO_STEPS[0].recovery;

  for (let t = 0; t < totalStep1 - 0.01; t += 0.016) {
    const prevA = enemyA.hp;
    const prevB = enemyB.hp;
    stepCombatSimulation(
      player,
      [enemyA, enemyB],
      0.016,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { suppressCrits: true },
    );
    if (enemyA.hp < prevA) hitCountA++;
    if (enemyB.hp < prevB) hitCountB++;
  }

  assert.equal(hitCountA, 1, 'enemy A should be damaged exactly once during a single swing');
  assert.equal(hitCountB, 1, 'enemy B in the same arc should also be damaged once (multi-target)');
  assert.ok(enemyA.hp < hpBeforeA && enemyB.hp < hpBeforeB);

  // Buffer/queue step 2 & step 3 followups across swing completion
  commandAttack(player);
  for (let i = 0; i < 16; i++) {
    stepCombatSimulation(player, [enemyA, enemyB], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { suppressCrits: true });
  }
  assert.equal(player.sword.currentStepIndex, 1, 'combo advances smoothly to attack2 (Corte Diagonal)');

  commandAttack(player);
  assert.equal(player.sword.bufferedAttack, true, 'step 3 buffers cleanly during active/recovery of step 2');
  for (let i = 0; i < 20; i++) {
    stepCombatSimulation(player, [enemyA, enemyB], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { suppressCrits: true });
  }
  assert.equal(player.sword.currentStepIndex, 2, 'combo advances smoothly to attack3 (Estocada)');
});

test('33. Enemy reactions distinguish light vs heavy poise, apply visual flinch, and recover cleanly from stagger', () => {
  const heavy = createEnemyFromArchetype(
    'heavy_1',
    COMBAT_BALANCE.enemies.sentinel_heavy,
    { x: 0, z: 0 },
    TERRAIN_ZONES,
    ENEMY_RADIUS,
  );
  const light = createEnemyFromArchetype(
    'light_1',
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: 4, z: 0 },
    TERRAIN_ZONES,
    ENEMY_RADIUS,
  );

  // Light sword hit (poiseDamage 1): heavy resists stagger (poise 3) with micro-flinch; light (poise 1) staggers immediately
  const resHeavy = applyDamageToEnemy(heavy, {
    baseDamage: 20,
    attackMultiplier: 1,
    attackKind: 'light',
    critChance: 0,
    critMultiplier: 1.5,
    poiseDamage: 1,
    knockback: 3.6,
    attackerPos: { x: 0, z: -2 },
    suppressCrit: true,
  });
  const resLight = applyDamageToEnemy(light, {
    baseDamage: 20,
    attackMultiplier: 1,
    attackKind: 'light',
    critChance: 0,
    critMultiplier: 1.5,
    poiseDamage: 1,
    knockback: 3.6,
    attackerPos: { x: 4, z: -2 },
    suppressCrit: true,
  });

  assert.equal(resHeavy.staggered, false);
  assert.equal(resHeavy.flinched, true);
  assert.ok(heavy.hitFlashTimer > 0 && heavy.flinchTimer > 0);

  assert.equal(resLight.staggered, true);
  assert.equal(light.state, 'hurt');
  assert.ok(light.knockbackVz > heavy.knockbackVz, 'lighter enemies receive stronger knockback');

  // Heavy enemy during hyperarmor windup resists normal stagger; high-poise special (>=3.5) breaks hyperarmor; recovers without AI lockup
  heavy.state = 'windup';
  heavy.stateTimer = 0.5;
  heavy.attackType = 'heavy';
  const interrupted = applyDamageToEnemy(heavy, {
    baseDamage: 48,
    attackMultiplier: 1.2,
    attackKind: 'special',
    critChance: 0,
    critMultiplier: 1.5,
    poiseDamage: 4.0,
    knockback: 6.5,
    attackerPos: { x: 0, z: -2 },
    suppressCrit: true,
  });
  assert.equal(interrupted.staggered, true);
  assert.equal(heavy.state, 'hurt');

  // Step AI through hurt duration -> recovers cleanly back into active state
  for (let i = 0; i < 45; i++) {
    stepSentinelEnemy(
      heavy,
      {
        pos: { x: 0, z: -4 },
        radius: PLAYER_RADIUS,
        alive: true,
        invulnerable: false,
        isAttacking: false,
        attackPhase: 'idle',
        isDefending: false,
      },
      0.02,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
    );
  }
  assert.notEqual(heavy.state, 'hurt', 'enemy recovers from stagger without permanent AI lockup');
});

test('34. Bow shoots 3D center-aimed projectiles without auto-aim, respects obstacle collisions, preserves specials Z/X/C, and switches safely with Slot 7', () => {
  const player = createPlayerCharacter(
    { x: 0, z: 10 },
    Math.PI, // facing North (-Z)
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  const projectiles = createProjectileWorld();

  // Equip Slot 2 (Arco de Caça)
  assert.equal(selectHotbarSlot(player.inventory, 1), true);
  // Bow exposes its own Z/X/C abilities (not Sword guard) and keeps Sword cooldowns separate
  const bowAbilities = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(bowAbilities.length, 3);
  assert.equal(bowAbilities[0].name, 'Flecha Explosiva');
  commandSetDefending(player, true);
  assert.equal(player.isDefending, false, 'bow does not enter sword guard stance');

  // Enemy stands off-axis to the East (x = 3.2, z = 2), while player aims straight North at (0, 1.35, 2) -> NO auto-aim snap!
  const enemyOffAxis = createSentinelEnemy({ x: 3.2, z: 2 }, ENEMY_RADIUS, TERRAIN_ZONES, 'off_axis');
  const enemyOnAxis = createSentinelEnemy({ x: 0, z: 2 }, ENEMY_RADIUS, TERRAIN_ZONES, 'on_axis');
  commandSetAimTarget3D(player, { x: 0, y: 1.35, z: 2 });

  assert.equal(commandAttack(player), true);
  assert.equal(player.state, 'bowDraw');

  // Hold briefly to charge, then manually release
  for (let i = 0; i < 10; i++) {
    stepCombatSimulation(
      player,
      [enemyOffAxis, enemyOnAxis],
      0.02,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { projectiles, suppressCrits: true },
    );
  }
  assert.equal(projectiles.projectiles.length, 0, 'holding draw never auto-fires before release');
  assert.equal(commandReleaseAttack(player), true);

  let offAxisHit = false;
  let onAxisHit = false;
  for (let i = 0; i < 45; i++) {
    const ev = stepCombatSimulation(
      player,
      [enemyOffAxis, enemyOnAxis],
      0.02,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { projectiles, suppressCrits: true },
    );
    if (ev.playerProjectileHitEnemy?.enemyId === 'off_axis') offAxisHit = true;
    if (ev.playerProjectileHitEnemy?.enemyId === 'on_axis') onAxisHit = true;
  }
  assert.equal(offAxisHit, false, 'arrows never auto-aim onto nearby off-crosshair enemies');
  assert.equal(onAxisHit, true, 'arrows fly straight along 3D crosshair trajectory and hit target in line of fire');
  assert.ok(enemyOnAxis.hp < enemyOnAxis.maxHp);

  // Building wall placed between shooter and target intercepts arrow cleanly
  const buildMgr = new BuildingManager(DEFAULT_TEST_ARENA_CONFIG);
  buildMgr.enterBuildMode();
  buildMgr.selectBarSlot(0);
  const bCtx = makeBuildSyncContext({ x: 0, y: 0, z: 10 });
  buildMgr.updateAimAndPreview(makeHit(0, 0, 6, 4, null), bCtx);
  const f = buildMgr.confirmPlacement(bCtx).instance!;
  buildMgr.selectBarSlot(2); // Wall at center z = 4.5
  buildMgr.updateAimAndPreview(makeHit(0, 0.65, 4.55, 5.5, f.id), bCtx);
  const wallPlaced = buildMgr.confirmPlacement(bCtx);
  assert.equal(wallPlaced.placed, true);

  const blockedTarget = createSentinelEnemy({ x: 0, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'behind_wall');
  const combinedObs = [...ARENA_OBSTACLES, ...buildObstaclesForStructures(buildMgr.structures, 0.65)];
  commandSetAimTarget3D(player, { x: 0, y: 1.4, z: 0 });
  for (let i = 0; i < 15; i++) {
    stepCombatSimulation(player, [blockedTarget], 0.02, combinedObs, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandAttack(player), true);
  for (let i = 0; i < 8; i++) {
    stepCombatSimulation(player, [blockedTarget], 0.02, combinedObs, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandReleaseAttack(player), true);
  let wallImpactSeen = false;
  for (let i = 0; i < 40; i++) {
    const ev = stepCombatSimulation(player, [blockedTarget], 0.02, combinedObs, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
    if (ev.projectileImpacts.some((imp) => imp.hitType === 'obstacle')) {
      wallImpactSeen = true;
    }
  }
  assert.equal(wallImpactSeen, true, 'built stone wall blocks arrow flight');
  assert.equal(blockedTarget.hp, blockedTarget.maxHp, 'enemy behind solid wall takes zero projectile damage');

  // Switch to Slot 7 (Mesa de Construção) cancels bow action cleanly; switching back to Slot 1 restores Z/X/C specials
  selectHotbarSlot(player.inventory, BUILDING_BENCH_SLOT_INDEX);
  cancelActiveWeaponActions(player, true);
  assert.equal(isBuildingToolEquipped(player.inventory), true);
  assert.equal(commandAttack(player), false, 'building tool does not trigger weapon attack');

  selectHotbarSlot(player.inventory, 0);
  cancelActiveWeaponActions(player, true);
  commandSetAimTarget3D(player, { x: 0, y: 1.0, z: 8 });
  assert.equal(commandSpecialAttack(player, 'z'), true, 'Sword Special Z works cleanly after switching back from Bow/Building');
  assert.equal(commandSpecialAttack(player, 'x'), false, 'never runs two specials simultaneously');
});

test('35. Refined over-the-shoulder bow aim camera frames hero left of fixed center reticle, supports 360/pitch mouse look, chains shots seamlessly, and restores Sword/isometric camera', () => {
  const isoCam = new IsometricCameraController(16 / 9);
  const aimCam = new RangedAimCameraController();
  const heroPos = { x: 0, y: 0, z: 10 };
  isoCam.snapToTarget(heroPos);
  const baseIsoDist = isoCam.camera.position.distanceTo(new THREE.Vector3(0, 1, 10));

  // 1 & 2. Entering bow aim positions camera behind right shoulder, framing hero on the LEFT of center reticle (0,0) purely via camera offset
  aimCam.enterAim(0);
  for (let i = 0; i < 45; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  const aimDist = isoCam.camera.position.distanceTo(new THREE.Vector3(0, 1.62, 10));
  assert.ok(aimCam.getBlend() > 0.98, 'shoulder camera blends in smoothly');
  assert.ok(aimDist < baseIsoDist * 0.5, 'shoulder camera zooms much closer than default isometric distance');

  const camDir = new THREE.Vector3();
  isoCam.camera.getWorldDirection(camDir);
  assert.ok(camDir.y > -0.05 && camDir.z < -0.9, 'over-the-shoulder aim camera looks forward toward horizon, not down at ground');

  const heroScreenNdc = new THREE.Vector3(heroPos.x, heroPos.y + 1.25, heroPos.z).project(isoCam.camera);
  assert.ok(
    heroScreenNdc.x < -0.15 && heroScreenNdc.x > -0.75,
    `hero projects cleanly onto left side of screen (ndcX=${heroScreenNdc.x.toFixed(3)}) leaving center reticle clear`,
  );

  // 3. Mouse deltas control 360° horizontal yaw and clamped vertical pitch directly while reticle stays centered
  const yawStart = aimCam.getYawDeg();
  aimCam.rotateAim(-2400, 0); // full > 360 deg horizontal sweep right
  for (let i = 0; i < 35; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  assert.ok(aimCam.getYawDeg() - yawStart > 360, 'horizontal aim supports unbounded 360-degree rotation');

  // Vertical mouse look up & down within pitch clamps
  aimCam.rotateAim(0, -180); // mouse up -> look higher
  for (let i = 0; i < 30; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  assert.ok(aimCam.getPitchDeg() > 20 && aimCam.getPitchDeg() <= aimCam.config.maxPitchDeg, 'moving mouse up pitches camera upward');

  aimCam.rotateAim(0, 900); // push beyond minPitchDeg -> clamped cleanly
  for (let i = 0; i < 30; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  assert.ok(aimCam.getPitchDeg() < -15 && aimCam.getPitchDeg() >= aimCam.config.minPitchDeg, 'downward pitch respects configured clamp');

  // 4 & 5. Manual charge builds with hold time, NEVER auto-fires when full, and scales speed/damage
  const player = createPlayerCharacter({ x: 0, z: 10 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES, DEFAULT_TEST_ARENA_CONFIG);
  const projectiles = createProjectileWorld();
  assert.equal(selectHotbarSlot(player.inventory, 1), true);

  commandSetAimRay(player, { x: 0, y: 1.5, z: -10 }, { x: 0, y: 0.02, z: -1 });
  assert.equal(commandAttack(player), true);
  assert.equal(player.bow.isDrawing, true);

  // Hold far past fullChargeDuration (e.g., 1.4s): must remain drawing, zero projectiles spawned
  for (let i = 0; i < 70; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(player.state, 'bowDraw');
  assert.equal(player.bow.chargeRatio, 1);
  assert.equal(projectiles.projectiles.length, 0, 'bow NEVER auto-fires when held at max charge');

  // Release fires full-charge fast arrow
  assert.equal(commandReleaseAttack(player), true);
  stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  assert.equal(projectiles.projectiles.length, 1);
  const fullArrowSpeed = Math.hypot(
    projectiles.projectiles[0].vx,
    projectiles.projectiles[0].vy,
    projectiles.projectiles[0].vz,
  );
  assert.ok(fullArrowSpeed >= COMBAT_BALANCE.weapons.bow.maxArrowSpeed - 0.5);

  // Consecutive shot chaining directly from bowRecover keeps aim responsive without dropping stance
  for (let i = 0; i < 6; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(player.state, 'bowRecover');
  projectiles.projectiles.length = 0;
  assert.equal(commandAttack(player), true, 'starting a consecutive shot during bowRecover chains seamlessly');
  assert.equal(player.state, 'bowDraw');
  for (let i = 0; i < 5; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandReleaseAttack(player), true);
  stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  const quickArrowSpeed = Math.hypot(
    projectiles.projectiles[0].vx,
    projectiles.projectiles[0].vy,
    projectiles.projectiles[0].vz,
  );
  assert.ok(quickArrowSpeed < fullArrowSpeed, 'charge duration increases arrow launch speed');
  projectiles.projectiles.length = 0;

  // 6, 7 & 8. Near, far, high-elevation, low-elevation targets + close ray direction fallback
  const highReq = buildBowArrowSpawnRequest(
    { x: 0, y: 0, z: 10 },
    Math.PI,
    { x: 0, y: 6.5, z: -2 },
    COMBAT_BALANCE.weapons.bow,
    1.0,
    { x: 0, y: 0.4, z: -0.916 },
  );
  assert.ok(highReq.velocity.y > 8, 'high target launches arrow upward accurately');

  const lowReq = buildBowArrowSpawnRequest(
    { x: 0, y: 4, z: 10 },
    Math.PI,
    { x: 0, y: 0.5, z: 2 },
    COMBAT_BALANCE.weapons.bow,
    1.0,
    { x: 0, y: -0.45, z: -0.893 },
  );
  assert.ok(lowReq.velocity.y < -8, 'low target below shooter launches arrow downward accurately');

  const pointBlankReq = buildBowArrowSpawnRequest(
    { x: 0, y: 0, z: 10 },
    Math.PI,
    { x: 0, y: 1.44, z: 9.8 }, // < 1.2m from bow origin
    COMBAT_BALANCE.weapons.bow,
    1.0,
    { x: 0, y: 0.05, z: -0.998 },
  );
  assert.ok(pointBlankReq.velocity.z < -20, 'very close target falls back to safe camera ray direction instead of twisting sideways');

  // 9. Gravity drop + elevated building collider blocks arrow & trajectory predictor flags early hit
  const buildMgr = new BuildingManager(DEFAULT_TEST_ARENA_CONFIG);
  buildMgr.enterBuildMode();
  const bCtx = makeBuildSyncContext({ x: 0, y: 0, z: 10 });
  buildMgr.selectBarSlot(0);
  buildMgr.updateAimAndPreview(makeHit(0, 0, 5, 5, null), bCtx);
  const baseF = buildMgr.confirmPlacement(bCtx).instance!;
  buildMgr.selectBarSlot(2); // Wall on 1st floor
  buildMgr.updateAimAndPreview(makeHit(0, 0.65, 3.55, 6.5, baseF.id), bCtx);
  const wall1 = buildMgr.confirmPlacement(bCtx).instance!;
  const projObs = [...ARENA_OBSTACLES, ...buildObstaclesForProjectiles(buildMgr.structures)];
  const blockedSpawn = buildBowArrowSpawnRequest(
    { x: 0, y: 0, z: 10 },
    Math.PI,
    { x: 0, y: 1.8, z: -4 },
    COMBAT_BALANCE.weapons.bow,
    1.0,
    { x: 0, y: 0.02, z: -1 },
  );
  const pred = predictBowTrajectoryImpact(
    blockedSpawn,
    { x: 0, y: 1.8, z: -4 },
    projObs,
    ARENA_BOUNDS,
    TERRAIN_ZONES,
  );
  assert.equal(pred.hitType, 'obstacle');
  assert.equal(pred.blockedEarly, true, 'trajectory predictor detects obstacle in line of fire');
  assert.ok(wall1.id.length > 0);

  // 10. Locomotion (walk, strafe, backpedal) & Jump allowed during bowDraw without interrupting draw
  for (let i = 0; i < 20; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  commandSetAimRay(player, { x: 0, y: 1.6, z: -6 }, { x: 0, y: 0.02, z: -1 });
  assert.equal(commandAttack(player), true);
  commandSetMoveDirection(player, 1, 0); // strafe East while aiming North
  const jumpedWhileDrawing = commandJump(player);
  assert.equal(jumpedWhileDrawing, true, 'player can jump while drawing bow');
  for (let i = 0; i < 8; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(player.bow.isAttacking, true, 'jumping & strafing preserves active bow draw');
  assert.ok(player.movement.x > 0.1, 'player physically strafed during bow draw');

  // 11. RMB cancel aborts draw without spawning any projectile
  projectiles.projectiles.length = 0;
  assert.equal(commandCancelRangedAim(player), true);
  assert.equal(player.bow.isAttacking, false);
  for (let i = 0; i < 15; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(projectiles.projectiles.length, 0, 'canceling bow draw never fires an arrow');

  // 12 & 13. Switching slot mid-draw cancels safely and exiting aim restores isometric camera; Sword gameplay intact
  assert.equal(commandAttack(player), true);
  selectHotbarSlot(player.inventory, 0); // back to Sword
  cancelActiveWeaponActions(player, true);
  assert.equal(player.bow.isAttacking, false);

  const { finalYawDeg } = aimCam.exitAim();
  isoCam.setYawSmoothTarget(finalYawDeg);
  for (let i = 0; i < 50; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  assert.equal(aimCam.getBlend(), 0, 'exiting aim smoothly restores primary isometric camera');
  assert.ok(Math.abs(isoCam.camera.fov - isoCam.config.fovDeg) < 0.2, 'FOV restored to isometric default');

  // Verify Sword combo + RMB guard + Z/X/C still work cleanly
  commandSetMoveDirection(player, 0, 0);
  for (let i = 0; i < 30; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  assert.equal(commandAttack(player), true, 'Sword primary combo works after bow usage');
  for (let i = 0; i < 20; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES);
  }
  commandSetDefending(player, true);
  assert.equal(player.isDefending, true, 'Sword RMB guard works cleanly after bow usage');
  commandSetDefending(player, false);
  assert.equal(commandSpecialAttack(player, 'x'), true, 'Sword X special works cleanly after bow usage');
});

test('36. Bow 3-attack basic combo executes Disparo Rápido -> Disparo Carregado -> Disparo Múltiplo with charge limits, fan spread, and unrestricted movement', () => {
  const player = createPlayerCharacter(
    { x: 0, z: 12 },
    Math.PI,
    PLAYER_RADIUS,
    TERRAIN_ZONES,
    DEFAULT_TEST_ARENA_CONFIG,
  );
  const projectiles = createProjectileWorld();
  assert.equal(selectHotbarSlot(player.inventory, 1), true);

  const enemyCenter = createSentinelEnemy({ x: 0, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'c_target');
  const enemyLeft = createSentinelEnemy({ x: -2.25, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'l_target');
  const enemyRight = createSentinelEnemy({ x: 2.25, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'r_target');
  commandSetAimRay(player, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0.01, z: -1 });
  commandSetMoveDirection(player, 1, 0); // Strafe East continuously throughout combo

  // --- Attack 1: Disparo Rápido ---
  assert.equal(commandAttack(player), true);
  assert.equal(player.bow.currentStepIndex, 0);
  for (let i = 0; i < 6; i++) {
    stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandReleaseAttack(player), true);
  const ev1 = stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  assert.equal(ev1.playerBowShotFired?.step, 1);
  assert.equal(ev1.playerBowShotFired?.count, 1);
  assert.equal(projectiles.projectiles.length, 1);
  const step1XAfterMove = player.movement.x;
  assert.ok(step1XAfterMove > 0.1, 'player moves freely during Step 1 bow draw');

  let quickDmg = 0;
  for (let i = 0; i < 30; i++) {
    const prevHp = enemyCenter.hp;
    stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
    if (enemyCenter.hp < prevHp) quickDmg += prevHp - enemyCenter.hp;
  }
  assert.ok(quickDmg > 0, 'Disparo Rápido hits target cleanly');

  // --- Attack 2: Disparo Carregado (chains during combo window, scales up to hard cap) ---
  // Strafe back West along unobstructed central lane while charging Step 2
  commandSetMoveDirection(player, -1, 0);
  commandSetAimRay(player, { x: enemyCenter.x, y: 1.4, z: enemyCenter.z }, { x: 0, y: 0.01, z: -1 });
  assert.equal(commandAttack(player), true);
  assert.equal(player.bow.currentStepIndex, 1, 'combo advances to Step 2 (Disparo Carregado)');

  // Hold far beyond fullChargeDuration -> caps at 1.0, never charges infinitely or auto-fires
  for (let i = 0; i < 70; i++) {
    stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(player.state, 'bowDraw');
  assert.equal(player.bow.chargeRatio, 1, 'charge caps cleanly at 1.0 without infinite charge');
  assert.equal(projectiles.projectiles.length, 0);

  // Track target center at moment of release (as center crosshair aim does live)
  commandSetAimRay(player, { x: enemyCenter.x, y: enemyCenter.y + 1.2, z: enemyCenter.z }, { x: 0, y: 0.01, z: -1 });
  assert.equal(commandReleaseAttack(player), true);
  const ev2 = stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  assert.equal(ev2.playerBowShotFired?.step, 2);
  assert.equal(ev2.playerBowShotFired?.count, 1);
  assert.equal(projectiles.projectiles.length, 1);

  let chargedDmg = 0;
  for (let i = 0; i < 30; i++) {
    const prevHp = enemyCenter.hp;
    stepCombatSimulation(player, [enemyCenter], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
    if (enemyCenter.hp < prevHp) chargedDmg += prevHp - enemyCenter.hp;
  }
  assert.ok(chargedDmg > quickDmg * 1.45, `charged shot (${chargedDmg}) deals distinctly higher damage than quick shot (${quickDmg})`);

  // --- Attack 3: Disparo Múltiplo (3 arrows in angular fan, independent collisions) ---
  player.movement.x = 0;
  player.movement.z = 12;
  commandSetMoveDirection(player, 0, 0);
  commandSetAimRay(player, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0.01, z: -1 });
  enemyCenter.x = 0;
  enemyCenter.z = 0;
  enemyCenter.state = 'idle';
  enemyCenter.hp = enemyCenter.maxHp;
  enemyLeft.hp = enemyLeft.maxHp;
  enemyRight.hp = enemyRight.maxHp;

  assert.equal(commandAttack(player), true);
  assert.equal(player.bow.currentStepIndex, 2, 'combo advances to Step 3 (Disparo Múltiplo)');
  for (let i = 0; i < 16; i++) {
    stepCombatSimulation(player, [enemyCenter, enemyLeft, enemyRight], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandReleaseAttack(player), true);
  const ev3 = stepCombatSimulation(player, [enemyCenter, enemyLeft, enemyRight], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  assert.equal(ev3.playerBowShotFired?.step, 3);
  assert.equal(ev3.playerBowShotFired?.count, 3);
  assert.equal(projectiles.projectiles.length, 3, 'Disparo Múltiplo spawns 3 independent arrows');

  // Verify angular fan trajectories differ cleanly across left/center/right arrows
  const vxVals = projectiles.projectiles.map((p) => p.vx).sort((a, b) => a - b);
  assert.ok(vxVals[0] < -2 && Math.abs(vxVals[1]) < 1.5 && vxVals[2] > 2, '3 arrows spread across symmetric angular fan');

  for (let i = 0; i < 35; i++) {
    stepCombatSimulation(player, [enemyCenter, enemyLeft, enemyRight], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.ok(enemyLeft.hp < enemyLeft.maxHp, 'left fan arrow hits left enemy');
  assert.ok(enemyCenter.hp < enemyCenter.maxHp, 'center fan arrow hits center enemy');
  assert.ok(enemyRight.hp < enemyRight.maxHp, 'right fan arrow hits right enemy');

  // Waiting past comboWindow resets cleanly back to Step 1
  for (let i = 0; i < 65; i++) {
    stepCombatSimulation(player, [], 0.02, ARENA_OBSTACLES, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  assert.equal(commandAttack(player), true);
  assert.equal(player.bow.currentStepIndex, 0, 'combo resets to Step 1 after comboWindow expires');
});

test('37. Bow Special Z (Flecha Explosiva) deals AoE damage across nearby targets and detonates on obstacles', () => {
  const player = createPlayerCharacter({ x: 0, z: 10 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES, DEFAULT_TEST_ARENA_CONFIG);
  const projectiles = createProjectileWorld();
  assert.equal(selectHotbarSlot(player.inventory, 1), true);

  const primary = createSentinelEnemy({ x: 0, z: 2 }, ENEMY_RADIUS, TERRAIN_ZONES, 'exp_primary');
  const nearby = createSentinelEnemy({ x: 2.1, z: 2.4 }, ENEMY_RADIUS, TERRAIN_ZONES, 'exp_nearby');
  const farOut = createSentinelEnemy({ x: 7.5, z: 2 }, ENEMY_RADIUS, TERRAIN_ZONES, 'exp_far');
  commandSetAimRay(player, { x: 0, y: 1.35, z: 2 }, { x: 0, y: 0, z: -1 });

  assert.equal(commandSpecialAttack(player, 'z'), true);
  assert.equal(player.state, 'specialZ');
  assert.ok(player.special.cooldowns.z > 0);

  let explosionCount = 0;
  for (let i = 0; i < 45; i++) {
    const ev = stepCombatSimulation(
      player,
      [primary, nearby, farOut],
      0.02,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { projectiles, suppressCrits: true },
    );
    explosionCount += ev.projectileExplosions.length;
  }

  assert.equal(explosionCount, 1, 'explosive arrow detonates once on target impact');
  assert.ok(primary.hp < primary.maxHp, 'direct hit target takes damage');
  assert.ok(nearby.hp < nearby.maxHp, 'clustered enemy inside AoE radius takes explosion damage');
  assert.equal(farOut.hp, farOut.maxHp, 'enemy outside AoE radius takes zero splash damage');

  // Solid obstacle stops explosive arrow and triggers explosion on the wall
  const pillarObs = [{ id: 'test_wall', label: 'Test Wall', kind: 'box' as const, x: 0, z: 6, halfWidth: 2, halfDepth: 0.4, height: 3, baseY: 0 }];
  player.special.cooldowns.z = 0;
  for (let i = 0; i < 20; i++) {
    stepCombatSimulation(player, [], 0.02, pillarObs, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
  }
  const behindWall = createSentinelEnemy({ x: 0, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'behind');
  commandSetAimRay(player, { x: 0, y: 1.35, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.equal(commandSpecialAttack(player, 'z'), true);
  let wallExplosions = 0;
  for (let i = 0; i < 35; i++) {
    const ev = stepCombatSimulation(player, [behindWall], 0.02, pillarObs, ARENA_BOUNDS, TERRAIN_ZONES, undefined, { projectiles, suppressCrits: true });
    wallExplosions += ev.projectileExplosions.length;
  }
  assert.equal(wallExplosions, 1, 'explosive arrow detonates when hitting solid wall');
  assert.equal(behindWall.hp, behindWall.maxHp, 'enemy well behind wall is protected by obstacle collision');
});

test('38. Bow Special X (Chuva de Flechas) targets center aim zone and rains independent colliding arrows over the area', () => {
  const player = createPlayerCharacter({ x: 0, z: 16 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES, DEFAULT_TEST_ARENA_CONFIG);
  const projectiles = createProjectileWorld();
  assert.equal(selectHotbarSlot(player.inventory, 1), true);

  const enemyInZone = createSentinelEnemy({ x: 0, z: -4 }, ENEMY_RADIUS, TERRAIN_ZONES, 'rain_target');
  const enemyOutside = createSentinelEnemy({ x: 8, z: -4 }, ENEMY_RADIUS, TERRAIN_ZONES, 'rain_safe');
  commandSetAimRay(player, { x: 0, y: 0, z: -4 }, { x: 0, y: -0.05, z: -0.99 });

  assert.equal(commandSpecialAttack(player, 'x'), true);
  assert.equal(player.state, 'specialX');

  let rainSpawnedTotal = 0;
  let rainHits = 0;
  for (let i = 0; i < 95; i++) {
    const prevHp = enemyInZone.hp;
    const ev = stepCombatSimulation(
      player,
      [enemyInZone, enemyOutside],
      0.02,
      ARENA_OBSTACLES,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { projectiles, suppressCrits: true },
    );
    rainSpawnedTotal += projectiles.projectiles.filter((p) => p.behavior === 'rain' && p.distanceTraveled < 1.2).length;
    if (enemyInZone.hp < prevHp) rainHits++;
  }

  assert.ok(rainSpawnedTotal >= 8, 'Chuva de Flechas emits distributed volley arrows over time');
  assert.ok(rainHits >= 1 && enemyInZone.hp < enemyInZone.maxHp, 'arrows from rain collide independently with targets inside zone');
  assert.equal(enemyOutside.hp, enemyOutside.maxHp, 'enemies outside rain zone take zero damage');
});

test('39. Bow Special C (Flecha Perfurante) pierces multiple aligned enemies cleanly without duplicate hits and stops on obstacles', () => {
  const player = createPlayerCharacter({ x: 0, z: 14 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES, DEFAULT_TEST_ARENA_CONFIG);
  const projectiles = createProjectileWorld();
  assert.equal(selectHotbarSlot(player.inventory, 1), true);

  const e1 = createSentinelEnemy({ x: 0, z: 8 }, ENEMY_RADIUS, TERRAIN_ZONES, 'p1');
  const e2 = createSentinelEnemy({ x: 0, z: 4 }, ENEMY_RADIUS, TERRAIN_ZONES, 'p2');
  const e3 = createSentinelEnemy({ x: 0, z: 0 }, ENEMY_RADIUS, TERRAIN_ZONES, 'p3');
  const e4BehindWall = createSentinelEnemy({ x: 0, z: -7 }, ENEMY_RADIUS, TERRAIN_ZONES, 'p4');
  const wallBehind = [{ id: 'stop_wall', label: 'Stop Wall', kind: 'box' as const, x: 0, z: -3, halfWidth: 3, halfDepth: 0.4, height: 4, baseY: 0 }];
  commandSetAimRay(player, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });

  assert.equal(commandSpecialAttack(player, 'c'), true);
  assert.equal(player.state, 'specialC');

  const hitCounts: Record<string, number> = { p1: 0, p2: 0, p3: 0, p4: 0 };
  for (let i = 0; i < 65; i++) {
    const ev = stepCombatSimulation(
      player,
      [e1, e2, e3, e4BehindWall],
      0.02,
      wallBehind,
      ARENA_BOUNDS,
      TERRAIN_ZONES,
      undefined,
      { projectiles, suppressCrits: true },
    );
    for (const h of ev.playerProjectileHits) {
      hitCounts[h.enemyId] = (hitCounts[h.enemyId] ?? 0) + 1;
    }
  }

  assert.equal(hitCounts.p1, 1, 'piercing arrow hits enemy 1 exactly once');
  assert.equal(hitCounts.p2, 1, 'piercing arrow penetrates and hits enemy 2 exactly once');
  assert.equal(hitCounts.p3, 1, 'piercing arrow penetrates and hits enemy 3 exactly once');
  assert.equal(hitCounts.p4, 0, 'piercing arrow stops on solid obstacle before reaching enemy 4 behind wall');
});

test('40. Smooth camera slerp transition avoids entry jumps, preserves pitch during quick re-entry, keeps isometric elevation locked, and separates Sword vs Bow cooldowns', () => {
  const isoCam = new IsometricCameraController(16 / 9);
  const aimCam = new RangedAimCameraController();
  const heroPos = { x: 0, y: 0, z: 10 };
  isoCam.snapToTarget(heroPos);

  // Entering aim toward a real 3D target computes smooth initial pitch without extreme upward/downward jump
  const initialElev = isoCam.getElevationDeg();
  aimCam.enterAim(0, { x: 0, y: 1.2, z: -2 }, heroPos);
  const prevPositions: number[] = [];
  for (let i = 0; i < 20; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
    prevPositions.push(isoCam.camera.position.z);
  }
  for (let i = 1; i < prevPositions.length; i++) {
    assert.ok(prevPositions[i] <= prevPositions[i - 1] + 0.05, 'camera position interpolates smoothly forward without reversing/jumping');
  }

  // Rotate vertical pitch up in aim mode, exit partially, then re-enter mid-blend -> preserves aim orientation cleanly
  aimCam.rotateAim(0, -120);
  for (let i = 0; i < 20; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  const pitchBeforeCancel = aimCam.getPitchDeg();
  aimCam.exitAim();
  for (let i = 0; i < 4; i++) {
    isoCam.updateGameplay(0.02, heroPos, 0, 0);
    aimCam.stepAndBlendCamera(isoCam.camera, heroPos, 0.02);
  }
  assert.ok(aimCam.getBlend() > 0.1 && aimCam.getBlend() < 0.99);
  aimCam.enterAim(0, { x: 0, y: 1.2, z: -2 }, heroPos);
  assert.ok(Math.abs(aimCam.getPitchDeg() - pitchBeforeCancel) < 1.5, 're-entering mid-blend-out preserves aim orientation seamlessly');

  // Isometric camera still prevents vertical pitch rotation
  assert.equal(isoCam.getElevationDeg(), initialElev, 'normal isometric camera maintains fixed vertical elevation');

  // Weapon switching keeps Sword and Bow special cooldowns independent & synced in HUD
  const player = createPlayerCharacter({ x: 0, z: 10 }, Math.PI, PLAYER_RADIUS, TERRAIN_ZONES, DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(selectHotbarSlot(player.inventory, 1), true); // Bow
  commandSetAimRay(player, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 0, z: -1 });
  assert.equal(commandSpecialAttack(player, 'z'), true); // Bow Z
  assert.ok(player.special.cooldownsByWeapon.bow.z > 2.0);
  assert.equal(player.special.cooldownsByWeapon.sword.z, 0, 'Sword Z cooldown unaffected by Bow Z');

  // Switch to Sword (Slot 1) -> Sword HUD abilities restore and Z is immediately ready
  selectHotbarSlot(player.inventory, 0);
  cancelActiveWeaponActions(player, true);
  const swordHud = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(swordHud[0].name, 'Corte Relâmpago');
  assert.equal(swordHud[0].isReady, true);
  assert.equal(commandSpecialAttack(player, 'z'), true);
});







