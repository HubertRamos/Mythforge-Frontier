import {
  BUILDING_PIECES,
  isBalconyPiece,
  isDoorPiece,
  isFloorPiece,
  isFortificationWallPiece,
  isFoundationPiece,
  isPillarPiece,
  isRoofPiece,
  isWallSegmentPiece,
  isWindowPiece,
} from './buildingCatalog';
import {
  evaluateConnectableWallLink,
  isConnectableWallPiece,
  isConventionalWallForConnectable,
} from './connectableWall';
import { evaluateFortificationWallConnection } from './structuralIntegrity';
import {
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BUILDING_SNAP_RADIUS,
  BuildingInstance,
  BuildingPieceDef,
  BuildingPieceId,
  SnapCandidate,
  SnapSocketDef,
} from './buildingTypes';
import { normalizeAngle } from '../core/math';
import { Vec3 } from '../core/types';

function rotateXZ(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}

function isDuplicateAtPose(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  _yaw: number,
  structures: readonly BuildingInstance[],
): boolean {
  for (const s of structures) {
    const dXZ = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
    const dY = Math.abs(s.position.y - pos.y);
    if (dXZ >= 0.35 || dY >= 0.35) continue;

    if (s.pieceId === pieceDef.id) return true;
    if (isFoundationPiece(pieceDef.id) && isFoundationPiece(s.pieceId)) return true;
    if (isFloorPiece(pieceDef.id) && isFloorPiece(s.pieceId)) return true;
    if (isRoofPiece(pieceDef.id) && isRoofPiece(s.pieceId)) return true;
    if (isWallSegmentPiece(pieceDef.id) && isWallSegmentPiece(s.pieceId)) return true;
    if (isDoorPiece(pieceDef.id) && isDoorPiece(s.pieceId)) return true;
    if (isWindowPiece(pieceDef.id) && isWindowPiece(s.pieceId)) return true;
    if (isBalconyPiece(pieceDef.id) && isBalconyPiece(s.pieceId)) return true;
    if (isPillarPiece(pieceDef.id) && isPillarPiece(s.pieceId)) return true;
  }
  return false;
}

function hasAdjacentFloorAtBase(
  worldPos: Vec3,
  structures: readonly BuildingInstance[],
): boolean {
  for (const s of structures) {
    if (!isFloorPiece(s.pieceId)) continue;
    if (Math.abs(s.position.y - worldPos.y) > 0.16) continue;
    const dXZ = Math.hypot(s.position.x - worldPos.x, s.position.z - worldPos.z);
    const maxEdgeSpan = s.pieceId === 'floor_octagonal' ? BUILDING_OCTAGON_WALL_APOTHEM + 0.25 : 1.72;
    if (dXZ <= maxEdgeSpan) {
      return true;
    }
  }
  return false;
}

/**
 * Searches all compatible snap sockets on existing placed structures near `cursorPoint`
 * and returns the best non-overlapping snap candidate with aligned position & yaw.
 */
export function findBestSnapCandidate(
  cursorPoint: Vec3,
  hitBuildingId: string | null,
  pieceDef: BuildingPieceDef,
  quarterSteps: number,
  structures: readonly BuildingInstance[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): SnapCandidate | null {
  let best: SnapCandidate | null = null;
  let bestScore = Infinity;

  const pieceIsConn = isConnectableWallPiece(pieceDef.id);
  const pieceIsConvWall = isConventionalWallForConnectable(pieceDef.id);
  const pieceIsFort = isFortificationWallPiece(pieceDef.id);
  const pieceIsWall = isWallSegmentPiece(pieceDef.id);

  const isConnectableCompatibleSocket = (
    hostPieceId: BuildingPieceId,
    socket: SnapSocketDef,
  ): boolean => {
    if (pieceIsConn) {
      if (isConnectableWallPiece(hostPieceId)) {
        return socket.acceptsTypes.includes(pieceDef.id);
      }
      if (isFoundationPiece(hostPieceId)) {
        return (
          socket.socketType === 'foundation_top_center' ||
          socket.socketType === 'foundation_edge' ||
          socket.socketType === 'foundation_corner'
        );
      }
      if (isConventionalWallForConnectable(hostPieceId)) {
        return socket.socketType === 'wall_corner' || socket.socketType === 'wall_side';
      }
      return false;
    }
    if (isConnectableWallPiece(hostPieceId)) {
      return (
        pieceIsConvWall &&
        (socket.id === 'conn_0' ||
          socket.id === 'conn_90' ||
          socket.id === 'conn_180' ||
          socket.id === 'conn_270')
      );
    }
    return socket.acceptsTypes.includes(pieceDef.id);
  };

  for (const host of structures) {
    const hostIsConn = isConnectableWallPiece(host.pieceId);
    const hostIsFort = isFortificationWallPiece(host.pieceId);
    const hostIsWall = isWallSegmentPiece(host.pieceId);
    // Keep connectable wall strictly decoupled from legacy fortification walls and non-foundation/wall hosts
    if (
      pieceIsConn &&
      !hostIsConn &&
      !isFoundationPiece(host.pieceId) &&
      !isConventionalWallForConnectable(host.pieceId)
    ) {
      continue;
    }
    if (hostIsConn && !pieceIsConn && !pieceIsConvWall) {
      continue;
    }
    // Keep legacy fortification walls decoupled from conventional walls during lateral/vertical snapping
    if (pieceIsWall && hostIsWall && pieceIsFort !== hostIsFort) {
      continue;
    }

    const hostDef = BUILDING_PIECES[host.pieceId];
    for (const socket of hostDef.sockets) {
      if (!isConnectableCompatibleSocket(host.pieceId, socket)) continue;

      const offset = rotateXZ(socket.localPos.x, socket.localPos.z, host.yaw);
      const worldPos: Vec3 = {
        x: host.position.x + offset.x,
        y: host.position.y + socket.localPos.y,
        z: host.position.z + offset.z,
      };

      // When snapping an octagonal corner foundation to a fortification wall seated directly on terrain,
      // rest the octagon on terrain instead of sinking it below ground (walls on its top face step +0.65m,
      // matching FORTIFICATION_WALL_MAX_VERTICAL_STEP exactly).
      const isFortOctSocket =
        socket.id.startsWith('fort_oct_') && pieceDef.id === 'foundation_octagonal';
      if (isFortOctSocket) {
        const refGroundY = terrainHeightAt
          ? terrainHeightAt(worldPos.x, worldPos.z, host.position.y)
          : 0;
        if (worldPos.y < refGroundY - 0.55) {
          worldPos.y = host.position.y;
        }
      }

      // Avoid snapping a wall directly onto another wall's top at y=H when a floor deck
      // already occupies that slab height (prefer the floor's perimeter edge at y=H+FL_H).
      if (socket.socketType === 'wall_top' && isWallSegmentPiece(pieceDef.id)) {
        if (hasAdjacentFloorAtBase(worldPos, structures)) {
          continue;
        }
      }

      const dist = Math.hypot(
        worldPos.x - cursorPoint.x,
        (worldPos.y - cursorPoint.y) * 0.85,
        worldPos.z - cursorPoint.z,
      );

      const radiusLimit =
        socket.id === 'top_octa_in' && hitBuildingId && host.id === hitBuildingId
          ? BUILDING_OCTAGON_WALL_APOTHEM + 0.85
          : isFortOctSocket
            ? BUILDING_OCTAGON_OUTER_APOTHEM
            : BUILDING_SNAP_RADIUS;

      if (dist > radiusLimit) continue;

      const baseLocalYaw =
        hostIsConn && pieceIsConvWall
          ? Math.atan2(-socket.localPos.z, socket.localPos.x)
          : socket.localYaw;
      let yawOffset = 0;
      if (pieceIsConn || socket.rotationMode === 'quarter') {
        yawOffset = quarterSteps * (Math.PI * 0.5);
      } else if (socket.rotationMode === 'flip180') {
        yawOffset = (Math.abs(quarterSteps) % 2) * Math.PI;
      }
      const worldYaw = normalizeAngle(host.yaw + baseLocalYaw + yawOffset);

      if (
        pieceIsConn &&
        hostIsConn &&
        !evaluateConnectableWallLink(host, {
          pieceId: pieceDef.id,
          position: worldPos,
          yaw: worldYaw,
        }).connected
      ) {
        continue;
      }

      if (
        pieceIsFort &&
        hostIsFort &&
        !evaluateFortificationWallConnection(host, {
          pieceId: pieceDef.id,
          position: worldPos,
          yaw: worldYaw,
        }).connected
      ) {
        continue;
      }

      if (isDuplicateAtPose(pieceDef, worldPos, worldYaw, structures)) {
        continue;
      }

      // Give slight priority to sockets belonging to the structure directly under the crosshair
      const hostBias = hitBuildingId && host.id === hitBuildingId ? -0.35 : 0;
      const octBias = socket.id === 'top_octa_in' ? 0.3 : 0;
      const connCornerBias =
        pieceIsConn && socket.socketType === 'foundation_corner' ? -0.08 : 0;
      const score = dist + hostBias + octBias + connCornerBias;

      if (score < bestScore) {
        bestScore = score;
        best = {
          hostId: host.id,
          hostPieceId: host.pieceId,
          socketId: socket.id,
          socketType: socket.socketType,
          position: worldPos,
          yaw: worldYaw,
          providesSupport: socket.providesSupport,
          distanceToCursor: dist,
        };
      }
    }
  }

  return best;
}
