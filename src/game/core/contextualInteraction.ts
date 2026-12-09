import { BUILDING_PIECES, isDoorPiece } from '../building/buildingCatalog';
import { BuildingInstance } from '../building/buildingTypes';
import { getTerrainHeightAt } from './math';
import { InteractableDef, TerrainZone, Vec3 } from './types';

export interface ContextualInteractableSelection {
  kind: 'door' | 'waystone';
  id: string;
  name: string;
  actionLabel: string;
  distance: number;
  isOpen?: boolean;
}

export interface ContextualInteractionQuery {
  playerPos: Vec3;
  playerYaw: number;
  aimRayOrigin?: Vec3 | null;
  aimRayDir?: Vec3 | null;
  structures: readonly BuildingInstance[];
  waystone: InteractableDef | null;
  terrainZones: readonly TerrainZone[];
  blocked: boolean;
}

const MAX_DOOR_INTERACT_DIST = 3.4;
const MAX_VERTICAL_DELTA = 1.9;

function rayDistanceToPoint(
  origin: Vec3,
  dir: Vec3,
  targetX: number,
  targetY: number,
  targetZ: number,
): { perpDist: number; forwardDist: number } {
  const vx = targetX - origin.x;
  const vy = targetY - origin.y;
  const vz = targetZ - origin.z;
  const t = vx * dir.x + vy * dir.y + vz * dir.z;
  if (t <= 0) {
    return { perpDist: Infinity, forwardDist: t };
  }
  const cx = origin.x + dir.x * t - targetX;
  const cy = origin.y + dir.y * t - targetY;
  const cz = origin.z + dir.z * t - targetZ;
  return { perpDist: Math.hypot(cx, cy, cz), forwardDist: t };
}

/**
 * Selects at most ONE valid contextual interactive world object (interactive door/gate or shrine)
 * near and oriented toward the player/aim ray. Never selects static decorative structures.
 */
export function selectContextualInteractable(
  query: ContextualInteractionQuery,
): ContextualInteractableSelection | null {
  if (query.blocked) {
    return null;
  }

  const { playerPos, playerYaw, aimRayOrigin, aimRayDir, structures, waystone, terrainZones } = query;
  const faceX = Math.sin(playerYaw);
  const faceZ = Math.cos(playerYaw);
  const playerTorsoY = playerPos.y + 1.15;

  let best: ContextualInteractableSelection | null = null;
  let bestScore = Infinity;

  const evaluateCandidate = (
    kind: 'door' | 'waystone',
    id: string,
    name: string,
    actionLabel: string,
    tx: number,
    ty: number,
    tz: number,
    maxDist: number,
    rayTolerance: number,
    isOpen?: boolean,
  ) => {
    const dx = tx - playerPos.x;
    const dz = tz - playerPos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist > maxDist) return;
    if (Math.abs(ty - playerTorsoY) > MAX_VERTICAL_DELTA) return;

    const invLen = horizDist > 1e-4 ? 1 / horizDist : 0;
    const dotFacing = horizDist > 1e-4 ? (dx * faceX + dz * faceZ) * invLen : 1;

    let perpDist = 2.2;
    let aimedByRay = false;
    if (aimRayOrigin && aimRayDir) {
      const rayInfo = rayDistanceToPoint(aimRayOrigin, aimRayDir, tx, ty, tz);
      perpDist = rayInfo.perpDist;
      if (rayInfo.forwardDist > 0.4 && perpDist <= rayTolerance) {
        aimedByRay = true;
      }
    }

    const closeAndFacing = horizDist <= 2.35 && dotFacing >= 0.25;
    const pointBlank = horizDist <= 1.5;
    if (!aimedByRay && !closeAndFacing && !pointBlank) {
      return;
    }

    const facingPenalty = dotFacing < 0 ? 1.15 : (1 - dotFacing) * 0.45;
    const rayPenalty = aimedByRay ? Math.min(perpDist, rayTolerance) * 1.15 : 1.35;
    const score = rayPenalty + horizDist * 0.42 + facingPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = {
        kind,
        id,
        name,
        actionLabel,
        distance: horizDist,
        isOpen,
      };
    }
  };

  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    if (!isDoorPiece(s.pieceId)) continue;
    const isGate =
      s.pieceId === 'gate_portcullis' ||
      s.pieceId === 'door_double' ||
      s.pieceId === 'gate_portcullis_grand' ||
      s.pieceId === 'gate_double_grand';
    const actionLabel = s.isOpen
      ? isGate
        ? 'Fechar Portão'
        : 'Fechar Porta'
      : isGate
        ? 'Abrir Portão'
        : 'Abrir Porta';
    const def = BUILDING_PIECES[s.pieceId];
    evaluateCandidate(
      'door',
      s.id,
      def.name,
      actionLabel,
      s.position.x,
      s.position.y + 1.25,
      s.position.z,
      MAX_DOOR_INTERACT_DIST,
      1.75,
      Boolean(s.isOpen),
    );
  }

  if (waystone) {
    const wy = getTerrainHeightAt(waystone.x, waystone.z, terrainZones);
    evaluateCandidate(
      'waystone',
      waystone.id,
      waystone.name,
      'Ativar Pedra Rúnica',
      waystone.x,
      wy + 1.35,
      waystone.z,
      waystone.interactRange,
      1.7,
    );
  }

  return best;
}
