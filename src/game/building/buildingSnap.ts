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
import {
  evaluateMultiAnchorSockets,
  getPieceWorldAnchors,
  getSocketEffectiveWorldPose,
  hasAdjacentFloorAtAnchorBase,
  isFullSpanHostSocket,
  isSameCategoryPiece,
  isSocketOrientationCompatible,
  rotateXZLocal,
} from './multiAnchorSnap';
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
  return rotateXZLocal(x, z, yaw);
}

function isSameDuplicateCategory(a: BuildingPieceDef, b: BuildingPieceDef): boolean {
  if (isSameCategoryPiece(a, b)) return true;
  if (isDoorPiece(a.id) && isDoorPiece(b.id)) return true;
  if (isWindowPiece(a.id) && isWindowPiece(b.id)) return true;
  if (isBalconyPiece(a.id) && isBalconyPiece(b.id)) return true;
  if (isPillarPiece(a.id) && isPillarPiece(b.id)) return true;
  return false;
}

function isDuplicateAtPose(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
): boolean {
  const candidateAnchors = getPieceWorldAnchors(pieceDef, pos, yaw);

  for (const s of structures) {
    const sDef = BUILDING_PIECES[s.pieceId];
    if (!isSameDuplicateCategory(pieceDef, sDef)) continue;

    const existingAnchors = getPieceWorldAnchors(sDef, s.position, s.yaw);
    for (const ca of candidateAnchors) {
      for (const ea of existingAnchors) {
        const dXZ = Math.hypot(ea.x - ca.x, ea.z - ca.z);
        const dY = Math.abs(ea.y - ca.y);
        if (dXZ < 0.35 && dY < 0.35) {
          return true;
        }
      }
    }
  }
  return false;
}

function hasAdjacentFloorAtBase(
  worldPos: Vec3,
  structures: readonly BuildingInstance[],
): boolean {
  return hasAdjacentFloorAtAnchorBase(worldPos, structures);
}

function findMultiAnchorSnapCandidate(
  cursorPoint: Vec3,
  hitBuildingId: string | null,
  pieceDef: BuildingPieceDef,
  quarterSteps: number,
  structures: readonly BuildingInstance[],
): SnapCandidate | null {
  const footprint = pieceDef.multiAnchorFootprint;
  if (!footprint || footprint.anchors.length < 2) return null;

  let best: SnapCandidate | null = null;
  let bestScore = Infinity;

  const pieceIsConn = isConnectableWallPiece(pieceDef.id);
  const pieceIsFort = isFortificationWallPiece(pieceDef.id);
  const pieceIsWall = isWallSegmentPiece(pieceDef.id);

  for (const host of structures) {
    const hostIsConn = isConnectableWallPiece(host.pieceId);
    const hostIsFort = isFortificationWallPiece(host.pieceId);
    const hostIsWall = isWallSegmentPiece(host.pieceId);
    if (pieceIsConn || hostIsConn) continue;
    if (pieceIsWall && hostIsWall && pieceIsFort !== hostIsFort) continue;

    const hostDef = BUILDING_PIECES[host.pieceId];
    for (const socket of hostDef.sockets) {
      if (!socket.acceptsTypes.includes(pieceDef.id)) continue;

      const { worldPos: sockWorldPos, worldYaw: sockWorldYaw } = getSocketEffectiveWorldPose(
        pieceDef,
        host,
        socket,
      );

      if (
        socket.socketType === 'wall_top' &&
        footprint.layoutKind === 'edge_linear' &&
        hasAdjacentFloorAtBase(
          {
            x: host.position.x + rotateXZ(socket.localPos.x, socket.localPos.z, host.yaw).x,
            y: host.position.y + socket.localPos.y,
            z: host.position.z + rotateXZ(socket.localPos.x, socket.localPos.z, host.yaw).z,
          },
          structures,
        )
      ) {
        continue;
      }

      const distSock = Math.hypot(
        sockWorldPos.x - cursorPoint.x,
        (sockWorldPos.y - cursorPoint.y) * 0.85,
        sockWorldPos.z - cursorPoint.z,
      );
      if (distSock > BUILDING_SNAP_RADIUS) continue;

      let primaryYawOffset = 0;
      if (socket.rotationMode === 'quarter') {
        primaryYawOffset = quarterSteps * (Math.PI * 0.5);
      } else if (socket.rotationMode === 'flip180') {
        primaryYawOffset = (Math.abs(quarterSteps) % 2) * Math.PI;
      }
      const primaryYaw = normalizeAngle(sockWorldYaw + primaryYawOffset);

      if (isFullSpanHostSocket(pieceDef, hostDef, socket, primaryYaw, host.yaw)) {
        if (!isDuplicateAtPose(pieceDef, sockWorldPos, primaryYaw, structures)) {
          const anchorEvaluation = evaluateMultiAnchorSockets(
            pieceDef,
            sockWorldPos,
            primaryYaw,
            structures,
          );
          if (anchorEvaluation.matchedCount > 0) {
            const missing = anchorEvaluation.requiredCount - anchorEvaluation.matchedCount;
            const hostBias = hitBuildingId && host.id === hitBuildingId ? -0.35 : 0;
            const score = missing * 100 + distSock + hostBias;
            if (score < bestScore) {
              bestScore = score;
              best = {
                hostId: host.id,
                hostPieceId: host.pieceId,
                socketId: socket.id,
                socketType: socket.socketType,
                position: sockWorldPos,
                yaw: primaryYaw,
                providesSupport: socket.providesSupport,
                distanceToCursor: distSock,
                anchorEvaluation,
              };
            }
          }
        }
        continue;
      }

      const yawCandidates: { yaw: number; penalty: number }[] = [
        { yaw: primaryYaw, penalty: 0 },
      ];
      if (socket.rotationMode === 'quarter') {
        for (const extraStep of [1, 3, 2]) {
          yawCandidates.push({
            yaw: normalizeAngle(primaryYaw + extraStep * (Math.PI * 0.5)),
            penalty: 0.45,
          });
        }
      }

      for (const anchor of footprint.anchors) {
        for (const { yaw: candYaw, penalty: yawPenalty } of yawCandidates) {
          if (!isSocketOrientationCompatible(pieceDef, candYaw, socket, sockWorldYaw)) {
            continue;
          }

          const rotatedAnchor = rotateXZ(anchor.x, anchor.z, candYaw);
          const candPos: Vec3 = {
            x: sockWorldPos.x - rotatedAnchor.x,
            y: sockWorldPos.y - anchor.y,
            z: sockWorldPos.z - rotatedAnchor.z,
          };

          if (isDuplicateAtPose(pieceDef, candPos, candYaw, structures)) {
            continue;
          }

          const anchorEvaluation = evaluateMultiAnchorSockets(
            pieceDef,
            candPos,
            candYaw,
            structures,
          );
          if (anchorEvaluation.matchedCount === 0) continue;

          const missingAnchors = anchorEvaluation.requiredCount - anchorEvaluation.matchedCount;
          const centerDist = Math.hypot(
            candPos.x - cursorPoint.x,
            (candPos.y - cursorPoint.y) * 0.85,
            candPos.z - cursorPoint.z,
          );
          const aimsHitHost =
            Boolean(hitBuildingId) &&
            (host.id === hitBuildingId ||
              anchorEvaluation.anchors.some((a) => a.hostId === hitBuildingId));
          const hostBias = aimsHitHost ? -0.35 : 0;
          const blendedDist = centerDist * 0.65 + distSock * 0.35;
          const score = missingAnchors * 100 + yawPenalty + blendedDist + hostBias;

          if (score < bestScore) {
            bestScore = score;
            best = {
              hostId: host.id,
              hostPieceId: host.pieceId,
              socketId: socket.id,
              socketType: socket.socketType,
              position: candPos,
              yaw: candYaw,
              providesSupport: socket.providesSupport,
              distanceToCursor: centerDist,
              anchorEvaluation,
            };
          }
        }
      }
    }
  }

  return best;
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
  if (pieceDef.multiAnchorFootprint && pieceDef.multiAnchorFootprint.anchors.length >= 2) {
    return findMultiAnchorSnapCandidate(
      cursorPoint,
      hitBuildingId,
      pieceDef,
      quarterSteps,
      structures,
    );
  }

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
