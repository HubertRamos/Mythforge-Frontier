import { BUILDING_PIECES } from './buildingCatalog';
import {
  BUILDING_MAX_REACH,
  BuildingInstance,
  BuildingPieceDef,
  PlacementMode,
  PlacementValidationResult,
  SnapCandidate,
} from './buildingTypes';
import { evaluateCandidateSupport } from './structuralIntegrity';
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

    const local = toLocalXZ(actorPos.x, actorPos.z, bPos.x, bPos.z, bYaw);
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
  const halfW = pieceDef.dimensions.width * 0.5 - 0.12;
  const halfD = pieceDef.dimensions.depth * 0.5 - 0.12;
  const minY = pos.y;
  const maxY = pos.y + pieceDef.dimensions.height;

  for (const obs of obstacles) {
    const obsBaseY = obs.baseY ?? 0;
    if (minY >= obsBaseY + obs.height - 0.15 || maxY <= obsBaseY + 0.05) continue;

    if (obs.kind === 'circle') {
      const local = toLocalXZ(obs.x, obs.z, pos.x, pos.z, yaw);
      const cx = Math.max(-halfW, Math.min(halfW, local.x));
      const cz = Math.max(-halfD, Math.min(halfD, local.z));
      const dx = local.x - cx;
      const dz = local.z - cz;
      if (dx * dx + dz * dz < (obs.radius - 0.1) * (obs.radius - 0.1)) {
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

  for (const s of structures) {
    // Allow door to sit inside its snapped doorframe opening
    if (
      pieceDef.id === 'door' &&
      s.pieceId === 'doorframe' &&
      snapCandidate?.hostId === s.id
    ) {
      continue;
    }
    if (pieceDef.id === 'door' && s.pieceId === 'doorframe') {
      const dXZ = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
      if (dXZ < 0.35 && Math.abs(s.position.y - pos.y) < 0.35) continue;
    }
    if (s.pieceId === 'door' && pieceDef.id === 'doorframe') {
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

    // Approximate OBB overlap using symmetric bounding test in each local frame
    const bHalfW = Math.max(0.1, bDef.dimensions.width * 0.5 - 0.22);
    const bHalfD = Math.max(0.1, bDef.dimensions.depth * 0.5 - 0.22);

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
  const reachDist = Math.hypot(
    pos.x - ctx.playerPos.x,
    pos.y - ctx.playerPos.y,
    pos.z - ctx.playerPos.z,
  );
  if (reachDist > BUILDING_MAX_REACH) {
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
  if (pos.y < terrainY - 0.7) {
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

  if (actorOverlapsBuildingBox(ctx.playerPos, ctx.playerRadius, 1.75, pieceDef, pos, yaw)) {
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

  if (overlapsExistingStructure(pieceDef, pos, yaw, ctx.structures, snapCandidate)) {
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

  // Door requires a doorframe snap or alignment in an existing doorframe
  if (pieceDef.id === 'door') {
    const hasDoorframe =
      (snapCandidate && snapCandidate.hostPieceId === 'doorframe') ||
      ctx.structures.some(
        (s) =>
          s.pieceId === 'doorframe' &&
          Math.hypot(s.position.x - pos.x, s.position.z - pos.z) < 0.35 &&
          Math.abs(s.position.y - pos.y) < 0.35,
      );
    if (!hasDoorframe) {
      return {
        valid: false,
        reason: 'Requer parede com porta',
        hasSurface: false,
        hasSupport: false,
        stability: 0,
        supportDepth: 99,
        connectedIds: [],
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
  };
}
