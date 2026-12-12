import {
  BUILDING_PIECES,
  isFloorPiece,
  isFortificationWallPiece,
  isFoundationPiece,
  isPillarPiece,
  isRoofPiece,
  isWallSegmentPiece,
} from './buildingCatalog';
import {
  BUILDING_OCTAGON_WALL_APOTHEM,
  BuildingInstance,
  BuildingPieceDef,
  SnapAnchorEvaluation,
  SnapAnchorPointResult,
  SnapSocketDef,
} from './buildingTypes';
import { isConnectableWallPiece } from './connectableWall';
import { getTerrainHeightAt, normalizeAngle } from '../core/math';
import { TerrainZone, Vec3 } from '../core/types';

export function rotateXZLocal(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}

export function isColinearYawXZ(
  yawA: number,
  yawB: number,
  tolRad = (10 * Math.PI) / 180,
): boolean {
  let diff = Math.abs((yawB - yawA) % Math.PI);
  if (diff < 0) diff += Math.PI;
  if (diff > Math.PI * 0.5) diff = Math.PI - diff;
  return diff <= tolRad;
}

export function isSameDirectionYawXZ(
  yawA: number,
  yawB: number,
  tolRad = (10 * Math.PI) / 180,
): boolean {
  const diff = Math.abs(normalizeAngle(yawB - yawA));
  return diff <= tolRad;
}

/**
 * Returns local bay anchor offsets for a piece.
 * Multi-foundation pieces derive N anchors from `multiAnchorFootprint.anchors`;
 * single-cell pieces return `[(0, 0, 0)]`.
 */
export function getPieceLocalAnchors(pieceDef: BuildingPieceDef): readonly Vec3[] {
  if (pieceDef.multiAnchorFootprint && pieceDef.multiAnchorFootprint.anchors.length > 0) {
    return pieceDef.multiAnchorFootprint.anchors;
  }
  return [{ x: 0, y: 0, z: 0 }];
}

/**
 * Computes world-space positions for every anchor bay of a piece at `(pos, yaw)`.
 */
export function getPieceWorldAnchors(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
): Vec3[] {
  const localAnchors = getPieceLocalAnchors(pieceDef);
  return localAnchors.map((a) => {
    const off = rotateXZLocal(a.x, a.z, yaw);
    return {
      x: pos.x + off.x,
      y: pos.y + a.y,
      z: pos.z + off.z,
    };
  });
}

/**
 * Outward offset applied when snapping a deeper multi-bay stair (`stair_ceremonial_wide`, 2.4m deep)
 * to a standard `foundation_stair` socket (designed for 1.5m-deep `stair_stone`).
 * Places the rear face flush against the foundation edge without overlapping its volume.
 */
export function getMultiBayStairOutwardOffset(
  pieceDef: BuildingPieceDef,
  socket: SnapSocketDef,
): number {
  if (
    pieceDef.multiAnchorFootprint?.layoutKind === 'stair_edge' &&
    socket.socketType === 'foundation_stair'
  ) {
    return Math.max(0, (pieceDef.dimensions.depth - 1.5) * 0.5);
  }
  return 0;
}

export function getSocketEffectiveWorldPose(
  pieceDef: BuildingPieceDef,
  host: BuildingInstance,
  socket: SnapSocketDef,
): { worldPos: Vec3; worldYaw: number } {
  const off = rotateXZLocal(socket.localPos.x, socket.localPos.z, host.yaw);
  const worldYaw = normalizeAngle(host.yaw + socket.localYaw);
  const stairShift = getMultiBayStairOutwardOffset(pieceDef, socket);
  const shiftVec = stairShift > 0 ? rotateXZLocal(0, stairShift, worldYaw) : { x: 0, z: 0 };
  return {
    worldPos: {
      x: host.position.x + off.x + shiftVec.x,
      y: host.position.y + socket.localPos.y,
      z: host.position.z + off.z + shiftVec.z,
    },
    worldYaw,
  };
}

/**
 * True when a single socket on an existing multi-bay host already spans all bays of `pieceDef`
 * (e.g., `wall_storefront_wide.facade_awning` for `awning_wide`, or `roof_gable_wide.side_n/s`).
 */
export function isFullSpanHostSocket(
  pieceDef: BuildingPieceDef,
  hostDef: BuildingPieceDef,
  socket: SnapSocketDef,
  pieceYaw: number,
  hostYaw: number,
): boolean {
  const pieceFp = pieceDef.multiAnchorFootprint;
  const hostFp = hostDef.multiAnchorFootprint;
  if (!pieceFp || !hostFp) return false;
  if (hostFp.cols < pieceFp.cols) return false;

  if (
    pieceFp.layoutKind === 'facade_linear' &&
    socket.socketType === 'wall_facade' &&
    socket.id === 'facade_awning'
  ) {
    const socketWorldYaw = normalizeAngle(hostYaw + socket.localYaw);
    return isSameDirectionYawXZ(pieceYaw, socketWorldYaw);
  }

  if (pieceFp.layoutKind === 'bay_grid' && socket.socketType === 'roof_side') {
    return isColinearYawXZ(pieceYaw, hostYaw);
  }

  return false;
}

export function isSocketOrientationCompatible(
  pieceDef: BuildingPieceDef,
  pieceYaw: number,
  socket: SnapSocketDef,
  socketWorldYaw: number,
): boolean {
  const fp = pieceDef.multiAnchorFootprint;
  if (!fp) return true;

  if (fp.layoutKind === 'edge_linear') {
    if (
      socket.socketType === 'foundation_edge' ||
      socket.socketType === 'floor_edge' ||
      socket.socketType === 'wall_top' ||
      socket.socketType === 'pillar_wall' ||
      socket.socketType === 'wall_side'
    ) {
      return isColinearYawXZ(pieceYaw, socketWorldYaw);
    }
    return isColinearYawXZ(pieceYaw, socketWorldYaw);
  }

  if (fp.layoutKind === 'facade_linear') {
    return isSameDirectionYawXZ(pieceYaw, socketWorldYaw);
  }

  if (fp.layoutKind === 'stair_edge') {
    if (socket.socketType === 'foundation_stair') {
      return isColinearYawXZ(pieceYaw, socketWorldYaw);
    }
    return true;
  }

  if (fp.layoutKind === 'bay_grid') {
    if (socket.socketType === 'roof_side') {
      return isColinearYawXZ(pieceYaw, socketWorldYaw);
    }
    return true;
  }

  return true;
}

export function hasAdjacentFloorAtAnchorBase(
  worldPos: Vec3,
  structures: readonly BuildingInstance[],
): boolean {
  for (const s of structures) {
    if (!isFloorPiece(s.pieceId)) continue;
    if (Math.abs(s.position.y - worldPos.y) > 0.16) continue;
    const dXZ = Math.hypot(s.position.x - worldPos.x, s.position.z - worldPos.z);
    const maxEdgeSpan =
      s.pieceId === 'floor_octagonal' ? BUILDING_OCTAGON_WALL_APOTHEM + 0.25 : 1.72;
    if (dXZ <= maxEdgeSpan) {
      return true;
    }
  }
  return false;
}

function isCompatibleHostRelation(pieceDef: BuildingPieceDef, host: BuildingInstance): boolean {
  const pieceIsConn = isConnectableWallPiece(pieceDef.id);
  const hostIsConn = isConnectableWallPiece(host.pieceId);
  const pieceIsFort = isFortificationWallPiece(pieceDef.id);
  const hostIsFort = isFortificationWallPiece(host.pieceId);
  const pieceIsWall = isWallSegmentPiece(pieceDef.id);
  const hostIsWall = isWallSegmentPiece(host.pieceId);

  if (pieceIsConn && !hostIsConn && !isFoundationPiece(host.pieceId)) return false;
  if (hostIsConn && !pieceIsConn) return false;
  if (pieceIsWall && hostIsWall && pieceIsFort !== hostIsFort) return false;
  return true;
}

/**
 * Evaluates all anchors of a multi-foundation piece at `(pos, yaw)` against existing
 * placed structure sockets. Supports any N-bay grid (2, 3, 4, or W×D bays).
 */
export function evaluateMultiAnchorSockets(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
  options?: {
    ignoreFloorAboveWallTop?: boolean;
  },
): SnapAnchorEvaluation {
  const worldAnchors = getPieceWorldAnchors(pieceDef, pos, yaw);
  const requiredCount = worldAnchors.length;
  const ignoreFloorCheck = Boolean(options?.ignoreFloorAboveWallTop);

  // First check if a single full-span host socket covers the entire footprint cleanly
  for (const host of structures) {
    if (!isCompatibleHostRelation(pieceDef, host)) continue;
    const hostDef = BUILDING_PIECES[host.pieceId];
    for (const socket of hostDef.sockets) {
      if (!socket.providesSupport || !socket.acceptsTypes.includes(pieceDef.id)) continue;
      if (!isFullSpanHostSocket(pieceDef, hostDef, socket, yaw, host.yaw)) continue;

      const { worldPos: sockWorldPos } = getSocketEffectiveWorldPose(pieceDef, host, socket);
      const dXZ = Math.hypot(sockWorldPos.x - pos.x, sockWorldPos.z - pos.z);
      const dY = Math.abs(sockWorldPos.y - pos.y);
      if (dXZ <= 0.34 && dY <= 0.28) {
        return {
          requiredCount,
          matchedCount: requiredCount,
          allMatched: true,
          anchors: worldAnchors.map((wp) => ({
            worldPos: wp,
            matched: true,
            hostId: host.id,
            socketId: socket.id,
          })),
        };
      }
    }
  }

  const usedAnchorSockets = new Set<string>();
  const results: SnapAnchorPointResult[] = [];
  let matchedCount = 0;

  for (const anchorPos of worldAnchors) {
    let bestHostId: string | null = null;
    let bestSocketId: string | null = null;
    let bestErr = Infinity;

    for (const host of structures) {
      if (!isCompatibleHostRelation(pieceDef, host)) continue;
      const hostDef = BUILDING_PIECES[host.pieceId];
      for (const socket of hostDef.sockets) {
        if (!socket.providesSupport || !socket.acceptsTypes.includes(pieceDef.id)) continue;
        if (
          !ignoreFloorCheck &&
          socket.socketType === 'wall_top' &&
          pieceDef.multiAnchorFootprint?.layoutKind === 'edge_linear' &&
          hasAdjacentFloorAtAnchorBase(
            {
              x: host.position.x + rotateXZLocal(socket.localPos.x, socket.localPos.z, host.yaw).x,
              y: host.position.y + socket.localPos.y,
              z: host.position.z + rotateXZLocal(socket.localPos.x, socket.localPos.z, host.yaw).z,
            },
            structures,
          )
        ) {
          continue;
        }

        const { worldPos: sockWorldPos, worldYaw: sockWorldYaw } = getSocketEffectiveWorldPose(
          pieceDef,
          host,
          socket,
        );
        if (!isSocketOrientationCompatible(pieceDef, yaw, socket, sockWorldYaw)) continue;

        const dXZ = Math.hypot(sockWorldPos.x - anchorPos.x, sockWorldPos.z - anchorPos.z);
        const dY = Math.abs(sockWorldPos.y - anchorPos.y);
        if (dXZ > 0.34 || dY > 0.28) continue;

        const socketKey = `${host.id}:${socket.id}`;
        if (usedAnchorSockets.has(socketKey)) continue;

        const err = dXZ + dY * 0.5;
        if (err < bestErr) {
          bestErr = err;
          bestHostId = host.id;
          bestSocketId = socket.id;
        }
      }
    }

    if (bestHostId && bestSocketId) {
      usedAnchorSockets.add(`${bestHostId}:${bestSocketId}`);
      matchedCount += 1;
      results.push({
        worldPos: anchorPos,
        matched: true,
        hostId: bestHostId,
        socketId: bestSocketId,
      });
    } else {
      results.push({
        worldPos: anchorPos,
        matched: false,
        hostId: null,
        socketId: null,
      });
    }
  }

  return {
    requiredCount,
    matchedCount,
    allMatched: matchedCount === requiredCount,
    anchors: results,
  };
}

/**
 * Evaluates free-mode surface support across all anchors of a multi-foundation piece:
 * 1. Exact socket alignment at all anchors passes immediately.
 * 2. Physical resting surface at all anchors on aligned structures (e.g. foundations/floors/walls)
 *    passes only when EVERY anchor rests on a compatible supported surface (never half-overhanging).
 * 3. Terrain grounding (`canPlaceOnTerrain`) passes only when NO anchor rests partially on an
 *    unmatched structure AND every anchor meets terrain elevation consistently.
 */
export function evaluateMultiAnchorFreeSupport(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): SnapAnchorEvaluation {
  const socketEval = evaluateMultiAnchorSockets(pieceDef, pos, yaw, structures, {
    ignoreFloorAboveWallTop: true,
  });
  if (socketEval.allMatched) {
    return socketEval;
  }

  const fp = pieceDef.multiAnchorFootprint;
  const worldAnchors = getPieceWorldAnchors(pieceDef, pos, yaw);
  const requiredCount = worldAnchors.length;

  // Check physical resting contact per anchor on foundations, floors, walls, or pillars
  // Each structure can satisfy at most as many anchors as its own bay capacity (1 for single-cell pieces).
  const hostUsage = new Map<string, number>();
  for (const a of socketEval.anchors) {
    if (a.matched && a.hostId) {
      hostUsage.set(a.hostId, (hostUsage.get(a.hostId) ?? 0) + 1);
    }
  }

  const surfaceResults: SnapAnchorPointResult[] = [];
  let surfaceMatchedCount = 0;

  for (let i = 0; i < worldAnchors.length; i++) {
    const anchorPos = worldAnchors[i];
    const alreadyMatched = socketEval.anchors[i];
    if (alreadyMatched?.matched) {
      surfaceMatchedCount += 1;
      surfaceResults.push(alreadyMatched);
      continue;
    }

    let restingHostId: string | null = null;
    let bestLocalDist = Infinity;
    if (fp && fp.layoutKind !== 'facade_linear') {
      for (const s of structures) {
        if (!s.supported || s.stability <= 0.05) continue;
        if (!isCompatibleHostRelation(pieceDef, s)) continue;
        const sDef = BUILDING_PIECES[s.pieceId];
        const hostCapacity = sDef.multiAnchorFootprint?.anchors.length ?? 1;
        if ((hostUsage.get(s.id) ?? 0) >= hostCapacity) continue;

        const canSupportTop =
          isFoundationPiece(s.pieceId) ||
          isFloorPiece(s.pieceId) ||
          isPillarPiece(s.pieceId) ||
          isWallSegmentPiece(s.pieceId);
        if (!canSupportTop) continue;

        const topY = s.position.y + sDef.dimensions.height;
        const matchesTop = Math.abs(anchorPos.y - topY) <= 0.28;
        const matchesStairBase =
          fp.layoutKind === 'stair_edge' &&
          isFoundationPiece(s.pieceId) &&
          Math.abs(anchorPos.y - s.position.y) <= 0.28;
        if (!matchesTop && !matchesStairBase) continue;

        const local = rotateXZLocal(
          anchorPos.x - s.position.x,
          anchorPos.z - s.position.z,
          -s.yaw,
        );
        const halfW = sDef.dimensions.width * 0.5 + 0.12;
        const halfD =
          fp.layoutKind === 'stair_edge' && matchesStairBase
            ? sDef.dimensions.depth * 0.5 + pieceDef.dimensions.depth * 0.5 + 0.15
            : Math.max(sDef.dimensions.depth * 0.5 + 0.18, 0.35);
        if (Math.abs(local.x) <= halfW && Math.abs(local.z) <= halfD) {
          const dist = Math.hypot(local.x, local.z);
          if (dist < bestLocalDist) {
            bestLocalDist = dist;
            restingHostId = s.id;
          }
        }
      }
    }

    if (restingHostId) {
      hostUsage.set(restingHostId, (hostUsage.get(restingHostId) ?? 0) + 1);
      surfaceMatchedCount += 1;
      surfaceResults.push({
        worldPos: anchorPos,
        matched: true,
        hostId: restingHostId,
        socketId: 'surface_contact',
      });
    } else {
      surfaceResults.push({
        worldPos: anchorPos,
        matched: false,
        hostId: null,
        socketId: null,
      });
    }
  }

  // If ANY anchor relies on a structure (or piece cannot sit on terrain), require all anchors on structures
  if (surfaceMatchedCount > 0 || !pieceDef.canPlaceOnTerrain) {
    return {
      requiredCount,
      matchedCount: surfaceMatchedCount,
      allMatched: surfaceMatchedCount === requiredCount,
      anchors: surfaceResults,
    };
  }

  // Pure terrain grounding check across every anchor bay
  const terrainResults: SnapAnchorPointResult[] = [];
  let terrainMatchedCount = 0;
  let minGroundY = Infinity;
  let maxGroundY = -Infinity;

  for (const anchorPos of worldAnchors) {
    const tY = terrainHeightAt
      ? terrainHeightAt(anchorPos.x, anchorPos.z, anchorPos.y)
      : getTerrainHeightAt(anchorPos.x, anchorPos.z, zones);
    minGroundY = Math.min(minGroundY, tY);
    maxGroundY = Math.max(maxGroundY, tY);
    const grounded = Math.abs(anchorPos.y - tY) <= 0.32;
    if (grounded) {
      terrainMatchedCount += 1;
    }
    terrainResults.push({
      worldPos: anchorPos,
      matched: grounded,
      hostId: grounded ? '__terrain__' : null,
      socketId: grounded ? 'terrain' : null,
    });
  }

  const slopeTooSteep = maxGroundY - minGroundY > 0.45;
  return {
    requiredCount,
    matchedCount: slopeTooSteep ? Math.min(terrainMatchedCount, requiredCount - 1) : terrainMatchedCount,
    allMatched: !slopeTooSteep && terrainMatchedCount === requiredCount,
    anchors: terrainResults,
  };
}

export function isSameCategoryPiece(a: BuildingPieceDef, b: BuildingPieceDef): boolean {
  if (a.id === b.id) return true;
  if (isFoundationPiece(a.id) && isFoundationPiece(b.id)) return true;
  if (isFloorPiece(a.id) && isFloorPiece(b.id)) return true;
  if (isRoofPiece(a.id) && isRoofPiece(b.id)) return true;
  if (isWallSegmentPiece(a.id) && isWallSegmentPiece(b.id)) return true;
  if (
    (a.id === 'wall_gable' || a.id === 'wall_gable_wide') &&
    (b.id === 'wall_gable' || b.id === 'wall_gable_wide')
  ) {
    return true;
  }
  if (
    (a.id === 'stair' ||
      a.id === 'stair_stone' ||
      a.id === 'stair_grand' ||
      a.id === 'stair_ceremonial_wide') &&
    (b.id === 'stair' ||
      b.id === 'stair_stone' ||
      b.id === 'stair_grand' ||
      b.id === 'stair_ceremonial_wide')
  ) {
    return true;
  }
  if (
    (a.id === 'shop_awning' || a.id === 'awning_wide') &&
    (b.id === 'shop_awning' || b.id === 'awning_wide')
  ) {
    return true;
  }
  return false;
}
