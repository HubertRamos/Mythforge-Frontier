import { BUILDING_PIECES } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_CONICAL_ROOF_HEIGHT,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_MONUMENTAL_WALL_HEIGHT,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_OCTAGON_ROOF_HEIGHT,
  BUILDING_PLAZA_HEIGHT,
  BUILDING_PYRAMID_ROOF_HEIGHT,
  BUILDING_RAMP_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_STEEP_ROOF_HEIGHT,
  BUILDING_TALL_ROOF_HEIGHT,
  BUILDING_TALL_WALL_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WIDE_ROOF_HEIGHT,
  BUILDING_WIDE_STEEP_ROOF_HEIGHT,
  BuildingInstance,
} from './buildingTypes';
import {
  computeConnectableWallState,
  CONNECTABLE_WALL_ARM_THICKNESS,
  CONNECTABLE_WALL_BASE_HEIGHT,
  ConnectableWallPerimeterInfo,
  detectFortifiedSquarePerimeters,
  getConnectableWallColliderSpecs,
  isConnectableWallPiece,
} from './connectableWall';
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
  let perimeters: Map<string, ConnectableWallPerimeterInfo> | null = null;

  for (const s of structures) {
    const def = BUILDING_PIECES[s.pieceId];
    let colliders = def.colliders;
    if (isConnectableWallPiece(s.pieceId)) {
      if (!perimeters) perimeters = detectFortifiedSquarePerimeters(structures);
      colliders = getConnectableWallColliderSpecs(s, structures, perimeters);
    }
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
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
        rotationY: s.yaw + (col.offsetYaw ?? 0),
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
  let perimeters: Map<string, ConnectableWallPerimeterInfo> | null = null;

  for (const s of structures) {
    const def = BUILDING_PIECES[s.pieceId];
    let colliders = def.colliders;
    if (isConnectableWallPiece(s.pieceId)) {
      if (!perimeters) perimeters = detectFortifiedSquarePerimeters(structures);
      colliders = getConnectableWallColliderSpecs(s, structures, perimeters);
    }
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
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
        rotationY: s.yaw + (col.offsetYaw ?? 0),
      });
    }
  }

  return out;
}

export function isInsideOctagonXZ(lx: number, lz: number, apothem: number): boolean {
  const ax = Math.abs(lx);
  const az = Math.abs(lz);
  const octDist = Math.max(ax, az, (ax + az) * Math.SQRT1_2);
  return octDist <= apothem;
}

/**
 * Computes the effective walkable surface height at `(x, z)` considering both base terrain
 * and any walkable placed structures (foundations, floors, stairs, ladders, ramps, bridges, roofs) beneath `actorY`.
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
  let perimeters: Map<string, ConnectableWallPerimeterInfo> | null = null;

  for (const s of structures) {
    const local = worldToLocalXZ(x, z, s.position.x, s.position.z, s.yaw);

    if (s.pieceId === 'foundation' || s.pieceId === 'foundation_stone') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_FOUNDATION_HEIGHT;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'foundation_octagonal') {
      if (isInsideOctagonXZ(local.x, local.z, BUILDING_OCTAGON_OUTER_APOTHEM + 0.08)) {
        const deckY = s.position.y + BUILDING_FOUNDATION_HEIGHT;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'foundation_elevated' || s.pieceId === 'foundation_bastion') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_ELEVATED_FOUNDATION_HEIGHT;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'foundation_plaza') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_PLAZA_HEIGHT;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (
      s.pieceId === 'floor' ||
      s.pieceId === 'floor_stone' ||
      s.pieceId === 'floor_cobble' ||
      s.pieceId === 'floor_marble' ||
      s.pieceId === 'floor_grate' ||
      s.pieceId === 'floor_trapdoor' ||
      s.pieceId === 'bridge_span'
    ) {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfCell + 0.08) {
        const deckY = s.position.y + BUILDING_FLOOR_THICKNESS;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'floor_octagonal') {
      if (isInsideOctagonXZ(local.x, local.z, BUILDING_OCTAGON_OUTER_APOTHEM + 0.08)) {
        const deckY = s.position.y + BUILDING_FLOOR_THICKNESS;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (
      s.pieceId === 'balcony' ||
      s.pieceId === 'balcony_stone' ||
      s.pieceId === 'gallery_overhang'
    ) {
      const halfD = s.pieceId === 'gallery_overhang' ? 0.68 + 0.08 : 0.75 + 0.08;
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= halfD) {
        const deckY = s.position.y + BUILDING_FLOOR_THICKNESS;
        if (deckY <= actorY + 0.42 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'wall_fortress_tall') {
      if (Math.abs(local.x) <= halfCell + 0.08 && Math.abs(local.z) <= 0.56) {
        const deckY = s.position.y + BUILDING_MONUMENTAL_WALL_HEIGHT;
        if (deckY <= actorY + 0.45 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'gatehouse_arch_wide') {
      if (Math.abs(local.x) <= BUILDING_CELL_SIZE + 0.08 && Math.abs(local.z) <= 0.62) {
        const deckY = s.position.y + BUILDING_MONUMENTAL_WALL_HEIGHT;
        if (deckY <= actorY + 0.45 && deckY > highestY) {
          highestY = deckY;
        }
      }
    } else if (s.pieceId === 'stair' || s.pieceId === 'stair_grand') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.18) {
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const stairY = s.position.y + t * BUILDING_WALL_HEIGHT;
        if (stairY <= actorY + 0.65 && stairY > highestY) {
          highestY = stairY;
        }
      }
    } else if (s.pieceId === 'stair_tall_hall') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= 2.25 + 0.2) {
        const t = Math.max(0, Math.min(1, (2.25 - local.z) / 4.5));
        const stairY = s.position.y + t * BUILDING_TALL_WALL_HEIGHT;
        if (stairY <= actorY + 0.68 && stairY > highestY) {
          highestY = stairY;
        }
      }
    } else if (s.pieceId === 'stair_ceremonial_wide') {
      if (Math.abs(local.x) <= BUILDING_CELL_SIZE + 0.08 && Math.abs(local.z) <= 1.2 + 0.2) {
        const t = Math.max(0, Math.min(1, (1.2 - local.z) / 2.4));
        const stairY = s.position.y + t * BUILDING_ELEVATED_FOUNDATION_HEIGHT;
        if (stairY <= actorY + 0.52 && stairY > highestY) {
          highestY = stairY;
        }
      }
    } else if (s.pieceId === 'ladder_wood') {
      if (Math.abs(local.x) <= 0.56 && Math.abs(local.z) <= 0.62) {
        const t = Math.max(0, Math.min(1, (0.48 - local.z) / 0.88));
        const ladderY = s.position.y + t * BUILDING_WALL_HEIGHT;
        if (ladderY <= actorY + 0.82 && ladderY > highestY) {
          highestY = ladderY;
        }
      }
    } else if (s.pieceId === 'stair_stone') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= 0.75 + 0.16) {
        const t = Math.max(0, Math.min(1, (0.75 - local.z) / 1.5));
        const stairY = s.position.y + t * BUILDING_FOUNDATION_HEIGHT;
        if (stairY <= actorY + 0.48 && stairY > highestY) {
          highestY = stairY;
        }
      }
    } else if (s.pieceId === 'stair_spiral') {
      const r = Math.hypot(local.x, local.z);
      if (r >= 0.2 && r <= 1.32) {
        const rawAngle = Math.atan2(local.x, local.z);
        const t = (rawAngle < 0 ? rawAngle + Math.PI * 2 : rawAngle) / (Math.PI * 2);
        const spiralY = s.position.y + t * BUILDING_WALL_HEIGHT;
        if (spiralY <= actorY + 0.65 && spiralY > highestY) {
          highestY = spiralY;
        }
      }
    } else if (s.pieceId === 'stair_spiral_tall') {
      const r = Math.hypot(local.x, local.z);
      if (r >= 0.2 && r <= 1.38) {
        const rawAngle = Math.atan2(local.x, local.z);
        const u = (rawAngle < 0 ? rawAngle + Math.PI * 2 : rawAngle) / (Math.PI * 2);
        for (const turn of [0, 1]) {
          const spiralY = s.position.y + (turn + u) * BUILDING_WALL_HEIGHT;
          if (spiralY <= actorY + 0.68 && spiralY > highestY) {
            highestY = spiralY;
          }
        }
      }
    } else if (s.pieceId === 'ramp_stone') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.16) {
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const rampY = s.position.y + t * BUILDING_RAMP_HEIGHT;
        if (rampY <= actorY + 0.55 && rampY > highestY) {
          highestY = rampY;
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
    } else if (s.pieceId === 'roof_steep') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + t * BUILDING_STEEP_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_hip_tall') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const t = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + t * BUILDING_TALL_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_corner_tall') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const tx = Math.max(0, Math.min(1, (halfCell - local.x) / BUILDING_CELL_SIZE));
        const tz = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + Math.min(tx, tz) * BUILDING_TALL_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_gable') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const t = 1 - Math.max(0, Math.min(1, Math.abs(local.x) / halfCell));
        const roofY = s.position.y + 0.1 + t * BUILDING_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_gable_wide' || s.pieceId === 'roof_steep_wide') {
      if (Math.abs(local.x) <= BUILDING_CELL_SIZE + 0.08 && Math.abs(local.z) <= halfCell + 0.06) {
        const peakH =
          s.pieceId === 'roof_steep_wide'
            ? BUILDING_WIDE_STEEP_ROOF_HEIGHT
            : BUILDING_WIDE_ROOF_HEIGHT;
        const t = 1 - Math.max(0, Math.min(1, Math.abs(local.x) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + t * peakH;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_corner') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const tx = Math.max(0, Math.min(1, (halfCell - local.x) / BUILDING_CELL_SIZE));
        const tz = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + Math.min(tx, tz) * BUILDING_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_hip_inner') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const tx = Math.max(0, Math.min(1, (halfCell - local.x) / BUILDING_CELL_SIZE));
        const tz = Math.max(0, Math.min(1, (halfCell - local.z) / BUILDING_CELL_SIZE));
        const roofY = s.position.y + 0.1 + Math.max(tx, tz) * BUILDING_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_conical') {
      const r = Math.hypot(local.x, local.z);
      if (r <= 1.65) {
        const roofY = s.position.y + 0.1 + (1 - r / 1.65) * BUILDING_CONICAL_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_octagonal') {
      const ax = Math.abs(local.x);
      const az = Math.abs(local.z);
      const octDist = Math.max(ax, az, (ax + az) * Math.SQRT1_2);
      const maxSpan = BUILDING_OCTAGON_OUTER_APOTHEM + 0.16;
      if (octDist <= maxSpan) {
        const t = 1 - Math.max(0, Math.min(1, octDist / maxSpan));
        const roofY = s.position.y + 0.12 + t * BUILDING_OCTAGON_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (s.pieceId === 'roof_pyramid') {
      if (Math.abs(local.x) <= halfCell + 0.06 && Math.abs(local.z) <= halfCell + 0.06) {
        const m = Math.max(Math.abs(local.x), Math.abs(local.z));
        const t = 1 - Math.max(0, Math.min(1, m / halfCell));
        const roofY = s.position.y + 0.1 + t * BUILDING_PYRAMID_ROOF_HEIGHT;
        if (roofY <= actorY + 0.48 && roofY > highestY) {
          highestY = roofY;
        }
      }
    } else if (isConnectableWallPiece(s.pieceId)) {
      const deckY = s.position.y + CONNECTABLE_WALL_BASE_HEIGHT;
      if (deckY <= actorY + 0.42 && deckY > highestY) {
        if (!perimeters) perimeters = detectFortifiedSquarePerimeters(structures);
        const state = computeConnectableWallState(s, structures, perimeters);
        let onWall = false;
        if (state.isFortifiedCorner) {
          const cb = Math.cos(state.bastionLocalAngle);
          const sb = Math.sin(state.bastionLocalAngle);
          const bx = local.x * cb - local.z * sb;
          const bz = local.x * sb + local.z * cb;
          const limit = state.profileSpec.bastionHalf + 0.06;
          onWall = Math.abs(bx) <= limit && Math.abs(bz) <= limit;
        } else {
          onWall = Math.hypot(local.x, local.z) <= state.profileSpec.bastionHalf + 0.06;
        }
        if (!onWall) {
          for (let i = 0; i < state.arms.length; i++) {
            const arm = state.arms[i];
            const armThick =
              arm.isPerimeterArm && state.profile !== 'normal'
                ? state.profileSpec.wallThickness
                : CONNECTABLE_WALL_ARM_THICKNESS;
            const halfThick = armThick * 0.5 + 0.06;
            const ca = Math.cos(arm.localAngle);
            const sa = Math.sin(arm.localAngle);
            const ax = local.x * ca - local.z * sa;
            const az = local.x * sa + local.z * ca;
            if (ax >= -0.06 && ax <= arm.halfSpan + 0.06 && Math.abs(az) <= halfThick) {
              onWall = true;
              break;
            }
          }
        }
        if (onWall) {
          highestY = deckY;
        }
      }
    }
  }

  return highestY;
}
