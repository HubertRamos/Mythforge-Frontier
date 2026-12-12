import { BUILDING_PIECES } from '../building/buildingCatalog';
import { BuildingCategory, BuildingInstance, BuildingPieceId } from '../building/buildingTypes';
import { Vec3 } from '../core/types';
import { WorldGeographicModel } from '../world/worldData';
import { estimateEnclosedRoomCount } from './architecturalRecorder';
import {
  ArchitecturalCategoryTag,
  BlueprintPieceEntry,
  BlueprintStructuralMetrics,
  BlueprintUrbanContext,
  FreeBuildPavingData,
  LearnedArchitecturalBlueprint,
} from './freeBuildTypes';

const ENTRANCE_IDS = new Set<string>([
  'door',
  'door_ornate',
  'door_double',
  'door_iron_fortified',
  'door_tall',
  'doorframe',
  'doorframe_double',
  'doorframe_tall',
  'gate_double_grand',
  'gate_portcullis',
  'gate_portcullis_grand',
  'gatehouse_arch_wide',
]);

const WINDOW_IDS = new Set<string>([
  'window_small',
  'window_large',
  'window_arched',
  'window_shuttered',
  'window_tall_mullioned',
  'window_lancet',
  'window_rose',
  'window_rose_grand',
  'window_wall',
  'window_wall_wide',
  'window_wall_tall',
  'wall_arch_window',
  'wall_hall_lancet',
]);

const STAIR_IDS = new Set<string>([
  'stair',
  'stair_stone',
  'stair_grand',
  'stair_spiral',
  'stair_tall_hall',
  'stair_ceremonial_wide',
  'stair_spiral_tall',
  'ladder_wood',
  'ramp_stone',
]);

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function normalizeAngleRad(a: number): number {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  if (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function distancePointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { dist: number; segYaw: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq)) : 0;
  const projX = ax + dx * t;
  const projZ = az + dz * t;
  return {
    dist: Math.hypot(px - projX, pz - projZ),
    segYaw: Math.atan2(dx, dz),
  };
}

export function inferArchitecturalCategory(pieces: readonly BuildingInstance[]): ArchitecturalCategoryTag {
  const counts = new Map<string, number>();
  for (const p of pieces) {
    counts.set(p.pieceId, (counts.get(p.pieceId) ?? 0) + 1);
  }
  if (
    (counts.get('wall_battlement') ?? 0) +
      (counts.get('wall_fortress_tall') ?? 0) +
      (counts.get('foundation_bastion') ?? 0) +
      (counts.get('gate_portcullis') ?? 0) +
      (counts.get('gate_portcullis_grand') ?? 0) >=
    2
  ) {
    return 'fortificacao';
  }
  if ((counts.get('bridge_span') ?? 0) >= 1) {
    return 'ponte_infra';
  }
  if (
    (counts.get('market_stall') ?? 0) +
      (counts.get('market_counter') ?? 0) +
      (counts.get('shop_awning') ?? 0) +
      (counts.get('awning_wide') ?? 0) +
      (counts.get('wall_storefront_wide') ?? 0) >=
    1
  ) {
    return 'comercio';
  }
  if (
    (counts.get('window_rose') ?? 0) +
      (counts.get('window_rose_grand') ?? 0) +
      (counts.get('arch_pointed_gothic') ?? 0) >=
    2
  ) {
    return 'templo';
  }
  if ((counts.get('hearth_fireplace') ?? 0) >= 1 && pieces.length >= 16) {
    return 'taverna';
  }
  if ((counts.get('pillar_monumental') ?? 0) >= 2 || (counts.get('column_marble') ?? 0) >= 3) {
    return 'civico';
  }
  return 'residencia';
}

export function computeClusterSpatialContext(
  pieces: readonly BuildingInstance[],
  allStructures: readonly BuildingInstance[],
  paving: FreeBuildPavingData,
  world: Pick<WorldGeographicModel, 'getElevationAt'>,
): BlueprintUrbanContext {
  const xs = pieces.map((p) => p.position.x);
  const ys = pieces.map((p) => p.position.y);
  const zs = pieces.map((p) => p.position.z);
  const cx = (Math.min(...xs) + Math.max(...xs)) * 0.5;
  const cz = (Math.min(...zs) + Math.max(...zs)) * 0.5;
  const baseElevation = round3(Math.min(...ys));

  // Estimate terrain slope beneath footprint
  const sampleSpan = Math.max(3, (Math.max(...xs) - Math.min(...xs)) * 0.5);
  const e0 = world.getElevationAt(cx, cz);
  const ex = world.getElevationAt(cx + sampleSpan, cz);
  const ez = world.getElevationAt(cx, cz + sampleSpan);
  const maxRise = Math.max(Math.abs(ex - e0), Math.abs(ez - e0));
  const terrainSlopeDeg = round3((Math.atan2(maxRise, sampleSpan) * 180) / Math.PI);

  // Nearest street & frontage alignment
  let nearestStreetId: string | null = null;
  let nearestStreetName: string | null = null;
  let nearestStreetHierarchy: BlueprintUrbanContext['nearestStreetHierarchy'] = null;
  let nearestStreetDist = Infinity;
  let nearestStreetSegYaw = 0;
  let nearestStreetHalfWidth = 0;

  for (const st of paving.streets) {
    for (let i = 0; i < st.points.length - 1; i++) {
      const res = distancePointToSegment(
        cx,
        cz,
        st.points[i].x,
        st.points[i].z,
        st.points[i + 1].x,
        st.points[i + 1].z,
      );
      if (res.dist < nearestStreetDist) {
        nearestStreetDist = res.dist;
        nearestStreetId = st.id;
        nearestStreetName = st.name;
        nearestStreetHierarchy = st.hierarchy;
        nearestStreetSegYaw = res.segYaw;
        nearestStreetHalfWidth = st.width * 0.5;
      }
    }
  }

  // Facade orientation from entrance pieces if present
  let facadeAlignmentDeg: number | null = null;
  const entrance = pieces.find((p) => ENTRANCE_IDS.has(p.pieceId));
  if (entrance && nearestStreetId) {
    const diff = Math.abs(normalizeAngleRad(entrance.yaw - nearestStreetSegYaw));
    const orthoDiff = Math.min(diff, Math.abs(diff - Math.PI * 0.5), Math.abs(diff - Math.PI));
    facadeAlignmentDeg = round3((orthoDiff * 180) / Math.PI);
  }

  const nearbyPlazaCount = paving.plazas.filter(
    (pl) => Math.hypot(pl.centerX - cx, pl.centerZ - cz) <= pl.radius + 26,
  ).length;

  const selectedIds = new Set(pieces.map((p) => p.id));
  const externalPieces = allStructures.filter((p) => !selectedIds.has(p.id));
  const externalGroups = groupConnectedStructures(externalPieces);

  let nearbyBuildingCount = 0;
  let nearestNeighborDist = Infinity;
  const radiusFootprint = Math.hypot(
    (Math.max(...xs) - Math.min(...xs)) * 0.5,
    (Math.max(...zs) - Math.min(...zs)) * 0.5,
  );

  for (const grp of externalGroups) {
    const gx = grp.reduce((s, p) => s + p.position.x, 0) / grp.length;
    const gz = grp.reduce((s, p) => s + p.position.z, 0) / grp.length;
    const dist = Math.max(0, Math.hypot(gx - cx, gz - cz) - radiusFootprint);
    if (dist <= 35) {
      nearbyBuildingCount++;
    }
    if (dist < nearestNeighborDist) {
      nearestNeighborDist = dist;
    }
  }

  const setback =
    Number.isFinite(nearestStreetDist)
      ? round3(Math.max(0, nearestStreetDist - nearestStreetHalfWidth - radiusFootprint * 0.6))
      : null;

  return {
    baseElevation,
    terrainSlopeDeg,
    nearestStreetId,
    nearestStreetName,
    nearestStreetHierarchy,
    distanceToNearestStreet: Number.isFinite(nearestStreetDist) ? round3(nearestStreetDist) : null,
    streetSetbackMeters: setback,
    facadeAlignmentDeg,
    nearbyPlazaCount,
    nearbyBuildingCount,
    nearestNeighborDistance: Number.isFinite(nearestNeighborDist)
      ? round3(nearestNeighborDist)
      : null,
  };
}

/**
 * Groups an arbitrary list of BuildingInstance pieces into spatially/topologically connected structures.
 */
export function groupConnectedStructures(pieces: readonly BuildingInstance[]): BuildingInstance[][] {
  const byId = new Map<string, BuildingInstance>();
  for (const p of pieces) byId.set(p.id, p);

  const visited = new Set<string>();
  const groups: BuildingInstance[][] = [];

  for (const seed of pieces) {
    if (visited.has(seed.id)) continue;
    const queue: BuildingInstance[] = [seed];
    visited.add(seed.id);
    const grp: BuildingInstance[] = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      grp.push(cur);
      for (const cid of cur.connections) {
        if (!visited.has(cid)) {
          const next = byId.get(cid);
          if (next) {
            visited.add(cid);
            queue.push(next);
          }
        }
      }
      for (const other of pieces) {
        if (visited.has(other.id)) continue;
        const dist = Math.hypot(
          other.position.x - cur.position.x,
          other.position.y - cur.position.y,
          other.position.z - cur.position.z,
        );
        if (dist <= 3.35) {
          visited.add(other.id);
          queue.push(other);
        }
      }
    }
    groups.push(grp);
  }

  return groups;
}

/**
 * Extracts a portable, coordinate-independent Architectural Blueprint from a set of selected pieces.
 */
export function extractArchitecturalBlueprint(input: {
  id: string;
  name: string;
  category?: ArchitecturalCategoryTag;
  functionLabel?: string;
  notes?: string;
  pieces: readonly BuildingInstance[];
  allStructures: readonly BuildingInstance[];
  paving: FreeBuildPavingData;
  world: Pick<WorldGeographicModel, 'getElevationAt'>;
  sourceSeed: string;
}): LearnedArchitecturalBlueprint {
  const { pieces } = input;
  if (pieces.length === 0) {
    throw new Error('Cannot extract blueprint from empty piece selection.');
  }

  const xs = pieces.map((p) => p.position.x);
  const ys = pieces.map((p) => p.position.y);
  const zs = pieces.map((p) => p.position.z);

  const centerX = round3((Math.min(...xs) + Math.max(...xs)) * 0.5);
  const baseY = round3(Math.min(...ys));
  const centerZ = round3((Math.min(...zs) + Math.max(...zs)) * 0.5);

  const idToLocal = new Map<string, string>();
  pieces.forEach((p, idx) => {
    idToLocal.set(p.id, `bp_${idx + 1}`);
  });

  const entries: BlueprintPieceEntry[] = pieces.map((p) => ({
    localId: idToLocal.get(p.id)!,
    pieceId: p.pieceId,
    materialTier: p.materialTier,
    relPos: {
      x: round3(p.position.x - centerX),
      y: round3(p.position.y - baseY),
      z: round3(p.position.z - centerZ),
    },
    yaw: round3(p.yaw),
    pitch: round3(p.pitch ?? 0),
    roll: round3(p.roll ?? 0),
    connections: p.connections
      .map((cid) => idToLocal.get(cid))
      .filter((lid): lid is string => Boolean(lid)),
    culturalAccentHex: p.culturalAccentHex,
    supportDepth: p.supportDepth,
  }));

  // Structural analysis
  const storyBandSet = new Set<number>();
  const accessPoints: Vec3[] = [];
  let entranceCount = 0;
  let windowCount = 0;
  let stairCount = 0;
  let roofPieceCount = 0;
  let supportAnchorCount = 0;
  let verticalSupportCount = 0;

  const paletteMap = new Map<BuildingPieceId, { count: number; category: BuildingCategory }>();

  for (const p of pieces) {
    const def = BUILDING_PIECES[p.pieceId];
    const relY = p.position.y - baseY;
    storyBandSet.add(Math.max(1, Math.floor((relY + 0.45) / 2.6) + 1));

    if (ENTRANCE_IDS.has(p.pieceId)) {
      entranceCount++;
      accessPoints.push({
        x: round3(p.position.x - centerX),
        y: round3(relY),
        z: round3(p.position.z - centerZ),
      });
    }
    if (WINDOW_IDS.has(p.pieceId)) windowCount++;
    if (STAIR_IDS.has(p.pieceId)) stairCount++;
    if (def?.category === 'coberturas') roofPieceCount++;
    if (def?.supportRole === 'anchor') supportAnchorCount++;
    if (def?.supportRole === 'vertical_support') verticalSupportCount++;

    const prev = paletteMap.get(p.pieceId);
    if (prev) prev.count += 1;
    else paletteMap.set(p.pieceId, { count: 1, category: def?.category ?? 'especiais' });
  }

  const enclosedRoomCount = estimateEnclosedRoomCount(pieces);
  const hasWalls = pieces.some((p) => BUILDING_PIECES[p.pieceId]?.category === 'paredes');
  const semiEnclosedZoneCount = enclosedRoomCount === 0 && hasWalls ? 1 : 0;

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const maxY = Math.max(...ys);

  const structural: BlueprintStructuralMetrics = {
    pieceCount: pieces.length,
    floorCount: Math.max(1, storyBandSet.size),
    storyHeights: Array.from(storyBandSet).sort((a, b) => a - b),
    entranceCount,
    windowCount,
    stairCount,
    enclosedRoomCount,
    semiEnclosedZoneCount,
    roofPieceCount,
    hasRoofCoverage: roofPieceCount > 0,
    supportAnchorCount,
    verticalSupportCount,
    footprintWidth: round3(Math.max(3, maxX - minX + 3)),
    footprintDepth: round3(Math.max(3, maxZ - minZ + 3)),
    totalHeight: round3(Math.max(2.6, maxY - baseY + 2.6)),
    accessPoints,
  };

  const urbanContext = computeClusterSpatialContext(
    pieces,
    input.allStructures,
    input.paving,
    input.world,
  );

  const category = input.category ?? inferArchitecturalCategory(pieces);
  const now = Date.now();

  return {
    id: input.id,
    version: 1,
    name: input.name.trim() || 'Obra Registrada',
    category,
    functionLabel: input.functionLabel?.trim() || category,
    notes: input.notes?.trim() || '',
    createdAt: now,
    updatedAt: now,
    sourceSeed: input.sourceSeed,
    originReference: { x: centerX, y: baseY, z: centerZ },
    pieces: entries,
    structural,
    urbanContext,
    piecePalette: Array.from(paletteMap.entries())
      .map(([pieceId, info]) => ({ pieceId, count: info.count, category: info.category }))
      .sort((a, b) => b.count - a.count),
  };
}

/**
 * Instantiates a learned blueprint at arbitrary world `(x, baseY, z, yaw)`, remapping all piece IDs
 * and internal connections so the result is immediately playable, editable, and undoable.
 */
export function instantiateArchitecturalBlueprint(
  blueprint: LearnedArchitecturalBlueprint,
  target: { x: number; y: number; z: number; yaw?: number },
  allocateId: () => string,
): BuildingInstance[] {
  const rotYaw = target.yaw ?? 0;
  const cos = Math.cos(rotYaw);
  const sin = Math.sin(rotYaw);

  const localToWorldId = new Map<string, string>();
  for (const entry of blueprint.pieces) {
    localToWorldId.set(entry.localId, allocateId());
  }

  return blueprint.pieces.map((entry) => {
    const rx = entry.relPos.x * cos + entry.relPos.z * sin;
    const rz = -entry.relPos.x * sin + entry.relPos.z * cos;
    const worldId = localToWorldId.get(entry.localId)!;
    return {
      id: worldId,
      pieceId: entry.pieceId,
      materialTier: entry.materialTier,
      position: {
        x: round3(target.x + rx),
        y: round3(target.y + entry.relPos.y),
        z: round3(target.z + rz),
      },
      yaw: round3(entry.yaw + rotYaw),
      pitch: entry.pitch || 0,
      roll: entry.roll || 0,
      connections: entry.connections
        .map((cid) => localToWorldId.get(cid))
        .filter((wid): wid is string => Boolean(wid)),
      supported: true,
      supportDepth: entry.supportDepth,
      stability: Math.max(0.65, 1 - entry.supportDepth * 0.08),
      culturalAccentHex: entry.culturalAccentHex,
    };
  });
}
