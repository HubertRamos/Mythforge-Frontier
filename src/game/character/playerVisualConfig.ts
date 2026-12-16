import { MfsVec3 } from '../assets/assetTypes';
import { CharacterState } from '../core/types';

export type PlayerModelLoaderKind = 'mfs_character' | 'procedural_fallback';

export type PlayerArmBindPoseMode = 't_pose_to_down' | 'natural_down';

export interface PlayerColliderAlignmentSpec {
  /** Radius in meters used by the gameplay character physics capsule/cylinder. */
  arenaRadiusMeters: number;
  worldRadiusMeters: number;
  /** Standing height of the gameplay collider in meters. */
  standingHeightMeters: number;
  /** Collisions remain bound to the player gameplay capsule/cylinder, never per-voxel meshes. */
  collisionMode: 'player_collider_only';
}

export interface PlayerVisualModelConfig {
  /** Registry ID inside EXTERNAL_ASSET_REGISTRY. */
  assetId: string;
  /** Human-readable visual profile name. */
  displayName: string;
  /** Canonical runtime asset path served from public/. */
  modelPath: string;
  /** Loader pipeline used to decode and assemble the playable rig. */
  loaderKind: PlayerModelLoaderKind;
  /** Target real-world standing height of the playable character in meters. */
  targetHeightMeters: number;
  /** Effective voxel size in meters derived from targetHeightMeters / heightVoxels (0.07m for 27v = 1.89m). */
  voxelSizeMeters: number;
  /** Scale multiplier relative to native .mfs studio scale (0.008m/voxel -> 8.75x = 0.07m/voxel). */
  referenceScale: number;
  /** Initial Euler orientation correction in degrees (model already faces +Z in local space). */
  orientationDeg: MfsVec3;
  /** Root origin convention: feet soles flush on y = 0.000m, centered on X/Z. */
  originMode: 'bottom-center';
  /** How source T-pose arms are mapped into CharacterRig's downward rest bind pose without altering the .mfs file. */
  armBindPoseMode: PlayerArmBindPoseMode;
  /** Skeleton profile identifier for MFS v1.4.0 humanoid metadata. */
  skeletonProfile: string;
  /** Mapping between CharacterRig bone slots and MFS jointComponentId sets (preserving CharacterRig's -X=L / +X=R convention). */
  componentMapping: {
    pelvis: readonly string[];
    torso: readonly string[];
    head: readonly string[];
    upperArmLeft: readonly string[];
    forearmLeft: readonly string[];
    upperArmRight: readonly string[];
    forearmRight: readonly string[];
    upperLegLeft: readonly string[];
    lowerLegLeft: readonly string[];
    footLeft: readonly string[];
    upperLegRight: readonly string[];
    lowerLegRight: readonly string[];
    footRight: readonly string[];
  };
  /** Mapping between MFS anchor IDs and gameplay attachment sockets. */
  anchorMapping: {
    mainHandRight: string;
    offHandLeft: string;
    backMount: string;
  };
  /** Gameplay animation states supported by this visual profile via AnimationController & WorldCharacterVisuals. */
  supportedAnimations: readonly CharacterState[];
  /** Authoritative gameplay collider alignment (preserved unchanged from existing gameplay systems). */
  collider: PlayerColliderAlignmentSpec;
}

/**
 * Single centralized visual configuration for the official playable character.
 * Future playable models can replace `teste-modelo.mfs` by updating this config
 * without modifying movement, camera, combat, inventory, or physics code.
 */
export const ACTIVE_PLAYER_VISUAL_CONFIG: PlayerVisualModelConfig = {
  assetId: 'player_player_modelo',
  displayName: 'Novo Humanoide (player_modelo.mfs)',
  modelPath: '/assets/models/characters/player/base/body/player_modelo.mfs',
  loaderKind: 'mfs_character',
  targetHeightMeters: 1.89,
  voxelSizeMeters: 0.0675,
  referenceScale: 8.4375,
  orientationDeg: { x: 0, y: 0, z: 0 },
  originMode: 'bottom-center',
  armBindPoseMode: 't_pose_to_down',
  skeletonProfile: 'mythforge_humanoid_biped_v1',
  // CharacterRig places L limbs at -X (bow/shield) and R limbs at +X (sword/tools),
  // matching AnimationController and WorkbenchRenderer IK.
  // In player_modelo.mfs (facing +Z, bilaterally symmetric), -X components are labeled
  // `hum_right_*` and +X components are labeled `hum_left_*`, so mapping by local side
  // keeps exact visual symmetry and 100% compatibility with all existing rig systems.
  componentMapping: {
    pelvis: ['hum_pelvis'],
    torso: ['hum_chest', 'hum_spine'],
    head: ['hum_neck', 'hum_head'],
    upperArmLeft: ['hum_right_shoulder', 'hum_right_upper_arm'],
    forearmLeft: ['hum_right_forearm', 'hum_right_hand'],
    upperArmRight: ['hum_left_shoulder', 'hum_left_upper_arm'],
    forearmRight: ['hum_left_forearm', 'hum_left_hand'],
    upperLegLeft: ['hum_right_upper_leg'],
    lowerLegLeft: ['hum_right_lower_leg'],
    footLeft: ['hum_right_foot'],
    upperLegRight: ['hum_left_upper_leg'],
    lowerLegRight: ['hum_left_lower_leg'],
    footRight: ['hum_left_foot'],
  },
  anchorMapping: {
    mainHandRight: 'anchor_hand_left',
    offHandLeft: 'anchor_hand_right',
    backMount: 'anchor_back_mount',
  },
  supportedAnimations: [
    'idle',
    'walk',
    'run',
    'jump',
    'fall',
    'land',
    'attack1',
    'attack2',
    'attack3',
    'attack4',
    'attack5',
    'airAttack',
    'counterAttack',
    'defend',
    'dodge',
    'airDodge',
    'dashRecover',
    'bowDraw',
    'bowRelease',
    'specialZ',
    'specialX',
    'specialC',
    'toolWork',
    'swimIdle',
    'swim',
    'diveIdle',
    'dive',
    'hurt',
    'death',
  ],
  collider: {
    arenaRadiusMeters: 0.55,
    worldRadiusMeters: 0.42,
    standingHeightMeters: 1.85,
    collisionMode: 'player_collider_only',
  },
};
