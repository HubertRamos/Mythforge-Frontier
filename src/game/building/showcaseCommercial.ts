import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_PLAZA_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from './buildingTypes';

export interface CommercialShowcaseSummary {
  id: 'centro_comercial_praca';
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
const PL_H = BUILDING_PLAZA_HEIGHT; // 0.28m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m

/**
 * Builds the developed Urban Commercial District ("Centro Comercial") directly south
 * of the Royal Castle Gatehouse (x: 27.5..60.5, z: -20.0..-59.0), 100% assembled
 * from standard-scale modular building pieces.
 *
 * Urban Layout (3.0m uniform grid):
 * - Central Cobblestone Boulevard (x = 41, 44, 47) & Sidewalk Arcades (x = 38, 50)
 * - Central Fountain Square (44.0, -38.0) & East/West Cross-Streets (z = -32, -35 & -47, -50)
 * - 5 Complete Multi-Room / Multi-Story Establishments + Covered Market Pavilion:
 *   1. SW: Padaria & Empório do Sol (9m × 9m, 2 stories)
 *   2. NW: Taverna & Pousada do Grifo Real (9m × 12m, 2 stories + gallery & attic dormers)
 *   3. SE: Forja & Armaria Real (9m × 9m, arched smithy + armory)
 *   4. NE: Casa da Guilda Mercantil (9m × 9m, 2 stories + marble portico & balcony overlook)
 *   5. N-East: Botica & Empório Arcano (9m × 6m, 2 stories)
 *   6. N-West: Pavilhão Coberto do Mercado (9m × 6m open market hall)
 */
export function buildArenaCommercialCenter(): {
  instances: BuildingInstance[];
  summary: CommercialShowcaseSummary;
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
      id: `centro_comercial_p${seq++}`,
      pieceId,
      materialTier: opts?.tier ?? def.materialTier,
      culturalAccentHex: opts?.accent ?? '#c27d38',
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
      settlementId: 'centro_comercial_praca',
    });
  };

  // ---------------------------------------------------------------------------
  // 1. STREETS, SIDEWALKS, CROSS-STREETS & CENTRAL FOUNTAIN SQUARE
  // ---------------------------------------------------------------------------
  const avenueXs = [38.0, 41.0, 44.0, 47.0, 50.0];
  const avenueZs = [
    -20.0, -23.0, -26.0, -29.0, -32.0, -35.0, -38.0, -41.0, -44.0, -47.0, -50.0, -53.0, -56.0, -59.0,
  ];
  for (const x of avenueXs) {
    for (const z of avenueZs) {
      add('foundation_plaza', x, 0, z, 0, { tier: 'stone' });
    }
  }
  // West & East Cross-Streets (z = -32, -35) + North Cross-Street East (z = -47) + West Alley (z = -50)
  for (const x of [29.0, 32.0, 35.0]) {
    for (const z of [-32.0, -35.0, -50.0]) {
      add('foundation_plaza', x, 0, z, 0, { tier: 'stone' });
    }
  }
  for (const x of [53.0, 56.0, 59.0]) {
    for (const z of [-32.0, -35.0, -47.0, -56.0]) {
      add('foundation_plaza', x, 0, z, 0, { tier: 'stone' });
    }
  }

  // Central Square Fountain & Street Lantern Avenue
  add('fountain_basin', 44.0, PL_H, -38.0, 0, { tier: 'stone' });
  for (const lz of [-21.0, -29.0, -35.0, -41.0, -48.0, -56.0]) {
    add('lantern_post', 39.2, PL_H, lz, 0, { tier: 'metal' });
    add('lantern_post', 48.8, PL_H, lz, 0, { tier: 'metal' });
  }
  add('brazier_standing', 41.2, PL_H, -58.5, 0, { tier: 'metal' });
  add('brazier_standing', 46.8, PL_H, -58.5, 0, { tier: 'metal' });

  // Organized Open-Air Market Stalls & Vendor Counters along Plaza Sidewalks (leaving x=44 central lane wide open)
  add('market_stall', 41.0, PL_H, -24.5, Math.PI * 0.5, { tier: 'wood', accent: '#b91c1c' });
  add('market_counter', 41.0, PL_H, -27.2, Math.PI * 0.5, { tier: 'wood' });
  add('market_stall', 47.0, PL_H, -24.5, -Math.PI * 0.5, { tier: 'wood', accent: '#0284c7' });
  add('market_counter', 47.0, PL_H, -27.2, -Math.PI * 0.5, { tier: 'wood' });
  add('market_stall', 41.0, PL_H, -41.5, Math.PI * 0.5, { tier: 'wood', accent: '#15803d' });
  add('market_stall', 47.0, PL_H, -41.5, -Math.PI * 0.5, { tier: 'wood', accent: '#d97706' });
  add('market_stall', 47.0, PL_H, -51.5, -Math.PI * 0.5, { tier: 'wood', accent: '#7c3aed' });

  // ---------------------------------------------------------------------------
  // 2. SW ESTABLISHMENT: PADARIA & EMPÓRIO DO SOL (9m × 9m, 2 Stories)
  // Grid: x = [29, 32, 35], z = [-23, -26, -29], facing East (x = 36.5)
  // ---------------------------------------------------------------------------
  const swXs = [29.0, 32.0, 35.0];
  const swZs = [-23.0, -26.0, -29.0];
  for (const x of swXs) {
    for (const z of swZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', 37.25, PL_H > 0 ? 0 : 0, -26.0, -Math.PI * 0.5, { tier: 'stone' });

  // Ground floor Shop + Bakehouse Kitchen
  add('window_wall_wide', 36.5, F_H, -23.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_large', 36.5, F_H + 0.85, -23.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -23.0, -Math.PI * 0.5, { tier: 'wood', accent: '#d97706' });
  add('market_counter', 37.2, PL_H, -23.0, -Math.PI * 0.5, { tier: 'wood' });

  add('doorframe_double', 36.5, F_H, -26.0, -Math.PI * 0.5, { tier: 'stone' });
  add('door_double', 36.5, F_H, -26.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -26.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b45309' });

  add('window_wall', 36.5, F_H, -29.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_shuttered', 36.5, F_H + 0.9, -29.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -29.0, -Math.PI * 0.5, { tier: 'wood', accent: '#d97706' });

  // South, North & West Walls + Interior Bakehouse Partition
  add('window_wall', 32.0, F_H, -21.5, Math.PI, { tier: 'stone' });
  add('window_arched', 32.0, F_H + 0.9, -21.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 35.0, F_H, -21.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 29.0, F_H, -21.5, Math.PI, { tier: 'stone' });

  add('wall_stone', 29.0, F_H, -30.5, 0, { tier: 'stone' });
  add('window_wall', 32.0, F_H, -30.5, 0, { tier: 'stone' });
  add('window_small', 32.0, F_H + 0.9, -30.5, 0, { tier: 'wood' });
  add('window_wall', 35.0, F_H, -30.5, 0, { tier: 'stone' });
  add('window_small', 35.0, F_H + 0.9, -30.5, 0, { tier: 'wood' });

  for (const z of swZs) {
    add('wall_stone', 27.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
  }
  add('hearth_fireplace', 28.1, F_H, -26.0, -Math.PI * 0.5, { tier: 'stone' });
  // Interior Bakehouse Divider along x = 30.5 + Interior Stair at (32.0, -29.0)
  add('arch', 30.5, F_H, -23.0, Math.PI * 0.5, { tier: 'stone' });
  add('wall', 30.5, F_H, -26.0, Math.PI * 0.5, { tier: 'wood' });
  add('doorframe', 30.5, F_H, -29.0, Math.PI * 0.5, { tier: 'wood' });
  add('stair', 32.0, F_H, -29.0, 0, { tier: 'wood' });

  // Ceiling + East Streetfront Sloped Aisle Roof (x = 35) + 2-Story Main Body (x = 29, 32)
  const f2Y = F_H + H; // 3.25m
  const y2 = f2Y + FL_H; // 3.47m
  for (const x of swXs) {
    for (const z of swZs) {
      if (x === 32.0 && z === -29.0) continue; // Stairwell opening
      add('floor', x, f2Y, z, 0, { tier: 'wood' });
    }
  }
  // Streetfront Sloped Aisle Roof (x = 35.0, sloping East toward Plaza against 2nd story wall x=33.5)
  for (const z of swZs) {
    add('roof_steep', 35.0, y2, z, Math.PI * 0.5, { tier: 'stone', accent: '#b45309' });
  }

  // Second Story Baker's Apartment (x = 29, 32; z = -23, -26, -29)
  for (const z of swZs) {
    add('window_wall', 33.5, y2, z, -Math.PI * 0.5, { tier: 'wood' });
    add('window_shuttered', 33.5, y2 + 0.9, z, -Math.PI * 0.5, { tier: 'wood' });
    add('wall_plaster', 27.5, y2, z, Math.PI * 0.5, { tier: 'wood' });
  }
  add('wall_timber_tudor', 29.0, y2, -21.5, Math.PI, { tier: 'wood' });
  add('window_wall', 32.0, y2, -21.5, Math.PI, { tier: 'wood' });
  add('window_small', 32.0, y2 + 0.9, -21.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', 29.0, y2, -30.5, 0, { tier: 'wood' });
  add('wall_timber_tudor', 32.0, y2, -30.5, 0, { tier: 'wood' });
  add('railing', 32.0, y2, -27.5, Math.PI, { tier: 'wood' }); // Stairwell rail

  const f3Y = y2 + H; // 6.07m
  const y3 = f3Y + FL_H; // 6.29m
  for (const x of [29.0, 32.0]) {
    for (const z of swZs) {
      add('floor', x, f3Y, z, 0, { tier: 'wood' });
    }
  }
  // 2×3 Main Hipped Roof (N-S ridge along x = 30.5)
  add('roof_corner', 29.0, y3, -29.0, Math.PI, { tier: 'wood', accent: '#b45309' }); // NW
  add('roof_corner', 32.0, y3, -29.0, Math.PI * 0.5, { tier: 'wood', accent: '#b45309' }); // NE
  add('roof', 29.0, y3, -26.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b45309' }); // West slope
  add('roof', 32.0, y3, -26.0, Math.PI * 0.5, { tier: 'wood', accent: '#b45309' }); // East slope
  add('roof_corner', 29.0, y3, -23.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b45309' }); // SW
  add('roof_corner', 32.0, y3, -23.0, 0, { tier: 'wood', accent: '#b45309' }); // SE
  add('chimney', 29.0, y3, -26.0, 0, { tier: 'stone' });

  // ---------------------------------------------------------------------------
  // 3. NW ESTABLISHMENT: TAVERNA & POUSADA DO GRIFO REAL (9m × 12m, 2 Stories)
  // Grid: x = [29, 32, 35], z = [-38, -41, -44, -47]
  // ---------------------------------------------------------------------------
  const nwZs = [-38.0, -41.0, -44.0, -47.0];
  for (const x of swXs) {
    for (const z of nwZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', 37.25, 0, -38.0, -Math.PI * 0.5, { tier: 'stone' });
  add('stair_stone', 37.25, 0, -44.0, -Math.PI * 0.5, { tier: 'stone' });

  // Ground Floor Tavern Facade (x = 36.5 facing East Fountain Square)
  add('doorframe_double', 36.5, F_H, -38.0, -Math.PI * 0.5, { tier: 'stone' });
  add('door_double', 36.5, F_H, -38.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -38.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b91c1c' });

  add('window_wall_wide', 36.5, F_H, -41.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_large', 36.5, F_H + 0.85, -41.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -41.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b91c1c' });

  add('doorframe', 36.5, F_H, -44.0, -Math.PI * 0.5, { tier: 'wood' });
  add('door_ornate', 36.5, F_H, -44.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 36.78, F_H + 1.55, -44.0, -Math.PI * 0.5, { tier: 'wood', accent: '#b91c1c' });

  add('window_wall', 36.5, F_H, -47.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_arched', 36.5, F_H + 0.9, -47.0, -Math.PI * 0.5, { tier: 'stone' });

  // Tavern Perimeter & Interior Walls + Taproom Counter + Hearth + Grand Stair
  add('window_wall', 29.0, F_H, -36.5, Math.PI, { tier: 'stone' });
  add('window_small', 29.0, F_H + 0.9, -36.5, Math.PI, { tier: 'wood' });
  add('window_wall_wide', 32.0, F_H, -36.5, Math.PI, { tier: 'stone' });
  add('window_large', 32.0, F_H + 0.85, -36.5, Math.PI, { tier: 'wood' });
  add('window_wall', 35.0, F_H, -36.5, Math.PI, { tier: 'stone' });
  add('window_arched', 35.0, F_H + 0.9, -36.5, Math.PI, { tier: 'stone' });

  for (const x of swXs) {
    add('wall_stone', x, F_H, -48.5, 0, { tier: 'stone' });
  }
  add('wall_stone', 27.5, F_H, -38.0, Math.PI * 0.5, { tier: 'stone' });
  add('hearth_fireplace', 28.1, F_H, -38.0, -Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 27.5, F_H, -41.0, Math.PI * 0.5, { tier: 'stone' });
  add('window_small', 27.5, F_H + 0.9, -41.0, Math.PI * 0.5, { tier: 'wood' });
  add('wall_stone', 27.5, F_H, -44.0, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', 27.5, F_H, -47.0, Math.PI * 0.5, { tier: 'stone' });

  // Interior Tavern Bar & Back Kitchen Separation (z = -45.5) + Structural Timber Columns + Grand Stair
  add('pillar_stone', 33.5, F_H, -39.5, 0, { tier: 'stone' });
  add('pillar_stone', 33.5, F_H, -42.5, 0, { tier: 'stone' });
  add('market_counter', 32.0, F_H, -42.5, Math.PI, { tier: 'wood' });
  add('doorframe', 35.0, F_H, -45.5, 0, { tier: 'wood' });
  add('wall', 32.0, F_H, -45.5, 0, { tier: 'wood' });
  add('wall_stone', 29.0, F_H, -45.5, 0, { tier: 'stone' });
  add('stair_grand', 29.0, F_H, -44.0, 0, { tier: 'stone' }); // Rises North -> landing (29.0, -41.0)

  // Second Story Inn Guest Suites (x = 29, 32; 2 full stories) + Cantilevered Plaza Overhang Gallery (x = 35)
  for (const x of swXs) {
    for (const z of nwZs) {
      if (x === 29.0 && z === -44.0) continue; // Stairwell opening
      add('floor', x, f2Y, z, 0, { tier: 'wood' });
    }
  }
  // Overhanging Tudor Half-Timber Galleries along Plaza Facade (x = 37.1)
  for (const z of [-38.0, -41.0, -44.0]) {
    add('gallery_overhang', 37.1, f2Y, z, -Math.PI * 0.5, { tier: 'wood' });
  }
  // Inn Guest Room Walls on 2nd Floor (full 3×4 perimeter supported via floor deck, covered cleanly by 2-bay core + steep aisle roof!)
  for (const z of nwZs) {
    add('window_wall_wide', 33.5, y2, z, -Math.PI * 0.5, { tier: 'wood' });
    add('window_large', 33.5, y2 + 0.85, z, -Math.PI * 0.5, { tier: 'wood' });
    add('wall_plaster', 27.5, y2, z, Math.PI * 0.5, { tier: 'wood' });
    // Steep Slate Aisle Roof over East Taproom Bay (x = 35.0, sloping East toward Plaza)
    add('roof_steep', 35.0, y2, z, Math.PI * 0.5, { tier: 'stone', accent: '#9a3412' });
  }
  add('wall_timber_tudor', 29.0, y2, -36.5, Math.PI, { tier: 'wood' });
  add('window_wall', 32.0, y2, -36.5, Math.PI, { tier: 'wood' });
  add('window_shuttered', 32.0, y2 + 0.9, -36.5, Math.PI, { tier: 'wood' });
  add('wall_timber_tudor', 29.0, y2, -48.5, 0, { tier: 'wood' });
  add('window_wall', 32.0, y2, -48.5, 0, { tier: 'wood' });
  add('window_small', 32.0, y2 + 0.9, -48.5, 0, { tier: 'wood' });
  add('facade_ornament', 33.78, y2 + 1.55, -41.0, -Math.PI * 0.5, { accent: '#b91c1c' });
  add('railing', 29.0, y2, -42.5, Math.PI, { tier: 'wood' }); // Stairwell rail
  add('railing', 30.5, y2, -44.0, -Math.PI * 0.5, { tier: 'wood' });

  // Guest room corridor partitions
  add('doorframe', 32.0, y2, -39.5, 0, { tier: 'wood' });
  add('door', 32.0, y2, -39.5, 0, { tier: 'wood' });
  add('doorframe', 32.0, y2, -45.5, 0, { tier: 'wood' });
  add('door', 32.0, y2, -45.5, 0, { tier: 'wood' });

  // 2×4 Inn Crown Roof + Attic Dormers + Chimney
  for (const x of [29.0, 32.0]) {
    for (const z of nwZs) {
      add('floor', x, f3Y, z, 0, { tier: 'wood' });
    }
  }
  add('roof_corner', 29.0, y3, -47.0, Math.PI, { tier: 'wood', accent: '#9a3412' });
  add('roof_corner', 32.0, y3, -47.0, Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof', 29.0, y3, -44.0, -Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof', 32.0, y3, -44.0, Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof', 29.0, y3, -41.0, -Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof', 32.0, y3, -41.0, Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof_corner', 29.0, y3, -38.0, -Math.PI * 0.5, { tier: 'wood', accent: '#9a3412' });
  add('roof_corner', 32.0, y3, -38.0, 0, { tier: 'wood', accent: '#9a3412' });
  add('roof_dormer', 32.0, y3, -41.0, -Math.PI * 0.5, { tier: 'wood' });
  add('roof_dormer', 32.0, y3, -44.0, -Math.PI * 0.5, { tier: 'wood' });
  add('chimney', 29.0, y3, -38.0, 0, { tier: 'stone' });

  // ---------------------------------------------------------------------------
  // 4. SE ESTABLISHMENT: FORJA & ARMARIA REAL (9m × 9m, Open Forge + 2-Story Armory)
  // Grid: x = [53, 56, 59], z = [-23, -26, -29], facing West (x = 51.5)
  // ---------------------------------------------------------------------------
  const seXs = [53.0, 56.0, 59.0];
  for (const x of seXs) {
    for (const z of swZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', 50.75, 0, -26.0, Math.PI * 0.5, { tier: 'stone' });

  // West Forge Arcade (x = 51.5 open stone arches) & Counter
  add('arch', 51.5, F_H, -23.0, Math.PI * 0.5, { tier: 'stone' });
  add('arch', 51.5, F_H, -26.0, Math.PI * 0.5, { tier: 'stone' });
  add('doorframe', 51.5, F_H, -29.0, Math.PI * 0.5, { tier: 'stone' });
  add('door_iron_fortified', 51.5, F_H, -29.0, Math.PI * 0.5, { tier: 'metal' });
  add('market_counter', 50.8, PL_H, -29.0, Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 51.22, F_H + 1.55, -29.0, Math.PI * 0.5, { tier: 'wood', accent: '#7f1d1d' });

  // Armory Hall Interior & Exterior Walls (x = 56, 59)
  add('hearth_fireplace', 54.0, F_H, -23.0, Math.PI * 0.5, { tier: 'stone' });
  add('arch', 54.5, F_H, -26.0, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', 54.5, F_H, -29.0, Math.PI * 0.5, { tier: 'stone' });
  for (const z of swZs) {
    add('wall_stone', 60.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
  }
  add('wall_stone', 53.0, F_H, -21.5, Math.PI, { tier: 'stone' });
  add('window_wall', 56.0, F_H, -21.5, Math.PI, { tier: 'stone' });
  add('window_lancet', 56.0, F_H + 0.72, -21.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 59.0, F_H, -21.5, Math.PI, { tier: 'stone' });

  add('wall_stone', 53.0, F_H, -30.5, 0, { tier: 'stone' });
  add('window_wall', 56.0, F_H, -30.5, 0, { tier: 'stone' });
  add('window_small', 56.0, F_H + 0.9, -30.5, 0, { tier: 'wood' });
  add('wall_stone', 59.0, F_H, -30.5, 0, { tier: 'stone' });
  add('stair', 59.0, F_H, -29.0, 0, { tier: 'wood' });

  for (const x of seXs) {
    for (const z of swZs) {
      if (x === 59.0 && z === -29.0) continue;
      add('floor_stone', x, f2Y, z, 0, { tier: 'stone' });
    }
  }
  // West Forge Bay Steep Slate Shed Roof (x = 53.0 sloping West toward Plaza)
  for (const z of swZs) {
    add('roof_steep', 53.0, y2, z, -Math.PI * 0.5, { tier: 'stone', accent: '#334155' });
  }
  add('chimney', 53.0, y2, -23.0, 0, { tier: 'stone' }); // Tall Forge Chimney!

  // Armory Upper Floor (x = 56, 59)
  for (const z of swZs) {
    add('window_wall', 54.5, y2, z, Math.PI * 0.5, { tier: 'stone' });
    add('window_lancet', 54.5, y2 + 0.72, z, Math.PI * 0.5, { tier: 'stone' });
    add('wall_stone', 60.5, y2, z, -Math.PI * 0.5, { tier: 'stone' });
  }
  add('wall_timber_tudor', 56.0, y2, -21.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', 59.0, y2, -21.5, Math.PI, { tier: 'wood' });
  add('wall_timber_tudor', 56.0, y2, -30.5, 0, { tier: 'wood' });
  add('wall_plaster', 59.0, y2, -30.5, 0, { tier: 'wood' });

  for (const x of [56.0, 59.0]) {
    for (const z of swZs) {
      add('floor', x, f3Y, z, 0, { tier: 'wood' });
    }
  }
  add('roof_corner', 56.0, y3, -29.0, Math.PI, { tier: 'stone', accent: '#334155' });
  add('roof_corner', 59.0, y3, -29.0, Math.PI * 0.5, { tier: 'stone', accent: '#334155' });
  add('roof', 56.0, y3, -26.0, -Math.PI * 0.5, { tier: 'stone', accent: '#334155' });
  add('roof', 59.0, y3, -26.0, Math.PI * 0.5, { tier: 'stone', accent: '#334155' });
  add('roof_corner', 56.0, y3, -23.0, -Math.PI * 0.5, { tier: 'stone', accent: '#334155' });
  add('roof_corner', 59.0, y3, -23.0, 0, { tier: 'stone', accent: '#334155' });

  // ---------------------------------------------------------------------------
  // 5. NE ESTABLISHMENT: CASA DA GUILDA MERCANTIL (9m × 9m, 2 Stories + Balcony)
  // Grid: x = [53, 56, 59], z = [-38, -41, -44], facing West onto Fountain Square
  // ---------------------------------------------------------------------------
  const neZs = [-38.0, -41.0, -44.0];
  for (const x of seXs) {
    for (const z of neZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', 50.75, 0, -41.0, Math.PI * 0.5, { tier: 'stone' });

  // Front Marble & Arched Guild Portico (x = 51.5, facing West)
  add('column_marble', 51.5, F_H, -36.5, 0, { tier: 'stone' });
  add('column_marble', 51.5, F_H, -39.5, 0, { tier: 'stone' });
  add('column_marble', 51.5, F_H, -42.5, 0, { tier: 'stone' });
  add('column_marble', 51.5, F_H, -45.5, 0, { tier: 'stone' });
  for (const z of neZs) {
    add('arch', 51.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
  }
  add('railing', 51.5, F_H, -38.0, Math.PI * 0.5, { tier: 'wood' });
  add('railing', 51.5, F_H, -44.0, Math.PI * 0.5, { tier: 'wood' });

  // Main Guildhall Ground Entrance & Exchange Hall (x = 54.5, 56, 59)
  add('window_wall_wide', 54.5, F_H, -38.0, Math.PI * 0.5, { tier: 'stone' });
  add('window_large', 54.5, F_H + 0.85, -38.0, Math.PI * 0.5, { tier: 'wood' });
  add('doorframe_double', 54.5, F_H, -41.0, Math.PI * 0.5, { tier: 'stone' });
  add('door_double', 54.5, F_H, -41.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_wall_wide', 54.5, F_H, -44.0, Math.PI * 0.5, { tier: 'stone' });
  add('window_large', 54.5, F_H + 0.85, -44.0, Math.PI * 0.5, { tier: 'wood' });

  for (const x of [56.0, 59.0]) {
    for (const z of neZs) {
      add('floor_marble', x, F_H, z, 0, { tier: 'stone' });
    }
  }
  add('market_counter', 56.5, F_H, -38.0, 0, { tier: 'wood' });
  add('stair_grand', 59.0, F_H, -44.0, 0, { tier: 'stone' });
  add('hearth_fireplace', 59.9, F_H, -41.0, Math.PI * 0.5, { tier: 'stone' });

  for (const z of neZs) {
    add('wall_stone', 60.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
  }
  add('wall_stone', 56.0, F_H, -36.5, Math.PI, { tier: 'stone' });
  add('window_wall', 59.0, F_H, -36.5, Math.PI, { tier: 'stone' });
  add('window_arched', 59.0, F_H + 0.9, -36.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 56.0, F_H, -45.5, 0, { tier: 'stone' });
  add('window_wall', 59.0, F_H, -45.5, 0, { tier: 'stone' });
  add('window_arched', 59.0, F_H + 0.9, -45.5, 0, { tier: 'stone' });

  // Second Story Guild Council Hall + Walkable Balcony Overlook above Portico (x = 53.0)
  for (const x of seXs) {
    for (const z of neZs) {
      if (x === 59.0 && z === -44.0) continue;
      add('floor_stone', x, f2Y, z, 0, { tier: 'stone' });
    }
  }
  for (const z of neZs) {
    add('railing', 51.5, y2, z, Math.PI * 0.5, { tier: 'wood' });
  }
  add('railing', 53.0, y2, -36.5, Math.PI, { tier: 'wood' });
  add('railing', 53.0, y2, -45.5, 0, { tier: 'wood' });

  add('window_wall', 54.5, y2, -38.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_arched', 54.5, y2 + 0.9, -38.0, Math.PI * 0.5, { tier: 'stone' });
  add('doorframe_double', 54.5, y2, -41.0, Math.PI * 0.5, { tier: 'stone' });
  add('door_ornate', 54.5, y2, -41.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_wall', 54.5, y2, -44.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_arched', 54.5, y2 + 0.9, -44.0, Math.PI * 0.5, { tier: 'stone' });
  add('facade_ornament', 54.22, y2 + 1.55, -38.0, Math.PI * 0.5, { accent: '#0369a1' });

  for (const z of neZs) {
    add('wall_plaster', 60.5, y2, z, -Math.PI * 0.5, { tier: 'wood' });
  }
  add('wall_timber_tudor', 56.0, y2, -36.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', 59.0, y2, -36.5, Math.PI, { tier: 'wood' });
  add('wall_timber_tudor', 56.0, y2, -45.5, 0, { tier: 'wood' });
  add('wall_plaster', 59.0, y2, -45.5, 0, { tier: 'wood' });

  for (const x of [56.0, 59.0]) {
    for (const z of neZs) {
      add('floor', x, f3Y, z, 0, { tier: 'wood' });
    }
  }
  add('roof_corner', 56.0, y3, -44.0, Math.PI, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_corner', 59.0, y3, -44.0, Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof', 56.0, y3, -41.0, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof', 59.0, y3, -41.0, Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_corner', 56.0, y3, -38.0, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_corner', 59.0, y3, -38.0, 0, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_dormer', 56.0, y3, -41.0, Math.PI * 0.5, { tier: 'wood' });
  add('chimney', 59.0, y3, -41.0, 0, { tier: 'stone' });

  // ---------------------------------------------------------------------------
  // 6. N-EAST BUILDING: BOTICA & EMPÓRIO ARCANO (6m × 6m + Veranda, 2 Stories)
  // Grid: x = [53, 56], z = [-50, -53]
  // ---------------------------------------------------------------------------
  const apXs = [53.0, 56.0];
  const apZs = [-50.0, -53.0];
  for (const x of apXs) {
    for (const z of apZs) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('stair_stone', 50.75, 0, -50.0, Math.PI * 0.5, { tier: 'stone' });
  add('doorframe', 51.5, F_H, -50.0, Math.PI * 0.5, { tier: 'wood' });
  add('door_ornate', 51.5, F_H, -50.0, Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', 51.22, F_H + 1.55, -50.0, Math.PI * 0.5, { tier: 'wood', accent: '#6d28d9' });
  add('wall_arch_window', 51.5, F_H, -53.0, Math.PI * 0.5, { tier: 'stone' });
  add('window_arched', 51.5, F_H + 0.9, -53.0, Math.PI * 0.5, { tier: 'stone' });
  add('market_counter', 50.8, PL_H, -53.0, Math.PI * 0.5, { tier: 'wood' });

  add('wall_stone', 57.5, F_H, -50.0, -Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', 57.5, F_H, -53.0, -Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', 53.0, F_H, -48.5, Math.PI, { tier: 'stone' });
  add('window_small', 53.0, F_H + 0.9, -48.5, Math.PI, { tier: 'wood' });
  add('wall_stone', 56.0, F_H, -48.5, Math.PI, { tier: 'stone' });
  add('wall_stone', 53.0, F_H, -54.5, 0, { tier: 'stone' });
  add('wall_stone', 56.0, F_H, -54.5, 0, { tier: 'stone' });
  add('hearth_fireplace', 56.0, F_H, -53.9, 0, { tier: 'stone' });
  add('stair', 56.0, F_H, -50.0, 0, { tier: 'wood' });

  for (const x of apXs) {
    for (const z of apZs) {
      if (x === 56.0 && z === -50.0) continue;
      add('floor', x, f2Y, z, 0, { tier: 'wood' });
    }
  }
  add('window_wall_wide', 51.5, y2, -50.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_rose', 51.5, y2 + 0.7, -50.0, Math.PI * 0.5, { tier: 'stone' });
  add('doorframe', 51.5, y2, -53.0, Math.PI * 0.5, { tier: 'wood' });
  add('door', 51.5, y2, -53.0, Math.PI * 0.5, { tier: 'wood' });
  add('balcony', 50.75, f2Y, -53.0, Math.PI * 0.5, { tier: 'wood' });
  add('railing', 50.0, y2, -53.0, Math.PI * 0.5, { tier: 'wood' });

  add('wall_plaster', 57.5, y2, -50.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', 57.5, y2, -53.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_timber_tudor', 53.0, y2, -48.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', 56.0, y2, -48.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', 53.0, y2, -54.5, 0, { tier: 'wood' });
  add('wall_timber_tudor', 56.0, y2, -54.5, 0, { tier: 'wood' });

  for (const x of apXs) {
    for (const z of apZs) {
      add('floor', x, f3Y, z, 0, { tier: 'wood' });
    }
  }
  add('roof_corner', 53.0, y3, -53.0, Math.PI, { tier: 'stone', accent: '#4c1d95' });
  add('roof_corner', 56.0, y3, -53.0, Math.PI * 0.5, { tier: 'stone', accent: '#4c1d95' });
  add('roof_corner', 56.0, y3, -50.0, 0, { tier: 'stone', accent: '#4c1d95' });
  add('roof_corner', 53.0, y3, -50.0, -Math.PI * 0.5, { tier: 'stone', accent: '#4c1d95' });
  add('chimney', 56.0, y3, -53.0, 0, { tier: 'stone' });

  // ---------------------------------------------------------------------------
  // 7. N-WEST COVERED CARAVAN MARKET PAVILION (9m × 6m Open Arched Hall)
  // Grid: x = [29, 32, 35], z = [-53, -56]
  // ---------------------------------------------------------------------------
  for (const x of swXs) {
    for (const z of [-53.0, -56.0]) {
      add('foundation_plaza', x, 0, z, 0, { tier: 'stone' });
    }
  }
  // Open Stone Arches & Timber Pillars supporting Covered Market Roof
  for (const x of swXs) {
    add('arch', x, PL_H, -51.5, Math.PI, { tier: 'stone' });
    add('arch', x, PL_H, -57.5, 0, { tier: 'stone' });
  }
  add('arch', 27.5, PL_H, -53.0, Math.PI * 0.5, { tier: 'stone' });
  add('arch', 27.5, PL_H, -56.0, Math.PI * 0.5, { tier: 'stone' });
  add('arch', 36.5, PL_H, -53.0, -Math.PI * 0.5, { tier: 'stone' });
  add('arch', 36.5, PL_H, -56.0, -Math.PI * 0.5, { tier: 'stone' });

  add('market_stall', 29.0, PL_H, -54.5, Math.PI * 0.5, { tier: 'wood', accent: '#15803d' });
  add('market_counter', 32.0, PL_H, -54.5, 0, { tier: 'wood' });
  add('market_stall', 35.0, PL_H, -54.5, -Math.PI * 0.5, { tier: 'wood', accent: '#b45309' });

  const pavFloorY = PL_H + H;
  const pavRoofY = pavFloorY + FL_H;
  for (const x of swXs) {
    for (const z of [-53.0, -56.0]) {
      add('floor', x, pavFloorY, z, 0, { tier: 'wood' });
    }
  }
  add('roof_corner', 29.0, pavRoofY, -56.0, Math.PI, { tier: 'wood' });
  add('roof', 32.0, pavRoofY, -56.0, Math.PI, { tier: 'wood' });
  add('roof_corner', 35.0, pavRoofY, -56.0, Math.PI * 0.5, { tier: 'wood' });
  add('roof_corner', 35.0, pavRoofY, -53.0, 0, { tier: 'wood' });
  add('roof', 32.0, pavRoofY, -53.0, 0, { tier: 'wood' });
  add('roof_corner', 29.0, pavRoofY, -53.0, -Math.PI * 0.5, { tier: 'wood' });
  add('roof_ridge', 32.0, pavRoofY + R_H, -54.5, 0, { tier: 'stone' });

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
      id: 'centro_comercial_praca',
      title: 'Centro Comercial',
      tierLabel: 'Distrito Urbano: 5 Lojas, Mercado e Praça',
      description:
        'Centro comercial desenvolvido com avenida calçada, ruas transversais, praça com chafariz e iluminação, padaria, taverna-pousada de dois pavimentos, forja-armaria, casa da guilda mercantil com sacada, botica arcana e mercado coberto.',
      centerX: 44.0,
      centerZ: -39.0,
      pieceCount: items.length,
      pieceBreakdown,
    },
  };
}
