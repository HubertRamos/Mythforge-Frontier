import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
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

const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const PL_H = BUILDING_PLAZA_HEIGHT; // 0.28m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m

/**
 * Builds the demonstrative Commercial Center ("Centro Comercial") directly in front
 * of the Royal Castle Gatehouse (x: 20.0..38.0, z: -20.5..-29.5), 100% assembled
 * from the player's V1 72-piece modular building library.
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

  // 1. Open Central Commercial Plaza Paving (x = 26, 29, 32; z = -21, -24, -27)
  const plazaXs = [26.0, 29.0, 32.0];
  const plazaZs = [-21.0, -24.0, -27.0];
  for (const x of plazaXs) {
    for (const z of plazaZs) {
      add('foundation_plaza', x, 0, z, 0, { tier: 'stone' });
    }
  }
  // South arrival cobble apron leading in from NE Arena road
  add('foundation_plaza', 29.0, 0, -18.0, 0, { tier: 'stone' });

  // Central Commercial Plaza Fountain + Lighting + Bazaar Stalls
  add('fountain_basin', 29.0, PL_H, -24.0, 0, { tier: 'stone' });
  add('lantern_post', 27.2, PL_H, -20.0, 0, { tier: 'metal' });
  add('lantern_post', 30.8, PL_H, -20.0, 0, { tier: 'metal' });
  add('lantern_post', 27.2, PL_H, -28.0, 0, { tier: 'metal' });
  add('lantern_post', 30.8, PL_H, -28.0, 0, { tier: 'metal' });

  // 4 Distinct Bazaar Market Stalls & Merchant Counters facing central avenue
  add('market_stall', 26.0, PL_H, -22.2, Math.PI * 0.5, { tier: 'wood', accent: '#b91c1c' });
  add('market_counter', 26.0, PL_H, -23.6, Math.PI * 0.5, { tier: 'wood' });
  add('market_stall', 32.0, PL_H, -22.2, -Math.PI * 0.5, { tier: 'wood', accent: '#0284c7' });
  add('market_counter', 32.0, PL_H, -23.6, -Math.PI * 0.5, { tier: 'wood' });
  add('market_stall', 26.0, PL_H, -26.8, Math.PI * 0.5, { tier: 'wood', accent: '#15803d' });
  add('market_stall', 32.0, PL_H, -26.8, -Math.PI * 0.5, { tier: 'wood', accent: '#d97706' });

  // 2. West Commercial Wing: 2-Story Royal Tavern ("Taverna do Grifo", x = 21.5, z = -24, -27)
  const wtX = 21.5;
  const wtEastWallX = 23.0;
  const wtWestWallX = 20.0;
  const wingZs = [-24.0, -27.0];

  for (const z of wingZs) {
    add('foundation_stone', wtX, 0, z, 0, { tier: 'stone' });
  }
  add('stair_stone', 23.75, 0, -24.0, -Math.PI * 0.5, { tier: 'stone' });

  // Ground floor Tavern (y = 0.65m -> 3.25m)
  add('doorframe', wtEastWallX, F_H, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('door_ornate', wtEastWallX, F_H, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', wtEastWallX + 0.28, F_H + 1.55, -24.0, -Math.PI * 0.5, {
    tier: 'wood',
    accent: '#b91c1c',
  });

  add('window_wall', wtEastWallX, F_H, -27.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_arched', wtEastWallX, F_H + 0.9, -27.0, -Math.PI * 0.5, { tier: 'stone' });
  add('shop_awning', wtEastWallX + 0.28, F_H + 1.55, -27.0, -Math.PI * 0.5, {
    tier: 'wood',
    accent: '#b91c1c',
  });
  add('market_counter', wtEastWallX + 0.65, 0, -27.0, -Math.PI * 0.5, { tier: 'wood' });

  add('wall_stone', wtWestWallX, F_H, -24.0, Math.PI * 0.5, { tier: 'stone' });
  add('hearth_fireplace', wtWestWallX + 0.35, F_H, -24.0, -Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', wtWestWallX, F_H, -27.0, Math.PI * 0.5, { tier: 'stone' });
  add('window_small', wtWestWallX, F_H + 0.9, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_wall', wtX, F_H, -22.5, Math.PI, { tier: 'stone' });
  add('window_arched', wtX, F_H + 0.9, -22.5, Math.PI, { tier: 'stone' });
  add('wall_stone', wtX, F_H, -28.5, 0, { tier: 'stone' });
  add('stair', wtX, F_H, -27.0, 0, { tier: 'wood' });

  // Second floor Tavern with Cantilevered Gallery & Dormer Roof
  const wtF2 = F_H + H; // 3.25m
  add('floor', wtX, wtF2, -24.0, 0, { tier: 'wood' });
  add('gallery_overhang', wtEastWallX + 0.6, wtF2, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  const wtY2 = wtF2 + FL_H; // 3.47m
  add('window_wall_wide', wtEastWallX, wtY2, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('window_large', wtEastWallX, wtY2 + 0.85, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', wtEastWallX, wtY2, -27.0, -Math.PI * 0.5, { tier: 'wood' });
  add('facade_ornament', wtEastWallX + 0.25, wtY2 + 1.5, -27.0, -Math.PI * 0.5, {
    accent: '#b91c1c',
  });
  add('wall_plaster', wtWestWallX, wtY2, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', wtWestWallX, wtY2, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', wtX, wtY2, -22.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', wtX, wtY2, -28.5, 0, { tier: 'wood' });

  const wtF3 = wtY2 + H;
  for (const z of wingZs) {
    add('floor', wtX, wtF3, z, 0, { tier: 'wood' });
  }
  const wtRoofY = wtF3 + FL_H;
  for (const z of wingZs) {
    add('roof_gable', wtX, wtRoofY, z, 0, { tier: 'wood', accent: '#9a3412' });
    add('roof_ridge', wtX, wtRoofY + R_H, z, Math.PI * 0.5, { tier: 'stone' });
  }
  add('roof_dormer', wtEastWallX - 0.1, wtRoofY, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('chimney', wtX - 0.4, wtRoofY, -24.0, 0, { tier: 'stone' });

  // 3. East Commercial Wing: Merchant Guildhouse, Smithy & Apothecary (x = 36.5, z = -24, -27)
  const egX = 36.5;
  const egWestWallX = 35.0;
  const egEastWallX = 38.0;

  for (const z of wingZs) {
    add('foundation_stone', egX, 0, z, 0, { tier: 'stone' });
  }
  add('stair_stone', 34.25, 0, -24.0, Math.PI * 0.5, { tier: 'stone' });

  // Ground floor Guildhouse & Shops (facing West toward Plaza)
  add('doorframe', egWestWallX, F_H, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('door', egWestWallX, F_H, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', egWestWallX - 0.28, F_H + 1.55, -24.0, Math.PI * 0.5, {
    tier: 'wood',
    accent: '#0369a1',
  });

  add('window_wall_wide', egWestWallX, F_H, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_large', egWestWallX, F_H + 0.85, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('shop_awning', egWestWallX - 0.28, F_H + 1.55, -27.0, Math.PI * 0.5, {
    tier: 'wood',
    accent: '#15803d',
  });
  add('market_counter', egWestWallX - 0.65, 0, -27.0, Math.PI * 0.5, { tier: 'wood' });

  add('wall_stone', egEastWallX, F_H, -24.0, -Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', egEastWallX, F_H, -27.0, -Math.PI * 0.5, { tier: 'stone' });
  add('window_wall', egX, F_H, -22.5, Math.PI, { tier: 'stone' });
  add('window_small', egX, F_H + 0.9, -22.5, Math.PI, { tier: 'wood' });
  add('wall_stone', egX, F_H, -28.5, 0, { tier: 'stone' });
  add('stair', egX, F_H, -27.0, 0, { tier: 'wood' });

  // Second floor Merchant Loft & Open Terrace Balcony
  add('floor', egX, wtF2, -24.0, 0, { tier: 'wood' });
  add('balcony', egWestWallX - 0.75, wtF2, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('railing', egWestWallX - 1.5, wtY2, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('doorframe', egWestWallX, wtY2, -24.0, Math.PI * 0.5, { tier: 'wood' });
  add('door_ornate', egWestWallX, wtY2, -24.0, Math.PI * 0.5, { tier: 'wood' });

  add('window_wall', egWestWallX, wtY2, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('window_arched', egWestWallX, wtY2 + 0.9, -27.0, Math.PI * 0.5, { tier: 'stone' });
  add('wall_plaster', egEastWallX, wtY2, -24.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', egEastWallX, wtY2, -27.0, -Math.PI * 0.5, { tier: 'wood' });
  add('wall_plaster', egX, wtY2, -22.5, Math.PI, { tier: 'wood' });
  add('wall_plaster', egX, wtY2, -28.5, 0, { tier: 'wood' });

  for (const z of wingZs) {
    add('floor', egX, wtF3, z, 0, { tier: 'wood' });
  }
  for (const z of wingZs) {
    add('roof_steep', egX, wtRoofY, z, -Math.PI * 0.5, { tier: 'stone', accent: '#1e3a8a' });
  }
  add('roof_dormer', egWestWallX + 0.1, wtRoofY, -27.0, Math.PI * 0.5, { tier: 'wood' });
  add('chimney', egX + 0.4, wtRoofY, -27.0, 0, { tier: 'stone' });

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
      tierLabel: 'Praça, Lojas e Taverna',
      description:
        'Praça calçada integrada ao castelo com chafariz central, postes de iluminação, quatro tendas de bazar com balcões comerciais, taverna de dois pavimentos com galeria e guilda mercantil.',
      centerX: 29.0,
      centerZ: -24.5,
      pieceCount: items.length,
      pieceBreakdown,
    },
  };
}
