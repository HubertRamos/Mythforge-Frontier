import { ArenaBounds, InteractableDef, ObstacleShape, TerrainZone, Vec2 } from '../core/types';

export const ARENA_BOUNDS: ArenaBounds = {
  radius: 62,
};

export const PLAYER_SPAWN: Vec2 = { x: 0, z: 8.5 };
export const PLAYER_INITIAL_YAW = Math.PI; // Facing north (-Z) toward the courtyard & sentinel
export const PLAYER_RADIUS = 0.55;

export const ENEMY_SPAWN: Vec2 = { x: 0, z: -3.5 };
export const ENEMY_RADIUS = 0.72;

export interface ArenaZoneDescriptor {
  id: string;
  code: 'CENTER' | 'AREA_A' | 'AREA_B' | 'AREA_C' | 'AREA_D' | 'AREA_E' | 'AREA_F' | 'AREA_G';
  name: string;
  subtitle: string;
  centerX: number;
  centerZ: number;
  radius: number;
  accentHex: number;
}

export interface PracticeTargetDef {
  id: string;
  kind: 'combat_dummy' | 'archery_target';
  name: string;
  x: number;
  z: number;
  elevationOffset?: number;
  yaw: number;
  radius: number;
  height: number;
  maxHp: number;
}

export const ARENA_TEST_ZONES: readonly ArenaZoneDescriptor[] = [
  {
    id: 'courtyard',
    code: 'CENTER',
    name: 'Pátio da Sentinela',
    subtitle: 'Arena Central',
    centerX: 0,
    centerZ: 0,
    radius: 19,
    accentHex: 0x38bdf8,
  },
  {
    id: 'area-a-combat',
    code: 'AREA_A',
    name: 'Área A — Combate',
    subtitle: 'Bonecos de Treino e Área de Impacto',
    centerX: 36,
    centerZ: -4,
    radius: 15,
    accentHex: 0xef4444,
  },
  {
    id: 'area-b-archery',
    code: 'AREA_B',
    name: 'Área B — Arquearia',
    subtitle: 'Alvos em Múltiplas Distâncias e Elevação',
    centerX: 0,
    centerZ: -39,
    radius: 16,
    accentHex: 0xf59e0b,
  },
  {
    id: 'area-c-building',
    code: 'AREA_C',
    name: 'Área C — Construção',
    subtitle: 'Plataforma Plana e Terraço Modular',
    centerX: -36,
    centerZ: 6,
    radius: 16,
    accentHex: 0xd4a373,
  },
  {
    id: 'area-d-mobility',
    code: 'AREA_D',
    name: 'Área D — Mobilidade',
    subtitle: 'Plataformas, Saltos e Dash Aéreo',
    centerX: 30,
    centerZ: 27,
    radius: 15,
    accentHex: 0x22c55e,
  },
  {
    id: 'area-e-terrain',
    code: 'AREA_E',
    name: 'Área E — Terreno e Colisões',
    subtitle: 'Aclives, Corredor Estreito e Rochas',
    centerX: -31,
    centerZ: -31,
    radius: 15,
    accentHex: 0xa855f7,
  },
  {
    id: 'area-f-expansion',
    code: 'AREA_F',
    name: 'Área F — Vila Demonstrativa',
    subtitle: 'Casas Modulares: Simples, Intermediária e Sofisticada',
    centerX: -5,
    centerZ: 41,
    radius: 26,
    accentHex: 0x14b8a6,
  },
  {
    id: 'area-g-citadel',
    code: 'AREA_G',
    name: 'Cidadela Real e Praça Comercial',
    subtitle: 'Castelo Modular Completo e Centro Comercial Integrado',
    centerX: 29,
    centerZ: -32,
    radius: 17,
    accentHex: 0xf4d799,
  },
];

export function resolveArenaZoneAt(x: number, z: number): ArenaZoneDescriptor {
  for (let i = 1; i < ARENA_TEST_ZONES.length; i++) {
    const zone = ARENA_TEST_ZONES[i];
    if (Math.hypot(x - zone.centerX, z - zone.centerZ) <= zone.radius) {
      return zone;
    }
  }
  if (Math.hypot(x, z) <= ARENA_TEST_ZONES[0].radius) {
    return ARENA_TEST_ZONES[0];
  }
  let best = ARENA_TEST_ZONES[0];
  let bestDist = Infinity;
  for (let i = 0; i < ARENA_TEST_ZONES.length; i++) {
    const zDef = ARENA_TEST_ZONES[i];
    const d = Math.hypot(x - zDef.centerX, z - zDef.centerZ) - zDef.radius;
    if (d < bestDist) {
      bestDist = d;
      best = zDef;
    }
  }
  return best;
}

export const TERRAIN_ZONES: readonly TerrainZone[] = [
  // Central Courtyard (preserved identically)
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

  // Área A (East): Broad Combat Training Terrace
  {
    id: 'area-a-combat-pad',
    x: 36,
    z: -4,
    halfWidth: 11.5,
    halfDepth: 11.5,
    elevation: 0.35,
    rampEdge: 'west',
    rampLength: 3.8,
  },

  // Área B (North): Archery Firing Platform & Elevated Target Ledge
  {
    id: 'area-b-firing-pad',
    x: 0,
    z: -25.5,
    halfWidth: 7.5,
    halfDepth: 3.6,
    elevation: 0.45,
    rampEdge: 'south',
    rampLength: 2.6,
  },
  {
    id: 'area-b-high-targets',
    x: 0,
    z: -50.5,
    halfWidth: 9.5,
    halfDepth: 4.5,
    elevation: 1.65,
    rampEdge: 'south',
    rampLength: 3.4,
  },

  // Área C (West): Flat Modular Building Pad + Stepped Adjacent Pad
  {
    id: 'area-c-build-flat',
    x: -36,
    z: 6,
    halfWidth: 12.5,
    halfDepth: 12.5,
    elevation: 0.08,
    rampEdge: 'east',
    rampLength: 2.4,
  },
  {
    id: 'area-c-build-step',
    x: -44,
    z: -11,
    halfWidth: 6.5,
    halfDepth: 5.0,
    elevation: 1.25,
    rampEdge: 'south',
    rampLength: 3.5,
  },

  // Área D (South-East): Stepped Mobility / Jump / Air-Dash Course
  {
    id: 'area-d-pad-1',
    x: 23.5,
    z: 22.5,
    halfWidth: 3.0,
    halfDepth: 3.0,
    elevation: 0.9,
    rampEdge: 'west',
    rampLength: 2.8,
  },
  {
    id: 'area-d-pad-2',
    x: 30.5,
    z: 26.5,
    halfWidth: 2.8,
    halfDepth: 2.8,
    elevation: 1.85,
  },
  {
    id: 'area-d-pad-3',
    x: 38.0,
    z: 31.0,
    halfWidth: 3.2,
    halfDepth: 3.2,
    elevation: 2.65,
  },

  // Área E (North-West): Sloped Ridge & Sunken Pit
  {
    id: 'area-e-ridge',
    x: -34.5,
    z: -33.5,
    halfWidth: 5.5,
    halfDepth: 6.0,
    elevation: 1.85,
    rampEdge: 'east',
    rampLength: 4.8,
  },
  {
    id: 'area-e-pit',
    x: -23.0,
    z: -25.5,
    halfWidth: 4.0,
    halfDepth: 4.0,
    elevation: -0.7,
    rampEdge: 'south',
    rampLength: 3.0,
  },
];

export const ARENA_OBSTACLES: readonly ObstacleShape[] = [
  // Flanking courtyard pillars (preserved identically)
  { id: 'pillar-nw', kind: 'circle', x: -4.2, z: -1.5, radius: 0.85, height: 3.4, label: 'Ruined Pillar' },
  { id: 'pillar-ne', kind: 'circle', x: 4.4, z: -1.5, radius: 0.85, height: 3.6, label: 'Ruined Pillar' },
  { id: 'pillar-sw', kind: 'circle', x: -5.4, z: 5.4, radius: 0.85, height: 2.9, label: 'Mossy Column' },
  { id: 'pillar-se', kind: 'circle', x: 5.4, z: 5.2, radius: 0.85, height: 3.1, label: 'Mossy Column' },

  // Carved stone monolith / wall segments (preserved identically)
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

  // Natural boulders (preserved identically)
  { id: 'boulder-1', kind: 'circle', x: 9.8, z: -7.8, radius: 1.25, height: 1.7, label: 'Granite Boulder' },
  { id: 'boulder-2', kind: 'circle', x: -12.0, z: -5.2, radius: 1.15, height: 1.5, label: 'Mossy Boulder' },
  { id: 'boulder-3', kind: 'circle', x: 7.5, z: 9.2, radius: 1.05, height: 1.4, label: 'Granite Outcrop' },

  // Interactive Waystone plinth collider (preserved identically)
  { id: 'waystone-plinth', kind: 'circle', x: -4.2, z: 9.2, radius: 0.9, height: 2.2, label: 'Runic Waystone' },

  // Área A (Combate) flanking training arena pillars
  { id: 'area-a-pillar-n', kind: 'circle', x: 31.5, z: -12.5, radius: 0.95, height: 3.2, label: 'Pilar de Treino' },
  { id: 'area-a-pillar-s', kind: 'circle', x: 31.5, z: 4.5, radius: 0.95, height: 3.2, label: 'Pilar de Treino' },

  // Área B (Arquearia) low firing cover blocks (open center lane for arrows!)
  {
    id: 'area-b-cover-l',
    kind: 'box',
    x: -4.8,
    z: -24.5,
    halfWidth: 1.4,
    halfDepth: 0.5,
    height: 1.35,
    label: 'Barricada de Tiro',
  },
  {
    id: 'area-b-cover-r',
    kind: 'box',
    x: 4.8,
    z: -24.5,
    halfWidth: 1.4,
    halfDepth: 0.5,
    height: 1.35,
    label: 'Barricada de Tiro',
  },

  // Área D (Mobilidade) low hurdle wall for jump tests
  {
    id: 'area-d-hurdle',
    kind: 'box',
    x: 24.5,
    z: 32.5,
    halfWidth: 3.0,
    halfDepth: 0.55,
    height: 1.1,
    label: 'Mureta de Salto',
  },

  // Área E (Terreno e Colisões) narrow stone corridor & angled boulders
  {
    id: 'area-e-corridor-l',
    kind: 'box',
    x: -24.8,
    z: -36.5,
    halfWidth: 0.75,
    halfDepth: 4.2,
    height: 2.8,
    label: 'Muro do Corredor',
  },
  {
    id: 'area-e-corridor-r',
    kind: 'box',
    x: -20.8,
    z: -36.5,
    halfWidth: 0.75,
    halfDepth: 4.2,
    height: 2.8,
    label: 'Muro do Corredor',
  },
  { id: 'area-e-boulder-1', kind: 'circle', x: -39.5, z: -24.5, radius: 1.45, height: 2.1, label: 'Granite Boulder' },
  { id: 'area-e-boulder-2', kind: 'circle', x: -33.5, z: -22.5, radius: 1.1, height: 1.6, label: 'Mossy Boulder' },
];

export const PRACTICE_TARGETS: readonly PracticeTargetDef[] = [
  // Área A — Combate: 3 dummies arranged to test single-target, cleave (X), thrust (Z), and rupture wave (C)
  {
    id: 'dummy-combat-front',
    kind: 'combat_dummy',
    name: 'Boneco de Treino Frontal',
    x: 37.5,
    z: -4.0,
    yaw: -Math.PI / 2,
    radius: 0.65,
    height: 2.0,
    maxHp: 180,
  },
  {
    id: 'dummy-combat-left',
    kind: 'combat_dummy',
    name: 'Boneco de Treino Norte',
    x: 39.2,
    z: -6.4,
    yaw: -Math.PI / 2,
    radius: 0.65,
    height: 2.0,
    maxHp: 180,
  },
  {
    id: 'dummy-combat-right',
    kind: 'combat_dummy',
    name: 'Boneco de Treino Sul',
    x: 39.2,
    z: -1.6,
    yaw: -Math.PI / 2,
    radius: 0.65,
    height: 2.0,
    maxHp: 180,
  },

  // Área B — Arquearia: multi-distance & multi-elevation archery targets
  {
    id: 'archery-target-near',
    kind: 'archery_target',
    name: 'Alvo Curta Distância',
    x: -2.8,
    z: -34.5,
    yaw: 0,
    radius: 0.68,
    height: 2.1,
    maxHp: 120,
  },
  {
    id: 'archery-target-mid',
    kind: 'archery_target',
    name: 'Alvo Média Distância',
    x: 2.6,
    z: -41.5,
    yaw: 0,
    radius: 0.68,
    height: 2.1,
    maxHp: 120,
  },
  {
    id: 'archery-target-far',
    kind: 'archery_target',
    name: 'Alvo Longa Distância',
    x: 0.0,
    z: -49.5,
    yaw: 0,
    radius: 0.72,
    height: 2.2,
    maxHp: 160,
  },
  {
    id: 'archery-target-high-l',
    kind: 'archery_target',
    name: 'Alvo Elevado Oeste',
    x: -5.8,
    z: -50.5,
    yaw: 0,
    radius: 0.72,
    height: 2.2,
    maxHp: 160,
  },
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
