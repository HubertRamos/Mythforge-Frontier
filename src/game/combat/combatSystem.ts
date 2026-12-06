import {
  applyDamageToPlayer,
  PlayerCharacter,
  stepPlayerCharacter,
} from '../character/playerCharacter';
import {
  applyDamageToEnemy,
  EnemyTickResult,
  SentinelEnemy,
  stepSentinelEnemy,
} from '../enemies/sentinelEnemy';
import {
  checkSpecialMeleeContact,
  checkSpecialWaveContact,
  SPECIAL_ATTACK_SPECS,
} from '../weapons/specialAttacks';
import { checkSwordContact } from '../weapons/swordWeapon';
import {
  ArenaBounds,
  EnemyAttackType,
  ObstacleShape,
  SpecialAttackKey,
  TerrainZone,
} from '../core/types';
import { isDodgeInvulnerable, DEFAULT_DODGE_CONFIG } from '../movement/movementSystem';

export interface CombatFrameEvents {
  playerSwordSwingStarted: number | null; // combo step 1..3
  playerSwordHitEnemy: { damage: number; killed: boolean; step: number; hitX: number; hitZ: number } | null;
  playerSpecialEnteredActive: SpecialAttackKey | null;
  playerSpecialHitEnemy: {
    key: SpecialAttackKey;
    damage: number;
    killed: boolean;
    hitX: number;
    hitZ: number;
    fromWave: boolean;
  } | null;
  playerJustLanded: boolean;
  playerBlocked: { damage: number; hitX: number; hitZ: number } | null;
  enemyWindupStarted: EnemyAttackType | null;
  enemyAttackStarted: EnemyAttackType | null;
  playerHurt: { damage: number; killed: boolean } | null;
  recommendedHitstop: number;
  recommendedShake: number;
}

export function stepCombatSimulation(
  player: PlayerCharacter,
  enemy: SentinelEnemy,
  dt: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
): CombatFrameEvents {
  const events: CombatFrameEvents = {
    playerSwordSwingStarted: null,
    playerSwordHitEnemy: null,
    playerSpecialEnteredActive: null,
    playerSpecialHitEnemy: null,
    playerJustLanded: false,
    playerBlocked: null,
    enemyWindupStarted: null,
    enemyAttackStarted: null,
    playerHurt: null,
    recommendedHitstop: 0,
    recommendedShake: 0,
  };

  const prevSwingActive = player.sword.isAttacking;
  const prevStep = player.sword.currentStepIndex;
  const playerStep = stepPlayerCharacter(player, dt, obstacles, bounds, zones);
  const swordTick = playerStep.swordEvents;
  const specialTick = playerStep.specialEvents;
  events.playerJustLanded = playerStep.justLanded;
  events.playerSpecialEnteredActive = specialTick.enteredActive;

  if (
    (!prevSwingActive && player.sword.isAttacking) ||
    swordTick.startedComboFollowup ||
    (player.sword.isAttacking &&
      player.sword.currentStepIndex !== prevStep &&
      player.sword.phase === 'windup')
  ) {
    events.playerSwordSwingStarted = swordTick.step.step;
  }

  // Basic 3-hit sword contact during active frames
  if (swordTick.canCheckHit && enemy.state !== 'death' && enemy.hp > 0) {
    const hit = checkSwordContact(
      { x: player.movement.x, z: player.movement.z },
      player.sword.swingYaw,
      { x: enemy.x, z: enemy.z },
      enemy.radius,
      swordTick.step,
    );
    if (hit) {
      player.sword.hitAppliedThisSwing = true;
      const poiseDmg = swordTick.step.step === 3 ? 2 : 1;
      const dmgRes = applyDamageToEnemy(
        enemy,
        swordTick.step.damage,
        { x: player.movement.x, z: player.movement.z },
        swordTick.step.knockback,
        poiseDmg,
      );
      if (dmgRes.damaged) {
        events.playerSwordHitEnemy = {
          damage: swordTick.step.damage,
          killed: dmgRes.killed,
          step: swordTick.step.step,
          hitX: (player.movement.x + enemy.x) * 0.5,
          hitZ: (player.movement.z + enemy.z) * 0.5,
        };
        events.recommendedHitstop = dmgRes.killed ? 0.065 : swordTick.step.step === 3 ? 0.05 : 0.03;
        events.recommendedShake = dmgRes.killed ? 0.55 : swordTick.step.step === 3 ? 0.42 : 0.22;
      }
    }
  }

  // Special Attack melee hit detection (supports multi-target Set tracking)
  if (
    specialTick.canCheckMeleeHit &&
    specialTick.spec &&
    enemy.state !== 'death' &&
    enemy.hp > 0 &&
    !player.special.hitEnemyIds.has(enemy.id)
  ) {
    const spec = specialTick.spec;
    const hit = checkSpecialMeleeContact(
      { x: player.movement.x, z: player.movement.z },
      player.special.swingYaw,
      { x: enemy.x, z: enemy.z },
      enemy.radius,
      spec,
    );
    if (hit) {
      player.special.hitEnemyIds.add(enemy.id);
      const dmgRes = applyDamageToEnemy(
        enemy,
        spec.damage,
        { x: player.movement.x, z: player.movement.z },
        spec.knockback,
        spec.poiseDamage,
      );
      if (dmgRes.damaged) {
        events.playerSpecialHitEnemy = {
          key: spec.key,
          damage: spec.damage,
          killed: dmgRes.killed,
          hitX: (player.movement.x + enemy.x) * 0.5,
          hitZ: (player.movement.z + enemy.z) * 0.5,
          fromWave: false,
        };
        events.recommendedHitstop = Math.max(
          events.recommendedHitstop,
          dmgRes.killed ? 0.085 : spec.key === 'c' ? 0.08 : spec.key === 'x' ? 0.065 : 0.045,
        );
        events.recommendedShake = Math.max(
          events.recommendedShake,
          dmgRes.killed ? 0.8 : spec.key === 'c' ? 0.74 : spec.key === 'x' ? 0.55 : 0.34,
        );
      }
    }
  }

  // Special Attack C traveling pressure wave hit detection
  const wave = player.special.wave;
  if (
    wave &&
    wave.active &&
    enemy.state !== 'death' &&
    enemy.hp > 0 &&
    !player.special.hitEnemyIds.has(enemy.id)
  ) {
    if (checkSpecialWaveContact(wave, { x: enemy.x, z: enemy.z }, enemy.radius)) {
      player.special.hitEnemyIds.add(enemy.id);
      const specC = SPECIAL_ATTACK_SPECS.c;
      const dmgRes = applyDamageToEnemy(
        enemy,
        wave.damage,
        { x: wave.x - wave.dirX, z: wave.z - wave.dirZ },
        wave.knockback,
        wave.poiseDamage,
      );
      if (dmgRes.damaged) {
        events.playerSpecialHitEnemy = {
          key: 'c',
          damage: specC.damage,
          killed: dmgRes.killed,
          hitX: enemy.x,
          hitZ: enemy.z,
          fromWave: true,
        };
        events.recommendedHitstop = Math.max(events.recommendedHitstop, dmgRes.killed ? 0.085 : 0.07);
        events.recommendedShake = Math.max(events.recommendedShake, dmgRes.killed ? 0.8 : 0.68);
      }
    }
  }

  const playerInvuln = isDodgeInvulnerable(player.movement, DEFAULT_DODGE_CONFIG);

  const enemyResult: EnemyTickResult = stepSentinelEnemy(
    enemy,
    {
      pos: { x: player.movement.x, z: player.movement.z },
      radius: player.movement.radius,
      alive: player.alive,
      invulnerable: playerInvuln,
      isAttacking: player.sword.isAttacking || player.special.isExecuting,
      attackPhase: player.special.isExecuting ? player.special.phase : player.sword.phase,
      isDefending: player.isDefending,
    },
    dt,
    obstacles,
    bounds,
    zones,
  );

  events.enemyWindupStarted = enemyResult.startedWindup;
  events.enemyAttackStarted = enemyResult.startedAttack;

  if (enemyResult.dealtDamage > 0) {
    const dmgRes = applyDamageToPlayer(player, enemyResult.dealtDamage, { x: enemy.x, z: enemy.z });
    if (dmgRes.damaged) {
      if (dmgRes.blocked) {
        events.playerBlocked = {
          damage: dmgRes.finalDamage,
          hitX: (player.movement.x + enemy.x) * 0.5,
          hitZ: (player.movement.z + enemy.z) * 0.5,
        };
        events.recommendedHitstop = Math.max(events.recommendedHitstop, 0.032);
        events.recommendedShake = Math.max(events.recommendedShake, 0.24);
      } else {
        events.playerHurt = {
          damage: dmgRes.finalDamage,
          killed: !player.alive,
        };
        events.recommendedHitstop = Math.max(events.recommendedHitstop, !player.alive ? 0.07 : 0.048);
        events.recommendedShake = Math.max(events.recommendedShake, !player.alive ? 0.65 : 0.48);
      }
    }
  }

  return events;
}
