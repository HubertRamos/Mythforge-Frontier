import {
  CharacterAppearanceConfig,
  computeScaledPlayerMetrics,
  createDefaultCharacterAppearance,
  sanitizeCharacterAppearance,
  ScaledPlayerMetrics,
} from './characterAppearance';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import {
  createInitialUnarmedProgressionState,
  getUnarmedSpecialSpecForSlot,
  UNARMED_AERIAL_STRIKE_STEP,
  UNARMED_COUNTER_STRIKE_STEP,
  UnarmedProgressionState,
} from '../combat/unarmedTechniques';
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
import { getItemDefinition, resolveConsumableHealAmount } from '../inventory/itemRegistry';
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
  requestSpecialMeleeComboOverride,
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
  appearance: CharacterAppearanceConfig;
  standingHeight: number;
  eyeHeight: number;
  focusHeight: number;
  titleFocusHeight: number;
  inventory: EquipmentInventoryState;
  movement: MovementState;
  sword: SwordAttackState;
  bow: BowAttackState;
  special: SpecialAttackState;
  unarmed: UnarmedProgressionState;
  aimTarget3D: Vec3 | null;
  aimRayDir: Vec3 | null;
  defendHeld: boolean;
  isDefending: boolean;
  guardPoise: number;
  maxGuardPoise: number;
  guardHoldTimer: number;
  guardBreakTimer: number;
  counterWindowTimer: number;
  airAttackUsedInAir: boolean;
  airAttackCooldown: number;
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
  guardBroken?: boolean;
  counterWindowGranted?: boolean;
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
  appearance?: CharacterAppearanceConfig | null,
): PlayerCharacter {
  const safeAppearance = sanitizeCharacterAppearance(
    appearance ?? createDefaultCharacterAppearance(),
  );
  const metrics = computeScaledPlayerMetrics(safeAppearance.bodyScale, radius);
  const player: PlayerCharacter = {
    hp: BASE_PLAYER_MAX_HP,
    maxHp: BASE_PLAYER_MAX_HP,
    alive: true,
    state: 'idle',
    progression: null,
    appearance: safeAppearance,
    standingHeight: metrics.standingHeight,
    eyeHeight: metrics.eyeHeight,
    focusHeight: metrics.focusHeight,
    titleFocusHeight: metrics.titleFocusHeight,
    inventory: createInitialInventory(environment),
    movement: createMovementState(
      spawn,
      yaw,
      metrics.colliderRadius,
      zones,
      voxelCollider,
      spawnY,
    ),
    sword: createSwordAttackState(),
    bow: createBowAttackState(),
    special: createSpecialAttackState(),
    unarmed: createInitialUnarmedProgressionState(),
    aimTarget3D: null,
    aimRayDir: null,
    defendHeld: false,
    isDefending: false,
    guardPoise: 36,
    maxGuardPoise: 36,
    guardHoldTimer: 0,
    guardBreakTimer: 0,
    counterWindowTimer: 0,
    airAttackUsedInAir: false,
    airAttackCooldown: 0,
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

export function applyPlayerAppearance(
  player: PlayerCharacter,
  appearance: CharacterAppearanceConfig,
  baseRadius: number,
): ScaledPlayerMetrics {
  const safe = sanitizeCharacterAppearance(appearance);
  const metrics = computeScaledPlayerMetrics(safe.bodyScale, baseRadius);
  player.appearance = safe;
  player.movement.radius = metrics.colliderRadius;
  player.standingHeight = metrics.standingHeight;
  player.eyeHeight = metrics.eyeHeight;
  player.focusHeight = metrics.focusHeight;
  player.titleFocusHeight = metrics.titleFocusHeight;
  return metrics;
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
  player.movement.maxMoveSpeed =
    BASE_MOVE_SPEED * (1 + stats.moveSpeedBonus) * (player.movement.isSprinting ? 1.25 : 1);

  const effectiveWeapon = getEffectiveCombatWeaponDefinition(player.inventory);
  const desiredMaxGuardPoise = effectiveWeapon?.id === 'unarmed_fists' ? 36 : 65;
  const prevGuardMax = player.maxGuardPoise;
  if (prevGuardMax !== desiredMaxGuardPoise) {
    const wasAtFullPoise = player.guardPoise >= prevGuardMax - 0.01;
    player.maxGuardPoise = desiredMaxGuardPoise;
    player.guardPoise = wasAtFullPoise
      ? desiredMaxGuardPoise
      : Math.min(desiredMaxGuardPoise, player.guardPoise);
  }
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
  unconfiguredEffect?: boolean;
} {
  const item = getEquippedItem(player.inventory);
  if (!item || item.kind !== 'consumable' || !player.alive) {
    return { used: false, healedAmount: 0 };
  }
  const def = getItemDefinition(item.id);
  const healAmt = resolveConsumableHealAmount(def);
  if (healAmt === null) {
    return {
      used: false,
      healedAmount: 0,
      unconfiguredEffect: Boolean(def?.consumableEffect?.configurable),
    };
  }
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
    player.special.isExecuting
  ) {
    return false;
  }

  const isUnarmed = weapon.id === 'unarmed_fists';
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;

  // Timed martial counter-attack on LMB right after blocking (works even while RMB is still held)
  if (
    isUnarmed &&
    player.movement.isGrounded &&
    player.counterWindowTimer > 0 &&
    player.guardBreakTimer <= 0 &&
    !player.sword.isAttacking
  ) {
    player.defendHeld = false;
    player.isDefending = false;
    player.counterWindowTimer = 0;
    player.movement.landTimer = 0;
    player.movement.dashRecoveryTimer = 0;
    cancelBowAttack(player.bow, true);
    const started = requestSpecialMeleeComboOverride(
      player.sword,
      aimYaw,
      UNARMED_COUNTER_STRIKE_STEP,
      { isCounter: true, nextComboStepIndex: 1 },
    );
    if (started) {
      player.state = UNARMED_COUNTER_STRIKE_STEP.stateName;
    }
    return started;
  }

  // Airborne strike: allowed exclusively for unarmed descending kick (once per jump); sword stays grounded-only
  if (!player.movement.isGrounded) {
    if (
      isUnarmed &&
      !player.airAttackUsedInAir &&
      player.airAttackCooldown <= 0 &&
      !player.sword.isAttacking &&
      !player.defendHeld &&
      !player.isDefending
    ) {
      player.movement.landTimer = 0;
      player.movement.dashRecoveryTimer = 0;
      cancelBowAttack(player.bow, true);
      const started = requestSpecialMeleeComboOverride(
        player.sword,
        aimYaw,
        UNARMED_AERIAL_STRIKE_STEP,
        { isAerial: true, nextComboStepIndex: 1 },
      );
      if (started) {
        player.airAttackUsedInAir = true;
        player.airAttackCooldown = 0.42;
        player.movement.vy = Math.min(player.movement.vy, -3.2);
        player.state = UNARMED_AERIAL_STRIKE_STEP.stateName;
      }
      return started;
    }
    if (weapon.category !== 'ranged') {
      return false;
    }
  }

  if (player.defendHeld || player.isDefending) {
    return false;
  }

  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;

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
    !equippedItemHasSpecial(player.inventory, key, player.unarmed) ||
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
  const weaponSet: WeaponSpecialSet =
    weapon?.category === 'ranged' ? 'bow' : weapon?.category === 'melee' ? 'sword' : 'unarmed';
  if ((weaponSet === 'sword' || weaponSet === 'unarmed') && player.bow.isAttacking && player.bow.phase !== 'recovery') {
    return { started: false, isCharging: false };
  }
  if (weaponSet === 'bow' && player.bow.isAttacking && player.bow.phase === 'active') {
    return { started: false, isCharging: false };
  }
  const unarmedSpec =
    weaponSet === 'unarmed' ? getUnarmedSpecialSpecForSlot(player.unarmed, key) : null;
  if (weaponSet === 'unarmed' && !unarmedSpec) {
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
    unarmedSpec,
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
 * (or unlocked unarmed martial techniques when empty-handed) toward center-screen aim.
 */
export function commandSpecialAttack(player: PlayerCharacter, key: SpecialAttackKey): boolean {
  if (
    !equippedItemHasSpecial(player.inventory, key, player.unarmed) ||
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
  const weaponSet: WeaponSpecialSet =
    weapon?.category === 'ranged' ? 'bow' : weapon?.category === 'melee' ? 'sword' : 'unarmed';
  if ((weaponSet === 'sword' || weaponSet === 'unarmed') && player.bow.isAttacking && player.bow.phase !== 'recovery') {
    return false;
  }
  if (weaponSet === 'bow' && player.bow.isAttacking && player.bow.phase === 'active') {
    return false;
  }
  const unarmedSpec =
    weaponSet === 'unarmed' ? getUnarmedSpecialSpecForSlot(player.unarmed, key) : null;
  if (weaponSet === 'unarmed' && !unarmedSpec) {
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
    0.5,
    unarmedSpec,
  );
  if (started) {
    player.state = key === 'z' ? 'specialZ' : key === 'x' ? 'specialX' : 'specialC';
  }
  return started;
}

/**
 * Holds or releases defensive guard stance (RMB) when the active combat style supports defense
 * (melee weapon guard or unarmed martial arm guard).
 */
export function commandSetDefending(player: PlayerCharacter, held: boolean): void {
  if (held && player.special.phase === 'charging') {
    commandCancelSpecialCharge(player);
  }
  const weapon = getEffectiveCombatWeaponDefinition(player.inventory);
  if (!player.alive || !weapon || !weapon.supportsDefense) {
    player.defendHeld = false;
    player.isDefending = false;
    return;
  }
  player.defendHeld = held;
  if (
    held &&
    player.guardBreakTimer <= 0 &&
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
    if (!player.isDefending) {
      player.guardHoldTimer = 0;
    }
    player.isDefending = true;
  } else if (!held || player.guardBreakTimer > 0) {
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
    const hadComboMomentum = player.sword.comboResetTimer > 0 || player.sword.isAttacking;
    cancelSwordAttack(player.sword, false);
    if (hadComboMomentum) {
      player.sword.comboResetTimer = Math.max(player.sword.comboResetTimer, 0.72);
    }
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
  opts?: { isHeavy?: boolean },
): PlayerDamageResult {
  if (!player.alive || isDodgeInvulnerable(player.movement, DEFAULT_DODGE_CONFIG)) {
    return { damaged: false, blocked: false, guardBroken: false, finalDamage: 0 };
  }

  const frontalBlock =
    player.isDefending &&
    player.guardBreakTimer <= 0 &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    isAttackFromFront({ x: player.movement.x, z: player.movement.z }, player.movement.yaw, attackerPos);

  const combatWeapon = getEffectiveCombatWeaponDefinition(player.inventory);
  const isUnarmed = combatWeapon?.id === 'unarmed_fists';
  const blockScale = isUnarmed ? 0.4 : 0.2;

  const equipStats = computeEquippedStatSummary(player.inventory);
  const armorMitigated = Math.max(1, Math.round(amount * (1 - equipStats.defenseBonus)));

  let guardBroken = false;
  if (frontalBlock) {
    const isHeavy = Boolean(opts?.isHeavy) || amount >= 24;
    const poiseDrain = isHeavy ? amount * 1.45 : amount * 0.85;
    player.guardPoise = Math.max(0, player.guardPoise - poiseDrain);
    guardBroken = player.guardPoise <= 0;
  }

  const finalDamage = guardBroken
    ? Math.max(1, Math.round(armorMitigated * (isUnarmed ? 0.75 : 0.55)))
    : frontalBlock
      ? Math.max(1, Math.round(armorMitigated * blockScale))
      : armorMitigated;

  player.hp = Math.max(0, player.hp - finalDamage);
  player.hitFlashTimer = frontalBlock && !guardBroken ? 0.08 : 0.16;

  const dx = player.movement.x - attackerPos.x;
  const dz = player.movement.z - attackerPos.z;
  const len = Math.max(0.001, Math.hypot(dx, dz));
  const kbPower = guardBroken ? 5.2 : frontalBlock ? (isUnarmed ? 2.4 : 1.6) : 4.4;
  player.knockbackVx = (dx / len) * kbPower;
  player.knockbackVz = (dz / len) * kbPower;

  if (player.hp <= 0) {
    player.alive = false;
    player.state = 'death';
    player.deathTimer = 0;
    player.isDefending = false;
    player.counterWindowTimer = 0;
    cancelSwordAttack(player.sword, true);
    cancelBowAttack(player.bow);
    cancelSpecialAttack(player.special);
    setMoveDirection(player.movement, 0, 0);
    return { damaged: true, blocked: frontalBlock && !guardBroken, guardBroken, finalDamage };
  }

  if (frontalBlock && !guardBroken) {
    player.blockFlashTimer = 0.28;
    if (isUnarmed) {
      player.counterWindowTimer = player.guardHoldTimer <= 0.32 ? 0.95 : 0.72;
    }
    return {
      damaged: true,
      blocked: true,
      guardBroken: false,
      counterWindowGranted: isUnarmed,
      finalDamage,
    };
  }

  // Unblocked hit or Guard Break interrupts cleanly
  player.isDefending = false;
  if (guardBroken) {
    player.defendHeld = false;
    player.guardBreakTimer = 0.58;
    player.counterWindowTimer = 0;
    player.guardPoise = player.maxGuardPoise * 0.5;
    player.hurtTimer = 0.34;
  } else {
    player.hurtTimer = 0.22;
  }
  cancelSwordAttack(player.sword, false);
  cancelBowAttack(player.bow);
  cancelSpecialAttack(player.special);
  return { damaged: true, blocked: false, guardBroken, finalDamage };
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
  if (player.guardBreakTimer > 0) {
    player.guardBreakTimer = Math.max(0, player.guardBreakTimer - dt);
  }
  if (player.counterWindowTimer > 0) {
    player.counterWindowTimer = Math.max(0, player.counterWindowTimer - dt);
  }
  if (player.airAttackCooldown > 0) {
    player.airAttackCooldown = Math.max(0, player.airAttackCooldown - dt);
  }

  syncPlayerEquipmentStats(player);

  const equippedWeapon = getEquippedWeaponDefinition(player.inventory);
  const effectiveWeapon = getEffectiveCombatWeaponDefinition(player.inventory);
  const desiredMaxGuardPoise = effectiveWeapon?.id === 'unarmed_fists' ? 36 : 65;
  if (player.maxGuardPoise !== desiredMaxGuardPoise) {
    player.maxGuardPoise = desiredMaxGuardPoise;
    player.guardPoise = Math.min(desiredMaxGuardPoise, player.guardPoise);
  }

  syncSpecialWeaponSet(
    player.special,
    equippedWeapon?.category === 'ranged'
      ? 'bow'
      : equippedWeapon?.category === 'melee'
        ? 'sword'
        : 'unarmed',
  );

  // Re-evaluate held defense once hurt/dodge/swing/landing/guardBreak finishes
  player.isDefending =
    Boolean(effectiveWeapon?.supportsDefense) &&
    player.defendHeld &&
    player.guardBreakTimer <= 0 &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    player.hurtTimer <= 0 &&
    !player.sword.isAttacking &&
    !player.bow.isAttacking &&
    !player.special.isExecuting;

  player.guardHoldTimer = player.isDefending ? player.guardHoldTimer + dt : 0;
  if (player.guardBreakTimer <= 0 && player.guardPoise < player.maxGuardPoise) {
    const regenRate = player.isDefending ? 6 : 18;
    player.guardPoise = Math.min(player.maxGuardPoise, player.guardPoise + regenRate * dt);
  }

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
      undefined,
      player.standingHeight,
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
      undefined,
      player.standingHeight,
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
        undefined,
        player.standingHeight,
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
        player.special.activeUnarmedSpec,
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
    player.standingHeight,
  );

  if (player.movement.water.isSwimming) {
    cancelActiveWeaponActions(player, false);
    player.isDefending = false;
    player.counterWindowTimer = 0;
  }

  if (movRes.justLanded && player.sword.isAttacking && player.sword.isAerialAttack && player.sword.phase === 'recovery') {
    cancelSwordAttack(player.sword, false);
    player.sword.nextComboStepIndex = 1;
    player.sword.comboResetTimer = Math.max(player.sword.comboResetTimer, 0.56);
  }
  if (movRes.justLanded || (player.movement.isGrounded && !player.sword.isAerialAttack)) {
    player.airAttackUsedInAir = false;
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
  } else if (player.sword.isAttacking && player.sword.isAerialAttack) {
    player.state = swordEvents.step.stateName;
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
  } else if (player.movement.speed > 6.8) {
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
