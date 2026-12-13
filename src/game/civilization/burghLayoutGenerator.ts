import {
  isDoorPiece,
  isFoundationPiece,
  isPillarPiece,
  isWallSegmentPiece,
} from '../building/buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_GRAND_CONICAL_ROOF_HEIGHT,
  BUILDING_MONUMENTAL_WALL_HEIGHT,
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_OCTAGON_VERTEX_RADIUS,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BUILDING_PYRAMID_ROOF_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_TALL_WALL_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WIDE_ROOF_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from '../building/buildingTypes';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import { hashSeed, mulberry32 } from '../world/prng';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import {
  BURGH_POCKET_REGIONS,
  BURGH_ROAD_SPECS,
  BurghRoadTier,
} from './burghRoadNetwork';
import {
  CivilizationRecord,
  SettlementArchitecturalProp,
  SettlementBuildingBlueprint,
  SettlementBuildingRole,
  SettlementDistrictAnchor,
  SettlementPhysicalLayout,
  SettlementRecord,
  SettlementRoadSegment,
  SettlementVegetationExclusion,
  SettlementWalkableSurface,
} from './civilizationTypes';

const CELL = BUILDING_CELL_SIZE; // 3.0m
const HALF = CELL * 0.5; // 1.5m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const EF_H = BUILDING_ELEVATED_FOUNDATION_HEIGHT; // 1.30m
const H = BUILDING_WALL_HEIGHT; // 2.6m
const TH = BUILDING_TALL_WALL_HEIGHT; // 3.6m
const MH = BUILDING_MONUMENTAL_WALL_HEIGHT; // 5.2m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m
const R_H = BUILDING_ROOF_HEIGHT; // 1.45m
const WR_H = BUILDING_WIDE_ROOF_HEIGHT; // 2.40m
const PR_H = BUILDING_PYRAMID_ROOF_HEIGHT; // 1.85m
const GCR_H = BUILDING_GRAND_CONICAL_ROOF_HEIGHT; // 5.20m
const OCT_WALL_A = BUILDING_OCTAGON_WALL_APOTHEM; // 3.6213
const OCT_VERTEX_R = BUILDING_OCTAGON_VERTEX_RADIUS; // 3.9163
const OCT_OUTER_A = BUILDING_OCTAGON_OUTER_APOTHEM; // 3.8813

const BURGH_ROOF_PALETTE = [
  '#b4533c', // Telha terracota
  '#475c7a', // Ardósia azulada
  '#8c4a32', // Barro queimado
  '#4d6b53', // Cobre verdete musgo
  '#7c4352', // Vinho antigo
  '#9c6b3b', // Cedro dourado
  '#c27d38', // Ocre ensolarado
] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampCoord(v: number): number {
  return clamp(v, -WORLD_HALF_SIZE + 28, WORLD_HALF_SIZE - 28);
}

function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rotateLocalXZ(lx: number, lz: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: lx * c + lz * s,
    z: -lx * s + lz * c,
  };
}

function sampleVoxelSurfaceTop(world: WorldGeographicModel, x: number, z: number): number {
  return Math.round(world.getElevationAt(x, z)) + 1;
}

/**
 * Computes a grounding baseY that keeps every sampled foundation cell within
 * `recomputeStructuralIntegrity`'s grounded window `[terrainY - 0.55, terrainY + 0.85]`
 * whenever local terrain relief stays <= 1.35m, with masonry foundation skirts
 * hiding lower-side transitions cleanly.
 */
function resolvePlotFoundationBaseY(
  world: WorldGeographicModel,
  originX: number,
  originZ: number,
  buildingYaw: number,
  localCells: ReadonlyArray<readonly [number, number]>,
): number {
  let minT = Infinity;
  let maxT = -Infinity;
  for (let i = 0; i < localCells.length; i++) {
    const off = rotateLocalXZ(localCells[i][0], localCells[i][1], buildingYaw);
    const t = sampleVoxelSurfaceTop(world, originX + off.x, originZ + off.z);
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
  }
  if (!Number.isFinite(minT)) {
    return sampleVoxelSurfaceTop(world, originX, originZ);
  }
  const ideal = (minT + maxT) * 0.5 + 0.15;
  return round2(clamp(ideal, maxT - 0.52, minT + 0.82));
}

function makePiece(
  id: string,
  pieceId: BuildingPieceId,
  tier: BuildingMaterialTier,
  originX: number,
  originY: number,
  originZ: number,
  buildingYaw: number,
  localX: number,
  localY: number,
  localZ: number,
  localYaw: number,
  accentHex: string,
  settlementId: string,
  buildingId: string,
  isOpen?: boolean,
): BuildingInstance {
  const off = rotateLocalXZ(localX, localZ, buildingYaw);
  return {
    id,
    pieceId,
    materialTier: tier,
    position: {
      x: round2(originX + off.x),
      y: round2(originY + localY),
      z: round2(originZ + off.z),
    },
    yaw: round2(normalizeAngle(buildingYaw + localYaw)),
    connections: [],
    supported: true,
    supportDepth: isFoundationPiece(pieceId)
      ? 0
      : isWallSegmentPiece(pieceId) || isPillarPiece(pieceId)
        ? 1
        : 2,
    stability: isFoundationPiece(pieceId) ? 1 : 0.88,
    isOpen: isDoorPiece(pieceId) ? Boolean(isOpen) : undefined,
    culturalAccentHex: accentHex,
    settlementId,
    settlementBuildingId: buildingId,
  };
}

class PieceCollector {
  private seq = 0;
  public readonly pieces: BuildingInstance[] = [];

  constructor(
    private readonly settlementId: string,
    private readonly buildingId: string,
    private readonly originX: number,
    private readonly originY: number,
    private readonly originZ: number,
    private readonly yaw: number,
    private readonly defaultTier: BuildingMaterialTier,
    private readonly defaultAccentHex: string,
  ) {}

  public add(
    pieceId: BuildingPieceId,
    lx: number,
    ly: number,
    lz: number,
    lyaw: number,
    opts?: {
      tier?: BuildingMaterialTier;
      accent?: string;
      isOpen?: boolean;
    },
  ): BuildingInstance {
    const inst = makePiece(
      `${this.buildingId}_p${this.seq++}`,
      pieceId,
      opts?.tier ?? this.defaultTier,
      this.originX,
      this.originY,
      this.originZ,
      this.yaw,
      lx,
      ly,
      lz,
      lyaw,
      opts?.accent ?? this.defaultAccentHex,
      this.settlementId,
      this.buildingId,
      opts?.isOpen,
    );
    this.pieces.push(inst);
    return inst;
  }
}

/**
 * Builds the terrain-anchored fortified medieval burgh ("Burgo de Pedralva"):
 * - Organic irregular polygonal curtain wall shaped by western mountain crags,
 *   northern coastal bluff, and southern arrival slope (NO square wall box, NO radial grid).
 * - Asymmetric bent cobblestone streets with stepped stairs/ramps, two irregular trading
 *   pockets, and NO central circular fountain plaza.
 * - Continuous external arrival road passing cleanly through an open southern barbican
 *   gatehouse (`gatehouse_arch_wide` + lifted `gate_portcullis_grand`).
 * - Six integrated urban zones constructed cleanly from modular 3D `BUILDING_PIECES`,
 *   with >= 6 truly independent residences across >= 4 roof hues, an exterior Arrabalde house,
 *   and open eastern meadow reserved for organic future growth.
 */
/**
 * Temporarily suspends perimeter curtain wall generation (`wall_segment`) in Burgo de Pedralva
 * so urban development can proceed without walls. Flip back to `true` to re-enable generation;
 * wall pieces, models, catalog entries, and placement systems remain intact.
 */
export const BURGH_PERIMETER_WALLS_ENABLED = false;

export function generateBurghPhysicalLayout(
  world: WorldGeographicModel,
  settlement: Pick<
    SettlementRecord,
    'id' | 'societyId' | 'name' | 'scale' | 'isCapital' | 'x' | 'y' | 'z' | 'biome'
  >,
  society: Pick<CivilizationRecord, 'id' | 'organizationType' | 'culturalIdentity'>,
  revision = 1,
): SettlementPhysicalLayout {
  const rng = mulberry32(
    hashSeed(`${world.getSeed()}::pedralva_burgh_v1::${settlement.id}::r${revision}`),
  );
  const accentHex = society.culturalIdentity.mapColorHex || '#b4533c';
  const tier: BuildingMaterialTier = 'stone';

  const anchorX = round2(clampCoord(settlement.x));
  const anchorZ = round2(clampCoord(settlement.z));
  const pt = (dx: number, dz: number) => ({
    x: round2(clampCoord(anchorX + dx)),
    z: round2(clampCoord(anchorZ + dz)),
  });

  const centerY = sampleVoxelSurfaceTop(world, anchorX, anchorZ);

  const buildings: SettlementBuildingBlueprint[] = [];
  const roads: SettlementRoadSegment[] = [];
  const lanterns: SettlementArchitecturalProp[] = [];
  const walkableSurfaces: SettlementWalkableSurface[] = [];
  const vegetationExclusions: SettlementVegetationExclusion[] = [
    // Keep urban streets & plots clear of wild forest trunks while preserving natural outskirts
    { x: anchorX, z: anchorZ, radius: 74, excludeGroundcover: false },
  ];

  let bSeq = 1;
  const allocId = (role: SettlementBuildingRole) => `${settlement.id}_b${bSeq++}_${role}`;
  const pickRoofHex = (idx: number) => BURGH_ROOF_PALETTE[idx % BURGH_ROOF_PALETTE.length];

  const terrainCheckAt = (x: number, z: number): number => sampleVoxelSurfaceTop(world, x, z);

  const finalizeModularBlueprint = (
    bp: SettlementBuildingBlueprint,
    extraExclusionRadius = 2.0,
  ): SettlementBuildingBlueprint => {
    // Ground-verify modular structures directly via BuildingManager's structural integrity graph
    if (bp.structuralPieces.length > 0) {
      const check = recomputeStructuralIntegrity(bp.structuralPieces, [], terrainCheckAt);
      if (check.unsupportedIds.length > 0) {
        // Fallback: gently anchor any boundary piece only if steep local drop exceeded tolerance
        for (const badId of check.unsupportedIds) {
          const piece = bp.structuralPieces.find((p) => p.id === badId);
          if (!piece) continue;
          const terrainY = terrainCheckAt(piece.position.x, piece.position.z);
          if (isFoundationPiece(piece.pieceId)) {
            piece.position.y = terrainY;
          } else if (
            piece.pieceId === 'stair_stone' &&
            piece.position.y <= bp.centerY + 0.25 &&
            Math.abs(terrainY - piece.position.y) <= 1.6
          ) {
            piece.position.y = terrainY;
          }
        }
        recomputeStructuralIntegrity(bp.structuralPieces, [], terrainCheckAt);
      }
    }
    buildings.push(bp);
    vegetationExclusions.push({
      x: bp.centerX,
      z: bp.centerZ,
      radius: bp.footprintRadius + extraExclusionRadius,
      excludeGroundcover: true,
    });
    return bp;
  };

  // Helper: trace a bent / organic cobblestone street polyline (rendered flush in voxel terrain).
  // Emits vegetation exclusions, warm street lanterns, smooth walkable ramp planes across 1m voxel steps,
  // and `city_stair_stone` ONLY on genuinely steep hill climbs where terrain drops require stairs.
  const tracePolylineStreet = (opts: {
    idPrefix: string;
    tier: BurghRoadTier;
    halfWidth: number;
    waypoints: ReadonlyArray<{ x: number; z: number }>;
    lanternStride?: number;
    skipIfNear?: ReadonlyArray<{ x: number; z: number; r: number }>;
    allowTerrainStairs?: boolean;
  }): Array<{ x: number; y: number; z: number; yaw: number }> => {
    const {
      idPrefix,
      halfWidth,
      waypoints,
      lanternStride = 0,
      skipIfNear = [],
      allowTerrainStairs = false,
    } = opts;
    if (waypoints.length < 2) return [];

    const smoothedWaypoints: Array<{ x: number; z: number }> = [waypoints[0]];
    for (let w = 1; w < waypoints.length - 1; w++) {
      const pPrev = waypoints[w - 1];
      const pCurr = waypoints[w];
      const pNext = waypoints[w + 1];
      const d1 = Math.hypot(pCurr.x - pPrev.x, pCurr.z - pPrev.z);
      const d2 = Math.hypot(pNext.x - pCurr.x, pNext.z - pCurr.z);
      const t1 = d1 > 0.5 ? Math.min(0.28, 2.2 / d1) : 0.2;
      const t2 = d2 > 0.5 ? Math.min(0.28, 2.2 / d2) : 0.2;
      smoothedWaypoints.push({
        x: pCurr.x - (pCurr.x - pPrev.x) * t1,
        z: pCurr.z - (pCurr.z - pPrev.z) * t1,
      });
      smoothedWaypoints.push({
        x: pCurr.x + (pNext.x - pCurr.x) * t2,
        z: pCurr.z + (pNext.z - pCurr.z) * t2,
      });
    }
    smoothedWaypoints.push(waypoints[waypoints.length - 1]);

    const denseXZ: Array<{ x: number; z: number }> = [];
    for (let w = 0; w < smoothedWaypoints.length - 1; w++) {
      const a = smoothedWaypoints[w];
      const b = smoothedWaypoints[w + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const count = Math.max(1, Math.round(segLen / 2.6));
      for (let k = w === 0 ? 0 : 1; k <= count; k++) {
        const t = k / count;
        denseXZ.push({
          x: clampCoord(a.x + (b.x - a.x) * t),
          z: clampCoord(a.z + (b.z - a.z) * t),
        });
      }
    }

    const samples: Array<{
      x: number;
      z: number;
      rawY: number;
      isWater: boolean;
    }> = [];

    for (let i = 0; i < denseXZ.length; i++) {
      const p = denseXZ[i];
      if (skipIfNear.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < s.r)) continue;
      const g = world.sampleAt(p.x, p.z);
      if (g.isOcean || g.elevation < SEA_LEVEL + 0.1) continue;
      const w = world.sampleWaterAt(p.x, p.z, 0, g.elevation);
      samples.push({
        x: p.x,
        z: p.z,
        rawY: sampleVoxelSurfaceTop(world, p.x, p.z),
        isWater: Boolean(w.hasWater && w.depth > 0.08 && !w.isWaterfall),
      });
    }

    if (samples.length < 2) return [];

    const outPts: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const excludeR = round2(halfWidth + 1.0);
    let lastStairIdx = -99;

    for (let i = 0; i < samples.length; i++) {
      const cur = samples[i];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const prev = samples[Math.max(0, i - 1)];
      const segDx = next.x - prev.x;
      const segDz = next.z - prev.z;
      const segLen = Math.max(0.01, Math.hypot(segDx, segDz));
      const fX = segDx / segLen;
      const fZ = segDz / segLen;
      const fwdYaw = round2(Math.atan2(fX, fZ));
      const sy = cur.rawY;
      const prevY = i > 0 ? samples[i - 1].rawY : sy;
      const deltaY = sy - prevY;

      outPts.push({ x: round2(cur.x), y: sy, z: round2(cur.z), yaw: fwdYaw });
      vegetationExclusions.push({
        x: round2(cur.x),
        z: round2(cur.z),
        radius: excludeR,
        excludeGroundcover: true,
      });

      // Across any 1m voxel terrain step along a street, locate exact edge and register smooth walkable plane;
      // render physical `city_stair_stone` ONLY on steep exterior/crest climbs (`allowTerrainStairs`), never as floating curbs.
      if (!cur.isWater && Math.abs(deltaY) >= 0.9 && i > 0) {
        const dirSign = deltaY > 0 ? 1 : -1;
        const stairYaw = round2(Math.atan2(-fX * dirSign, -fZ * dirSign));
        const lowY = Math.min(prevY, sy);
        const highY = Math.max(prevY, sy);

        let edgeX = (prev.x + cur.x) * 0.5;
        let edgeZ = (prev.z + cur.z) * 0.5;
        for (let sub = 1; sub <= 10; sub++) {
          const st = sub / 10;
          const tx = prev.x + (cur.x - prev.x) * st;
          const tz = prev.z + (cur.z - prev.z) * st;
          if (sampleVoxelSurfaceTop(world, tx, tz) !== prevY) {
            edgeX = tx;
            edgeZ = tz;
            break;
          }
        }
        const stepX = clampCoord(edgeX - fX * dirSign * 1.15);
        const stepZ = clampCoord(edgeZ - fZ * dirSign * 1.15);

        const outsideSouthGate = stepZ > anchorZ + 62.5;
        if (allowTerrainStairs && outsideSouthGate && i - lastStairIdx >= 2) {
          lastStairIdx = i;
          roads.push({
            id: `${settlement.id}_${idPrefix}_st_${i}`,
            kind: 'city_stair_stone',
            materialTier: tier,
            x: round2(stepX),
            y: round2(lowY - 0.08),
            z: round2(stepZ),
            yaw: stairYaw,
            accentHex,
          });
          walkableSurfaces.push({
            id: `${settlement.id}_${idPrefix}_sts_${i}`,
            x: round2(stepX),
            z: round2(stepZ),
            yaw: stairYaw,
            halfWidth: Math.max(1.45, halfWidth * 0.72),
            halfDepth: 1.72,
            yStart: round2(lowY + 0.04),
            yEnd: round2(highY + 0.02),
            surfaceKind: 'stair',
          });
        } else {
          walkableSurfaces.push({
            id: `${settlement.id}_${idPrefix}_rmps_${i}`,
            x: round2(stepX),
            z: round2(stepZ),
            yaw: stairYaw,
            halfWidth: Math.max(1.35, halfWidth * 0.85),
            halfDepth: 1.45,
            yStart: round2(lowY + 0.02),
            yEnd: round2(highY + 0.02),
            surfaceKind: 'ramp',
          });
        }
      }

      if (lanternStride > 0 && i > 1 && i < samples.length - 1 && i % lanternStride === 0) {
        const sideSign = (i / lanternStride) % 2 === 0 ? 1 : -1;
        const offsetDist = halfWidth + 0.45;
        const lx = clampCoord(cur.x - fZ * offsetDist * sideSign);
        const lz = clampCoord(cur.z + fX * offsetDist * sideSign);
        // Never place a street lamp across gatehouse thresholds or inside pocket centers
        if (
          Math.hypot(lx - anchorX, lz - (anchorZ + 60)) > 7.2 &&
          Math.hypot(lx - (anchorX + 46), lz - (anchorZ - 6)) > 5.5
        ) {
          lanterns.push({
            id: `${settlement.id}_${idPrefix}_lamp_${i}`,
            kind: 'lantern_post',
            materialTier: 'metal',
            x: round2(lx),
            y: sampleVoxelSurfaceTop(world, lx, lz),
            z: round2(lz),
            yaw: fwdYaw,
            accentHex,
            solidRadius: 0.34,
            solidHeight: 2.9,
            hasWarmLight: true,
          });
        }
      }
    }

    return outPts;
  };

  // =========================================================================
  // 1. HIERARCHICAL VOXEL-INTEGRATED STREET NETWORK & TRADING POCKETS
  // =========================================================================
  const southGatePt = pt(0, 60);
  const southGateY = sampleVoxelSurfaceTop(world, southGatePt.x, southGatePt.z);

  const pocketBalancaPt = pt(12, 24);
  const pocketMercadoresPt = pt(6, -6);
  const eastPosternPt = pt(46, -6);

  for (const spec of BURGH_ROAD_SPECS) {
    tracePolylineStreet({
      idPrefix: spec.id,
      tier: spec.tier,
      halfWidth: spec.halfWidth,
      waypoints: spec.points.map(([dx, dz]) => pt(dx, dz)),
      lanternStride: spec.lanternStride,
      skipIfNear: spec.skipNear?.map(([dx, dz, r]) => {
        const wpt = pt(dx, dz);
        return { x: wpt.x, z: wpt.z, r };
      }),
      // Render stone hillside stairs on the exterior southern arrival hill climb (`arr_south`)
      allowTerrainStairs: spec.id === 'arr_south',
    });
  }

  for (const pocket of BURGH_POCKET_REGIONS) {
    const pCenter = pt(pocket.center[0], pocket.center[1]);
    vegetationExclusions.push({
      x: pCenter.x,
      z: pCenter.z,
      radius: Math.max(pocket.rx, pocket.rz) + 1.5,
      excludeGroundcover: true,
    });
  }
  const pocket1Y = sampleVoxelSurfaceTop(world, pocketBalancaPt.x, pocketBalancaPt.z);
  const pocket2Y = sampleVoxelSurfaceTop(world, pocketMercadoresPt.x, pocketMercadoresPt.z);

  // =========================================================================
  // 2. ZONA DEFENSIVA — BARBACÃ SUL, TORRES E MURALHA POLIGONAL DE TERRENO
  // =========================================================================

  // Helper: Modular Octagonal Bastion Tower (with spiral stair, stone walls, conical slate/roof crown)
  const buildOctagonalTower = (opts: {
    id: string;
    label: string;
    x: number;
    z: number;
    yaw: number;
    tiers: 2 | 3;
    roofKind: 'roof_conical_grand' | 'roof_octagonal' | 'roof_cupola_lantern' | 'crenellated';
    accent: string;
    doorAngleIndex?: number;
  }): SettlementBuildingBlueprint => {
    const baseY = resolvePlotFoundationBaseY(world, opts.x, opts.z, opts.yaw, [
      [0, 0],
      [-3, 0],
      [3, 0],
      [0, -3],
      [0, 3],
    ]);
    const c = new PieceCollector(
      settlement.id,
      opts.id,
      opts.x,
      baseY,
      opts.z,
      opts.yaw,
      'stone',
      opts.accent,
    );

    c.add('foundation_octagonal', 0, 0, 0, 0);
    c.add('stair_spiral', 0, F_H, 0, 0);

    let curY = F_H;
    for (let t = 0; t < opts.tiers; t++) {
      if (t > 0) {
        c.add('stair_spiral', 0, curY, 0, t * Math.PI * 0.5);
      }
      for (let k = 0; k < 8; k++) {
        const theta = (k * Math.PI) / 4;
        const lx = Number((OCT_WALL_A * Math.sin(theta)).toFixed(4));
        const lz = Number((-OCT_WALL_A * Math.cos(theta)).toFixed(4));
        const lyaw = -theta;

        if (t === 0 && opts.doorAngleIndex === k) {
          c.add('doorframe', lx, curY, lz, lyaw);
          c.add('door_iron_fortified', lx, curY, lz, lyaw, { tier: 'metal', isOpen: false });
        } else if (k % 2 === 0) {
          c.add('window_wall', lx, curY, lz, lyaw);
          c.add('window_lancet', lx, curY + 0.72, lz, lyaw);
        } else {
          c.add('wall_stone', lx, curY, lz, lyaw);
        }

        if (t === 0 && k % 2 === 0) {
          const vAng = (k + 0.5) * (Math.PI / 4);
          c.add(
            'buttress',
            Number((OCT_VERTEX_R * Math.sin(vAng)).toFixed(4)),
            curY,
            Number((-OCT_VERTEX_R * Math.cos(vAng)).toFixed(4)),
            -vAng,
          );
        }
      }
      c.add('floor_octagonal', 0, curY + H, 0, 0);
      curY += H + FL_H;
    }

    // Parapet crown & monumental conical spire or cupola
    for (let k = 0; k < 8; k++) {
      const theta = (k * Math.PI) / 4;
      c.add(
        'parapet_crenellated',
        Number((OCT_WALL_A * Math.sin(theta)).toFixed(4)),
        curY,
        Number((-OCT_WALL_A * Math.cos(theta)).toFixed(4)),
        -theta,
      );
    }
    if (opts.roofKind !== 'crenellated') {
      c.add(opts.roofKind, 0, curY, 0, 0, { accent: opts.accent });
      if (opts.roofKind === 'roof_conical_grand') {
        c.add('roof_spire', 0, curY + GCR_H, 0, 0, { tier: 'metal' });
      } else if (opts.roofKind === 'roof_cupola_lantern') {
        c.add('roof_spire', 0, curY + 2.8, 0, 0, { tier: 'metal' });
      }
    }
    c.add('brazier_standing', 0, curY, OCT_OUTER_A - 1.2, 0, { tier: 'metal' });

    return finalizeModularBlueprint(
      {
        id: opts.id,
        role: 'watchtower',
        label: opts.label,
        districtId: 'dist_defense',
        origin: 'initial',
        state: 'active',
        centerX: opts.x,
        centerY: baseY,
        centerZ: opts.z,
        yaw: opts.yaw,
        footprintRadius: 4.5,
        structuralPieces: c.pieces,
        architecturalProps: [],
      },
      2.2,
    );
  };

  // Helper: Modular Square Stone Bastion Tower
  const buildSquareBastionTower = (opts: {
    id: string;
    label: string;
    x: number;
    z: number;
    yaw: number;
    tiers: 2 | 3;
    accent: string;
    doorSide?: 'N' | 'S' | 'E' | 'W';
    roofKind?: 'roof_pyramid' | 'roof_conical' | 'crenellated';
  }): SettlementBuildingBlueprint => {
    const baseY = resolvePlotFoundationBaseY(world, opts.x, opts.z, opts.yaw, [[0, 0]]);
    const c = new PieceCollector(
      settlement.id,
      opts.id,
      opts.x,
      baseY,
      opts.z,
      opts.yaw,
      'stone',
      opts.accent,
    );

    c.add('foundation_bastion', 0, 0, 0, 0);
    c.add('stair_spiral', 0, EF_H, 0, 0);

    const sides: ReadonlyArray<{ side: 'N' | 'S' | 'E' | 'W'; lx: number; lz: number; lyaw: number }> = [
      { side: 'N', lx: 0, lz: -HALF, lyaw: 0 },
      { side: 'S', lx: 0, lz: HALF, lyaw: Math.PI },
      { side: 'W', lx: -HALF, lz: 0, lyaw: Math.PI * 0.5 },
      { side: 'E', lx: HALF, lz: 0, lyaw: -Math.PI * 0.5 },
    ];

    let curY = EF_H;
    for (let t = 0; t < opts.tiers; t++) {
      if (t > 0) c.add('stair_spiral', 0, curY, 0, t * Math.PI * 0.5);
      for (const s of sides) {
        if (t === 0 && opts.doorSide === s.side) {
          c.add('doorframe', s.lx, curY, s.lz, s.lyaw);
          c.add('door_iron_fortified', s.lx, curY, s.lz, s.lyaw, { tier: 'metal', isOpen: false });
        } else if (t === opts.tiers - 1 || s.side === 'S' || s.side === 'N') {
          c.add('window_wall', s.lx, curY, s.lz, s.lyaw);
          c.add('window_lancet', s.lx, curY + 0.72, s.lz, s.lyaw);
        } else {
          c.add('wall_stone', s.lx, curY, s.lz, s.lyaw);
        }
        if (t === 0) {
          c.add('buttress', s.lx, curY, s.lz, s.lyaw);
        }
      }
      c.add('floor_stone', 0, curY + H, 0, 0);
      curY += H + FL_H;
    }

    for (const s of sides) {
      c.add('parapet_crenellated', s.lx, curY, s.lz, s.lyaw);
    }
    if (opts.roofKind !== 'crenellated') {
      const rKind = opts.roofKind ?? 'roof_pyramid';
      c.add(rKind, 0, curY, 0, 0, { accent: opts.accent });
      c.add('roof_spire', 0, curY + (rKind === 'roof_conical' ? 2.65 : PR_H), 0, 0, { tier: 'metal' });
    } else {
      c.add('brazier_standing', 0, curY, 0, 0, { tier: 'metal' });
    }

    return finalizeModularBlueprint(
      {
        id: opts.id,
        role: 'watchtower',
        label: opts.label,
        districtId: 'dist_defense',
        origin: 'initial',
        state: 'active',
        centerX: opts.x,
        centerY: baseY,
        centerZ: opts.z,
        yaw: opts.yaw,
        footprintRadius: 2.8,
        structuralPieces: c.pieces,
        architecturalProps: [],
      },
      1.8,
    );
  };

  // 2A. Southern Barbican Gatehouse (`Porta Sul de Pedralva`) — sits flush on ground so arrival road passes unimpeded!
  {
    const gateId = allocId('gatehouse');
    const c = new PieceCollector(
      settlement.id,
      gateId,
      southGatePt.x,
      southGateY,
      southGatePt.z,
      0,
      'stone',
      accentHex,
    );

    // Monumental 6m wide × 5.2m tall gatehouse arch directly on terrain + open portcullis grate
    c.add('gatehouse_arch_wide', 0, 0, 0, 0);
    c.add('gate_portcullis_grand', 0, 0, 0, 0, { tier: 'metal', isOpen: true });

    // Flanking stone buttresses at outer piers (x = ±2.45, outside open road x ∈ [-1.84, +1.84])
    c.add('buttress', -2.45, 0, 0.55, Math.PI);
    c.add('buttress', 2.45, 0, 0.55, Math.PI);

    // Walkable upper guard gallery deck across gatehouse (y = MH = 5.2m)
    c.add('floor_stone', -HALF, MH, 0, 0);
    c.add('floor_stone', HALF, MH, 0, 0);
    c.add('machicolation_parapet', -HALF, MH + FL_H, HALF, Math.PI);
    c.add('machicolation_parapet', HALF, MH + FL_H, HALF, Math.PI);
    c.add('parapet_crenellated', -HALF, MH + FL_H, -HALF, 0);
    c.add('parapet_crenellated', HALF, MH + FL_H, -HALF, 0);
    c.add('banner_standard', -HALF, MH + FL_H, HALF - 0.35, Math.PI, { tier: 'wood', accent: '#b4533c' });
    c.add('banner_standard', HALF, MH + FL_H, HALF - 0.35, Math.PI, { tier: 'wood', accent: '#475c7a' });
    c.add('brazier_standing', -HALF, MH + FL_H, -0.35, 0, { tier: 'metal' });
    c.add('brazier_standing', HALF, MH + FL_H, -0.35, 0, { tier: 'metal' });

    finalizeModularBlueprint(
      {
        id: gateId,
        role: 'gatehouse',
        label: 'Porta Sul de Pedralva (Barbacã)',
        districtId: 'dist_defense',
        origin: 'initial',
        state: 'active',
        centerX: southGatePt.x,
        centerY: southGateY,
        centerZ: southGatePt.z,
        yaw: 0,
        footprintRadius: 3.8,
        structuralPieces: c.pieces,
        architecturalProps: [
          {
            id: `${gateId}_lamp_w`,
            kind: 'lantern_post',
            materialTier: 'metal',
            x: round2(southGatePt.x - 2.65),
            y: southGateY,
            z: round2(southGatePt.z + 1.65),
            yaw: 0,
            accentHex,
            solidRadius: 0.3,
            solidHeight: 2.8,
            hasWarmLight: true,
          },
          {
            id: `${gateId}_lamp_e`,
            kind: 'lantern_post',
            materialTier: 'metal',
            x: round2(southGatePt.x + 2.65),
            y: southGateY,
            z: round2(southGatePt.z + 1.65),
            yaw: 0,
            accentHex,
            solidRadius: 0.3,
            solidHeight: 2.8,
            hasWarmLight: true,
          },
        ],
      },
      2.0,
    );
  }

  // Twin Octagonal Barbican Gate Towers flanking Porta Sul cleanly without narrowing gate opening
  const gateTowerW = pt(-6.8, 59.5);
  const gateTowerE = pt(6.8, 59.5);
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Torre da Barbacã Poente',
    x: gateTowerW.x,
    z: gateTowerW.z,
    yaw: 0,
    tiers: 2,
    roofKind: 'roof_conical_grand',
    accent: '#475c7a',
    doorAngleIndex: 2,
  });
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Torre da Barbacã Nascente',
    x: gateTowerE.x,
    z: gateTowerE.z,
    yaw: 0,
    tiers: 2,
    roofKind: 'roof_conical_grand',
    accent: '#475c7a',
    doorAngleIndex: 6,
  });

  // Eastern Expansion Postern Gatehouse (`Postigo Leste`) opening out onto flat meadow
  {
    const postId = allocId('gatehouse');
    const postY = sampleVoxelSurfaceTop(world, eastPosternPt.x, eastPosternPt.z);
    const postYaw = Math.PI * 0.5;
    const c = new PieceCollector(
      settlement.id,
      postId,
      eastPosternPt.x,
      postY,
      eastPosternPt.z,
      postYaw,
      'stone',
      accentHex,
    );
    c.add('gatehouse_arch_wide', 0, 0, 0, 0);
    c.add('gate_portcullis_grand', 0, 0, 0, 0, { tier: 'metal', isOpen: true });
    c.add('floor_stone', -HALF, MH, 0, 0);
    c.add('floor_stone', HALF, MH, 0, 0);
    c.add('parapet_crenellated', -HALF, MH + FL_H, -HALF, 0);
    c.add('parapet_crenellated', HALF, MH + FL_H, -HALF, 0);
    c.add('parapet_crenellated', -HALF, MH + FL_H, HALF, Math.PI);
    c.add('parapet_crenellated', HALF, MH + FL_H, HALF, Math.PI);
    finalizeModularBlueprint(
      {
        id: postId,
        role: 'gatehouse',
        label: 'Postigo Leste da Expansão',
        districtId: 'dist_defense',
        origin: 'initial',
        state: 'active',
        centerX: eastPosternPt.x,
        centerY: postY,
        centerZ: eastPosternPt.z,
        yaw: postYaw,
        footprintRadius: 3.6,
        structuralPieces: c.pieces,
        architecturalProps: [],
      },
      1.8,
    );
  }

  const cliffPosternPt = pt(4, -46);
  const vSW = pt(-34, 50);
  const vWestCrag = pt(-46, 14);
  const vNW = pt(-42, -34);
  const vNorthCliff = pt(4, -50);
  const vNE = pt(38, -44);
  const vSE = pt(38, 40);

  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Baluarte Sudoeste da Encosta',
    x: vSW.x,
    z: vSW.z,
    yaw: 0.35,
    tiers: 2,
    accent: '#5a566b',
    doorAngleIndex: 2,
    roofKind: 'crenellated',
  });
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Torre do Penhasco Oeste',
    x: vWestCrag.x,
    z: vWestCrag.z,
    yaw: 0,
    tiers: 2,
    accent: '#475c7a',
    doorAngleIndex: 2,
    roofKind: 'crenellated',
  });
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Torreão Noroeste da Crista',
    x: vNW.x,
    z: vNW.z,
    yaw: 0.25,
    tiers: 2,
    accent: '#5a566b',
    doorAngleIndex: 4,
    roofKind: 'crenellated',
  });
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Torre do Farol Marinho (Nordeste)',
    x: vNE.x,
    z: vNE.z,
    yaw: 0,
    tiers: 3,
    roofKind: 'roof_cupola_lantern',
    accent: '#4d6b53',
    doorAngleIndex: 4,
  });
  buildOctagonalTower({
    id: allocId('watchtower'),
    label: 'Baluarte Sudeste',
    x: vSE.x,
    z: vSE.z,
    yaw: -0.35,
    tiers: 2,
    accent: '#8c4a32',
    doorAngleIndex: 6,
    roofKind: 'crenellated',
  });

  // Helper: Terrain-following modular curtain wall line (`foundation_bastion` + stacked 2-tier `wall_connectable` + `machicolation_parapet` + optional inner stair)
  const buildCurtainWallRun = (opts: {
    label: string;
    from: { x: number; z: number };
    to: { x: number; z: number };
    outwardSign?: 1 | -1;
    trimStartMeters?: number;
    trimEndMeters?: number;
    lowCliffBreastwork?: boolean;
    addInnerRampartStair?: boolean;
    leaveGapNearPoint?: { x: number; z: number; radius: number };
  }) => {
    const dx = opts.to.x - opts.from.x;
    const dz = opts.to.z - opts.from.z;
    const len = Math.hypot(dx, dz);
    const trimS = opts.trimStartMeters ?? Number(OCT_WALL_A.toFixed(4));
    const trimE = opts.trimEndMeters ?? Number(OCT_WALL_A.toFixed(4));
    const usable = len - trimS - trimE;
    if (usable < 2.6) return;
    // Reserve the blueprint sequence slot even while walls are suspended so all subsequent building IDs stay stable.
    const wallBpId = allocId('wall_segment');
    if (!BURGH_PERIMETER_WALLS_ENABLED) return;

    const ux = dx / len;
    const uz = dz / len;
    const sign = opts.outwardSign ?? 1;
    // Perpendicular outward normal
    const outX = -uz * sign;
    const outZ = ux * sign;
    // Orient wall's local -Z outward
    const wallYaw = round2(Math.atan2(-outX, -outZ));

    const isFortifiedConnectableRun = !opts.lowCliffBreastwork;
    const effSpan = isFortifiedConnectableRun ? Math.max(0.1, usable - 0.9) : usable;
    const bayCount = isFortifiedConnectableRun
      ? Math.max(1, Math.ceil(effSpan / CELL))
      : Math.max(1, Math.round(usable / CELL));
    const stepLen = effSpan / bayCount;
    const nodeCount = isFortifiedConnectableRun ? bayCount + 1 : bayCount;
    const allPieces: BuildingInstance[] = [];

    const sampledNodes: Array<{ i: number; bx: number; bz: number; by: number }> = [];
    for (let i = 0; i < nodeCount; i++) {
      const dist = isFortifiedConnectableRun
        ? trimS + 0.45 + stepLen * i
        : trimS + stepLen * (i + 0.5);
      const bx = round2(opts.from.x + ux * dist);
      const bz = round2(opts.from.z + uz * dist);
      if (
        opts.leaveGapNearPoint &&
        Math.hypot(bx - opts.leaveGapNearPoint.x, bz - opts.leaveGapNearPoint.z) <
          opts.leaveGapNearPoint.radius
      ) {
        continue;
      }
      const by = resolvePlotFoundationBaseY(world, bx, bz, wallYaw, [[-1.1, 0], [0, 0], [1.1, 0]]);
      sampledNodes.push({ i, bx, bz, by });
    }

    // Clamp steep voxel terrace transitions to <= 0.60m (strictly within CONNECTABLE_WALL_MAX_VERTICAL_STEP = 0.65m)
    // using a downward-safe bidirectional pass so bastion foundations remain 100% grounded without gaps.
    if (isFortifiedConnectableRun && sampledNodes.length > 1) {
      const maxVerticalStep = 0.6;
      for (let k = 1; k < sampledNodes.length; k++) {
        if (sampledNodes[k].by > sampledNodes[k - 1].by + maxVerticalStep) {
          sampledNodes[k].by = round2(sampledNodes[k - 1].by + maxVerticalStep);
        }
      }
      for (let k = sampledNodes.length - 2; k >= 0; k--) {
        if (sampledNodes[k].by > sampledNodes[k + 1].by + maxVerticalStep) {
          sampledNodes[k].by = round2(sampledNodes[k + 1].by + maxVerticalStep);
        }
      }
    }

    for (const node of sampledNodes) {
      const { i, bx, bz, by } = node;
      const c = new PieceCollector(
        settlement.id,
        `${wallBpId}_seg${i}`,
        bx,
        by,
        bz,
        wallYaw,
        'stone',
        accentHex,
      );

      if (opts.lowCliffBreastwork) {
        // Along northern sea cliff: low masonry parapet + lookout terrace leaving ocean vista unobstructed
        c.add('foundation_stone', 0, 0, 0, 0);
        c.add('wall_stone', 0, F_H, 0, 0);
        c.add('parapet_crenellated', 0, F_H + H, 0, 0);
      } else {
        const isInteriorNode = i > 0 && i < nodeCount - 1;
        c.add('foundation_bastion', 0, 0, 0, 0);
        // Two stacked unified adaptive wall tiers matching monumental height (2 × 2.6m = 5.2m)
        c.add('wall_connectable', 0, EF_H, 0, 0);
        c.add('wall_connectable', 0, EF_H + H, 0, 0);
        if (isInteriorNode && i % 3 === 1) {
          c.add('buttress', 0, EF_H, -0.4, 0);
        }
        if (opts.addInnerRampartStair && i === Math.floor(bayCount * 0.5)) {
          // Inner walkable rampart stair rising onto the wall-walk
          c.add('foundation_elevated', 0, 0, CELL, 0);
          c.add('foundation_elevated', 0, 0, CELL * 2, 0);
          c.add('stair_stone', 0, F_H, CELL * 2 + HALF + 0.75, 0);
          c.add('stair_stone', 0, 0, CELL * 2 + HALF + 1.5, 0);
          c.add('pillar_stone', -HALF, EF_H, HALF, 0);
          c.add('pillar_stone', HALF, EF_H, HALF, 0);
          c.add('pillar_stone', -HALF, EF_H, CELL + HALF, 0);
          c.add('pillar_stone', HALF, EF_H, CELL + HALF, 0);
          c.add('stair_grand', 0, EF_H, CELL * 2, 0);
          c.add('floor_stone', 0, EF_H + H, CELL, 0);
          c.add('stair_grand', 0, EF_H + H + FL_H, CELL, 0);
        }
      }
      allPieces.push(...c.pieces);
    }

    if (allPieces.length === 0) return;
    const mid = pt(
      (opts.from.x + opts.to.x) * 0.5 - anchorX,
      (opts.from.z + opts.to.z) * 0.5 - anchorZ,
    );
    finalizeModularBlueprint(
      {
        id: wallBpId,
        role: 'wall_segment',
        label: opts.label,
        districtId: 'dist_defense',
        origin: 'initial',
        state: 'active',
        centerX: mid.x,
        centerY: sampleVoxelSurfaceTop(world, mid.x, mid.z),
        centerZ: mid.z,
        yaw: wallYaw,
        footprintRadius: round2(usable * 0.5),
        structuralPieces: allPieces,
        architecturalProps: [],
      },
      1.2,
    );
  };

  // Assemble the irregular polygonal terrain perimeter clockwise (outward normal pointing away from center)
  // Wait: verify outwardSign carefully! From A -> B clockwise around center, `dx, dz` has center to the RIGHT,
  // so left-hand normal (-dz, dx)? Check: West->East (1, 0) on North side: left-hand (-0, 1) points South (inward), right-hand (0, -1) points North (outward)!
  // Let's double check clockwise points:
  // vSW(-34,50) -> vWestCrag(-46,14): dx=-12, dz=-36. outX = -dz*s = 36*s, outZ = dx*s = -12*s. Need West (-X), so s = -1!
  buildCurtainWallRun({
    label: 'Muralha Sudoeste da Encosta',
    from: vSW,
    to: vWestCrag,
    outwardSign: -1,
    addInnerRampartStair: true,
  });
  buildCurtainWallRun({
    label: 'Muralha Oeste do Penhasco',
    from: vWestCrag,
    to: vNW,
    outwardSign: -1,
  });
  buildCurtainWallRun({
    label: 'Parapeito do Miradouro Norte',
    from: vNW,
    to: vNorthCliff,
    outwardSign: -1,
    lowCliffBreastwork: true,
  });
  buildCurtainWallRun({
    label: 'Muralha Costeira do Farol',
    from: vNorthCliff,
    to: vNE,
    outwardSign: -1,
    lowCliffBreastwork: true,
    leaveGapNearPoint: { x: cliffPosternPt.x, z: cliffPosternPt.z, radius: 4.5 },
  });
  buildCurtainWallRun({
    label: 'Muralha Leste do Postigo Norte',
    from: vNE,
    to: eastPosternPt,
    outwardSign: -1,
    trimEndMeters: 3.8,
  });
  buildCurtainWallRun({
    label: 'Muralha Leste da Forja',
    from: eastPosternPt,
    to: vSE,
    outwardSign: -1,
    trimStartMeters: 3.8,
    addInnerRampartStair: true,
  });
  buildCurtainWallRun({
    label: 'Muralha Sudeste',
    from: vSE,
    to: gateTowerE,
    outwardSign: -1,
    trimEndMeters: 4.4,
  });
  buildCurtainWallRun({
    label: 'Muralha Sudoeste da Barbacã',
    from: gateTowerW,
    to: vSW,
    outwardSign: -1,
    trimStartMeters: 4.4,
  });

  // =========================================================================
  // 3. ZONA CÍVICA MONUMENTAL — PAÇO DO BURGO E CASA DA GUILDA (Crista Oeste)
  // =========================================================================
  {
    const civicPt = pt(-26, -24);
    const civicYaw = round2(Math.atan2(-10, -3)); // Local -Z faces ESE (+10, +3) cleanly down Calçada do Paço
    const civicBaseY = resolvePlotFoundationBaseY(world, civicPt.x, civicPt.z, civicYaw, [
      [-HALF, -CELL],
      [HALF, -CELL],
      [-HALF, 0],
      [HALF, 0],
      [-HALF, CELL],
      [HALF, CELL],
    ]);
    const civicId = allocId('civic_hall');
    const c = new PieceCollector(
      settlement.id,
      civicId,
      civicPt.x,
      civicBaseY,
      civicPt.z,
      civicYaw,
      'stone',
      '#3b4f6e',
    );

    // Raised 6m x 9m Elevated Civic Dais + Grand Ceremonial Approach Stairs on Front (-Z)
    for (const lx of [-HALF, HALF]) {
      for (const lz of [-CELL, 0, CELL]) {
        c.add('foundation_elevated', lx, 0, lz, 0);
        c.add('floor_marble', lx, EF_H, lz, 0);
      }
    }
    // Wide 6m Ceremonial Stair landing on stone plinth + approach step down to civic forecourt (57m)
    c.add('foundation_stone', -HALF, -F_H, -CELL - HALF - 1.2, 0);
    c.add('foundation_stone', HALF, -F_H, -CELL - HALF - 1.2, 0);
    c.add('stair_stone', -HALF, -1.15, -CELL - HALF - 2.75, 0);
    c.add('stair_stone', HALF, -1.15, -CELL - HALF - 2.75, 0);
    c.add('stair_ceremonial_wide', 0, 0, -CELL - HALF - 1.2, 0);

    const hallY = EF_H + FL_H; // 1.52m
    // Front Monumental Facade (lz = -CELL - HALF = -4.5, facing -Z toward Calçada do Paço)
    c.add('arch_pointed_gothic', -HALF, hallY, -CELL - HALF, 0);
    c.add('arch_pointed_gothic', HALF, hallY, -CELL - HALF, 0);
    // Upper clerestory story above front arches (hallY + H up to roofY = hallY + MH)
    c.add('wall_arch_window', -HALF, hallY + H, -CELL - HALF, 0);
    c.add('window_arched', -HALF, hallY + H + 0.9, -CELL - HALF, 0);
    c.add('wall_arch_window', HALF, hallY + H, -CELL - HALF, 0);
    c.add('window_arched', HALF, hallY + H + 0.9, -CELL - HALF, 0);

    c.add('doorframe_tall', -HALF, hallY, -CELL, 0);
    c.add('door_tall', -HALF, hallY, -CELL, 0, { tier: 'wood', isOpen: true });
    c.add('doorframe_tall', HALF, hallY, -CELL, 0);
    c.add('door_tall', HALF, hallY, -CELL, 0, { tier: 'wood', isOpen: true });

    // Side & Rear Monumental Lancet Hall Walls (`wall_hall_lancet`, 5.2m tall) + Buttresses
    for (const lz of [-CELL, 0, CELL]) {
      c.add('wall_hall_lancet', -CELL, hallY, lz, Math.PI * 0.5);
      c.add('window_tall_mullioned', -CELL, hallY + 1.55, lz, Math.PI * 0.5);
      c.add('wall_hall_lancet', CELL, hallY, lz, -Math.PI * 0.5);
      c.add('window_tall_mullioned', CELL, hallY + 1.55, lz, -Math.PI * 0.5);
    }
    c.add('wall_hall_lancet', -HALF, hallY, CELL + HALF, Math.PI);
    c.add('window_tall_mullioned', -HALF, hallY + 1.55, CELL + HALF, Math.PI);
    c.add('wall_hall_lancet', HALF, hallY, CELL + HALF, Math.PI);
    c.add('window_tall_mullioned', HALF, hallY + 1.55, CELL + HALF, Math.PI);

    c.add('buttress', -CELL, hallY, -CELL - HALF, Math.PI * 0.25);
    c.add('buttress', CELL, hallY, -CELL - HALF, -Math.PI * 0.25);
    c.add('buttress', -CELL, hallY, CELL + HALF, Math.PI * 0.75);
    c.add('buttress', CELL, hallY, CELL + HALF, -Math.PI * 0.75);

    // Interior Full-Height Marble Columns & Rear Hearth
    c.add('column_marble', 0, hallY, -HALF, 0);
    c.add('column_marble', 0, hallY + H, -HALF, 0);
    c.add('column_marble', 0, hallY, HALF, 0);
    c.add('column_marble', 0, hallY + H, HALF, 0);
    c.add('hearth_fireplace', 0, hallY, CELL + HALF - 0.55, 0);
    c.add('banner_standard', -2.45, hallY, -CELL - HALF + 0.38, 0, { tier: 'wood', accent: '#b4533c' });
    c.add('banner_standard', 2.45, hallY, -CELL - HALF + 0.38, 0, { tier: 'wood', accent: '#3b4f6e' });

    // Civic Roof Crown (`roof_gable_wide` 6m wide + closed `wall_gable_wide` ends + Cupola Lantern + Spire)
    const roofY = hallY + MH; // 6.72m
    c.add('wall_gable_wide', 0, roofY, -CELL - HALF, 0, { tier: 'stone' });
    c.add('window_rose_grand', 0, roofY + 0.45, -CELL - HALF, 0);
    c.add('wall_gable_wide', 0, roofY, CELL + HALF, Math.PI, { tier: 'stone' });
    c.add('window_rose', 0, roofY + 0.45, CELL + HALF, Math.PI);

    for (const lz of [-CELL, 0, CELL]) {
      c.add('roof_gable_wide', 0, roofY, lz, 0, { tier: 'stone', accent: '#3b4f6e' });
      c.add('roof_ridge', 0, roofY + WR_H, lz, Math.PI * 0.5);
    }
    c.add('roof_cupola_lantern', 0, roofY + WR_H, 0, 0, { tier: 'stone' });
    c.add('roof_spire', 0, roofY + WR_H + 2.8, 0, 0, { tier: 'metal' });
    c.add('chimney', 0, roofY, CELL + 0.6, 0);

    finalizeModularBlueprint(
      {
        id: civicId,
        role: 'civic_hall',
        label: 'Paço do Burgo e Casa da Guilda',
        districtId: 'dist_civic',
        origin: 'initial',
        state: 'active',
        centerX: civicPt.x,
        centerY: civicBaseY,
        centerZ: civicPt.z,
        yaw: civicYaw,
        footprintRadius: 6.4,
        structuralPieces: c.pieces,
        architecturalProps: [
          {
            id: `${civicId}_lamp1`,
            kind: 'lantern_post',
            materialTier: 'metal',
            x: round2(civicPt.x + 7.2),
            y: sampleVoxelSurfaceTop(world, civicPt.x + 7.2, civicPt.z + 5.7),
            z: round2(civicPt.z + 5.7),
            yaw: civicYaw,
            accentHex,
            solidRadius: 0.3,
            solidHeight: 2.8,
            hasWarmLight: true,
          },
        ],
      },
      2.4,
    );
  }

  // =========================================================================
  // 4. NÚCLEO ANTIGO DA ENCOSTA — GUARDA VELHA, CAPELA DA ROCHA & SOBRADO
  // =========================================================================

  // 4A. Casa-Torre da Guarda Velha (Antiga torre residencial de pedra + enxaimel em balanço)
  {
    const id = allocId('watchtower');
    const p = pt(-34, 24);
    const yaw = Math.PI * 0.5;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, 0]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'stone', '#5a566b');
    c.add('foundation_stone', 0, 0, 0, 0);
    c.add('stair_stone', 0, 0, -HALF - 0.75, 0);
    c.add('doorframe', 0, F_H, -HALF, 0);
    c.add('door', 0, F_H, -HALF, 0, { tier: 'wood', isOpen: false });
    c.add('wall_stone', 0, F_H, HALF, Math.PI);
    c.add('wall_stone', -HALF, F_H, 0, Math.PI * 0.5);
    c.add('window_wall', HALF, F_H, 0, -Math.PI * 0.5);
    c.add('window_lancet', HALF, F_H + 0.72, 0, -Math.PI * 0.5);
    c.add('stair_spiral', 0, F_H, 0, 0);
    c.add('floor', 0, F_H + H, 0, 0, { tier: 'wood' });

    const y2 = F_H + H + FL_H;
    c.add('wall_timber_tudor', 0, y2, -HALF, 0, { tier: 'wood' });
    c.add('wall_timber_tudor', 0, y2, HALF, Math.PI, { tier: 'wood' });
    c.add('window_wall', -HALF, y2, 0, Math.PI * 0.5, { tier: 'wood' });
    c.add('window_shuttered', -HALF, y2 + 0.9, 0, Math.PI * 0.5, { tier: 'wood' });
    c.add('gallery_overhang', 0, F_H + H, -HALF - 0.65, 0, { tier: 'wood' });
    c.add('floor', 0, y2 + H, 0, 0, { tier: 'wood' });

    const y3 = y2 + H + FL_H;
    c.add('roof_pyramid', 0, y3, 0, 0, { tier: 'wood', accent: '#5a566b' });
    c.add('chimney', HALF - 0.4, y3, HALF - 0.4, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'watchtower',
      label: 'Casa-Torre da Guarda Velha',
      districtId: 'dist_old_core',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.1,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // 4B. Capela da Rocha de Pedralva (3m x 6m pedra & lancetas góticas + sineira)
  {
    const id = allocId('identity_monument');
    const p = pt(-34, 4);
    const yaw = -Math.PI * 0.5; // Faces East onto Ladeira do Núcleo Antigo
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'stone', '#475c7a');

    c.add('foundation_stone', 0, 0, -HALF, 0);
    c.add('foundation_stone', 0, 0, HALF, 0);
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0);

    c.add('doorframe_double', 0, F_H, -CELL, 0);
    c.add('door_double', 0, F_H, -CELL, 0, { tier: 'wood', isOpen: true });
    c.add('wall_arch_window', -HALF, F_H, -HALF, Math.PI * 0.5);
    c.add('window_lancet', -HALF, F_H + 0.72, -HALF, Math.PI * 0.5);
    c.add('wall_arch_window', -HALF, F_H, HALF, Math.PI * 0.5);
    c.add('window_lancet', -HALF, F_H + 0.72, HALF, Math.PI * 0.5);
    c.add('wall_arch_window', HALF, F_H, -HALF, -Math.PI * 0.5);
    c.add('window_lancet', HALF, F_H + 0.72, -HALF, -Math.PI * 0.5);
    c.add('wall_arch_window', HALF, F_H, HALF, -Math.PI * 0.5);
    c.add('window_lancet', HALF, F_H + 0.72, HALF, -Math.PI * 0.5);
    c.add('wall_arch_window', 0, F_H, CELL, Math.PI);
    c.add('window_rose', 0, F_H + 0.9, CELL, Math.PI);

    c.add('floor_stone', 0, F_H + H, -HALF, 0);
    c.add('floor_stone', 0, F_H + H, HALF, 0);

    const rY = F_H + H + FL_H;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { tier: 'stone', accent: '#475c7a' });
    c.add('roof_gable', 0, rY, HALF, 0, { tier: 'stone', accent: '#475c7a' });
    c.add('roof_ridge', 0, rY + R_H, -HALF, Math.PI * 0.5);
    c.add('roof_ridge', 0, rY + R_H, HALF, Math.PI * 0.5);
    c.add('roof_spire', 0, rY + R_H, -HALF, 0, { tier: 'metal' });

    finalizeModularBlueprint({
      id,
      role: 'identity_monument',
      label: 'Capela da Rocha de Pedralva',
      districtId: 'dist_old_core',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.8,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_lamp`,
          kind: 'lantern_post',
          materialTier: 'metal',
          x: round2(p.x + 4.4),
          y: sampleVoxelSurfaceTop(world, p.x + 4.4, p.z + 1.4),
          z: round2(p.z + 1.4),
          yaw: 0,
          accentHex,
          solidRadius: 0.3,
          solidHeight: 2.8,
          hasWarmLight: true,
        },
      ],
    });
  }

  // =========================================================================
  // 5. ÁREA MERCANTIL — ESTALAGEM, EMPÓRIO, CAMBISTA E BANCAS NOS PÁTIOS
  // =========================================================================

  // 5A. Estalagem do Javali Dourado (6m x 6m 2 pisos, fachada storefront + toldo + mansardas, voltada para Largo da Balança)
  {
    const id = allocId('tavern_guild');
    const p = pt(21, 24);
    const yaw = Math.PI * 0.5; // Front (-Z) faces West into Largo da Balança
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [
      [-HALF, -HALF],
      [HALF, -HALF],
      [-HALF, HALF],
      [HALF, HALF],
    ]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', '#b4533c');

    for (const lx of [-HALF, HALF]) {
      for (const lz of [-HALF, HALF]) {
        c.add('foundation_stone', lx, 0, lz, 0, { tier: 'stone' });
      }
    }
    c.add('stair_stone', -HALF, 0, -CELL - 0.75, 0, { tier: 'stone' });

    // Front 6m storefront (`wall_storefront_wide`, height TH=3.6m) + `door_tall` + `awning_wide`
    c.add('wall_storefront_wide', 0, F_H, -CELL, 0);
    c.add('door_tall', -HALF, F_H, -CELL, 0, { isOpen: true });
    c.add('awning_wide', 0, F_H + 2.75, -CELL - 0.34, 0, { accent: '#b4533c' });

    // 3.6m tall ground-floor perimeter matching `wall_storefront_wide`
    c.add('wall_tall_stone', -CELL, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_tall_stone', -CELL, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_tall_stone', CELL, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_tall_stone', CELL, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('window_wall_tall', -HALF, F_H, CELL, Math.PI, { tier: 'stone' });
    c.add('window_tall_mullioned', -HALF, F_H + 1.15, CELL, Math.PI, { tier: 'stone' });
    c.add('wall_tall_stone', HALF, F_H, CELL, Math.PI, { tier: 'stone' });
    c.add('hearth_fireplace', HALF, F_H, CELL - 0.55, Math.PI, { tier: 'stone' });

    const f2Y = F_H + TH;
    for (const lx of [-HALF, HALF]) {
      for (const lz of [-HALF, HALF]) {
        c.add('floor', lx, f2Y, lz, 0);
      }
    }
    const y2 = f2Y + FL_H;
    // Upper guest story (timber tudor + overhanging gallery + shuttered windows)
    c.add('gallery_overhang', -HALF, f2Y, -CELL - 0.65, 0);
    c.add('gallery_overhang', HALF, f2Y, -CELL - 0.65, 0);
    c.add('window_wall', -HALF, y2, -CELL, 0);
    c.add('window_shuttered', -HALF, y2 + 0.9, -CELL, 0);
    c.add('window_wall', HALF, y2, -CELL, 0);
    c.add('window_shuttered', HALF, y2 + 0.9, -CELL, 0);

    for (const lz of [-HALF, HALF]) {
      c.add('wall_timber_tudor', -CELL, y2, lz, Math.PI * 0.5);
      c.add('wall_timber_tudor', CELL, y2, lz, -Math.PI * 0.5);
    }
    c.add('wall_timber_tudor', -HALF, y2, CELL, Math.PI);
    c.add('wall_timber_tudor', HALF, y2, CELL, Math.PI);

    const rY = y2 + H;
    c.add('wall_gable_wide', 0, rY, -CELL, 0);
    c.add('wall_gable_wide', 0, rY, CELL, Math.PI);
    c.add('roof_gable_wide', 0, rY, -HALF, 0, { accent: '#b4533c' });
    c.add('roof_gable_wide', 0, rY, HALF, 0, { accent: '#b4533c' });
    c.add('roof_ridge', 0, rY + WR_H, -HALF, Math.PI * 0.5);
    c.add('roof_ridge', 0, rY + WR_H, HALF, Math.PI * 0.5);
    c.add('roof_dormer', -HALF - 0.15, rY + 0.5, 0, Math.PI * 0.5);
    c.add('chimney', HALF, rY + 0.5, HALF, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'tavern_guild',
      label: 'Estalagem do Javali Dourado',
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 4.9,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_lamp`,
          kind: 'lantern_post',
          materialTier: 'metal',
          x: round2(p.x - 4.2),
          y: sampleVoxelSurfaceTop(world, p.x - 4.2, p.z - 4.2),
          z: round2(p.z - 4.2),
          yaw: 0,
          accentHex,
          solidRadius: 0.3,
          solidHeight: 2.8,
          hasWarmLight: true,
        },
      ],
    });
  }

  // 5B. Empório de Panos & Especiarias (6m x 3m loja de esquina no Largo da Balança)
  {
    const id = allocId('market_stall');
    const p = pt(2, 16);
    const yaw = -Math.PI * 0.5 + 0.2; // Faces ENE across Largo da Balança
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[-HALF, 0], [HALF, 0]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', '#9c6b3b');

    c.add('foundation_stone', -HALF, 0, 0, 0, { tier: 'stone' });
    c.add('foundation_stone', HALF, 0, 0, 0, { tier: 'stone' });
    c.add('stair_stone', -HALF, 0, -HALF - 0.75, 0, { tier: 'stone' });

    c.add('wall_storefront_wide', 0, F_H, -HALF, 0);
    c.add('door_tall', -HALF, F_H, -HALF, 0, { isOpen: false });
    c.add('awning_wide', 0, F_H + 2.75, -HALF - 0.34, 0, { accent: '#9c6b3b' });

    c.add('wall_tall_timber', -CELL, F_H, 0, Math.PI * 0.5);
    c.add('wall_tall_timber', CELL, F_H, 0, -Math.PI * 0.5);
    c.add('wall_tall_plaster', -HALF, F_H, HALF, Math.PI);
    c.add('wall_tall_plaster', HALF, F_H, HALF, Math.PI);

    const rY = F_H + TH;
    c.add('roof_gable_wide', 0, rY, 0, 0, { accent: '#9c6b3b' });
    c.add('wall_gable_wide', 0, rY, -HALF, 0);
    c.add('wall_gable_wide', 0, rY, HALF, Math.PI);
    c.add('roof_ridge', 0, rY + WR_H, 0, Math.PI * 0.5);
    c.add('market_counter', HALF, F_H, -HALF + 0.55, 0);

    finalizeModularBlueprint({
      id,
      role: 'market_stall',
      label: 'Empório de Panos e Especiarias',
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.9,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // 5C. Casa do Cambista & Pesos (no Pátio dos Mercadores)
  {
    const id = allocId('market_stall');
    const p = pt(17, -6);
    const yaw = Math.PI * 0.5 - 0.18;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[-HALF, 0], [HALF, 0]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'stone', '#475c7a');

    c.add('foundation_stone', -HALF, 0, 0, 0);
    c.add('foundation_stone', HALF, 0, 0, 0);
    c.add('stair_stone', -HALF, 0, -HALF - 0.75, 0);

    c.add('wall_storefront_wide', 0, F_H, -HALF, 0, { tier: 'stone' });
    c.add('door_tall', -HALF, F_H, -HALF, 0, { tier: 'wood', isOpen: false });
    c.add('awning_wide', 0, F_H + 2.75, -HALF - 0.34, 0, { tier: 'wood', accent: '#475c7a' });
    c.add('wall_tall_stone', -CELL, F_H, 0, Math.PI * 0.5);
    c.add('wall_tall_stone', CELL, F_H, 0, -Math.PI * 0.5);
    c.add('wall_tall_stone', -HALF, F_H, HALF, Math.PI);
    c.add('wall_tall_stone', HALF, F_H, HALF, Math.PI);

    const rY = F_H + TH;
    c.add('wall_gable_wide', 0, rY, -HALF, 0, { tier: 'wood' });
    c.add('wall_gable_wide', 0, rY, HALF, Math.PI, { tier: 'wood' });
    c.add('roof_gable_wide', 0, rY, 0, 0, { tier: 'wood', accent: '#475c7a' });
    c.add('roof_ridge', 0, rY + WR_H, 0, Math.PI * 0.5);
    c.add('chimney', HALF, rY + 0.5, 0, 0);

    finalizeModularBlueprint({
      id,
      role: 'market_stall',
      label: 'Casa do Cambista e Fiel da Balança',
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.9,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // 5D. Asymmetric Clustered Market Stalls along pocket edges (never blocking street!)
  {
    const stalls: Array<{ pos: { x: number; z: number }; yaw: number; accent: string; label: string }> = [
      { pos: pt(14.8, 28.8), yaw: 0.35, accent: '#b4533c', label: 'Banca de Especiarias' },
      { pos: pt(16.2, 23.6), yaw: -1.15, accent: '#4d6b53', label: 'Tenda de Frutas e Ervas' },
      { pos: pt(2.0, -2.0), yaw: -1.35, accent: '#c27d38', label: 'Banca de Couros e Selas' },
      { pos: pt(1.8, -9.2), yaw: 0.45, accent: '#7c4352', label: 'Banca de Cerâmica' },
    ];
    for (let i = 0; i < stalls.length; i++) {
      const s = stalls[i];
      const sy = sampleVoxelSurfaceTop(world, s.pos.x, s.pos.z);
      const sid = allocId('market_stall');
      finalizeModularBlueprint(
        {
          id: sid,
          role: 'market_stall',
          label: s.label,
          districtId: 'dist_market',
          origin: 'initial',
          state: 'active',
          centerX: s.pos.x,
          centerY: sy,
          centerZ: s.pos.z,
          yaw: s.yaw,
          footprintRadius: 2.1,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${sid}_stall`,
              kind: 'market_stall_awning',
              materialTier: 'wood',
              x: s.pos.x,
              y: sy,
              z: s.pos.z,
              yaw: s.yaw,
              accentHex: s.accent,
              solidRadius: 1.35,
              solidHeight: 2.4,
            },
          ],
        },
        1.4,
      );
    }
    lanterns.push({
      id: `${settlement.id}_lamp_merc_pocket2`,
      kind: 'lantern_post',
      materialTier: 'metal',
      x: round2(pocketMercadoresPt.x + 4.4),
      y: sampleVoxelSurfaceTop(world, pocketMercadoresPt.x + 4.4, pocketMercadoresPt.z - 3.8),
      z: round2(pocketMercadoresPt.z - 3.8),
      yaw: 0,
      accentHex,
      solidRadius: 0.32,
      solidHeight: 2.9,
      hasWarmLight: true,
    });
  }

  // =========================================================================
  // 6. ÁREA ARTESANAL E DE SERVIÇOS — FERRARIA, CARPINTARIA & CELEIRO
  // =========================================================================

  // 6A. Ferraria de Pedralva (Arcade aberta 3.6m em pedra + fornalha acesa + bigornas e caixas)
  {
    const id = allocId('workshop');
    const p = pt(32, 12);
    const yaw = Math.PI * 0.42; // Open arched colonnade faces WNW onto craft_east lane
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[-HALF, 0], [HALF, 0]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'stone', '#7c4352');

    c.add('foundation_stone', -HALF, 0, 0, 0);
    c.add('foundation_stone', HALF, 0, 0, 0);
    c.add('colonnade_arch_tall', -HALF, F_H, -HALF, 0);
    c.add('colonnade_arch_tall', HALF, F_H, -HALF, 0);
    c.add('wall_tall_stone', -CELL, F_H, 0, Math.PI * 0.5);
    c.add('wall_tall_stone', CELL, F_H, 0, -Math.PI * 0.5);
    c.add('wall_tall_stone', -HALF, F_H, HALF, Math.PI);
    c.add('wall_tall_stone', HALF, F_H, HALF, Math.PI);
    c.add('hearth_fireplace', 0, F_H, HALF - 0.55, Math.PI);
    c.add('market_counter', -HALF, F_H, -0.4, 0, { tier: 'wood' });

    const rY = F_H + TH;
    c.add('wall_gable_wide', 0, rY, -HALF, 0);
    c.add('wall_gable_wide', 0, rY, HALF, Math.PI);
    c.add('roof_gable_wide', 0, rY, 0, 0, { accent: '#7c4352' });
    c.add('chimney', 0, rY + 0.5, HALF - 0.2, 0);

    finalizeModularBlueprint({
      id,
      role: 'workshop',
      label: 'Ferraria de Pedralva',
      districtId: 'dist_craft',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.9,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_forge_hearth`,
          kind: 'smithy_forge',
          materialTier: 'stone',
          x: round2(p.x - 1.2),
          y: sampleVoxelSurfaceTop(world, p.x - 1.2, p.z + 4.4),
          z: round2(p.z + 4.4),
          yaw: -0.45,
          accentHex: '#7c4352',
          solidRadius: 1.55,
          solidHeight: 2.3,
          hasWarmLight: true,
        },
        {
          id: `${id}_crates`,
          kind: 'storage_crates',
          materialTier: 'wood',
          x: round2(p.x + 1.4),
          y: sampleVoxelSurfaceTop(world, p.x + 1.4, p.z - 4.4),
          z: round2(p.z - 4.4),
          yaw: 0.2,
          accentHex: '#9c6b3b',
          solidRadius: 1.1,
          solidHeight: 1.4,
        },
      ],
    });
  }

  // 6B. Oficina de Cantaria & Carpintaria (perto do Postigo Leste)
  {
    const id = allocId('workshop');
    const p = pt(34, -18);
    const yaw = Math.PI;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, 0]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', '#9c6b3b');
    c.add('foundation', 0, 0, 0, 0);
    c.add('arch', 0, F_H, -HALF, 0, { tier: 'stone' });
    c.add('wall_timber_tudor', -HALF, F_H, 0, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, F_H, 0, -Math.PI * 0.5);
    c.add('wall_stone', 0, F_H, HALF, Math.PI, { tier: 'stone' });
    c.add('market_counter', 0, F_H, 0.2, 0);
    c.add('roof_gable', 0, F_H + H, 0, 0, { accent: '#9c6b3b' });
    c.add('wall_gable', 0, F_H + H, -HALF, 0);
    c.add('wall_gable', 0, F_H + H, HALF, Math.PI);

    finalizeModularBlueprint({
      id,
      role: 'workshop',
      label: 'Oficina de Cantaria e Madeira',
      districtId: 'dist_craft',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.0,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_crates`,
          kind: 'storage_crates',
          materialTier: 'wood',
          x: round2(p.x - 2.6),
          y: sampleVoxelSurfaceTop(world, p.x - 2.6, p.z + 1.8),
          z: round2(p.z + 1.8),
          yaw: 0.4,
          accentHex: '#9c6b3b',
          solidRadius: 1.15,
          solidHeight: 1.4,
        },
      ],
    });
  }

  // 6C. Celeiro & Armazém do Burgo (`foundation_elevated` contra umidade + escada + portão duplo)
  {
    const id = allocId('granary');
    const p = pt(24, -24);
    const yaw = 0.25;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', '#4d6b53');
    c.add('foundation_elevated', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_elevated', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, F_H, -CELL - 0.75, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 1.5, 0, { tier: 'stone' });

    c.add('doorframe_double', 0, EF_H, -CELL, 0, { tier: 'stone' });
    c.add('door_double', 0, EF_H, -CELL, 0, { isOpen: false });
    c.add('wall_timber_tudor', -HALF, EF_H, -HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', -HALF, EF_H, HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, EF_H, -HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, EF_H, HALF, -Math.PI * 0.5);
    c.add('wall_stone', 0, EF_H, CELL, Math.PI, { tier: 'stone' });

    const rY = EF_H + H;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { accent: '#4d6b53' });
    c.add('roof_gable', 0, rY, HALF, 0, { accent: '#4d6b53' });
    c.add('roof_ridge', 0, rY + R_H, -HALF, Math.PI * 0.5);
    c.add('roof_ridge', 0, rY + R_H, HALF, Math.PI * 0.5);

    finalizeModularBlueprint({
      id,
      role: 'granary',
      label: 'Celeiro e Armazém do Burgo',
      districtId: 'dist_craft',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.8,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // =========================================================================
  // 7. ÁREA RESIDENCIAL — >= 6 MORADIAS INDEPENDENTES + ARRABALDE EXTERIOR
  // =========================================================================

  // Casa 1 (Núcleo Antigo): Sobrado Estreito da Ladeira (1x2m, balanço em enxaimel)
  {
    const id = allocId('dwelling');
    const p = pt(-22, 12);
    const yaw = -Math.PI * 0.5 + 0.15;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(2); // #8c4a32 Barro queimado
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });

    c.add('doorframe', 0, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door_ornate', 0, F_H, -CELL, 0, { isOpen: false });
    c.add('wall_stone', -HALF, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', -HALF, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_wall', HALF, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('window_arched', HALF, F_H + 0.9, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', 0, F_H, CELL, Math.PI, { tier: 'stone' });
    c.add('stair_grand', 0, F_H, HALF, Math.PI, { tier: 'stone' });

    c.add('floor', 0, F_H + H, -HALF, 0);
    const y2 = F_H + H + FL_H;
    c.add('gallery_overhang', 0, F_H + H, -CELL - 0.65, 0);
    c.add('window_wall', 0, y2, -CELL, 0);
    c.add('window_shuttered', 0, y2 + 0.9, -CELL, 0);
    c.add('wall_timber_tudor', -HALF, y2, -HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', -HALF, y2, HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, y2, -HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, y2, HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', 0, y2, CELL, Math.PI);

    const rY = y2 + H;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { accent });
    c.add('roof_gable', 0, rY, HALF, 0, { accent });
    c.add('chimney', HALF - 0.3, rY + 0.2, HALF, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Sobrado Estreito da Ladeira',
      districtId: 'dist_old_core',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 2 (Residencial SW): Solar em L dos Alvarenga (composição em L, sacada em pedra e telhado misto)
  {
    const id = allocId('dwelling');
    const p = pt(-12, 36);
    const yaw = -Math.PI * 0.5;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [
      [-HALF, -HALF],
      [HALF, -HALF],
      [-HALF, HALF],
    ]);
    const accent = pickRoofHex(0); // #b4533c Terracota
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    // L footprint: (-HALF, -HALF), (HALF, -HALF), (-HALF, HALF)
    c.add('foundation_stone', -HALF, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', HALF, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', -HALF, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', HALF, 0, -CELL - 0.75, 0, { tier: 'stone' });

    // Front wing (`-Z` facing) & L projection (`-X` wing extending to `+HALF`)
    c.add('doorframe', HALF, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door', HALF, F_H, -CELL, 0, { isOpen: false });
    c.add('window_wall_wide', -HALF, F_H, -CELL, 0, { tier: 'stone' });
    c.add('window_large', -HALF, F_H + 0.85, -CELL, 0);
    c.add('wall_stone', -CELL, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_wall', -CELL, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_shuttered', -CELL, F_H + 0.9, HALF, Math.PI * 0.5);
    c.add('wall_stone', CELL, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, 0, Math.PI, { tier: 'stone' });
    c.add('wall_stone', 0, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', -HALF, F_H, CELL, Math.PI, { tier: 'stone' });

    c.add('floor', -HALF, F_H + H, -HALF, 0);
    c.add('floor', HALF, F_H + H, -HALF, 0);
    c.add('floor', -HALF, F_H + H, HALF, 0);
    const y2 = F_H + H + FL_H;

    c.add('balcony_stone', -HALF, F_H + H, -CELL - 0.75, 0, { tier: 'stone' });
    c.add('window_wall', -HALF, y2, -CELL, 0);
    c.add('window_shuttered', -HALF, y2 + 0.9, -CELL, 0);
    c.add('window_wall', HALF, y2, -CELL, 0);
    c.add('window_shuttered', HALF, y2 + 0.9, -CELL, 0);
    c.add('wall_plaster', -CELL, y2, -HALF, Math.PI * 0.5);
    c.add('wall_plaster', -CELL, y2, HALF, Math.PI * 0.5);
    c.add('wall_plaster', CELL, y2, -HALF, -Math.PI * 0.5);
    c.add('wall_plaster', HALF, y2, 0, Math.PI);
    c.add('wall_plaster', 0, y2, HALF, -Math.PI * 0.5);
    c.add('wall_plaster', -HALF, y2, CELL, Math.PI);

    const rY = y2 + H;
    c.add('roof_hip_inner', -HALF, rY, -HALF, Math.PI * 0.5, { accent });
    c.add('roof_gable', HALF, rY, -HALF, Math.PI * 0.5, { accent });
    c.add('wall_gable', CELL, rY, -HALF, -Math.PI * 0.5);
    c.add('roof_gable', -HALF, rY, HALF, 0, { accent });
    c.add('wall_gable', -HALF, rY, CELL, Math.PI);
    c.add('chimney', -HALF - 0.5, rY + 0.2, 0, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Solar dos Alvarenga',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 4.5,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 3 (Residencial SW Muralha): Casa da Muralha Sul (térrea em pedra e enxaimel com lareira)
  {
    const id = allocId('dwelling');
    const p = pt(-22, 46);
    const yaw = Math.PI + 0.2;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, 0]]);
    const accent = pickRoofHex(4); // #7c4352 Vinho
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    c.add('foundation', 0, 0, 0, 0);
    c.add('stair_stone', 0, 0, -HALF - 0.75, 0, { tier: 'stone' });
    c.add('doorframe', 0, F_H, -HALF, 0);
    c.add('door', 0, F_H, -HALF, 0, { isOpen: false });
    c.add('window_wall', -HALF, F_H, 0, Math.PI * 0.5);
    c.add('window_arched', -HALF, F_H + 0.9, 0, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, F_H, 0, -Math.PI * 0.5);
    c.add('wall_stone', 0, F_H, HALF, Math.PI, { tier: 'stone' });
    c.add('hearth_fireplace', 0, F_H, HALF - 0.55, Math.PI, { tier: 'stone' });

    c.add('wall_gable', 0, F_H + H, -HALF, 0);
    c.add('wall_gable', 0, F_H + H, HALF, Math.PI);
    c.add('roof_gable', 0, F_H + H, 0, 0, { accent });
    c.add('chimney', 0, F_H + H + 0.4, HALF - 0.4, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Casa da Muralha Sul',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 2.8,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 4 (Residencial SE): Pátio dos Oleiros (pórtico frontal em arco + cobertura piramidal)
  {
    const id = allocId('dwelling');
    const p = pt(25, 36);
    const yaw = Math.PI * 0.5 + 0.12;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(3); // #4d6b53 Cobre musgo
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });

    // Front open colonnade porch bay (`-HALF`), enclosed artisan house (`+HALF`)
    c.add('arch', 0, F_H, -CELL, 0, { tier: 'stone' });
    c.add('arch', -HALF, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('arch', HALF, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('doorframe', 0, F_H, 0, 0);
    c.add('door', 0, F_H, 0, 0, { isOpen: false });
    c.add('window_wall_wide', -HALF, F_H, HALF, Math.PI * 0.5);
    c.add('window_large', -HALF, F_H + 0.85, HALF, Math.PI * 0.5);
    c.add('wall_plaster', HALF, F_H, HALF, -Math.PI * 0.5);
    c.add('wall_plaster', 0, F_H, CELL, Math.PI);

    c.add('roof_pyramid', 0, F_H + H, -HALF, 0, { accent });
    c.add('roof_gable', 0, F_H + H, HALF, 0, { accent });
    c.add('wall_gable', 0, F_H + H, 0, 0);
    c.add('wall_gable', 0, F_H + H, CELL, Math.PI);
    c.add('chimney', HALF - 0.4, F_H + H + 0.3, HALF, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Pátio dos Oleiros',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 5 (Terraço Norte): Casa do Mercador de Lã (6m x 6m 2 pisos com águas-furtadas e varanda)
  {
    const id = allocId('dwelling');
    const p = pt(-5, -32);
    const yaw = -Math.PI * 0.5;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [
      [-HALF, -HALF],
      [HALF, -HALF],
      [-HALF, HALF],
      [HALF, HALF],
    ]);
    const accent = pickRoofHex(5); // #9c6b3b Cedro dourado
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    for (const lx of [-HALF, HALF]) {
      for (const lz of [-HALF, HALF]) {
        c.add('foundation_stone', lx, 0, lz, 0, { tier: 'stone' });
      }
    }
    c.add('stair_stone', -HALF, 0, -CELL - 0.75, 0, { tier: 'stone' });
    c.add('doorframe', -HALF, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door_ornate', -HALF, F_H, -CELL, 0, { isOpen: false });
    c.add('window_wall_wide', HALF, F_H, -CELL, 0, { tier: 'stone' });
    c.add('window_large', HALF, F_H + 0.85, -CELL, 0);
    for (const lz of [-HALF, HALF]) {
      c.add('wall_stone', -CELL, F_H, lz, Math.PI * 0.5, { tier: 'stone' });
      c.add('wall_stone', CELL, F_H, lz, -Math.PI * 0.5, { tier: 'stone' });
    }
    c.add('wall_stone', -HALF, F_H, CELL, Math.PI, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, CELL, Math.PI, { tier: 'stone' });

    for (const lx of [-HALF, HALF]) {
      for (const lz of [-HALF, HALF]) {
        c.add('floor', lx, F_H + H, lz, 0);
      }
    }
    const y2 = F_H + H + FL_H;
    c.add('balcony', HALF, F_H + H, -CELL - 0.75, 0);
    c.add('window_wall_tall', -HALF, y2, -CELL, 0);
    c.add('window_shuttered', -HALF, y2 + 1.05, -CELL, 0);
    c.add('window_wall_tall', HALF, y2, -CELL, 0);
    c.add('window_shuttered', HALF, y2 + 1.05, -CELL, 0);
    for (const lz of [-HALF, HALF]) {
      c.add('wall_tall_plaster', -CELL, y2, lz, Math.PI * 0.5);
      c.add('wall_tall_plaster', CELL, y2, lz, -Math.PI * 0.5);
    }
    c.add('wall_tall_plaster', -HALF, y2, CELL, Math.PI);
    c.add('wall_tall_plaster', HALF, y2, CELL, Math.PI);

    const rY = y2 + TH;
    c.add('wall_gable_wide', 0, rY, -CELL, 0);
    c.add('wall_gable_wide', 0, rY, CELL, Math.PI);
    c.add('roof_gable_wide', 0, rY, -HALF, 0, { accent });
    c.add('roof_gable_wide', 0, rY, HALF, 0, { accent });
    c.add('roof_ridge', 0, rY + WR_H, -HALF, Math.PI * 0.5);
    c.add('roof_ridge', 0, rY + WR_H, HALF, Math.PI * 0.5);
    c.add('roof_dormer', -HALF - 0.15, rY + 0.5, 0, Math.PI * 0.5);
    c.add('chimney', HALF, rY + 0.5, HALF, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Casa do Mercador de Lã',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 4.8,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 6 (Encosta NE junto ao mar): Morada do Miradouro Norte
  {
    const id = allocId('dwelling');
    const p = pt(18, -32);
    const yaw = Math.PI * 0.5;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, 0]]);
    const accent = pickRoofHex(1); // #475c7a Ardósia azulada
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    c.add('foundation_stone', 0, 0, 0, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -HALF - 0.75, 0, { tier: 'stone' });
    c.add('doorframe', 0, F_H, -HALF, 0);
    c.add('door', 0, F_H, -HALF, 0, { isOpen: false });
    c.add('window_wall_wide', -HALF, F_H, 0, Math.PI * 0.5);
    c.add('window_large', -HALF, F_H + 0.85, 0, Math.PI * 0.5);
    c.add('wall_plaster', HALF, F_H, 0, -Math.PI * 0.5);
    c.add('wall_plaster', 0, F_H, HALF, Math.PI);
    c.add('hearth_fireplace', 0, F_H, HALF - 0.55, Math.PI, { tier: 'stone' });

    c.add('wall_gable', 0, F_H + H, -HALF, 0);
    c.add('wall_gable', 0, F_H + H, HALF, Math.PI);
    c.add('roof_gable', 0, F_H + H, 0, 0, { accent });
    c.add('chimney', 0, F_H + H + 0.3, HALF - 0.3, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Morada do Miradouro Norte',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 2.8,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 7 (Arrabalde Exterior — fora da Porta Sul ao lado da Estrada Real de Chegada!)
  {
    const id = allocId('dwelling');
    const p = pt(20, 86);
    const yaw = Math.PI * 0.5 + 0.25;
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(6); // #c27d38 Ocre ensolarado
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);
    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });
    c.add('doorframe', 0, F_H, -CELL, 0);
    c.add('door_ornate', 0, F_H, -CELL, 0, { isOpen: false });
    c.add('shop_awning', 0, F_H + 1.55, -CELL - 0.28, 0, { accent: '#c27d38' });
    c.add('window_wall', -HALF, F_H, -HALF, Math.PI * 0.5);
    c.add('window_shuttered', -HALF, F_H + 0.9, -HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', -HALF, F_H, HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, F_H, -HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, F_H, HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', 0, F_H, CELL, Math.PI);

    c.add('wall_gable', 0, F_H + H, -CELL, 0);
    c.add('wall_gable', 0, F_H + H, CELL, Math.PI);
    c.add('roof_gable', 0, F_H + H, -HALF, 0, { accent });
    c.add('roof_gable', 0, F_H + H, HALF, 0, { accent });
    c.add('chimney', HALF - 0.4, F_H + H + 0.3, HALF - 0.4, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Pouso do Arrabalde Sul',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_lamp`,
          kind: 'lantern_post',
          materialTier: 'metal',
          x: round2(p.x - 3.6),
          y: sampleVoxelSurfaceTop(world, p.x - 3.6, p.z - 2.0),
          z: round2(p.z - 2.0),
          yaw: 0,
          accentHex,
          solidRadius: 0.3,
          solidHeight: 2.8,
          hasWarmLight: true,
        },
      ],
    });
  }

  // Casa 8 (Núcleo Antigo junto à Capela): Casa da Escadaria da Capela (3m x 6m 2 pisos em pedra + reboco e galeria)
  {
    const id = allocId('dwelling');
    const p = pt(-18, -3);
    const yaw = round2(Math.PI * 0.5 - 0.25); // Front (-Z) faces WSW toward Old Core lane & Capela
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(3); // #4d6b53 Cobre musgo
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);

    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });

    c.add('doorframe', 0, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door_ornate', 0, F_H, -CELL, 0, { isOpen: false });
    c.add('window_wall', -HALF, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_arched', -HALF, F_H + 0.9, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', -HALF, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', 0, F_H, CELL, Math.PI, { tier: 'stone' });

    c.add('floor', 0, F_H + H, -HALF, 0);
    c.add('floor', 0, F_H + H, HALF, 0);
    const y2 = F_H + H + FL_H;
    c.add('gallery_overhang', 0, F_H + H, -CELL - 0.65, 0);
    c.add('window_wall', 0, y2, -CELL, 0);
    c.add('window_shuttered', 0, y2 + 0.9, -CELL, 0);
    c.add('wall_plaster', -HALF, y2, -HALF, Math.PI * 0.5);
    c.add('wall_plaster', -HALF, y2, HALF, Math.PI * 0.5);
    c.add('wall_plaster', HALF, y2, -HALF, -Math.PI * 0.5);
    c.add('wall_plaster', HALF, y2, HALF, -Math.PI * 0.5);
    c.add('wall_plaster', 0, y2, CELL, Math.PI);

    const rY = y2 + H;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { accent });
    c.add('roof_gable', 0, rY, HALF, 0, { accent });
    c.add('chimney', -HALF + 0.35, rY + 0.25, HALF, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Casa da Escadaria da Capela',
      districtId: 'dist_old_core',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 9 (Pátio Interno SW): Casa das Vigas Enxaimel (3m x 6m sobrado alto em enxaimel e balcão de pedra)
  {
    const id = allocId('dwelling');
    const p = pt(-9, 22);
    const yaw = round2(Math.PI * 0.5 + 0.12); // Front (-Z) faces WNW onto inner_sw_alley
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(1); // #475c7a Ardósia azulada
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);

    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });

    c.add('doorframe', 0, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door', 0, F_H, -CELL, 0, { isOpen: false });
    c.add('window_wall_wide', -HALF, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_large', -HALF, F_H + 0.85, -HALF, Math.PI * 0.5);
    c.add('wall_stone', -HALF, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', 0, F_H, CELL, Math.PI, { tier: 'stone' });

    c.add('floor', 0, F_H + H, -HALF, 0);
    c.add('floor', 0, F_H + H, HALF, 0);
    const y2 = F_H + H + FL_H;
    c.add('balcony_stone', 0, F_H + H, -CELL - 0.75, 0, { tier: 'stone' });
    c.add('window_wall_tall', 0, y2, -CELL, 0);
    c.add('window_shuttered', 0, y2 + 1.05, -CELL, 0);
    c.add('wall_tall_timber', -HALF, y2, -HALF, Math.PI * 0.5);
    c.add('wall_tall_timber', -HALF, y2, HALF, Math.PI * 0.5);
    c.add('wall_tall_timber', HALF, y2, -HALF, -Math.PI * 0.5);
    c.add('wall_tall_timber', HALF, y2, HALF, -Math.PI * 0.5);
    c.add('wall_tall_timber', 0, y2, CELL, Math.PI);

    const rY = y2 + TH;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { accent });
    c.add('roof_gable', 0, rY, HALF, 0, { accent });
    c.add('roof_ridge', 0, rY + R_H, -HALF, Math.PI * 0.5);
    c.add('roof_ridge', 0, rY + R_H, HALF, Math.PI * 0.5);
    c.add('roof_dormer', -HALF - 0.1, rY + 0.35, -HALF, Math.PI * 0.5);
    c.add('chimney', HALF - 0.35, rY + 0.3, HALF - 0.35, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Casa das Vigas Enxaimel',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 10 (Setor Residencial SE): Morada do Alpendre Sul (6m x 3m com pórtico lateral em arco e cobertura mista)
  {
    const id = allocId('dwelling');
    const p = pt(12, 39);
    const yaw = 0.14; // Front (-Z) faces North directly onto res_se_lane
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[-HALF, 0], [HALF, 0]]);
    const accent = pickRoofHex(5); // #9c6b3b Cedro dourado
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);

    c.add('foundation_stone', -HALF, 0, 0, 0, { tier: 'stone' });
    c.add('foundation_stone', HALF, 0, 0, 0, { tier: 'stone' });
    c.add('stair_stone', HALF, 0, -HALF - 0.75, 0, { tier: 'stone' });

    // Left open vaulted veranda (-HALF), right enclosed plaster+stone residence (+HALF)
    c.add('arch', -HALF, F_H, -HALF, 0, { tier: 'stone' });
    c.add('arch', -CELL, F_H, 0, Math.PI * 0.5, { tier: 'stone' });
    c.add('arch', -HALF, F_H, HALF, Math.PI, { tier: 'stone' });
    c.add('doorframe', 0, F_H, 0, Math.PI * 0.5, { tier: 'stone' });
    c.add('door', 0, F_H, 0, Math.PI * 0.5, { isOpen: false });
    c.add('window_wall_wide', HALF, F_H, -HALF, 0);
    c.add('window_large', HALF, F_H + 0.85, -HALF, 0);
    c.add('wall_plaster', CELL, F_H, 0, -Math.PI * 0.5);
    c.add('wall_stone', HALF, F_H, HALF, Math.PI, { tier: 'stone' });
    c.add('hearth_fireplace', HALF, F_H, HALF - 0.55, Math.PI, { tier: 'stone' });

    const rY = F_H + H;
    c.add('roof_pyramid', -HALF, rY, 0, 0, { accent });
    c.add('roof_gable', HALF, rY, 0, 0, { accent });
    c.add('wall_gable', HALF, rY, -HALF, 0);
    c.add('wall_gable', HALF, rY, HALF, Math.PI);
    c.add('chimney', HALF + 0.3, rY + 0.3, HALF - 0.3, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Morada do Alpendre Sul',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.9,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 11 (Terraço Norte-Centro): Sobrado do Pátio dos Mercadores (3m x 6m pedra e reboco, toldo comercial + águas-furtadas)
  {
    const id = allocId('dwelling');
    const p = pt(2, -20);
    const yaw = round2(-Math.PI * 0.5 + 0.15); // Front (-Z) faces East toward merc_spine
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[0, -HALF], [0, HALF]]);
    const accent = pickRoofHex(4); // #7c4352 Vinho antigo
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);

    c.add('foundation_stone', 0, 0, -HALF, 0, { tier: 'stone' });
    c.add('foundation_stone', 0, 0, HALF, 0, { tier: 'stone' });
    c.add('stair_stone', 0, 0, -CELL - 0.75, 0, { tier: 'stone' });

    c.add('doorframe', 0, F_H, -CELL, 0, { tier: 'stone' });
    c.add('door_ornate', 0, F_H, -CELL, 0, { isOpen: false });
    c.add('shop_awning', 0, F_H + 1.55, -CELL - 0.28, 0, { accent });
    c.add('wall_stone', -HALF, F_H, -HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', -HALF, F_H, HALF, Math.PI * 0.5, { tier: 'stone' });
    c.add('window_wall', HALF, F_H, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('window_arched', HALF, F_H + 0.9, -HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', HALF, F_H, HALF, -Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_stone', 0, F_H, CELL, Math.PI, { tier: 'stone' });

    c.add('floor', 0, F_H + H, -HALF, 0);
    c.add('floor', 0, F_H + H, HALF, 0);
    const y2 = F_H + H + FL_H;
    c.add('gallery_overhang', 0, F_H + H, -CELL - 0.65, 0);
    c.add('window_wall', 0, y2, -CELL, 0);
    c.add('window_shuttered', 0, y2 + 0.9, -CELL, 0);
    c.add('wall_timber_tudor', -HALF, y2, -HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', -HALF, y2, HALF, Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, y2, -HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', HALF, y2, HALF, -Math.PI * 0.5);
    c.add('wall_timber_tudor', 0, y2, CELL, Math.PI);

    const rY = y2 + H;
    c.add('wall_gable', 0, rY, -CELL, 0);
    c.add('wall_gable', 0, rY, CELL, Math.PI);
    c.add('roof_gable', 0, rY, -HALF, 0, { accent });
    c.add('roof_gable', 0, rY, HALF, 0, { accent });
    c.add('roof_dormer', HALF + 0.1, rY + 0.35, -HALF, -Math.PI * 0.5);
    c.add('chimney', -HALF + 0.35, rY + 0.25, HALF - 0.3, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Sobrado do Pátio dos Mercadores',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.6,
      structuralPieces: c.pieces,
      architecturalProps: [],
    });
  }

  // Casa 12 (Arrabalde Exterior Poente): Casa da Tecelã do Arrabalde (6m x 3m oficina rural e moradia fora da Porta Sul)
  {
    const id = allocId('dwelling');
    const p = pt(-12, 80);
    const yaw = round2(-Math.PI * 0.5 - 0.18); // Front (-Z) faces East toward arrabalde_west_spur
    const baseY = resolvePlotFoundationBaseY(world, p.x, p.z, yaw, [[-HALF, 0], [HALF, 0]]);
    const accent = pickRoofHex(0); // #b4533c Terracota
    const c = new PieceCollector(settlement.id, id, p.x, baseY, p.z, yaw, 'wood', accent);

    c.add('foundation_stone', -HALF, 0, 0, 0, { tier: 'stone' });
    c.add('foundation_stone', HALF, 0, 0, 0, { tier: 'stone' });
    c.add('stair_stone', -HALF, 0, -HALF - 0.75, 0, { tier: 'stone' });

    c.add('doorframe', -HALF, F_H, -HALF, 0, { tier: 'stone' });
    c.add('door', -HALF, F_H, -HALF, 0, { isOpen: false });
    c.add('shop_awning', -HALF, F_H + 1.55, -HALF - 0.28, 0, { accent });
    c.add('window_wall_wide', HALF, F_H, -HALF, 0);
    c.add('window_large', HALF, F_H + 0.85, -HALF, 0);
    c.add('wall_stone', -CELL, F_H, 0, Math.PI * 0.5, { tier: 'stone' });
    c.add('wall_plaster', CELL, F_H, 0, -Math.PI * 0.5);
    c.add('wall_stone', -HALF, F_H, HALF, Math.PI, { tier: 'stone' });
    c.add('wall_plaster', HALF, F_H, HALF, Math.PI);
    c.add('hearth_fireplace', HALF, F_H, HALF - 0.55, Math.PI, { tier: 'stone' });

    const rY = F_H + H;
    c.add('wall_gable_wide', 0, rY, -HALF, 0);
    c.add('wall_gable_wide', 0, rY, HALF, Math.PI);
    c.add('roof_gable_wide', 0, rY, 0, 0, { accent });
    c.add('roof_ridge', 0, rY + WR_H, 0, Math.PI * 0.5);
    c.add('chimney', HALF - 0.25, rY + 0.45, HALF - 0.25, 0, { tier: 'stone' });

    finalizeModularBlueprint({
      id,
      role: 'dwelling',
      label: 'Casa da Tecelã do Arrabalde',
      districtId: 'dist_residential',
      origin: 'initial',
      state: 'active',
      centerX: p.x,
      centerY: baseY,
      centerZ: p.z,
      yaw,
      footprintRadius: 3.9,
      structuralPieces: c.pieces,
      architecturalProps: [
        {
          id: `${id}_lamp`,
          kind: 'lantern_post',
          materialTier: 'metal',
          x: round2(p.x + 3.2),
          y: sampleVoxelSurfaceTop(world, p.x + 3.2, p.z - 2.6),
          z: round2(p.z - 2.6),
          yaw: 0,
          accentHex,
          solidRadius: 0.3,
          solidHeight: 2.8,
          hasWarmLight: true,
        },
        {
          id: `${id}_crates`,
          kind: 'storage_crates',
          materialTier: 'wood',
          x: round2(p.x + 2.4),
          y: sampleVoxelSurfaceTop(world, p.x + 2.4, p.z + 2.9),
          z: round2(p.z + 2.9),
          yaw: 0.35,
          accentHex,
          solidRadius: 1.05,
          solidHeight: 1.35,
        },
      ],
    });
  }

  // Remove any street-traced lantern that lands too close to a building piece or market prop
  const filteredLanterns = lanterns.filter((lamp) => {
    for (let bi = 0; bi < buildings.length; bi++) {
      const bp = buildings[bi];
      for (let pi = 0; pi < bp.architecturalProps.length; pi++) {
        const prop = bp.architecturalProps[pi];
        if (prop.kind === 'lantern_post') continue;
        const minClear = (prop.solidRadius ?? 1.0) + 1.35;
        if (Math.hypot(lamp.x - prop.x, lamp.z - prop.z) < minClear) {
          return false;
        }
      }
      for (let si = 0; si < bp.structuralPieces.length; si++) {
        const sp = bp.structuralPieces[si];
        if (
          Math.abs(lamp.y - sp.position.y) < 3.0 &&
          Math.hypot(lamp.x - sp.position.x, lamp.z - sp.position.z) < 2.05
        ) {
          return false;
        }
      }
    }
    return true;
  });
  lanterns.length = 0;
  lanterns.push(...filteredLanterns);

  // Silence unused PRNG linter warning while keeping deterministic revision hook available
  void rng();

  const districts: SettlementDistrictAnchor[] = [
    {
      id: 'dist_defense',
      name: 'Porta Sul e Muralhas',
      x: southGatePt.x,
      y: southGateY,
      z: southGatePt.z,
      description: 'Barbacã fortificada, torres octogonais e muralha poligonal adaptada ao relevo.',
    },
    {
      id: 'dist_old_core',
      name: 'Núcleo Antigo da Encosta',
      x: pt(-30, 12).x,
      y: sampleVoxelSurfaceTop(world, pt(-30, 12).x, pt(-30, 12).z),
      z: pt(-30, 12).z,
      description: 'Torre arcaica, capela de rocha e sobrados estreitos comprimidos contra a colina.',
    },
    {
      id: 'dist_market',
      name: 'Eixo Mercantil',
      x: pocketBalancaPt.x,
      y: pocket1Y,
      z: pocketBalancaPt.z,
      description: 'Rua torta de comércio entre o Largo da Balança e o Pátio dos Mercadores.',
    },
    {
      id: 'dist_civic',
      name: 'Paço do Burgo',
      x: pt(-24, -22).x,
      y: sampleVoxelSurfaceTop(world, pt(-24, -22).x, pt(-24, -22).z),
      z: pt(-24, -22).z,
      description: 'Sede cívica elevada na crista oeste-central dominando o casario e o mar.',
    },
    {
      id: 'dist_craft',
      name: 'Setor Artesanal e Celeiro',
      x: pt(30, 6).x,
      y: sampleVoxelSurfaceTop(world, pt(30, 6).x, pt(30, 6).z),
      z: pt(30, 6).z,
      description: 'Ferraria, cantaria e celeiro elevado próximos ao Postigo Leste de expansão.',
    },
    {
      id: 'dist_residential',
      name: 'Bairros Residenciais e Arrabalde',
      x: pt(-10, 38).x,
      y: sampleVoxelSurfaceTop(world, pt(-10, 38).x, pt(-10, 38).z),
      z: pt(-10, 38).z,
      description: 'Conjunto diverso de solares, pátios e casas de arrabalde fora dos muros.',
    },
  ];

  return {
    version: 9,
    revision,
    materialTier: tier,
    accentHex,
    plazaX: anchorX,
    plazaY: centerY,
    plazaZ: anchorZ,
    plazaRadius: 9.5,
    footprintRadius: 112,
    districts,
    buildings,
    roads,
    lanterns,
    walkableSurfaces,
    vegetationExclusions,
  };
}
