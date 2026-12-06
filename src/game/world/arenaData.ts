import { ArenaBounds, InteractableDef, ObstacleShape, TerrainZone, Vec2 } from '../core/types';

export const ARENA_BOUNDS: ArenaBounds = {
  radius: 21.5,
};

export const PLAYER_SPAWN: Vec2 = { x: 0, z: 8.5 };
export const PLAYER_INITIAL_YAW = Math.PI; // Facing north (-Z) toward the courtyard & sentinel
export const PLAYER_RADIUS = 0.55;

export const ENEMY_SPAWN: Vec2 = { x: 0, z: -3.5 };
export const ENEMY_RADIUS = 0.72;

export const TERRAIN_ZONES: readonly TerrainZone[] = [
  // Raised North-West Stone Terrace with gentle south-facing ramp
  {
    id: 'nw-terrace',
    x: -7.5,
    z: -8.0,
    halfWidth: 5.5,
    halfDepth: 5.5,
    elevation: 0.75,
    rampEdge: 'south',
    rampLength: 3.2,
  },
  // Sunken Mossy Basin on East flank with west-facing ramp
  {
    id: 'east-basin',
    x: 9.5,
    z: 1.0,
    halfWidth: 4.5,
    halfDepth: 5.0,
    elevation: -0.35,
    rampEdge: 'west',
    rampLength: 2.8,
  },
];

export const ARENA_OBSTACLES: readonly ObstacleShape[] = [
  // Flanking courtyard pillars (wide open central combat lane >= 7m wide)
  { id: 'pillar-nw', kind: 'circle', x: -4.2, z: -1.5, radius: 0.85, height: 3.4, label: 'Ruined Pillar' },
  { id: 'pillar-ne', kind: 'circle', x: 4.4, z: -1.5, radius: 0.85, height: 3.6, label: 'Ruined Pillar' },
  { id: 'pillar-sw', kind: 'circle', x: -5.4, z: 5.4, radius: 0.85, height: 2.9, label: 'Mossy Column' },
  { id: 'pillar-se', kind: 'circle', x: 5.4, z: 5.2, radius: 0.85, height: 3.1, label: 'Mossy Column' },

  // Carved stone monolith / wall segments for navigation & line-breaking tests
  {
    id: 'wall-west',
    kind: 'box',
    x: -9.8,
    z: 2.2,
    halfWidth: 1.5,
    halfDepth: 0.75,
    height: 2.1,
    label: 'Ancient Parapet',
  },
  {
    id: 'wall-north',
    kind: 'box',
    x: 0.2,
    z: -13.5,
    halfWidth: 3.2,
    halfDepth: 0.85,
    height: 2.6,
    label: 'Sanctum Arch Base',
  },

  // Natural boulders
  { id: 'boulder-1', kind: 'circle', x: 9.8, z: -7.8, radius: 1.25, height: 1.7, label: 'Granite Boulder' },
  { id: 'boulder-2', kind: 'circle', x: -12.0, z: -5.2, radius: 1.15, height: 1.5, label: 'Mossy Boulder' },
  { id: 'boulder-3', kind: 'circle', x: 7.5, z: 9.2, radius: 1.05, height: 1.4, label: 'Granite Outcrop' },

  // Interactive Waystone plinth collider (positioned off-center south-west of spawn)
  { id: 'waystone-plinth', kind: 'circle', x: -4.2, z: 9.2, radius: 0.9, height: 2.2, label: 'Runic Waystone' },
];

export const ARENA_INTERACTABLES: readonly InteractableDef[] = [
  {
    id: 'waystone-shrine',
    kind: 'waystone',
    name: 'Runic Waystone',
    x: -4.2,
    z: 9.2,
    radius: 1.25,
    interactRange: 2.9,
  },
];
