import { dampAngle, distance2D, isAttackFromFront, resolveCircleObstacles, yawFromDelta } from '../core/math';
import {
  ArenaBounds,
  CharacterState,
  InteractableDef,
  ObstacleShape,
  SpecialAttackKey,
  TerrainZone,
  Vec2,
} from '../core/types';
import {
  createInitialInventory,
  EquipmentInventoryState,
  equippedItemHasSpecial,
  getEquippedItem,
} from '../equipment/equipmentSystem';
import {
  createMovementState,
  DEFAULT_AIR_DODGE_CONFIG,
  DEFAULT_DODGE_CONFIG,
  DEFAULT_JUMP_CONFIG,
  isDodgeInvulnerable,
  MovementState,
  setAimPoint,
  setMoveDirection,
  setRooted,
  stepMovement,
  tryStartDodge,
  tryStartJump,
} from '../movement/movementSystem';
import {
  cancelSpecialAttack,
  createSpecialAttackState,
  requestSpecialAttack,
  SpecialAttackState,
  SpecialTickEvents,
  stepSpecialAttack,
} from '../weapons/specialAttacks';
import {
  cancelSwordAttack,
  createSwordAttackState,
  requestSwordAttack,
  stepSwordAttack,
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
  special: SpecialAttackState;
  defendHeld: boolean;
  isDefending: boolean;
  blockFlashTimer: number;
  hurtTimer: number;
  hitFlashTimer: number;
  deathTimer: number;
  knockbackVx: number;
  knockbackVz: number;
}

export function getPlayerProgressionLevel(player: PlayerCharacter): number | null {
  return player.progression ? player.progression.level : null;
}

export interface PlayerStepResult {
  swordEvents: SwordTickEvents;
  specialEvents: SpecialTickEvents;
  justLanded: boolean;
}

export interface PlayerDamageResult {
  damaged: boolean;
  blocked: boolean;
  finalDamage: number;
}

export function createPlayerCharacter(
  spawn: Vec2,
  yaw: number,
  radius: number,
  zones: readonly TerrainZone[],
): PlayerCharacter {
  return {
    hp: 100,
    maxHp: 100,
    alive: true,
    state: 'idle',
    progression: null,
    inventory: createInitialInventory(),
    movement: createMovementState(spawn, yaw, radius, zones),
    sword: createSwordAttackState(),
    special: createSpecialAttackState(),
    defendHeld: false,
    isDefending: false,
    blockFlashTimer: 0,
    hurtTimer: 0,
    hitFlashTimer: 0,
    deathTimer: 0,
    knockbackVx: 0,
    knockbackVz: 0,
  };
}

export function commandSetMoveDirection(player: PlayerCharacter, dirX: number, dirZ: number): void {
  if (!player.alive) {
    setMoveDirection(player.movement, 0, 0);
    return;
  }
  setMoveDirection(player.movement, dirX, dirZ);
}

export function commandSetAimPoint(player: PlayerCharacter, point: Vec2 | null): void {
  if (!player.alive) return;
  setAimPoint(player.movement, point);
}

/**
 * Initiates or buffers the 3-hit sword combo toward the center-screen 3D aim orientation.
 * Blocked if dead, hurt, dodging, mid-air, defending, or executing a special attack.
 */
export function commandAttack(player: PlayerCharacter): boolean {
  const equipped = getEquippedItem(player.inventory);
  if (
    !equipped ||
    (equipped.kind !== 'sword' && equipped.kind !== 'weapon') ||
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
  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;
  return requestSwordAttack(player.sword, aimYaw);
}

/**
 * Executes one of the Sword Special Attacks (Z, X, C) granted by the currently equipped item
 * toward center-screen aim. Respects individual cooldowns and never runs two specials simultaneously.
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
  if (player.sword.isAttacking) {
    cancelSwordAttack(player.sword, true);
  }
  player.movement.landTimer = 0;
  player.movement.dashRecoveryTimer = 0;
  const aimYaw = player.movement.aimYaw ?? player.movement.yaw;
  return requestSpecialAttack(player.special, key, aimYaw);
}

/**
 * Holds or releases sword guard stance (RMB).
 * Prevents simultaneous attacking and defense; cancels active basic swing when guarding,
 * and seamlessly raises guard once any committed special attack completes.
 */
export function commandSetDefending(player: PlayerCharacter, held: boolean): void {
  if (!player.alive) {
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
  if (player.sword.isAttacking) {
    cancelSwordAttack(player.sword, false);
  }
  player.isDefending = false;
  return tryStartJump(player.movement, DEFAULT_JUMP_CONFIG);
}

export function commandDodge(player: PlayerCharacter, overrideDir: Vec2 | null = null): boolean {
  if (!player.alive || player.hurtTimer > 0) return false;
  // Never interrupt committed windup/active swing frames; recovery can smoothly dash-cancel
  if (player.sword.isAttacking && player.sword.phase !== 'recovery') return false;
  if (player.special.isExecuting && player.special.phase !== 'recovery') return false;

  const started = tryStartDodge(player.movement, overrideDir, DEFAULT_DODGE_CONFIG);
  if (started) {
    cancelSwordAttack(player.sword, false);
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
  setRooted(player.movement, rooted);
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

  const finalDamage = frontalBlock ? Math.max(1, Math.round(amount * 0.2)) : amount;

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
      specialEvents: stepSpecialAttack(
        player.special,
        dt,
        { x: player.movement.x, z: player.movement.z },
        player.movement.groundY,
        latestAimYaw,
        obstacles,
        bounds,
        zones,
      ),
      justLanded: false,
    };
  }

  if (player.hurtTimer > 0) {
    player.hurtTimer = Math.max(0, player.hurtTimer - dt);
  }

  // Re-evaluate held defense once hurt/dodge/swing/landing finishes
  player.isDefending =
    player.defendHeld &&
    player.movement.isGrounded &&
    !player.movement.isDodging &&
    player.hurtTimer <= 0 &&
    !player.sword.isAttacking &&
    !player.special.isExecuting;

  // Apply knockback decay
  if (Math.abs(player.knockbackVx) > 0.05 || Math.abs(player.knockbackVz) > 0.05) {
    const pushed = resolveCircleObstacles(
      {
        x: player.movement.x + player.knockbackVx * dt,
        z: player.movement.z + player.knockbackVz * dt,
      },
      player.movement.radius,
      obstacles,
      bounds,
    );
    player.movement.x = pushed.x;
    player.movement.z = pushed.z;
    const damp = Math.exp(-12 * dt);
    player.knockbackVx *= damp;
    player.knockbackVz *= damp;
  }

  const swordEvents = stepSwordAttack(player.sword, dt, latestAimYaw);
  const specialEvents = stepSpecialAttack(
    player.special,
    dt,
    { x: player.movement.x, z: player.movement.z },
    player.movement.groundY,
    latestAimYaw,
    obstacles,
    bounds,
    zones,
  );

  // Align character facing smoothly with current sword/special aim during windup/active
  if (player.sword.isAttacking && (player.sword.phase === 'windup' || player.sword.phase === 'active')) {
    player.movement.yaw = dampAngle(player.movement.yaw, player.sword.swingYaw, 34, dt);
  } else if (
    player.special.isExecuting &&
    (player.special.phase === 'windup' || player.special.phase === 'active')
  ) {
    player.movement.yaw = dampAngle(player.movement.yaw, player.special.swingYaw, 38, dt);
  }

  // Forward sword lunge along swing direction (disabled if Shift-rooted, using obstacle substeps)
  if (
    player.sword.isAttacking &&
    player.sword.phase === 'active' &&
    !player.movement.isRooted &&
    !player.movement.isDodging
  ) {
    const step = swordEvents.step;
    const fx = Math.sin(player.sword.swingYaw);
    const fz = Math.cos(player.sword.swingYaw);
    const lunged = resolveCircleObstacles(
      {
        x: player.movement.x + fx * step.lungeSpeed * dt,
        z: player.movement.z + fz * step.lungeSpeed * dt,
      },
      player.movement.radius,
      obstacles,
      bounds,
    );
    player.movement.x = lunged.x;
    player.movement.z = lunged.z;
  } else if (
    player.special.isExecuting &&
    player.special.phase === 'active' &&
    specialEvents.spec &&
    !player.movement.isRooted &&
    !player.movement.isDodging
  ) {
    const moveDist = specialEvents.spec.lungeSpeed * dt;
    const fx = Math.sin(player.special.swingYaw);
    const fz = Math.cos(player.special.swingYaw);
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

  // Movement & turning permission by state
  let moveSpeedScale = 1.0;
  let canTurn = true;

  if (player.hurtTimer > 0) {
    moveSpeedScale = 0;
    canTurn = false;
  } else if (player.isDefending) {
    moveSpeedScale = 0.55;
    canTurn = true;
  } else if (player.special.isExecuting && specialEvents.spec) {
    if (player.special.phase === 'recovery') {
      moveSpeedScale = specialEvents.spec.recoveryMoveScale;
      canTurn = true;
    } else if (player.special.phase === 'windup') {
      moveSpeedScale = specialEvents.spec.windupMoveScale;
      canTurn = true;
    } else {
      moveSpeedScale = 0.08;
      canTurn = false;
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

  // Face center-screen 3D aim only during combat defense or active swing windup/strike;
  // free exploration always orients smoothly along actual WASD movement (or stays fixed when idle).
  const faceAim =
    player.isDefending ||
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
  );

  // Derive authoritative CharacterState for AnimationController & HUD
  if (!player.alive) {
    player.state = 'death';
  } else if (player.movement.isDodging) {
    player.state = player.movement.isAirDodging ? 'airDodge' : 'dodge';
  } else if (!player.movement.isGrounded) {
    player.state = player.movement.vy > 0.6 ? 'jump' : 'fall';
  } else if (player.hurtTimer > 0) {
    player.state = 'hurt';
  } else if (player.special.isExecuting && specialEvents.spec) {
    player.state = specialEvents.spec.stateName;
  } else if (player.sword.isAttacking) {
    player.state = swordEvents.step.stateName;
  } else if (player.isDefending) {
    player.state = 'defend';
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
    specialEvents,
    justLanded: movRes.justLanded,
  };
}
