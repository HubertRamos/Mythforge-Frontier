import {
  BUILDING_PIECES,
  isBalconyPiece,
  isBedPiece,
  isChestPiece,
  isCraftingStationPiece,
  isFloorPiece,
  isFortificationWallPiece,
  isFoundationPiece,
  isPillarPiece,
  isWallSegmentPiece,
} from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BuildingInstance,
  BuildingPieceId,
} from './buildingTypes';
import {
  CONNECTABLE_WALL_BASE_HEIGHT,
  CONNECTABLE_WALL_FOUNDATION_ANCHOR_PENALTY,
  CONNECTABLE_WALL_HOP_PENALTY,
  evaluateConnectableWallLink,
  isConnectableWallPiece,
  isConnectableWallVerticalStack,
} from './connectableWall';
import {
  getPieceWorldAnchors,
  getSocketEffectiveWorldPose,
  isFullSpanHostSocket,
} from './multiAnchorSnap';
import { getTerrainHeightAt } from '../core/math';
import { TerrainZone, Vec3 } from '../core/types';

export interface IntegrityEvalResult {
  supportedIds: Set<string>;
  unsupportedIds: string[];
  connectionsById: Map<string, string[]>;
}

/**
 * Maximum horizontal center-to-center reach between two connected fortification walls,
 * derived directly from one standard modular foundation width/depth (`BUILDING_CELL_SIZE` = 3.0m).
 */
export const FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN = BUILDING_CELL_SIZE;

/**
 * Maximum vertical elevation difference between two connected fortification walls,
 * derived directly from one standard modular foundation height (`BUILDING_FOUNDATION_HEIGHT` = 0.65m).
 */
export const FORTIFICATION_WALL_MAX_VERTICAL_STEP = BUILDING_FOUNDATION_HEIGHT;

const FORTIFICATION_LIMIT_EPS = 0.015;
const FORTIFICATION_ENDPOINT_TOL = 0.18;
const FORTIFICATION_ANGLE_TOL_RAD = (5 * Math.PI) / 180;
const FORTIFICATION_WALL_HOP_PENALTY = 0.005;
const FORTIFICATION_FOUNDATION_ANCHOR_PENALTY = 0.02;

export type FortificationWallJointType = 'colinear' | 'corner' | 'angled_45';

export type FortificationWallRejectionReason =
  | 'not_fortification_wall'
  | 'horizontal_limit_exceeded'
  | 'vertical_limit_exceeded'
  | 'incompatible_orientation'
  | 'overlapping_segments'
  | 'endpoints_misaligned';

export interface FortificationWallConnectionResult {
  connected: boolean;
  jointType: FortificationWallJointType | null;
  reason: FortificationWallRejectionReason | null;
  horizontalDistance: number;
  verticalDistance: number;
  endpointDistance: number;
}

export interface FortificationWallPose {
  pieceId: BuildingPieceId;
  position: Vec3;
  yaw: number;
}

function getWallEndpointsXZ(pose: FortificationWallPose): [{ x: number; z: number }, { x: number; z: number }] {
  const halfW = BUILDING_PIECES[pose.pieceId].dimensions.width * 0.5;
  const off = rotateXZ(halfW, 0, pose.yaw);
  return [
    { x: pose.position.x - off.x, z: pose.position.z - off.z },
    { x: pose.position.x + off.x, z: pose.position.z + off.z },
  ];
}

function classifyFortificationJoint(yawA: number, yawB: number): FortificationWallJointType | null {
  let diff = Math.abs((yawB - yawA) % Math.PI);
  if (diff < 0) diff += Math.PI;
  if (diff > Math.PI * 0.5) {
    diff = Math.PI - diff;
  }
  if (diff <= FORTIFICATION_ANGLE_TOL_RAD) return 'colinear';
  if (Math.abs(diff - Math.PI * 0.5) <= FORTIFICATION_ANGLE_TOL_RAD) return 'corner';
  if (Math.abs(diff - Math.PI * 0.25) <= FORTIFICATION_ANGLE_TOL_RAD) return 'angled_45';
  return null;
}

/**
 * Validates whether two fortification wall segments (muralhas) may establish a direct
 * structural connection based on orientation, endpoint continuity, and real catalog
 * foundation horizontal/vertical limits.
 */
export function evaluateFortificationWallConnection(
  a: FortificationWallPose,
  b: FortificationWallPose,
): FortificationWallConnectionResult {
  const horizontalDistance = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
  const verticalDistance = Math.abs(b.position.y - a.position.y);

  if (!isFortificationWallPiece(a.pieceId) || !isFortificationWallPiece(b.pieceId)) {
    return {
      connected: false,
      jointType: null,
      reason: 'not_fortification_wall',
      horizontalDistance,
      verticalDistance,
      endpointDistance: Infinity,
    };
  }

  const [a0, a1] = getWallEndpointsXZ(a);
  const [b0, b1] = getWallEndpointsXZ(b);
  const endpointDistance = Math.min(
    Math.hypot(a0.x - b0.x, a0.z - b0.z),
    Math.hypot(a0.x - b1.x, a0.z - b1.z),
    Math.hypot(a1.x - b0.x, a1.z - b0.z),
    Math.hypot(a1.x - b1.x, a1.z - b1.z),
  );

  if (horizontalDistance > FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN + FORTIFICATION_LIMIT_EPS) {
    return {
      connected: false,
      jointType: null,
      reason: 'horizontal_limit_exceeded',
      horizontalDistance,
      verticalDistance,
      endpointDistance,
    };
  }

  if (verticalDistance > FORTIFICATION_WALL_MAX_VERTICAL_STEP + FORTIFICATION_LIMIT_EPS) {
    return {
      connected: false,
      jointType: null,
      reason: 'vertical_limit_exceeded',
      horizontalDistance,
      verticalDistance,
      endpointDistance,
    };
  }

  const jointType = classifyFortificationJoint(a.yaw, b.yaw);
  if (!jointType) {
    return {
      connected: false,
      jointType: null,
      reason: 'incompatible_orientation',
      horizontalDistance,
      verticalDistance,
      endpointDistance,
    };
  }

  const halfWA = BUILDING_PIECES[a.pieceId].dimensions.width * 0.5;
  const halfWB = BUILDING_PIECES[b.pieceId].dimensions.width * 0.5;
  const expectedMinCenter =
    jointType === 'colinear'
      ? halfWA + halfWB - FORTIFICATION_ENDPOINT_TOL
      : jointType === 'corner'
        ? Math.hypot(halfWA, halfWB) - FORTIFICATION_ENDPOINT_TOL
        : Math.hypot(
            halfWA + halfWB * Math.SQRT1_2,
            halfWB * Math.SQRT1_2,
          ) - FORTIFICATION_ENDPOINT_TOL;

  if (horizontalDistance < expectedMinCenter) {
    return {
      connected: false,
      jointType: null,
      reason: 'overlapping_segments',
      horizontalDistance,
      verticalDistance,
      endpointDistance,
    };
  }

  if (endpointDistance > FORTIFICATION_ENDPOINT_TOL) {
    return {
      connected: false,
      jointType: null,
      reason: 'endpoints_misaligned',
      horizontalDistance,
      verticalDistance,
      endpointDistance,
    };
  }

  return {
    connected: true,
    jointType,
    reason: null,
    horizontalDistance,
    verticalDistance,
    endpointDistance,
  };
}

function isFortificationCompatibleAuxPiece(pieceId: BuildingPieceId): boolean {
  const def = BUILDING_PIECES[pieceId];
  return (
    isFoundationPiece(pieceId) ||
    def.supportRole === 'attachment' ||
    pieceId === 'buttress'
  );
}

function canPropagateSupport(from: BuildingInstance, to: BuildingInstance): boolean {
  const fromIsConn = isConnectableWallPiece(from.pieceId);
  const toIsConn = isConnectableWallPiece(to.pieceId);
  if (fromIsConn && toIsConn) {
    return true;
  }
  if (fromIsConn && !toIsConn) {
    // Muralhas never stabilize unsupported conventional structural pieces; only direct attachments (e.g. parapets, machicolations).
    return BUILDING_PIECES[to.pieceId].supportRole === 'attachment';
  }
  if (!fromIsConn && toIsConn) {
    // Accept external support strictly from a foundation seated beneath the wall node.
    return isFoundationPiece(from.pieceId) && from.position.y < to.position.y;
  }

  const fromIsFort = isFortificationWallPiece(from.pieceId);
  const toIsFort = isFortificationWallPiece(to.pieceId);

  if (fromIsFort && toIsFort) {
    // Stepped upward/downward muralha propagation is already bounded by FORTIFICATION_WALL_MAX_VERTICAL_STEP.
    return true;
  }
  if (fromIsFort && !toIsFort) {
    // Muralhas never stabilize unsupported conventional structural pieces; only direct attachments (e.g. parapets, corbels, windows).
    return BUILDING_PIECES[to.pieceId].supportRole === 'attachment';
  }
  if (!fromIsFort && toIsFort) {
    // Muralhas only accept external support from a foundation directly beneath them (never from conventional walls/floors/etc.).
    return isFoundationPiece(from.pieceId) && from.position.y < to.position.y;
  }

  // Conventional structures keep the original elevation rule untouched.
  return !(to.position.y < from.position.y - 0.35 && !isFoundationPiece(to.pieceId));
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
  yaw = 0,
): boolean {
  const def = BUILDING_PIECES[pieceId];
  const checkPoints =
    def.multiAnchorFootprint && def.multiAnchorFootprint.anchors.length >= 2
      ? getPieceWorldAnchors(def, pos, yaw)
      : [pos];

  if (isFoundationPiece(pieceId)) {
    return checkPoints.every((pt) => {
      const terrainY = terrainHeightAt
        ? terrainHeightAt(pt.x, pt.z, pt.y)
        : getTerrainHeightAt(pt.x, pt.z, zones);
      return pt.y >= terrainY - 0.55 && pt.y <= terrainY + 0.85;
    });
  }
  if (
    isPillarPiece(pieceId) ||
    isWallSegmentPiece(pieceId) ||
    isConnectableWallPiece(pieceId) ||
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
    pieceId === 'hearth_fireplace' ||
    isChestPiece(pieceId) ||
    isBedPiece(pieceId) ||
    isCraftingStationPiece(pieceId)
  ) {
    return checkPoints.every((pt) => {
      const terrainY = terrainHeightAt
        ? terrainHeightAt(pt.x, pt.z, pt.y)
        : getTerrainHeightAt(pt.x, pt.z, zones);
      return Math.abs(pt.y - terrainY) <= 0.32;
    });
  }
  return false;
}

function areStructuresConnected(a: BuildingInstance, b: BuildingInstance): boolean {
  const aIsConn = isConnectableWallPiece(a.pieceId);
  const bIsConn = isConnectableWallPiece(b.pieceId);
  if (aIsConn && bIsConn) {
    return (
      evaluateConnectableWallLink(a, b).connected ||
      isConnectableWallVerticalStack(a, b)
    );
  }
  if (aIsConn && !isFortificationCompatibleAuxPiece(b.pieceId)) {
    return false;
  }
  if (bIsConn && !isFortificationCompatibleAuxPiece(a.pieceId)) {
    return false;
  }
  if (aIsConn || bIsConn) {
    const wallNode = aIsConn ? a : b;
    const aux = aIsConn ? b : a;
    if (BUILDING_PIECES[aux.pieceId].supportRole === 'attachment') {
      const dXZ = Math.hypot(aux.position.x - wallNode.position.x, aux.position.z - wallNode.position.z);
      const topY = wallNode.position.y + CONNECTABLE_WALL_BASE_HEIGHT;
      if (dXZ <= BUILDING_CELL_SIZE * 0.55 && Math.abs(aux.position.y - topY) <= 0.3) {
        return true;
      }
    }
  }

  const aIsFort = isFortificationWallPiece(a.pieceId);
  const bIsFort = isFortificationWallPiece(b.pieceId);

  if (aIsFort && bIsFort) {
    return evaluateFortificationWallConnection(a, b).connected;
  }
  if (aIsFort && !isFortificationCompatibleAuxPiece(b.pieceId)) {
    return false;
  }
  if (bIsFort && !isFortificationCompatibleAuxPiece(a.pieceId)) {
    return false;
  }

  const defA = BUILDING_PIECES[a.pieceId];
  const defB = BUILDING_PIECES[b.pieceId];

  const anchorsA = defA.multiAnchorFootprint ? getPieceWorldAnchors(defA, a.position, a.yaw) : [a.position];
  const anchorsB = defB.multiAnchorFootprint ? getPieceWorldAnchors(defB, b.position, b.yaw) : [b.position];

  // Check if any socket on A lands on B's origin or any of B's multi-bay anchors
  for (const sock of defA.sockets) {
    if (!sock.providesSupport || !sock.acceptsTypes.includes(b.pieceId)) continue;
    const { worldPos: sockPos } = getSocketEffectiveWorldPose(defB, a, sock);
    if (
      defB.multiAnchorFootprint &&
      isFullSpanHostSocket(defB, defA, sock, b.yaw, a.yaw) &&
      Math.hypot(sockPos.x - b.position.x, sockPos.z - b.position.z) <= 0.35 &&
      Math.abs(sockPos.y - b.position.y) <= 0.28
    ) {
      return true;
    }
    for (const targetPt of anchorsB) {
      const dXZ = Math.hypot(sockPos.x - targetPt.x, sockPos.z - targetPt.z);
      if (dXZ <= 0.35 && Math.abs(sockPos.y - targetPt.y) <= 0.28) {
        return true;
      }
    }
  }

  // Check if any socket on B lands on A's origin or any of A's multi-bay anchors
  for (const sock of defB.sockets) {
    if (!sock.providesSupport || !sock.acceptsTypes.includes(a.pieceId)) continue;
    const { worldPos: sockPos } = getSocketEffectiveWorldPose(defA, b, sock);
    if (
      defA.multiAnchorFootprint &&
      isFullSpanHostSocket(defA, defB, sock, a.yaw, b.yaw) &&
      Math.hypot(sockPos.x - a.position.x, sockPos.z - a.position.z) <= 0.35 &&
      Math.abs(sockPos.y - a.position.y) <= 0.28
    ) {
      return true;
    }
    for (const targetPt of anchorsA) {
      const dXZ = Math.hypot(sockPos.x - targetPt.x, sockPos.z - targetPt.z);
      if (dXZ <= 0.35 && Math.abs(sockPos.y - targetPt.y) <= 0.28) {
        return true;
      }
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
  const fromIsConn = isConnectableWallPiece(from.pieceId);
  const toIsConn = isConnectableWallPiece(to.pieceId);
  if (fromIsConn && toIsConn) {
    return CONNECTABLE_WALL_HOP_PENALTY;
  }
  if (isFoundationPiece(from.pieceId) && toIsConn) {
    return CONNECTABLE_WALL_FOUNDATION_ANCHOR_PENALTY;
  }
  const fromIsFort = isFortificationWallPiece(from.pieceId);
  const toIsFort = isFortificationWallPiece(to.pieceId);
  if (fromIsFort && toIsFort) {
    // Minimal strictly positive decay lets long fortification perimeters stay stable while remaining cycle-safe.
    return FORTIFICATION_WALL_HOP_PENALTY;
  }
  if (isFoundationPiece(from.pieceId) && toIsFort) {
    return FORTIFICATION_FOUNDATION_ANCHOR_PENALTY;
  }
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
    if (isPieceGroundedOnTerrain(s.pieceId, s.position, zones, terrainHeightAt, s.yaw)) {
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
      if (!canPropagateSupport(curr, next)) {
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

  if (isPieceGroundedOnTerrain(pieceId, pos, zones, terrainHeightAt, yaw)) {
    bestStability = 1.0;
    bestDepth = 0;
  }

  for (const existing of structures) {
    if (!areStructuresConnected(existing, temp)) continue;
    connectedIds.push(existing.id);

    if (!existing.supported || existing.stability <= 0.05) continue;
    if (!canPropagateSupport(existing, temp)) continue;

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
