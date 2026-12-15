import {
  BUILDING_PIECES,
  isBedPiece,
  isChestPiece,
  isDoorPiece,
} from '../building/buildingCatalog';
import { BUILDING_WALL_HEIGHT, BuildingInstance } from '../building/buildingTypes';
import { WORKBENCH_INTERACT_RANGE, WorkbenchStationRecord } from '../crafting/workbenchSession';
import { getTerrainHeightAt } from './math';
import { InteractableDef, TerrainZone, Vec3 } from './types';

export interface ContextualInteractableSelection {
  kind:
    | 'door'
    | 'waystone'
    | 'workbench'
    | 'forage'
    | 'death_backpack'
    | 'chest'
    | 'bed'
    | 'npc_quest'
    | 'npc_merchant'
    | 'quest_parcel';
  id: string;
  name: string;
  actionLabel: string;
  triggerKeyLabel?: string;
}

export interface ContextualDeathBackpackRef {
  id: string;
  x: number;
  y: number;
  z: number;
  itemCount: number;
}

export interface ContextualWorldInteractableRef {
  kind: 'npc_quest' | 'npc_merchant' | 'quest_parcel';
  id: string;
  name: string;
  actionLabel: string;
  triggerKeyLabel?: string;
  x: number;
  y: number;
  z: number;
  maxRange?: number;
}

export interface SelectContextualInteractableInput {
  playerPos: Vec3;
  playerYaw: number;
  aimRayOrigin: Vec3 | null;
  aimRayDir: Vec3 | null;
  structures: readonly BuildingInstance[];
  waystone: InteractableDef | null;
  workbenches?: readonly WorkbenchStationRecord[];
  deathBackpacks?: readonly ContextualDeathBackpackRef[];
  worldInteractables?: readonly ContextualWorldInteractableRef[];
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
 * Selects the nearest or camera-aimed contextual interactable (modular door, waystone, workbench,
 * or recoverable death backpack) within reach of the active character.
 */
export function selectContextualInteractable(
  input: SelectContextualInteractableInput,
): ContextualInteractableSelection | null {
  if (input.blocked) return null;

  const {
    playerPos,
    playerYaw,
    aimRayOrigin,
    aimRayDir,
    structures,
    waystone,
    workbenches,
    deathBackpacks,
    worldInteractables,
    terrainZones,
  } = input;
  const fwdX = Math.sin(playerYaw);
  const fwdZ = Math.cos(playerYaw);

  let bestScore = Infinity;
  let best: ContextualInteractableSelection | null = null;

  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    const isDoor = isDoorPiece(s.pieceId);
    const isChest = !isDoor && isChestPiece(s.pieceId);
    const isBed = !isDoor && !isChest && isBedPiece(s.pieceId);
    if (!isDoor && !isChest && !isBed) continue;

    const dx = s.position.x - playerPos.x;
    const dz = s.position.z - playerPos.z;
    const horizDist = Math.hypot(dx, dz);
    const dy = Math.abs(s.position.y - playerPos.y);
    const maxDist = isDoor ? 4.2 : 3.8;
    if (horizDist > maxDist || dy > 3.2) continue;

    const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
    let score = horizDist - dot * 0.85;

    if (aimRayOrigin && aimRayDir) {
      const center: Vec3 = {
        x: s.position.x,
        y: s.position.y + (isDoor ? BUILDING_WALL_HEIGHT * 0.45 : 0.45),
        z: s.position.z,
      };
      const ray = rayToPointDistance(aimRayOrigin, aimRayDir, center);
      if (ray.alongDist > 0.2 && ray.perpDist < 1.35) {
        score -= (1.35 - ray.perpDist) * 1.4;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      const pieceName = BUILDING_PIECES[s.pieceId]?.name ?? 'Estrutura';
      if (isDoor) {
        best = {
          kind: 'door',
          id: s.id,
          name: pieceName,
          actionLabel: s.isOpen ? 'Fechar Porta [F]' : 'Abrir Porta [F]',
        };
      } else if (isChest) {
        best = {
          kind: 'chest',
          id: s.id,
          name: pieceName,
          actionLabel: 'Abrir Baú [F]',
          triggerKeyLabel: '[F]',
        };
      } else {
        best = {
          kind: 'bed',
          id: s.id,
          name: pieceName,
          actionLabel: 'Definir Ponto de Respawn [F]',
          triggerKeyLabel: '[F]',
        };
      }
    }
  }

  if (deathBackpacks && deathBackpacks.length > 0) {
    for (let i = 0; i < deathBackpacks.length; i++) {
      const pack = deathBackpacks[i];
      if (pack.itemCount <= 0) continue;
      const dx = pack.x - playerPos.x;
      const dz = pack.z - playerPos.z;
      const horizDist = Math.hypot(dx, dz);
      const dy = Math.abs(pack.y - playerPos.y);
      if (horizDist > 3.8 || dy > 2.8) continue;

      const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
      let score = horizDist - dot * 0.9 - 0.15;
      if (aimRayOrigin && aimRayDir) {
        const ray = rayToPointDistance(aimRayOrigin, aimRayDir, {
          x: pack.x,
          y: pack.y + 0.42,
          z: pack.z,
        });
        if (ray.alongDist > 0.1 && ray.perpDist < 1.25) {
          score -= (1.25 - ray.perpDist) * 1.45;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = {
          kind: 'death_backpack',
          id: pack.id,
          name: `Mochila de Morte (${pack.itemCount})`,
          actionLabel: 'Recuperar Itens',
          triggerKeyLabel: '[F]',
        };
      }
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

  if (worldInteractables && worldInteractables.length > 0) {
    for (let i = 0; i < worldInteractables.length; i++) {
      const wi = worldInteractables[i];
      const dx = wi.x - playerPos.x;
      const dz = wi.z - playerPos.z;
      const horizDist = Math.hypot(dx, dz);
      const dy = Math.abs(wi.y - playerPos.y);
      const maxRange = wi.maxRange ?? 3.8;
      if (horizDist > maxRange || dy > 2.8) continue;

      const dot = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;
      let score = horizDist - dot * 0.9 - 0.12;
      if (aimRayOrigin && aimRayDir) {
        const ray = rayToPointDistance(aimRayOrigin, aimRayDir, {
          x: wi.x,
          y: wi.y + (wi.kind === 'quest_parcel' ? 0.38 : 1.05),
          z: wi.z,
        });
        if (ray.alongDist > 0.1 && ray.perpDist < 1.35) {
          score -= (1.35 - ray.perpDist) * 1.45;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = {
          kind: wi.kind,
          id: wi.id,
          name: wi.name,
          actionLabel: wi.actionLabel,
          triggerKeyLabel: wi.triggerKeyLabel ?? '[F]',
        };
      }
    }
  }

  return best;
}
