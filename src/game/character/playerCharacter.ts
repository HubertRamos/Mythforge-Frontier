import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { GameEnvironmentConfig } from '../core/environmentConfig';
import { dampAngle, distance2D, isAttackFromFront, resolveCircleObstacles, yawFromDelta } from '../core/math';
import {
  ArenaBounds,
  CharacterState,
  InteractableDef,
  ObstacleShape,
  SpecialAttackKey,
  TerrainZone,
  Vec2,
  Vec3,
} from '../core/types';
import {
  computeEquippedStatSummary,
  consumeItemFromInventory,
  createInitialInventory,
  EquipmentInventoryState,
  equippedItemHasSpecial,
  getEffectiveCombatWeaponDefinition,
  getEquippedItem,
  getEquippedWeaponDefinition,
} from '../equipment/equipmentSystem';
import { getItemDefinition } from '../inventory/itemRegistry';
import { VoxelColliderQuery } from '../world/chunkSystem';
import {
  createMovementState,
  DEFAULT_AIR_DODGE_CONFIG,
  DEFAULT_DODGE_CONFIG,
  DEFAULT_JUMP_CONFIG,
  isDodgeInvulnerable,
  MovementState,
  resolveHorizontalWorldStep,
  setAimPoint,
  setMoveDirection,
  setRooted,
  stepMovement,
  stepWaterOxygenAndPressure,
  tryStartDodge,
  tryStartJump,
  WaterSamplerFn,
} from '../movement/movementSystem';
import {
  BowAttackState,
  BowTickEvents,
  cancelBowAttack,
  createBowAttackState,
  releaseBowShot,
  requestBowShot,
  stepBowAttack,
} from '../weapons/bowWeapon';
import {
  cancelSpecialAttack,
  cancelSpecialCharge,
  createSpecialAttackState,
  getSpecialActivationConfig,
  releaseSpecialCharge,
  requestSpecialAttack,
  requestSpecialPress,
  SpecialAttackState,
  SpecialTickEvents,
  stepSpecialAttack,
  syncSpecialWeaponSet,
  WeaponSpecialSet,
} from '../weapons/specialAttacks';
import {
  cancelSwordAttack,
  createSwordAttackState,
  getActiveComboStep,
  requestSwordAttack,
  stepSwordAttack,
  SWORD_COMBO_STEPS,
  SwordAttackState,
  SwordTickEvents,
} from '../weapons/swordWeapon';

export interface PlayerProgressionState {
  level: number;
}

export interface PlayerCharacter {
  hp: number;
  maxHp: number;
  alive: boolean;
  state: CharacterState;
  progression: PlayerProgressionState | null;
  inventory: EquipmentInventoryState;
  movement: MovementState;
  sword: SwordAttackState;
  bow: BowAttackState;
  special: SpecialAttackState;
  aimTarget3D: Vec3 | null;
  aimRayDir: Vec3 | null;
  defendHeld: boolean;
  isDefending: boolean;
  blockFlashTimer: number;
  hurtTimer: number;
  hitFlashTimer: number;
  deathTimer: number;
  knockbackVx: number;
  knockbackVz: number;
  toolWorkTimer: number;
  toolWorkDuration: number;
  toolWorkKind: 'swing' | 'tamp' | 'throw' | 'chop';
}

export function getPlayerProgressionLevel(player: PlayerCharacter): number | null {
  return player.progression ? player.progression.level : null;
}

export interface PlayerStepResult {
  swordEvents: SwordTickEvents;
  bowEvents: BowTickEvents;
  specialEvents: SpecialTickEvents;
  justLanded: boolean;
  justEnteredWater: boolean;
  justExitedWater: boolean;
  waterEntryImpactSpeed: number;
  waterDamageTaken: number;
  waterDamageReason: 'drowning' | 'pressure' | null;
}

export interface PlayerDamageResult {
  damaged: boolean;
  blocked: boolean;
  finalDamage: number;
}

const BASE_PLAYER_MAX_HP = 100;
const BASE_MOVE_SPEED = 6.4;

export function createPlayerCharacter(
  spawn: Vec2,
  yaw: number,
  radius: number,
  zones: readonly TerrainZone[],
  environment?: Pick<
    GameEnvironmentConfig,
    | 'mode'
    | 'freeEquipmentTesting'
    | 'infiniteBuildingResources'
    | 'starterTerraformingKit'
    | 'freeBuildMode'
  >,
  voxelCollider?: VoxelColliderQuery,
  spawnY?: number,
): PlayerCharacter {
  const player: PlayerCharacter = {
    hp: BASE_PLAYER_MAX_HP,
    maxHp: BASE_PLAYER_MAX_HP,
    alive: true,
    state: 'idle',
    progression: null,
    inventory: createInitialInventory(environment),
    movement: createMovementState(spawn, yaw, radius, zones, voxelCollider, spawnY),
    sword: createSwordAttackState(),
    bow: createBowAttackState(),
    special: createSpecialAttackState(),
    aimTarget3D: null,
    aimRayDir: null,
    defendHeld: false,
    isDefending: false,
    blockFlashTimer: 0,
    hurtTimer: 0,
    hitFlashTimer: 0,
    deathTimer: 0,
    knockbackVx: 0,
    knockbackVz: 0,
    toolWorkTimer: 0,
    toolWorkDuration: 0.28,
    toolWorkKind: 'swing',
  };
  syncPlayerEquipmentStats(player);
  return player;
}

export function syncPlayerEquipmentStats(player: PlayerCharacter): void {
  const stats = computeEquippedStatSummary(player.inventory);
  const prevMax = player.maxHp;
  const nextMax = BASE_PLAYER_MAX_HP + stats.maxHpBonus;
  player.maxHp = nextMax;
  if (player.alive && nextMax > prevMax && player.hp === prevMax) {
    player.hp = nextMax;
  } else {
    player.hp = Math.min(nextMax, player.hp);
  }
  player.movement.maxMoveSpeed = BASE_MOVE_SPEED * (1 + stats.moveSpeedBonus);
}

export function healPlayerCharacter(player: PlayerCharacter, amount: number): number {
  if (!player.alive || amount <= 0) return 0;
  const prevHp = player.hp;
  player.hp = Math.min(player.maxHp, player.hp + Math.round(amount));
  return Math.max(0, player.hp - prevHp);
}

export function commandUseEquippedConsumable(player: PlayerCharacter): {
  used: boolean;
  healedAmount: number;
} {
  const item = getEquippedItem(player.inventory);
  if (!item || item.kind !== 'consumable' || !player.alive) {
    return { used: false, healedAmount: 0 };
  }
  const def = getItemDefinition(item.id);
  const healAmt = def?.stats.healAmount ?? 0;
  if (healAmt <= 0 || player.hp >= player.maxHp) {
    return { used: false, healedAmount: 0 };
  }
  if (!consumeItemFromInventory(player.inventory, item.id, 1)) {
    return { used: false, healedAmount: 0 };
  }
  const healedAmount = healPlayerCharacter(player, healAmt);
  return { used: true, healedAmount };
}

export function commandSetMoveDirection(player: PlayerCharacter, dirX: number, dirZ: number): void {
  if (!player.alive) {
    setMoveDirection(player.movement, 0, 0);
    return;
  }
  setMoveDirection(player.movement, dirX, dirZ);
}

export function commandSetSwimVertical(player: PlayerCharacter, vertical: number): void {
  if (!player.alive) {
    player.movement.water.verticalInput = 0;
    return;
  }
  player.movement.water.verticalInput = Math.max(-1, Math.min(1, vertical));
}

export function commandSetSwimBoost(player: PlayerCharacter, boost: boolean): void {
  player.movement.water.swimBoostHeld = player.alive && boost;
}

export function commandSetAimPoint(player: PlayerCharacter, point: Vec2 | null): void {
  if (!player.alive) return;
  setAimPoint(player.movement, point);
}

export function commandSetAimTarget3D(player: PlayerCharacter, target: Vec3 | null): void {
  if (!player.alive) return;
  player.aimTarget3D = target ? { ...target } : null;
  player.aimRayDir = null;
  setAimPoint(player.movement, target ? { x: target.x, z: target.z } : null);
}

export function commandSetAimRay(
  player: PlayerCharacter,
  target: Vec3 | null,
  rayDir: Vec3 | null,
): void {
  if (!player.alive) return;
  player.aimTarget3D = target ? { ...target } : null;
  player.aimRayDir = rayDir ? { ...rayDir } : null;
  setAimPoint(player.movement, target ? { x: target.x, z: target.z } : null);
}

export function cancelActiveWeaponActions(player: PlayerCharacter, resetCombo = false): void {
  cancelSwordAttack(player.sword, resetCombo);
  cancelBowAttack(player.bow, resetCombo);
  if (resetCombo) {
    cancelSpecialAttack(player.special);
  } else {
    cancelSpecialCharge(player.special);
  }
}

/**
 * Initiates the primary attack of the currently equipped weapon (melee combo or ranged 3-step bow combo)
 * toward the center-screen 3D aim orientation.
 */
export function commandAttack(player: PlayerCharacter): boolean {
  const weapon = getEffectiveCombatWeaponDefinition(player.inventory);
  if (
    !weapon ||
    !player.alive ||
    player.hurtTimer > 0 ||
    player.movement.isDodging ||
    player.movement.water.isSwimming ||
    (weapon.category !== 'ranged' && !player.movement.isGrounded) ||
    player.defendHeld ||
    player.isDefending ||
    player.special.isExecuting
  ) {
    return false;
  }

  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;

  if (weapon.category === 'melee') {
    cancelBowAttack(player.bow, true);
    const comboSteps = weapon.meleeCombo ?? SWORD_COMBO_STEPS;
    const started = requestSwordAttack(player.sword, aimYaw, comboSteps);
    if (started && player.sword.phase === 'windup') {
      player.state = getActiveComboStep(player.sword, comboSteps).stateName;
    }
    return started;
  }
  if (weapon.category === 'ranged') {
    cancelSwordAttack(player.sword, true);
    const started = requestBowShot(player.bow, aimYaw, player.aimTarget3D, player.aimRayDir);
    if (started && player.bow.phase === 'windup') {
      player.state = 'bowDraw';
    }
    return started;
  }
  return false;
}

export function commandReleaseAttack(player: PlayerCharacter): boolean {
  if (!player.alive) return false;
  return releaseBowShot(player.bow);
}

export function commandCancelRangedAim(player: PlayerCharacter): boolean {
  if (!player.bow.isAttacking) return false;
  cancelBowAttack(player.bow, false);
  if (player.state === 'bowDraw' || player.state === 'bowRelease' || player.state === 'bowRecover') {
    player.state = player.movement.speed > 0.25 ? 'walk' : 'idle';
  }
  return true;
}

/**
 * Handles keydown for Z/X/C special abilities:
 * - Instant abilities execute immediately
 * - Chargeable abilities enter 'charging' state until keyup or cancel
 */
export function commandSpecialPress(
  player: PlayerCharacter,
  key: SpecialAttackKey,
): { started: boolean; isCharging: boolean } {
  if (
    !equippedItemHasSpecial(player.inventory, key) ||
    !player.alive ||
    player.hurtTimer > 0 ||
    player.movement.isDodging ||
    player.movement.water.isSwimming ||
    !player.movement.isGrounded ||
    player.defendHeld ||
    player.isDefending ||
    player.special.isExecuting
  ) {
    return { started: false, isCharging: false };
  }
  if (player.sword.isAttacking && player.sword.phase !== 'recovery') {
    return { started: false, isCharging: false };
  }
  const weapon = getEquippedWeaponDefinition(player.inventory);
  const weaponSet: WeaponSpecialSet = weapon?.category === 'ranged' ? 'bow' : 'sword';
  if (weaponSet === 'sword' && player.bow.isAttacking && player.bow.phase !== 'recovery') {
    return { started: false, isCharging: false };
  }
  if (weaponSet === 'bow' && player.bow.isAttacking && player.bow.phase === 'active') {
    return { started: false, isCharging: false };
  }
  if (player.sword.isAttacking) {
    cancelSwordAttack(player.sword, true);
  }
  if (player.bow.isAttacking) {
    cancelBowAttack(player.bow, false);
  }
  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;
  const res = requestSpecialPress(
    player.special,
    key,
    aimYaw,
    weaponSet,
    player.aimTarget3D,
    player.aimRayDir,
  );
  if (res.started) {
    player.state = key === 'z' ? 'specialZ' : key === 'x' ? 'specialX' : 'specialC';
  }
  return { started: res.started, isCharging: res.started && res.mode === 'chargeable' };
}

export function commandSpecialRelease(player: PlayerCharacter, key?: SpecialAttackKey): boolean {
  if (!player.alive) return false;
  return releaseSpecialCharge(player.special, key);
}

export function commandCancelSpecialCharge(player: PlayerCharacter): boolean {
  const cancelled = cancelSpecialCharge(player.special);
  if (cancelled) {
    player.state = player.movement.speed > 0.25 ? 'walk' : 'idle';
  }
  return cancelled;
}

/**
 * Executes one of the Special Attacks (Z, X, C) granted by the currently equipped item
 * toward center-screen aim. Respects individual per-weapon cooldowns and never runs two specials simultaneously.
 */
export function commandSpecialAttack(player: PlayerCharacter, key: SpecialAttackKey): boolean {
  if (
    !equippedItemHasSpecial(player.inventory, key) ||
    !player.alive ||
    player.hurtTimer > 0 ||
    player.movement.isDodging ||
    !player.movement.isGrounded ||
    player.defendHeld ||
    player.isDefending ||
    player.special.isExecuting
  ) {
    return false;
  }
  if (player.sword.isAttacking && player.sword.phase !== 'recovery') {
    return false;
  }
  const weapon = getEquippedWeaponDefinition(player.inventory);
  const weaponSet: WeaponSpecialSet = weapon?.category === 'ranged' ? 'bow' : 'sword';
  if (weaponSet === 'sword' && player.bow.isAttacking && player.bow.phase !== 'recovery') {
    return false;
  }
  if (weaponSet === 'bow' && player.bow.isAttacking && player.bow.phase === 'active') {
    return false;
  }
  if (player.sword.isAttacking) {
    cancelSwordAttack(player.sword, true);
  }
  if (player.bow.isAttacking) {
    cancelBowAttack(player.bow, false);
  }
  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;
  const started = requestSpecialAttack(
    player.special,
    key,
    aimYaw,
    weaponSet,
    player.aimTarget3D,
    player.aimRayDir,
  );
  if (started) {
    player.state = key === 'z' ? 'specialZ' : key === 'x' ? 'specialX' : 'specialC';
  }
  return started;
}

/**
 * Holds or releases defensive guard stance (RMB) when the equipped weapon supports defense.
 */
export function commandSetDefending(player: PlayerCharacter, held: boolean): void {
  if (held && player.special.phase === 'charging') {
    commandCancelSpecialCharge(player);
  }
  const weapon = getEquippedWeaponDefinition(player.inventory);
  if (!player.alive || !weapon || !weapon.supportsDefense) {
    player.defendHeld = false;
    player.isDefending = false;
    return;
  }
  player.defendHeld = held;
  if (
    held &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    player.hurtTimer <= 0 &&
    !player.special.isExecuting
  ) {
    player.movement.landTimer = 0;
    if (player.sword.isAttacking) {
      cancelSwordAttack(player.sword, true);
    }
    if (player.bow.isAttacking) {
      cancelBowAttack(player.bow);
    }
    player.isDefending = true;
  } else if (!held) {
    player.isDefending = false;
  }
}

export function commandJump(player: PlayerCharacter): boolean {
  if (
    !player.alive ||
    player.hurtTimer > 0 ||
    player.movement.isDodging ||
    player.special.isExecuting
  ) {
    return false;
  }
  if (player.sword.isAttacking && player.sword.phase !== 'recovery') {
    return false;
  }
  if (player.bow.isAttacking && player.bow.phase === 'active') {
    return false;
  }
  if (player.sword.isAttacking) {
    cancelSwordAttack(player.sword, false);
  }
  if (player.bow.isAttacking && player.bow.phase === 'recovery') {
    cancelBowAttack(player.bow);
  }
  player.isDefending = false;
  return tryStartJump(player.movement, DEFAULT_JUMP_CONFIG);
}

export function commandDodge(player: PlayerCharacter, overrideDir: Vec2 | null = null): boolean {
  if (!player.alive || player.hurtTimer > 0) return false;
  // Never interrupt committed windup/active frames; charging or recovery can cleanly dash-cancel
  if (player.sword.isAttacking && player.sword.phase !== 'recovery') return false;
  if (player.bow.isAttacking && player.bow.phase === 'active') return false;
  if (
    player.special.isExecuting &&
    player.special.phase !== 'recovery' &&
    player.special.phase !== 'charging'
  ) {
    return false;
  }

  const started = tryStartDodge(player.movement, overrideDir, DEFAULT_DODGE_CONFIG);
  if (started) {
    cancelSwordAttack(player.sword, false);
    cancelBowAttack(player.bow);
    cancelSpecialAttack(player.special);
    player.isDefending = false;
  }
  return started;
}

export function commandInteract(
  player: PlayerCharacter,
  interactable: InteractableDef,
  onExecute: () => void,
): boolean {
  if (
    !player.alive ||
    player.hurtTimer > 0 ||
    player.movement.isDodging ||
    !player.movement.isGrounded ||
    player.special.isExecuting
  ) {
    return false;
  }
  const dist = distance2D({ x: player.movement.x, z: player.movement.z }, interactable);
  if (dist <= interactable.interactRange) {
    player.movement.yaw = yawFromDelta(
      interactable.x - player.movement.x,
      interactable.z - player.movement.z,
    );
    onExecute();
    return true;
  }
  return false;
}

export function commandShiftRoot(player: PlayerCharacter, rooted: boolean): void {
  if (!player.alive) return;
  player.movement.water.swimBoostHeld = rooted;
  if (player.movement.water.isSwimming) {
    setRooted(player.movement, false);
  } else {
    setRooted(player.movement, rooted);
  }
}

export function commandTriggerToolSwing(
  player: PlayerCharacter,
  duration = 0.28,
  kind: 'swing' | 'tamp' | 'throw' | 'chop' = 'swing',
): void {
  if (!player.alive) return;
  player.toolWorkDuration = Math.max(0.14, duration);
  player.toolWorkTimer = player.toolWorkDuration;
  player.toolWorkKind = kind;
  player.isDefending = false;
}

export function applyDamageToPlayer(
  player: PlayerCharacter,
  amount: number,
  attackerPos: Vec2,
): PlayerDamageResult {
  if (!player.alive || isDodgeInvulnerable(player.movement, DEFAULT_DODGE_CONFIG)) {
    return { damaged: false, blocked: false, finalDamage: 0 };
  }

  const frontalBlock =
    player.isDefending &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    isAttackFromFront({ x: player.movement.x, z: player.movement.z }, player.movement.yaw, attackerPos);

  const equipStats = computeEquippedStatSummary(player.inventory);
  const armorMitigated = Math.max(1, Math.round(amount * (1 - equipStats.defenseBonus)));
  const finalDamage = frontalBlock ? Math.max(1, Math.round(armorMitigated * 0.2)) : armorMitigated;

  player.hp = Math.max(0, player.hp - finalDamage);
  player.hitFlashTimer = frontalBlock ? 0.08 : 0.16;

  const dx = player.movement.x - attackerPos.x;
  const dz = player.movement.z - attackerPos.z;
  const len = Math.max(0.001, Math.hypot(dx, dz));
  const kbPower = frontalBlock ? 1.6 : 4.4;
  player.knockbackVx = (dx / len) * kbPower;
  player.knockbackVz = (dz / len) * kbPower;

  if (player.hp <= 0) {
    player.alive = false;
    player.state = 'death';
    player.deathTimer = 0;
    player.isDefending = false;
    cancelSwordAttack(player.sword, true);
    cancelBowAttack(player.bow);
    cancelSpecialAttack(player.special);
    setMoveDirection(player.movement, 0, 0);
    return { damaged: true, blocked: frontalBlock, finalDamage };
  }

  if (frontalBlock) {
    player.blockFlashTimer = 0.28;
    return { damaged: true, blocked: true, finalDamage };
  }

  // Unblocked hit interrupts cleanly
  player.isDefending = false;
  cancelSwordAttack(player.sword, false);
  cancelBowAttack(player.bow);
  cancelSpecialAttack(player.special);
  player.hurtTimer = 0.22;
  return { damaged: true, blocked: false, finalDamage };
}

export function stepPlayerCharacter(
  player: PlayerCharacter,
  dt: number,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
  voxelCollider?: VoxelColliderQuery,
  waterSampler?: WaterSamplerFn,
): PlayerStepResult {
  if (player.hitFlashTimer > 0) {
    player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
  }
  if (player.blockFlashTimer > 0) {
    player.blockFlashTimer = Math.max(0, player.blockFlashTimer - dt);
  }

  const latestAimYaw = player.movement.aimYaw ?? player.movement.yaw;

  if (!player.alive) {
    player.deathTimer += dt;
    player.state = 'death';
    return {
      swordEvents: stepSwordAttack(player.sword, dt),
      bowEvents: stepBowAttack(player.bow, dt),
      specialEvents: stepSpecialAttack(
        player.special,
        dt,
        { x: player.movement.x, z: player.movement.z },
        player.movement.groundY,
        latestAimYaw,
        obstacles,
        bounds,
        zones,
        null,
        null,
        groundHeightAt,
        voxelCollider,
      ),
      justLanded: false,
      justEnteredWater: false,
      justExitedWater: false,
      waterEntryImpactSpeed: 0,
      waterDamageTaken: 0,
      waterDamageReason: null,
    };
  }

  if (player.hurtTimer > 0) {
    player.hurtTimer = Math.max(0, player.hurtTimer - dt);
  }
  if (player.toolWorkTimer > 0) {
    player.toolWorkTimer = Math.max(0, player.toolWorkTimer - dt);
  }

  syncPlayerEquipmentStats(player);

  const equippedWeapon = getEquippedWeaponDefinition(player.inventory);
  const effectiveWeapon = getEffectiveCombatWeaponDefinition(player.inventory);
  syncSpecialWeaponSet(
    player.special,
    equippedWeapon?.category === 'ranged' ? 'bow' : 'sword',
  );

  // Re-evaluate held defense once hurt/dodge/swing/landing finishes
  player.isDefending =
    Boolean(equippedWeapon?.supportsDefense) &&
    player.defendHeld &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    player.hurtTimer <= 0 &&
    !player.sword.isAttacking &&
    !player.bow.isAttacking &&
    !player.special.isExecuting;

  // Apply knockback decay
  if (Math.abs(player.knockbackVx) > 0.05 || Math.abs(player.knockbackVz) > 0.05) {
    const pushed = resolveHorizontalWorldStep(
      player.movement.x,
      player.movement.z,
      player.movement.x + player.knockbackVx * dt,
      player.movement.z + player.knockbackVz * dt,
      player.movement.y,
      player.movement.radius,
      obstacles,
      bounds,
      voxelCollider,
      player.movement.isGrounded || player.movement.vy <= 2.2,
    );
    player.movement.x = pushed.x;
    player.movement.z = pushed.z;
    if (pushed.stepY > player.movement.y) {
      player.movement.y = pushed.stepY;
    }
    const damp = Math.exp(-12 * dt);
    player.knockbackVx *= damp;
    player.knockbackVz *= damp;
  }

  const swordEvents = stepSwordAttack(
    player.sword,
    dt,
    latestAimYaw,
    effectiveWeapon?.meleeCombo ?? SWORD_COMBO_STEPS,
  );
  const bowSpec = equippedWeapon?.rangedSpec ?? COMBAT_BALANCE.weapons.bow;
  const bowEvents = stepBowAttack(
    player.bow,
    dt,
    latestAimYaw,
    player.aimTarget3D,
    bowSpec,
    player.aimRayDir,
  );
  const specialEvents = stepSpecialAttack(
    player.special,
    dt,
    { x: player.movement.x, z: player.movement.z },
    player.movement.groundY,
    latestAimYaw,
    obstacles,
    bounds,
    zones,
    player.aimTarget3D,
    player.aimRayDir,
    groundHeightAt,
    voxelCollider,
  );

  // Align character facing smoothly with current weapon/special aim during windup/active
  if (player.sword.isAttacking && (player.sword.phase === 'windup' || player.sword.phase === 'active')) {
    player.movement.yaw = dampAngle(player.movement.yaw, player.sword.swingYaw, 34, dt);
  } else if (player.bow.isAttacking && (player.bow.phase === 'windup' || player.bow.phase === 'active')) {
    player.movement.yaw = dampAngle(player.movement.yaw, player.bow.aimYaw, 36, dt);
  } else if (
    player.special.isExecuting &&
    (player.special.phase === 'windup' || player.special.phase === 'active')
  ) {
    player.movement.yaw = dampAngle(player.movement.yaw, player.special.swingYaw, 38, dt);
  } else if (player.toolWorkTimer > 0) {
    player.movement.yaw = dampAngle(player.movement.yaw, latestAimYaw, 32, dt);
  }

  // Forward sword lunge along swing direction (disabled if Shift-rooted, using obstacle/voxel substeps)
  if (
    player.sword.isAttacking &&
    player.sword.phase === 'active' &&
    !player.movement.isRooted &&
    !player.movement.isDodging
  ) {
    const step = swordEvents.step;
    const fx = Math.sin(player.sword.swingYaw);
    const fz = Math.cos(player.sword.swingYaw);
    const lunged = resolveHorizontalWorldStep(
      player.movement.x,
      player.movement.z,
      player.movement.x + fx * step.lungeSpeed * dt,
      player.movement.z + fz * step.lungeSpeed * dt,
      player.movement.y,
      player.movement.radius,
      obstacles,
      bounds,
      voxelCollider,
      player.movement.isGrounded || player.movement.vy <= 2.2,
    );
    player.movement.x = lunged.x;
    player.movement.z = lunged.z;
    if (lunged.stepY > player.movement.y) {
      player.movement.y = lunged.stepY;
    }
  } else if (
    player.special.isExecuting &&
    player.special.phase === 'active' &&
    specialEvents.timing &&
    specialEvents.timing.lungeSpeed > 0 &&
    !player.movement.isRooted &&
    !player.movement.isDodging
  ) {
    const moveDist = specialEvents.timing.lungeSpeed * dt;
    const fx = Math.sin(player.special.swingYaw);
    const fz = Math.cos(player.special.swingYaw);
    if (voxelCollider) {
      const lunged = resolveHorizontalWorldStep(
        player.movement.x,
        player.movement.z,
        player.movement.x + fx * moveDist,
        player.movement.z + fz * moveDist,
        player.movement.y,
        player.movement.radius,
        obstacles,
        bounds,
        voxelCollider,
        player.movement.isGrounded || player.movement.vy <= 2.2,
      );
      player.movement.x = lunged.x;
      player.movement.z = lunged.z;
      if (lunged.stepY > player.movement.y) {
        player.movement.y = lunged.stepY;
      }
    } else {
      const substeps = Math.max(1, Math.ceil(moveDist / 0.22));
      let pos: Vec2 = { x: player.movement.x, z: player.movement.z };
      for (let s = 0; s < substeps; s++) {
        pos = resolveCircleObstacles(
          {
            x: pos.x + (fx * moveDist) / substeps,
            z: pos.z + (fz * moveDist) / substeps,
          },
          player.movement.radius,
          obstacles,
          bounds,
        );
      }
      player.movement.x = pos.x;
      player.movement.z = pos.z;
    }
  }

  // Movement & turning permission by state
  let moveSpeedScale = 1.0;
  let canTurn = true;

  if (player.hurtTimer > 0) {
    moveSpeedScale = 0;
    canTurn = false;
  } else if (player.isDefending) {
    moveSpeedScale = 0.55;
    canTurn = true;
  } else if (player.special.isExecuting && specialEvents.timing) {
    if (player.special.phase === 'charging' && player.special.activeKey) {
      const { chargeConfig } = getSpecialActivationConfig(
        player.special.weaponSet,
        player.special.activeKey,
      );
      moveSpeedScale = chargeConfig?.moveScaleWhileCharging ?? 0.56;
      canTurn = true;
    } else if (player.special.phase === 'recovery') {
      moveSpeedScale = specialEvents.timing.recoveryMoveScale;
      canTurn = true;
    } else if (player.special.phase === 'windup') {
      moveSpeedScale = specialEvents.timing.windupMoveScale;
      canTurn = true;
    } else {
      moveSpeedScale = specialEvents.timing.weaponSet === 'bow' ? 0.42 : 0.08;
      canTurn = false;
    }
  } else if (player.bow.isAttacking) {
    if (player.bow.phase === 'windup') {
      moveSpeedScale = bowEvents.activeStep.moveSpeedScaleDuringDraw;
      canTurn = true;
    } else if (player.bow.phase === 'active') {
      moveSpeedScale = 0.35;
      canTurn = false;
    } else {
      moveSpeedScale = 0.82;
      canTurn = true;
    }
  } else if (player.sword.isAttacking) {
    if (player.sword.phase === 'recovery') {
      moveSpeedScale = swordEvents.step.step === 3 ? 0.45 : 0.72;
      canTurn = true;
    } else {
      moveSpeedScale = player.sword.phase === 'windup' ? 0.35 : 0.15;
      canTurn = false;
    }
  } else if (player.movement.landTimer > 0) {
    moveSpeedScale = 0.75;
    canTurn = true;
  }

  // Face center-screen 3D aim during combat defense, bow draw/release, or active swing windup/strike;
  const faceAim =
    player.isDefending ||
    (player.bow.isAttacking && player.bow.phase !== 'recovery') ||
    (player.sword.isAttacking && player.sword.phase !== 'recovery') ||
    (player.special.isExecuting && player.special.phase !== 'recovery');

  const movRes = stepMovement(
    player.movement,
    dt,
    moveSpeedScale,
    canTurn,
    faceAim,
    obstacles,
    bounds,
    zones,
    DEFAULT_DODGE_CONFIG,
    DEFAULT_JUMP_CONFIG,
    DEFAULT_AIR_DODGE_CONFIG,
    groundHeightAt,
    voxelCollider,
    waterSampler,
  );

  if (player.movement.water.isSwimming) {
    cancelActiveWeaponActions(player, false);
    player.isDefending = false;
  }

  const oxyTick = stepWaterOxygenAndPressure(player.movement.water, dt);
  let waterDamageTaken = 0;
  let waterDamageReason: 'drowning' | 'pressure' | null = null;
  if (oxyTick.damageAmount > 0 && player.alive) {
    waterDamageTaken = oxyTick.damageAmount;
    waterDamageReason = oxyTick.damageReason;
    player.hp = Math.max(0, player.hp - waterDamageTaken);
    player.hitFlashTimer = 0.14;
    if (player.hp <= 0) {
      player.alive = false;
      player.state = 'death';
      player.deathTimer = 0;
      player.isDefending = false;
      setMoveDirection(player.movement, 0, 0);
    }
  }

  // Derive authoritative CharacterState for AnimationController & HUD
  if (!player.alive) {
    player.state = 'death';
  } else if (player.movement.isDodging) {
    player.state = player.movement.isAirDodging ? 'airDodge' : 'dodge';
  } else if (player.movement.water.isSwimming) {
    if (player.movement.water.isUnderwater || player.movement.water.isDiving) {
      player.state =
        player.movement.speed > 0.35 || Math.abs(player.movement.vy) > 0.35
          ? 'dive'
          : 'diveIdle';
    } else {
      player.state = player.movement.speed > 0.35 ? 'swim' : 'swimIdle';
    }
  } else if (player.bow.isAttacking) {
    player.state =
      player.bow.phase === 'windup'
        ? 'bowDraw'
        : player.bow.phase === 'active'
          ? 'bowRelease'
          : 'bowRecover';
  } else if (!player.movement.isGrounded) {
    player.state = player.movement.vy > 0.6 ? 'jump' : 'fall';
  } else if (player.hurtTimer > 0) {
    player.state = 'hurt';
  } else if (player.special.isExecuting && specialEvents.timing) {
    player.state = specialEvents.timing.stateName;
  } else if (player.sword.isAttacking) {
    player.state = swordEvents.step.stateName;
  } else if (player.isDefending) {
    player.state = 'defend';
  } else if (player.toolWorkTimer > 0) {
    player.state = 'toolWork';
  } else if (
    player.movement.dashRecoveryTimer > 0 &&
    Math.hypot(player.movement.moveInputX, player.movement.moveInputZ) < 0.05
  ) {
    player.state = 'dashRecover';
  } else if (player.movement.landTimer > 0 && player.movement.speed < 0.8) {
    player.state = 'land';
  } else if (player.movement.speed > 4.2) {
    player.state = 'run';
  } else if (player.movement.speed > 0.25) {
    player.state = 'walk';
  } else {
    player.state = 'idle';
  }

  return {
    swordEvents,
    bowEvents,
    specialEvents,
    justLanded: movRes.justLanded,
    justEnteredWater: movRes.justEnteredWater,
    justExitedWater: movRes.justExitedWater,
    waterEntryImpactSpeed: player.movement.water.waterEntryImpactSpeed,
    waterDamageTaken,
    waterDamageReason,
  };
}
