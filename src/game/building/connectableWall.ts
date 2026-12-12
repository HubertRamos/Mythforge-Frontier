import {
  BUILDING_BATTLEMENT_HEIGHT,
  BUILDING_CELL_SIZE,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingColliderBoxDef,
  BuildingInstance,
  BuildingPieceId,
} from './buildingTypes';
import { Vec3 } from '../core/types';

/**
 * Unified auto-connecting medieval fortification wall node (`wall_connectable` / "Muralha Medieval")
 * shared across player construction and civilization settlements (including Burgo de Pedralva).
 * Masonry arms, junction piers, crenellations, conventional-wall transitions, adaptive 2x2 / 3x3
 * fortified thickness, vertical 2-tier stacking, preview mesh, and colliders adapt automatically.
 */
export const CONNECTABLE_WALL_PIECE_ID: BuildingPieceId = 'wall_connectable';

/** Maximum center-to-center horizontal reach (1 modular foundation width = 3.0m). */
export const CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN = BUILDING_CELL_SIZE;

/** Maximum vertical elevation difference between linked nodes (1 foundation height = 0.65m). */
export const CONNECTABLE_WALL_MAX_VERTICAL_STEP = BUILDING_FOUNDATION_HEIGHT;

/** Minimum center-to-center horizontal separation preventing merged/overlapping wall piers. */
export const CONNECTABLE_WALL_MIN_SPACING = 1.15;

export const CONNECTABLE_WALL_LIMIT_EPS = 0.015;

/** Normal-profile pier and curtain-arm architectural dimensions (meters). */
export const CONNECTABLE_WALL_PIER_FOOTPRINT = 0.98;
export const CONNECTABLE_WALL_PIER_RADIUS = 0.54;
export const CONNECTABLE_WALL_ARM_THICKNESS = 0.86;
export const CONNECTABLE_WALL_BASE_HEIGHT = BUILDING_WALL_HEIGHT; // 2.6m walkable wall-walk
export const CONNECTABLE_WALL_TOTAL_HEIGHT = BUILDING_BATTLEMENT_HEIGHT; // 3.2m normal battlement crest

/**
 * Adaptive fortress profiles for closed hollow orthogonal 2x2 and 3x3 modular perimeters (meters).
 * `bastionHalf === wallThickness * 0.5` keeps wall thickness strictly uniform across corners and straights
 * while providing wide unobstructed medieval wall-walks (`1.44m` for 2x2, `2.00m` for 3x3).
 */
export const FORTIFIED_2X2_WALL_THICKNESS = 2.0;
export const FORTIFIED_2X2_BASTION_HALF = 1.0;
export const FORTIFIED_2X2_OUTER_PARAPET_THICK = 0.32;
export const FORTIFIED_2X2_INNER_PARAPET_THICK = 0.24;
export const FORTIFIED_2X2_OUTER_CREST_HEIGHT = 3.6;
export const FORTIFIED_2X2_INNER_PARAPET_HEIGHT = 3.06;

export const FORTIFIED_3X3_WALL_THICKNESS = 2.6;
export const FORTIFIED_3X3_BASTION_HALF = 1.3;
export const FORTIFIED_3X3_OUTER_PARAPET_THICK = 0.34;
export const FORTIFIED_3X3_INNER_PARAPET_THICK = 0.26;
export const FORTIFIED_3X3_OUTER_CREST_HEIGHT = 3.76;
export const FORTIFIED_3X3_INNER_PARAPET_HEIGHT = 3.12;

export const CONNECTABLE_WALL_HOP_PENALTY = 0.005;
export const CONNECTABLE_WALL_FOUNDATION_ANCHOR_PENALTY = 0.02;

const STRAIGHT_ANGLE_TOL_RAD = (8 * Math.PI) / 180;
const CORNER_ANGLE_TOL_RAD = (8 * Math.PI) / 180;
const PIER_SECTOR_CLEARANCE_RAD = (34 * Math.PI) / 180;
const PERIMETER_EDGE_LEN_TOL = 0.14;
const PERIMETER_NODE_POS_TOL = 0.18;
const PERIMETER_ORTHO_DOT_TOL = Math.sin((6 * Math.PI) / 180);

/** Supported closed square perimeter dimensions (in BUILDING_CELL_SIZE bays). */
export const SUPPORTED_FORTIFIED_GRID_SIZES = [2, 3] as const;
export type FortifiedGridSize = (typeof SUPPORTED_FORTIFIED_GRID_SIZES)[number];

export type ConnectableWallProfile = 'normal' | 'fortified_2x2' | 'fortified_3x3';

export interface ConnectableWallProfileSpec {
  profile: ConnectableWallProfile;
  wallThickness: number;
  bastionHalf: number;
  outerParapetThick: number;
  innerParapetThick: number;
  outerCrestHeight: number;
  innerParapetHeight: number;
  clearWalkwayWidth: number;
}

export const CONNECTABLE_WALL_PROFILE_SPECS: Record<
  ConnectableWallProfile,
  ConnectableWallProfileSpec
> = {
  normal: {
    profile: 'normal',
    wallThickness: CONNECTABLE_WALL_ARM_THICKNESS,
    bastionHalf: CONNECTABLE_WALL_PIER_RADIUS,
    outerParapetThick: 0.22,
    innerParapetThick: 0.22,
    outerCrestHeight: CONNECTABLE_WALL_TOTAL_HEIGHT,
    innerParapetHeight: CONNECTABLE_WALL_TOTAL_HEIGHT,
    clearWalkwayWidth: Number((CONNECTABLE_WALL_ARM_THICKNESS - 0.44).toFixed(2)),
  },
  fortified_2x2: {
    profile: 'fortified_2x2',
    wallThickness: FORTIFIED_2X2_WALL_THICKNESS,
    bastionHalf: FORTIFIED_2X2_BASTION_HALF,
    outerParapetThick: FORTIFIED_2X2_OUTER_PARAPET_THICK,
    innerParapetThick: FORTIFIED_2X2_INNER_PARAPET_THICK,
    outerCrestHeight: FORTIFIED_2X2_OUTER_CREST_HEIGHT,
    innerParapetHeight: FORTIFIED_2X2_INNER_PARAPET_HEIGHT,
    clearWalkwayWidth: Number(
      (
        FORTIFIED_2X2_WALL_THICKNESS -
        FORTIFIED_2X2_OUTER_PARAPET_THICK -
        FORTIFIED_2X2_INNER_PARAPET_THICK
      ).toFixed(2),
    ),
  },
  fortified_3x3: {
    profile: 'fortified_3x3',
    wallThickness: FORTIFIED_3X3_WALL_THICKNESS,
    bastionHalf: FORTIFIED_3X3_BASTION_HALF,
    outerParapetThick: FORTIFIED_3X3_OUTER_PARAPET_THICK,
    innerParapetThick: FORTIFIED_3X3_INNER_PARAPET_THICK,
    outerCrestHeight: FORTIFIED_3X3_OUTER_CREST_HEIGHT,
    innerParapetHeight: FORTIFIED_3X3_INNER_PARAPET_HEIGHT,
    clearWalkwayWidth: Number(
      (
        FORTIFIED_3X3_WALL_THICKNESS -
        FORTIFIED_3X3_OUTER_PARAPET_THICK -
        FORTIFIED_3X3_INNER_PARAPET_THICK
      ).toFixed(2),
    ),
  },
};

export interface UniformMerlonLayout {
  merlonWidth: number;
  bays: number;
  pitch: number;
  /** Interior merlon center offsets along a side node axis [0, gridSize * BUILDING_CELL_SIZE]. */
  interiorOffsets: readonly number[];
}

/**
 * Computes evenly spaced outer-facade merlon centers across one complete side of a
 * closed fortified square (`2x2` = 7 merlons / 8.0m facade; `3x3` = 9 merlons / 11.6m facade).
 */
export function getUniformSideMerlonLayout(gridSize: FortifiedGridSize): UniformMerlonLayout {
  const isGrand = gridSize === 3;
  const halfW = isGrand ? FORTIFIED_3X3_BASTION_HALF : FORTIFIED_2X2_BASTION_HALF;
  const merlonWidth = isGrand ? 0.64 : 0.58;
  const bays = isGrand ? 8 : 6;
  const sideSpan = gridSize * BUILDING_CELL_SIZE;
  const startCenter = -halfW + merlonWidth * 0.5;
  const endCenter = sideSpan + halfW - merlonWidth * 0.5;
  const pitch = (endCenter - startCenter) / bays;
  const interiorOffsets: number[] = [];
  for (let k = 1; k < bays; k++) {
    interiorOffsets.push(Number((startCenter + k * pitch).toFixed(4)));
  }
  return { merlonWidth, bays, pitch, interiorOffsets };
}

/**
 * Returns true when two `wall_connectable` nodes are stacked vertically into a multi-story curtain wall
 * (used by monumental 5.2m burgh fortifications and tall player ramparts).
 */
export function isConnectableWallVerticalStack(
  a: ConnectableWallPose,
  b: ConnectableWallPose,
): boolean {
  if (!isConnectableWallPiece(a.pieceId) || !isConnectableWallPiece(b.pieceId)) {
    return false;
  }
  const distXZ = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
  if (distXZ > 0.25) return false;
  const distY = Math.abs(b.position.y - a.position.y);
  return Math.abs(distY - CONNECTABLE_WALL_BASE_HEIGHT) <= 0.16;
}

export interface ConnectableWallPerimeterInfo {
  profile: 'fortified_2x2' | 'fortified_3x3';
  gridSize: FortifiedGridSize;
  perimeterId: string;
  centerX: number;
  centerZ: number;
  memberIds: readonly string[];
  cornerIds: readonly string[];
}

export type ConnectableWallTopology =
  | 'isolated'
  | 'end'
  | 'straight'
  | 'corner'
  | 'angled'
  | 't_junction'
  | 'cross'
  | 'hub';

export type ConnectableWallLinkRejectionReason =
  | 'not_connectable_wall'
  | 'too_close_overlap'
  | 'horizontal_limit_exceeded'
  | 'vertical_limit_exceeded';

export type ConnectableWallArmKind = 'wall_connectable' | 'conventional_wall';

export interface ConnectableWallPose {
  id?: string;
  pieceId: BuildingPieceId;
  position: Vec3;
  yaw: number;
}

export interface ConnectableWallLinkResult {
  connected: boolean;
  reason: ConnectableWallLinkRejectionReason | null;
  horizontalDistance: number;
  verticalDistance: number;
  /** Target Y minus source Y (negative means neighbor sits lower; source builds downward skirt). */
  deltaY: number;
}

export interface ConnectableWallArm {
  neighborId: string;
  kind: ConnectableWallArmKind;
  /** Angle in world XZ plane matching Three.js rotation.y convention for a local +X arm. */
  worldAngle: number;
  /** Angle in host local XZ plane matching Three.js rotation.y convention for a local +X arm, in [0, 2π). */
  localAngle: number;
  distanceXZ: number;
  /** Distance from node origin to face-to-face join plane. */
  halfSpan: number;
  /** Neighbor Y minus host Y. */
  deltaY: number;
  /** Positive height of downward stone skirt needed beneath the higher node's arm at stepped joins. */
  stepSkirtDepth: number;
  /** True when this arm forms one of the edges of an active fortified 2x2 or 3x3 perimeter. */
  isPerimeterArm: boolean;
  /** For perimeter arms: +1 if local +Z faces outward from the courtyard center, -1 if local -Z faces outward. */
  outwardSide: 1 | -1;
  /** Local +X positions along this arm for uniformly spaced outer merlons strictly owned by this half-span. */
  merlonLocalXs: number[];
  /** True when a non-perimeter spur or embedded conventional wall exits this node's outer face. */
  openOuterAtOrigin: boolean;
  /** True when a non-perimeter spur or embedded conventional wall exits this node's inner face. */
  openInnerAtOrigin: boolean;
}

export interface ConnectableWallState {
  arms: ConnectableWallArm[];
  topology: ConnectableWallTopology;
  /** Adaptive fortress profile determined strictly from closed 2x2 / 3x3 square perimeter detection. */
  profile: ConnectableWallProfile;
  profileSpec: ConnectableWallProfileSpec;
  perimeter: ConnectableWallPerimeterInfo | null;
  /** True when this node sits on one of the 4 corners of an active fortified 2x2 or 3x3 perimeter. */
  isFortifiedCorner: boolean;
  /** Local Y rotation aligning the fortified square corner frame with the ring axes. */
  bastionLocalAngle: number;
  /** Sign (+1 or -1) of the courtyard center along the corner frame local X axis. */
  inwardSignX: 1 | -1;
  /** Sign (+1 or -1) of the courtyard center along the corner frame local Z axis. */
  inwardSignZ: 1 | -1;
  /** True when another wall_connectable node sits directly overhead (lower story omits top battlements). */
  hasUpperWallTier: boolean;
  /** True when another wall_connectable node sits directly beneath (upper story seats flush without wide skirt). */
  hasLowerWallTier: boolean;
  /** True when exactly two opposite flat arms allow a flush uninterrupted curtain-wall bridge. */
  isFlushStraight: boolean;
  /** Local angles where a conventional wall endpoint terminates directly inside this pier (wall_corner snap). */
  embeddedWallAngles: number[];
  signature: string;
}

/** Conventional linear wall IDs compatible for visual & snap abutment with wall_connectable. */
const CONVENTIONAL_WALL_IDS: ReadonlySet<BuildingPieceId> = new Set<BuildingPieceId>([
  'wall',
  'wall_stone',
  'wall_plaster',
  'wall_timber_tudor',
  'half_wall',
  'window_wall',
  'window_wall_wide',
  'wall_arch_window',
  'doorframe',
  'doorframe_double',
  'arch',
  'arch_pointed_gothic',
  'wall_tall_timber',
  'wall_tall_plaster',
  'wall_tall_stone',
  'window_wall_tall',
  'doorframe_tall',
  'wall_hall_lancet',
  'wall_storefront_wide',
  'gatehouse_arch_wide',
  'colonnade_arch_tall',
]);

const WIDE_6M_CONVENTIONAL_WALL_IDS: ReadonlySet<BuildingPieceId> = new Set<BuildingPieceId>([
  'wall_storefront_wide',
  'gatehouse_arch_wide',
  'colonnade_arch_tall',
]);

export function isConnectableWallPiece(id: BuildingPieceId): boolean {
  return id === CONNECTABLE_WALL_PIECE_ID;
}

export function isConventionalWallForConnectable(id: BuildingPieceId): boolean {
  return CONVENTIONAL_WALL_IDS.has(id);
}

export function getConventionalWallHalfWidth(id: BuildingPieceId): number {
  return WIDE_6M_CONVENTIONAL_WALL_IDS.has(id) ? BUILDING_CELL_SIZE : BUILDING_CELL_SIZE * 0.5;
}

export function getConventionalWallEndpointsXZ(
  pose: ConnectableWallPose,
): [{ x: number; z: number }, { x: number; z: number }] {
  const halfW = getConventionalWallHalfWidth(pose.pieceId);
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return [
    { x: pose.position.x - halfW * c, z: pose.position.z + halfW * s },
    { x: pose.position.x + halfW * c, z: pose.position.z - halfW * s },
  ];
}

function wrapAnglePositive(rad: number): number {
  const twoPi = Math.PI * 2;
  let a = rad % twoPi;
  if (a < 0) a += twoPi;
  if (twoPi - a < 1e-6) a = 0;
  return a;
}

export function shortestAngularDiff(a: number, b: number): number {
  let diff = Math.abs(wrapAnglePositive(a) - wrapAnglePositive(b));
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return diff;
}

/**
 * Evaluates whether two experimental auto-connecting wall nodes may link horizontally.
 * Limits are strictly derived from the real modular foundation constants (`3.0m` horizontal, `0.65m` vertical).
 */
export function evaluateConnectableWallLink(
  a: ConnectableWallPose,
  b: ConnectableWallPose,
): ConnectableWallLinkResult {
  const horizontalDistance = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
  const deltaY = b.position.y - a.position.y;
  const verticalDistance = Math.abs(deltaY);

  if (!isConnectableWallPiece(a.pieceId) || !isConnectableWallPiece(b.pieceId)) {
    return {
      connected: false,
      reason: 'not_connectable_wall',
      horizontalDistance,
      verticalDistance,
      deltaY,
    };
  }

  if (horizontalDistance < CONNECTABLE_WALL_MIN_SPACING - CONNECTABLE_WALL_LIMIT_EPS) {
    return {
      connected: false,
      reason: 'too_close_overlap',
      horizontalDistance,
      verticalDistance,
      deltaY,
    };
  }

  if (horizontalDistance > CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN + CONNECTABLE_WALL_LIMIT_EPS) {
    return {
      connected: false,
      reason: 'horizontal_limit_exceeded',
      horizontalDistance,
      verticalDistance,
      deltaY,
    };
  }

  if (verticalDistance > CONNECTABLE_WALL_MAX_VERTICAL_STEP + CONNECTABLE_WALL_LIMIT_EPS) {
    return {
      connected: false,
      reason: 'vertical_limit_exceeded',
      horizontalDistance,
      verticalDistance,
      deltaY,
    };
  }

  return {
    connected: true,
    reason: null,
    horizontalDistance,
    verticalDistance,
    deltaY,
  };
}

/**
 * Detects all valid closed, hollow, rotation-invariant orthogonal square perimeters of size
 * `2×2` (8 nodes, 6.0m × 6.0m) or `3×3` (12 nodes, 9.0m × 9.0m) measured in `BUILDING_CELL_SIZE` (3.0m)
 * within each connected component of `wall_connectable` nodes.
 */
export function detectFortifiedSquarePerimeters(
  structures: readonly BuildingInstance[],
): Map<string, ConnectableWallPerimeterInfo> {
  const nodes: BuildingInstance[] = [];
  for (let i = 0; i < structures.length; i++) {
    if (isConnectableWallPiece(structures[i].pieceId)) {
      nodes.push(structures[i]);
    }
  }

  const assignment = new Map<string, ConnectableWallPerimeterInfo>();
  if (nodes.length < 8) {
    return assignment;
  }

  const adj = new Map<string, BuildingInstance[]>();
  for (let i = 0; i < nodes.length; i++) {
    adj.set(nodes[i].id, []);
  }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (evaluateConnectableWallLink(nodes[i], nodes[j]).connected) {
        adj.get(nodes[i].id)!.push(nodes[j]);
        adj.get(nodes[j].id)!.push(nodes[i]);
      }
    }
  }

  // Partition into connected components so independent nearby walls never interact
  const visitedComp = new Set<string>();
  const components: BuildingInstance[][] = [];
  for (let i = 0; i < nodes.length; i++) {
    const seed = nodes[i];
    if (visitedComp.has(seed.id)) continue;
    const comp: BuildingInstance[] = [];
    const queue: BuildingInstance[] = [seed];
    visitedComp.add(seed.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(curr);
      const nbrs = adj.get(curr.id)!;
      for (let k = 0; k < nbrs.length; k++) {
        if (!visitedComp.has(nbrs[k].id)) {
          visitedComp.add(nbrs[k].id);
          queue.push(nbrs[k]);
        }
      }
    }
    if (comp.length >= 8) {
      components.push(comp);
    }
  }

  const step = BUILDING_CELL_SIZE;
  const seenKeys = new Set<string>();
  const detected: ConnectableWallPerimeterInfo[] = [];

  const findLinkedNeighborAt = (
    curr: BuildingInstance,
    targetX: number,
    targetZ: number,
    used: Set<string>,
  ): BuildingInstance | null => {
    const nbrs = adj.get(curr.id)!;
    let best: BuildingInstance | null = null;
    let bestDist = PERIMETER_NODE_POS_TOL;
    for (let i = 0; i < nbrs.length; i++) {
      const cand = nbrs[i];
      if (used.has(cand.id)) continue;
      const d = Math.hypot(cand.position.x - targetX, cand.position.z - targetZ);
      if (d <= bestDist) {
        bestDist = d;
        best = cand;
      }
    }
    return best;
  };

  for (let cIdx = 0; cIdx < components.length; cIdx++) {
    const comp = components[cIdx];
    const gridOrder: readonly FortifiedGridSize[] = [3, 2];

    for (let gIdx = 0; gIdx < gridOrder.length; gIdx++) {
      const n = gridOrder[gIdx];
      const requiredCount = n * 4;
      if (comp.length < requiredCount) continue;

      for (let uIdx = 0; uIdx < comp.length; uIdx++) {
        const origin = comp[uIdx];
        const nbrs = adj.get(origin.id)!;
        if (nbrs.length < 2) continue;

        for (let i = 0; i < nbrs.length; i++) {
          const v1 = nbrs[i];
          const dx1 = v1.position.x - origin.position.x;
          const dz1 = v1.position.z - origin.position.z;
          const len1 = Math.hypot(dx1, dz1);
          if (Math.abs(len1 - step) > PERIMETER_EDGE_LEN_TOL) continue;
          const e1x = dx1 / len1;
          const e1z = dz1 / len1;

          for (let j = 0; j < nbrs.length; j++) {
            if (i === j) continue;
            const v2 = nbrs[j];
            const dx2 = v2.position.x - origin.position.x;
            const dz2 = v2.position.z - origin.position.z;
            const len2 = Math.hypot(dx2, dz2);
            if (Math.abs(len2 - step) > PERIMETER_EDGE_LEN_TOL) continue;
            const e2x = dx2 / len2;
            const e2z = dz2 / len2;

            // Enforce strict 90° angle and single right-handed winding order
            if (Math.abs(e1x * e2x + e1z * e2z) > PERIMETER_ORTHO_DOT_TOL) continue;
            if (e1x * e2z - e1z * e2x <= 0) continue;

            // Trace all 4 sides sequentially along linked graph neighbors
            const ring: BuildingInstance[] = [origin];
            const used = new Set<string>([origin.id]);
            let curr = origin;
            let valid = true;

            const gridCoords: Array<[number, number]> = [];
            for (let k = 1; k <= n; k++) gridCoords.push([k, 0]);
            for (let k = 1; k <= n; k++) gridCoords.push([n, k]);
            for (let k = n - 1; k >= 0; k--) gridCoords.push([k, n]);
            for (let k = n - 1; k >= 1; k--) gridCoords.push([0, k]);

            for (let s = 0; s < gridCoords.length; s++) {
              const [gx, gz] = gridCoords[s];
              const tx = origin.position.x + (gx * e1x + gz * e2x) * step;
              const tz = origin.position.z + (gx * e1z + gz * e2z) * step;
              const next = findLinkedNeighborAt(curr, tx, tz, used);
              if (!next) {
                valid = false;
                break;
              }
              ring.push(next);
              used.add(next.id);
              curr = next;
            }

            if (!valid || ring.length !== requiredCount) continue;

            // Verify explicit closing edge from last traced node back to origin
            const closingNbrs = adj.get(curr.id)!;
            if (!closingNbrs.some((cand) => cand.id === origin.id)) continue;

            // Reject filled squares containing an interior wall node strictly inside the courtyard
            let hasInteriorNode = false;
            for (let m = 0; m < comp.length; m++) {
              const other = comp[m];
              if (used.has(other.id)) continue;
              const rdx = other.position.x - origin.position.x;
              const rdz = other.position.z - origin.position.z;
              const gx = (rdx * e1x + rdz * e1z) / step;
              const gz = (rdx * e2x + rdz * e2z) / step;
              if (gx > 0.35 && gx < n - 0.35 && gz > 0.35 && gz < n - 0.35) {
                hasInteriorNode = true;
                break;
              }
            }
            if (hasInteriorNode) continue;

            const sortedIds = ring.map((r) => r.id).sort();
            const key = `${n}x${n}:${sortedIds.join(',')}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);

            let sumX = 0;
            let sumZ = 0;
            for (let r = 0; r < ring.length; r++) {
              sumX += ring[r].position.x;
              sumZ += ring[r].position.z;
            }
            const cornerIds = [ring[0].id, ring[n].id, ring[n * 2].id, ring[n * 3].id];
            detected.push({
              profile: n === 3 ? 'fortified_3x3' : 'fortified_2x2',
              gridSize: n,
              perimeterId: key,
              centerX: sumX / ring.length,
              centerZ: sumZ / ring.length,
              memberIds: ring.map((r) => r.id),
              cornerIds,
            });
          }
        }
      }
    }
  }

  // Deterministic assignment prioritizing 3x3 over 2x2 if two rings share a wall node
  detected.sort((a, b) => {
    if (b.gridSize !== a.gridSize) return b.gridSize - a.gridSize;
    return a.perimeterId.localeCompare(b.perimeterId);
  });
  for (let i = 0; i < detected.length; i++) {
    const info = detected[i];
    for (let m = 0; m < info.memberIds.length; m++) {
      const id = info.memberIds[m];
      if (!assignment.has(id)) {
        assignment.set(id, info);
      }
    }
  }

  return assignment;
}

function classifyTopology(arms: readonly ConnectableWallArm[]): ConnectableWallTopology {
  const count = arms.length;
  if (count === 0) return 'isolated';
  if (count === 1) return 'end';
  if (count === 2) {
    const gap = shortestAngularDiff(arms[0].localAngle, arms[1].localAngle);
    if (Math.abs(gap - Math.PI) <= STRAIGHT_ANGLE_TOL_RAD) return 'straight';
    if (Math.abs(gap - Math.PI * 0.5) <= CORNER_ANGLE_TOL_RAD) return 'corner';
    return 'angled';
  }
  if (count === 3) return 't_junction';
  if (count === 4) return 'cross';
  return 'hub';
}

function quantize(value: number, step: number): number {
  return Math.round(value / step);
}

/**
 * Resolves the directional arm graph, conventional-wall abutment transitions,
 * adaptive 2x2 / 3x3 square perimeter profile, junction topology, and deterministic cache
 * signature for a placed or preview connectable wall pose.
 */
export function computeConnectableWallState(
  target: ConnectableWallPose,
  structures: readonly BuildingInstance[],
  precomputedPerimeters?: Map<string, ConnectableWallPerimeterInfo>,
): ConnectableWallState {
  if (!isConnectableWallPiece(target.pieceId)) {
    return {
      arms: [],
      topology: 'isolated',
      profile: 'normal',
      profileSpec: CONNECTABLE_WALL_PROFILE_SPECS.normal,
      perimeter: null,
      isFortifiedCorner: false,
      bastionLocalAngle: 0,
      inwardSignX: 1,
      inwardSignZ: 1,
      hasUpperWallTier: false,
      hasLowerWallTier: false,
      isFlushStraight: false,
      embeddedWallAngles: [],
      signature: 'none',
    };
  }

  const perimeters = precomputedPerimeters ?? detectFortifiedSquarePerimeters(structures);
  const perimeter = target.id ? perimeters.get(target.id) ?? null : null;
  const profile: ConnectableWallProfile = perimeter ? perimeter.profile : 'normal';
  const profileSpec = CONNECTABLE_WALL_PROFILE_SPECS[profile];
  const memberSet = perimeter ? new Set(perimeter.memberIds) : null;
  const isFortifiedCorner = Boolean(
    perimeter && target.id && perimeter.cornerIds.includes(target.id),
  );

  const c = Math.cos(target.yaw);
  const s = Math.sin(target.yaw);
  const toLocal = (wx: number, wz: number) => {
    const dx = wx - target.position.x;
    const dz = wz - target.position.z;
    return {
      x: dx * c - dz * s,
      z: dx * s + dz * c,
    };
  };

  const centerLocal = perimeter ? toLocal(perimeter.centerX, perimeter.centerZ) : null;
  const arms: ConnectableWallArm[] = [];
  const embeddedWallAngles: number[] = [];

  let hasUpperWallTier = false;
  let hasLowerWallTier = false;

  for (let i = 0; i < structures.length; i++) {
    const other = structures[i];
    if (target.id && other.id === target.id) continue;

    if (isConnectableWallPiece(other.pieceId)) {
      if (isConnectableWallVerticalStack(target, other)) {
        if (other.position.y > target.position.y) hasUpperWallTier = true;
        else hasLowerWallTier = true;
        continue;
      }
      const link = evaluateConnectableWallLink(target, other);
      if (!link.connected) continue;

      const dx = other.position.x - target.position.x;
      const dz = other.position.z - target.position.z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;

      const worldAngle = wrapAnglePositive(Math.atan2(-dz, dx));
      const localAngle = wrapAnglePositive(Math.atan2(-lz, lx));
      const halfSpan = link.horizontalDistance * 0.5;
      const isPerimeterArm = Boolean(memberSet && memberSet.has(other.id));
      let outwardSide: 1 | -1 = 1;
      if (isPerimeterArm && centerLocal) {
        const midLx = lx * 0.5;
        const midLz = lz * 0.5;
        const dcx = midLx - centerLocal.x;
        const dcz = midLz - centerLocal.z;
        // Arm's local +Z in host-local coordinates is (sin(localAngle), cos(localAngle))
        const dot = dcx * Math.sin(localAngle) + dcz * Math.cos(localAngle);
        outwardSide = dot >= 0 ? 1 : -1;
      }

      arms.push({
        neighborId: other.id,
        kind: 'wall_connectable',
        worldAngle,
        localAngle,
        distanceXZ: link.horizontalDistance,
        halfSpan,
        deltaY: link.deltaY,
        stepSkirtDepth: link.deltaY < -0.02 ? Math.abs(link.deltaY) : 0,
        isPerimeterArm,
        outwardSide,
        merlonLocalXs: [],
        openOuterAtOrigin: false,
        openInnerAtOrigin: false,
      });
    } else if (isConventionalWallForConnectable(other.pieceId)) {
      const deltaY = other.position.y - target.position.y;
      if (Math.abs(deltaY) > CONNECTABLE_WALL_MAX_VERTICAL_STEP + CONNECTABLE_WALL_LIMIT_EPS) {
        continue;
      }
      const [e0, e1] = getConventionalWallEndpointsXZ(other);
      const d0 = Math.hypot(e0.x - target.position.x, e0.z - target.position.z);
      const d1 = Math.hypot(e1.x - target.position.x, e1.z - target.position.z);
      const nearEnd = d0 <= d1 ? e0 : e1;
      const nearDist = Math.min(d0, d1);

      if (nearDist < 0.32) {
        // Endpoint seated straight inside this pier (wall_corner snap): record wall axis direction
        const farEnd = d0 <= d1 ? e1 : e0;
        const localFar = toLocal(farEnd.x, farEnd.z);
        embeddedWallAngles.push(wrapAnglePositive(Math.atan2(-localFar.z, localFar.x)));
      } else if (nearDist <= BUILDING_CELL_SIZE * 0.5 + 0.14) {
        // Aligned side abutment (wall_side snap at 3.0m center-to-center): require near-colinear meeting
        const farEnd = d0 <= d1 ? e1 : e0;
        const wxDir = (nearEnd.x - farEnd.x) / Math.max(0.01, Math.hypot(nearEnd.x - farEnd.x, nearEnd.z - farEnd.z));
        const wzDir = (nearEnd.z - farEnd.z) / Math.max(0.01, Math.hypot(nearEnd.x - farEnd.x, nearEnd.z - farEnd.z));
        const toNodeX = (target.position.x - nearEnd.x) / nearDist;
        const toNodeZ = (target.position.z - nearEnd.z) / nearDist;
        const alignment = wxDir * toNodeX + wzDir * toNodeZ;
        if (alignment < 0.88) continue;

        const dx = nearEnd.x - target.position.x;
        const dz = nearEnd.z - target.position.z;
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        const worldAngle = wrapAnglePositive(Math.atan2(-dz, dx));
        const localAngle = wrapAnglePositive(Math.atan2(-lz, lx));

        // Tuck 4cm into the conventional wall end-face to eliminate any visible hairline seam
        arms.push({
          neighborId: other.id,
          kind: 'conventional_wall',
          worldAngle,
          localAngle,
          distanceXZ: nearDist,
          halfSpan: nearDist + 0.04,
          deltaY,
          stepSkirtDepth: deltaY < -0.02 ? Math.abs(deltaY) : 0,
          isPerimeterArm: false,
          outwardSide: 1,
          merlonLocalXs: [],
          openOuterAtOrigin: false,
          openInnerAtOrigin: false,
        });
      }
    }
  }

  arms.sort((a, b) => a.localAngle - b.localAngle);
  embeddedWallAngles.sort((a, b) => a - b);

  const perimeterArms = arms.filter((a) => a.isPerimeterArm);
  let bastionLocalAngle = 0;
  let inwardSignX: 1 | -1 = 1;
  let inwardSignZ: 1 | -1 = 1;

  if (perimeter && perimeterArms.length >= 2 && centerLocal) {
    bastionLocalAngle = perimeterArms[0].localAngle;
    const cb = Math.cos(bastionLocalAngle);
    const sb = Math.sin(bastionLocalAngle);
    const bx = centerLocal.x * cb - centerLocal.z * sb;
    const bz = centerLocal.x * sb + centerLocal.z * cb;
    inwardSignX = bx >= 0 ? 1 : -1;
    inwardSignZ = bz >= 0 ? 1 : -1;
  }

  const topology = classifyTopology(arms);
  const isFlushStraight =
    topology === 'straight' &&
    arms.length === 2 &&
    arms[0].kind === 'wall_connectable' &&
    arms[1].kind === 'wall_connectable' &&
    Math.abs(arms[0].deltaY) <= 0.02 &&
    Math.abs(arms[1].deltaY) <= 0.02;

  if (perimeter && target.id) {
    const n = perimeter.gridSize;
    const ringLen = perimeter.memberIds.length;
    const selfIdx = perimeter.memberIds.indexOf(target.id);
    const layout = getUniformSideMerlonLayout(n);
    const nonPerimeterArms = arms.filter((a) => !a.isPerimeterArm);

    for (let i = 0; i < arms.length; i++) {
      const arm = arms[i];
      if (!arm.isPerimeterArm) continue;
      const outFaceAng = wrapAnglePositive(
        arm.localAngle + (arm.outwardSide > 0 ? -Math.PI * 0.5 : Math.PI * 0.5),
      );
      const inFaceAng = wrapAnglePositive(
        arm.localAngle + (arm.outwardSide > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
      );
      arm.openOuterAtOrigin = !shouldBuildPierSectorMerlon(
        outFaceAng,
        nonPerimeterArms,
        embeddedWallAngles,
      );
      arm.openInnerAtOrigin = !shouldBuildPierSectorMerlon(
        inFaceAng,
        nonPerimeterArms,
        embeddedWallAngles,
      );

      if (selfIdx < 0) continue;
      const nbrIdx = perimeter.memberIds.indexOf(arm.neighborId);
      if (nbrIdx < 0) continue;
      const isForward = nbrIdx === (selfIdx + 1) % ringLen;
      const isBackward = selfIdx === (nbrIdx + 1) % ringLen;
      if (!isForward && !isBackward) continue;

      const sideStep = isForward ? selfIdx % n : nbrIdx % n;
      const uNode = (isForward ? sideStep : sideStep + 1) * BUILDING_CELL_SIZE;
      const sideDir: 1 | -1 = isForward ? 1 : -1;
      const uMid = uNode + sideDir * arm.halfSpan;
      const eps = 1e-3;
      const owned: number[] = [];
      for (let m = 0; m < layout.interiorOffsets.length; m++) {
        const u = layout.interiorOffsets[m];
        const belongs = isForward
          ? u >= uNode - eps && u <= uMid + eps
          : u > uMid + eps && u < uNode - eps;
        if (!belongs) continue;
        const armX = Number(((u - uNode) * sideDir).toFixed(4));
        if (arm.openOuterAtOrigin && armX < 0.64) continue;
        owned.push(armX);
      }
      arm.merlonLocalXs = owned;
    }
  }

  const tierKey = hasUpperWallTier || hasLowerWallTier ? `:T${hasUpperWallTier ? 'U' : ''}${hasLowerWallTier ? 'L' : ''}` : '';
  const embedKey =
    embeddedWallAngles.length > 0
      ? `:E:${embeddedWallAngles.map((a) => quantize(a, 0.02)).join(',')}`
      : '';
  const cornerKey = isFortifiedCorner
    ? `:C:${quantize(bastionLocalAngle, 0.005)}_${inwardSignX}_${inwardSignZ}`
    : '';
  const signature =
    arms.length === 0 && embeddedWallAngles.length === 0 && tierKey === ''
      ? 'isolated'
      : `${profile}:${topology}:${isFlushStraight ? 'F' : 'P'}${tierKey}${cornerKey}:${arms
          .map(
            (arm) =>
              `${arm.kind === 'conventional_wall' ? 'w' : arm.isPerimeterArm ? 'p' : 'n'}${quantize(arm.localAngle, 0.005)}_${quantize(arm.halfSpan, 0.005)}_${quantize(arm.deltaY, 0.005)}_${arm.outwardSide}_${arm.openOuterAtOrigin ? 1 : 0}${arm.openInnerAtOrigin ? 1 : 0}${arm.merlonLocalXs.length > 0 ? `m${arm.merlonLocalXs.map((x) => quantize(x, 0.01)).join('.')}` : ''}`,
          )
          .join('|')}${embedKey}`;

  return {
    arms,
    topology,
    profile,
    profileSpec,
    perimeter,
    isFortifiedCorner,
    bastionLocalAngle,
    inwardSignX,
    inwardSignZ,
    hasUpperWallTier,
    hasLowerWallTier,
    isFlushStraight,
    embeddedWallAngles,
    signature,
  };
}

/**
 * Preview state includes the candidate node in perimeter detection so closing the final node
 * of a 2x2 or 3x3 square previews the widened fortified architecture immediately before placement.
 */
export function computeConnectableWallPreviewState(
  position: Vec3,
  yaw: number,
  structures: readonly BuildingInstance[],
): ConnectableWallState {
  const ghostId = '__connectable_wall_preview__';
  const ghost: BuildingInstance = {
    id: ghostId,
    pieceId: CONNECTABLE_WALL_PIECE_ID,
    materialTier: 'stone',
    position,
    yaw,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
  };
  const withGhost = [...structures, ghost];
  const perimeters = detectFortifiedSquarePerimeters(withGhost);
  return computeConnectableWallState(ghost, withGhost, perimeters);
}

/**
 * Decides whether a given octant sector (0..2π, in increments of π/4) on a pier rim
 * should carry a defensive battlement merlon. Sectors aligned with an exiting arm or
 * embedded conventional wall remain open so parapet merlons never cross or block junctions.
 */
export function shouldBuildPierSectorMerlon(
  sectorAngleRad: number,
  arms: readonly ConnectableWallArm[],
  embeddedWallAngles: readonly number[] = [],
): boolean {
  for (let i = 0; i < arms.length; i++) {
    if (shortestAngularDiff(sectorAngleRad, arms[i].localAngle) < PIER_SECTOR_CLEARANCE_RAD) {
      return false;
    }
  }
  for (let i = 0; i < embeddedWallAngles.length; i++) {
    if (shortestAngularDiff(sectorAngleRad, embeddedWallAngles[i]) < PIER_SECTOR_CLEARANCE_RAD) {
      return false;
    }
  }
  return true;
}

/**
 * Computes local collider boxes for a connectable wall node.
 * - Solid masonry bodies terminate at `CONNECTABLE_WALL_BASE_HEIGHT` (2.60m) with `isStepBlocked: true`,
 *   blocking ground-level traversal while remaining completely unobstructed when walking atop the rampart.
 * - Fortified 2x2 and 3x3 profiles additionally emit distinct outer battlement and inner parapet curb
 *   colliders framing the open central walkway (`1.46m` clear for 2x2, `1.92m` clear for 3x3).
 */
export function getConnectableWallColliderSpecs(
  target: BuildingInstance,
  structures: readonly BuildingInstance[],
  precomputedPerimeters?: Map<string, ConnectableWallPerimeterInfo>,
): BuildingColliderBoxDef[] {
  const state = computeConnectableWallState(target, structures, precomputedPerimeters);
  const spec = state.profileSpec;
  const baseH = CONNECTABLE_WALL_BASE_HEIGHT;
  const bodyHalfH = baseH * 0.5;
  const specs: BuildingColliderBoxDef[] = [];

  if (state.isFortifiedCorner) {
    const bHalf = spec.bastionHalf;
    const maxSkirt = state.arms.reduce((acc, arm) => Math.max(acc, arm.stepSkirtDepth), 0);
    const minY = -maxSkirt;
    const totalBodyH = baseH - minY;
    specs.push({
      offsetX: 0,
      offsetY: minY + totalBodyH * 0.5,
      offsetZ: 0,
      halfWidth: bHalf,
      halfHeight: totalBodyH * 0.5,
      halfDepth: bHalf,
      offsetYaw: state.bastionLocalAngle,
      isStepBlocked: true,
    });

    // Outer parapet rail colliders strictly along exterior edges (omitted on lower stacked story; split open at spurs)
    if (!state.hasUpperWallTier) {
      const cb = Math.cos(state.bastionLocalAngle);
      const sb = Math.sin(state.bastionLocalAngle);
      const toHost = (bx: number, bz: number) => ({
        x: bx * cb + bz * sb,
        z: -bx * sb + bz * cb,
      });
      const nonPerimeterArms = state.arms.filter((a) => !a.isPerimeterArm);
      const outSignX: 1 | -1 = state.inwardSignX === 1 ? -1 : 1;
      const outSignZ: 1 | -1 = state.inwardSignZ === 1 ? -1 : 1;
      const outXAngle = state.bastionLocalAngle + (outSignX > 0 ? 0 : Math.PI);
      const outZAngle = state.bastionLocalAngle + (outSignZ > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
      const openOutX = !shouldBuildPierSectorMerlon(outXAngle, nonPerimeterArms, state.embeddedWallAngles);
      const openOutZ = !shouldBuildPierSectorMerlon(outZAngle, nonPerimeterArms, state.embeddedWallAngles);
      const outParapetH = spec.outerCrestHeight - baseH;
      const outParapetT = spec.outerParapetThick;
      const outX = outSignX * (bHalf - outParapetT * 0.5);
      const outZ = outSignZ * (bHalf - outParapetT * 0.5);
      const spurGapHalf = 0.44;

      const pushEdgeX = (z0: number, z1: number) => {
        const segLen = z1 - z0;
        if (segLen <= 0.05) return;
        const p = toHost(outX, (z0 + z1) * 0.5);
        specs.push({
          offsetX: p.x,
          offsetY: baseH + outParapetH * 0.5,
          offsetZ: p.z,
          halfWidth: outParapetT * 0.5,
          halfHeight: outParapetH * 0.5,
          halfDepth: segLen * 0.5,
          offsetYaw: state.bastionLocalAngle,
        });
      };
      const pushEdgeZ = (x0: number, x1: number) => {
        const segLen = x1 - x0;
        if (segLen <= 0.05) return;
        const p = toHost((x0 + x1) * 0.5, outZ);
        specs.push({
          offsetX: p.x,
          offsetY: baseH + outParapetH * 0.5,
          offsetZ: p.z,
          halfWidth: segLen * 0.5,
          halfHeight: outParapetH * 0.5,
          halfDepth: outParapetT * 0.5,
          offsetYaw: state.bastionLocalAngle,
        });
      };

      if (openOutX) {
        pushEdgeX(-bHalf, -spurGapHalf);
        pushEdgeX(spurGapHalf, bHalf);
      } else {
        pushEdgeX(-bHalf, bHalf);
      }
      if (openOutZ) {
        pushEdgeZ(-bHalf, -spurGapHalf);
        pushEdgeZ(spurGapHalf, bHalf);
      } else {
        pushEdgeZ(-bHalf, bHalf);
      }

      const inT = spec.innerParapetThick;
      const inH = spec.innerParapetHeight - baseH;
      const inCorner = toHost(
        state.inwardSignX * (bHalf - inT * 0.5),
        state.inwardSignZ * (bHalf - inT * 0.5),
      );
      specs.push({
        offsetX: inCorner.x,
        offsetY: baseH + inH * 0.5,
        offsetZ: inCorner.z,
        halfWidth: inT * 0.5,
        halfHeight: inH * 0.5,
        halfDepth: inT * 0.5,
        offsetYaw: state.bastionLocalAngle,
      });
    }
  } else if (!state.isFlushStraight) {
    const pierHalf =
      state.profile === 'normal'
        ? CONNECTABLE_WALL_PIER_FOOTPRINT * 0.5
        : spec.wallThickness * 0.5;
    specs.push({
      offsetX: 0,
      offsetY: bodyHalfH,
      offsetZ: 0,
      halfWidth: pierHalf,
      halfHeight: bodyHalfH,
      halfDepth: pierHalf,
      isStepBlocked: true,
    });
  }

  for (let i = 0; i < state.arms.length; i++) {
    const arm = state.arms[i];
    const isWide = arm.isPerimeterArm && state.profile !== 'normal';
    const startX = state.isFortifiedCorner
      ? spec.bastionHalf
      : isWide || state.isFlushStraight
        ? 0
        : 0.26;
    const len = arm.halfSpan - startX;
    if (len <= 0.04) continue;
    const mid = startX + len * 0.5;
    const armThick = isWide ? spec.wallThickness : CONNECTABLE_WALL_ARM_THICKNESS;
    const armHalfDepth = armThick * 0.5;
    const minY = -arm.stepSkirtDepth;
    const totalBodyH = baseH - minY;
    const ca = Math.cos(arm.localAngle);
    const sa = Math.sin(arm.localAngle);

    specs.push({
      offsetX: mid * ca,
      offsetY: minY + totalBodyH * 0.5,
      offsetZ: -mid * sa,
      halfWidth: len * 0.5,
      halfHeight: totalBodyH * 0.5,
      halfDepth: armHalfDepth,
      offsetYaw: arm.localAngle,
      isStepBlocked: true,
    });

    if (isWide && !state.hasUpperWallTier) {
      const outStart = arm.openOuterAtOrigin ? Math.max(startX, 0.44) : startX;
      const outLen = arm.halfSpan - outStart;
      if (outLen > 0.04) {
        const outMid = outStart + outLen * 0.5;
        const outZ = arm.outwardSide * (armHalfDepth - spec.outerParapetThick * 0.5);
        const outH = spec.outerCrestHeight - baseH;
        specs.push({
          offsetX: outMid * ca + outZ * sa,
          offsetY: baseH + outH * 0.5,
          offsetZ: -outMid * sa + outZ * ca,
          halfWidth: outLen * 0.5,
          halfHeight: outH * 0.5,
          halfDepth: spec.outerParapetThick * 0.5,
          offsetYaw: arm.localAngle,
        });
      }

      const inStart = arm.openInnerAtOrigin ? Math.max(startX, 0.44) : startX;
      const inLen = arm.halfSpan - inStart;
      if (inLen > 0.04) {
        const inMid = inStart + inLen * 0.5;
        const inZ = -arm.outwardSide * (armHalfDepth - spec.innerParapetThick * 0.5);
        const inH = spec.innerParapetHeight - baseH;
        specs.push({
          offsetX: inMid * ca + inZ * sa,
          offsetY: baseH + inH * 0.5,
          offsetZ: -inMid * sa + inZ * ca,
          halfWidth: inLen * 0.5,
          halfHeight: inH * 0.5,
          halfDepth: spec.innerParapetThick * 0.5,
          offsetYaw: arm.localAngle,
        });
      }
    }
  }

  return specs;
}

/**
 * Losslessly and idempotently migrates legacy serialized fortification walls (`wall_battlement` and
 * `wall_fortress_tall`) to unified `wall_connectable` instances while preserving positions, yaw,
 * material tier, cultural accent, and settlement ownership.
 * - `wall_battlement` (2.6m) converts 1:1 in place preserving its original ID.
 * - `wall_fortress_tall` (5.2m) expands into lower (`id`, `y`) and upper (`${id}_upper`, `y + 2.6m`)
 *   tiers unless an upper tier already exists at that pose/ID.
 * - Removes duplicate IDs and dangling `connections` references pointing to non-existent pieces.
 */
export function migrateLegacyWallInstances(
  instances: readonly BuildingInstance[],
): BuildingInstance[] {
  const seenIds = new Set<string>();
  const existingSourceIds = new Set(instances.map((p) => p.id));
  const result: BuildingInstance[] = [];

  const hasStackedWallAbove = (src: BuildingInstance): boolean => {
    const targetY = Number((src.position.y + CONNECTABLE_WALL_BASE_HEIGHT).toFixed(3));
    return instances.some(
      (other) =>
        other.id !== src.id &&
        (other.pieceId === CONNECTABLE_WALL_PIECE_ID ||
          other.pieceId === 'wall_battlement' ||
          other.pieceId === 'wall_fortress_tall') &&
        Math.hypot(other.position.x - src.position.x, other.position.z - src.position.z) <= 0.25 &&
        Math.abs(other.position.y - targetY) <= 0.16,
    );
  };

  for (let i = 0; i < instances.length; i++) {
    const src = instances[i];
    if (seenIds.has(src.id)) continue;
    seenIds.add(src.id);

    if (src.pieceId === 'wall_battlement') {
      result.push({
        ...src,
        pieceId: CONNECTABLE_WALL_PIECE_ID,
        position: { ...src.position },
        connections: [...src.connections],
      });
    } else if (src.pieceId === 'wall_fortress_tall') {
      const lower: BuildingInstance = {
        ...src,
        pieceId: CONNECTABLE_WALL_PIECE_ID,
        position: { ...src.position },
        connections: [...src.connections],
      };
      result.push(lower);

      const upperId = `${src.id}_upper`;
      if (!seenIds.has(upperId) && !existingSourceIds.has(upperId) && !hasStackedWallAbove(src)) {
        seenIds.add(upperId);
        result.push({
          ...src,
          id: upperId,
          pieceId: CONNECTABLE_WALL_PIECE_ID,
          position: {
            x: src.position.x,
            y: Number((src.position.y + CONNECTABLE_WALL_BASE_HEIGHT).toFixed(3)),
            z: src.position.z,
          },
          connections: [lower.id],
        });
        if (!lower.connections.includes(upperId)) {
          lower.connections.push(upperId);
        }
      }
    } else {
      result.push({
        ...src,
        position: { ...src.position },
        connections: [...src.connections],
      });
    }
  }

  // Strip dangling connection references so no migrated instance keeps orphaned links
  const validIds = new Set(result.map((p) => p.id));
  for (let i = 0; i < result.length; i++) {
    const inst = result[i];
    if (inst.connections.length > 0) {
      inst.connections = Array.from(new Set(inst.connections.filter((cid) => cid !== inst.id && validIds.has(cid))));
    }
  }

  return result;
}

