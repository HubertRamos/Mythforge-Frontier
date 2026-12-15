import { BUILDING_PIECES, isDoorPiece } from '../building/buildingCatalog';
import { BUILDING_WALL_HEIGHT, BuildingInstance } from '../building/buildingTypes';
import { WORKBENCH_INTERACT_RANGE, WorkbenchStationRecord } from '../crafting/workbenchSession';
import { getTerrainHeightAt } from './math';
import { InteractableDef, TerrainZone, Vec3 } from './types';

export interface ContextualInteractableSelection {
  kind: 'door' | 'waystone' | 'workbench' | 'forage';
  id: string;
  name: string;
  actionLabel: string;
  triggerKeyLabel?: string;
}

export interface SelectContextualInteractableInput {
  playerPos: Vec3;
  playerYaw: number;
  aimRayOrigin: Vec3 | null;
  aimRayDir: Vec3 | null;
  structures: readonly BuildingInstance[];
  waystone: InteractableDef | null;
  workbenches?: readonly WorkbenchStationRecord[];
  terrainZones: readonly TerrainZone[];
  blocked: boolean;
}

function rayToPointDistance(origin: Vec3, dir: Vec3, point: Vec3): { perpDist: number; alongDist: number } {
  const vx = point.x - origin.x;
  const vy = point.y - origin.y;
  const vz = point.z - origin.z;
  const alongDist = vx * dir.x + vy * dir.y + vz * dir.z;
  const cx = vx - dir.x * alongDist;
  const cy = vy - dir.y * alongDist;
  const cz = vz - dir.z * alongDist;
  return {
    perpDist: Math.hypot(cx, cy, cz),
    alongDist,
  };
}

/**
 * Selects the nearest or camera-aimed contextual interactable (modular door, waystone, or workbench)
 * within reach of the active character.
 */
export function selectContextualInteractable(
  input: SelectContextualInteractableInput,
): ContextualInteractableSelection | null {
  if (input.blocked) return null;

  const { playerPos, playerYaw, aimRayOrigin, aimRayDir, structures, waystone, workbenches, terrainZones } = input;
  const fwdX = Math.sin(playerYaw);
  const fwdZ = Math.cos(playerYaw);

  let bestScore = Infinity;
  let best: ContextualInteractableSelection | null = null;

  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    if (!isDoorPiece(s.pieceId)) continue;

    const dx = s.position.x - playerPos.x;
    const dz = s.position.z - playerPos.z;
    const horizDist = Math.hypot(dx, dz);
    const dy = Math.abs(s.position.y - playerPos.y);
    if (horizDist > 4.2 || dy > 3.2) continue;

    const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
    let score = horizDist - dot * 0.85;

    if (aimRayOrigin && aimRayDir) {
      const center: Vec3 = {
        x: s.position.x,
        y: s.position.y + BUILDING_WALL_HEIGHT * 0.45,
        z: s.position.z,
      };
      const ray = rayToPointDistance(aimRayOrigin, aimRayDir, center);
      if (ray.alongDist > 0.2 && ray.perpDist < 1.35) {
        score -= (1.35 - ray.perpDist) * 1.4;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      const pieceName = BUILDING_PIECES[s.pieceId]?.name ?? 'Porta';
      best = {
        kind: 'door',
        id: s.id,
        name: pieceName,
        actionLabel: s.isOpen ? 'Fechar Porta [F]' : 'Abrir Porta [F]',
      };
    }
  }

  if (workbenches && workbenches.length > 0) {
    for (let i = 0; i < workbenches.length; i++) {
      const wb = workbenches[i];
      const dx = wb.x - playerPos.x;
      const dz = wb.z - playerPos.z;
      const horizDist = Math.hypot(dx, dz);
      const dy = Math.abs(wb.y - playerPos.y);
      if (horizDist > WORKBENCH_INTERACT_RANGE || dy > 2.6) continue;

      const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
      let score = horizDist - dot * 0.85;
      if (aimRayOrigin && aimRayDir) {
        const ray = rayToPointDistance(aimRayOrigin, aimRayDir, {
          x: wb.x,
          y: wb.y + 0.9,
          z: wb.z,
        });
        if (ray.alongDist > 0.2 && ray.perpDist < 1.25) {
          score -= (1.25 - ray.perpDist) * 1.35;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = {
          kind: 'workbench',
          id: wb.id,
          name: wb.name,
          actionLabel: `Usar ${wb.name} [F]`,
        };
      }
    }
  }

  if (waystone) {
    const wsY = getTerrainHeightAt(waystone.x, waystone.z, terrainZones);
    const dx = waystone.x - playerPos.x;
    const dz = waystone.z - playerPos.z;
    const horizDist = Math.hypot(dx, dz);
    const dy = Math.abs(wsY - playerPos.y);
    const maxRange = waystone.interactRange + 0.45;
    if (horizDist <= maxRange && dy <= 3.0) {
      const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
      let score = horizDist - dot * 0.65;
      if (aimRayOrigin && aimRayDir) {
        const ray = rayToPointDistance(aimRayOrigin, aimRayDir, {
          x: waystone.x,
          y: wsY + 1.1,
          z: waystone.z,
        });
        if (ray.alongDist > 0.2 && ray.perpDist < 1.3) {
          score -= (1.3 - ray.perpDist) * 1.3;
        }
      }
      if (score < bestScore) {
        best = {
          kind: 'waystone',
          id: waystone.id,
          name: waystone.name,
          actionLabel: 'Ativar Pedra Rúnica [E]',
        };
      }
    }
  }

  return best;
}
