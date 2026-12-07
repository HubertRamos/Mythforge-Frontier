import { BUILDING_PIECES } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
} from './buildingTypes';
import { getTerrainHeightAt } from '../core/math';
import { ObstacleShape, TerrainZone } from '../core/types';

function worldToLocalXZ(
  wx: number,
  wz: number,
  originX: number,
  originZ: number,
  yaw: number,
): { x: number; z: number } {
  const dx = wx - originX;
  const dz = wz - originZ;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: dx * c - dz * s,
    z: dx * s + dz * c,
  };
}

function localToWorldXZ(
  lx: number,
  lz: number,
  originX: number,
  originZ: number,
  yaw: number,
): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: originX + lx * c + lz * s,
    z: originZ - lx * s + lz * c,
  };
}

/**
 * Builds active horizontal collision shapes for all placed structures relative to `actorY`.
 * - Walls, pillars, doorframe jambs, and closed doors block horizontal passage at matching elevation.
 * - Open doors allow passage.
 * - Foundations act as solid obstacles if actor is well below their deck top, and as walkable decks once stepped/jumped onto.
 */
export function buildObstaclesForStructures(
  structures: readonly BuildingInstance[],
  actorY: number,
  actorHeight = 1.75,
): ObstacleShape[] {
  const out: ObstacleShape[] = [];

  for (const s of structures) {
    const def = BUILDING_PIECES[s.pieceId];
    for (let i = 0; i < def.colliders.length; i++) {
      const col = def.colliders[i];
      if (col.onlyWhenClosed && s.isOpen) {
        continue;
      }

      const minY = s.position.y + col.offsetY - col.halfHeight;
      const maxY = s.position.y + col.offsetY + col.halfHeight;

      if (col.isStepBlocked) {
        // Allow stepping/landing onto foundation if actor is near or above top surface
        if (actorY >= maxY - 0.36) {
          continue;
        }
      }

      // Vertical overlap check: e.g., 2nd floor walls don't block walking on 1st floor
      if (actorY + actorHeight <= minY + 0.08 || actorY >= maxY - 0.12) {
        continue;
      }

      const worldCenter = localToWorldXZ(
        col.offsetX,
        col.offsetZ,
        s.position.x,
        s.position.z,
        s.yaw,
      );

      out.push({
        id: `${s.id}_col_${i}`,
        kind: 'box',
        x: worldCenter.x,
        z: worldCenter.z,
        halfWidth: col.halfWidth,
        halfDepth: col.halfDepth,
        baseY: minY,
        height: Math.max(0.1, maxY - minY),
        label: def.shortName,
        rotationY: s.yaw,
      });
    }
  }

  return out;
}

/**
 * Builds solid 3D collision boxes for projectiles across ALL building elevations
 * (1st floor, 2nd floor, roofs, closed doors, pillars, and walls).
 */
export function buildObstaclesForProjectiles(
  structures: readonly BuildingInstance[],
): ObstacleShape[] {
  const out: ObstacleShape[] = [];

  for (const s of structures) {
    const def = BUILDING_PIECES[s.pieceId];
    for (let i = 0; i < def.colliders.length; i++) {
      const col = def.colliders[i];
      if (col.onlyWhenClosed && s.isOpen) {
        continue;
      }

      const minY = s.position.y + col.offsetY - col.halfHeight;
      const maxY = s.position.y + col.offsetY + col.halfHeight;
      const worldCenter = localToWorldXZ(
        col.offsetX,
        col.offsetZ,
        s.position.x,
        s.position.z,
        s.yaw,
      );

      out.push({
        id: `${s.id}_proj_${i}`,
        kind: 'box',
        x: worldCenter.x,
        z: worldCenter.z,
        halfWidth: col.halfWidth,
        halfDepth: col.halfDepth,
        baseY: minY,
        height: Math.max(0.1, maxY - minY),
        label: def.shortName,
        rotationY: s.yaw,
      });
    }
  }

  return out;
}

/**
 * Computes the effective walkable surface height at `(x, z)` considering both base terrain
 * and any walkable placed structures (foundations, floors, stairs, roofs) beneath `actorY`.
 */
export function getWalkableGroundHeightAt(
  x: number,
  z: number,
  actorY: number,
  zones: readonly TerrainZone[],
  structures: readonly BuildingInstance[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): number {
  let highestY = terrainHeightAt
    ? terrainHeightAt(x, z, actorY)
    : getTerrainHeightAt(x, z, zones);
  const halfCell = BUILDING_CELL_SIZE * 0.5;

  for (const s of structures) {
    const local = worldToLocalXZ(x, z, s.position.x, s.position.z, s.yaw);

    if (s.pieceId === 'foundation') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_FOUNDATION_HEIGHT;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'floor') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_FLOOR_THICKNESS;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'stair') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.16) {
        // Ascends from +halfCell (0) to -halfCell (+WALL_HEIGHT)
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const stairY = s.position.y + t * BUILDING_WALL_HEIGHT;
        if (stairY <= actorY + 0.65 && stairY > highestY) {
          highestY = stairY;
        }
      }
    } else if (s.pieceId === 'roof') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + t * BUILDING_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    }
  }

  return highestY;
}
