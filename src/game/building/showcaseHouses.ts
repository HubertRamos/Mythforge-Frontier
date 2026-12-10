import { BUILDING_PIECES, isDoorPiece } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_PLAZA_HEIGHT,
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
import {
  BronzeLanternShowcaseSummary,
  buildArenaBronzeLanternHouse,
} from './showcaseBronzeLantern';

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
const PL_H = BUILDING_PLAZA_HEIGHT; // 0.28m
const H = BUILDING_WALL_HEIGHT; // 2.60m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m
const WT = BUILDING_WALL_THICKNESS; // 0.28m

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
 * Casa 1 — Simples (Residência Camponesa Ampliada 4×2 + Varanda Frontal · 12m × 9m)
 * Centered around x = -33.5, z = 60.0 in Área F West.
 * Real walkable interior layout: Entry Living Hall + Dining Kitchen + Private Bedroom,
 * hearth fireplace, covered gable front portico + open deck porch, hipped roof + chimney.
 */
function buildCasa1Simples(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const b = createHouseBuilder('casa_1_simples', 'wood', '#8f5d38');

  // 4×2 Main Residence (12m wide × 6m deep): x = -38, -35, -32, -29; z = 58.5, 61.5
  const xs = [-38.0, -35.0, -32.0, -29.0];
  const zs = [58.5, 61.5];
  const northWallZ = 57.0;
  const midWallZ = 60.0;
  const southWallZ = 63.0;
  const westWallX = -39.5;
  const eastWallX = -27.5;
  const divWallX = -33.5; // Separates West (Bedroom/Kitchen) from East (Living/Dining Hall)
  const porchZ = 55.5;
  const porchFrontZ = 54.0;

  // Foundations + Front Porch Deck + Stone Entry Steps + Garden Lantern
  for (const x of xs) {
    for (const z of zs) {
      b.add('foundation', x, 0, z, 0);
    }
  }
  b.add('foundation', -35.0, 0, porchZ, 0);
  b.add('foundation', -32.0, 0, porchZ, 0);
  b.add('stair_stone', -32.0, 0, porchFrontZ - 0.75, Math.PI, { tier: 'stone' });
  b.add('lantern_post', -30.1, 0, porchFrontZ - 0.4, 0, { tier: 'metal' });

  const wy = F_H; // 0.65m

  // North Front Exterior Facade (z = 57.0, yaw = 0)
  b.add('window_wall', xs[0], wy, northWallZ, 0);
  b.add('window_shuttered', xs[0], wy + 0.9, northWallZ, 0);
  b.add('window_wall', xs[1], wy, northWallZ, 0);
  b.add('window_small', xs[1], wy + 0.9, northWallZ, 0);
  b.add('doorframe', xs[2], wy, northWallZ, 0);
  b.add('door', xs[2], wy, northWallZ, 0);
  b.add('window_wall_wide', xs[3], wy, northWallZ, 0);
  b.add('window_large', xs[3], wy + 0.85, northWallZ, 0);

  // South Rear Exterior Wall (z = 63.0, yaw = Math.PI)
  b.add('window_wall', xs[0], wy, southWallZ, Math.PI);
  b.add('window_small', xs[0], wy + 0.9, southWallZ, Math.PI);
  b.add('wall', xs[1], wy, southWallZ, Math.PI);
  b.add('window_wall', xs[2], wy, southWallZ, Math.PI);
  b.add('window_shuttered', xs[2], wy + 0.9, southWallZ, Math.PI);
  b.add('wall_stone', xs[3], wy, southWallZ, Math.PI, { tier: 'stone' });
  b.add('hearth_fireplace', xs[3], wy, southWallZ - 0.55, Math.PI, { tier: 'stone' });

  // West Side Wall (x = -39.5, yaw = +Math.PI/2)
  b.add('window_wall', westWallX, wy, zs[0], Math.PI * 0.5);
  b.add('window_small', westWallX, wy + 0.9, zs[0], Math.PI * 0.5);
  b.add('wall', westWallX, wy, zs[1], Math.PI * 0.5);
  b.facadeOrnamentOnWall(westWallX, wy, zs[1], Math.PI * 0.5, { accent: '#4d7c3f' });

  // East Side Wall (x = -27.5, yaw = -Math.PI/2)
  b.add('window_wall', eastWallX, wy, zs[0], -Math.PI * 0.5);
  b.add('window_small', eastWallX, wy + 0.9, zs[0], -Math.PI * 0.5);
  b.add('wall', eastWallX, wy, zs[1], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(eastWallX, wy, zs[1], -Math.PI * 0.5, { accent: '#4d7c3f' });

  // Interior Partitions dividing Living Hall, Kitchen & Private Bedroom
  b.add('doorframe', divWallX, wy, zs[0], Math.PI * 0.5); // Open passage between Hall and West side
  b.add('wall', divWallX, wy, zs[1], Math.PI * 0.5);
  b.add('doorframe', xs[1], wy, midWallZ, 0); // Doorway into private SW Bedroom (-35..-38, 61.5)
  b.add('door', xs[1], wy, midWallZ, 0);
  b.add('wall', xs[0], wy, midWallZ, 0);

  // Front Porch Framing (z = 54.0..57.0)
  b.add('pillar', -36.5, wy, porchFrontZ, 0);
  b.add('pillar', -33.5, wy, porchFrontZ, 0);
  b.add('pillar', -30.5, wy, porchFrontZ, 0);
  b.add('railing', -35.0, wy, porchFrontZ, 0);
  b.add('half_wall', -36.5, wy, porchZ, Math.PI * 0.5);
  b.add('railing', -30.5, wy, porchZ, -Math.PI * 0.5);
  b.add('beam_horizontal', -35.0, wy + H - 0.24, porchFrontZ, 0);
  b.add('beam_horizontal', -36.5, wy + H - 0.24, porchZ, Math.PI * 0.5);
  b.add('beam_horizontal', -32.0, wy + H - 0.24, porchFrontZ, 0);

  // Ceiling Deck (y = 3.25m -> 3.47m)
  const fy = wy + H;
  for (const x of xs) {
    for (const z of zs) {
      b.add('floor', x, fy, z, 0);
    }
  }
  b.add('floor', -32.0, fy, porchZ, 0); // Covered ceiling over Front Entry Portico

  // Full 4×2 Hipped Main Roof + Front Entry Gable + Stone Chimney
  const ry = fy + FL_H; // 3.47m
  b.add('roof_corner', xs[0], ry, zs[0], Math.PI); // NW
  b.add('roof', xs[1], ry, zs[0], Math.PI);
  b.add('roof', xs[2], ry, zs[0], Math.PI);
  b.add('roof_corner', xs[3], ry, zs[0], Math.PI * 0.5); // NE
  b.add('roof_corner', xs[3], ry, zs[1], 0); // SE
  b.add('roof', xs[2], ry, zs[1], 0);
  b.add('roof', xs[1], ry, zs[1], 0);
  b.add('roof_corner', xs[0], ry, zs[1], -Math.PI * 0.5); // SW

  b.add('roof_ridge', xs[1], ry + R_H, midWallZ, 0, { tier: 'stone' });
  b.add('roof_ridge', xs[2], ry + R_H, midWallZ, 0, { tier: 'stone' });
  b.add('roof_eave', xs[1], ry, northWallZ, Math.PI);
  b.add('roof_eave', xs[3], ry, northWallZ, Math.PI);

  // Projecting Front Entry Portico Gable over (-32.0, 55.5)
  b.add('wall_gable', -32.0, ry, porchFrontZ, 0);
  b.add('wall_gable', -32.0, ry, northWallZ, Math.PI);
  b.add('roof_gable', -32.0, ry, porchZ, 0);
  b.add('roof_ridge', -32.0, ry + R_H, porchZ, Math.PI * 0.5, { tier: 'stone' });

  // Masonry Chimney rising cleanly over East Living Hearth
  b.add('chimney', xs[3], ry, zs[1], 0, { tier: 'stone' });

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_1_simples',
      'Casa 1 · Simples',
      'Residência Camponesa (4×2 + Varanda)',
      'Residência térrea ampla com sala com lareira, cozinha e quarto privativo separados por paredes internas, varanda frontal coberta por pórtico em duas águas, telhado completo e chaminé.',
      -33.5,
      60.0,
      -34.5,
      47.6,
      b.items,
    ),
  };
}

/**
 * Casa 2 — Intermediária (Residência Multi-Volumes em L com Anexo e Sobrado · 15m × 12m)
 * Centered around x = -3.0, z = 62.0 in Área F Center.
 * Features: West Stone Service Annex (1-story gable), Central Reception/Dining Spine (hip + dormer),
 * East 2-Story Half-Timbered Wing with upper suite, cantilevered balcony & front arcaded veranda.
 */
function buildCasa2Intermediaria(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const b = createHouseBuilder('casa_2_intermediaria', 'wood', '#a34a28');

  // West Stone Kitchen/Bakehouse Annex: x = -9.0, z = 60.5, 63.5
  // Central Spine: x = -6.0, -3.0, 0.0; z = 60.5, 63.5
  // East 2-Story Tudor Wing: x = +3.0; z = 57.5, 60.5, 63.5
  // Front Arcaded Veranda: x = -6.0, -3.0, 0.0; z = 57.5
  const mainXs = [-6.0, -3.0, 0.0];
  const zs = [60.5, 63.5];
  const porchZ = 57.5;
  const frontEdgeZ = 56.0;
  const spineNorthZ = 59.0;
  const midZ = 62.0;
  const rearEdgeZ = 65.0;

  // 1. Foundations + Arrival Courtyard Steps + Garden Lanterns
  for (const z of zs) {
    b.add('foundation_stone', -9.0, 0, z, 0, { tier: 'stone' }); // West Stone Annex
    for (const x of mainXs) {
      b.add('foundation_stone', x, 0, z, 0, { tier: 'stone' });
    }
  }
  for (const x of mainXs) {
    b.add('foundation', x, 0, porchZ, 0); // Front Timber Veranda
  }
  for (const z of [57.5, 60.5, 63.5]) {
    b.add('foundation_stone', 3.0, 0, z, 0, { tier: 'stone' }); // East 2-Story Wing
  }
  b.add('stair_stone', -3.0, 0, frontEdgeZ - 0.75, Math.PI, { tier: 'stone' });
  b.add('lantern_post', -4.8, 0, frontEdgeZ - 0.4, 0, { tier: 'metal' });
  b.add('lantern_post', -1.2, 0, frontEdgeZ - 0.4, 0, { tier: 'metal' });

  const wy1 = F_H; // 0.65m

  // 2. Ground Floor Interior & Perimeter Walls
  // West Stone Service Annex (x = -9.0, z = 60.5..63.5)
  b.add('wall_arch_window', -9.0, wy1, spineNorthZ, 0, { tier: 'stone' });
  b.add('window_shuttered', -9.0, wy1 + 0.9, spineNorthZ, 0);
  b.add('wall_stone', -9.0, wy1, rearEdgeZ, Math.PI, { tier: 'stone' });
  b.add('hearth_fireplace', -9.0, wy1, rearEdgeZ - 0.55, Math.PI, { tier: 'stone' });
  b.add('window_wall', -10.5, wy1, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('window_arched', -10.5, wy1 + 0.9, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_stone', -10.5, wy1, zs[1], Math.PI * 0.5, { tier: 'stone' });
  b.facadeOrnamentOnWall(-10.5, wy1, zs[1], Math.PI * 0.5, { accent: '#c78a32' });
  // Passage between West Annex and Central Kitchen (x = -7.5)
  b.add('doorframe', -7.5, wy1, zs[0], Math.PI * 0.5);
  b.add('wall_stone', -7.5, wy1, zs[1], Math.PI * 0.5, { tier: 'stone' });

  // Central Spine Front Wall facing Veranda (z = 59.0)
  b.add('window_wall', -6.0, wy1, spineNorthZ, 0);
  b.add('window_shuttered', -6.0, wy1 + 0.9, spineNorthZ, 0);
  b.add('doorframe_double', -3.0, wy1, spineNorthZ, 0, { tier: 'stone' });
  b.add('door_double', -3.0, wy1, spineNorthZ, 0);
  b.add('window_wall', 0.0, wy1, spineNorthZ, 0);
  b.add('window_shuttered', 0.0, wy1 + 0.9, spineNorthZ, 0);

  // Central Spine Rear Wall (z = 65.0)
  b.add('wall_plaster', -6.0, wy1, rearEdgeZ, Math.PI);
  b.add('window_wall_wide', -3.0, wy1, rearEdgeZ, Math.PI);
  b.add('window_large', -3.0, wy1 + 0.85, rearEdgeZ, Math.PI);
  b.add('wall_stone', 0.0, wy1, rearEdgeZ, Math.PI, { tier: 'stone' });
  b.add('hearth_fireplace', -3.0, wy1, zs[1] + 1.0, Math.PI, { tier: 'stone' });

  // Interior Partition splitting Kitchen (-6.0) from Living Reception (-3.0 & 0.0)
  b.add('arch', -4.5, wy1, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall', -4.5, wy1, zs[1], Math.PI * 0.5);

  // East 2-Story Tudor Wing (x = 3.0, z = 57.5, 60.5, 63.5)
  // Front North wall at z = 56.0
  b.add('window_wall_wide', 3.0, wy1, frontEdgeZ, 0);
  b.add('window_large', 3.0, wy1 + 0.85, frontEdgeZ, 0);
  // East exterior wall at x = 4.5
  b.add('window_wall', 4.5, wy1, porchZ, -Math.PI * 0.5);
  b.add('window_arched', 4.5, wy1 + 0.9, porchZ, -Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_timber_tudor', 4.5, wy1, zs[0], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(4.5, wy1, zs[0], -Math.PI * 0.5, { accent: '#c78a32' });
  b.add('window_wall', 4.5, wy1, zs[1], -Math.PI * 0.5);
  b.add('window_shuttered', 4.5, wy1 + 0.9, zs[1], -Math.PI * 0.5);
  // Rear South wall at z = 65.0
  b.add('wall_stone', 3.0, wy1, rearEdgeZ, Math.PI, { tier: 'stone' });
  // Passage between Central Spine and East Wing along x = 1.5
  b.add('arch', 1.5, wy1, porchZ, -Math.PI * 0.5, { tier: 'stone' }); // Side door from Veranda into East Parlor!
  b.add('arch', 1.5, wy1, zs[0], -Math.PI * 0.5, { tier: 'stone' });
  b.add('wall', 1.5, wy1, zs[1], -Math.PI * 0.5);

  // Interior Staircase in East Wing Rear (3.0, 63.5) ascending North toward (3.0, 60.5)
  b.add('stair', 3.0, wy1, zs[1], 0);

  // Front Arcaded Veranda Framing (x = -6, -3, 0; z = 56.0..59.0)
  b.add('pillar_stone', -7.5, wy1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('pillar_stone', -4.5, wy1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('pillar_stone', -1.5, wy1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('railing', -6.0, wy1, frontEdgeZ, 0);
  b.add('half_wall', -7.5, wy1, porchZ, Math.PI * 0.5, { tier: 'stone' });
  b.add('arch', -3.0, wy1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('railing', 0.0, wy1, frontEdgeZ, 0);
  b.add('beam_horizontal', -6.0, wy1 + H - 0.24, frontEdgeZ, 0);
  b.add('beam_horizontal', 0.0, wy1 + H - 0.24, frontEdgeZ, 0);
  b.add('beam_horizontal', -7.5, wy1 + H - 0.24, porchZ, Math.PI * 0.5);

  // 3. Ceiling / 2nd-Story Floor Slabs (y = 3.25m -> 3.47m)
  const fy2 = wy1 + H;
  for (const z of zs) {
    b.add('floor_stone', -9.0, fy2, z, 0, { tier: 'stone' });
    for (const x of mainXs) {
      b.add('floor_stone', x, fy2, z, 0, { tier: 'stone' });
    }
  }
  b.add('floor', -3.0, fy2, porchZ, 0); // Center veranda ceiling deck
  b.add('floor', 3.0, fy2, porchZ, 0);
  b.add('floor', 3.0, fy2, zs[0], 0); // Landing at top of stair (3.0, 63.5 left open!)
  b.add('cornice', 3.0, fy2, frontEdgeZ, 0, { tier: 'stone' });

  // Roofs over 1-Story Volumes (y = 3.47m)
  const ry1 = fy2 + FL_H; // 3.47m
  // West Stone Service Annex Gable Roof (running N-S at x = -9.0, z = 60.5..63.5)
  b.add('wall_gable', -9.0, ry1, spineNorthZ, 0, { tier: 'stone' });
  b.add('wall_gable', -9.0, ry1, rearEdgeZ, Math.PI, { tier: 'stone' });
  b.add('roof_gable', -9.0, ry1, zs[0], 0, { tier: 'stone', accent: '#64748b' });
  b.add('roof_gable', -9.0, ry1, zs[1], 0, { tier: 'stone', accent: '#64748b' });
  b.add('roof_ridge', -9.0, ry1 + R_H, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('roof_ridge', -9.0, ry1 + R_H, zs[1], Math.PI * 0.5, { tier: 'stone' });
  b.add('chimney', -9.0, ry1, zs[1], 0, { tier: 'stone' });

  // Central Spine 3×2 Main Hipped Roof + Front Portico Gable + Dormer
  b.add('roof_corner', -6.0, ry1, zs[0], Math.PI); // NW
  b.add('roof', -3.0, ry1, zs[0], Math.PI);
  b.add('roof_corner', 0.0, ry1, zs[0], Math.PI * 0.5); // NE
  b.add('roof_corner', 0.0, ry1, zs[1], 0); // SE
  b.add('roof', -3.0, ry1, zs[1], 0);
  b.add('roof_corner', -6.0, ry1, zs[1], -Math.PI * 0.5); // SW
  b.add('roof_ridge', -3.0, ry1 + R_H, midZ, 0, { tier: 'stone' });
  b.add('roof_eave', -6.0, ry1, spineNorthZ, Math.PI);
  b.add('roof_eave', 0.0, ry1, spineNorthZ, Math.PI);
  b.add('roof_dormer', -6.0, ry1, zs[0], Math.PI); // North attic dormer window

  // Central Projecting Front Portico Gable (-3.0, 57.5)
  b.add('wall_gable', -3.0, ry1, frontEdgeZ, 0);
  b.add('wall_gable', -3.0, ry1, spineNorthZ, Math.PI);
  b.add('roof_gable', -3.0, ry1, porchZ, 0);
  b.add('roof_ridge', -3.0, ry1 + R_H, porchZ, Math.PI * 0.5, { tier: 'stone' });
  b.add('chimney', -3.0, ry1, zs[1], 0, { tier: 'stone' });

  // 4. Second-Story East Wing Suite (x = 3.0, z = 57.5..63.5, y = 3.47m -> 6.07m)
  const wy2 = fy2 + FL_H; // 3.47m
  b.add('doorframe', 3.0, wy2, frontEdgeZ, 0); // Opens onto Front Cantilevered Balcony
  b.add('door_ornate', 3.0, wy2, frontEdgeZ, 0);
  b.add('balcony', 3.0, fy2, frontEdgeZ - 0.75, 0);
  b.add('railing', 3.0, wy2, frontEdgeZ - 1.5, 0);

  b.add('window_wall', 4.5, wy2, porchZ, -Math.PI * 0.5);
  b.add('window_shuttered', 4.5, wy2 + 0.9, porchZ, -Math.PI * 0.5);
  b.add('wall_timber_tudor', 4.5, wy2, zs[0], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(4.5, wy2, zs[0], -Math.PI * 0.5, { accent: '#c78a32' });
  b.add('window_wall', 4.5, wy2, zs[1], -Math.PI * 0.5);
  b.add('window_small', 4.5, wy2 + 0.9, zs[1], -Math.PI * 0.5);

  b.add('window_wall', 3.0, wy2, rearEdgeZ, Math.PI);
  b.add('window_small', 3.0, wy2 + 0.9, rearEdgeZ, Math.PI);

  b.add('window_wall', 1.5, wy2, porchZ, Math.PI * 0.5);
  b.add('window_small', 1.5, wy2 + 0.9, porchZ, Math.PI * 0.5);
  b.add('wall_plaster', 1.5, wy2, zs[0], Math.PI * 0.5);
  b.add('wall_plaster', 1.5, wy2, zs[1], Math.PI * 0.5);
  // Stairwell interior railing at (3.0, 62.0)
  b.add('railing', 3.0, wy2, midZ, 0);

  // Upper East Wing Roof (y = 6.07 -> 6.29 -> 7.74m)
  const fy3 = wy2 + H;
  for (const z of [57.5, 60.5, 63.5]) {
    b.add('floor', 3.0, fy3, z, 0);
  }
  const ry2 = fy3 + FL_H;
  b.add('wall_gable', 3.0, ry2, frontEdgeZ, 0);
  b.add('wall_gable', 3.0, ry2, rearEdgeZ, Math.PI);
  for (const z of [57.5, 60.5, 63.5]) {
    b.add('roof_gable', 3.0, ry2, z, 0);
    b.add('roof_ridge', 3.0, ry2 + R_H, z, Math.PI * 0.5, { tier: 'stone' });
  }

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_2_intermediaria',
      'Casa 2 · Intermediária',
      'Residência em L com Anexo e Sobrado',
      'Composição arquitetônica em três volumes: anexo de cozinha em pedra, corpo central com varanda em arco e mansarda, e ala leste de dois pavimentos em enxaimel com sacada em balanço.',
      -3.0,
      61.0,
      -5.5,
      48.2,
      b.items,
    ),
  };
}

/**
 * Casa 3 — Sofisticada (Solar Nobre de 2 Pavimentos com Duas Alas · 21m × 15m)
 * Centered around x = +31.0, z = 62.0 in Área F East.
 * Preserves pure residential villa character at grand estate scale:
 * - Elevated 1.30m plinth + garden fountain courtyard + ceremonial double stairs
 * - Grand Colonnaded Marble Loggia (z = 56.0) + Central 2-Story Reception & Suites (3×2)
 * - West 2-Story Guest & Study Wing (2×2) with cross-gable roof & upper balcony
 * - East 1.5-Story Dining Pavilion & Tea Salon (2×2) with steep slate lean-to & gable roofs
 */
function buildCasa3Sofisticada(): { instances: BuildingInstance[]; summary: ShowcaseHouseSummary } {
  const b = createHouseBuilder('casa_3_sofisticada', 'stone', '#3f6a8c');

  const centerXs = [28.0, 31.0, 34.0]; // Main 3×2 Villa Spine
  const westXs = [22.0, 25.0]; // West 2-Story Guest Wing
  const eastXs = [37.0, 40.0]; // East 1.5-Story Dining Wing
  const zs = [59.0, 62.0]; // Main depth (6m)
  const loggiaZ = 56.0;
  const frontEdgeZ = 54.5;
  const northHallZ = 57.5;
  const midHallZ = 60.5;
  const southRearZ = 63.5;
  const westOuterX = 20.5;
  const westInnerX = 26.5;
  const eastInnerX = 35.5;
  const eastOuterX = 41.5;

  // 1. Garden Plaza Forecourt & Elevated Villa Plinth (y = 0 -> 1.30m)
  for (const x of [28.0, 31.0, 34.0]) {
    b.add('foundation_plaza', x, 0, 50.0, 0, { tier: 'stone' });
    b.add('foundation_plaza', x, 0, 53.0, 0, { tier: 'stone' });
  }
  b.add('fountain_basin', 31.0, PL_H, 50.0, 0, { tier: 'stone' });
  b.add('lantern_post', 28.4, PL_H, 50.2, 0, { tier: 'metal' });
  b.add('lantern_post', 33.6, PL_H, 50.2, 0, { tier: 'metal' });

  for (const x of [...westXs, ...centerXs, ...eastXs]) {
    for (const z of zs) {
      b.add('foundation_elevated', x, 0, z, 0, { tier: 'stone' });
    }
  }
  for (const x of centerXs) {
    b.add('foundation_elevated', x, 0, loggiaZ, 0, { tier: 'stone' });
    b.add('foundation_elevated', x, 0, 65.0, 0, { tier: 'stone' }); // Rear Garden Terrace
  }
  b.add('foundation_elevated', 37.0, 0, loggiaZ, 0, { tier: 'stone' }); // East Front Terrace Side Bay

  // Ceremonial Two-Flight Approach Steps (0 -> 0.65 -> 1.30m)
  b.add('foundation_stone', 31.0, 0, 53.0, 0, { tier: 'stone' });
  b.add('stair_stone', 31.0, 0, 50.75, Math.PI, { tier: 'stone' });
  b.add('stair_stone', 31.0, F_H, 53.75, Math.PI, { tier: 'stone' });
  b.add('brazier_standing', 28.4, PL_H, 53.2, 0, { tier: 'metal' });
  b.add('brazier_standing', 33.6, PL_H, 53.2, 0, { tier: 'metal' });

  // 2. Ground Floor Manor (y1 = 1.30m -> 3.90m)
  const y1 = EF_H;
  b.add('structural_corner', westOuterX, y1, northHallZ, 0, { tier: 'stone' });
  b.add('structural_corner', westOuterX, y1, southRearZ, 0, { tier: 'stone' });
  b.add('structural_corner', eastOuterX, y1, northHallZ, 0, { tier: 'stone' });
  b.add('structural_corner', eastOuterX, y1, southRearZ, 0, { tier: 'stone' });

  // Grand Front Loggia Colonnade (z = 54.5..57.5)
  b.add('column_marble', 26.5, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_marble', 29.5, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_marble', 32.5, y1, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_marble', 35.5, y1, frontEdgeZ, 0, { tier: 'stone' });
  for (const x of centerXs) {
    b.add('arch', x, y1, frontEdgeZ, 0, { tier: 'stone' });
  }
  b.add('railing', 28.0, y1, frontEdgeZ, 0);
  b.add('railing', 34.0, y1, frontEdgeZ, 0);
  b.add('arch', 26.5, y1, loggiaZ, Math.PI * 0.5, { tier: 'stone' });
  b.add('arch', 35.5, y1, loggiaZ, -Math.PI * 0.5, { tier: 'stone' });
  // East Side Entry Terrace Balustrade (x = 37.0, z = 56.0)
  b.add('railing', 37.0, y1, frontEdgeZ, 0);
  b.add('railing', 38.5, y1, loggiaZ, -Math.PI * 0.5);

  // Central Villa Reception & Marble Floors
  for (const x of centerXs) {
    for (const z of zs) {
      b.add('floor_marble', x, y1, z, 0, { tier: 'stone' });
    }
  }
  b.add('window_wall', 28.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('window_arched', 28.0, y1 + 0.9, northHallZ, 0, { tier: 'stone' });
  b.add('doorframe_double', 31.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('door_double', 31.0, y1, northHallZ, 0);
  b.add('window_wall', 34.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('window_arched', 34.0, y1 + 0.9, northHallZ, 0, { tier: 'stone' });

  // Central Rear Facade opening to South Garden Terrace (z = 63.5..66.5)
  b.add('window_wall_wide', 28.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('window_large', 28.0, y1 + 0.85, southRearZ, Math.PI);
  b.add('doorframe', 31.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('door_ornate', 31.0, y1, southRearZ, Math.PI);
  b.add('wall_stone', 34.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  // Rear Terrace Railings (z = 66.5)
  for (const x of centerXs) {
    b.add('railing', x, y1, 66.5, Math.PI);
  }
  b.add('railing', 26.5, y1, 65.0, Math.PI * 0.5);
  b.add('railing', 35.5, y1, 65.0, -Math.PI * 0.5);

  // Interior Wing Connectors (open walkable arches at x = 26.5 & x = 35.5!)
  b.add('arch', westInnerX, y1, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_stone', westInnerX, y1, zs[1], Math.PI * 0.5, { tier: 'stone' });
  b.add('arch', eastInnerX, y1, zs[0], -Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_stone', eastInnerX, y1, zs[1], -Math.PI * 0.5, { tier: 'stone' });

  // Grand Staircase in Central Rear-East (34.0, 62.0) + Secondary Stair in West Wing (22.0, 62.0)
  b.add('stair_grand', 34.0, y1, zs[1], 0, { tier: 'stone' });
  b.add('stair', 22.0, y1, zs[1], 0);

  // West 2-Story Wing Ground Study & Library (x = 22, 25; z = 59, 62)
  b.add('wall_arch_window', 22.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('window_shuttered', 22.0, y1 + 0.9, northHallZ, 0);
  b.add('wall_arch_window', 25.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('window_arched', 25.0, y1 + 0.9, northHallZ, 0, { tier: 'stone' });
  b.add('wall_stone', 22.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('window_wall_wide', 25.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('window_large', 25.0, y1 + 0.85, southRearZ, Math.PI);
  b.add('window_wall', westOuterX, y1, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('window_arched', westOuterX, y1 + 0.9, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_stone', westOuterX, y1, zs[1], Math.PI * 0.5, { tier: 'stone' });
  b.add('hearth_fireplace', westOuterX + 0.55, y1, zs[1], -Math.PI * 0.5, { tier: 'stone' });

  // East 1.5-Story Dining Salon & Tea Pavilion (x = 37, 40; z = 59, 62)
  b.add('doorframe', 37.0, y1, northHallZ, 0, { tier: 'stone' }); // Opens to East Side Terrace
  b.add('door_ornate', 37.0, y1, northHallZ, 0);
  b.add('window_wall_wide', 40.0, y1, northHallZ, 0, { tier: 'stone' });
  b.add('window_large', 40.0, y1 + 0.85, northHallZ, 0);
  b.add('window_wall', 37.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('window_arched', 37.0, y1 + 0.9, southRearZ, Math.PI, { tier: 'stone' });
  b.add('wall_stone', 40.0, y1, southRearZ, Math.PI, { tier: 'stone' });
  b.add('window_wall', eastOuterX, y1, zs[0], -Math.PI * 0.5, { tier: 'stone' });
  b.add('window_shuttered', eastOuterX, y1 + 0.9, zs[0], -Math.PI * 0.5);
  b.add('wall_stone', eastOuterX, y1, zs[1], -Math.PI * 0.5, { tier: 'stone' });
  b.add('hearth_fireplace', eastOuterX - 0.55, y1, zs[1], Math.PI * 0.5, { tier: 'stone' });

  // 3. Second Floor Deck & Stone Cornice Belt (y = 3.90m -> 4.12m)
  const f2y = y1 + H; // 3.90m
  for (const x of centerXs) {
    for (const z of zs) {
      if (x === 34.0 && z === zs[1]) continue; // Grand Stairwell opening
      b.add('floor_marble', x, f2y, z, 0, { tier: 'stone' });
    }
    b.add('floor_stone', x, f2y, loggiaZ, 0, { tier: 'stone' }); // Front Upper Balcony Terrace
    b.add('cornice', x, f2y, frontEdgeZ, 0, { tier: 'stone' });
  }
  for (const x of westXs) {
    for (const z of zs) {
      if (x === 22.0 && z === zs[1]) continue; // West Stairwell opening
      b.add('floor', x, f2y, z, 0);
    }
    b.add('cornice', x, f2y, northHallZ, 0, { tier: 'stone' });
  }
  for (const x of eastXs) {
    for (const z of zs) {
      b.add('floor_stone', x, f2y, z, 0, { tier: 'stone' }); // East Pavilion ceiling under hipped slate roof
    }
    b.add('cornice', x, f2y, northHallZ, 0, { tier: 'stone' });
  }

  // East 1.5-Story Pavilion Steep Slate Roof (y = 4.12m -> 5.57m / 6.27m)
  const y2 = f2y + FL_H; // 4.12m
  b.add('roof_corner', 37.0, y2, zs[0], Math.PI); // NW? No, East Wing connects to 2nd-story wall on West (x=35.5)!
  // So 2×2 hipped or East-sloping gable? A 2×2 hip where West (x=37) meets x=35.5 wall:
  // roof_steep sloping East (yaw = +Math.PI/2) on x=37 & 40? Better: North & South roofs at (40,59/62) + ridge at x=37..40:
  // Easiest zero-gap 2×2 East Pavilion roof: East-West ridge with roof_corner on NE(40,59) & SE(40,62) and roof on NW(37,59) & SW(37,62)!
  // Let's check: at (37, 59), roof(yaw=Math.PI) slopes North; at (37, 62), roof(yaw=0) slopes South; both meet East corners!
  // Wait: the 4-piece already-added roof_corner(37,59) above — remove that duplicate line cleanly and place clean ridge!
  b.items.pop();
  b.add('roof', 37.0, y2, zs[0], Math.PI); // North slope
  b.add('roof_corner', 40.0, y2, zs[0], Math.PI * 0.5); // NE hip corner
  b.add('roof_corner', 40.0, y2, zs[1], 0); // SE hip corner
  b.add('roof', 37.0, y2, zs[1], 0); // South slope
  b.add('roof_ridge', 37.0, y2 + R_H, midHallZ, 0, { tier: 'stone' });
  b.add('chimney', 40.0, y2, zs[1], 0, { tier: 'stone' });

  // 4. Second Story Suites, Terrace Galleries & Balconies (y2 = 4.12m -> 6.72m)
  // Stairwell guard railings
  b.add('railing', 34.0, y2, midHallZ, Math.PI);
  b.add('railing', 32.5, y2, zs[1], Math.PI * 0.5);
  b.add('railing', 22.0, y2, midHallZ, Math.PI);
  b.add('railing', 23.5, y2, zs[1], -Math.PI * 0.5);

  // Front Upper Terrace Balustrade + Portico Columns
  for (const x of centerXs) {
    b.add('railing', x, y2, frontEdgeZ, 0);
  }
  b.add('railing', 26.5, y2, loggiaZ, Math.PI * 0.5);
  b.add('railing', 35.5, y2, loggiaZ, -Math.PI * 0.5);
  b.add('column_marble', 29.5, y2, frontEdgeZ, 0, { tier: 'stone' });
  b.add('column_marble', 32.5, y2, frontEdgeZ, 0, { tier: 'stone' });
  b.add('beam_horizontal', 31.0, y2 + H - 0.24, frontEdgeZ, 0);

  // Central Upper Hall Facade (x = 28, 31, 34)
  b.add('window_wall_wide', 28.0, y2, northHallZ, 0);
  b.add('window_large', 28.0, y2 + 0.85, northHallZ, 0);
  b.add('doorframe_double', 31.0, y2, northHallZ, 0, { tier: 'stone' });
  b.add('door_double', 31.0, y2, northHallZ, 0);
  b.add('window_wall_wide', 34.0, y2, northHallZ, 0);
  b.add('window_large', 34.0, y2 + 0.85, northHallZ, 0);

  // Central Upper Rear Facade + Master Suite Stone Balcony (31.0, 64.25)
  b.add('window_wall', 28.0, y2, southRearZ, Math.PI);
  b.add('window_arched', 28.0, y2 + 0.9, southRearZ, Math.PI, { tier: 'stone' });
  b.add('doorframe', 31.0, y2, southRearZ, Math.PI);
  b.add('door_ornate', 31.0, y2, southRearZ, Math.PI);
  b.add('balcony_stone', 31.0, f2y, southRearZ + 0.75, Math.PI, { tier: 'stone' });
  b.add('wall_timber_tudor', 34.0, y2, southRearZ, Math.PI);
  b.facadeOrnamentOnWall(34.0, y2, southRearZ, Math.PI, { accent: '#2f658a' });

  // Central Upper East Wall (rising clear above East Wing roof) & Interior Passage West (x = 26.5)
  b.add('wall_timber_tudor', eastInnerX, y2, zs[0], -Math.PI * 0.5);
  b.facadeOrnamentOnWall(eastInnerX, y2, zs[0], -Math.PI * 0.5, { accent: '#2f658a' });
  b.add('wall_plaster', eastInnerX, y2, zs[1], -Math.PI * 0.5);
  b.add('arch', westInnerX, y2, zs[0], Math.PI * 0.5, { tier: 'stone' });
  b.add('wall_plaster', westInnerX, y2, zs[1], Math.PI * 0.5);

  // West Upper Suite (x = 22, 25; z = 59, 62) + Cantilevered West Balcony
  b.add('window_wall', 22.0, y2, northHallZ, 0);
  b.add('window_shuttered', 22.0, y2 + 0.9, northHallZ, 0);
  b.add('window_wall', 25.0, y2, northHallZ, 0);
  b.add('window_arched', 25.0, y2 + 0.9, northHallZ, 0, { tier: 'stone' });
  b.add('wall_plaster', 22.0, y2, southRearZ, Math.PI);
  b.add('window_wall', 25.0, y2, southRearZ, Math.PI);
  b.add('window_shuttered', 25.0, y2 + 0.9, southRearZ, Math.PI);
  b.add('doorframe', westOuterX, y2, zs[0], Math.PI * 0.5);
  b.add('door_ornate', westOuterX, y2, zs[0], Math.PI * 0.5);
  b.add('balcony', westOuterX - 0.75, f2y, zs[0], Math.PI * 0.5);
  b.add('railing', westOuterX - 1.5, y2, zs[0], Math.PI * 0.5);
  b.add('wall_timber_tudor', westOuterX, y2, zs[1], Math.PI * 0.5);
  b.facadeOrnamentOnWall(westOuterX, y2, zs[1], Math.PI * 0.5, { accent: '#2f658a' });

  // 5. Attic Ceiling & Grand Crown Roofs (y = 6.72m -> 6.94m -> 8.39m)
  const f3y = y2 + H; // 6.72m
  for (const x of [...westXs, ...centerXs]) {
    for (const z of zs) {
      b.add('floor', x, f3y, z, 0);
    }
  }
  b.add('floor', 31.0, f3y, loggiaZ, 0);

  const r2y = f3y + FL_H; // 6.94m
  // 5×2 Continuous Estate Hipped Roof spanning West Wing + Central Manor (x = 22..34)
  b.add('roof_corner', 22.0, r2y, zs[0], Math.PI); // NW corner
  b.add('roof', 25.0, r2y, zs[0], Math.PI);
  b.add('roof', 28.0, r2y, zs[0], Math.PI);
  b.add('roof', 31.0, r2y, zs[0], Math.PI);
  b.add('roof_corner', 34.0, r2y, zs[0], Math.PI * 0.5); // NE corner
  b.add('roof_corner', 34.0, r2y, zs[1], 0); // SE corner
  b.add('roof', 31.0, r2y, zs[1], 0);
  b.add('roof', 28.0, r2y, zs[1], 0);
  b.add('roof', 25.0, r2y, zs[1], 0);
  b.add('roof_corner', 22.0, r2y, zs[1], -Math.PI * 0.5); // SW corner

  for (const x of [25.0, 28.0, 31.0]) {
    b.add('roof_ridge', x, r2y + R_H, midHallZ, 0, { tier: 'stone' });
  }
  b.add('roof_eave', 28.0, r2y, northHallZ, Math.PI);
  b.add('roof_eave', 34.0, r2y, northHallZ, Math.PI);
  b.add('roof_dormer', 25.0, r2y, zs[0], Math.PI);
  b.add('roof_dormer', 34.0, r2y, zs[0], Math.PI);

  // Upper Central Portico Gable over Front Terrace (31.0, 56.0)
  b.add('wall_gable', 31.0, r2y, frontEdgeZ, 0);
  b.add('wall_gable', 31.0, r2y, northHallZ, Math.PI);
  b.add('roof_gable', 31.0, r2y, loggiaZ, 0);
  b.add('roof_ridge', 31.0, r2y + R_H, loggiaZ, Math.PI * 0.5, { tier: 'stone' });

  // Twin Masonry Chimneys emerging along West & Central-East roof bays
  b.add('chimney', 22.0, r2y, zs[1], 0, { tier: 'stone' });
  b.add('chimney', 31.0, r2y, zs[1], 0, { tier: 'stone' });

  return {
    instances: b.items,
    summary: summarizeHouse(
      'casa_3_sofisticada',
      'Casa 3 · Sofisticada',
      'Solar Nobre (2 Pavimentos + Duas Alas)',
      'Residência senhorial ampla com praça de entrada e chafariz, colunata em mármore e arcos, salões no térreo integrados a ala de estudos oeste e pavilhão de jantar leste, escadaria nobre, terraços e sacadas no segundo pavimento e múltiplas águas de telhado.',
      31.0,
      60.5,
      27.5,
      46.2,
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
  bronzeLanternSummary: BronzeLanternShowcaseSummary;
  castleSummary: CastleShowcaseSummary;
  commercialSummary: CommercialShowcaseSummary;
  unsupportedIds: string[];
}

/**
 * Generates and structurally validates the 3 demonstrative houses + Casa da Lanterna de Bronze
 * in Área F plus the Royal Castle & integrated Commercial District in Área G of the permanent
 * test arena, using exclusively the modular building library.
 */
export function buildArenaShowcaseHouses(
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): ShowcaseBuildResult {
  const c1 = buildCasa1Simples();
  const c2 = buildCasa2Intermediaria();
  const c3 = buildCasa3Sofisticada();
  const bronzeLantern = buildArenaBronzeLanternHouse();
  const castle = buildArenaCastle();
  const commercial = buildArenaCommercialCenter();

  const structures = [
    ...c1.instances,
    ...c2.instances,
    ...c3.instances,
    ...bronzeLantern.instances,
    ...castle.instances,
    ...commercial.instances,
  ];
  const integrity = recomputeStructuralIntegrity(structures, zones, terrainHeightAt);

  return {
    structures,
    summaries: [c1.summary, c2.summary, c3.summary],
    bronzeLanternSummary: bronzeLantern.summary,
    castleSummary: castle.summary,
    commercialSummary: commercial.summary,
    unsupportedIds: integrity.unsupportedIds,
  };
}
