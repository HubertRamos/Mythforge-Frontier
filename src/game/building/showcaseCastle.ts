import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_CONICAL_ROOF_HEIGHT,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_OCTAGON_ROOF_HEIGHT,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BUILDING_PYRAMID_ROOF_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from './buildingTypes';

export interface CastleShowcaseSummary {
  id: 'cidadela_real_castelo';
  title: string;
  tierLabel: string;
  description: string;
  centerX: number;
  centerZ: number;
  pieceCount: number;
  pieceBreakdown: { pieceId: BuildingPieceId; name: string; count: number }[];
}

const CELL = BUILDING_CELL_SIZE; // 3.0m
const HALF = CELL * 0.5; // 1.5m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const EF_H = BUILDING_ELEVATED_FOUNDATION_HEIGHT; // 1.30m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const CR_H = BUILDING_CONICAL_ROOF_HEIGHT; // 2.65m
const PR_H = BUILDING_PYRAMID_ROOF_HEIGHT; // 1.85m
const OCT_WALL_A = BUILDING_OCTAGON_WALL_APOTHEM;
const OCT_OUTER_A = BUILDING_OCTAGON_OUTER_APOTHEM;
const OCT_R_H = BUILDING_OCTAGON_ROOF_HEIGHT;

/**
 * Builds the monumental Royal Citadel ("Cidadela Real") north of the Commercial District
 * (x: 20..68, z: -61..-103), 100% assembled from standard-scale modular building pieces.
 *
 * Architectural Composition (~48m wide × 42m deep, 4-tier Crown Donjon):
 * - Monumental Forecourt Plaza (z = -62, -65) & Triple Ceremonial Gate Steps (x = 41, 44, 47)
 * - Double-Tower Barbican Gatehouse (z = -68) with Interactive Portcullis, Vaulted Passage & Guard Gallery
 * - South Curtain Wall-Walks + SW & SE Square Corner Towers + Flanking 3-Story Octagonal Bastions
 * - Wide Inner Courtyard (27m × 24m) with Central Fountain, Cloister Arcades & Processional Axis
 * - West Curtain Cloister + Mid-Curtain 3-Story Watchtower (29, -80) & Spiral Stair Towers
 * - East Curtain Cloister + 2-Story Interior Garrison Barracks & Smithy Wing (x = 56..59, z = -77..-83)
 * - NW & NE 3-Story Rear Bastions (x = 29, 59, z = -95) linked via Covered Skybridge Galleries to Keep
 * - Monumental Multi-Wing Keep & Great Hall (x = 38..50, z = -95..-101) with Vaulted Chapel Apse,
 *   Twin Grand Staircases, Courtyard Balcony Overlook & 4-Tier Crown Donjon
 */
export function buildArenaCastle(): {
  instances: BuildingInstance[];
  summary: CastleShowcaseSummary;
} {
  const items: BuildingInstance[] = [];
  let seq = 1;

  const add = (
    pieceId: BuildingPieceId,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    opts?: { tier?: BuildingMaterialTier; accent?: string },
  ) => {
    const def = BUILDING_PIECES[pieceId];
    items.push({
      id: `cidadela_real_p${seq++}`,
      pieceId,
      materialTier: opts?.tier ?? def.materialTier,
      culturalAccentHex: opts?.accent ?? '#3b6ea5',
      position: {
        x: Number(x.toFixed(4)),
        y: Number(y.toFixed(4)),
        z: Number(z.toFixed(4)),
      },
      yaw,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
      isOpen: isDoorPiece(pieceId) ? false : undefined,
      settlementId: 'cidadela_real_castelo',
    });
  };

  // Grid Columns: x = 29..59 in 3m steps (11 bays = 33m curtain span, centered at X = 44.0)
  const curtainXs = [29.0, 32.0, 35.0, 38.0, 41.0, 44.0, 47.0, 50.0, 53.0, 56.0, 59.0];
  const yardXs = [32.0, 35.0, 38.0, 41.0, 44.0, 47.0, 50.0, 53.0, 56.0];
  const yardZs = [-71.0, -74.0, -77.0, -80.0, -83.0, -86.0, -89.0, -92.0];
  const zGate = -68.0;
  const zKeepFront = -95.0;
  const zKeepCore = -98.0;
  const zChapel = -101.0;

  // Helpers for stacked square bastion towers (all tiers keep wall->wall continuity so 3-4 tiers stay > 0.13)
  const buildSquareTower = (
    tx: number,
    tz: number,
    tiers: 2 | 3,
    roofKind: 'roof_conical' | 'roof_pyramid',
    accent: string,
    options: {
      baseType?: 'foundation_bastion' | 'foundation_stone';
      spiralStair?: boolean;
      openSides?: ReadonlyArray<'N' | 'S' | 'E' | 'W'>;
      groundDoorSide?: 'N' | 'S' | 'E' | 'W';
      windowsOn?: ReadonlyArray<'N' | 'S' | 'E' | 'W'>;
    } = {},
  ) => {
    const baseType = options.baseType ?? 'foundation_bastion';
    const baseH = baseType === 'foundation_bastion' ? EF_H : F_H;
    const open = new Set(options.openSides ?? []);
    const winSides = new Set(options.windowsOn ?? ['S', 'N']);

    add(baseType, tx, 0, tz, 0, { tier: 'stone' });
    if (options.spiralStair) {
      add('stair_spiral', tx, baseH, tz, 0, { tier: 'stone' });
    }

    const placeFace = (
      side: 'N' | 'S' | 'E' | 'W',
      wy: number,
      tierIdx: number,
    ) => {
      const fx = side === 'W' ? tx - HALF : side === 'E' ? tx + HALF : tx;
      const fz = side === 'N' ? tz - HALF : side === 'S' ? tz + HALF : tz;
      const fyaw =
        side === 'S'
          ? 0
          : side === 'N'
            ? Math.PI
            : side === 'W'
              ? Math.PI * 0.5
              : -Math.PI * 0.5;

      if (tierIdx === 0 && options.groundDoorSide === side) {
        add('doorframe', fx, wy, fz, fyaw, { tier: 'stone' });
        add('door_iron_fortified', fx, wy, fz, fyaw, { tier: 'metal' });
      } else if (open.has(side)) {
        add('arch_pointed_gothic', fx, wy, fz, fyaw, { tier: 'stone' });
      } else if (winSides.has(side)) {
        add('window_wall', fx, wy, fz, fyaw, { tier: 'stone' });
        add('window_lancet', fx, wy + 0.72, fz, fyaw, { tier: 'stone' });
      } else {
        add('wall_stone', fx, wy, fz, fyaw, { tier: 'stone' });
      }
    };

    let curY = baseH;
    for (let t = 0; t < tiers; t++) {
      placeFace('S', curY, t);
      placeFace('N', curY, t);
      placeFace('W', curY, t);
      placeFace('E', curY, t);
      add('floor_stone', tx, curY + H, tz, 0, { tier: 'stone' });
      curY += H + FL_H;
    }

    add(roofKind, tx, curY, tz, 0, { tier: 'stone', accent });
    const spireOffset = roofKind === 'roof_conical' ? CR_H : PR_H;
    add('roof_spire', tx, curY + spireOffset, tz, 0, { tier: 'metal' });
  };

  // ---------------------------------------------------------------------------
  // 1. FORECOURT PLAZA & CEREMONIAL APPROACH STEPS (z = -62, -65)
  // ---------------------------------------------------------------------------
  for (const x of [38.0, 41.0, 44.0, 47.0, 50.0]) {
    add('foundation_plaza', x, 0, -62.0, 0, { tier: 'stone' });
    add('foundation_plaza', x, 0, -65.0, 0, { tier: 'stone' });
  }
  for (const sx of [41.0, 44.0, 47.0]) {
    add('stair_stone', sx, 0, -65.75, 0, { tier: 'stone' });
  }
  add('brazier_standing', 39.2, 0.28, -64.8, 0, { tier: 'metal' });
  add('brazier_standing', 48.8, 0.28, -64.8, 0, { tier: 'metal' });
  add('lantern_post', 39.2, 0.28, -61.8, 0, { tier: 'metal' });
  add('lantern_post', 48.8, 0.28, -61.8, 0, { tier: 'metal' });

  // ---------------------------------------------------------------------------
  // 2. MONUMENTAL DOUBLE-TOWER BARBICAN GATEHOUSE & SOUTH CURTAIN (z = -68)
  // ---------------------------------------------------------------------------
  // Central Portcullis Gate Passage (x = 44.0, z = -68.0) -> FIRST gate_portcullis
  add('foundation_stone', 44.0, 0, zGate, 0, { tier: 'stone' });
  add('doorframe_double', 44.0, F_H, zGate + HALF, 0, { tier: 'stone' });
  add('gate_portcullis', 44.0, F_H, zGate + HALF, 0, { tier: 'metal' });
  add('arch_pointed_gothic', 44.0, F_H, zGate - HALF, Math.PI, { tier: 'stone' });
  add('floor_grate', 44.0, F_H + H, zGate, 0, { tier: 'metal' });

  // Second-story Gatehouse Guard Gallery Bridge above portcullis (x = 44.0, z = -68.0)
  const gateY2 = F_H + H + FL_H; // 3.47m
  add('window_wall_wide', 44.0, gateY2, zGate + HALF, 0, { tier: 'stone' });
  add('window_rose', 44.0, gateY2 + 0.65, zGate + HALF, 0, { tier: 'stone' });
  add('window_wall', 44.0, gateY2, zGate - HALF, Math.PI, { tier: 'stone' });
  add('window_lancet', 44.0, gateY2 + 0.72, zGate - HALF, Math.PI, { tier: 'stone' });
  add('floor_stone', 44.0, gateY2 + H, zGate, 0, { tier: 'stone' });
  add('parapet_crenellated', 44.0, gateY2 + H + FL_H, zGate + HALF, 0, { tier: 'stone' });
  add('parapet_crenellated', 44.0, gateY2 + H + FL_H, zGate - HALF, Math.PI, { tier: 'stone' });
  add('banner_standard', 44.0, gateY2 + 1.55, zGate + HALF + 0.14, 0, {
    tier: 'wood',
    accent: '#1d4ed8',
  });

  // Twin Flanking 3-Story Gatehouse Bastion Towers (x = 41.0 & x = 47.0, z = -68.0)
  for (const tx of [41.0, 47.0]) {
    buildSquareTower(tx, zGate, 3, 'roof_conical', '#2563eb', {
      spiralStair: true,
      windowsOn: ['S', 'N', tx < 44 ? 'W' : 'E'],
    });
    add('buttress', tx, EF_H, zGate + HALF, 0, { tier: 'stone' });
    add('banner_standard', tx, EF_H + 1.55, zGate + HALF + 0.14, 0, {
      tier: 'wood',
      accent: '#b91c1c',
    });
  }

  // South Curtain Rampart Galleries (x = 32, 35, 38 and 50, 53, 56, z = -68.0)
  for (const sx of [32.0, 35.0, 38.0, 50.0, 53.0, 56.0]) {
    add('foundation_stone', sx, 0, zGate, 0, { tier: 'stone' });
    if (sx === 35.0 || sx === 53.0) {
      add('window_wall', sx, F_H, zGate + HALF, 0, { tier: 'stone' });
      add('window_lancet', sx, F_H + 0.72, zGate + HALF, 0, { tier: 'stone' });
      add('buttress', sx, F_H, zGate + HALF, 0, { tier: 'stone' });
    } else {
      add('wall_battlement', sx, F_H, zGate + HALF, 0, { tier: 'stone' });
      add('gargoyle_corbel', sx, F_H + 1.55, zGate + HALF + 0.28, 0, { tier: 'stone' });
    }
    add('arch_pointed_gothic', sx, F_H, zGate - HALF, Math.PI, { tier: 'stone' });
    add('floor_stone', sx, F_H + H, zGate, 0, { tier: 'stone' });
    add('parapet_crenellated', sx, F_H + H + FL_H, zGate + HALF, 0, { tier: 'stone' });
    add('parapet_crenellated', sx, F_H + H + FL_H, zGate - HALF, Math.PI, { tier: 'stone' });
  }

  // SW & SE Square Corner Towers (x = 29.0 & x = 59.0, z = -68.0)
  for (const [cx, isWest] of [
    [29.0, true],
    [59.0, false],
  ] as const) {
    buildSquareTower(cx, zGate, 2, 'roof_pyramid', '#1e3a8a', {
      spiralStair: true,
      windowsOn: ['S', isWest ? 'W' : 'E'],
    });
    add('brazier_standing', cx, EF_H + H + FL_H, zGate + HALF - 0.35, 0, { tier: 'metal' });
  }

  // Flanking Grand 3-Story 8-Wall Octagonal Bastion Towers (x = 23.8787 West, x = 64.1213 East, z = -68.0)
  for (const octX of [
    Number((27.5 - OCT_WALL_A).toFixed(4)),
    Number((60.5 + OCT_WALL_A).toFixed(4)),
  ]) {
    add('foundation_octagonal', octX, 0, zGate, 0, { tier: 'stone' });
    add('stair_spiral', octX, F_H, zGate, 0, { tier: 'stone' });

    const y2 = F_H + H + FL_H;
    const y3 = y2 + H + FL_H;
    for (let k = 0; k < 8; k++) {
      const theta = k * (Math.PI / 4);
      const wx = octX + OCT_WALL_A * Math.sin(theta);
      const wz = zGate - OCT_WALL_A * Math.cos(theta);
      const wyaw = -theta;

      // Tier 1 (with South iron door at k=4)
      if (k === 4) {
        add('doorframe', wx, F_H, wz, wyaw, { tier: 'stone' });
        add('door_iron_fortified', wx, F_H, wz, wyaw, { tier: 'metal' });
      } else if (k % 2 === 0) {
        add('wall_arch_window', wx, F_H, wz, wyaw, { tier: 'stone' });
        add('window_shuttered', wx, F_H + 0.9, wz, wyaw, { tier: 'wood' });
      } else {
        add('wall_stone', wx, F_H, wz, wyaw, { tier: 'stone' });
      }

      // Tier 2
      if (k % 2 === 0) {
        add('window_wall', wx, y2, wz, wyaw, { tier: 'stone' });
        add('window_lancet', wx, y2 + 0.72, wz, wyaw, { tier: 'stone' });
      } else {
        add('wall_stone', wx, y2, wz, wyaw, { tier: 'stone' });
      }

      // Tier 3
      if (k % 2 === 0) {
        add('window_wall', wx, y3, wz, wyaw, { tier: 'stone' });
        add('window_lancet', wx, y3 + 0.72, wz, wyaw, { tier: 'stone' });
      } else {
        add('wall_stone', wx, y3, wz, wyaw, { tier: 'stone' });
      }
    }

    add('floor_octagonal', octX, F_H + H, zGate, 0, { tier: 'stone' });
    add('floor_octagonal', octX, y2 + H, zGate, 0, { tier: 'stone' });
    add('floor_octagonal', octX, y3 + H, zGate, 0, { tier: 'stone' });
    const octRoofY = y3 + H + FL_H;
    add('roof_octagonal', octX, octRoofY, zGate, 0, { tier: 'stone', accent: '#1e3a8a' });
    add('roof_spire', octX, octRoofY + OCT_R_H, zGate, 0, { tier: 'metal' });
  }

  // ---------------------------------------------------------------------------
  // 3. WIDE INNER COURTYARD (27m × 24m: x = 32..56, z = -71..-92) + FOUNTAIN SQUARE
  // ---------------------------------------------------------------------------
  for (const x of yardXs) {
    for (const z of yardZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  // Royal Courtyard Central Fountain & Ceremonial Lantern Promenade
  add('fountain_basin', 44.0, F_H, -80.0, 0, { tier: 'stone' });
  for (const lz of [-72.5, -77.0, -83.0, -89.0]) {
    add('lantern_post', 40.5, F_H, lz, 0, { tier: 'metal' });
    add('lantern_post', 47.5, F_H, lz, 0, { tier: 'metal' });
  }
  add('banner_standard', 39.8, F_H, -91.5, 0, { tier: 'wood', accent: '#1d4ed8' });
  add('banner_standard', 48.2, F_H, -91.5, 0, { tier: 'wood', accent: '#1d4ed8' });
  add('brazier_standing', 38.2, F_H, -79.0, 0, { tier: 'metal' });
  add('brazier_standing', 49.8, F_H, -81.0, 0, { tier: 'metal' });

  // ---------------------------------------------------------------------------
  // 4. WEST CURTAIN WALL-WALK, CLOISTER & MID-CURTAIN WATCHTOWER (x = 29, z = -71..-92)
  // ---------------------------------------------------------------------------
  for (const z of yardZs) {
    if (z === -80.0) {
      // Mid-Curtain 3-Story Watchtower (x = 29.0, z = -80.0)
      buildSquareTower(29.0, z, 3, 'roof_pyramid', '#1e3a8a', {
        spiralStair: true,
        groundDoorSide: 'E',
        windowsOn: ['W', 'N', 'S'],
      });
      add('buttress', 27.5, EF_H, z, Math.PI * 0.5, { tier: 'stone' });
      continue;
    }

    add('foundation_stone', 29.0, 0, z, 0, { tier: 'stone' });
    add('wall_battlement', 27.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
    if (z === -74.0 || z === -86.0) {
      add('buttress', 27.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
    }
    if (z === -77.0 || z === -83.0 || z === -89.0) {
      add('gargoyle_corbel', 27.22, F_H + 1.55, z, Math.PI * 0.5, { tier: 'stone' });
    }
    add('arch_pointed_gothic', 30.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });

    if (z === -74.0 || z === -89.0) {
      add('stair_spiral', 29.0, F_H, z, 0, { tier: 'stone' });
      add('floor_stone', 29.0, F_H + H, z, 0, { tier: 'stone' });
    } else {
      add('bridge_span', 29.0, F_H + H, z, 0, { tier: 'stone' });
    }
    add('parapet_crenellated', 27.5, F_H + H + FL_H, z, Math.PI * 0.5, { tier: 'stone' });
    add('parapet_crenellated', 30.5, F_H + H + FL_H, z, -Math.PI * 0.5, { tier: 'stone' });
  }

  // ---------------------------------------------------------------------------
  // 5. EAST CURTAIN WALL-WALK + 2-STORY GARRISON BARRACKS & ARMORY WING (x = 56, 59)
  // ---------------------------------------------------------------------------
  for (const z of yardZs) {
    add('foundation_stone', 59.0, 0, z, 0, { tier: 'stone' });
    add('wall_battlement', 60.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
    if (z === -74.0 || z === -80.0 || z === -86.0) {
      add('buttress', 60.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
    }
    if (z === -77.0 || z === -83.0 || z === -89.0) {
      add('gargoyle_corbel', 60.78, F_H + 1.55, z, -Math.PI * 0.5, { tier: 'stone' });
    }

    if (z === -74.0 || z === -89.0) {
      add('stair_spiral', 59.0, F_H, z, 0, { tier: 'stone' });
      add('floor_stone', 59.0, F_H + H, z, 0, { tier: 'stone' });
    } else {
      add('bridge_span', 59.0, F_H + H, z, 0, { tier: 'stone' });
    }
    add('parapet_crenellated', 60.5, F_H + H + FL_H, z, -Math.PI * 0.5, { tier: 'stone' });

    if (z >= -83.0 && z <= -77.0) {
      // Interior 2-Story Garrison Barracks Wing sits cleanly against East Curtain (x = 56.0, z = -77..-83)
      add('foundation_stone', 56.0, 0, z, 0, { tier: 'stone' });
      if (z === -80.0) {
        add('doorframe_double', 54.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
        add('door_double', 54.5, F_H, z, Math.PI * 0.5, { tier: 'wood' });
      } else {
        add('window_wall', 54.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
        add('window_shuttered', 54.5, F_H + 0.9, z, Math.PI * 0.5, { tier: 'wood' });
      }
      if (z === -77.0) {
        add('stair', 56.0, F_H, z, 0, { tier: 'wood' });
        add('wall_stone', 56.0, F_H, -75.5, Math.PI, { tier: 'stone' });
      }
      if (z === -83.0) {
        add('hearth_fireplace', 56.0, F_H, -83.9, 0, { tier: 'stone' });
        add('wall_stone', 56.0, F_H, -84.5, 0, { tier: 'stone' });
      }
      if (z !== -77.0) {
        add('floor', 56.0, F_H + H, z, 0, { tier: 'wood' });
      } else {
        add('floor', 56.0, F_H + H, z, 0, { tier: 'wood' });
      }
      // Barracks Upper Timber Floor & Steep Slate Roof leaning East against Curtain parapet (x = 57.5)
      add('roof_steep', 56.0, F_H + H + FL_H, z, -Math.PI * 0.5, {
        tier: 'stone',
        accent: '#334155',
      });
    } else {
      add('arch_pointed_gothic', 57.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
      add('parapet_crenellated', 57.5, F_H + H + FL_H, z, Math.PI * 0.5, { tier: 'stone' });
    }
  }
  add('chimney', 56.0, F_H + H + FL_H, -84.5, 0, { tier: 'stone' });

  // ---------------------------------------------------------------------------
  // 6. NW & NE REAR BASTION TOWERS + SKYBRIDGE GALLERIES (z = -95)
  // ---------------------------------------------------------------------------
  buildSquareTower(29.0, zKeepFront, 3, 'roof_conical', '#1e3a8a', {
    spiralStair: true,
    groundDoorSide: 'S',
    windowsOn: ['S', 'W', 'N'],
  });
  buildSquareTower(59.0, zKeepFront, 3, 'roof_conical', '#1e3a8a', {
    spiralStair: true,
    groundDoorSide: 'S',
    windowsOn: ['S', 'E', 'N'],
  });

  // Covered Skybridge Curtain Galleries linking Rear Bastions to Keep Wings (x = 32, 35 and 53, 56, z = -95)
  for (const gx of [32.0, 35.0, 53.0, 56.0]) {
    add('foundation_stone', gx, 0, zKeepFront, 0, { tier: 'stone' });
    add('arch_pointed_gothic', gx, F_H, zKeepFront + HALF, 0, { tier: 'stone' });
    add('wall_battlement', gx, F_H, zKeepFront - HALF, Math.PI, { tier: 'stone' });
    add('buttress', gx, F_H, zKeepFront - HALF, Math.PI, { tier: 'stone' });
    add('bridge_span', gx, F_H + H, zKeepFront, 0, { tier: 'stone' });
    add('parapet_crenellated', gx, F_H + H + FL_H, zKeepFront + HALF, 0, { tier: 'stone' });
    add('parapet_crenellated', gx, F_H + H + FL_H, zKeepFront - HALF, Math.PI, { tier: 'stone' });
  }

  // ---------------------------------------------------------------------------
  // 7. MONUMENTAL MULTI-WING ROYAL KEEP, GREAT HALL & CHAPEL APSE (x = 38..50, z = -95..-101)
  // ---------------------------------------------------------------------------
  // Ceremonial Triple Steps from Courtyard (0.65m -> 1.30m)
  for (const sx of [41.0, 44.0, 47.0]) {
    add('stair_stone', sx, F_H, -92.75, 0, { tier: 'stone' });
  }

  const keepXs = [38.0, 41.0, 44.0, 47.0, 50.0];
  const keepCoreXs = [41.0, 44.0, 47.0];
  const keepZs = [zKeepFront, zKeepCore]; // -95.0, -98.0

  // Keep Bastion Foundations (1.30m) + Ground Floor Marble & Vaulted Great Hall
  const ky1 = EF_H; // 1.30m
  const kf2 = ky1 + H; // 3.90m
  const ky2 = kf2 + FL_H; // 4.12m
  const kf3 = ky2 + H; // 6.72m
  const ky3 = kf3 + FL_H; // 6.94m
  const kf4 = ky3 + H; // 9.54m
  const ky4 = kf4 + FL_H; // 9.76m
  const kf5 = ky4 + H; // 12.36m
  const kry = kf5 + FL_H; // 12.58m

  for (const kx of keepXs) {
    for (const kz of keepZs) {
      add('foundation_bastion', kx, 0, kz, 0, { tier: 'stone' });
      add('floor_marble', kx, ky1, kz, 0, { tier: 'stone' });
    }
  }
  for (const ax of keepCoreXs) {
    add('foundation_bastion', ax, 0, zChapel, 0, { tier: 'stone' });
    add('floor_marble', ax, ky1, zChapel, 0, { tier: 'stone' });
    add('vault_rib', ax, ky1, zKeepFront, 0, { tier: 'stone' });
    add('vault_rib', ax, ky1, zKeepCore, 0, { tier: 'stone' });
    add('vault_rib', ax, ky1, zChapel, 0, { tier: 'stone' });
  }
  // Structural Interior Marble Columns, Great Hall Gothic Vault Arcades & Twin Hearths + Twin Grand Stairs
  for (const cx of [39.5, 42.5, 45.5, 48.5]) {
    add('column_marble', cx, ky1, -96.5, 0, { tier: 'stone' });
  }
  for (const ax of keepCoreXs) {
    add('arch_pointed_gothic', ax, ky1, -96.5, 0, { tier: 'stone' });
  }
  add('arch_pointed_gothic', 39.5, ky1, zKeepCore, Math.PI * 0.5, { tier: 'stone' });
  add('arch_pointed_gothic', 48.5, ky1, zKeepCore, -Math.PI * 0.5, { tier: 'stone' });
  add('hearth_fireplace', 37.2, ky1, -96.5, -Math.PI * 0.5, { tier: 'stone' });
  add('hearth_fireplace', 50.8, ky1, -96.5, Math.PI * 0.5, { tier: 'stone' });
  add('hearth_fireplace', 44.0, ky1, -101.8, 0, { tier: 'stone' });
  add('stair_grand', 38.0, ky1, zKeepCore, 0, { tier: 'stone' });
  add('stair_grand', 50.0, ky1, zKeepCore, 0, { tier: 'stone' });

  // Keep Ground South Facade (z = -93.5, facing Courtyard)
  add('window_wall', 38.0, ky1, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 38.0, ky1 + 0.72, -93.5, 0, { tier: 'stone' });
  add('window_wall_wide', 41.0, ky1, -93.5, 0, { tier: 'stone' });
  add('window_large', 41.0, ky1 + 0.85, -93.5, 0, { tier: 'stone' });
  add('doorframe_double', 44.0, ky1, -93.5, 0, { tier: 'stone' });
  add('door_double', 44.0, ky1, -93.5, 0, { tier: 'wood' });
  add('window_wall_wide', 47.0, ky1, -93.5, 0, { tier: 'stone' });
  add('window_large', 47.0, ky1 + 0.85, -93.5, 0, { tier: 'stone' });
  add('window_wall', 50.0, ky1, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 50.0, ky1 + 0.72, -93.5, 0, { tier: 'stone' });
  for (const bx of [39.5, 42.5, 45.5, 48.5]) {
    add('buttress', bx, ky1, -93.5, 0, { tier: 'stone' });
  }

  // Keep Ground Outer Side Walls & Chapel Apse Walls
  for (const kz of keepZs) {
    add('wall_stone', 36.5, ky1, kz, Math.PI * 0.5, { tier: 'stone' });
    add('buttress', 36.5, ky1, kz, Math.PI * 0.5, { tier: 'stone' });
    add('wall_stone', 51.5, ky1, kz, -Math.PI * 0.5, { tier: 'stone' });
    add('buttress', 51.5, ky1, kz, -Math.PI * 0.5, { tier: 'stone' });
  }
  // Wing North Walls (x = 38, 50 at z = -99.5) + Gothic Chapel Archways (x = 41, 44, 47 at z = -99.5)
  add('wall_stone', 38.0, ky1, -99.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 50.0, ky1, -99.5, Math.PI, { tier: 'stone' });
  for (const ax of keepCoreXs) {
    add('arch_pointed_gothic', ax, ky1, -99.5, Math.PI, { tier: 'stone' });
  }
  // Rear Royal Chapel Apse Exterior Walls (z = -101.0)
  add('window_wall', 39.5, ky1, zChapel, Math.PI * 0.5, { tier: 'stone' });
  add('window_lancet', 39.5, ky1 + 0.72, zChapel, Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 48.5, ky1, zChapel, -Math.PI * 0.5, { tier: 'stone' });
  add('window_lancet', 48.5, ky1 + 0.72, zChapel, -Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 41.0, ky1, -102.5, Math.PI, { tier: 'stone' });
  add('window_lancet', 41.0, ky1 + 0.72, -102.5, Math.PI, { tier: 'stone' });
  add('window_wall_wide', 44.0, ky1, -102.5, Math.PI, { tier: 'stone' });
  add('window_rose', 44.0, ky1 + 0.65, -102.5, Math.PI, { tier: 'stone' });
  add('window_wall', 47.0, ky1, -102.5, Math.PI, { tier: 'stone' });
  add('window_lancet', 47.0, ky1 + 0.72, -102.5, Math.PI, { tier: 'stone' });

  // Keep 2nd Story Royal Hall & Apartments (y = 3.90 -> 4.12m)
  for (const kx of keepXs) {
    for (const kz of keepZs) {
      if ((kx === 38.0 || kx === 50.0) && kz === zKeepCore) continue; // Twin grand stairwells
      add('floor_marble', kx, kf2, kz, 0, { tier: 'stone' });
    }
  }
  for (const ax of keepCoreXs) {
    add('floor_marble', ax, kf2, zChapel, 0, { tier: 'stone' });
  }
  // Projecting Royal Overlook Balcony above Main Entrance (44.0, 3.90, -92.75)
  add('balcony_stone', 44.0, kf2, -92.75, 0, { tier: 'stone' });
  add('cornice', 41.0, kf2, -93.5, 0, { tier: 'stone' });
  add('cornice', 47.0, kf2, -93.5, 0, { tier: 'stone' });

  // 2nd Story South & Side Facades
  add('window_wall', 38.0, ky2, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 38.0, ky2 + 0.72, -93.5, 0, { tier: 'stone' });
  add('window_wall', 41.0, ky2, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 41.0, ky2 + 0.72, -93.5, 0, { tier: 'stone' });
  add('window_wall_wide', 44.0, ky2, -93.5, 0, { tier: 'stone' });
  add('window_rose', 44.0, ky2 + 0.65, -93.5, 0, { tier: 'stone' });
  add('window_wall', 47.0, ky2, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 47.0, ky2 + 0.72, -93.5, 0, { tier: 'stone' });
  add('window_wall', 50.0, ky2, -93.5, 0, { tier: 'stone' });
  add('window_lancet', 50.0, ky2 + 0.72, -93.5, 0, { tier: 'stone' });

  // Steep Roofs over Outer Keep Gallery Wings (x = 38, 50 at z = -95, -98) + Rear Chapel 2nd-Story Solar Roofs
  for (const kz of keepZs) {
    add('wall_stone', 36.5, ky2, kz, Math.PI * 0.5, { tier: 'stone' });
    add('wall_stone', 51.5, ky2, kz, -Math.PI * 0.5, { tier: 'stone' });
  }
  add('wall_stone', 38.0, ky2, -99.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 50.0, ky2, -99.5, Math.PI, { tier: 'stone' });

  // Inner partition / 3rd floor outer support walls & 2nd-story Great Hall Gothic Vault Arcades
  add('arch_pointed_gothic', 39.5, ky2, zKeepFront, Math.PI * 0.5, { tier: 'stone' });
  add('arch_pointed_gothic', 39.5, ky2, zKeepCore, Math.PI * 0.5, { tier: 'stone' });
  add('arch_pointed_gothic', 48.5, ky2, zKeepFront, -Math.PI * 0.5, { tier: 'stone' });
  add('arch_pointed_gothic', 48.5, ky2, zKeepCore, -Math.PI * 0.5, { tier: 'stone' });
  for (const ax of keepCoreXs) {
    add('arch_pointed_gothic', ax, ky2, -96.5, 0, { tier: 'stone' });
    add('arch_pointed_gothic', ax, ky2, -99.5, Math.PI, { tier: 'stone' });
  }

  // Chapel 2nd-Story Solar Walls + Multi-Plane Steep/Gable Roof
  add('window_wall', 39.5, ky2, zChapel, Math.PI * 0.5, { tier: 'stone' });
  add('window_arched', 39.5, ky2 + 0.9, zChapel, Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 48.5, ky2, zChapel, -Math.PI * 0.5, { tier: 'stone' });
  add('window_arched', 48.5, ky2 + 0.9, zChapel, -Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', 41.0, ky2, -102.5, Math.PI, { tier: 'stone' });
  add('window_wall_wide', 44.0, ky2, -102.5, Math.PI, { tier: 'stone' });
  add('window_rose', 44.0, ky2 + 0.65, -102.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 47.0, ky2, -102.5, Math.PI, { tier: 'stone' });
  for (const ax of keepCoreXs) {
    add('floor_stone', ax, kf3, zChapel, 0, { tier: 'stone' });
  }
  add('roof_steep', 41.0, ky3, zChapel, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_gable', 44.0, ky3, zChapel, 0, { tier: 'stone', accent: '#1d4ed8' });
  add('roof_steep', 47.0, ky3, zChapel, Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });

  // 3rd Floor Ceiling Deck + Steep Outer Wing Roofs (x = 38, 50) + Central Keep Terrace (z = -95)
  for (const kx of keepXs) {
    add('floor_stone', kx, kf3, zKeepFront, 0, { tier: 'stone' });
    add('floor_stone', kx, kf3, zKeepCore, 0, { tier: 'stone' });
  }
  for (const kz of keepZs) {
    add('roof_steep', 38.0, ky3, kz, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
    add('roof_steep', 50.0, ky3, kz, Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  }

  // Keep 3rd Story: Royal Great Solar Terrace (z = -95) + 4-Tier Donjon Base (z = -98)
  for (const ax of keepCoreXs) {
    // Open crenellated front watch terrace at z = -95 above the South Great Hall bay
    add('parapet_crenellated', ax, ky3, -93.5, 0, { tier: 'stone' });
    // Tier 3 walls around Central Crown Donjon (x = 41, 44, 47 at z = -98)
    add('window_wall', ax, ky3, -96.5, 0, { tier: 'stone' });
    add('window_lancet', ax, ky3 + 0.72, -96.5, 0, { tier: 'stone' });
    add('wall_stone', ax, ky3, -99.5, Math.PI, { tier: 'stone' });
  }
  add('wall_stone', 39.5, ky3, zKeepCore, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', 48.5, ky3, zKeepCore, -Math.PI * 0.5, { tier: 'stone' });
  add('brazier_standing', 41.0, ky3, -94.5, 0, { tier: 'metal' });
  add('brazier_standing', 47.0, ky3, -94.5, 0, { tier: 'metal' });

  // Keep 4th Story: Monumental Crown Donjon (x = 41, 44, 47 at z = -98, y = 9.76m -> 12.36m)
  for (const ax of keepCoreXs) {
    add('floor_stone', ax, kf4, zKeepCore, 0, { tier: 'stone' });
    add('window_wall', ax, ky4, -96.5, 0, { tier: 'stone' });
    add('window_lancet', ax, ky4 + 0.72, -96.5, 0, { tier: 'stone' });
    add('wall_stone', ax, ky4, -99.5, Math.PI, { tier: 'stone' });
  }
  add('window_wall', 39.5, ky4, zKeepCore, Math.PI * 0.5, { tier: 'stone' });
  add('window_lancet', 39.5, ky4 + 0.72, zKeepCore, Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 48.5, ky4, zKeepCore, -Math.PI * 0.5, { tier: 'stone' });
  add('window_lancet', 48.5, ky4 + 0.72, zKeepCore, -Math.PI * 0.5, { tier: 'stone' });

  // Crown Donjon Roof Deck (y = 12.36m -> 12.58m + Stepped Flank Roofs + Central Crown Spire ~16.8m)
  for (const ax of keepCoreXs) {
    add('floor_stone', ax, kf5, zKeepCore, 0, { tier: 'stone' });
  }
  add('roof_steep', 41.0, kry, zKeepCore, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_pyramid', 44.0, kry, zKeepCore, 0, { tier: 'stone', accent: '#1d4ed8' });
  add('roof_spire', 44.0, kry + PR_H, zKeepCore, 0, { tier: 'metal' });
  add('roof_steep', 47.0, kry, zKeepCore, Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('chimney', 44.0, kry, -99.1, 0, { tier: 'stone' });

  const counts = new Map<BuildingPieceId, number>();
  for (const item of items) {
    counts.set(item.pieceId, (counts.get(item.pieceId) ?? 0) + 1);
  }
  const pieceBreakdown = Array.from(counts.entries())
    .map(([pieceId, count]) => ({
      pieceId,
      name: BUILDING_PIECES[pieceId].name,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    instances: items,
    summary: {
      id: 'cidadela_real_castelo',
      title: 'Cidadela Real',
      tierLabel: 'Fortaleza Monumental: Muralhas, Alas e Torreão de 4 Pavimentos',
      description:
        'Portão barbacã de torres duplas com grade levadiça interativa, baluartes octogonais e quadrados de três pavimentos, muralhas com caminhos de ronda e guaritas, quartel interno, amplo pátio com fonte e grande salão real coroado por torreão de quatro pavimentos.',
      centerX: 44.0,
      centerZ: -84.0,
      pieceCount: items.length,
      pieceBreakdown,
    },
  };
}
