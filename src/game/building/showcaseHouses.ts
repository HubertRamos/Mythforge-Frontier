import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WALL_THICKNESS,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from './buildingTypes';
import { recomputeStructuralIntegrity } from './structuralIntegrity';
import { TerrainZone } from '../core/types';
import { buildArenaCastle, CastleShowcaseSummary } from './showcaseCastle';
import {
  buildArenaCommercialCenter,
  CommercialShowcaseSummary,
} from './showcaseCommercial';

function rotateXZ(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}

export interface ShowcaseHouseSummary {
  id: 'casa_1_simples' | 'casa_2_intermediaria' | 'casa_3_sofisticada';
  title: string;
  tierLabel: string;
  description: string;
  centerX: number;
  centerZ: number;
  signX: number;
  signZ: number;
  pieceCount: number;
  pieceBreakdown: { pieceId: BuildingPieceId; name: string; count: number }[];
}

const CELL = BUILDING_CELL_SIZE; // 3.0m
const HALF = CELL * 0.5; // 1.5m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const EF_H = BUILDING_ELEVATED_FOUNDATION_HEIGHT; // 1.30m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m
const WT = BUILDING_WALL_THICKNESS; // 0.22m

interface BlueprintBuilder {
  add: (
    pieceId: BuildingPieceId,
    x: number,
    y: number,
    z: number,
    yaw?: number,
    opts?: { tier?: BuildingMaterialTier; accent?: string },
  ) => void;
  facadeOrnamentOnWall: (
    wallX: number,
    wallY: number,
    wallZ: number,
    wallYaw: number,
    opts?: { tier?: BuildingMaterialTier; accent?: string },
  ) => void;
  items: BuildingInstance[];
}

function createHouseBuilder(
  houseId: string,
  defaultTier: BuildingMaterialTier,
  defaultAccent: string,
): BlueprintBuilder {
  const items: BuildingInstance[] = [];
  let seq = 1;

  const add: BlueprintBuilder['add'] = (pieceId, x, y, z, yaw = 0, opts) => {
    const def = BUILDING_PIECES[pieceId];
    const id = `${houseId}_p${seq++}`;
    items.push({
      id,
      pieceId,
      materialTier: opts?.tier ?? defaultTier ?? def.materialTier,
      culturalAccentHex: opts?.accent ?? defaultAccent,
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
      settlementId: houseId,
    });
  };

  const facadeOrnamentOnWall: BlueprintBuilder['facadeOrnamentOnWall'] = (
    wallX,
    wallY,
    wallZ,
    wallYaw,
    opts,
  ) => {
    const off = rotateXZ(0, -(WT * 0.5 + 0.14), wallYaw);
    add('facade_ornament', wallX + off.x, wallY + 1.55, wallZ + off.z, wallYaw, opts);
  };

  return { add, facadeOrnamentOnWall, items };
}

/**
 * Casa 1 — Simples (Cabana Camponesa 2×2 · 6m × 6m)
 * Compact rural cottage showcasing basic modular assembly on Área F West.
 * Facing North (-Z) toward the courtyard arrival road.
 */
function buildCasa1Simples(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const cx = -24.0;
  const cz = 42.0;
  const b = createHouseBuilder('casa_1_simples', 'wood', '#8f5d38');

  const xs = [cx - HALF, cx + HALF]; // -25.5, -22.5
  const zs = [cz - HALF, cz + HALF]; // 40.5, 43.5

  // 2×2 Ground Foundation + Front Stone Entry Steps (-Z)
  for (const x of xs) {
    for (const z of zs) {
      b.add('foundation', x, 0, z, 0);
    }
  }
  b.add('stair_stone', xs[0], 0, zs[0] - HALF - 0.75, Math.PI, { tier: 'stone' });

  // Ground-floor Perimeter Walls (y = 0.65 -> 3.25)
  const wy = F_H;
  // North Front (z = 39.0, yaw = 0 facing -Z)
  b.add('doorframe', xs[0], wy, cz - CELL, 0);
  b.add('door', xs[0], wy, cz - CELL, 0);
  b.add('window_wall', xs[1], wy, cz - CELL, 0);
  b.add('window_small', xs[1], wy + 0.9, cz - CELL, 0);

  // South Rear (z = 45.0, yaw = Math.PI)
  b.add('wall', xs[0], wy, cz + CELL, Math.PI);
  b.add('window_wall', xs[1], wy, cz + CELL, Math.PI);
  b.add('window_small', xs[1], wy + 0.9, cz + CELL, Math.PI);

  // West Wall (x = -27.0, yaw = +Math.PI/2)
  b.add('window_wall', cx - CELL, wy, zs[0], Math.PI * 0.5);
  b.add('window_small', cx - CELL, wy + 0.9, zs[0], Math.PI * 0.5);
  b.add('wall', cx - CELL, wy, zs[1], Math.PI * 0.5);

  // East Wall (x = -21.0, yaw = -Math.PI/2)
  b.add('wall', cx + CELL, wy, zs[0], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(cx + CELL, wy, zs[0], -Math.PI * 0.5, { accent: '#4d7c3f' });
  b.add('window_wall', cx + CELL, wy, zs[1], -Math.PI * 0.5);
  b.add('window_small', cx + CELL, wy + 0.9, zs[1], -Math.PI * 0.5);

  // Ceiling Deck (y = 3.25 -> 3.47)
  const fy = wy + H;
  for (const x of xs) {
    for (const z of zs) {
      b.add('floor', x, fy, z, 0);
    }
  }

  // 4-Corner Hipped Roof (y = 3.47 -> 4.92)
  const ry = fy + FL_H;
  b.add('roof_corner', xs[0], ry, zs[0], Math.PI); // NW corner
  b.add('roof_corner', xs[1], ry, zs[0], Math.PI * 0.5); // NE corner
  b.add('roof_corner', xs[1], ry, zs[1], 0); // SE corner
  b.add('roof_corner', xs[0], ry, zs[1], -Math.PI * 0.5); // SW corner

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_1_simples',
      'Casa 1 · Simples',
      'Cabana Camponesa (2×2)',
      'Estrutura compacta com fundação de madeira, escadaria frontal, paredes enxaimel, janelas simples e telhado em quatro águas.',
      cx,
      cz,
      cx - 1.5,
      36.2,
      b.items,
    ),
  };
}

/**
 * Casa 2 — Intermediária (Residência com Varanda Coberta e Chaminé · 3×2 + Pórtico Frontal)
 * Richer mid-tier home blending masonry, lime plaster, timber porch, arched entry,
 * gable projection, ridge ornaments, and stone chimney.
 */
function buildCasa2Intermediaria(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const cx = -6.0;
  const cz = 42.0;
  const b = createHouseBuilder('casa_2_intermediaria', 'wood', '#a34a28');

  const xs = [cx - CELL, cx, cx + CELL]; // -9.0, -6.0, -3.0
  const zs = [cz - HALF, cz + HALF]; // 40.5, 43.5
  const porchZ = cz - CELL - HALF; // 37.5

  // Main 3×2 Stone Foundation + 3×1 Front Timber Veranda Deck + Center Stone Steps
  for (const x of xs) {
    for (const z of zs) {
      b.add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
    b.add('foundation', x, 0, porchZ, 0);
  }
  b.add('stair_stone', cx, 0, porchZ - HALF - 0.75, Math.PI, { tier: 'stone' });

  // Ground-floor Main Volume Walls (y = 0.65 -> 3.25)
  const wy = F_H;
  // North Wall separating house & veranda (z = 39.0, yaw = 0)
  b.add('window_wall', xs[0], wy, cz - CELL, 0);
  b.add('window_small', xs[0], wy + 0.9, cz - CELL, 0);
  b.add('doorframe', xs[1], wy, cz - CELL, 0);
  b.add('door_ornate', xs[1], wy, cz - CELL, 0);
  b.add('window_wall', xs[2], wy, cz - CELL, 0);
  b.add('window_small', xs[2], wy + 0.9, cz - CELL, 0);

  // South Rear Wall (z = 45.0, yaw = Math.PI)
  b.add('wall_stone', xs[0], wy, cz + CELL, Math.PI, { tier: 'stone' });
  b.add('window_wall_wide', xs[1], wy, cz + CELL, Math.PI);
  b.add('window_large', xs[1], wy + 0.85, cz + CELL, Math.PI);
  b.add('wall_plaster', xs[2], wy, cz + CELL, Math.PI);

  // West Wall (x = -10.5, yaw = +Math.PI/2)
  b.add('wall_stone', cx - CELL - HALF, wy, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('window_wall_wide', cx - CELL - HALF, wy, zs[1], Math.PI * 0.5);
  b.add('window_large', cx - CELL - HALF, wy + 0.85, zs[1], Math.PI * 0.5);

  // East Wall (x = -1.5, yaw = -Math.PI/2)
  b.add('wall_plaster', cx + CELL + HALF, wy, zs[0], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(cx + CELL + HALF, wy, zs[0], -Math.PI * 0.5, { accent: '#c78a32' });
  b.add('wall_stone', cx + CELL + HALF, wy, zs[1], -Math.PI * 0.5, { tier: 'stone' });

  // Veranda Front & Side Colonnette Framing (z = 36.0 & x = -10.5/-1.5)
  const frontZ = porchZ - HALF; // 36.0
  b.add('pillar', cx - CELL - HALF, wy, frontZ, 0);
  b.add('pillar', cx - HALF, wy, frontZ, 0);
  b.add('pillar', cx + HALF, wy, frontZ, 0);
  b.add('pillar', cx + CELL + HALF, wy, frontZ, 0);

  // Open Front Terrace Railings & Half-Wall Gardens + Center Stone Porch Arch
  b.add('railing', xs[0], wy, frontZ, 0);
  b.add('railing', xs[2], wy, frontZ, 0);
  b.add('half_wall', cx - CELL - HALF, wy, porchZ, Math.PI * 0.5);
  b.add('half_wall', cx + CELL + HALF, wy, porchZ, -Math.PI * 0.5);
  b.add('arch', cx, wy, frontZ, 0, { tier: 'stone' });
  b.add('beam_horizontal', xs[0], wy + H - 0.24, frontZ, 0);
  b.add('beam_horizontal', xs[2], wy + H - 0.24, frontZ, 0);
  b.add('beam_horizontal', cx - CELL - HALF, wy + H - 0.24, porchZ, Math.PI * 0.5);
  b.add('beam_horizontal', cx + CELL + HALF, wy + H - 0.24, porchZ, -Math.PI * 0.5);

  // Ceiling Slab (y = 3.25 -> 3.47) across Main 3×2 + Center Porch Bay
  const fy = wy + H;
  for (const x of xs) {
    for (const z of zs) {
      b.add('floor_stone', x, fy, z, 0, { tier: 'stone' });
    }
  }
  b.add('floor', cx, fy, porchZ, 0);

  // Main 3×2 Elaborated Hipped Roof + Ridge + Eave Trim (y = 3.47 -> 4.92)
  const ry = fy + FL_H;
  b.add('roof_corner', xs[0], ry, zs[0], Math.PI); // NW
  b.add('roof', xs[1], ry, zs[0], Math.PI); // North center
  b.add('roof_corner', xs[2], ry, zs[0], Math.PI * 0.5); // NE
  b.add('roof_corner', xs[2], ry, zs[1], 0); // SE
  b.add('roof', xs[1], ry, zs[1], 0); // South center
  b.add('roof_corner', xs[0], ry, zs[1], -Math.PI * 0.5); // SW
  b.add('roof_ridge', cx, ry + R_H, cz, 0, { tier: 'stone' });
  b.add('roof_eave', xs[0], ry, cz - CELL, Math.PI);
  b.add('roof_eave', xs[2], ry, cz - CELL, Math.PI);

  // Projecting Front Entry Gable Porch (x = -6.0, z = 37.5) enclosed front & rear
  b.add('wall_gable', cx, ry, frontZ, 0);
  b.add('wall_gable', cx, ry, cz - CELL, Math.PI);
  b.add('roof_gable', cx, ry, porchZ, 0);
  b.add('roof_ridge', cx, ry + R_H, porchZ, Math.PI * 0.5, { tier: 'stone' });

  // Stone Chimney rising cleanly from upper floor through rear-east hip slope
  b.add('chimney', xs[2], ry, zs[1], 0, { tier: 'stone' });

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_2_intermediaria',
      'Casa 2 · Intermediária',
      'Residência com Varanda (3×2 + Pórtico)',
      'Combina alvenaria e reboco enxaimel, varanda frontal com arco de pedra e balaustrada, empena em duas águas, cumeeira ornada e chaminé.',
      cx,
      cz - 1.5,
      cx,
      33.5,
      b.items,
    ),
  };
}

/**
 * Casa 3 — Sofisticada (Solar Nobre de 2 Pavimentos · 3×3 + Ala Lateral Íngreme)
 * Two-story architectural showcase utilizing elevated foundations, ornate colonnade arches,
 * double entry doors, interior staircase to a walkable upper balcony terrace, steep slate side wing,
 * cantilevered balcony, cornices, twin chimneys, and full decorative trims.
 */
function buildCasa3Sofisticada(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const cx = 14.0;
  const cz = 42.5;
  const b = createHouseBuilder('casa_3_sofisticada', 'stone', '#3f6a8c');

  const xs = [cx - CELL, cx, cx + CELL]; // 11.0, 14.0, 17.0
  const zs = [cz - HALF, cz + HALF]; // 41.0, 44.0
  const loggiaZ = cz - CELL - HALF; // 38.0
  const frontEdgeZ = loggiaZ - HALF; // 36.5
  const midEdgeZ = cz - CELL; // 39.5
  const rearEdgeZ = cz + CELL; // 45.5
  const westEdgeX = cx - CELL - HALF; // 9.5
  const eastEdgeX = cx + CELL + HALF; // 18.5
  const wingX = cx + CELL * 2; // 20.0 (East 1×1 Steep Slate Pavilion)

  // 1. Elevated Terrace Base (y = 0 -> 1.30m) + Two-Flight Ceremonial Entrance Steps
  for (const x of xs) {
    for (const z of [...zs, loggiaZ]) {
      b.add('foundation_elevated', x, 0, z, 0, { tier: 'stone' });
    }
  }
  // East Wing Stone Base (y = 0 -> 1.30m, matching main floor deck)
  b.add('foundation_elevated', wingX, 0, zs[1], 0, { tier: 'stone' });

  // Ceremonial Approach: lower stair (0 -> 0.65) -> stone landing -> upper stair (0.65 -> 1.30)
  const landingZ = frontEdgeZ - HALF; // 35.0
  b.add('foundation_stone', cx, 0, landingZ, 0, { tier: 'stone' });
  b.add('stair_stone', cx, 0, landingZ - HALF - 0.75, Math.PI, { tier: 'stone' });
  b.add('stair_stone', cx, F_H, frontEdgeZ - 0.75, Math.PI, { tier: 'stone' });

  // 2. Ground Floor Manor (y = 1.30 -> 3.90m)
  const y1 = EF_H;
  // Exterior Structural Corner Quoins on the 4 corners of the 3×2 main manor
  b.add('structural_corner', westEdgeX, y1, midEdgeZ, 0, { tier: 'stone' });
  b.add('structural_corner', eastEdgeX, y1, midEdgeZ, 0, { tier: 'stone' });
  b.add('structural_corner', eastEdgeX, y1, rearEdgeZ, 0, { tier: 'stone' });
  b.add('structural_corner', westEdgeX, y1, rearEdgeZ, 0, { tier: 'stone' });

  // Grand Front Loggia Colonnade (z = 36.5) with Arches + Ornate Columns + Parapet Railings
  b.add('column_ornate', westEdgeX, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_ornate', cx - HALF, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_ornate', cx + HALF, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_ornate', eastEdgeX, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('arch', xs[0], y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('arch', xs[1], y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('arch', xs[2], y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('railing', xs[0], y1, frontEdgeZ, 0, { tier: 'wood' });
  b.add('railing', xs[2], y1, frontEdgeZ, 0, { tier: 'wood' });
  b.add('arch', westEdgeX, y1, loggiaZ, Math.PI * 0.5, { tier: 'stone' });
  b.add('arch', eastEdgeX, y1, loggiaZ, -Math.PI * 0.5, { tier: 'stone' });

  // Main Hall Ground Facade (z = 39.5, yaw = 0)
  b.add('window_wall', xs[0], y1, midEdgeZ, 0, { tier: 'stone' });
  b.add('window_arched', xs[0], y1 + 0.9, midEdgeZ, 0, { tier: 'stone' });
  b.add('doorframe_double', xs[1], y1, midEdgeZ, 0, { tier: 'stone' });
  b.add('door_double', xs[1], y1, midEdgeZ, 0, { tier: 'wood' });
  b.add('window_wall', xs[2], y1, midEdgeZ, 0, { tier: 'stone' });
  b.add('window_arched', xs[2], y1 + 0.9, midEdgeZ, 0, { tier: 'stone' });

  // Main Hall Rear Wall (z = 45.5, yaw = Math.PI)
  b.add('wall_stone', xs[0], y1, rearEdgeZ, Math.PI, { tier: 'stone' });
  b.add('window_wall_wide', xs[1], y1, rearEdgeZ, Math.PI, { tier: 'wood' });
  b.add('window_large', xs[1], y1 + 0.85, rearEdgeZ, Math.PI, { tier: 'wood' });
  b.add('wall_stone', xs[2], y1, rearEdgeZ, Math.PI, { tier: 'stone' });

  // Main Hall Side Walls (West x = 9.5, East x = 18.5)
  b.add('window_wall', westEdgeX, y1, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('window_arched', westEdgeX, y1 + 0.9, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_stone', westEdgeX, y1, zs[1], Math.PI * 0.5, { tier: 'stone' });

  b.add('wall_stone', eastEdgeX, y1, zs[0], -Math.PI * 0.5, { tier: 'stone' });
  b.add('arch', eastEdgeX, y1, zs[1], -Math.PI * 0.5, { tier: 'stone' }); // Walkable arch into East Pavilion!

  // East 1×1 Open Stone Pavilion with Steep Slate Roof (x = 20.0, z = 44.0)
  const wingOuterX = eastEdgeX + CELL; // 21.5
  b.add('pillar_stone', wingOuterX, y1, zs[1] - HALF, 0, { tier: 'stone' });
  b.add('pillar_stone', wingOuterX, y1, zs[1] + HALF, 0, { tier: 'stone' });
  b.add('half_wall', wingX, y1, zs[1] - HALF, 0, { tier: 'stone' });
  b.add('railing', wingOuterX, y1, zs[1], -Math.PI * 0.5, { tier: 'wood' });
  b.add('half_wall', wingX, y1, zs[1] + HALF, Math.PI, { tier: 'stone' });
  b.add('beam_horizontal', wingOuterX, y1 + H - 0.24, zs[1], -Math.PI * 0.5, { tier: 'wood' });

  // Interior Staircase (East-Rear cell (17.0, 44.0) ascending North toward (17.0, 41.0))
  b.add('stair', xs[2], y1, zs[1], 0, { tier: 'wood' });

  // 3. Second Floor Slab & Belt Cornice Molding (y = 3.90 -> 4.12m)
  const f2y = y1 + H; // 3.90m
  // Main 3×2 upper floor (leaving xs[2], zs[1] open as stairwell landing!)
  for (const x of xs) {
    for (const z of zs) {
      if (x === xs[2] && z === zs[1]) continue; // Stairwell opening!
      b.add('floor', x, f2y, z, 0, { tier: 'wood' });
    }
    // Front 2nd-story open balcony terrace over colonnade!
    b.add('floor_stone', x, f2y, loggiaZ, 0, { tier: 'stone' });
  }
  // East Wing Roof Ceiling + Steep Slate Roof (leaning against 2nd-floor East wall!)
  b.add('floor_stone', wingX, f2y, zs[1], 0, { tier: 'stone' });
  b.add('roof_steep', wingX, f2y + FL_H, zs[1], Math.PI * 0.5, { tier: 'stone' });

  // Stone Belt Cornice wrapping the 2nd floor line around front & sides
  for (const x of xs) {
    b.add('cornice', x, f2y, frontEdgeZ, 0, { tier: 'stone' });
  }
  b.add('cornice', westEdgeX, f2y, loggiaZ, Math.PI * 0.5, { tier: 'stone' });
  b.add('cornice', westEdgeX, f2y, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('cornice', westEdgeX, f2y, zs[1], Math.PI * 0.5, { tier: 'stone' });
  b.add('cornice', eastEdgeX, f2y, loggiaZ, -Math.PI * 0.5, { tier: 'stone' });
  b.add('cornice', eastEdgeX, f2y, zs[0], -Math.PI * 0.5, { tier: 'stone' });

  // 4. Second Story Manor Walls & Open Terrace Gallery (y = 4.12 -> 6.72m)
  const y2 = f2y + FL_H; // 4.12m
  // Stairwell interior safety railings at (17.0, 42.5) and (15.5, 44.0)
  b.add('railing', xs[2], y2, cz, Math.PI, { tier: 'wood' });
  b.add('railing', xs[2] - HALF, y2, zs[1], Math.PI * 0.5, { tier: 'wood' });

  // Upper Terrace Balustrade & Central Portico Columns
  b.add('railing', xs[0], y2, frontEdgeZ, 0, { tier: 'wood' });
  b.add('railing', xs[1], y2, frontEdgeZ, 0, { tier: 'wood' });
  b.add('railing', xs[2], y2, frontEdgeZ, 0, { tier: 'wood' });
  b.add('railing', westEdgeX, y2, loggiaZ, Math.PI * 0.5, { tier: 'wood' });
  b.add('railing', eastEdgeX, y2, loggiaZ, -Math.PI * 0.5, { tier: 'wood' });
  b.add('column_ornate', cx - HALF, y2, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_ornate', cx + HALF, y2, frontEdgeZ, 0, { tier: 'stone' });

  // Cantilevered Side Balcony on West 2nd-Story Facade (x = 8.75, z = 41.0)
  b.add('balcony', westEdgeX - 0.75, f2y, zs[0], Math.PI * 0.5, { tier: 'wood' });
  b.add('railing', westEdgeX - 1.5, y2, zs[0], Math.PI * 0.5, { tier: 'wood' });

  // Upper Story Exterior Walls (Timber & Lime Plaster Tudor contrast)
  b.add('window_wall_wide', xs[0], y2, midEdgeZ, 0, { tier: 'wood' });
  b.add('window_large', xs[0], y2 + 0.85, midEdgeZ, 0, { tier: 'wood' });
  b.add('doorframe', xs[1], y2, midEdgeZ, 0, { tier: 'wood' });
  b.add('door_ornate', xs[1], y2, midEdgeZ, 0, { tier: 'wood' });
  b.add('window_wall_wide', xs[2], y2, midEdgeZ, 0, { tier: 'wood' });
  b.add('window_large', xs[2], y2 + 0.85, midEdgeZ, 0, { tier: 'wood' });

  // Upper Rear Wall (z = 45.5, yaw = Math.PI)
  b.add('window_wall', xs[0], y2, rearEdgeZ, Math.PI, { tier: 'wood' });
  b.add('window_arched', xs[0], y2 + 0.9, rearEdgeZ, Math.PI, { tier: 'stone' });
  b.add('wall_plaster', xs[1], y2, rearEdgeZ, Math.PI, { tier: 'wood' });
  b.facadeOrnamentOnWall(xs[1], y2, rearEdgeZ, Math.PI, { accent: '#2f658a' });
  b.add('wall_plaster', xs[2], y2, rearEdgeZ, Math.PI, { tier: 'wood' });

  // Upper Side Walls
  b.add('doorframe', westEdgeX, y2, zs[0], Math.PI * 0.5, { tier: 'wood' }); // Opens onto West Balcony!
  b.add('door_ornate', westEdgeX, y2, zs[0], Math.PI * 0.5, { tier: 'wood' });
  b.add('window_wall', westEdgeX, y2, zs[1], Math.PI * 0.5, { tier: 'wood' });
  b.add('window_arched', westEdgeX, y2 + 0.9, zs[1], Math.PI * 0.5, { tier: 'stone' });

  b.add('wall_plaster', eastEdgeX, y2, zs[0], -Math.PI * 0.5, { tier: 'wood' });
  b.facadeOrnamentOnWall(eastEdgeX, y2, zs[0], -Math.PI * 0.5, { accent: '#2f658a' });
  b.add('wall_plaster', eastEdgeX, y2, zs[1], -Math.PI * 0.5, { tier: 'wood' });

  // 5. Attic Ceiling & Grand Crown Roof (y = 6.72 -> 6.94 -> 8.39m)
  const f3y = y2 + H; // 6.72m
  for (const x of xs) {
    for (const z of zs) {
      b.add('floor', x, f3y, z, 0, { tier: 'wood' });
    }
  }
  b.add('floor', cx, f3y, loggiaZ, 0, { tier: 'wood' });

  const r2y = f3y + FL_H; // 6.94m
  b.add('roof_corner', xs[0], r2y, zs[0], Math.PI, { tier: 'wood' }); // NW
  b.add('roof', xs[1], r2y, zs[0], Math.PI, { tier: 'wood' }); // N center
  b.add('roof_corner', xs[2], r2y, zs[0], Math.PI * 0.5, { tier: 'wood' }); // NE
  b.add('roof_corner', xs[2], r2y, zs[1], 0, { tier: 'wood' }); // SE
  b.add('roof', xs[1], r2y, zs[1], 0, { tier: 'wood' }); // S center
  b.add('roof_corner', xs[0], r2y, zs[1], -Math.PI * 0.5, { tier: 'wood' }); // SW
  b.add('roof_ridge', cx, r2y + R_H, cz, 0, { tier: 'stone' });
  b.add('roof_eave', xs[0], r2y, midEdgeZ, Math.PI, { tier: 'wood' });
  b.add('roof_eave', xs[2], r2y, midEdgeZ, Math.PI, { tier: 'wood' });

  // Upper Central Portico Gable over Front Terrace (lintel beam ties ornate columns cleanly)
  b.add('beam_horizontal', cx, f3y - 0.24, frontEdgeZ, 0, { tier: 'wood' });
  b.add('wall_gable', cx, r2y, frontEdgeZ, 0, { tier: 'wood' });
  b.add('wall_gable', cx, r2y, midEdgeZ, Math.PI, { tier: 'wood' });
  b.add('roof_gable', cx, r2y, loggiaZ, 0, { tier: 'wood' });
  b.add('roof_ridge', cx, r2y + R_H, loggiaZ, Math.PI * 0.5, { tier: 'stone' });

  // Twin Masonry Chimneys emerging cleanly through the rear corner slopes
  b.add('chimney', xs[0], r2y, zs[1], 0, { tier: 'stone' });
  b.add('chimney', xs[2], r2y, zs[1], 0, { tier: 'stone' });

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_3_sofisticada',
      'Casa 3 · Sofisticada',
      'Solar Nobre (2 Pavimentos + Ala Íngreme)',
      'Residência senhorial com base elevada, escadaria dupla, colunata em arcos, porta dupla, escada interna para terraço superior, sacada em balanço, telhado íngreme de ardósia e chaminés gêmeas.',
      cx,
      cz,
      cx,
      31.5,
      b.items,
    ),
  };
}

function summarizeHouse(
  id: ShowcaseHouseSummary['id'],
  title: string,
  tierLabel: string,
  description: string,
  centerX: number,
  centerZ: number,
  signX: number,
  signZ: number,
  items: readonly BuildingInstance[],
): ShowcaseHouseSummary {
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
    id,
    title,
    tierLabel,
    description,
    centerX,
    centerZ,
    signX,
    signZ,
    pieceCount: items.length,
    pieceBreakdown,
  };
}

export interface ShowcaseBuildResult {
  structures: BuildingInstance[];
  summaries: ShowcaseHouseSummary[];
  castleSummary: CastleShowcaseSummary;
  commercialSummary: CommercialShowcaseSummary;
  unsupportedIds: string[];
}

/**
 * Generates and structurally validates the 3 demonstrative houses in Área F plus
 * the Royal Castle & integrated Commercial Center in Área G of the permanent test arena,
 * using exclusively the player's V1 72-piece modular building library.
 */
export function buildArenaShowcaseHouses(
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): ShowcaseBuildResult {
  const c1 = buildCasa1Simples();
  const c2 = buildCasa2Intermediaria();
  const c3 = buildCasa3Sofisticada();
  const castle = buildArenaCastle();
  const commercial = buildArenaCommercialCenter();

  const structures = [
    ...c1.instances,
    ...c2.instances,
    ...c3.instances,
    ...castle.instances,
    ...commercial.instances,
  ];
  const integrity = recomputeStructuralIntegrity(structures, zones, terrainHeightAt);

  return {
    structures,
    summaries: [c1.summary, c2.summary, c3.summary],
    castleSummary: castle.summary,
    commercialSummary: commercial.summary,
    unsupportedIds: integrity.unsupportedIds,
  };
}
