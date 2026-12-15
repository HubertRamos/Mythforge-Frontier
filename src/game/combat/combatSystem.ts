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
  computeEquippedStatSummary,
  getEffectiveCombatWeaponDefinition,
  getEquippedWeaponDefinition,
} from '../equipment/equipmentSystem';
import { DEFAULT_DODGE_CONFIG, isDodgeInvulnerable, WaterSamplerFn } from '../movement/movementSystem';
import { buildBowComboSpawnRequests } from '../weapons/bowWeapon';
import {
  checkSpecialMeleeContact,
  checkSpecialWaveContact,
  computeScaledChargeValues,
  SPECIAL_ATTACK_SPECS,
  WeaponSpecialSet,
} from '../weapons/specialAttacks';
import {
  checkSwordContact,
  hasSwordHitEnemy,
  markSwordHitEnemy,
} from '../weapons/swordWeapon';
import {
  ArenaBounds,
  EnemyAttackType,
  ObstacleShape,
  SpecialAttackKey,
  TerrainZone,
} from '../core/types';
import { COMBAT_BALANCE } from './balanceConfig';
import { DamageModifierSet } from './damageSystem';
import {
  ProjectileImpactEvent,
  ProjectileTargetActor,
  ProjectileWorld,
  spawnProjectile,
  stepProjectiles,
} from './projectileSystem';
import { recordUnarmedPracticeHit, UnarmedUnlockResult } from './unarmedTechniques';
import { VoxelColliderQuery } from '../world/chunkSystem';

export interface CombatDamagePopupTrigger {
  worldX: number;
  worldY: number;
  worldZ: number;
  amount: number;
  isCritical: boolean;
  isHeavy: boolean;
  isPlayerHurt: boolean;
  isBlocked: boolean;
}

export interface ProjectileEnemyHitSummary {
  enemyId: string;
  damage: number;
  killed: boolean;
  staggered: boolean;
  isCritical: boolean;
  hitX: number;
  hitY: number;
  hitZ: number;
  behavior: 'standard' | 'explosive' | 'piercing' | 'rain';
}

export interface CombatFrameEvents {
  playerSwordSwingStarted: number | null; // combo step 1..3
  playerSwordHitEnemy: {
    enemyId: string;
    damage: number;
    killed: boolean;
    staggered: boolean;
    isCritical: boolean;
    step: number;
    hitX: number;
    hitZ: number;
  } | null;
  playerBowStartedDrawStep: 1 | 2 | 3 | null;
  bowJustReachedFullCharge: boolean;
  playerBowShotFired: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    step: 1 | 2 | 3;
    count: number;
    chargeRatio: number;
  } | null;
  playerProjectileHitEnemy: ProjectileEnemyHitSummary | null;
  playerProjectileHits: ProjectileEnemyHitSummary[];
  projectileExplosions: {
    x: number;
    y: number;
    z: number;
    radius: number;
    hitCount: number;
  }[];
  projectileImpacts: ProjectileImpactEvent[];
  playerSpecialEnteredActive: SpecialAttackKey | null;
  playerSpecialEnteredActiveWeaponSet: WeaponSpecialSet | null;
  specialJustReachedFullCharge: boolean;
  playerSpecialHitEnemy: {
    enemyId: string;
    key: SpecialAttackKey;
    damage: number;
    killed: boolean;
    staggered: boolean;
    isCritical: boolean;
    hitX: number;
    hitZ: number;
    fromWave: boolean;
  } | null;
  playerJustLanded: boolean;
  playerWaterEntered: number | null;
  playerWaterExited: boolean;
  playerWaterDamage: { damage: number; reason: 'drowning' | 'pressure'; killed: boolean } | null;
  playerBlocked: { damage: number; hitX: number; hitZ: number } | null;
  playerGuardBroken?: boolean;
  playerCounterHit?: boolean;
  unarmedUnlockedTechniques: UnarmedUnlockResult[];
  enemyWindupStarted: EnemyAttackType | null;
  enemyAttackStarted: EnemyAttackType | null;
  playerHurt: { damage: number; killed: boolean } | null;
  damagePopups: CombatDamagePopupTrigger[];
  recommendedHitstop: number;
  recommendedShake: number;
}

export interface CombatSimulationOptions {
  projectiles?: ProjectileWorld;
  projectileObstacles?: readonly ObstacleShape[];
  voxelCollider?: VoxelColliderQuery;
  waterSampler?: WaterSamplerFn;
  playerModifiers?: DamageModifierSet;
  suppressCrits?: boolean;
}

/**
 * Central Combat Simulation Step.
 * Handles player melee/ranged/special execution, projectile collisions,
 * multi-target hitboxes without duplicate hits, centralized damage calculation,
 * and enemy AI/impact reactions.
 */
export function stepCombatSimulation(
  player: PlayerCharacter,
  enemyOrEnemies: SentinelEnemy | readonly SentinelEnemy[],
  dt: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
  options?: CombatSimulationOptions,
): CombatFrameEvents {
  const enemies: readonly SentinelEnemy[] = Array.isArray(enemyOrEnemies)
    ? enemyOrEnemies
    : [enemyOrEnemies];

  const events: CombatFrameEvents = {
    playerSwordSwingStarted: null,
    playerSwordHitEnemy: null,
    playerBowStartedDrawStep: null,
    bowJustReachedFullCharge: false,
    playerBowShotFired: null,
    playerProjectileHitEnemy: null,
    playerProjectileHits: [],
    projectileExplosions: [],
    projectileImpacts: [],
    playerSpecialEnteredActive: null,
    playerSpecialEnteredActiveWeaponSet: null,
    specialJustReachedFullCharge: false,
    playerSpecialHitEnemy: null,
    playerJustLanded: false,
    playerWaterEntered: null,
    playerWaterExited: false,
    playerWaterDamage: null,
    playerBlocked: null,
    playerGuardBroken: false,
    playerCounterHit: false,
    unarmedUnlockedTechniques: [],
    enemyWindupStarted: null,
    enemyAttackStarted: null,
    playerHurt: null,
    damagePopups: [],
    recommendedHitstop: 0,
    recommendedShake: 0,
  };

  const equippedWeapon = getEquippedWeaponDefinition(player.inventory);
  const equipStats = computeEquippedStatSummary(player.inventory);
  const baseMods = options?.playerModifiers;
  const effectiveModifiers: DamageModifierSet | undefined =
    baseMods || equipStats.attackBonus > 0 || equipStats.critChanceBonus > 0
      ? {
          flatDamageBonus: (baseMods?.flatDamageBonus ?? 0) + equipStats.attackBonus,
          damageMultiplier: baseMods?.damageMultiplier,
          critChanceBonus: (baseMods?.critChanceBonus ?? 0) + equipStats.critChanceBonus,
          critMultiplierBonus: baseMods?.critMultiplierBonus,
          poiseDamageMultiplier: baseMods?.poiseDamageMultiplier,
          knockbackMultiplier: baseMods?.knockbackMultiplier,
        }
      : undefined;

  const prevSwingActive = player.sword.isAttacking;
  const prevStep = player.sword.currentStepIndex;

  const playerStep = stepPlayerCharacter(
    player,
    dt,
    obstacles,
    bounds,
    zones,
    groundHeightAt,
    options?.voxelCollider,
    options?.waterSampler,
  );
  const swordTick = playerStep.swordEvents;
  const bowTick = playerStep.bowEvents;
  const specialTick = playerStep.specialEvents;
  events.playerJustLanded = playerStep.justLanded;
  events.playerWaterEntered = playerStep.justEnteredWater ? playerStep.waterEntryImpactSpeed : null;
  events.playerWaterExited = playerStep.justExitedWater;
  if (playerStep.waterDamageTaken > 0 && playerStep.waterDamageReason) {
    events.playerWaterDamage = {
      damage: playerStep.waterDamageTaken,
      reason: playerStep.waterDamageReason,
      killed: !player.alive,
    };
    events.damagePopups.push({
      worldX: player.movement.x,
      worldY: player.movement.y + 1.85,
      worldZ: player.movement.z,
      amount: playerStep.waterDamageTaken,
      isCritical: false,
      isHeavy: playerStep.waterDamageReason === 'pressure',
      isPlayerHurt: true,
      isBlocked: false,
    });
  }
  events.playerSpecialEnteredActive = specialTick.enteredActive;
  events.playerSpecialEnteredActiveWeaponSet = specialTick.enteredActiveWeaponSet;
  events.specialJustReachedFullCharge = specialTick.justReachedFullCharge;
  events.bowJustReachedFullCharge = bowTick.justReachedFullCharge;
  if (bowTick.startedDraw) {
    events.playerBowStartedDrawStep = bowTick.activeStep.step;
  }

  if (
    (!prevSwingActive && player.sword.isAttacking) ||
    swordTick.startedComboFollowup ||
    (player.sword.isAttacking &&
      player.sword.currentStepIndex !== prevStep &&
      player.sword.phase === 'windup')
  ) {
    events.playerSwordSwingStarted = swordTick.step.step;
  }

  // 1. Basic melee (sword 3-hit or unarmed 5-hit/aerial/counter) multi-target hit detection
  if (swordTick.canCheckHit) {
    const combatWeapon = equippedWeapon ?? getEffectiveCombatWeaponDefinition(player.inventory);
    const isUnarmed = combatWeapon?.id === 'unarmed_fists';
    const baseDmg = combatWeapon?.baseDamage ?? swordTick.step.damage;
    const attackMult = swordTick.step.damageMultiplier ?? swordTick.step.damage / Math.max(1, baseDmg);
    const critChance = combatWeapon?.critChance ?? COMBAT_BALANCE.weapons.sword.critChance;
    const critMult = combatWeapon?.critMultiplier ?? COMBAT_BALANCE.weapons.sword.critMultiplier;
    const poiseDmg = swordTick.step.poiseDamage ?? (swordTick.step.step >= 3 ? 2.2 : 1);
    const attackKind = swordTick.step.attackKind ?? (swordTick.step.step >= 3 ? 'heavy' : 'light');
    const isHeavyVisual = attackKind === 'heavy' || swordTick.step.step >= 3;

    for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
      const enemy = enemies[eIdx];
      if (enemy.state === 'death' || enemy.hp <= 0 || hasSwordHitEnemy(player.sword, enemy.id)) {
        continue;
      }
      const hit = checkSwordContact(
        { x: player.movement.x, z: player.movement.z },
        player.sword.swingYaw,
        { x: enemy.x, z: enemy.z },
        enemy.radius,
        swordTick.step,
      );
      if (!hit) continue;

      markSwordHitEnemy(player.sword, enemy.id);
      const dmgRes = applyDamageToEnemy(enemy, {
        baseDamage: baseDmg,
        attackMultiplier: attackMult,
        attackKind,
        critChance,
        critMultiplier: critMult,
        poiseDamage: poiseDmg,
        knockback: swordTick.step.knockback,
        attackerPos: { x: player.movement.x, z: player.movement.z },
        modifiers: effectiveModifiers,
        suppressCrit: options?.suppressCrits,
        isUnarmed,
        interruptOnHit: Boolean(swordTick.step.interruptsWindup),
      });

      if (dmgRes.damaged) {
        if (isUnarmed) {
          const unlocks = recordUnarmedPracticeHit(player.unarmed, 1);
          if (unlocks.length > 0) {
            events.unarmedUnlockedTechniques.push(...unlocks);
          }
          if (player.sword.isCounterAttack) {
            events.playerCounterHit = true;
          }
        }
        const hitX = (player.movement.x + enemy.x) * 0.5;
        const hitZ = (player.movement.z + enemy.z) * 0.5;
        events.playerSwordHitEnemy = {
          enemyId: enemy.id,
          damage: dmgRes.finalDamage,
          killed: dmgRes.killed,
          staggered: dmgRes.staggered,
          isCritical: dmgRes.isCritical,
          step: swordTick.step.step,
          hitX,
          hitZ,
        };
        events.damagePopups.push({
          worldX: enemy.x,
          worldY: enemy.y + enemy.height * 0.9,
          worldZ: enemy.z,
          amount: dmgRes.finalDamage,
          isCritical: dmgRes.isCritical,
          isHeavy: isHeavyVisual,
          isPlayerHurt: false,
          isBlocked: false,
        });
        events.recommendedHitstop = Math.max(
          events.recommendedHitstop,
          dmgRes.killed ? 0.065 : isHeavyVisual ? 0.05 : 0.03,
        );
        events.recommendedShake = Math.max(
          events.recommendedShake,
          dmgRes.killed ? 0.55 : isHeavyVisual ? 0.42 : 0.22,
        );
      }
    }
  }

  // 2. Ranged Bow Combo / Special Projectile Spawn & Swept Projectile Simulation
  if (bowTick.shouldFireProjectile && options?.projectiles) {
    const bowSpec = equippedWeapon?.rangedSpec ?? COMBAT_BALANCE.weapons.bow;
    const spawnReqs = buildBowComboSpawnRequests(
      { x: player.movement.x, y: player.movement.y, z: player.movement.z },
      player.bow.aimYaw,
      player.bow.aimTarget3D ?? player.aimTarget3D,
      bowSpec,
      player.bow.lastShotStepIndex,
      player.bow.lastChargeRatio,
      player.bow.aimRayDir ?? player.aimRayDir,
    );
    for (let s = 0; s < spawnReqs.length; s++) {
      const req = spawnReqs[s];
      if (equippedWeapon) {
        req.damage.baseDamage = equippedWeapon.baseDamage;
        req.damage.critChance = equippedWeapon.critChance;
        req.damage.critMultiplier = equippedWeapon.critMultiplier;
      }
      if (effectiveModifiers) {
        req.damage.modifiers = effectiveModifiers;
      }
      if (options.suppressCrits) {
        req.damage.suppressCrit = true;
      }
      spawnProjectile(options.projectiles, req);
    }
    const first = spawnReqs[0];
    events.playerBowShotFired = {
      x: first.origin.x,
      y: first.origin.y,
      z: first.origin.z,
      yaw: player.bow.aimYaw,
      step: bowTick.shotStep.step,
      count: spawnReqs.length,
      chargeRatio: player.bow.lastChargeRatio,
    };
  }

  if (specialTick.spawnedProjectiles.length > 0 && options?.projectiles) {
    for (let s = 0; s < specialTick.spawnedProjectiles.length; s++) {
      const req = specialTick.spawnedProjectiles[s];
      if (effectiveModifiers) {
        req.damage.modifiers = effectiveModifiers;
      }
      if (options.suppressCrits) {
        req.damage.suppressCrit = true;
      }
      spawnProjectile(options.projectiles, req);
    }
  }

  if (options?.projectiles && options.projectiles.projectiles.length > 0) {
    const actorTargets: ProjectileTargetActor[] = [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      actorTargets.push({
        id: e.id,
        x: e.x,
        y: e.y,
        z: e.z,
        radius: e.radius,
        height: e.height,
        alive: e.state !== 'death' && e.hp > 0,
      });
    }

    const impacts = stepProjectiles(
      options.projectiles,
      dt,
      actorTargets,
      options.projectileObstacles ?? obstacles,
      bounds,
      zones,
      groundHeightAt,
      options.voxelCollider,
    );
    events.projectileImpacts.push(...impacts);

    for (let i = 0; i < impacts.length; i++) {
      const imp = impacts[i];
      if (imp.hitType === 'actor' && imp.targetId) {
        const targetEnemy = enemies.find((e) => e.id === imp.targetId);
        if (targetEnemy) {
          const dmgRes = applyDamageToEnemy(targetEnemy, {
            baseDamage: imp.damagePayload.baseDamage,
            attackMultiplier: imp.damagePayload.attackMultiplier,
            attackKind: imp.damagePayload.attackKind,
            critChance: imp.damagePayload.critChance,
            critMultiplier: imp.damagePayload.critMultiplier,
            poiseDamage: imp.damagePayload.poiseDamage,
            knockback: imp.damagePayload.knockback,
            attackerPos: {
              x: imp.x - imp.dirX * 3.0,
              z: imp.z - imp.dirZ * 3.0,
            },
            modifiers: imp.damagePayload.modifiers,
            forceCrit: imp.damagePayload.forceCrit,
            suppressCrit: imp.damagePayload.suppressCrit,
          });

          if (dmgRes.damaged) {
            const hitSummary: ProjectileEnemyHitSummary = {
              enemyId: targetEnemy.id,
              damage: dmgRes.finalDamage,
              killed: dmgRes.killed,
              staggered: dmgRes.staggered,
              isCritical: dmgRes.isCritical,
              hitX: imp.x,
              hitY: imp.y,
              hitZ: imp.z,
              behavior: imp.behavior,
            };
            events.playerProjectileHitEnemy = hitSummary;
            events.playerProjectileHits.push(hitSummary);
            events.damagePopups.push({
              worldX: targetEnemy.x,
              worldY: targetEnemy.y + targetEnemy.height * 0.9,
              worldZ: targetEnemy.z,
              amount: dmgRes.finalDamage,
              isCritical: dmgRes.isCritical,
              isHeavy: dmgRes.isCritical || imp.behavior === 'piercing',
              isPlayerHurt: false,
              isBlocked: false,
            });
            events.recommendedHitstop = Math.max(
              events.recommendedHitstop,
              dmgRes.killed ? 0.06 : imp.behavior === 'piercing' ? 0.042 : dmgRes.isCritical ? 0.04 : 0.022,
            );
            events.recommendedShake = Math.max(
              events.recommendedShake,
              dmgRes.killed ? 0.5 : imp.behavior === 'piercing' ? 0.36 : dmgRes.isCritical ? 0.34 : 0.16,
            );
          }
        }
      }

      // Explosive Arrow (Z) AoE detonation on impact with enemy, obstacle, or terrain
      if (imp.behavior === 'explosive' && imp.explosion && imp.hitType !== 'bounds') {
        const exp = imp.explosion;
        let blastHits = 0;
        for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
          const enemy = enemies[eIdx];
          if (enemy.state === 'death' || enemy.hp <= 0) continue;
          const distXZ = Math.hypot(enemy.x - imp.x, enemy.z - imp.z);
          if (distXZ > exp.radius + enemy.radius) continue;

          const dmgRes = applyDamageToEnemy(enemy, {
            baseDamage: exp.damage,
            attackMultiplier: 1.0,
            attackKind: 'special',
            critChance: exp.critChance,
            critMultiplier: exp.critMultiplier,
            poiseDamage: exp.poiseDamage,
            knockback: exp.knockback,
            attackerPos: { x: imp.x, z: imp.z },
            modifiers: imp.damagePayload.modifiers,
            suppressCrit: imp.damagePayload.suppressCrit,
          });
          if (dmgRes.damaged) {
            blastHits++;
            const hitSummary: ProjectileEnemyHitSummary = {
              enemyId: enemy.id,
              damage: dmgRes.finalDamage,
              killed: dmgRes.killed,
              staggered: dmgRes.staggered,
              isCritical: dmgRes.isCritical,
              hitX: enemy.x,
              hitY: enemy.y + enemy.height * 0.65,
              hitZ: enemy.z,
              behavior: 'explosive',
            };
            events.playerProjectileHitEnemy = hitSummary;
            events.playerProjectileHits.push(hitSummary);
            events.damagePopups.push({
              worldX: enemy.x,
              worldY: enemy.y + enemy.height * 1.05,
              worldZ: enemy.z,
              amount: dmgRes.finalDamage,
              isCritical: dmgRes.isCritical,
              isHeavy: true,
              isPlayerHurt: false,
              isBlocked: false,
            });
            events.recommendedHitstop = Math.max(events.recommendedHitstop, dmgRes.killed ? 0.075 : 0.05);
          }
        }
        events.projectileExplosions.push({
          x: imp.x,
          y: imp.y,
          z: imp.z,
          radius: exp.radius,
          hitCount: blastHits,
        });
        events.recommendedShake = Math.max(events.recommendedShake, 0.56);
      }
    }
  }

  // 3. Special Attack melee hit detection across all enemies (Set-tracked multi-target)
  if (specialTick.canCheckMeleeHit && specialTick.spec) {
    const spec = specialTick.spec;
    const isUnarmedSpecial = player.special.weaponSet === 'unarmed';
    const unarmedSpec = player.special.activeUnarmedSpec;
    const spMeta = COMBAT_BALANCE.specialMultipliers[spec.key];
    const scaledCharge = computeScaledChargeValues(
      player.special.weaponSet,
      spec.key,
      player.special.releaseChargeRatio,
      unarmedSpec,
    );
    const effectiveSpec =
      scaledCharge.rangeScale === 1
        ? spec
        : { ...spec, range: spec.range * scaledCharge.rangeScale };

    for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
      const enemy = enemies[eIdx];
      if (
        enemy.state === 'death' ||
        enemy.hp <= 0 ||
        player.special.hitEnemyIds.has(enemy.id)
      ) {
        continue;
      }
      const hit = checkSpecialMeleeContact(
        { x: player.movement.x, z: player.movement.z },
        player.special.swingYaw,
        { x: enemy.x, z: enemy.z },
        enemy.radius,
        effectiveSpec,
      );
      if (!hit) continue;

      player.special.hitEnemyIds.add(enemy.id);
      const dmgRes = applyDamageToEnemy(enemy, {
        baseDamage: Math.round(spec.damage * scaledCharge.damageScale),
        attackMultiplier: isUnarmedSpecial ? 1.0 : spMeta.damageMultiplier,
        attackKind: 'special',
        critChance: isUnarmedSpecial ? COMBAT_BALANCE.weapons.unarmed.critChance + 0.04 : spMeta.critChance,
        critMultiplier: isUnarmedSpecial ? COMBAT_BALANCE.weapons.unarmed.critMultiplier : spMeta.critMultiplier,
        poiseDamage: spec.poiseDamage,
        knockback: spec.knockback,
        attackerPos: { x: player.movement.x, z: player.movement.z },
        modifiers: effectiveModifiers,
        suppressCrit: options?.suppressCrits,
        isUnarmed: isUnarmedSpecial,
        interruptOnHit: Boolean(isUnarmedSpecial && unarmedSpec?.interruptsWindup),
      });

      if (dmgRes.damaged) {
        if (isUnarmedSpecial) {
          const unlocks = recordUnarmedPracticeHit(player.unarmed, 1);
          if (unlocks.length > 0) {
            events.unarmedUnlockedTechniques.push(...unlocks);
          }
        }
        events.playerSpecialHitEnemy = {
          enemyId: enemy.id,
          key: spec.key,
          damage: dmgRes.finalDamage,
          killed: dmgRes.killed,
          staggered: dmgRes.staggered,
          isCritical: dmgRes.isCritical,
          hitX: (player.movement.x + enemy.x) * 0.5,
          hitZ: (player.movement.z + enemy.z) * 0.5,
          fromWave: false,
        };
        events.damagePopups.push({
          worldX: enemy.x,
          worldY: enemy.y + enemy.height * 0.92,
          worldZ: enemy.z,
          amount: dmgRes.finalDamage,
          isCritical: dmgRes.isCritical,
          isHeavy: true,
          isPlayerHurt: false,
          isBlocked: false,
        });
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

  // 4. Special Attack C traveling pressure wave hit detection across all enemies
  const wave = player.special.wave;
  if (wave && wave.active) {
    const specC = SPECIAL_ATTACK_SPECS.c;
    const spMetaC = COMBAT_BALANCE.specialMultipliers.c;

    for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
      const enemy = enemies[eIdx];
      if (
        enemy.state === 'death' ||
        enemy.hp <= 0 ||
        player.special.hitEnemyIds.has(enemy.id)
      ) {
        continue;
      }
      if (!checkSpecialWaveContact(wave, { x: enemy.x, z: enemy.z }, enemy.radius)) {
        continue;
      }

      player.special.hitEnemyIds.add(enemy.id);
      const dmgRes = applyDamageToEnemy(enemy, {
        baseDamage: wave.damage,
        attackMultiplier: spMetaC.damageMultiplier,
        attackKind: 'special',
        critChance: spMetaC.critChance,
        critMultiplier: spMetaC.critMultiplier,
        poiseDamage: wave.poiseDamage,
        knockback: wave.knockback,
        attackerPos: { x: wave.x - wave.dirX, z: wave.z - wave.dirZ },
        modifiers: effectiveModifiers,
        suppressCrit: options?.suppressCrits,
      });

      if (dmgRes.damaged) {
        events.playerSpecialHitEnemy = {
          enemyId: enemy.id,
          key: 'c',
          damage: dmgRes.finalDamage,
          killed: dmgRes.killed,
          staggered: dmgRes.staggered,
          isCritical: dmgRes.isCritical,
          hitX: enemy.x,
          hitZ: enemy.z,
          fromWave: true,
        };
        events.damagePopups.push({
          worldX: enemy.x,
          worldY: enemy.y + enemy.height * 0.92,
          worldZ: enemy.z,
          amount: dmgRes.finalDamage,
          isCritical: dmgRes.isCritical,
          isHeavy: true,
          isPlayerHurt: false,
          isBlocked: false,
        });
        events.recommendedHitstop = Math.max(events.recommendedHitstop, dmgRes.killed ? 0.085 : 0.07);
        events.recommendedShake = Math.max(events.recommendedShake, dmgRes.killed ? 0.8 : 0.68);
      }
    }
  }

  // 5. Step all active enemies and apply their attack results to player
  const playerInvuln = isDodgeInvulnerable(player.movement, DEFAULT_DODGE_CONFIG);
  const rawAttackPhase = player.special.isExecuting
    ? player.special.phase
    : player.bow.isAttacking
      ? player.bow.phase
      : player.sword.phase;
  const playerAttackPhase: 'idle' | 'windup' | 'active' | 'recovery' =
    rawAttackPhase === 'charging' ? 'windup' : rawAttackPhase;

  for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
    const enemy = enemies[eIdx];
    const enemyResult: EnemyTickResult = stepSentinelEnemy(
      enemy,
      {
        pos: { x: player.movement.x, z: player.movement.z },
        radius: player.movement.radius,
        alive: player.alive,
        invulnerable: playerInvuln,
        isAttacking: player.sword.isAttacking || player.bow.isAttacking || player.special.isExecuting,
        attackPhase: playerAttackPhase,
        isDefending: player.isDefending,
      },
      dt,
      obstacles,
      bounds,
      zones,
    );

    if (enemyResult.startedWindup) events.enemyWindupStarted = enemyResult.startedWindup;
    if (enemyResult.startedAttack) events.enemyAttackStarted = enemyResult.startedAttack;

    if (enemyResult.dealtDamage > 0) {
      const dmgRes = applyDamageToPlayer(
        player,
        enemyResult.dealtDamage,
        { x: enemy.x, z: enemy.z },
        { isHeavy: enemyResult.dealtDamage >= 24 },
      );
      if (dmgRes.damaged) {
        if (dmgRes.guardBroken) {
          events.playerGuardBroken = true;
        }
        if (dmgRes.blocked) {
          events.playerBlocked = {
            damage: dmgRes.finalDamage,
            hitX: (player.movement.x + enemy.x) * 0.5,
            hitZ: (player.movement.z + enemy.z) * 0.5,
          };
          events.damagePopups.push({
            worldX: player.movement.x,
            worldY: player.movement.y + 1.85,
            worldZ: player.movement.z,
            amount: dmgRes.finalDamage,
            isCritical: false,
            isHeavy: false,
            isPlayerHurt: true,
            isBlocked: true,
          });
          events.recommendedHitstop = Math.max(events.recommendedHitstop, 0.032);
          events.recommendedShake = Math.max(events.recommendedShake, 0.24);
        } else {
          events.playerHurt = {
            damage: dmgRes.finalDamage,
            killed: !player.alive,
          };
          events.damagePopups.push({
            worldX: player.movement.x,
            worldY: player.movement.y + 1.85,
            worldZ: player.movement.z,
            amount: dmgRes.finalDamage,
            isCritical: false,
            isHeavy: enemyResult.dealtDamage >= 24 || Boolean(dmgRes.guardBroken),
            isPlayerHurt: true,
            isBlocked: false,
          });
          events.recommendedHitstop = Math.max(events.recommendedHitstop, !player.alive ? 0.07 : 0.048);
          events.recommendedShake = Math.max(events.recommendedShake, !player.alive ? 0.65 : 0.48);
        }
      }
    }
  }

  return events;
}
