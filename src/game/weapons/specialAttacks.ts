import {
  distance2D,
  getTerrainHeightAt,
  isPointInAttackArc,
  isPointInLinearThrust,
  resolveCircleObstacles,
} from '../core/math';
import {
  ArenaBounds,
  ObstacleShape,
  SpecialAttackKey,
  TerrainZone,
  Vec2,
} from '../core/types';

export interface SpecialAttackSpec {
  key: SpecialAttackKey;
  name: string;
  stateName: 'specialZ' | 'specialX' | 'specialC';
  hitboxShape: 'thrust' | 'arc';
  windup: number;
  activeDuration: number;
  recovery: number;
  cooldown: number;
  range: number;
  halfArcRad: number;
  thrustHalfWidth: number;
  damage: number;
  knockback: number;
  poiseDamage: number;
  windupMoveScale: number;
  recoveryMoveScale: number;
  lungeSpeed: number;
  spawnsWave: boolean;
}

export const SPECIAL_ATTACK_SPECS: Record<SpecialAttackKey, SpecialAttackSpec> = {
  z: {
    key: 'z',
    name: 'Corte Relâmpago',
    stateName: 'specialZ',
    hitboxShape: 'thrust',
    windup: 0.055,
    activeDuration: 0.1,
    recovery: 0.18,
    cooldown: 3.5,
    range: 4.15,
    halfArcRad: (28 * Math.PI) / 180,
    thrustHalfWidth: 0.72,
    damage: 34,
    knockback: 3.6,
    poiseDamage: 2,
    windupMoveScale: 0.5,
    recoveryMoveScale: 0.65,
    lungeSpeed: 13.5,
    spawnsWave: false,
  },
  x: {
    key: 'x',
    name: 'Corte Devastador',
    stateName: 'specialX',
    hitboxShape: 'arc',
    windup: 0.21,
    activeDuration: 0.15,
    recovery: 0.34,
    cooldown: 6.0,
    range: 3.5,
    halfArcRad: (125 * Math.PI) / 180,
    thrustHalfWidth: 0,
    damage: 46,
    knockback: 8.8,
    poiseDamage: 3,
    windupMoveScale: 0.35,
    recoveryMoveScale: 0.55,
    lungeSpeed: 4.2,
    spawnsWave: false,
  },
  c: {
    key: 'c',
    name: 'Corte de Ruptura',
    stateName: 'specialC',
    hitboxShape: 'arc',
    windup: 0.36,
    activeDuration: 0.16,
    recovery: 0.48,
    cooldown: 9.0,
    range: 3.6,
    halfArcRad: (72 * Math.PI) / 180,
    thrustHalfWidth: 0,
    damage: 64,
    knockback: 10.5,
    poiseDamage: 4,
    windupMoveScale: 0.24,
    recoveryMoveScale: 0.42,
    lungeSpeed: 3.6,
    spawnsWave: true,
  },
};

export interface SpecialWaveProjectile {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  dirX: number;
  dirZ: number;
  speed: number;
  distanceTraveled: number;
  maxDistance: number;
  radius: number;
  damage: number;
  knockback: number;
  poiseDamage: number;
}

export interface SpecialAttackState {
  isExecuting: boolean;
  activeKey: SpecialAttackKey | null;
  phase: 'idle' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  swingYaw: number;
  hitEnemyIds: Set<string>;
  cooldowns: Record<SpecialAttackKey, number>;
  wave: SpecialWaveProjectile | null;
}

export function createSpecialAttackState(): SpecialAttackState {
  return {
    isExecuting: false,
    activeKey: null,
    phase: 'idle',
    phaseElapsed: 0,
    swingYaw: 0,
    hitEnemyIds: new Set<string>(),
    cooldowns: { z: 0, x: 0, c: 0 },
    wave: null,
  };
}

export function getActiveSpecialSpec(state: SpecialAttackState): SpecialAttackSpec | null {
  return state.activeKey ? SPECIAL_ATTACK_SPECS[state.activeKey] : null;
}

export function tickSpecialCooldowns(state: SpecialAttackState, dt: number): void {
  if (state.cooldowns.z > 0) state.cooldowns.z = Math.max(0, state.cooldowns.z - dt);
  if (state.cooldowns.x > 0) state.cooldowns.x = Math.max(0, state.cooldowns.x - dt);
  if (state.cooldowns.c > 0) state.cooldowns.c = Math.max(0, state.cooldowns.c - dt);
}

export function requestSpecialAttack(
  state: SpecialAttackState,
  key: SpecialAttackKey,
  aimYaw: number,
): boolean {
  if (state.isExecuting || state.cooldowns[key] > 0) {
    return false;
  }

  const spec = SPECIAL_ATTACK_SPECS[key];
  state.isExecuting = true;
  state.activeKey = key;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.swingYaw = aimYaw;
  state.hitEnemyIds.clear();
  state.cooldowns[key] = spec.cooldown;
  return true;
}

export function cancelSpecialAttack(state: SpecialAttackState): void {
  state.isExecuting = false;
  state.activeKey = null;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.hitEnemyIds.clear();
}

export interface SpecialTickEvents {
  enteredActive: SpecialAttackKey | null;
  canCheckMeleeHit: boolean;
  spawnedWave: boolean;
  finishedSpecial: boolean;
  spec: SpecialAttackSpec | null;
}

export function stepSpecialAttack(
  state: SpecialAttackState,
  dt: number,
  originPos: Vec2,
  originGroundY: number,
  latestAimYaw: number | null,
  obstacles: readonly ObstacleShape[],
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
): SpecialTickEvents {
  tickSpecialCooldowns(state, dt);

  // Advance active traveling rupture pressure wave even after character finishes recovery
  if (state.wave && state.wave.active) {
    const w = state.wave;
    const stepDist = w.speed * dt;
    const nextX = w.x + w.dirX * stepDist;
    const nextZ = w.z + w.dirZ * stepDist;
    const resolved = resolveCircleObstacles(
      { x: nextX, z: nextZ },
      0.38,
      obstacles,
      bounds,
    );
    const blockedByObstacle = Math.hypot(resolved.x - nextX, resolved.z - nextZ) > 0.08;
    w.x = resolved.x;
    w.z = resolved.z;
    w.y = getTerrainHeightAt(w.x, w.z, zones) + 0.95;
    w.distanceTraveled += stepDist;

    if (blockedByObstacle || w.distanceTraveled >= w.maxDistance) {
      w.active = false;
    }
  }

  const spec = getActiveSpecialSpec(state);
  const events: SpecialTickEvents = {
    enteredActive: null,
    canCheckMeleeHit: false,
    spawnedWave: false,
    finishedSpecial: false,
    spec,
  };

  if (!state.isExecuting || !spec) {
    return events;
  }

  state.phaseElapsed += dt;

  if (state.phase === 'windup') {
    // Allow steering aim toward center crosshair up until active slash unleashes
    if (latestAimYaw !== null) {
      state.swingYaw = latestAimYaw;
    }
    if (state.phaseElapsed >= spec.windup) {
      state.phase = 'active';
      state.phaseElapsed -= spec.windup;
      events.enteredActive = spec.key;

      if (spec.spawnsWave) {
        const dirX = Math.sin(state.swingYaw);
        const dirZ = Math.cos(state.swingYaw);
        state.wave = {
          active: true,
          x: originPos.x + dirX * 1.15,
          y: originGroundY + 0.95,
          z: originPos.z + dirZ * 1.15,
          yaw: state.swingYaw,
          dirX,
          dirZ,
          speed: 19.5,
          distanceTraveled: 0,
          maxDistance: 8.6,
          radius: 1.1,
          damage: spec.damage,
          knockback: spec.knockback,
          poiseDamage: spec.poiseDamage,
        };
        events.spawnedWave = true;
      }
    }
  }

  if (state.phase === 'active') {
    events.canCheckMeleeHit = true;
    if (state.phaseElapsed >= spec.activeDuration) {
      state.phase = 'recovery';
      state.phaseElapsed -= spec.activeDuration;
    }
  }

  if (state.phase === 'recovery') {
    if (state.phaseElapsed >= spec.recovery) {
      state.isExecuting = false;
      state.activeKey = null;
      state.phase = 'idle';
      state.phaseElapsed = 0;
      events.finishedSpecial = true;
    }
  }

  return events;
}

export function checkSpecialMeleeContact(
  attackerPos: Vec2,
  attackerYaw: number,
  targetPos: Vec2,
  targetRadius: number,
  spec: SpecialAttackSpec,
): boolean {
  if (spec.hitboxShape === 'thrust') {
    return isPointInLinearThrust(
      attackerPos,
      attackerYaw,
      targetPos,
      targetRadius,
      spec.range,
      spec.thrustHalfWidth,
    );
  }
  return isPointInAttackArc(
    attackerPos,
    attackerYaw,
    targetPos,
    targetRadius,
    spec.range,
    spec.halfArcRad,
  );
}

export function checkSpecialWaveContact(
  wave: SpecialWaveProjectile,
  targetPos: Vec2,
  targetRadius: number,
): boolean {
  if (!wave.active) return false;
  return distance2D({ x: wave.x, z: wave.z }, targetPos) <= wave.radius + targetRadius;
}
