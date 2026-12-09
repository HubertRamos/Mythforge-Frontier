import {
  BUILDING_PIECES,
  isBalconyPiece,
  isFloorPiece,
  isFoundationPiece,
  isPillarPiece,
  isWallSegmentPiece,
} from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BuildingInstance,
  BuildingPieceId,
} from './buildingTypes';
import { getTerrainHeightAt } from '../core/math';
import { TerrainZone, Vec3 } from '../core/types';

export interface IntegrityEvalResult {
  supportedIds: Set<string>;
  unsupportedIds: string[];
  connectionsById: Map<string, string[]>;
}

function rotateXZ(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}

/**
 * Checks whether a structure is physically grounded on terrain.
 */
export function isPieceGroundedOnTerrain(
  pieceId: BuildingPieceId,
  pos: Vec3,
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): boolean {
  const terrainY = terrainHeightAt
    ? terrainHeightAt(pos.x, pos.z, pos.y)
    : getTerrainHeightAt(pos.x, pos.z, zones);
  if (isFoundationPiece(pieceId)) {
    return pos.y >= terrainY - 0.55 && pos.y <= terrainY + 0.85;
  }
  if (
    isPillarPiece(pieceId) ||
    isWallSegmentPiece(pieceId) ||
    pieceId === 'stair' ||
    pieceId === 'stair_stone' ||
    pieceId === 'stair_grand' ||
    pieceId === 'stair_tall_hall' ||
    pieceId === 'stair_ceremonial_wide' ||
    pieceId === 'stair_spiral' ||
    pieceId === 'stair_spiral_tall' ||
    pieceId === 'ladder_wood' ||
    pieceId === 'ramp_stone' ||
    pieceId === 'bridge_span' ||
    pieceId === 'chimney' ||
    pieceId === 'fountain_basin' ||
    pieceId === 'market_stall' ||
    pieceId === 'market_counter' ||
    pieceId === 'brazier_standing' ||
    pieceId === 'lantern_post' ||
    pieceId === 'banner_standard' ||
    pieceId === 'hearth_fireplace'
  ) {
    return Math.abs(pos.y - terrainY) <= 0.32;
  }
  return false;
}

function areStructuresConnected(a: BuildingInstance, b: BuildingInstance): boolean {
  const defA = BUILDING_PIECES[a.pieceId];
  const defB = BUILDING_PIECES[b.pieceId];

  // Check if any socket on A lands on B's origin
  for (const sock of defA.sockets) {
    if (!sock.providesSupport || !sock.acceptsTypes.includes(b.pieceId)) continue;
    const off = rotateXZ(sock.localPos.x, sock.localPos.z, a.yaw);
    const sx = a.position.x + off.x;
    const sy = a.position.y + sock.localPos.y;
    const sz = a.position.z + off.z;
    const dXZ = Math.hypot(sx - b.position.x, sz - b.position.z);
    if (dXZ <= 0.32 && Math.abs(sy - b.position.y) <= 0.28) {
      return true;
    }
  }

  // Check if any socket on B lands on A's origin
  for (const sock of defB.sockets) {
    if (!sock.providesSupport || !sock.acceptsTypes.includes(a.pieceId)) continue;
    const off = rotateXZ(sock.localPos.x, sock.localPos.z, b.yaw);
    const sx = b.position.x + off.x;
    const sy = b.position.y + sock.localPos.y;
    const sz = b.position.z + off.z;
    const dXZ = Math.hypot(sx - a.position.x, sz - a.position.z);
    if (dXZ <= 0.32 && Math.abs(sy - a.position.y) <= 0.28) {
      return true;
    }
  }

  // Also check physical vertical resting contact (including wide 6m upper pieces spanning multiple 3m bays)
  const lower = a.position.y <= b.position.y ? a : b;
  const upper = a.position.y <= b.position.y ? b : a;
  const lowerDef = BUILDING_PIECES[lower.pieceId];
  const upperDef = BUILDING_PIECES[upper.pieceId];
  const lowerTopY = lower.position.y + lowerDef.dimensions.height;

  if (
    Math.abs(upper.position.y - lowerTopY) <= 0.26 &&
    (isFoundationPiece(lower.pieceId) ||
      isFloorPiece(lower.pieceId) ||
      isBalconyPiece(lower.pieceId) ||
      isPillarPiece(lower.pieceId) ||
      isWallSegmentPiece(lower.pieceId))
  ) {
    const dx = Math.abs(upper.position.x - lower.position.x);
    const dz = Math.abs(upper.position.z - lower.position.z);
    const lowerSpanX =
      lower.pieceId === 'foundation_octagonal' || lower.pieceId === 'floor_octagonal'
        ? BUILDING_OCTAGON_OUTER_APOTHEM + 0.15
        : lowerDef.dimensions.width * 0.52 + 0.15;
    const lowerSpanZ =
      lower.pieceId === 'foundation_octagonal' || lower.pieceId === 'floor_octagonal'
        ? BUILDING_OCTAGON_OUTER_APOTHEM + 0.15
        : Math.max(BUILDING_CELL_SIZE * 0.55, lowerDef.dimensions.depth * 0.52 + 0.15);
    const upperExtraX = upperDef.dimensions.width > 3.5 ? upperDef.dimensions.width * 0.45 : 0;
    const upperExtraZ = upperDef.dimensions.depth > 3.5 ? upperDef.dimensions.depth * 0.45 : 0;
    if (
      dx <= lowerSpanX + upperExtraX &&
      dz <= lowerSpanZ + upperExtraZ &&
      !isFoundationPiece(upperDef.id)
    ) {
      return true;
    }
  }

  // Roof attachments (dormers, chimneys, ridges, spires, cupola lanterns) seated on a roof bay
  if (
    lowerDef.category === 'coberturas' &&
    upperDef.supportRole === 'attachment' &&
    upper.position.y >= lower.position.y - 0.08 &&
    upper.position.y <= lower.position.y + lowerDef.dimensions.height + 0.28
  ) {
    const dx = Math.abs(upper.position.x - lower.position.x);
    const dz = Math.abs(upper.position.z - lower.position.z);
    const spanX = Math.max(BUILDING_CELL_SIZE * 0.55, lowerDef.dimensions.width * 0.52) + 0.15;
    const spanZ = Math.max(BUILDING_CELL_SIZE * 0.55, lowerDef.dimensions.depth * 0.52) + 0.15;
    if (dx <= spanX && dz <= spanZ) {
      return true;
    }
  }

  return false;
}

function getSupportPenalty(from: BuildingInstance, to: BuildingInstance): number {
  const toRole = BUILDING_PIECES[to.pieceId].supportRole;
  // Grounded foundations & pillars transfer strong support; horizontal spans lose stability per hop
  if (isFoundationPiece(from.pieceId) && isFoundationPiece(to.pieceId)) {
    return 0.18;
  }
  if (toRole === 'vertical_support' || toRole === 'span_support') {
    if (Math.abs(to.position.y - from.position.y) > 0.15) {
      return 0.16;
    }
    return 0.28;
  }
  if (toRole === 'attachment') {
    return 0.05;
  }
  if (
    isWallSegmentPiece(from.pieceId) ||
    isPillarPiece(from.pieceId) ||
    isFoundationPiece(from.pieceId)
  ) {
    return 0.18;
  }
  return 0.36;
}

/**
 * Computes structural support graph across all placed buildings via best-stability propagation (Dijkstra-like BFS).
 * Returns stability, supportDepth, connections, and any structures left unsupported.
 */
export function recomputeStructuralIntegrity(
  structures: BuildingInstance[],
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): IntegrityEvalResult {
  const byId = new Map<string, BuildingInstance>();
  const connectionsById = new Map<string, string[]>();

  for (const s of structures) {
    byId.set(s.id, s);
    connectionsById.set(s.id, []);
    s.supported = false;
    s.supportDepth = 99;
    s.stability = 0;
  }

  for (let i = 0; i < structures.length; i++) {
    for (let j = i + 1; j < structures.length; j++) {
      const a = structures[i];
      const b = structures[j];
      if (areStructuresConnected(a, b)) {
        connectionsById.get(a.id)!.push(b.id);
        connectionsById.get(b.id)!.push(a.id);
      }
    }
  }

  // Seed queue with all grounded anchors
  const queue: BuildingInstance[] = [];
  for (const s of structures) {
    s.connections = connectionsById.get(s.id)!;
    if (isPieceGroundedOnTerrain(s.pieceId, s.position, zones, terrainHeightAt)) {
      s.supported = true;
      s.supportDepth = 0;
      s.stability = 1.0;
      queue.push(s);
    }
  }

  while (queue.length > 0) {
    // Pick highest-stability node next
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].stability > queue[bestIdx].stability) {
        bestIdx = i;
      }
    }
    const curr = queue.splice(bestIdx, 1)[0];

    for (const neighborId of curr.connections) {
      const next = byId.get(neighborId);
      if (!next) continue;
      // Only propagate upward or horizontally (or foundation-to-foundation); a hanging floor doesn't support a foundation
      if (next.position.y < curr.position.y - 0.35 && !isFoundationPiece(next.pieceId)) {
        continue;
      }

      const nextStability = Number((curr.stability - getSupportPenalty(curr, next)).toFixed(3));
      if (nextStability > 0.05 && nextStability > next.stability) {
        next.stability = nextStability;
        next.supportDepth = curr.supportDepth + 1;
        next.supported = true;
        queue.push(next);
      }
    }
  }

  const supportedIds = new Set<string>();
  const unsupportedIds: string[] = [];
  for (const s of structures) {
    if (s.supported && s.stability > 0.05) {
      supportedIds.add(s.id);
    } else {
      unsupportedIds.push(s.id);
    }
  }

  return { supportedIds, unsupportedIds, connectionsById };
}

/**
 * Evaluates what support a candidate placement would receive if placed right now.
 */
export function evaluateCandidateSupport(
  pieceId: BuildingPieceId,
  pos: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
  zones: readonly TerrainZone[],
  terrainHeightAt?: (x: number, z: number, refY: number) => number,
): { hasSupport: boolean; stability: number; supportDepth: number; connectedIds: string[] } {
  const temp: BuildingInstance = {
    id: '__candidate__',
    pieceId,
    materialTier: 'wood',
    position: { ...pos },
    yaw,
    connections: [],
    supported: false,
    supportDepth: 99,
    stability: 0,
  };

  const connectedIds: string[] = [];
  let bestStability = 0;
  let bestDepth = 99;

  if (isPieceGroundedOnTerrain(pieceId, pos, zones, terrainHeightAt)) {
    bestStability = 1.0;
    bestDepth = 0;
  }

  for (const existing of structures) {
    if (!areStructuresConnected(existing, temp)) continue;
    connectedIds.push(existing.id);

    if (!existing.supported || existing.stability <= 0.05) continue;
    if (pos.y < existing.position.y - 0.35 && !isFoundationPiece(pieceId)) continue;

    const stab = Number((existing.stability - getSupportPenalty(existing, temp)).toFixed(3));
    if (stab > 0.05 && stab > bestStability) {
      bestStability = stab;
      bestDepth = existing.supportDepth + 1;
    }
  }

  return {
    hasSupport: bestStability > 0.05,
    stability: bestStability,
    supportDepth: bestDepth,
    connectedIds,
  };
}
