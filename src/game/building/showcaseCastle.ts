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
const OCT_WALL_A = BUILDING_OCTAGON_WALL_APOTHEM;
const OCT_OUTER_A = BUILDING_OCTAGON_OUTER_APOTHEM;
const OCT_R_H = BUILDING_OCTAGON_ROOF_HEIGHT;

/**
 * Builds the demonstrative Royal Castle ("Cidadela Real") in the NE quadrant
 * of the Test Arena, 100% assembled from the modular building library.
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

  // Grid anchored cleanly on 3.0m increments centered at X = 29.0
  const xs = [23.0, 26.0, 29.0, 32.0, 35.0];
  const zsGate = -33.0;
  const zsYard = [-36.0, -39.0];
  const zKeep = -42.0;

  // 1. Ceremonial Gatehouse Approach (z = -30.75 stepping up onto z = -31.5 threshold)
  add('foundation_plaza', 29.0, 0, -30.0, 0, { tier: 'stone' });
  add('stair_stone', 29.0, 0, -30.75, 0, { tier: 'stone' });
  add('brazier_standing', 27.1, 0, -30.2, 0, { tier: 'metal' });
  add('brazier_standing', 30.9, 0, -30.2, 0, { tier: 'metal' });

  // 2. Outer Gatehouse & South Curtain Line (z = -33.0, front face at z = -31.5)
  // Central Gate passage bay (x = 29.0)
  add('foundation_stone', 29.0, 0, zsGate, 0, { tier: 'stone' });
  add('doorframe_double', 29.0, F_H, -31.5, 0, { tier: 'stone' });
  add('gate_portcullis', 29.0, F_H, -31.5, 0, { tier: 'metal' });
  add('floor_stone', 29.0, F_H + H, zsGate, 0, { tier: 'stone' });
  add('parapet_crenellated', 29.0, F_H + H + FL_H, -31.5, 0, { tier: 'stone' });
  add('parapet_crenellated', 29.0, F_H + H + FL_H, -34.5, Math.PI, { tier: 'stone' });
  add('banner_standard', 29.0, F_H + H + FL_H, -31.5, 0, { tier: 'wood', accent: '#1d4ed8' });

  // Twin Flanking Square Gatehouse Turrets (x = 26.0 & x = 32.0, z = -33.0)
  for (const tx of [26.0, 32.0]) {
    add('foundation_bastion', tx, 0, zsGate, 0, { tier: 'stone' });
    add('window_wall', tx, EF_H, -31.5, 0, { tier: 'stone' });
    add('window_lancet', tx, EF_H + 0.72, -31.5, 0, { tier: 'stone' });
    add('wall_stone', tx, EF_H, -34.5, Math.PI, { tier: 'stone' });
    add('wall_stone', tx - HALF, EF_H, zsGate, Math.PI * 0.5, { tier: 'stone' });
    add('wall_stone', tx + HALF, EF_H, zsGate, -Math.PI * 0.5, { tier: 'stone' });
    add('floor_stone', tx, EF_H + H, zsGate, 0, { tier: 'stone' });

    const upperY = EF_H + H + FL_H;
    add('window_wall', tx, upperY, -31.5, 0, { tier: 'stone' });
    add('window_lancet', tx, upperY + 0.72, -31.5, 0, { tier: 'stone' });
    add('wall_stone', tx, upperY, -34.5, Math.PI, { tier: 'stone' });
    add('wall_stone', tx - HALF, upperY, zsGate, Math.PI * 0.5, { tier: 'stone' });
    add('wall_stone', tx + HALF, upperY, zsGate, -Math.PI * 0.5, { tier: 'stone' });
    add('floor_stone', tx, upperY + H, zsGate, 0, { tier: 'stone' });

    const roofY = upperY + H + FL_H;
    add('roof_conical', tx, roofY, zsGate, 0, { tier: 'stone', accent: '#2563eb' });
    add('roof_spire', tx, roofY + CR_H, zsGate, 0, { tier: 'metal' });
    add('banner_standard', tx, EF_H, -31.4, 0, { tier: 'wood', accent: '#b91c1c' });
  }

  // SW & SE Bastion Corner Watchtowers (x = 23.0 & x = 35.0, z = -33.0)
  for (const [cx, isWest] of [
    [23.0, true],
    [35.0, false],
  ] as const) {
    const outerX = cx + (isWest ? -HALF : HALF);
    const outerYaw = isWest ? Math.PI * 0.5 : -Math.PI * 0.5;
    add('foundation_stone', cx, 0, zsGate, 0, { tier: 'stone' });
    add('window_wall', cx, F_H, -31.5, 0, { tier: 'stone' });
    add('window_lancet', cx, F_H + 0.72, -31.5, 0, { tier: 'stone' });
    add('wall_stone', outerX, F_H, zsGate, outerYaw, { tier: 'stone' });
    add('arch_pointed_gothic', cx, F_H, -34.5, Math.PI, { tier: 'stone' });
    add('floor_stone', cx, F_H + H, zsGate, 0, { tier: 'stone' });
    add('parapet_crenellated', cx, F_H + H + FL_H, -31.5, 0, { tier: 'stone' });
    add('parapet_crenellated', outerX, F_H + H + FL_H, zsGate, outerYaw, { tier: 'stone' });
    add('brazier_standing', cx, F_H + H + FL_H, zsGate, 0, { tier: 'metal' });
  }

  // Flanking Grand 8-Wall Octagonal Bastion Towers (West: x = 21.5 - OCT_OUTER_A, East: x = 36.5 + OCT_OUTER_A)
  for (const [octX, entryK] of [
    [Number((21.5 - OCT_OUTER_A).toFixed(4)), 4], // West tower: unobstructed South entrance (k=4)
    [Number((36.5 + OCT_OUTER_A).toFixed(4)), 4], // East tower: unobstructed South entrance (k=4)
  ] as const) {
    const octZ = -35.0;
    add('foundation_octagonal', octX, 0, octZ, 0, { tier: 'stone' });
    add('stair_spiral', octX, F_H, octZ, 0, { tier: 'stone' });

    const octUpperY = F_H + H + FL_H;
    for (let k = 0; k < 8; k++) {
      const theta = k * (Math.PI / 4);
      const wx = octX + OCT_WALL_A * Math.sin(theta);
      const wz = octZ - OCT_WALL_A * Math.cos(theta);
      const wyaw = -theta;

      if (k === entryK) {
        add('doorframe', wx, F_H, wz, wyaw, { tier: 'stone' });
        add('door_iron_fortified', wx, F_H, wz, wyaw, { tier: 'metal' });
      } else if (k % 2 === 0) {
        add('wall_arch_window', wx, F_H, wz, wyaw, { tier: 'stone' });
        add('window_shuttered', wx, F_H + 0.9, wz, wyaw, { tier: 'wood' });
      } else {
        add('wall_stone', wx, F_H, wz, wyaw, { tier: 'stone' });
      }

      if (k % 2 === 0) {
        add('window_wall', wx, octUpperY, wz, wyaw, { tier: 'stone' });
        add('window_lancet', wx, octUpperY + 0.72, wz, wyaw, { tier: 'stone' });
      } else {
        add('wall_stone', wx, octUpperY, wz, wyaw, { tier: 'stone' });
      }
    }

    add('floor_octagonal', octX, F_H + H, octZ, 0, { tier: 'stone' });
    add('floor_octagonal', octX, octUpperY + H, octZ, 0, { tier: 'stone' });
    const octRoofY = octUpperY + H + FL_H;
    add('roof_octagonal', octX, octRoofY, octZ, 0, { tier: 'stone', accent: '#1e3a8a' });
    add('roof_spire', octX, octRoofY + OCT_R_H, octZ, 0, { tier: 'metal' });
  }

  // 3. Courtyard Floor & Central Fountain (x = 23..35, z = -36..-39)
  for (const x of xs) {
    for (const z of zsYard) {
      add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  add('fountain_basin', 29.0, F_H, -36.0, 0, { tier: 'stone' });
  add('lantern_post', 26.2, F_H, -35.8, 0, { tier: 'metal' });
  add('lantern_post', 31.8, F_H, -35.8, 0, { tier: 'metal' });
  add('lantern_post', 26.2, F_H, -38.8, 0, { tier: 'metal' });
  add('lantern_post', 31.8, F_H, -38.8, 0, { tier: 'metal' });

  // 4. West & East Curtain Walls + Walkable Wall-Walks + Spiral Stair Towers
  // Curtain segments along z = -39.0 (clear of the flanking octagonal bastion towers at z = -35.0)
  for (const z of [-39.0]) {
    // West Curtain Wall + Buttress + Gargoyle
    add('wall_battlement', 21.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
    add('buttress', 21.5, F_H, z, Math.PI * 0.5, { tier: 'stone' });
    add('gargoyle_corbel', 21.22, F_H + 1.55, z, Math.PI * 0.5, { tier: 'stone' });
    // East Curtain Wall + Buttress + Gargoyle
    add('wall_battlement', 36.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
    add('buttress', 36.5, F_H, z, -Math.PI * 0.5, { tier: 'stone' });
    add('gargoyle_corbel', 36.78, F_H + 1.55, z, -Math.PI * 0.5, { tier: 'stone' });
  }
  // Spiral Stairs ascending to the walkable ramparts at z = -36.0, plus walkable bridge deck at z = -39.0
  add('stair_spiral', 23.0, F_H, -36.0, 0, { tier: 'stone' });
  add('floor_stone', 23.0, F_H + H, -36.0, 0, { tier: 'stone' });
  add('bridge_span', 23.0, F_H + H, -39.0, 0, { tier: 'stone' });
  add('parapet_crenellated', 24.5, F_H + H + FL_H, -39.0, -Math.PI * 0.5, { tier: 'stone' });

  add('stair_spiral', 35.0, F_H, -36.0, 0, { tier: 'stone' });
  add('floor_stone', 35.0, F_H + H, -36.0, 0, { tier: 'stone' });
  add('bridge_span', 35.0, F_H + H, -39.0, 0, { tier: 'stone' });
  add('parapet_crenellated', 33.5, F_H + H + FL_H, -39.0, Math.PI * 0.5, { tier: 'stone' });

  // NW & NE Corner Keep Flanking Square Towers (x = 23.0 & x = 35.0, z = -42.0)
  for (const [cx, isWest] of [
    [23.0, true],
    [35.0, false],
  ] as const) {
    const outerX = cx + (isWest ? -HALF : HALF);
    const outerYaw = isWest ? Math.PI * 0.5 : -Math.PI * 0.5;
    add('foundation_bastion', cx, 0, zKeep, 0, { tier: 'stone' });
    add('stair_spiral', cx, EF_H, zKeep, outerYaw, { tier: 'stone' });
    add('window_wall', cx, EF_H, zKeep + HALF, 0, { tier: 'stone' });
    add('window_lancet', cx, EF_H + 0.72, zKeep + HALF, 0, { tier: 'stone' });
    add('wall_stone', cx, EF_H, zKeep - HALF, Math.PI, { tier: 'stone' });
    add('wall_stone', outerX, EF_H, zKeep, outerYaw, { tier: 'stone' });
    add('floor_stone', cx, EF_H + H, zKeep, 0, { tier: 'stone' });

    const upperY = EF_H + H + FL_H;
    add('window_wall', cx, upperY, zKeep + HALF, 0, { tier: 'stone' });
    add('window_lancet', cx, upperY + 0.72, zKeep + HALF, 0, { tier: 'stone' });
    add('wall_stone', cx, upperY, zKeep - HALF, Math.PI, { tier: 'stone' });
    add('wall_stone', outerX, upperY, zKeep, outerYaw, { tier: 'stone' });
    add('floor_stone', cx, upperY + H, zKeep, 0, { tier: 'stone' });

    const roofY = upperY + H + FL_H;
    add('roof_conical', cx, roofY, zKeep, 0, { tier: 'stone', accent: '#1e3a8a' });
    add('roof_spire', cx, roofY + CR_H, zKeep, 0, { tier: 'metal' });
  }

  // 5. Multi-Tier Royal Great Hall & Keep (x = 26.0, 29.0, 32.0, z = -42.0)
  const keepXs = [26.0, 29.0, 32.0];
  for (const x of keepXs) {
    add('foundation_bastion', x, 0, zKeep, 0, { tier: 'stone' });
  }
  // Courtyard steps rising up to Keep Portal (0.65m -> 1.30m)
  add('stair_stone', 29.0, F_H, -39.75, 0, { tier: 'stone' });

  // Ground Level Keep Hall (y = 1.30m -> 3.90m)
  const ky1 = EF_H;
  const kSouthZ = zKeep + HALF; // -40.5
  const kNorthZ = zKeep - HALF; // -43.5
  const kWestX = 24.5;
  const kEastX = 33.5;

  // Keep Interior Marble & Grate Detailing + Vault Ribs + Hearth + Interior Stair
  add('floor_marble', 26.0, ky1, zKeep, 0, { tier: 'stone' });
  add('floor_marble', 29.0, ky1, zKeep, 0, { tier: 'stone' });
  add('floor_grate', 32.0, ky1, zKeep, 0, { tier: 'metal' });
  add('vault_rib', 26.0, ky1, zKeep, 0, { tier: 'stone' });
  add('vault_rib', 29.0, ky1, zKeep, 0, { tier: 'stone' });
  add('hearth_fireplace', 29.0, ky1, kNorthZ + 0.35, 0, { tier: 'stone' });
  add('stair', 32.0, ky1, zKeep, 0, { tier: 'wood' });

  // Keep South Facade (z = -40.5, facing Courtyard)
  add('window_wall', 26.0, ky1, kSouthZ, 0, { tier: 'stone' });
  add('window_lancet', 26.0, ky1 + 0.72, kSouthZ, 0, { tier: 'stone' });
  add('doorframe_double', 29.0, ky1, kSouthZ, 0, { tier: 'stone' });
  add('door_double', 29.0, ky1, kSouthZ, 0, { tier: 'wood' });
  add('window_wall', 32.0, ky1, kSouthZ, 0, { tier: 'stone' });
  add('window_lancet', 32.0, ky1 + 0.72, kSouthZ, 0, { tier: 'stone' });

  // Keep North Wall (z = -43.5) & Side Walls
  add('wall_stone', 26.0, ky1, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', 29.0, ky1, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', 32.0, ky1, kNorthZ, Math.PI, { tier: 'stone' });
  add('buttress', 26.0, ky1, kNorthZ, Math.PI, { tier: 'stone' });
  add('buttress', 32.0, ky1, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', kWestX, ky1, zKeep, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', kEastX, ky1, zKeep, -Math.PI * 0.5, { tier: 'stone' });

  // Keep Second Story & Balcony Overlook (y = 3.90 -> 4.12 -> 6.72m)
  const kf2 = ky1 + H; // 3.90m
  add('floor_marble', 26.0, kf2, zKeep, 0, { tier: 'stone' });
  add('floor_marble', 29.0, kf2, zKeep, 0, { tier: 'stone' });
  add('balcony_stone', 29.0, kf2, kSouthZ + 0.75, 0, { tier: 'stone' });

  const ky2 = kf2 + FL_H; // 4.12m
  add('window_wall_wide', 29.0, ky2, kSouthZ, 0, { tier: 'stone' });
  add('window_rose', 29.0, ky2 + 0.65, kSouthZ, 0, { tier: 'stone' });
  add('window_wall', 26.0, ky2, kSouthZ, 0, { tier: 'stone' });
  add('window_lancet', 26.0, ky2 + 0.72, kSouthZ, 0, { tier: 'stone' });
  add('window_wall', 32.0, ky2, kSouthZ, 0, { tier: 'stone' });
  add('window_lancet', 32.0, ky2 + 0.72, kSouthZ, 0, { tier: 'stone' });

  add('wall_stone', 26.0, ky2, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', 29.0, ky2, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', 32.0, ky2, kNorthZ, Math.PI, { tier: 'stone' });
  add('wall_stone', kWestX, ky2, zKeep, Math.PI * 0.5, { tier: 'stone' });
  add('wall_stone', kEastX, ky2, zKeep, -Math.PI * 0.5, { tier: 'stone' });

  // Keep Crown Deck & Pyramidal / Steep Roofs + Spire + Chimney
  const kf3 = ky2 + H; // 6.72m
  for (const x of keepXs) {
    add('floor_stone', x, kf3, zKeep, 0, { tier: 'stone' });
  }
  const kry = kf3 + FL_H; // 6.94m
  add('roof_steep', 26.0, kry, zKeep, 0, { tier: 'stone', accent: '#1e3a8a' });
  add('roof_pyramid', 29.0, kry, zKeep, 0, { tier: 'stone', accent: '#1d4ed8' });
  add('roof_spire', 29.0, kry + 1.85, zKeep, 0, { tier: 'metal' });
  add('roof_steep', 32.0, kry, zKeep, 0, { tier: 'stone', accent: '#1e3a8a' });
  add('chimney', 29.0, kry, kNorthZ + 0.45, 0, { tier: 'stone' });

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
      tierLabel: 'Castelo Modular Completo',
      description:
        'Portão fortificado com grade levadiça interativa, muralhas com caminho de ronda e contrafortes, torres cilíndricas e octogonais com escada espiral, pátio com fonte e torreão central de dois pavimentos.',
      centerX: 29.0,
      centerZ: -37.5,
      pieceCount: items.length,
      pieceBreakdown,
    },
  };
}
