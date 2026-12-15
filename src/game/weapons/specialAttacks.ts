import { COMBAT_BALANCE, SpecialChargeConfig } from '../combat/balanceConfig';
import { ProjectileSpawnRequest } from '../combat/projectileSystem';
import {
  clamp,
  distance2D,
  getTerrainHeightAt,
  isPointInAttackArc,
  isPointInLinearThrust,
  lerp,
  resolveCircleObstacles,
} from '../core/math';
import {
  ArenaBounds,
  ObstacleShape,
  SpecialActivationMode,
  SpecialAttackKey,
  TerrainZone,
  Vec2,
  Vec3,
} from '../core/types';
import { UnarmedSpecialSpec } from '../combat/unarmedTechniques';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';
import { computeBowOrigin } from './bowWeapon';

export type WeaponSpecialSet = 'sword' | 'bow' | 'unarmed';

export interface SpecialAttackSpec {
  key: SpecialAttackKey;
  name: string;
  stateName: 'specialZ' | 'specialX' | 'specialC';
  activationMode: SpecialActivationMode;
  chargeConfig?: SpecialChargeConfig;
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
    activationMode: 'instant',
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
    activationMode: 'instant',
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
    activationMode: 'chargeable',
    chargeConfig: {
      minChargeTime: 0.14,
      maxChargeTime: 1.0,
      minDamageScale: 0.85,
      maxDamageScale: 1.75,
      minRangeScale: 0.9,
      maxRangeScale: 1.45,
      minAoeScale: 0.9,
      maxAoeScale: 1.35,
      minDurationScale: 1.0,
      maxDurationScale: 1.2,
      speedScale: 1.35,
      moveScaleWhileCharging: 0.56,
      cancelStartsCooldown: false,
    },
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

export interface SpecialActivationConfig {
  activationMode: SpecialActivationMode;
  chargeConfig: SpecialChargeConfig | null;
}

export function getSpecialActivationConfig(
  weaponSet: WeaponSpecialSet,
  key: SpecialAttackKey,
  unarmedSpec?: UnarmedSpecialSpec | null,
): SpecialActivationConfig {
  if (weaponSet === 'bow') {
    const b = COMBAT_BALANCE.bowSpecials[key] as {
      activationMode: SpecialActivationMode;
      chargeConfig?: SpecialChargeConfig;
    };
    return {
      activationMode: b.activationMode,
      chargeConfig: b.chargeConfig ?? null,
    };
  }
  if (weaponSet === 'unarmed') {
    if (unarmedSpec) {
      return {
        activationMode: unarmedSpec.activationMode,
        chargeConfig: unarmedSpec.chargeConfig ?? null,
      };
    }
    return {
      activationMode: 'instant',
      chargeConfig: null,
    };
  }
  const s = SPECIAL_ATTACK_SPECS[key];
  return {
    activationMode: s.activationMode,
    chargeConfig: s.chargeConfig ?? null,
  };
}

export interface ActiveSpecialTiming {
  key: SpecialAttackKey;
  weaponSet: WeaponSpecialSet;
  stateName: 'specialZ' | 'specialX' | 'specialC';
  windup: number;
  activeDuration: number;
  recovery: number;
  windupMoveScale: number;
  recoveryMoveScale: number;
  lungeSpeed: number;
}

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

export interface BowRainZoneState {
  active: boolean;
  targetX: number;
  targetY: number;
  targetZ: number;
  zoneRadius: number;
  spawnHeight: number;
  arrowSpeed: number;
  arrowGravity: number;
  projectileRadius: number;
  arrowDamage: number;
  knockback: number;
  poiseDamage: number;
  critChance: number;
  critMultiplier: number;
  totalArrows: number;
  arrowsSpawned: number;
  spawnInterval: number;
  spawnTimer: number;
  elapsed: number;
  totalDuration: number;
}

export interface SpecialAttackState {
  isExecuting: boolean;
  isCharging: boolean;
  weaponSet: WeaponSpecialSet;
  activeKey: SpecialAttackKey | null;
  activeUnarmedSpec: UnarmedSpecialSpec | null;
  phase: 'idle' | 'charging' | 'windup' | 'active' | 'recovery';
  phaseElapsed: number;
  chargeElapsed: number;
  chargeRatio: number;
  releaseChargeRatio: number;
  isFullCharge: boolean;
  wasReleasedFromCharge: boolean;
  swingYaw: number;
  aimTarget3D: Vec3 | null;
  aimRayDir: Vec3 | null;
  hitEnemyIds: Set<string>;
  cooldowns: Record<SpecialAttackKey, number>;
  cooldownsByWeapon: Record<WeaponSpecialSet, Record<SpecialAttackKey, number>>;
  wave: SpecialWaveProjectile | null;
  rainZones: BowRainZoneState[];
}

export function createSpecialAttackState(): SpecialAttackState {
  const swordCds: Record<SpecialAttackKey, number> = { z: 0, x: 0, c: 0 };
  const bowCds: Record<SpecialAttackKey, number> = { z: 0, x: 0, c: 0 };
  const unarmedCds: Record<SpecialAttackKey, number> = { z: 0, x: 0, c: 0 };
  return {
    isExecuting: false,
    isCharging: false,
    weaponSet: 'sword',
    activeKey: null,
    activeUnarmedSpec: null,
    phase: 'idle',
    phaseElapsed: 0,
    chargeElapsed: 0,
    chargeRatio: 0,
    releaseChargeRatio: 1,
    isFullCharge: false,
    wasReleasedFromCharge: false,
    swingYaw: 0,
    aimTarget3D: null,
    aimRayDir: null,
    hitEnemyIds: new Set<string>(),
    cooldowns: swordCds,
    cooldownsByWeapon: {
      sword: swordCds,
      bow: bowCds,
      unarmed: unarmedCds,
    },
    wave: null,
    rainZones: [],
  };
}

export function syncSpecialWeaponSet(
  state: SpecialAttackState,
  weaponSet: WeaponSpecialSet,
): void {
  if (!state.isExecuting) {
    state.weaponSet = weaponSet;
  }
  state.cooldowns = state.cooldownsByWeapon[weaponSet];
}

export function computeScaledChargeValues(
  weaponSet: WeaponSpecialSet,
  key: SpecialAttackKey,
  chargeRatio: number,
  unarmedSpec?: UnarmedSpecialSpec | null,
): {
  damageScale: number;
  rangeScale: number;
  aoeScale: number;
  durationScale: number;
  speedScale: number;
} {
  const { activationMode, chargeConfig } = getSpecialActivationConfig(
    weaponSet,
    key,
    unarmedSpec,
  );
  if (activationMode !== 'chargeable' || !chargeConfig) {
    return {
      damageScale: 1,
      rangeScale: 1,
      aoeScale: 1,
      durationScale: 1,
      speedScale: 1,
    };
  }
  const t = clamp(chargeRatio, 0, 1);
  return {
    damageScale: lerp(chargeConfig.minDamageScale, chargeConfig.maxDamageScale, t),
    rangeScale: lerp(chargeConfig.minRangeScale, chargeConfig.maxRangeScale, t),
    aoeScale: lerp(chargeConfig.minAoeScale, chargeConfig.maxAoeScale, t),
    durationScale: lerp(chargeConfig.minDurationScale, chargeConfig.maxDurationScale, t),
    speedScale: lerp(0.9, chargeConfig.speedScale, t),
  };
}

export function getActiveSpecialSpec(state: SpecialAttackState): SpecialAttackSpec | null {
  if (!state.activeKey) return null;
  if (state.weaponSet === 'unarmed' && state.activeUnarmedSpec) {
    const u = state.activeUnarmedSpec;
    return {
      key: state.activeKey,
      name: u.name,
      stateName:
        state.activeKey === 'z'
          ? 'specialZ'
          : state.activeKey === 'x'
            ? 'specialX'
            : 'specialC',
      activationMode: u.activationMode,
      chargeConfig: u.chargeConfig,
      hitboxShape: u.hitboxShape,
      windup: u.windup,
      activeDuration: u.activeDuration,
      recovery: u.recovery,
      cooldown: u.cooldown,
      range: u.range,
      halfArcRad: u.halfArcRad,
      thrustHalfWidth: u.thrustHalfWidth,
      damage: u.damage,
      knockback: u.knockback,
      poiseDamage: u.poiseDamage,
      windupMoveScale: u.windupMoveScale,
      recoveryMoveScale: u.recoveryMoveScale,
      lungeSpeed: u.lungeSpeed,
      spawnsWave: false,
    };
  }
  if (state.weaponSet !== 'sword') return null;
  return SPECIAL_ATTACK_SPECS[state.activeKey];
}

export function getActiveSpecialTiming(state: SpecialAttackState): ActiveSpecialTiming | null {
  if (!state.activeKey) return null;
  if (state.weaponSet === 'bow') {
    const bowSpec = COMBAT_BALANCE.bowSpecials[state.activeKey];
    const windup =
      state.wasReleasedFromCharge && bowSpec.activationMode === 'chargeable'
        ? Math.min(bowSpec.windup, 0.14)
        : bowSpec.windup;
    return {
      key: state.activeKey,
      weaponSet: 'bow',
      stateName:
        state.activeKey === 'z'
          ? 'specialZ'
          : state.activeKey === 'x'
            ? 'specialX'
            : 'specialC',
      windup,
      activeDuration: bowSpec.activeDuration,
      recovery: bowSpec.recovery,
      windupMoveScale: bowSpec.windupMoveScale,
      recoveryMoveScale: bowSpec.recoveryMoveScale,
      lungeSpeed: 0,
    };
  }
  if (state.weaponSet === 'unarmed' && state.activeUnarmedSpec) {
    const u = state.activeUnarmedSpec;
    const windup =
      state.wasReleasedFromCharge && u.activationMode === 'chargeable'
        ? Math.min(u.windup, 0.1)
        : u.windup;
    return {
      key: state.activeKey,
      weaponSet: 'unarmed',
      stateName:
        state.activeKey === 'z'
          ? 'specialZ'
          : state.activeKey === 'x'
            ? 'specialX'
            : 'specialC',
      windup,
      activeDuration: u.activeDuration,
      recovery: u.recovery,
      windupMoveScale: u.windupMoveScale,
      recoveryMoveScale: u.recoveryMoveScale,
      lungeSpeed: u.lungeSpeed,
    };
  }
  const swordSpec = SPECIAL_ATTACK_SPECS[state.activeKey];
  const windup =
    state.wasReleasedFromCharge && swordSpec.activationMode === 'chargeable'
      ? 0.16
      : swordSpec.windup;
  return {
    key: swordSpec.key,
    weaponSet: 'sword',
    stateName: swordSpec.stateName,
    windup,
    activeDuration: swordSpec.activeDuration,
    recovery: swordSpec.recovery,
    windupMoveScale: swordSpec.windupMoveScale,
    recoveryMoveScale: swordSpec.recoveryMoveScale,
    lungeSpeed: swordSpec.lungeSpeed,
  };
}

export function resolveArrowRainTargetPoint(
  originPos: Vec2,
  originGroundY: number,
  aimYaw: number,
  aimTarget3D: Vec3 | null,
  bounds: ArenaBounds,
  zones: readonly TerrainZone[],
  maxCastRange = COMBAT_BALANCE.bowSpecials.x.maxCastRange,
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
): Vec3 {
  let tx = originPos.x + Math.sin(aimYaw) * 12;
  let tz = originPos.z + Math.cos(aimYaw) * 12;

  if (aimTarget3D) {
    const dx = aimTarget3D.x - originPos.x;
    const dz = aimTarget3D.z - originPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.2) {
      const clampedDist = Math.min(dist, maxCastRange);
      tx = originPos.x + (dx / dist) * clampedDist;
      tz = originPos.z + (dz / dist) * clampedDist;
    }
  }

  const maxArenaR = Math.max(2, bounds.radius - 1.5);
  const rFromCenter = Math.hypot(tx, tz);
  if (rFromCenter > maxArenaR) {
    tx = (tx / rFromCenter) * maxArenaR;
    tz = (tz / rFromCenter) * maxArenaR;
  }

  const ty = groundHeightAt
    ? groundHeightAt(tx, tz, aimTarget3D?.y ?? originGroundY + 12)
    : getTerrainHeightAt(tx, tz, zones);
  return {
    x: tx,
    y: Number.isFinite(ty) ? ty : originGroundY,
    z: tz,
  };
}

export function tickSpecialCooldowns(state: SpecialAttackState, dt: number): void {
  const sets: readonly WeaponSpecialSet[] = ['sword', 'bow', 'unarmed'];
  const keys: readonly SpecialAttackKey[] = ['z', 'x', 'c'];
  for (let s = 0; s < sets.length; s++) {
    const cds = state.cooldownsByWeapon[sets[s]];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (cds[key] > 0) {
        cds[key] = Math.max(0, cds[key] - dt);
      }
    }
  }
}

export function requestSpecialPress(
  state: SpecialAttackState,
  key: SpecialAttackKey,
  aimYaw: number,
  weaponSet: WeaponSpecialSet = 'sword',
  aimTarget3D: Vec3 | null = null,
  aimRayDir: Vec3 | null = null,
  unarmedSpec: UnarmedSpecialSpec | null = null,
): { started: boolean; mode: SpecialActivationMode } {
  const cds = state.cooldownsByWeapon[weaponSet];
  const { activationMode } = getSpecialActivationConfig(weaponSet, key, unarmedSpec);
  if (state.isExecuting || cds[key] > 0) {
    return { started: false, mode: activationMode };
  }
  if (weaponSet === 'unarmed' && !unarmedSpec) {
    return { started: false, mode: activationMode };
  }

  if (activationMode === 'instant') {
    const started = requestSpecialAttack(
      state,
      key,
      aimYaw,
      weaponSet,
      aimTarget3D,
      aimRayDir,
      1.0,
      unarmedSpec,
    );
    return { started, mode: 'instant' };
  }

  state.weaponSet = weaponSet;
  state.cooldowns = cds;
  state.isExecuting = true;
  state.isCharging = true;
  state.activeKey = key;
  state.activeUnarmedSpec = weaponSet === 'unarmed' ? unarmedSpec : null;
  state.phase = 'charging';
  state.phaseElapsed = 0;
  state.chargeElapsed = 0;
  state.chargeRatio = 0;
  state.releaseChargeRatio = 0;
  state.isFullCharge = false;
  state.wasReleasedFromCharge = false;
  state.swingYaw = aimYaw;
  state.aimTarget3D = aimTarget3D ? { ...aimTarget3D } : null;
  state.aimRayDir = aimRayDir ? { ...aimRayDir } : null;
  state.hitEnemyIds.clear();
  return { started: true, mode: 'chargeable' };
}

export function releaseSpecialCharge(
  state: SpecialAttackState,
  key?: SpecialAttackKey,
): boolean {
  if (!state.isExecuting || state.phase !== 'charging' || !state.activeKey) {
    return false;
  }
  if (key && state.activeKey !== key) {
    return false;
  }

  const activeKey = state.activeKey;
  const cdDuration =
    state.weaponSet === 'bow'
      ? COMBAT_BALANCE.bowSpecials[activeKey].cooldown
      : state.weaponSet === 'unarmed' && state.activeUnarmedSpec
        ? state.activeUnarmedSpec.cooldown
        : SPECIAL_ATTACK_SPECS[activeKey].cooldown;

  state.isCharging = false;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.releaseChargeRatio = clamp(state.chargeRatio, 0, 1);
  state.wasReleasedFromCharge = true;
  state.cooldownsByWeapon[state.weaponSet][activeKey] = cdDuration;
  state.cooldowns = state.cooldownsByWeapon[state.weaponSet];
  return true;
}

export function cancelSpecialCharge(state: SpecialAttackState): boolean {
  if (!state.isExecuting || state.phase !== 'charging') {
    return false;
  }
  state.isExecuting = false;
  state.isCharging = false;
  state.activeKey = null;
  state.activeUnarmedSpec = null;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.chargeElapsed = 0;
  state.chargeRatio = 0;
  state.releaseChargeRatio = 0;
  state.isFullCharge = false;
  state.wasReleasedFromCharge = false;
  state.hitEnemyIds.clear();
  return true;
}

export function requestSpecialAttack(
  state: SpecialAttackState,
  key: SpecialAttackKey,
  aimYaw: number,
  weaponSet: WeaponSpecialSet = 'sword',
  aimTarget3D: Vec3 | null = null,
  aimRayDir: Vec3 | null = null,
  chargeOverride = 0.5,
  unarmedSpec: UnarmedSpecialSpec | null = null,
): boolean {
  const cds = state.cooldownsByWeapon[weaponSet];
  if (state.isExecuting || cds[key] > 0) {
    return false;
  }
  if (weaponSet === 'unarmed' && !unarmedSpec) {
    return false;
  }

  const cdDuration =
    weaponSet === 'bow'
      ? COMBAT_BALANCE.bowSpecials[key].cooldown
      : weaponSet === 'unarmed' && unarmedSpec
        ? unarmedSpec.cooldown
        : SPECIAL_ATTACK_SPECS[key].cooldown;

  state.weaponSet = weaponSet;
  state.cooldowns = cds;
  state.isExecuting = true;
  state.isCharging = false;
  state.activeKey = key;
  state.activeUnarmedSpec = weaponSet === 'unarmed' ? unarmedSpec : null;
  state.phase = 'windup';
  state.phaseElapsed = 0;
  state.chargeElapsed = 0;
  state.chargeRatio = clamp(chargeOverride, 0, 1);
  state.releaseChargeRatio = clamp(chargeOverride, 0, 1);
  state.isFullCharge = state.chargeRatio >= 0.999;
  state.wasReleasedFromCharge = false;
  state.swingYaw = aimYaw;
  state.aimTarget3D = aimTarget3D ? { ...aimTarget3D } : null;
  state.aimRayDir = aimRayDir ? { ...aimRayDir } : null;
  state.hitEnemyIds.clear();
  cds[key] = cdDuration;
  return true;
}

export function cancelSpecialAttack(state: SpecialAttackState): void {
  state.isExecuting = false;
  state.isCharging = false;
  state.activeKey = null;
  state.activeUnarmedSpec = null;
  state.phase = 'idle';
  state.phaseElapsed = 0;
  state.chargeElapsed = 0;
  state.chargeRatio = 0;
  state.isFullCharge = false;
  state.wasReleasedFromCharge = false;
  state.hitEnemyIds.clear();
}

export interface SpecialTickEvents {
  enteredActive: SpecialAttackKey | null;
  enteredActiveWeaponSet: WeaponSpecialSet | null;
  canCheckMeleeHit: boolean;
  spawnedWave: boolean;
  spawnedProjectiles: ProjectileSpawnRequest[];
  finishedSpecial: boolean;
  justReachedFullCharge: boolean;
  chargeRatio: number;
  releaseChargeRatio: number;
  spec: SpecialAttackSpec | null;
  timing: ActiveSpecialTiming | null;
}

function buildBowSpecialDirection(
  origin: Vec3,
  aimYaw: number,
  aimTarget3D: Vec3 | null,
  aimRayDir: Vec3 | null,
  speed: number,
  gravity: number,
): Vec3 {
  let dirX = Math.sin(aimYaw);
  let dirY = 0.03;
  let dirZ = Math.cos(aimYaw);

  if (aimRayDir) {
    const rLen = Math.hypot(aimRayDir.x, aimRayDir.y, aimRayDir.z);
    if (rLen > 0.001) {
      dirX = aimRayDir.x / rLen;
      dirY = aimRayDir.y / rLen;
      dirZ = aimRayDir.z / rLen;
    }
  }

  let vx = dirX * speed;
  let vy = dirY * speed;
  let vz = dirZ * speed;

  if (aimTarget3D) {
    const dx = aimTarget3D.x - origin.x;
    const dy = aimTarget3D.y - origin.y;
    const dz = aimTarget3D.z - origin.z;
    const totalDist = Math.hypot(dx, dy, dz);
    if (totalDist >= 1.2) {
      const horizDist = Math.hypot(dx, dz);
      const flightTime = clamp(totalDist / speed, 0.02, 1.2);
      const gravityComp =
        0.5 * gravity * flightTime * flightTime * clamp(horizDist / 16, 0.3, 1.0);
      const aimDirLen = Math.max(0.001, Math.hypot(dx, dy + gravityComp, dz));
      vx = (dx / aimDirLen) * speed;
      vy = ((dy + gravityComp) / aimDirLen) * speed;
      vz = (dz / aimDirLen) * speed;
    }
  }

  return { x: vx, y: vy, z: vz };
}

function createArrowRainProjectile(zone: BowRainZoneState, index: number): ProjectileSpawnRequest {
  const frac = (index + 0.5) / Math.max(1, zone.totalArrows);
  const angle = index * 2.399963229728653; // golden angle for uniform radial coverage
  const radial = Math.sqrt(frac) * zone.zoneRadius * 0.92;
  const offX = Math.cos(angle) * radial;
  const offZ = Math.sin(angle) * radial;

  return {
    owner: 'player',
    kind: 'arrow',
    behavior: 'rain',
    origin: {
      x: zone.targetX + offX * 0.86,
      y: zone.targetY + zone.spawnHeight + (index % 3) * 0.65,
      z: zone.targetZ + offZ * 0.86,
    },
    velocity: {
      x: offX * 0.14,
      y: -zone.arrowSpeed,
      z: offZ * 0.14,
    },
    gravity: zone.arrowGravity,
    radius: zone.projectileRadius,
    maxRange: zone.spawnHeight + 18,
    pierceCount: 0,
    damage: {
      baseDamage: zone.arrowDamage,
      attackMultiplier: 1.0,
      attackKind: 'special',
      critChance: zone.critChance,
      critMultiplier: zone.critMultiplier,
      poiseDamage: zone.poiseDamage,
      knockback: zone.knockback,
    },
  };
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
  latestAimTarget3D: Vec3 | null = null,
  latestAimRayDir: Vec3 | null = null,
  groundHeightAt?: (x: number, z: number, currentY: number) => number,
  voxelCollider?: VoxelColliderQuery,
): SpecialTickEvents {
  tickSpecialCooldowns(state, dt);

  const spawnedProjectiles: ProjectileSpawnRequest[] = [];

  // Advance active Sword C traveling rupture pressure wave even after character finishes recovery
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
    const blockedByVoxelWall =
      voxelCollider &&
      raycastVoxelCollider(
        w.x,
        w.y + 0.15,
        w.z,
        w.dirX,
        0,
        w.dirZ,
        stepDist + 0.32,
        voxelCollider,
      ) !== null;
    w.x = resolved.x;
    w.z = resolved.z;
    w.y =
      (groundHeightAt
        ? groundHeightAt(w.x, w.z, w.y + 1.2)
        : getTerrainHeightAt(w.x, w.z, zones)) + 0.95;
    w.distanceTraveled += stepDist;

    if (blockedByObstacle || blockedByVoxelWall || w.distanceTraveled >= w.maxDistance) {
      w.active = false;
    }
  }

  // Advance active Bow X Arrow Rain volley zones and emit timed falling arrows
  for (let i = state.rainZones.length - 1; i >= 0; i--) {
    const zone = state.rainZones[i];
    if (!zone.active) {
      state.rainZones.splice(i, 1);
      continue;
    }
    zone.elapsed += dt;
    zone.spawnTimer -= dt;
    while (zone.arrowsSpawned < zone.totalArrows && zone.spawnTimer <= 0) {
      spawnedProjectiles.push(createArrowRainProjectile(zone, zone.arrowsSpawned));
      zone.arrowsSpawned++;
      zone.spawnTimer += zone.spawnInterval;
    }
    if (zone.arrowsSpawned >= zone.totalArrows && zone.elapsed >= zone.totalDuration + 0.55) {
      zone.active = false;
      state.rainZones.splice(i, 1);
    }
  }

  const spec = getActiveSpecialSpec(state);
  const timing = getActiveSpecialTiming(state);
  const events: SpecialTickEvents = {
    enteredActive: null,
    enteredActiveWeaponSet: null,
    canCheckMeleeHit: false,
    spawnedWave: false,
    spawnedProjectiles,
    finishedSpecial: false,
    justReachedFullCharge: false,
    chargeRatio: state.chargeRatio,
    releaseChargeRatio: state.releaseChargeRatio,
    spec,
    timing,
  };

  if (!state.isExecuting || !timing || !state.activeKey) {
    return events;
  }

  if (state.phase === 'charging') {
    if (latestAimYaw !== null) {
      state.swingYaw = latestAimYaw;
    }
    if (latestAimTarget3D) {
      state.aimTarget3D = { ...latestAimTarget3D };
    }
    if (latestAimRayDir) {
      state.aimRayDir = { ...latestAimRayDir };
    }

    const { chargeConfig } = getSpecialActivationConfig(
      state.weaponSet,
      state.activeKey,
      state.activeUnarmedSpec,
    );
    const maxTime = Math.max(0.1, chargeConfig?.maxChargeTime ?? 1.0);
    const wasFull = state.isFullCharge;
    state.chargeElapsed += dt;
    state.chargeRatio = clamp(state.chargeElapsed / maxTime, 0, 1);
    state.isFullCharge = state.chargeRatio >= 0.999;
    events.chargeRatio = state.chargeRatio;
    if (!wasFull && state.isFullCharge) {
      events.justReachedFullCharge = true;
    }
    return events;
  }

  state.phaseElapsed += dt;

  if (state.phase === 'windup') {
    // Allow steering aim toward center crosshair up until active frame unleashes
    if (latestAimYaw !== null) {
      state.swingYaw = latestAimYaw;
    }
    if (latestAimTarget3D) {
      state.aimTarget3D = { ...latestAimTarget3D };
    }
    if (latestAimRayDir) {
      state.aimRayDir = { ...latestAimRayDir };
    }

    if (state.phaseElapsed >= timing.windup) {
      state.phase = 'active';
      state.phaseElapsed -= timing.windup;
      events.enteredActive = timing.key;
      events.enteredActiveWeaponSet = timing.weaponSet;

      const scaled = computeScaledChargeValues(
        timing.weaponSet,
        timing.key,
        state.releaseChargeRatio,
        state.activeUnarmedSpec,
      );

      if (timing.weaponSet === 'sword' && spec) {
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
            speed: 19.5 * scaled.speedScale,
            distanceTraveled: 0,
            maxDistance: 8.6 * scaled.rangeScale,
            radius: 1.1 * scaled.aoeScale,
            damage: Math.round(spec.damage * scaled.damageScale),
            knockback: spec.knockback * lerp(0.92, 1.25, state.releaseChargeRatio),
            poiseDamage: spec.poiseDamage * lerp(0.95, 1.35, state.releaseChargeRatio),
          };
          events.spawnedWave = true;
        }
      } else if (timing.weaponSet === 'bow') {
        const shooterOrigin = computeBowOrigin(
          { x: originPos.x, y: originGroundY, z: originPos.z },
          state.swingYaw,
        );
        const bowCritChance = COMBAT_BALANCE.weapons.bow.critChance;
        const bowCritMult = COMBAT_BALANCE.weapons.bow.critMultiplier;

        if (timing.key === 'z') {
          // Z — Flecha Explosiva
          const zSpec = COMBAT_BALANCE.bowSpecials.z;
          const vel = buildBowSpecialDirection(
            shooterOrigin,
            state.swingYaw,
            state.aimTarget3D,
            state.aimRayDir,
            zSpec.arrowSpeed * scaled.speedScale,
            zSpec.arrowGravity,
          );
          spawnedProjectiles.push({
            owner: 'player',
            kind: 'arrow',
            behavior: 'explosive',
            explosion: {
              radius: zSpec.explosionRadius * scaled.aoeScale,
              damage: Math.round(zSpec.explosionDamage * scaled.damageScale),
              knockback: zSpec.knockback,
              poiseDamage: zSpec.poiseDamage,
              critChance: bowCritChance,
              critMultiplier: bowCritMult,
            },
            origin: shooterOrigin,
            velocity: vel,
            gravity: zSpec.arrowGravity,
            radius: zSpec.projectileRadius,
            maxRange: zSpec.maxRange * scaled.rangeScale,
            pierceCount: 0,
            damage: {
              baseDamage: Math.round(zSpec.directDamage * scaled.damageScale),
              attackMultiplier: 1.0,
              attackKind: 'special',
              critChance: bowCritChance,
              critMultiplier: bowCritMult,
              poiseDamage: 1.2,
              knockback: 2.0,
            },
          });
        } else if (timing.key === 'x') {
          // X — Chuva de Flechas
          const xSpec = COMBAT_BALANCE.bowSpecials.x;
          const targetPt = resolveArrowRainTargetPoint(
            originPos,
            originGroundY,
            state.swingYaw,
            state.aimTarget3D,
            bounds,
            zones,
            xSpec.maxCastRange * scaled.rangeScale,
            groundHeightAt,
          );
          const totalArrows = Math.max(
            xSpec.arrowCount,
            Math.round(xSpec.arrowCount * scaled.durationScale),
          );
          const totalDuration = xSpec.volleyDuration * scaled.durationScale;
          const interval = totalDuration / Math.max(1, totalArrows);
          const zone: BowRainZoneState = {
            active: true,
            targetX: targetPt.x,
            targetY: targetPt.y,
            targetZ: targetPt.z,
            zoneRadius: xSpec.zoneRadius * scaled.aoeScale,
            spawnHeight: xSpec.spawnHeight,
            arrowSpeed: xSpec.arrowSpeed,
            arrowGravity: xSpec.arrowGravity,
            projectileRadius: xSpec.projectileRadius,
            arrowDamage: Math.round(xSpec.arrowDamage * scaled.damageScale),
            knockback: xSpec.knockback,
            poiseDamage: xSpec.poiseDamage,
            critChance: bowCritChance,
            critMultiplier: bowCritMult,
            totalArrows,
            arrowsSpawned: 0,
            spawnInterval: interval,
            spawnTimer: 0.04,
            elapsed: 0,
            totalDuration,
          };
          spawnedProjectiles.push(createArrowRainProjectile(zone, zone.arrowsSpawned));
          zone.arrowsSpawned++;
          zone.spawnTimer = interval;
          state.rainZones.push(zone);
        } else {
          // C — Flecha Perfurante
          const cSpec = COMBAT_BALANCE.bowSpecials.c;
          const arrowSpeed = cSpec.arrowSpeed * scaled.speedScale;
          const vel = buildBowSpecialDirection(
            shooterOrigin,
            state.swingYaw,
            state.aimTarget3D,
            state.aimRayDir,
            arrowSpeed,
            cSpec.arrowGravity,
          );
          const extraPierce = state.releaseChargeRatio >= 0.88 ? 2 : 0;
          spawnedProjectiles.push({
            owner: 'player',
            kind: 'arrow',
            behavior: 'piercing',
            origin: shooterOrigin,
            velocity: vel,
            gravity: cSpec.arrowGravity,
            radius: cSpec.projectileRadius * (state.releaseChargeRatio >= 0.9 ? 1.18 : 1.0),
            maxRange: cSpec.maxRange * scaled.rangeScale,
            pierceCount: cSpec.pierceCount + extraPierce,
            damage: {
              baseDamage: Math.round(cSpec.damage * scaled.damageScale),
              attackMultiplier: 1.0,
              attackKind: 'special',
              critChance: bowCritChance + 0.06 + (state.releaseChargeRatio >= 0.9 ? 0.08 : 0),
              critMultiplier: bowCritMult,
              poiseDamage: cSpec.poiseDamage * lerp(0.9, 1.35, state.releaseChargeRatio),
              knockback: cSpec.knockback * lerp(0.9, 1.25, state.releaseChargeRatio),
            },
          });
        }
      }
    }
  }

  if (state.phase === 'active') {
    if (timing.weaponSet === 'sword' || timing.weaponSet === 'unarmed') {
      events.canCheckMeleeHit = true;
    }
    if (state.phaseElapsed >= timing.activeDuration) {
      state.phase = 'recovery';
      state.phaseElapsed -= timing.activeDuration;
    }
  }

  if (state.phase === 'recovery') {
    if (state.phaseElapsed >= timing.recovery) {
      state.isExecuting = false;
      state.isCharging = false;
      state.activeKey = null;
      state.activeUnarmedSpec = null;
      state.phase = 'idle';
      state.phaseElapsed = 0;
      state.chargeElapsed = 0;
      state.chargeRatio = 0;
      state.isFullCharge = false;
      state.wasReleasedFromCharge = false;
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
