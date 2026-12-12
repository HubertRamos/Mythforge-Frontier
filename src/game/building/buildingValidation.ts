import {
  BUILDING_PIECES,
  isBalconyPiece,
  isDoorPiece,
  isDoorframePiece,
  isFortificationWallPiece,
  isTrimOrAttachmentPiece,
  isWindowPiece,
  isWindowWallPiece,
} from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_MAX_REACH,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_OCTAGON_OUTER_RADIUS,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BuildingInstance,
  BuildingPieceDef,
  BuildingPieceId,
  PlacementMode,
  PlacementValidationResult,
  SnapAnchorEvaluation,
  SnapCandidate,
} from './buildingTypes';
import {
  evaluateMultiAnchorFreeSupport,
  evaluateMultiAnchorSockets,
  getPieceWorldAnchors,
} from './multiAnchorSnap';
import {
  CONNECTABLE_WALL_LIMIT_EPS,
  CONNECTABLE_WALL_MIN_SPACING,
  evaluateConnectableWallLink,
  getConventionalWallEndpointsXZ,
  isConnectableWallPiece,
  isConventionalWallForConnectable,
} from './connectableWall';
import {
  evaluateCandidateSupport,
  evaluateFortificationWallConnection,
  FORTIFICATION_WALL_MAX_VERTICAL_STEP,
} from './structuralIntegrity';
import { getTerrainHeightAt } from '../core/math';
import { ArenaBounds, ObstacleShape, TerrainZone, Vec2, Vec3 } from '../core/types';

function toLocalXZ(px: number, pz: number, originX: number, originZ: number, yaw: number): Vec2 {
  const dx = px - originX;
  const dz = pz - originZ;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: dx * c - dz * s,
    z: dx * s + dz * c,
  };
}

function isOctagonShapePiece(id: BuildingPieceId): boolean {
  return id === 'foundation_octagonal' || id === 'floor_octagonal' || id === 'roof_octagonal';
}

function isColinearYaw(yawA: number, yawB: number, tolRad = (5 * Math.PI) / 180): boolean {
  let diff = Math.abs((yawB - yawA) % Math.PI);
  if (diff < 0) diff += Math.PI;
  if (diff > Math.PI * 0.5) diff = Math.PI - diff;
  return diff <= tolRad;
}

/**
 * Permits clean flush tangent continuation between a fortification wall (including 0.96m-deep
 * wall_fortress_tall) and a foundation_octagonal edge without allowing the wall to intersect the deck.
 */
function isTangentFortificationOctagonJoin(
  fortPos: Vec3,
  fortYaw: number,
  octPos: Vec3,
  octYaw: number,
): boolean {
  const dy = fortPos.y - octPos.y;
  if (
    Math.abs(dy) > FORTIFICATION_WALL_MAX_VERTICAL_STEP + 0.02 &&
    Math.abs(dy - BUILDING_FOUNDATION_HEIGHT) > 0.02
  ) {
    return false;
  }
  const localCenter = toLocalXZ(fortPos.x, fortPos.z, octPos.x, octPos.z, octYaw);
  const relYaw = fortYaw - octYaw;
  for (let k = 0; k < 8; k++) {
    const theta = k * (Math.PI / 4);
    const edgeYaw = -theta;
    if (!isColinearYaw(relYaw, edgeYaw)) continue;
    const edgeX = BUILDING_OCTAGON_WALL_APOTHEM * Math.sin(theta);
    const edgeZ = -BUILDING_OCTAGON_WALL_APOTHEM * Math.cos(theta);
    const relToEdge = toLocalXZ(localCenter.x, localCenter.z, edgeX, edgeZ, edgeYaw);
    if (Math.abs(relToEdge.z) > 0.18) continue;
    if (
      Math.abs(relToEdge.x) <= 0.18 ||
      Math.abs(Math.abs(relToEdge.x) - BUILDING_CELL_SIZE) <= 0.18
    ) {
      return true;
    }
  }
  return false;
}

const OCT_NORMALS_LOCAL: readonly Vec2[] = [
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: Math.SQRT1_2, z: Math.SQRT1_2 },
  { x: Math.SQRT1_2, z: -Math.SQRT1_2 },
];

const OCT_VERTICES_LOCAL: readonly Vec2[] = Array.from({ length: 8 }, (_, k) => {
  const a = (k + 0.5) * (Math.PI / 4);
  return { x: Math.cos(a), z: Math.sin(a) };
});

function octExtentAlongWorldAxis(
  octYaw: number,
  radius: number,
  axisX: number,
  axisZ: number,
): number {
  const c = Math.cos(octYaw);
  const s = Math.sin(octYaw);
  // Rotate world axis into octagon local frame
  const lx = axisX * c - axisZ * s;
  const lz = axisX * s + axisZ * c;
  let maxProj = 0;
  for (let i = 0; i < 8; i++) {
    const v = OCT_VERTICES_LOCAL[i];
    const p = Math.abs(v.x * lx + v.z * lz) * radius;
    if (p > maxProj) maxProj = p;
  }
  return maxProj;
}

function boxExtentAlongWorldAxis(
  boxYaw: number,
  halfW: number,
  halfD: number,
  axisX: number,
  axisZ: number,
): number {
  const c = Math.cos(boxYaw);
  const s = Math.sin(boxYaw);
  const lx = axisX * c - axisZ * s;
  const lz = axisX * s + axisZ * c;
  return halfW * Math.abs(lx) + halfD * Math.abs(lz);
}

function satShapeOverlapXZ(
  aIsOct: boolean,
  aPos: Vec3,
  aYaw: number,
  aHalfW: number,
  aHalfD: number,
  bIsOct: boolean,
  bPos: Vec3,
  bYaw: number,
  bHalfW: number,
  bHalfD: number,
): boolean {
  const dx = bPos.x - aPos.x;
  const dz = bPos.z - aPos.z;
  const insetOctR = Math.max(0.2, BUILDING_OCTAGON_OUTER_RADIUS - 0.24);
  const insetOctA = Math.max(0.2, BUILDING_OCTAGON_OUTER_APOTHEM - 0.22);

  const checkAxis = (ax: number, az: number): boolean => {
    const dist = Math.abs(dx * ax + dz * az);
    const extA = aIsOct
      ? octExtentAlongWorldAxis(aYaw, insetOctR, ax, az)
      : boxExtentAlongWorldAxis(aYaw, aHalfW, aHalfD, ax, az);
    const extB = bIsOct
      ? octExtentAlongWorldAxis(bYaw, insetOctR, ax, az)
      : boxExtentAlongWorldAxis(bYaw, bHalfW, bHalfD, ax, az);
    return dist < extA + extB;
  };

  if (aIsOct) {
    const ca = Math.cos(aYaw);
    const sa = Math.sin(aYaw);
    for (let i = 0; i < 4; i++) {
      const n = OCT_NORMALS_LOCAL[i];
      const wx = n.x * ca + n.z * sa;
      const wz = -n.x * sa + n.z * ca;
      const extB = bIsOct
        ? octExtentAlongWorldAxis(bYaw, insetOctR, wx, wz)
        : boxExtentAlongWorldAxis(bYaw, bHalfW, bHalfD, wx, wz);
      if (Math.abs(dx * wx + dz * wz) >= insetOctA + extB) return false;
    }
  } else {
    const ca = Math.cos(aYaw);
    const sa = Math.sin(aYaw);
    if (!checkAxis(ca, -sa)) return false;
    if (!checkAxis(sa, ca)) return false;
  }

  if (bIsOct) {
    const cb = Math.cos(bYaw);
    const sb = Math.sin(bYaw);
    for (let i = 0; i < 4; i++) {
      const n = OCT_NORMALS_LOCAL[i];
      const wx = n.x * cb + n.z * sb;
      const wz = -n.x * sb + n.z * cb;
      const extA = aIsOct
        ? octExtentAlongWorldAxis(aYaw, insetOctR, wx, wz)
        : boxExtentAlongWorldAxis(aYaw, aHalfW, aHalfD, wx, wz);
      if (Math.abs(dx * wx + dz * wz) >= extA + insetOctA) return false;
    }
  } else {
    const cb = Math.cos(bYaw);
    const sb = Math.sin(bYaw);
    if (!checkAxis(cb, -sb)) return false;
    if (!checkAxis(sb, cb)) return false;
  }

  return true;
}

function actorOverlapsBuildingBox(
  actorPos: Vec3,
  actorRadius: number,
  actorHeight: number,
  pieceDef: BuildingPieceDef,
  bPos: Vec3,
  bYaw: number,
): boolean {
  const margin = 0.08;
  for (const col of pieceDef.colliders) {
    if (col.isStepBlocked) {
      // Foundations don't block placement beneath the player's feet if player is standing above deck
      if (actorPos.y >= bPos.y + col.offsetY + col.halfHeight - 0.15) continue;
    }
    const minY = bPos.y + col.offsetY - col.halfHeight;
    const maxY = bPos.y + col.offsetY + col.halfHeight;
    if (actorPos.y + actorHeight <= minY + 0.05 || actorPos.y >= maxY - 0.05) {
      continue;
    }

    const colYaw = bYaw + (col.offsetYaw ?? 0);
    const local = toLocalXZ(actorPos.x, actorPos.z, bPos.x, bPos.z, colYaw);
    const dx = Math.abs(local.x - col.offsetX);
    const dz = Math.abs(local.z - col.offsetZ);
    if (dx < col.halfWidth + actorRadius - margin && dz < col.halfDepth + actorRadius - margin) {
      return true;
    }
  }
  return false;
}

function overlapsArenaObstacles(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  obstacles: readonly ObstacleShape[],
): boolean {
  const isOct = isOctagonShapePiece(pieceDef.id);
  const halfW = pieceDef.dimensions.width * 0.5 - 0.12;
  const halfD = pieceDef.dimensions.depth * 0.5 - 0.12;
  const minY = pos.y;
  const maxY = pos.y + pieceDef.dimensions.height;

  for (const obs of obstacles) {
    const obsBaseY = obs.baseY ?? 0;
    if (minY >= obsBaseY + obs.height - 0.15 || maxY <= obsBaseY + 0.05) continue;

    if (obs.kind === 'circle') {
      const local = toLocalXZ(obs.x, obs.z, pos.x, pos.z, yaw);
      if (isOct) {
        const ax = Math.abs(local.x);
        const az = Math.abs(local.z);
        const octDist = Math.max(ax, az, (ax + az) * Math.SQRT1_2);
        if (octDist < BUILDING_OCTAGON_OUTER_APOTHEM - 0.12 + obs.radius - 0.1) {
          return true;
        }
      } else {
        const cx = Math.max(-halfW, Math.min(halfW, local.x));
        const cz = Math.max(-halfD, Math.min(halfD, local.z));
        const dx = local.x - cx;
        const dz = local.z - cz;
        if (dx * dx + dz * dz < (obs.radius - 0.1) * (obs.radius - 0.1)) {
          return true;
        }
      }
    } else if (isOct) {
      if (
        satShapeOverlapXZ(
          true,
          pos,
          yaw,
          halfW,
          halfD,
          false,
          { x: obs.x, y: obsBaseY, z: obs.z },
          obs.rotationY ?? 0,
          Math.max(0.1, obs.halfWidth - 0.15),
          Math.max(0.1, obs.halfDepth - 0.15),
        )
      ) {
        return true;
      }
    } else {
      const local = toLocalXZ(obs.x, obs.z, pos.x, pos.z, yaw);
      if (
        Math.abs(local.x) < halfW + obs.halfWidth - 0.15 &&
        Math.abs(local.z) < halfD + obs.halfDepth - 0.15
      ) {
        return true;
      }
    }
  }
  return false;
}

function isExtendedWindowHost(hostId: BuildingPieceDef['id'], windowId: BuildingPieceDef['id']): boolean {
  if (isWindowWallPiece(hostId)) return true;
  if (
    windowId === 'window_lancet' &&
    (hostId === 'wall_stone' ||
      hostId === 'wall_battlement' ||
      hostId === 'wall_tall_stone' ||
      hostId === 'wall_fortress_tall' ||
      hostId === 'wall_hall_lancet')
  ) {
    return true;
  }
  if (
    windowId === 'window_rose' &&
    (hostId === 'wall_gable' ||
      hostId === 'wall_gable_wide' ||
      hostId === 'wall_stone' ||
      hostId === 'wall_tall_stone' ||
      hostId === 'wall_fortress_tall' ||
      hostId === 'wall_hall_lancet')
  ) {
    return true;
  }
  if (
    windowId === 'window_rose_grand' &&
    (hostId === 'wall_gable_wide' ||
      hostId === 'wall_fortress_tall' ||
      hostId === 'wall_hall_lancet' ||
      hostId === 'gatehouse_arch_wide' ||
      hostId === 'wall_tall_stone')
  ) {
    return true;
  }
  if (
    windowId === 'window_tall_mullioned' &&
    (hostId === 'window_wall_tall' ||
      hostId === 'wall_tall_timber' ||
      hostId === 'wall_tall_plaster' ||
      hostId === 'wall_tall_stone')
  ) {
    return true;
  }
  if (
    windowId === 'window_shuttered' &&
    (hostId === 'wall_timber_tudor' ||
      hostId === 'wall_plaster' ||
      hostId === 'wall_tall_timber' ||
      hostId === 'wall_tall_plaster')
  ) {
    return true;
  }
  return false;
}

function overlapsExistingStructure(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
  snapCandidate: SnapCandidate | null,
): boolean {
  const aHalfW = Math.max(0.1, pieceDef.dimensions.width * 0.5 - 0.22);
  const aHalfD = Math.max(0.1, pieceDef.dimensions.depth * 0.5 - 0.22);
  const aMinY = pos.y + 0.12;
  const aMaxY = pos.y + pieceDef.dimensions.height - 0.12;
  const aIsOct = isOctagonShapePiece(pieceDef.id);

  for (const s of structures) {
    // Allow doors inside their matching doorframe or arch openings
    if (isDoorPiece(pieceDef.id) && isDoorframePiece(s.pieceId)) {
      if (snapCandidate?.hostId === s.id) continue;
      const dXZ = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
      if (dXZ < 0.35 && Math.abs(s.position.y - pos.y) < 0.35) continue;
    }
    if (isDoorPiece(s.pieceId) && isDoorframePiece(pieceDef.id)) {
      continue;
    }

    // Allow windows inside their matching window walls or gothic stone walls
    if (isWindowPiece(pieceDef.id) && isExtendedWindowHost(s.pieceId, pieceDef.id)) {
      if (snapCandidate?.hostId === s.id) continue;
      const dXZ = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
      if (dXZ < 0.42 && Math.abs(pos.y - s.position.y) < 3.2) continue;
    }
    if (isWindowPiece(s.pieceId) && isExtendedWindowHost(pieceDef.id, s.pieceId)) {
      continue;
    }

    // Allow architectural trims/chimneys/awnings/vaults/balconies without blocking hosts
    if ((isTrimOrAttachmentPiece(pieceDef.id) || pieceDef.id === 'chimney') && snapCandidate?.hostId === s.id) {
      continue;
    }
    if (isTrimOrAttachmentPiece(pieceDef.id) && s.pieceId !== pieceDef.id && !isTrimOrAttachmentPiece(s.pieceId)) {
      continue;
    }
    if (isTrimOrAttachmentPiece(s.pieceId) && !isTrimOrAttachmentPiece(pieceDef.id)) {
      continue;
    }
    if (isBalconyPiece(pieceDef.id) && !isBalconyPiece(s.pieceId) && snapCandidate?.hostId === s.id) {
      continue;
    }

    const bDef = BUILDING_PIECES[s.pieceId];
    const bMinY = s.position.y + 0.12;
    const bMaxY = s.position.y + bDef.dimensions.height - 0.12;
    if (aMaxY <= bMinY || aMinY >= bMaxY) continue;

    // Exact same center pose check
    const distXZ = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
    if (distXZ < 0.32 && Math.abs(s.position.y - pos.y) < 0.32) {
      return true;
    }

    // Enforce minimum center-to-center spacing between experimental auto-connecting wall piers
    if (isConnectableWallPiece(pieceDef.id) && isConnectableWallPiece(s.pieceId)) {
      if (distXZ < CONNECTABLE_WALL_MIN_SPACING - CONNECTABLE_WALL_LIMIT_EPS) {
        return true;
      }
      continue;
    }

    // Allow a connectable wall pier to cleanly seat around a conventional wall's vertical endpoint (wall_corner snap)
    if (isConnectableWallPiece(pieceDef.id) && isConventionalWallForConnectable(s.pieceId)) {
      const [e0, e1] = getConventionalWallEndpointsXZ(s);
      if (
        Math.hypot(pos.x - e0.x, pos.z - e0.z) <= 0.3 ||
        Math.hypot(pos.x - e1.x, pos.z - e1.z) <= 0.3
      ) {
        continue;
      }
    }
    if (isConventionalWallForConnectable(pieceDef.id) && isConnectableWallPiece(s.pieceId)) {
      const [e0, e1] = getConventionalWallEndpointsXZ({ pieceId: pieceDef.id, position: pos, yaw });
      if (
        Math.hypot(s.position.x - e0.x, s.position.z - e0.z) <= 0.3 ||
        Math.hypot(s.position.x - e1.x, s.position.z - e1.z) <= 0.3
      ) {
        continue;
      }
    }

    // Allow clean mitered corner/angled end joints between thick fortification walls (e.g. wall_fortress_tall 0.96m depth)
    if (isFortificationWallPiece(pieceDef.id) && isFortificationWallPiece(s.pieceId)) {
      const fortConn = evaluateFortificationWallConnection(s, {
        pieceId: pieceDef.id,
        position: pos,
        yaw,
      });
      if (fortConn.connected && (fortConn.jointType === 'corner' || fortConn.jointType === 'angled_45')) {
        continue;
      }
    }

    const bHalfW = Math.max(0.1, bDef.dimensions.width * 0.5 - 0.22);
    const bHalfD = Math.max(0.1, bDef.dimensions.depth * 0.5 - 0.22);
    const bIsOct = isOctagonShapePiece(s.pieceId);

    if (aIsOct || bIsOct) {
      if (
        (isFortificationWallPiece(pieceDef.id) &&
          s.pieceId === 'foundation_octagonal' &&
          isTangentFortificationOctagonJoin(pos, yaw, s.position, s.yaw)) ||
        (pieceDef.id === 'foundation_octagonal' &&
          isFortificationWallPiece(s.pieceId) &&
          isTangentFortificationOctagonJoin(s.position, s.yaw, pos, yaw))
      ) {
        continue;
      }
      if (satShapeOverlapXZ(aIsOct, pos, yaw, aHalfW, aHalfD, bIsOct, s.position, s.yaw, bHalfW, bHalfD)) {
        return true;
      }
      continue;
    }

    const localInA = toLocalXZ(s.position.x, s.position.z, pos.x, pos.z, yaw);
    const localInB = toLocalXZ(pos.x, pos.z, s.position.x, s.position.z, s.yaw);

    // Project B extents into A's axes
    const cosDiff = Math.abs(Math.cos(s.yaw - yaw));
    const sinDiff = Math.abs(Math.sin(s.yaw - yaw));
    const projBWInA = bHalfW * cosDiff + bHalfD * sinDiff;
    const projBDInA = bHalfW * sinDiff + bHalfD * cosDiff;
    const overlapInA =
      Math.abs(localInA.x) < aHalfW + projBWInA && Math.abs(localInA.z) < aHalfD + projBDInA;

    const projAWInB = aHalfW * cosDiff + aHalfD * sinDiff;
    const projADInB = aHalfW * sinDiff + aHalfD * cosDiff;
    const overlapInB =
      Math.abs(localInB.x) < bHalfW + projAWInB && Math.abs(localInB.z) < bHalfD + projADInB;

    if (overlapInA && overlapInB) {
      return true;
    }
  }
  return false;
}

export interface CreativeValidationOptions {
  maxReach?: number;
  allowFloating?: boolean;
  ignoreActorCollision?: boolean;
  ignoreOverlap?: boolean;
}

export interface ValidationContext {
  playerPos: Vec3;
  playerRadius: number;
  enemyPos: Vec3 | null;
  enemyRadius: number;
  obstacles: readonly ObstacleShape[];
  bounds: ArenaBounds;
  zones: readonly TerrainZone[];
  structures: readonly BuildingInstance[];
  terrainHeightAt?: (x: number, z: number, refY: number) => number;
  creativeOptions?: CreativeValidationOptions;
}

/**
 * Shared placement validation for both Snap and Free Placement modes.
 * Checks reach, arena boundaries, surface grounding, obstacle & actor collisions,
 * structure overlap, and structural integrity support.
 */
export function validatePlacement(
  pieceDef: BuildingPieceDef,
  pos: Vec3,
  yaw: number,
  mode: PlacementMode,
  snapCandidate: SnapCandidate | null,
  ctx: ValidationContext,
): PlacementValidationResult {
  const maxReach = ctx.creativeOptions?.maxReach ?? BUILDING_MAX_REACH;
  const reachDist = Math.hypot(
    pos.x - ctx.playerPos.x,
    pos.y - ctx.playerPos.y,
    pos.z - ctx.playerPos.z,
  );
  if (reachDist > maxReach) {
    return {
      valid: false,
      reason: 'Fora de alcance',
      hasSurface: false,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  const radial = Math.hypot(pos.x, pos.z);
  if (radial > ctx.bounds.radius - 0.6) {
    return {
      valid: false,
      reason: 'Fora dos limites da arena',
      hasSurface: false,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  const terrainY = ctx.terrainHeightAt
    ? ctx.terrainHeightAt(pos.x, pos.z, pos.y)
    : getTerrainHeightAt(pos.x, pos.z, ctx.zones);
  const anchorCheckPoints =
    pieceDef.multiAnchorFootprint && pieceDef.multiAnchorFootprint.anchors.length >= 2
      ? getPieceWorldAnchors(pieceDef, pos, yaw)
      : [pos];
  for (const pt of anchorCheckPoints) {
    const ptTerrainY = ctx.terrainHeightAt
      ? ctx.terrainHeightAt(pt.x, pt.z, pt.y)
      : getTerrainHeightAt(pt.x, pt.z, ctx.zones);
    if (pt.y < ptTerrainY - 0.7) {
      return {
        valid: false,
        reason: 'Abaixo do terreno',
        hasSurface: false,
        hasSupport: false,
        stability: 0,
        supportDepth: 99,
        connectedIds: [],
      };
    }
  }

  if (
    !ctx.creativeOptions?.ignoreActorCollision &&
    actorOverlapsBuildingBox(ctx.playerPos, ctx.playerRadius, 1.75, pieceDef, pos, yaw)
  ) {
    return {
      valid: false,
      reason: 'Bloqueado pelo personagem',
      hasSurface: true,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  if (
    !ctx.creativeOptions?.ignoreActorCollision &&
    ctx.enemyPos &&
    actorOverlapsBuildingBox(ctx.enemyPos, ctx.enemyRadius, 2.0, pieceDef, pos, yaw)
  ) {
    return {
      valid: false,
      reason: 'Bloqueado por inimigo',
      hasSurface: true,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  if (overlapsArenaObstacles(pieceDef, pos, yaw, ctx.obstacles)) {
    return {
      valid: false,
      reason: 'Colisão com obstáculo',
      hasSurface: true,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  if (
    !ctx.creativeOptions?.ignoreOverlap &&
    overlapsExistingStructure(pieceDef, pos, yaw, ctx.structures, snapCandidate)
  ) {
    return {
      valid: false,
      reason: 'Sobreposição com estrutura',
      hasSurface: true,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: [],
    };
  }

  // Doors require matching doorframe or arch snap or alignment
  if (isDoorPiece(pieceDef.id)) {
    const allowedFrames: readonly BuildingPieceDef['id'][] =
      pieceDef.id === 'door_double'
        ? ['doorframe_double']
        : pieceDef.id === 'gate_double_grand' || pieceDef.id === 'gate_portcullis_grand'
          ? ['gatehouse_arch_wide']
          : pieceDef.id === 'door_tall'
            ? ['doorframe_tall', 'colonnade_arch_tall', 'wall_storefront_wide', 'doorframe_double']
            : pieceDef.id === 'gate_portcullis'
              ? ['doorframe_double', 'arch', 'arch_pointed_gothic', 'doorframe_tall']
              : ['doorframe', 'arch_pointed_gothic', 'doorframe_tall'];
    const hasDoorframe =
      (snapCandidate && allowedFrames.includes(snapCandidate.hostPieceId)) ||
      ctx.structures.some(
        (s) =>
          allowedFrames.includes(s.pieceId) &&
          Math.hypot(s.position.x - pos.x, s.position.z - pos.z) < 0.45 &&
          Math.abs(s.position.y - pos.y) < 0.45,
      );
    if (!hasDoorframe) {
      return {
        valid: false,
        reason:
          pieceDef.id === 'gate_double_grand' || pieceDef.id === 'gate_portcullis_grand'
            ? 'Requer pórtico monumental de 6m'
            : pieceDef.id === 'door_double' || pieceDef.id === 'gate_portcullis'
              ? 'Requer portal duplo ou arco'
              : 'Requer parede com porta',
        hasSurface: false,
        hasSupport: false,
        stability: 0,
        supportDepth: 99,
        connectedIds: [],
      };
    }
  }

  // Windows require matching window wall (or stone/gable wall for gothic windows)
  if (isWindowPiece(pieceDef.id)) {
    const allowedWalls: readonly BuildingPieceDef['id'][] =
      pieceDef.id === 'window_large'
        ? ['window_wall_wide']
        : pieceDef.id === 'window_tall_mullioned'
          ? ['window_wall_tall', 'wall_tall_timber', 'wall_tall_plaster', 'wall_tall_stone']
          : pieceDef.id === 'window_lancet'
            ? ['window_wall', 'wall_arch_window', 'wall_stone', 'wall_battlement', 'wall_tall_stone', 'wall_fortress_tall', 'wall_hall_lancet']
            : pieceDef.id === 'window_rose'
              ? ['window_wall', 'window_wall_wide', 'wall_arch_window', 'wall_gable', 'wall_gable_wide', 'wall_stone', 'wall_tall_stone', 'wall_hall_lancet']
              : pieceDef.id === 'window_rose_grand'
                ? ['wall_gable_wide', 'wall_fortress_tall', 'wall_hall_lancet', 'gatehouse_arch_wide', 'wall_tall_stone']
                : pieceDef.id === 'window_shuttered'
                  ? ['window_wall', 'wall_arch_window', 'wall_timber_tudor', 'wall_plaster', 'wall_tall_timber', 'wall_tall_plaster']
                  : ['window_wall', 'wall_arch_window', 'window_wall_tall'];
    const expectedOffsetY =
      pieceDef.id === 'window_large'
        ? 0.85
        : pieceDef.id === 'window_tall_mullioned'
          ? 1.15
          : pieceDef.id === 'window_rose_grand'
            ? 2.2
            : 0.9;
    const yTol =
      pieceDef.id === 'window_rose' ||
      pieceDef.id === 'window_rose_grand' ||
      pieceDef.id === 'window_lancet'
        ? 2.6
        : 0.65;
    const hasWindowWall =
      (snapCandidate && allowedWalls.includes(snapCandidate.hostPieceId)) ||
      ctx.structures.some(
        (s) =>
          allowedWalls.includes(s.pieceId) &&
          Math.hypot(s.position.x - pos.x, s.position.z - pos.z) < 0.42 &&
          Math.abs(s.position.y + expectedOffsetY - pos.y) < yTol,
      );
    if (!hasWindowWall) {
      return {
        valid: false,
        reason:
          pieceDef.id === 'window_large'
            ? 'Requer parede com janela dupla'
            : 'Requer parede compatível com janela',
        hasSurface: false,
        hasSupport: false,
        stability: 0,
        supportDepth: 99,
        connectedIds: [],
      };
    }
  }

  if (
    mode === 'snap' &&
    snapCandidate &&
    isConnectableWallPiece(pieceDef.id) &&
    isConnectableWallPiece(snapCandidate.hostPieceId)
  ) {
    const host = ctx.structures.find((s) => s.id === snapCandidate.hostId);
    if (host) {
      const linkCheck = evaluateConnectableWallLink(host, {
        pieceId: pieceDef.id,
        position: pos,
        yaw,
      });
      if (!linkCheck.connected) {
        const reason =
          linkCheck.reason === 'horizontal_limit_exceeded'
            ? 'Distância horizontal excede o limite de 1 fundação'
            : linkCheck.reason === 'vertical_limit_exceeded'
              ? 'Desnível vertical excede o limite de 1 fundação'
              : 'Muito próximo de outra muralha conectável';
        return {
          valid: false,
          reason,
          hasSurface: false,
          hasSupport: false,
          stability: 0,
          supportDepth: 99,
          connectedIds: [],
        };
      }
    }
  }

  if (
    mode === 'snap' &&
    snapCandidate &&
    isFortificationWallPiece(pieceDef.id) &&
    isFortificationWallPiece(snapCandidate.hostPieceId)
  ) {
    const host = ctx.structures.find((s) => s.id === snapCandidate.hostId);
    if (host) {
      const fortCheck = evaluateFortificationWallConnection(host, {
        pieceId: pieceDef.id,
        position: pos,
        yaw,
      });
      if (!fortCheck.connected) {
        const reason =
          fortCheck.reason === 'horizontal_limit_exceeded'
            ? 'Distância horizontal excede o limite de 1 fundação'
            : fortCheck.reason === 'vertical_limit_exceeded'
              ? 'Desnível vertical excede o limite de 1 fundação'
              : 'Conexão de muralha desalinhada';
        return {
          valid: false,
          reason,
          hasSurface: false,
          hasSupport: false,
          stability: 0,
          supportDepth: 99,
          connectedIds: [],
        };
      }
    }
  }

  const allowFloating = Boolean(ctx.creativeOptions?.allowFloating);
  let anchorEvaluation: SnapAnchorEvaluation | undefined;
  if (pieceDef.multiAnchorFootprint && pieceDef.multiAnchorFootprint.anchors.length >= 2) {
    anchorEvaluation =
      mode === 'snap'
        ? snapCandidate?.anchorEvaluation ??
          evaluateMultiAnchorSockets(pieceDef, pos, yaw, ctx.structures)
        : evaluateMultiAnchorFreeSupport(
            pieceDef,
            pos,
            yaw,
            ctx.structures,
            ctx.zones,
            ctx.terrainHeightAt,
          );

    if (!allowFloating && !anchorEvaluation.allMatched) {
      return {
        valid: false,
        reason: `Requer ${anchorEvaluation.requiredCount} apoios alinhados (${anchorEvaluation.matchedCount}/${anchorEvaluation.requiredCount})`,
        hasSurface: false,
        hasSupport: false,
        stability: 0,
        supportDepth: 99,
        connectedIds: [],
        anchorEvaluation,
      };
    }
  }

  const support = evaluateCandidateSupport(
    pieceDef.id,
    pos,
    yaw,
    ctx.structures,
    ctx.zones,
    ctx.terrainHeightAt,
  );

  if (allowFloating) {
    return {
      valid: true,
      reason: null,
      hasSurface: true,
      hasSupport: true,
      stability: support.hasSupport ? support.stability : 1.0,
      supportDepth: support.hasSupport ? support.supportDepth : 0,
      connectedIds: support.connectedIds,
      anchorEvaluation,
    };
  }

  // Check if free-mode surface requirement is met
  const hasSurface =
    mode === 'snap'
      ? snapCandidate !== null || support.hasSupport
      : support.hasSupport ||
        (pieceDef.canPlaceOnTerrain && Math.abs(pos.y - terrainY) <= 0.85);

  if (!hasSurface || !support.hasSupport) {
    return {
      valid: false,
      reason: 'Sem sustentação estrutural',
      hasSurface,
      hasSupport: false,
      stability: 0,
      supportDepth: 99,
      connectedIds: support.connectedIds,
      anchorEvaluation,
    };
  }

  return {
    valid: true,
    reason: null,
    hasSurface: true,
    hasSupport: true,
    stability: support.stability,
    supportDepth: support.supportDepth,
    connectedIds: support.connectedIds,
    anchorEvaluation,
  };
}
