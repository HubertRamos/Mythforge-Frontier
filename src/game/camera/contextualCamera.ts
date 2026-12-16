import * as THREE from 'three';
import { BUILDING_PIECES } from '../building/buildingCatalog';
import { getConnectableWallColliderSpecs, isConnectableWallPiece } from '../building/connectableWall';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BuildingColliderBoxDef,
  BuildingInstance,
  BuildingPieceId,
} from '../building/buildingTypes';
import { Vec3 } from '../core/types';

export type ContextualCameraMode =
  | 'third_person_outdoor'
  | 'first_person_interior'
  | 'first_person_workbench';

export interface ContextualCameraResolution {
  mode: ContextualCameraMode;
  insideStructure: boolean;
  workbenchActive: boolean;
  /** True when non-workbench background camera should be 1P interior (stays 1P on workbench exit indoors) */
  preserveInteriorFirstPerson: boolean;
}

export interface StructureInteriorDetectionResult {
  inside: boolean;
  hasOverheadCover: boolean;
  enclosedRayCount: number;
  opposingPairCount: number;
  /** Lowest solid ceiling/floor/roof underside directly above the probe point, or null */
  overheadCeilingY: number | null;
}

export interface StructureColliderWorldBox {
  cx: number;
  cz: number;
  minY: number;
  maxY: number;
  halfWidth: number;
  halfDepth: number;
  yaw: number;
}

const NON_INTERIOR_OVERHEAD_PIECES = new Set<BuildingPieceId>([
  'roof_eave',
  'roof_ridge',
  'roof_dormer',
  'roof_spire',
  'shop_awning',
  'awning_wide',
  'balcony',
  'balcony_stone',
  'market_stall',
  'banner_standard',
  'cornice',
  'facade_ornament',
  'gargoyle_corbel',
]);

const INTERIOR_FLOOR_COVER_PIECES = new Set<BuildingPieceId>([
  'floor',
  'floor_stone',
  'floor_cobble',
  'floor_marble',
  'floor_grate',
  'floor_trapdoor',
  'floor_octagonal',
  'bridge_span',
  'vault_rib',
  'vault_hammerbeam',
  'gallery_overhang',
]);

const RAY_COUNT = 12;
const RAY_DIRS: ReadonlyArray<{ dx: number; dz: number }> = Array.from({ length: RAY_COUNT }, (_, i) => {
  const ang = (i / RAY_COUNT) * Math.PI * 2;
  return { dx: Math.cos(ang), dz: Math.sin(ang) };
});

// Preallocated scratch structures for zero-GC per-frame execution
const _rayHitFlags = new Uint8Array(RAY_COUNT);
const _scratchWallBoxes: StructureColliderWorldBox[] = [];

function worldToLocalXZ(
  wx: number,
  wz: number,
  originX: number,
  originZ: number,
  yaw: number,
): { x: number; z: number } {
  const dx = wx - originX;
  const dz = wz - originZ;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: dx * c - dz * s,
    z: dx * s + dz * c,
  };
}

function localToWorldXZ(
  lx: number,
  lz: number,
  originX: number,
  originZ: number,
  yaw: number,
): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: originX + lx * c + lz * s,
    z: originZ - lx * s + lz * c,
  };
}

function isOverheadInteriorPiece(pieceId: BuildingPieceId): boolean {
  if (NON_INTERIOR_OVERHEAD_PIECES.has(pieceId)) return false;
  if (INTERIOR_FLOOR_COVER_PIECES.has(pieceId)) return true;
  const def = BUILDING_PIECES[pieceId];
  return def.category === 'coberturas' || def.category === 'pisos';
}

function isPointInsidePieceOverheadFootprint(
  piece: BuildingInstance,
  wx: number,
  wz: number,
  margin: number,
): boolean {
  const def = BUILDING_PIECES[piece.pieceId];
  const local = worldToLocalXZ(wx, wz, piece.position.x, piece.position.z, piece.yaw);

  if (
    piece.pieceId === 'floor_octagonal' ||
    piece.pieceId === 'roof_octagonal' ||
    piece.pieceId === 'roof_conical' ||
    piece.pieceId === 'roof_conical_grand'
  ) {
    const r = Math.max(def.dimensions.width, def.dimensions.depth) * 0.5 + margin;
    const ax = Math.abs(local.x);
    const az = Math.abs(local.z);
    if (piece.pieceId === 'roof_conical' || piece.pieceId === 'roof_conical_grand') {
      return ax * ax + az * az <= r * r;
    }
    return Math.max(ax, az, (ax + az) * Math.SQRT1_2) <= r;
  }

  const hw = def.dimensions.width * 0.5 + margin;
  const hd = def.dimensions.depth * 0.5 + margin;
  return Math.abs(local.x) <= hw && Math.abs(local.z) <= hd;
}

/**
 * Computes conservative local ceiling/roof underside Y at `(wx, wz)` for a given piece,
 * or null if `(wx, wz)` is outside its horizontal footprint.
 */
function getPieceUndersideYAt(piece: BuildingInstance, wx: number, wz: number): number | null {
  const def = BUILDING_PIECES[piece.pieceId];
  const local = worldToLocalXZ(wx, wz, piece.position.x, piece.position.z, piece.yaw);
  const hw = def.dimensions.width * 0.5;
  const hd = def.dimensions.depth * 0.5;
  if (Math.abs(local.x) > hw + 0.08 || Math.abs(local.z) > hd + 0.08) {
    return null;
  }

  if (def.category === 'pisos' || piece.pieceId === 'bridge_span') {
    return piece.position.y - BUILDING_FLOOR_THICKNESS * 0.5;
  }

  const base = piece.position.y;
  const h = def.dimensions.height;
  if (piece.pieceId === 'roof' || piece.pieceId === 'roof_steep' || piece.pieceId === 'roof_hip_tall') {
    // Eave sits at +HALF_CELL (y = base), ridge sits at -HALF_CELL (y = base + h)
    const t = Math.max(0, Math.min(1, (hd - local.z) / Math.max(0.1, hd * 2)));
    return base + h * t;
  }
  if (
    piece.pieceId === 'roof_gable' ||
    piece.pieceId === 'roof_gable_wide' ||
    piece.pieceId === 'roof_steep_wide'
  ) {
    const t = Math.max(0, Math.min(1, 1 - Math.abs(local.x) / Math.max(0.1, hw)));
    return base + h * t;
  }
  if (
    piece.pieceId === 'roof_pyramid' ||
    piece.pieceId === 'roof_octagonal' ||
    piece.pieceId === 'roof_conical' ||
    piece.pieceId === 'roof_conical_grand'
  ) {
    const radial = Math.max(Math.abs(local.x) / Math.max(0.1, hw), Math.abs(local.z) / Math.max(0.1, hd));
    const t = Math.max(0, Math.min(1, 1 - radial));
    return base + h * t;
  }
  return base;
}

/**
 * Ray-OBB intersection distance in XZ plane from `(ox, oz)` along unit `(dx, dz)` up to `maxDist`.
 */
function intersectRayObb2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  box: StructureColliderWorldBox,
): number | null {
  const rx = ox - box.cx;
  const rz = oz - box.cz;
  const c = Math.cos(box.yaw);
  const s = Math.sin(box.yaw);
  const lx = rx * c - rz * s;
  const lz = rx * s + rz * c;
  const ldx = dx * c - dz * s;
  const ldz = dx * s + dz * c;

  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(ldx) < 1e-6) {
    if (lx < -box.halfWidth || lx > box.halfWidth) return null;
  } else {
    const inv = 1 / ldx;
    let t1 = (-box.halfWidth - lx) * inv;
    let t2 = (box.halfWidth - lx) * inv;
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
    if (lz < -box.halfDepth || lz > box.halfDepth) return null;
  } else {
    const inv = 1 / ldz;
    let t1 = (-box.halfDepth - lz) * inv;
    let t2 = (box.halfDepth - lz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

function getEffectiveCollidersForPiece(
  piece: BuildingInstance,
  structures: readonly BuildingInstance[],
): readonly BuildingColliderBoxDef[] {
  if (isConnectableWallPiece(piece.pieceId)) {
    return getConnectableWallColliderSpecs(piece, structures);
  }
  return BUILDING_PIECES[piece.pieceId].colliders;
}

function isEnclosurePieceCategory(pieceId: BuildingPieceId): boolean {
  const def = BUILDING_PIECES[pieceId];
  return (
    def.category === 'paredes' ||
    def.category === 'muralhas' ||
    def.category === 'aberturas' ||
    def.category === 'estruturais'
  );
}

/**
 * Accurately determines whether the player is genuinely INSIDE a built structure
 * (house, hall, corridor, tower, stairwell, or multi-room interior), while rejecting:
 * - Standing outside right next to an exterior wall
 * - Standing in an exterior L-corner courtyard
 * - Standing under an exterior eave, shop awning, or balcony
 * - Standing under an open-sided gazebo/pavilion with no enclosing walls
 *
 * Uses spatial hysteresis margins so doorway crossings never oscillate.
 */
export function detectPlayerInsideStructure(
  playerPos: Vec3,
  structures: readonly BuildingInstance[],
  previouslyInside = false,
): StructureInteriorDetectionResult {
  if (structures.length === 0) {
    return {
      inside: false,
      hasOverheadCover: false,
      enclosedRayCount: 0,
      opposingPairCount: 0,
      overheadCeilingY: null,
    };
  }

  const probeX = playerPos.x;
  const probeY = playerPos.y;
  const probeZ = playerPos.z;
  const overheadMargin = previouslyInside ? 0.16 : 0.04;

  let hasOverheadCover = false;
  let overheadCeilingY: number | null = null;
  _scratchWallBoxes.length = 0;

  const bandMinY = probeY + 0.15;
  const bandMaxY = probeY + 3.2;

  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    const dx = s.position.x - probeX;
    const dz = s.position.z - probeZ;
    if (dx * dx + dz * dz > 12.5 * 12.5) continue;

    // 1. Check overhead cover (roofs, upper floors, interior vaults)
    if (isOverheadInteriorPiece(s.pieceId)) {
      if (
        s.position.y >= probeY + 1.3 &&
        s.position.y <= probeY + 9.5 &&
        isPointInsidePieceOverheadFootprint(s, probeX, probeZ, overheadMargin)
      ) {
        hasOverheadCover = true;
        const underside = getPieceUndersideYAt(s, probeX, probeZ);
        if (
          underside !== null &&
          underside >= probeY + 1.15 &&
          (overheadCeilingY === null || underside < overheadCeilingY)
        ) {
          overheadCeilingY = underside;
        }
      }
    }

    // 2. Collect vertical enclosure boxes around character torso/head elevation
    if (!isEnclosurePieceCategory(s.pieceId)) continue;
    const cols = getEffectiveCollidersForPiece(s, structures);
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      if (col.onlyWhenClosed && s.isOpen) continue;
      if (col.isStepBlocked) continue;

      const minY = s.position.y + col.offsetY - col.halfHeight;
      const maxY = s.position.y + col.offsetY + col.halfHeight;
      // Ignore very low railings/parapets (< 1.45m tall above floor) so waist-high porch railings stay outdoor
      if (maxY - minY < 1.45) continue;
      if (maxY <= bandMinY || minY >= bandMaxY) continue;

      const wc = localToWorldXZ(col.offsetX, col.offsetZ, s.position.x, s.position.z, s.yaw);
      _scratchWallBoxes.push({
        cx: wc.x,
        cz: wc.z,
        minY,
        maxY,
        halfWidth: col.halfWidth,
        halfDepth: col.halfDepth,
        yaw: s.yaw + (col.offsetYaw ?? 0),
      });
    }
  }

  if (!hasOverheadCover || _scratchWallBoxes.length === 0) {
    return {
      inside: false,
      hasOverheadCover,
      enclosedRayCount: 0,
      opposingPairCount: 0,
      overheadCeilingY,
    };
  }

  // 3. Cast 12 radial 2D enclosure rays out to 9.5m (10.2m with hysteresis when already inside)
  const rayRange = previouslyInside ? 10.2 : 9.5;
  _rayHitFlags.fill(0);
  let enclosedRayCount = 0;

  for (let r = 0; r < RAY_COUNT; r++) {
    const dir = RAY_DIRS[r];
    for (let b = 0; b < _scratchWallBoxes.length; b++) {
      const hitDist = intersectRayObb2D(probeX, probeZ, dir.dx, dir.dz, rayRange, _scratchWallBoxes[b]);
      if (hitDist !== null) {
        _rayHitFlags[r] = 1;
        enclosedRayCount++;
        break;
      }
    }
  }

  let opposingPairCount = 0;
  for (let r = 0; r < RAY_COUNT / 2; r++) {
    if (_rayHitFlags[r] === 1 && _rayHitFlags[r + RAY_COUNT / 2] === 1) {
      opposingPairCount++;
    }
  }

  const minRays = previouslyInside ? 6 : 7;
  const minPairs = previouslyInside ? 1 : 2;
  const inside = hasOverheadCover && enclosedRayCount >= minRays && opposingPairCount >= minPairs;

  return {
    inside,
    hasOverheadCover,
    enclosedRayCount,
    opposingPairCount,
    overheadCeilingY,
  };
}

/**
 * Pure contextual camera state precedence resolver:
 * workbenchActive (1P workbench) > insideFirstPerson (1P interior) > outdoor (3P).
 * Tracks whether interior 1P should be preserved when exiting a workbench indoors.
 */
export function resolveContextualCameraMode(params: {
  workbenchActive: boolean;
  workbenchBlend: number;
  insideStructure: boolean;
  adaptationFirstPerson: boolean;
}): ContextualCameraResolution {
  const wb = params.workbenchActive || params.workbenchBlend > 0.001;
  const preserveInteriorFirstPerson = params.insideStructure || params.adaptationFirstPerson;
  const mode: ContextualCameraMode = wb
    ? 'first_person_workbench'
    : preserveInteriorFirstPerson
      ? 'first_person_interior'
      : 'third_person_outdoor';

  return {
    mode,
    insideStructure: params.insideStructure,
    workbenchActive: wb,
    preserveInteriorFirstPerson,
  };
}

const _rayInvMatPos = new THREE.Vector3();
const _boxCenter = new THREE.Vector3();

/**
 * Prevents the active camera (especially in 1P interior, stairs, or 3P<->1P transitions)
 * from clipping inside solid structural walls, pillars, closed doors, floors, or roofs.
 * Zero per-frame heap allocations beyond caller-owned camera updates.
 */
export function clampCameraOutsideSolidStructures(
  camera: THREE.PerspectiveCamera,
  playerPos: Vec3,
  structures: readonly BuildingInstance[],
  fpBlend: number,
  eyeHeightOffset = 1.54,
): void {
  if (structures.length === 0) return;

  const anchorX = playerPos.x;
  const anchorY = playerPos.y + eyeHeightOffset;
  const anchorZ = playerPos.z;

  let cx = camera.position.x;
  let cy = camera.position.y;
  let cz = camera.position.z;
  let moved = false;

  // 1. Overhead solid floor/roof underside clearance when near or in 1P (prevents camera poking through ceilings/stairs)
  if (fpBlend >= 0.4) {
    let lowestCeilingY: number | null = null;
    for (let i = 0; i < structures.length; i++) {
      const s = structures[i];
      const dx = s.position.x - cx;
      const dz = s.position.z - cz;
      if (dx * dx + dz * dz > (BUILDING_CELL_SIZE * 2.5) ** 2) continue;
      if (!isOverheadInteriorPiece(s.pieceId) && s.pieceId !== 'stair' && s.pieceId !== 'stair_stone' && s.pieceId !== 'stair_grand' && s.pieceId !== 'stair_tall_hall') {
        continue;
      }
      if (s.position.y < playerPos.y + 1.25 || s.position.y > playerPos.y + 7.5) continue;
      const underY = getPieceUndersideYAt(s, cx, cz);
      if (underY !== null && underY >= playerPos.y + 1.2 && (lowestCeilingY === null || underY < lowestCeilingY)) {
        lowestCeilingY = underY;
      }
    }
    if (lowestCeilingY !== null && cy > lowestCeilingY - 0.16) {
      cy = Math.max(playerPos.y + 1.18, lowestCeilingY - 0.16);
      moved = true;
    }
  }

  // 2. During transitions or pulled-back angles, pull camera along (playerHead -> camera) before any solid building box
  const vx = cx - anchorX;
  const vy = cy - anchorY;
  const vz = cz - anchorZ;
  const rayLen = Math.hypot(vx, vy, vz);

  if (rayLen > 0.32 && fpBlend < 0.96) {
    const invLen = 1 / rayLen;
    const dx = vx * invLen;
    const dy = vy * invLen;
    const dz = vz * invLen;
    let minAllowedT = rayLen;

    for (let i = 0; i < structures.length; i++) {
      const s = structures[i];
      const sdx = s.position.x - (anchorX + cx) * 0.5;
      const sdz = s.position.z - (anchorZ + cz) * 0.5;
      const maxSearch = rayLen * 0.5 + BUILDING_CELL_SIZE * 2.2;
      if (sdx * sdx + sdz * sdz > maxSearch * maxSearch) continue;

      const cols = getEffectiveCollidersForPiece(s, structures);
      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        if (col.onlyWhenClosed && s.isOpen) continue;

        const minY = s.position.y + col.offsetY - col.halfHeight - 0.14;
        const maxY = s.position.y + col.offsetY + col.halfHeight + 0.14;
        const wc = localToWorldXZ(col.offsetX, col.offsetZ, s.position.x, s.position.z, s.yaw);

        const hitT = intersectRayBox3D(
          anchorX,
          anchorY,
          anchorZ,
          dx,
          dy,
          dz,
          minAllowedT,
          wc.x,
          wc.z,
          minY,
          maxY,
          col.halfWidth + 0.16,
          col.halfDepth + 0.16,
          s.yaw + (col.offsetYaw ?? 0),
        );
        if (hitT !== null && hitT > 0.14 && hitT < minAllowedT) {
          minAllowedT = Math.max(0.18, hitT - 0.18);
        }
      }
    }

    if (minAllowedT < rayLen - 0.01) {
      cx = anchorX + dx * minAllowedT;
      cy = anchorY + dy * minAllowedT;
      cz = anchorZ + dz * minAllowedT;
      moved = true;
    }
  }

  // 3. Local lens pad pushout in 1P so nearby wall/pillar/doorframe colliders never poke through near clip
  const lensPad = 0.16;
  for (let i = 0; i < structures.length; i++) {
    const s = structures[i];
    const sdx = s.position.x - cx;
    const sdz = s.position.z - cz;
    if (sdx * sdx + sdz * sdz > (BUILDING_CELL_SIZE * 2.2) ** 2) continue;

    const cols = getEffectiveCollidersForPiece(s, structures);
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      if (col.onlyWhenClosed && s.isOpen) continue;
      if (col.isStepBlocked && cy >= s.position.y + col.offsetY + col.halfHeight) continue;

      const minY = s.position.y + col.offsetY - col.halfHeight - 0.08;
      const maxY = s.position.y + col.offsetY + col.halfHeight + 0.08;
      if (cy < minY || cy > maxY) continue;

      const wc = localToWorldXZ(col.offsetX, col.offsetZ, s.position.x, s.position.z, s.yaw);
      const yaw = s.yaw + (col.offsetYaw ?? 0);
      const local = worldToLocalXZ(cx, cz, wc.x, wc.z, yaw);
      const hw = col.halfWidth + lensPad;
      const hd = col.halfDepth + lensPad;
      if (Math.abs(local.x) < hw && Math.abs(local.z) < hd) {
        const penX = hw - Math.abs(local.x);
        const penZ = hd - Math.abs(local.z);
        if (penX < penZ) {
          local.x = local.x >= 0 ? hw : -hw;
        } else {
          local.z = local.z >= 0 ? hd : -hd;
        }
        const pushed = localToWorldXZ(local.x, local.z, wc.x, wc.z, yaw);
        cx = pushed.x;
        cz = pushed.z;
        moved = true;
      }
    }
  }

  if (moved) {
    _rayInvMatPos.set(cx, cy, cz);
    _boxCenter.set(anchorX, anchorY, anchorZ);
    camera.position.copy(_rayInvMatPos);
    camera.updateMatrixWorld();
  }
}

function intersectRayBox3D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxX: number,
  boxZ: number,
  minY: number,
  maxY: number,
  halfW: number,
  halfD: number,
  yaw: number,
): number | null {
  const rx = ox - boxX;
  const rz = oz - boxZ;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = rx * c - rz * s;
  const lz = rx * s + rz * c;
  const ldx = dx * c - dz * s;
  const ldz = dx * s + dz * c;

  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(ldx) < 1e-6) {
    if (lx < -halfW || lx > halfW) return null;
  } else {
    const inv = 1 / ldx;
    let t1 = (-halfW - lx) * inv;
    let t2 = (halfW - lx) * inv;
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(ldz) < 1e-6) {
    if (lz < -halfD || lz > halfD) return null;
  } else {
    const inv = 1 / ldz;
    let t1 = (-halfD - lz) * inv;
    let t2 = (halfD - lz) * inv;
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}
