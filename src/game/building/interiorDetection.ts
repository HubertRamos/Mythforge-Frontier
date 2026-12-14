import { Vec3 } from '../core/types';
import {
  BUILDING_PIECES,
  isBalconyPiece,
  isDoorframePiece,
  isDoorPiece,
  isFloorPiece,
  isFortificationWallPiece,
  isPillarPiece,
  isRoofPiece,
  isWallSegmentPiece,
  isWindowWallPiece,
} from './buildingCatalog';
import { BuildingInstance } from './buildingTypes';

export type ContextualCameraMode =
  | 'workbench_1p'
  | 'interior_1p'
  | 'outdoor_combat_3p'
  | 'outdoor_exploration_3p';

export interface BuildingInteriorEvaluation {
  insideBuilding: boolean;
  hasOverheadShelter: boolean;
  enclosedDirections: number;
  enclosedCardinals: number;
  nearestCeilingY: number | null;
  shelterPieceId: string | null;
}

export interface ContextualCameraPriorityState {
  mode: ContextualCameraMode;
  targetFirstPerson: boolean;
  insideBuilding: boolean;
  interiorDwellEnter: number;
  interiorDwellExit: number;
}

export function createContextualCameraPriorityState(): ContextualCameraPriorityState {
  return {
    mode: 'outdoor_exploration_3p',
    targetFirstPerson: false,
    insideBuilding: false,
    interiorDwellEnter: 0,
    interiorDwellExit: 0,
  };
}

const RADIAL_DIRS_8: readonly [number, number][] = [
  [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0, 1],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [Math.SQRT1_2, -Math.SQRT1_2],
];

function isOverheadCoverPiece(s: BuildingInstance): boolean {
  return (
    isRoofPiece(s.pieceId) ||
    isFloorPiece(s.pieceId) ||
    isBalconyPiece(s.pieceId) ||
    s.pieceId === 'gatehouse_arch_wide' ||
    s.pieceId === 'colonnade_arch_tall' ||
    s.pieceId === 'vault_rib' ||
    s.pieceId === 'vault_hammerbeam'
  );
}

function isWallEnclosurePiece(s: BuildingInstance): boolean {
  if (isDoorPiece(s.pieceId)) {
    return !s.isOpen;
  }
  return (
    isWallSegmentPiece(s.pieceId) ||
    isWindowWallPiece(s.pieceId) ||
    isDoorframePiece(s.pieceId) ||
    s.pieceId === 'wall_connectable' ||
    isFortificationWallPiece(s.pieceId) ||
    isPillarPiece(s.pieceId)
  );
}

/**
 * Ray-vs-OBB distance in XZ plane (returns distance t in [0, maxDist], or null if no hit).
 */
function raycastXZBox(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  bx: number,
  bz: number,
  yaw: number,
  halfW: number,
  halfD: number,
  maxDist: number,
): number | null {
  const c = Math.cos(-yaw);
  const s = Math.sin(-yaw);
  const rx = ox - bx;
  const rz = oz - bz;
  const lx = rx * c + rz * s;
  const lz = -rx * s + rz * c;
  const ldx = dx * c + dz * s;
  const ldz = -dx * s + dz * c;

  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(ldx) < 1e-6) {
    if (lx < -halfW || lx > halfW) return null;
  } else {
    let t1 = (-halfW - lx) / ldx;
    let t2 = (halfW - lx) / ldx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(ldz) < 1e-6) {
    if (lz < -halfD || lz > halfD) return null;
  } else {
    let t1 = (-halfD - lz) / ldz;
    let t2 = (halfD - lz) / ldz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin >= 0 && tMin <= maxDist) {
    return tMin;
  }
  return null;
}

/**
 * Detects whether the player is genuinely inside a roofed/covered building or structural interior
 * (supports multi-room buildings, corridors, multi-story floors, and interior staircases),
 * while staying false when merely standing beside an exterior wall or inside an unroofed yard.
 */
export function evaluateBuildingInteriorState(
  playerPos: Vec3,
  structures: readonly BuildingInstance[],
): BuildingInteriorEvaluation {
  if (structures.length === 0) {
    return {
      insideBuilding: false,
      hasOverheadShelter: false,
      enclosedDirections: 0,
      enclosedCardinals: 0,
      nearestCeilingY: null,
      shelterPieceId: null,
    };
  }

  const maxHorizRadiusSq = 10.5 * 10.5;
  const playerChestY = playerPos.y + 1.05;
  const playerEyeY = playerPos.y + 1.54;
  const minCeilingBaseY = playerPos.y + 1.45;
  const maxCeilingBaseY = playerPos.y + 7.2;

  let directShelter = false;
  let nearbyRoofForStairwell = false;
  let nearestCeilingY: number | null = null;
  let shelterPieceId: string | null = null;

  const wallCandidates: Array<{
    bx: number;
    bz: number;
    yaw: number;
    halfW: number;
    halfD: number;
  }> = [];

  for (let i = 0; i < structures.length; i++) {
    const st = structures[i];
    const dx = st.position.x - playerPos.x;
    const dz = st.position.z - playerPos.z;
    if (dx * dx + dz * dz > maxHorizRadiusSq) continue;

    const def = BUILDING_PIECES[st.pieceId];
    if (!def) continue;

    const halfW = Math.max(0.28, def.dimensions.width * 0.5);
    const halfD = Math.max(0.28, def.dimensions.depth * 0.5);

    // 1. Check overhead roof / upper floor shelter
    if (
      isOverheadCoverPiece(st) &&
      st.position.y >= minCeilingBaseY &&
      st.position.y <= maxCeilingBaseY
    ) {
      const c = Math.cos(-st.yaw);
      const s = Math.sin(-st.yaw);
      const lx = (playerPos.x - st.position.x) * c + (playerPos.z - st.position.z) * s;
      const lz = -(playerPos.x - st.position.x) * s + (playerPos.z - st.position.z) * c;

      const coverHalfW = Math.max(1.5, halfW) + 0.35;
      const coverHalfD = Math.max(1.5, halfD) + 0.35;
      if (Math.abs(lx) <= coverHalfW && Math.abs(lz) <= coverHalfD) {
        directShelter = true;
        const undersideY = isRoofPiece(st.pieceId)
          ? st.position.y + 0.35
          : st.position.y - Math.min(0.12, def.dimensions.height * 0.5);
        if (nearestCeilingY === null || undersideY < nearestCeilingY) {
          nearestCeilingY = undersideY;
          shelterPieceId = st.id;
        }
      } else if (Math.abs(lx) <= coverHalfW + 1.85 && Math.abs(lz) <= coverHalfD + 1.85) {
        // Allows stairwell openings inside multi-story buildings to remain covered
        nearbyRoofForStairwell = true;
        if (shelterPieceId === null) shelterPieceId = st.id;
      }
    }

    // 2. Collect walls / doorframes / closed doors / columns intersecting chest-to-head height band
    if (isWallEnclosurePiece(st)) {
      const baseY = st.position.y;
      const topY = baseY + Math.max(1.2, def.dimensions.height);
      if (topY >= playerChestY && baseY <= playerEyeY + 0.45) {
        wallCandidates.push({
          bx: st.position.x,
          bz: st.position.z,
          yaw: st.yaw,
          halfW: Math.max(0.32, halfW + 0.14),
          halfD: Math.max(0.32, halfD + 0.14),
        });
      }
    }
  }

  let enclosedDirections = 0;
  const hitDirs = [false, false, false, false, false, false, false, false];
  const maxWallCast = 7.2;

  if (wallCandidates.length > 0) {
    for (let d = 0; d < RADIAL_DIRS_8.length; d++) {
      const [dx, dz] = RADIAL_DIRS_8[d];
      let hit = false;
      for (let w = 0; w < wallCandidates.length; w++) {
        const wc = wallCandidates[w];
        const t = raycastXZBox(
          playerPos.x,
          playerPos.z,
          dx,
          dz,
          wc.bx,
          wc.bz,
          wc.yaw,
          wc.halfW,
          wc.halfD,
          maxWallCast,
        );
        if (t !== null && t <= maxWallCast) {
          hit = true;
          break;
        }
      }
      if (hit) {
        hitDirs[d] = true;
        enclosedDirections++;
      }
    }
  }

  // Cardinal quadrant enclosure (E: 0/1/7, S: 1/2/3, W: 3/4/5, N: 5/6/7)
  let enclosedCardinals = 0;
  if (hitDirs[0] || (hitDirs[1] && hitDirs[7])) enclosedCardinals++;
  if (hitDirs[2] || (hitDirs[1] && hitDirs[3])) enclosedCardinals++;
  if (hitDirs[4] || (hitDirs[3] && hitDirs[5])) enclosedCardinals++;
  if (hitDirs[6] || (hitDirs[5] && hitDirs[7])) enclosedCardinals++;

  const hasOverheadShelter = directShelter || (nearbyRoofForStairwell && enclosedDirections >= 6);
  const insideBuilding =
    hasOverheadShelter && (enclosedDirections >= 5 || enclosedCardinals >= 3);

  return {
    insideBuilding,
    hasOverheadShelter,
    enclosedDirections,
    enclosedCardinals,
    nearestCeilingY,
    shelterPieceId,
  };
}

export interface ContextualCameraStepInput {
  workbenchActive: boolean;
  insideBuilding: boolean;
  caveConfined: boolean;
  inCombat: boolean;
  dt: number;
}

/**
 * Resolves the authoritative contextual camera mode following strict priority:
 * 1. Workbench interaction -> 1P (`workbench_1p`)
 * 2. Building interior or cave -> 1P (`interior_1p`)
 * 3. Outdoor combat -> 3P (`outdoor_combat_3p`)
 * 4. Outdoor exploration -> 3P (`outdoor_exploration_3p`)
 */
export function stepContextualCameraPriority(
  state: ContextualCameraPriorityState,
  input: ContextualCameraStepInput,
): ContextualCameraMode {
  const rawInside = input.insideBuilding || input.caveConfined;

  // Hysteresis for interior transition so doorways & staircases never oscillate
  if (!state.insideBuilding) {
    state.interiorDwellExit = 0;
    if (rawInside) {
      state.interiorDwellEnter += input.dt;
      if (state.interiorDwellEnter >= 0.08) {
        state.insideBuilding = true;
        state.interiorDwellEnter = 0;
      }
    } else {
      state.interiorDwellEnter = Math.max(0, state.interiorDwellEnter - input.dt * 3);
    }
  } else {
    state.interiorDwellEnter = 0;
    if (!rawInside) {
      state.interiorDwellExit += input.dt;
      if (state.interiorDwellExit >= 0.22) {
        state.insideBuilding = false;
        state.interiorDwellExit = 0;
      }
    } else {
      state.interiorDwellExit = Math.max(0, state.interiorDwellExit - input.dt * 3);
    }
  }

  if (input.workbenchActive) {
    state.mode = 'workbench_1p';
    state.targetFirstPerson = true;
  } else if (state.insideBuilding) {
    state.mode = 'interior_1p';
    state.targetFirstPerson = true;
  } else if (input.inCombat) {
    state.mode = 'outdoor_combat_3p';
    state.targetFirstPerson = false;
  } else {
    state.mode = 'outdoor_exploration_3p';
    state.targetFirstPerson = false;
  }

  return state.mode;
}
