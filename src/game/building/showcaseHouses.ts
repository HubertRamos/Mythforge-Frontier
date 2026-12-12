import {
  BUILDING_CELL_SIZE,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from './buildingTypes';
import { recomputeStructuralIntegrity } from './structuralIntegrity';
import { getTerrainHeightAt } from '../core/math';
import { TerrainZone } from '../core/types';

function makePiece(
  id: string,
  pieceId: BuildingPieceId,
  tier: BuildingMaterialTier,
  x: number,
  y: number,
  z: number,
  yaw: number,
  culturalAccentHex: string,
  isOpen?: boolean,
): BuildingInstance {
  return {
    id,
    pieceId,
    materialTier: tier,
    position: { x, y, z },
    yaw,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
    culturalAccentHex,
    ...(isOpen !== undefined ? { isOpen } : {}),
  };
}

/**
 * Builds showcase modular residences in Área F of the Test Arena so building aesthetics,
 * doors, roofs, and interior circulation can be tested directly on the arena map.
 */
export function buildArenaShowcaseHouses(terrainZones: readonly TerrainZone[]): {
  structures: BuildingInstance[];
} {
  const structures: BuildingInstance[] = [];
  const CELL = BUILDING_CELL_SIZE;
  const HALF = CELL * 0.5;
  const F_H = BUILDING_FOUNDATION_HEIGHT;
  const W_H = BUILDING_WALL_HEIGHT;

  const h1x = -12;
  const h1z = 62;
  const h1y = getTerrainHeightAt(h1x, h1z, terrainZones);
  const h1Pieces: BuildingInstance[] = [
    makePiece('arena_sc1_f0', 'foundation_stone', 'stone', h1x - HALF, h1y, h1z, 0, '#b4533c'),
    makePiece('arena_sc1_f1', 'foundation_stone', 'stone', h1x + HALF, h1y, h1z, 0, '#b4533c'),
    makePiece('arena_sc1_st', 'stair_stone', 'stone', h1x - HALF, h1y, h1z - HALF - 0.75, Math.PI, '#b4533c'),
    makePiece('arena_sc1_df', 'doorframe', 'wood', h1x - HALF, h1y + F_H, h1z - HALF, 0, '#b4533c'),
    makePiece('arena_sc1_dr', 'door_ornate', 'wood', h1x - HALF, h1y + F_H, h1z - HALF, 0, '#b4533c', false),
    makePiece('arena_sc1_ww0', 'window_wall_wide', 'wood', h1x + HALF, h1y + F_H, h1z - HALF, 0, '#b4533c'),
    makePiece('arena_sc1_w0', 'wall_timber_tudor', 'wood', h1x - HALF, h1y + F_H, h1z + HALF, Math.PI, '#b4533c'),
    makePiece('arena_sc1_w1', 'window_wall', 'wood', h1x + HALF, h1y + F_H, h1z + HALF, Math.PI, '#b4533c'),
    makePiece('arena_sc1_w2', 'wall_stone', 'stone', h1x - CELL, h1y + F_H, h1z, Math.PI * 0.5, '#b4533c'),
    makePiece('arena_sc1_w3', 'wall_arch_window', 'stone', h1x + CELL, h1y + F_H, h1z, -Math.PI * 0.5, '#b4533c'),
    makePiece('arena_sc1_r0', 'roof_gable', 'wood', h1x - HALF, h1y + F_H + W_H, h1z, Math.PI * 0.5, '#b4533c'),
    makePiece('arena_sc1_r1', 'roof_gable', 'wood', h1x + HALF, h1y + F_H + W_H, h1z, Math.PI * 0.5, '#b4533c'),
    makePiece('arena_sc1_g0', 'wall_gable', 'wood', h1x - CELL, h1y + F_H + W_H, h1z, Math.PI * 0.5, '#b4533c'),
    makePiece('arena_sc1_g1', 'wall_gable', 'wood', h1x + CELL, h1y + F_H + W_H, h1z, -Math.PI * 0.5, '#b4533c'),
  ];
  recomputeStructuralIntegrity(h1Pieces, terrainZones);
  structures.push(...h1Pieces);

  const h2x = 12;
  const h2z = 62;
  const h2y = getTerrainHeightAt(h2x, h2z, terrainZones);
  const h2Pieces: BuildingInstance[] = [
    makePiece('arena_sc2_f0', 'foundation', 'wood', h2x, h2y, h2z - HALF, 0, '#475c7a'),
    makePiece('arena_sc2_f1', 'foundation', 'wood', h2x, h2y, h2z + HALF, 0, '#475c7a'),
    makePiece('arena_sc2_st', 'stair_stone', 'stone', h2x, h2y, h2z - CELL - 0.75, Math.PI, '#475c7a'),
    makePiece('arena_sc2_df', 'doorframe_double', 'wood', h2x, h2y + F_H, h2z - CELL, 0, '#475c7a'),
    makePiece('arena_sc2_dr', 'door_double', 'wood', h2x, h2y + F_H, h2z - CELL, 0, '#475c7a', false),
    makePiece('arena_sc2_w0', 'wall_plaster', 'wood', h2x, h2y + F_H, h2z + CELL, Math.PI, '#475c7a'),
    makePiece('arena_sc2_w1', 'window_wall', 'wood', h2x - HALF, h2y + F_H, h2z - HALF, Math.PI * 0.5, '#475c7a'),
    makePiece('arena_sc2_w2', 'wall_timber_tudor', 'wood', h2x - HALF, h2y + F_H, h2z + HALF, Math.PI * 0.5, '#475c7a'),
    makePiece('arena_sc2_w3', 'window_wall', 'wood', h2x + HALF, h2y + F_H, h2z - HALF, -Math.PI * 0.5, '#475c7a'),
    makePiece('arena_sc2_w4', 'wall_timber_tudor', 'wood', h2x + HALF, h2y + F_H, h2z + HALF, -Math.PI * 0.5, '#475c7a'),
    makePiece('arena_sc2_r0', 'roof_gable', 'wood', h2x, h2y + F_H + W_H, h2z - HALF, 0, '#475c7a'),
    makePiece('arena_sc2_r1', 'roof_gable', 'wood', h2x, h2y + F_H + W_H, h2z + HALF, 0, '#475c7a'),
    makePiece('arena_sc2_g0', 'wall_gable', 'wood', h2x, h2y + F_H + W_H, h2z - CELL, 0, '#475c7a'),
    makePiece('arena_sc2_g1', 'wall_gable', 'wood', h2x, h2y + F_H + W_H, h2z + CELL, Math.PI, '#475c7a'),
  ];
  recomputeStructuralIntegrity(h2Pieces, terrainZones);
  structures.push(...h2Pieces);

  return { structures };
}
