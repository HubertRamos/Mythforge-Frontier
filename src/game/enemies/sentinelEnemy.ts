import {
  COMBAT_BALANCE,
  EnemyArchetypeConfig,
  EnemyWeightClass,
} from '../combat/balanceConfig';
import {
  calculateCombatDamage,
  DamageCalculationRequest,
  DamageResolution,
  HitReactionKind,
} from '../combat/damageSystem';
import {
  angleDiff,
  clamp,
  dampAngle,
  distance2D,
  getTerrainHeightAt,
  isPointInAttackArc,
  resolveCircleObstacles,
  yawFromDelta,
} from '../core/math';
import {
  ArenaBounds,
  EnemyAttackType,
  EnemyState,
  ObstacleShape,
  TerrainZone,
  Vec2,
} from '../core/types';

export interface SentinelAttackSpec {
  type: EnemyAttackType;
  windupDuration: number;
  activeDuration: number;
  recoverDuration: number;
  range: number;
  halfArcRad: number;
  damage: number;
  lungeSpeed: number;
  trackingCutoff: number; // stop tracking player yaw near end of windup so Q-dash can evade
}

export const SENTINEL_ATTACKS: Record<EnemyAttackType, SentinelAttackSpec> = {
  quick: {
    type: 'quick',
    windupDuration: 0.34,
    activeDuration: 0.14,
    recoverDuration: 0.44,
    range: 2.35,
    halfArcRad: (58 * Math.PI) / 180,
    damage: 14,
    lungeSpeed: 1.9,
    trackingCutoff: 0.12,
  },
  heavy: {
    type: 'heavy',
    windupDuration: 0.72,
    activeDuration: 0.2,
    recoverDuration: 0.88,
    range: 2.95,
    halfArcRad: (74 * Math.PI) / 180,
    damage: 28,
    lungeSpeed: 3.8,
    trackingCutoff: 0.24,
  },
};

export interface SentinelEnemy {
  id: string;
  archetypeId: string;
  name: string;
  weightClass: EnemyWeightClass;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  armorMitigation: number;
  knockbackResistance: number;
  state: EnemyState;
  stateTimer: number;
  attackType: EnemyAttackType;
  lastAttackType: EnemyAttackType;
  aggroActive: boolean;
  detectRange: number;
  leashRange: number;
  attackRange: number;
  attackHalfArcRad: number;
  moveSpeed: number;
  strafeDir: 1 | -1;
  decisionIndex: number;
  poise: number;
  maxPoise: number;
  flinchTimer: number;
  flinchDuration: number;
  staggerDuration: number;
  staggerImmunityDuration: number;
  staggerImmunityTimer: number;
  lastHitReaction: HitReactionKind;
  evadeCooldown: number;
  attackCooldown: number;
  hitDealtThisAttack: boolean;
  hitFlashTimer: number;
  knockbackVx: number;
  knockbackVz: number;
  distanceTraveled: number;
  deathProgress: number;
  isPracticeDummy?: boolean;
  practiceKind?: 'combat_dummy' | 'archery_target';
  respawnTimer?: number;
  homePos: Vec2;
  targetPosSnapshot: Vec2;
}

export interface PlayerAwarenessInput {
  pos: Vec2;
  radius: number;
  alive: boolean;
  invulnerable: boolean;
  isAttacking: boolean;
  attackPhase: 'idle' | 'windup' | 'active' | 'recovery';
  isDefending: boolean;
}

export interface EnemyTickResult {
  startedWindup: EnemyAttackType | null;
  startedAttack: EnemyAttackType | null;
  dealtDamage: number;
  died: boolean;
}

export interface EnemyDamageApplyResult {
  damaged: boolean;
  killed: boolean;
  staggered: boolean;
  flinched: boolean;
  reaction: HitReactionKind;
  finalDamage: number;
  isCritical: boolean;
}

export function createEnemyFromArchetype(
  id: string,
  archetype: EnemyArchetypeConfig,
  spawn: Vec2,
  zones: readonly TerrainZone[],
  radiusOverride?: number,
): SentinelEnemy {
  return {
    id,
    archetypeId: archetype.archetypeId,
    name: archetype.name,
    weightClass: archetype.weightClass,
    x: spawn.x,
    y: getTerrainHeightAt(spawn.x, spawn.z, zones),
    z: spawn.z,
    yaw: 0,
    radius: radiusOverride ?? archetype.radius,
    height: archetype.height,
    hp: archetype.maxHp,
    maxHp: archetype.maxHp,
    armorMitigation: archetype.armorMitigation,
    knockbackResistance: archetype.knockbackResistance,
    state: 'idle',
    stateTimer: 0,
    attackType: 'quick',
    lastAttackType: 'heavy',
    aggroActive: false,
    detectRange: archetype.detectRange,
    leashRange: archetype.leashRange,
    attackRange: SENTINEL_ATTACKS.quick.range,
    attackHalfArcRad: SENTINEL_ATTACKS.quick.halfArcRad,
    moveSpeed: archetype.moveSpeed,
    strafeDir: 1,
    decisionIndex: 0,
    poise: archetype.maxPoise,
    maxPoise: archetype.maxPoise,
    flinchTimer: 0,
    flinchDuration: archetype.flinchDuration,
    staggerDuration: archetype.staggerDuration,
    staggerImmunityDuration: archetype.staggerImmunityDuration,
    staggerImmunityTimer: 0,
    lastHitReaction: 'none',
    evadeCooldown: 0,
    attackCooldown: 0,
    hitDealtThisAttack: false,
    hitFlashTimer: 0,
    knockbackVx: 0,
    knockbackVz: 0,
    distanceTraveled: 0,
    deathProgress: 0,
    homePos: { x: spawn.x, z: spawn.z },
    targetPosSnapshot: { x: spawn.x, z: spawn.z },
  };
}

export function createSentinelEnemy(
  spawn: Vec2,
  radius: number,
  zones: readonly TerrainZone[],
  id = 'forgebane-sentinel-1',
): SentinelEnemy {
  return createEnemyFromArchetype(
    id,
    COMBAT_BALANCE.enemies.sentinel_heavy,
    spawn,
    zones,
    radius,
  );
}

export function createPracticeTargetActor(
  def: {
    id: string;
    kind: 'combat_dummy' | 'archery_target';
    name: string;
    x: number;
    z: number;
    yaw: number;
    radius: number;
    height: number;
    maxHp: number;
  },
  zones: readonly TerrainZone[],
): SentinelEnemy {
  const actor = createEnemyFromArchetype(
    def.id,
    COMBAT_BALANCE.enemies.skirmisher_light,
    { x: def.x, z: def.z },
    zones,
    def.radius,
  );
  actor.name = def.name;
  actor.height = def.height;
  actor.yaw = def.yaw;
  actor.maxHp = def.maxHp;
  actor.hp = def.maxHp;
  actor.armorMitigation = 0;
  actor.knockbackResistance = def.kind === 'archery_target' ? 0.95 : 0.72;
  actor.detectRange = 0;
  actor.leashRange = 0;
  actor.isPracticeDummy = true;
  actor.practiceKind = def.kind;
  actor.respawnTimer = 0;
  return actor;
}

/**
 * Applies structured combat damage to an enemy.
 * Supports either a full DamageCalculationRequest (preferred) or legacy numeric arguments.
 */
export function applyDamageToEnemy(
  enemy: SentinelEnemy,
  amountOrRequest: number | DamageCalculationRequest,
  attackerPos?: Vec2,
  knockbackStrength = 2.8,
  poiseDamage = 1,
): EnemyDamageApplyResult {
  if (enemy.state === 'death' || enemy.hp <= 0) {
    return {
      damaged: false,
      killed: false,
      staggered: false,
      flinched: false,
      reaction: 'none',
      finalDamage: 0,
      isCritical: false,
    };
  }

  const hasArmor =
    enemy.weightClass === 'heavy' &&
    (enemy.state === 'attack' || (enemy.state === 'windup' && enemy.attackType === 'heavy'));

  let resolution: DamageResolution;
  let resolvedAttackerPos: Vec2;
  const isUnarmedHit = typeof amountOrRequest !== 'number' && Boolean(amountOrRequest.isUnarmed);
  const requestsInterrupt =
    typeof amountOrRequest !== 'number' && Boolean(amountOrRequest.interruptOnHit);
  const unarmedHeavyPenalty =
    isUnarmedHit && enemy.weightClass === 'heavy'
      ? 0.38
      : isUnarmedHit && enemy.weightClass === 'medium'
        ? 0.14
        : 0;

  if (typeof amountOrRequest === 'number') {
    resolvedAttackerPos = attackerPos ?? { x: enemy.x, z: enemy.z + 1 };
    resolution = calculateCombatDamage(
      {
        baseDamage: amountOrRequest,
        attackMultiplier: 1.0,
        attackKind: poiseDamage >= 2 ? 'heavy' : 'light',
        critChance: 0,
        critMultiplier: 1.0,
        poiseDamage,
        knockback: knockbackStrength,
        attackerPos: resolvedAttackerPos,
        suppressCrit: true,
      },
      {
        armorMitigation: enemy.armorMitigation,
        knockbackResistance: enemy.knockbackResistance,
        isArmoredState: hasArmor,
      },
    );
  } else {
    resolvedAttackerPos = amountOrRequest.attackerPos;
    resolution = calculateCombatDamage(amountOrRequest, {
      armorMitigation: enemy.armorMitigation,
      knockbackResistance: enemy.knockbackResistance,
      isArmoredState: hasArmor,
      unarmedArmorPenalty: unarmedHeavyPenalty,
    });
  }

  enemy.hp = Math.max(0, enemy.hp - resolution.finalDamage);
  enemy.aggroActive = true;
  enemy.hitFlashTimer = resolution.isCritical ? 0.19 : 0.14;

  const dx = enemy.x - resolvedAttackerPos.x;
  const dz = enemy.z - resolvedAttackerPos.z;
  const len = Math.max(0.001, Math.hypot(dx, dz));
  enemy.knockbackVx = (dx / len) * resolution.effectiveKnockback;
  enemy.knockbackVz = (dz / len) * resolution.effectiveKnockback;

  if (enemy.hp <= 0) {
    enemy.state = 'death';
    enemy.stateTimer = 0;
    enemy.deathProgress = 0;
    enemy.lastHitReaction = 'knockdown';
    return {
      damaged: true,
      killed: true,
      staggered: true,
      flinched: true,
      reaction: 'knockdown',
      finalDamage: resolution.finalDamage,
      isCritical: resolution.isCritical,
    };
  }

  // Weight-class & poise reaction evaluation:
  // - Heavy enemies with active hyperarmor only break if hit by massive poise damage (>= 3.5, e.g. heavy Special)
  // - Explicit interrupt techniques (Counter, Knee Strike, Body Charge, Hook) can interrupt unarmored windups cleanly
  // - Normal poise break interrupts current action cleanly into 'hurt' stagger, followed by immunity window
  // - Non-staggering hits still produce brief physical recoil ('flinch') on unarmored or light targets
  const armorBypassed = !hasArmor || resolution.effectivePoiseDamage >= 3.5;
  const interruptedWindup =
    requestsInterrupt && !hasArmor && (enemy.state === 'windup' || enemy.state === 'attack');
  enemy.poise -= resolution.effectivePoiseDamage;

  let staggered = false;
  let flinched = false;
  let reaction: HitReactionKind = 'none';

  if ((armorBypassed && enemy.poise <= 0 && enemy.staggerImmunityTimer <= 0) || interruptedWindup) {
    enemy.state = 'hurt';
    enemy.stateTimer = interruptedWindup ? Math.max(0.28, enemy.staggerDuration) : enemy.staggerDuration;
    enemy.poise = enemy.maxPoise;
    enemy.staggerImmunityTimer = enemy.staggerImmunityDuration;
    enemy.flinchTimer = enemy.flinchDuration;
    enemy.yaw = yawFromDelta(resolvedAttackerPos.x - enemy.x, resolvedAttackerPos.z - enemy.z);
    staggered = true;
    flinched = true;
    reaction = 'stagger';
  } else {
    if (enemy.poise <= 0) {
      enemy.poise = enemy.maxPoise;
    }
    if (!hasArmor || enemy.weightClass === 'light') {
      enemy.flinchTimer = enemy.flinchDuration;
      flinched = true;
      reaction = 'flinch';
    }
  }

  enemy.lastHitReaction = reaction;

  return {
    damaged: true,
    killed: false,
    staggered,
    flinched,
    reaction,
    finalDamage: resolution.finalDamage,
    isCritical: resolution.isCritical,
  };
}

function beginWindup(
  enemy: SentinelEnemy,
  type: EnemyAttackType,
  playerPos: Vec2,
  result: EnemyTickResult,
): void {
  const spec = SENTINEL_ATTACKS[type];
  enemy.state = 'windup';
  enemy.attackType = type;
  enemy.lastAttackType = type;
  enemy.stateTimer = spec.windupDuration;
  enemy.attackRange = spec.range;
  enemy.attackHalfArcRad = spec.halfArcRad;
  enemy.hitDealtThisAttack = false;
  enemy.targetPosSnapshot = { x: playerPos.x, z: playerPos.z };
  result.startedWindup = type;
}

function chooseAttackType(
  enemy: SentinelEnemy,
  distToPlayer: number,
  awareness: PlayerAwarenessInput,
): EnemyAttackType {
  enemy.decisionIndex = (enemy.decisionIndex + 1) % 6;

  // Punish turtle guard or mid-range gap with telegraphed Heavy Cleave
  if (awareness.isDefending && distToPlayer <= SENTINEL_ATTACKS.heavy.range) {
    return 'heavy';
  }
  if (distToPlayer > SENTINEL_ATTACKS.quick.range * 0.96) {
    return 'heavy';
  }
  // Alternate between quick and heavy strikes so combat never becomes monotonous
  if (enemy.lastAttackType === 'quick' && enemy.decisionIndex % 2 === 0) {
    return 'heavy';
  }
  return 'quick';
}

function moveWithObstacleSlide(
  enemy: SentinelEnemy,
  moveX: number,
  moveZ: number,
  stepDist: number,
  targetForBias: Vec2,
  playerPos: Vec2,
  playerRadius: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
): void {
  let resolved = resolveCircleObstacles(
    { x: enemy.x + moveX * stepDist, z: enemy.z + moveZ * stepDist },
    enemy.radius,
    obstacles,
    bounds,
  );

  const movedDist = Math.hypot(resolved.x - enemy.x, resolved.z - enemy.z);
  if (movedDist < stepDist * 0.35) {
    const perpX = -moveZ;
    const perpZ = moveX;
    const leftTry = resolveCircleObstacles(
      {
        x: enemy.x + (moveX * 0.35 + perpX * 0.92) * stepDist,
        z: enemy.z + (moveZ * 0.35 + perpZ * 0.92) * stepDist,
      },
      enemy.radius,
      obstacles,
      bounds,
    );
    const rightTry = resolveCircleObstacles(
      {
        x: enemy.x + (moveX * 0.35 - perpX * 0.92) * stepDist,
        z: enemy.z + (moveZ * 0.35 - perpZ * 0.92) * stepDist,
      },
      enemy.radius,
      obstacles,
      bounds,
    );
    resolved =
      distance2D(leftTry, targetForBias) <= distance2D(rightTry, targetForBias)
        ? leftTry
        : rightTry;
  }

  const afterDist = distance2D(resolved, playerPos);
  const minSep = enemy.radius + playerRadius;
  if (afterDist < minSep && afterDist > 0.001) {
    const push = (minSep - afterDist) / afterDist;
    resolved = {
      x: resolved.x + (resolved.x - playerPos.x) * push,
      z: resolved.z + (resolved.z - playerPos.z) * push,
    };
  }

  enemy.x = resolved.x;
  enemy.z = resolved.z;
}

export function stepSentinelEnemy(
  enemy: SentinelEnemy,
  awareness: PlayerAwarenessInput,
  dt: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
): EnemyTickResult {
  const result: EnemyTickResult = {
    startedWindup: null,
    startedAttack: null,
    dealtDamage: 0,
    died: false,
  };

  if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
  if (enemy.flinchTimer > 0) enemy.flinchTimer = Math.max(0, enemy.flinchTimer - dt);
  if (enemy.staggerImmunityTimer > 0) enemy.staggerImmunityTimer = Math.max(0, enemy.staggerImmunityTimer - dt);
  if (enemy.evadeCooldown > 0) enemy.evadeCooldown = Math.max(0, enemy.evadeCooldown - dt);
  if (enemy.attackCooldown > 0) enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);

  const prevX = enemy.x;
  const prevZ = enemy.z;

  if (Math.abs(enemy.knockbackVx) > 0.05 || Math.abs(enemy.knockbackVz) > 0.05) {
    const pushed = resolveCircleObstacles(
      { x: enemy.x + enemy.knockbackVx * dt, z: enemy.z + enemy.knockbackVz * dt },
      enemy.radius,
      obstacles,
      bounds,
    );
    enemy.x = pushed.x;
    enemy.z = pushed.z;
    const damp = Math.exp(-10 * dt);
    enemy.knockbackVx *= damp;
    enemy.knockbackVz *= damp;
  } else {
    enemy.knockbackVx = 0;
    enemy.knockbackVz = 0;
  }

  if (enemy.state === 'death') {
    enemy.stateTimer += dt;
    enemy.deathProgress = clamp(enemy.stateTimer / 0.85, 0, 1);
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    if (enemy.isPracticeDummy) {
      enemy.respawnTimer = (enemy.respawnTimer ?? 0) + dt;
      if (enemy.respawnTimer >= 3.2) {
        enemy.hp = enemy.maxHp;
        enemy.poise = enemy.maxPoise;
        enemy.state = 'idle';
        enemy.stateTimer = 0;
        enemy.deathProgress = 0;
        enemy.respawnTimer = 0;
        enemy.aggroActive = false;
        enemy.x = enemy.homePos.x;
        enemy.z = enemy.homePos.z;
        enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
        enemy.knockbackVx = 0;
        enemy.knockbackVz = 0;
      }
    }
    return result;
  }

  if (enemy.isPracticeDummy) {
    // Training dummies & archery targets never chase or attack; stay anchored cleanly around homePos
    enemy.state = 'idle';
    enemy.aggroActive = false;
    enemy.x += (enemy.homePos.x - enemy.x) * Math.min(1, dt * 6);
    enemy.z += (enemy.homePos.z - enemy.z) * Math.min(1, dt * 6);
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    return result;
  }

  const playerPos = awareness.pos;
  const distToPlayer = distance2D({ x: enemy.x, z: enemy.z }, playerPos);
  const desiredYawToPlayer = yawFromDelta(playerPos.x - enemy.x, playerPos.z - enemy.z);

  if (!awareness.alive) {
    enemy.aggroActive = false;
    enemy.state = 'idle';
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    return result;
  }

  if (enemy.state === 'hurt') {
    enemy.stateTimer -= dt;
    if (enemy.stateTimer <= 0) {
      // After recovering from stagger, either evade out of combo pressure or counter-strike!
      if (awareness.isAttacking && enemy.evadeCooldown <= 0 && distToPlayer <= 2.6) {
        enemy.state = 'retreat';
        enemy.stateTimer = 0.34;
        enemy.evadeCooldown = 2.0;
      } else if (distToPlayer <= SENTINEL_ATTACKS.quick.range && enemy.attackCooldown <= 0) {
        beginWindup(enemy, 'quick', playerPos, result);
      } else {
        enemy.state = 'strafe';
        enemy.stateTimer = 0.55;
        enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
      }
    }
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    return result;
  }

  if (enemy.state === 'idle') {
    if (distToPlayer <= enemy.detectRange || enemy.aggroActive) {
      enemy.aggroActive = true;
      enemy.state = 'chase';
    }
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    return result;
  }

  if (distToPlayer > enemy.leashRange && enemy.state !== 'windup' && enemy.state !== 'attack') {
    enemy.aggroActive = false;
    enemy.state = 'idle';
    enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
    return result;
  }

  if (enemy.state === 'chase') {
    enemy.yaw = dampAngle(enemy.yaw, desiredYawToPlayer, 10.5, dt);

    // React to player actively swinging in our face by backstepping or strafing instead of face-tanking
    if (
      awareness.isAttacking &&
      awareness.attackPhase === 'active' &&
      distToPlayer <= 2.7 &&
      enemy.evadeCooldown <= 0
    ) {
      enemy.state = 'retreat';
      enemy.stateTimer = 0.34;
      enemy.evadeCooldown = 2.2;
    } else if (
      enemy.attackCooldown <= 0 &&
      distToPlayer <= SENTINEL_ATTACKS.heavy.range * 0.94 &&
      (distToPlayer <= SENTINEL_ATTACKS.quick.range * 0.92 ||
        awareness.attackPhase === 'recovery' ||
        enemy.decisionIndex % 2 === 1)
    ) {
      const chosen = chooseAttackType(enemy, distToPlayer, awareness);
      beginWindup(enemy, chosen, playerPos, result);
    } else if (distToPlayer <= 3.1 && enemy.attackCooldown > 0) {
      // Orbit player smoothly while waiting for attack window
      enemy.state = 'strafe';
      enemy.stateTimer = 0.65;
      enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
    } else {
      const dirX = Math.sin(desiredYawToPlayer);
      const dirZ = Math.cos(desiredYawToPlayer);
      moveWithObstacleSlide(
        enemy,
        dirX,
        dirZ,
        enemy.moveSpeed * dt,
        playerPos,
        playerPos,
        awareness.radius,
        obstacles,
        bounds,
      );
    }
  } else if (enemy.state === 'strafe') {
    enemy.yaw = dampAngle(enemy.yaw, desiredYawToPlayer, 11.0, dt);
    enemy.stateTimer -= dt;

    // Immediate counter-opportunity if player is recovering, guarding, or strafe beat finishes
    if (
      enemy.attackCooldown <= 0 &&
      distToPlayer <= SENTINEL_ATTACKS.heavy.range * 0.95 &&
      (awareness.attackPhase === 'recovery' || awareness.isDefending || enemy.stateTimer <= 0.25)
    ) {
      const chosen = chooseAttackType(enemy, distToPlayer, awareness);
      beginWindup(enemy, chosen, playerPos, result);
    } else if (distToPlayer > 4.2 || enemy.stateTimer <= 0) {
      enemy.state = 'chase';
    } else {
      // Tangential orbit + gentle distance maintenance around ideal 2.65m spacing
      const toPlayerX = Math.sin(desiredYawToPlayer);
      const toPlayerZ = Math.cos(desiredYawToPlayer);
      const tangX = -toPlayerZ * enemy.strafeDir;
      const tangZ = toPlayerX * enemy.strafeDir;
      const radialBias = distToPlayer < 2.3 ? -0.45 : distToPlayer > 3.1 ? 0.45 : 0;

      const rawX = tangX + toPlayerX * radialBias;
      const rawZ = tangZ + toPlayerZ * radialBias;
      const len = Math.max(0.001, Math.hypot(rawX, rawZ));

      moveWithObstacleSlide(
        enemy,
        rawX / len,
        rawZ / len,
        2.75 * dt,
        playerPos,
        playerPos,
        awareness.radius,
        obstacles,
        bounds,
      );
    }
  } else if (enemy.state === 'retreat') {
    enemy.yaw = dampAngle(enemy.yaw, desiredYawToPlayer, 12.0, dt);
    enemy.stateTimer -= dt;

    const awayX = -Math.sin(desiredYawToPlayer);
    const awayZ = -Math.cos(desiredYawToPlayer);
    moveWithObstacleSlide(
      enemy,
      awayX,
      awayZ,
      4.9 * dt,
      { x: enemy.x + awayX * 2, z: enemy.z + awayZ * 2 },
      playerPos,
      awareness.radius,
      obstacles,
      bounds,
    );

    if (enemy.stateTimer <= 0) {
      // Counter-lunge with Heavy or Quick strike if player is within range after whiffing!
      if (distToPlayer <= SENTINEL_ATTACKS.heavy.range && enemy.attackCooldown <= 0) {
        const chosen = distToPlayer <= SENTINEL_ATTACKS.quick.range ? 'quick' : 'heavy';
        beginWindup(enemy, chosen, playerPos, result);
      } else {
        enemy.state = 'strafe';
        enemy.stateTimer = 0.6;
        enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
      }
    }
  } else if (enemy.state === 'windup') {
    const spec = SENTINEL_ATTACKS[enemy.attackType];
    if (enemy.stateTimer > spec.trackingCutoff) {
      enemy.yaw = dampAngle(enemy.yaw, desiredYawToPlayer, 7.5, dt);
    }
    enemy.stateTimer -= dt;
    if (enemy.stateTimer <= 0) {
      enemy.state = 'attack';
      enemy.stateTimer = spec.activeDuration;
      enemy.hitDealtThisAttack = false;
      result.startedAttack = enemy.attackType;
    }
  } else if (enemy.state === 'attack') {
    const spec = SENTINEL_ATTACKS[enemy.attackType];
    enemy.stateTimer -= dt;

    const fwdX = Math.sin(enemy.yaw);
    const fwdZ = Math.cos(enemy.yaw);
    const step = resolveCircleObstacles(
      { x: enemy.x + fwdX * spec.lungeSpeed * dt, z: enemy.z + fwdZ * spec.lungeSpeed * dt },
      enemy.radius,
      obstacles,
      bounds,
    );
    enemy.x = step.x;
    enemy.z = step.z;

    if (!enemy.hitDealtThisAttack && !awareness.invulnerable) {
      const inArc = isPointInAttackArc(
        { x: enemy.x, z: enemy.z },
        enemy.yaw,
        playerPos,
        awareness.radius,
        spec.range + 0.18,
        spec.halfArcRad,
      );
      if (inArc && Math.abs(angleDiff(enemy.yaw, desiredYawToPlayer)) <= spec.halfArcRad + 0.4) {
        enemy.hitDealtThisAttack = true;
        result.dealtDamage = spec.damage;
      }
    }

    if (enemy.stateTimer <= 0) {
      enemy.state = 'recover';
      enemy.stateTimer = spec.recoverDuration;
      enemy.attackCooldown = enemy.attackType === 'heavy' ? 0.85 : 0.45;
    }
  } else if (enemy.state === 'recover') {
    // Fair punish window: Sentinel stays committed to recovery without attacking
    enemy.stateTimer -= dt;
    if (enemy.stateTimer <= 0) {
      enemy.decisionIndex = (enemy.decisionIndex + 1) % 6;
      if (awareness.isAttacking && enemy.evadeCooldown <= 0 && distToPlayer <= 2.6) {
        enemy.state = 'retreat';
        enemy.stateTimer = 0.32;
        enemy.evadeCooldown = 2.0;
      } else if (enemy.decisionIndex % 3 === 0 && distToPlayer <= 3.6) {
        enemy.state = 'strafe';
        enemy.stateTimer = 0.72;
        enemy.strafeDir = enemy.strafeDir === 1 ? -1 : 1;
      } else if (distToPlayer <= SENTINEL_ATTACKS.quick.range * 1.05 && enemy.attackCooldown <= 0) {
        const chosen = chooseAttackType(enemy, distToPlayer, awareness);
        beginWindup(enemy, chosen, playerPos, result);
      } else {
        enemy.state = 'chase';
      }
    }
  }

  enemy.distanceTraveled += Math.hypot(enemy.x - prevX, enemy.z - prevZ);
  enemy.y = getTerrainHeightAt(enemy.x, enemy.z, zones);
  return result;
}
