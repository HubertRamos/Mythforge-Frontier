export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type CharacterState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'land'
  | 'defend'
  | 'dodge'
  | 'airDodge'
  | 'dashRecover'
  | 'attack1'
  | 'attack2'
  | 'attack3'
  | 'specialZ'
  | 'specialX'
  | 'specialC'
  | 'hurt'
  | 'death';

export type EnemyState =
  | 'idle'
  | 'chase'
  | 'strafe'
  | 'retreat'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'hurt'
  | 'death';

export type EnemyAttackType = 'quick' | 'heavy';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ObstacleShape =
  | {
      id: string;
      kind: 'circle';
      x: number;
      z: number;
      radius: number;
      height: number;
      label: string;
    }
  | {
      id: string;
      kind: 'box';
      x: number;
      z: number;
      halfWidth: number;
      halfDepth: number;
      height: number;
      label: string;
    };

export interface TerrainZone {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  elevation: number;
  rampEdge?: 'north' | 'south' | 'east' | 'west';
  rampLength?: number;
}

export interface InteractableDef {
  id: string;
  kind: 'waystone';
  name: string;
  x: number;
  z: number;
  radius: number;
  interactRange: number;
}

export interface ArenaBounds {
  radius: number;
}

export interface DodgeConfig {
  duration: number;
  activeEnd: number;
  cooldown: number;
  speed: number;
  distanceScale: number;
  invulnStart: number;
  invulnEnd: number;
}

export interface AirDodgeConfig {
  duration: number;
  activeEnd: number;
  speed: number;
  distanceScale: number;
  exitGlideSpeed: number;
}

export interface JumpConfig {
  velocity: number;
  gravity: number;
  landDuration: number;
  airControlScale: number;
}

export type SwordHitboxShape = 'arc' | 'thrust';

export interface SwordComboStep {
  step: 1 | 2 | 3;
  name: string;
  stateName: 'attack1' | 'attack2' | 'attack3';
  shape: SwordHitboxShape;
  windup: number;
  activeDuration: number;
  recovery: number;
  comboWindow: number;
  range: number;
  halfArcRad: number;
  thrustHalfWidth: number;
  damage: number;
  knockback: number;
  lungeSpeed: number;
}

export interface CameraConfig {
  elevationDeg: number;
  azimuthDeg: number;
  fovDeg: number;
  defaultDistance: number;
  minDistance: number;
  maxDistance: number;
  followLambda: number;
  lookAheadFactor: number;
}

export type SpecialAttackKey = 'z' | 'x' | 'c';

export type WeaponIconId = 'ironbrand_sword';
export type AbilityIconId = 'lightning_slash' | 'devastating_cleave' | 'rupture_wave';

export interface HotbarSlotHudView {
  slotIndex: number;
  itemId: string | null;
  itemName: string | null;
  iconId: WeaponIconId | null;
}

export interface EquippedAbilityHudView {
  id: string;
  key: SpecialAttackKey;
  name: string;
  iconId: AbilityIconId;
  cooldownRemaining: number;
  maxCooldown: number;
  cooldownRatio: number; // 0 = ready, 1 = just used
  isReady: boolean;
  isActive: boolean;
}

export interface HUDStateSnapshot {
  phase: GamePhase;
  playerHp: number;
  playerMaxHp: number;
  playerLevel: number | null;
  hotbarSlots: readonly HotbarSlotHudView[];
  selectedHotbarIndex: number;
  equippedAbilities: readonly EquippedAbilityHudView[];
  isDefending: boolean;
  comboStep: 0 | 1 | 2 | 3;
  damageDealt: number;
  damageTaken: number;
  elapsedSeconds: number;
}
