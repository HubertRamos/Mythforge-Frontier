import { BuildingInstance, BuildingPieceId } from '../building/buildingTypes';
import { WorldGeographicModel } from '../world/worldData';
import {
  computeClusterSpatialContext,
  groupConnectedStructures,
  inferArchitecturalCategory,
} from './architecturalBlueprint';
import {
  ArchitecturalPattern,
  FreeBuildPavingData,
  LearnedArchitecturalBlueprint,
  LearnedNeighborhoodPattern,
  StreetHierarchyKind,
  UrbanLotKnowledge,
  UrbanPlazaKnowledge,
  UrbanStreetKnowledge,
} from './freeBuildTypes';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function polylineLength(points: readonly { x: number; z: number }[]): number {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    len += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  }
  return round2(len);
}

/**
 * Extracts recurring architectural piece combinations & connection motifs from a blueprint or structure.
 */
export function extractArchitecturalPatternFromBlueprint(
  bp: LearnedArchitecturalBlueprint,
): ArchitecturalPattern {
  const dominant = bp.piecePalette.slice(0, 4).map((p) => p.pieceId);
  const signature = `${bp.category}:${bp.structural.floorCount}f:${dominant.join('+')}`;

  const byLocal = new Map(bp.pieces.map((p) => [p.localId, p.pieceId]));
  const connCounts = new Map<string, { from: BuildingPieceId; to: BuildingPieceId; count: number }>();

  for (const p of bp.pieces) {
    for (const cid of p.connections) {
      const targetPiece = byLocal.get(cid);
      if (!targetPiece) continue;
      const key = p.pieceId <= targetPiece ? `${p.pieceId}->${targetPiece}` : `${targetPiece}->${p.pieceId}`;
      const existing = connCounts.get(key);
      if (existing) existing.count++;
      else {
        connCounts.set(key, {
          from: p.pieceId <= targetPiece ? p.pieceId : targetPiece,
          to: p.pieceId <= targetPiece ? targetPiece : p.pieceId,
          count: 1,
        });
      }
    }
  }

  return {
    id: `pat_${signature}`,
    signature,
    label: `Padrão ${bp.name}`,
    category: bp.category,
    observedCount: 1,
    dominantPieces: dominant,
    typicalFloorCount: bp.structural.floorCount,
    commonConnections: Array.from(connCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    hasRoof: bp.structural.hasRoofCoverage,
    lastObservedAt: Date.now(),
  };
}

/**
 * Analyzes streets, junctions, plazas, building lots, setbacks, neighbor spacing, and alley corridors
 * across the Free Building canvas.
 */
export function analyzeUrbanLayout(
  structures: readonly BuildingInstance[],
  paving: FreeBuildPavingData,
  world: Pick<WorldGeographicModel, 'getElevationAt'>,
  registeredBlueprints: readonly LearnedArchitecturalBlueprint[] = [],
): {
  streets: UrbanStreetKnowledge[];
  plazas: UrbanPlazaKnowledge[];
  lots: UrbanLotKnowledge[];
  alleyCorridorCount: number;
} {
  const groups = groupConnectedStructures(structures);
  const bpByCenter = new Map<string, LearnedArchitecturalBlueprint>();
  for (const bp of registeredBlueprints) {
    const key = `${Math.round(bp.originReference.x / 4)}_${Math.round(bp.originReference.z / 4)}`;
    bpByCenter.set(key, bp);
  }

  const lots: UrbanLotKnowledge[] = groups.map((grp, idx) => {
    const xs = grp.map((p) => p.position.x);
    const zs = grp.map((p) => p.position.z);
    const cx = round2((Math.min(...xs) + Math.max(...xs)) * 0.5);
    const cz = round2((Math.min(...zs) + Math.max(...zs)) * 0.5);
    const width = round2(Math.max(3, Math.max(...xs) - Math.min(...xs) + 3));
    const depth = round2(Math.max(3, Math.max(...zs) - Math.min(...zs) + 3));
    const ctx = computeClusterSpatialContext(grp, structures, paving, world);
    const matchBp = bpByCenter.get(`${Math.round(cx / 4)}_${Math.round(cz / 4)}`);
    return {
      id: `lot_${idx + 1}`,
      blueprintId: matchBp?.id ?? null,
      label: matchBp?.name ?? `Edificação ${idx + 1}`,
      category: matchBp?.category ?? inferArchitecturalCategory(grp),
      centerX: cx,
      centerZ: cz,
      footprintWidth: width,
      footprintDepth: depth,
      areaSqM: round2(width * depth),
      nearestStreetId: ctx.nearestStreetId,
      setbackMeters: ctx.streetSetbackMeters,
      facingAlignedToStreet:
        ctx.facadeAlignmentDeg !== null ? ctx.facadeAlignmentDeg <= 18 : false,
      nearestNeighborDist: ctx.nearestNeighborDistance,
      terrainSlopeDeg: ctx.terrainSlopeDeg,
    };
  });

  // Junction estimation: street endpoints or midpoints close to another street
  const streets: UrbanStreetKnowledge[] = paving.streets.map((st, idx) => {
    let junctions = 0;
    for (let j = 0; j < paving.streets.length; j++) {
      if (idx === j) continue;
      const other = paving.streets[j];
      const touches = st.points.some((p1) =>
        other.points.some(
          (p2) => Math.hypot(p1.x - p2.x, p1.z - p2.z) <= Math.max(st.width, other.width) + 2.5,
        ),
      );
      if (touches) junctions++;
    }
    const frontingLots = lots.filter((l) => l.nearestStreetId === st.id);
    const validSetbacks = frontingLots
      .map((l) => l.setbackMeters)
      .filter((v): v is number => v !== null);
    const meanSetback =
      validSetbacks.length > 0
        ? round2(validSetbacks.reduce((a, b) => a + b, 0) / validSetbacks.length)
        : null;

    return {
      id: st.id,
      name: st.name,
      hierarchy: st.hierarchy,
      surfaceKind: st.surfaceKind,
      width: st.width,
      lengthMeters: polylineLength(st.points),
      junctionCount: junctions,
      frontingBuildingCount: frontingLots.length,
      meanSetbackMeters: meanSetback,
    };
  });

  const plazas: UrbanPlazaKnowledge[] = paving.plazas.map((pl) => {
    const frontingCount = lots.filter(
      (l) => Math.hypot(l.centerX - pl.centerX, l.centerZ - pl.centerZ) <= pl.radius + 18,
    ).length;
    return {
      id: pl.id,
      name: pl.name,
      surfaceKind: pl.surfaceKind,
      centerX: round2(pl.centerX),
      centerZ: round2(pl.centerZ),
      radius: round2(pl.radius),
      areaSqM: round2(Math.PI * pl.radius * pl.radius),
      frontingBuildingCount: frontingCount,
    };
  });

  // Narrow alley / circulation corridor heuristic: pairs of neighboring lots separated by 1.8m .. 5.5m
  let alleyCorridorCount = paving.streets.filter((s) => s.hierarchy === 'viela').length;
  for (let i = 0; i < lots.length; i++) {
    for (let j = i + 1; j < lots.length; j++) {
      const centerDist = Math.hypot(lots[i].centerX - lots[j].centerX, lots[i].centerZ - lots[j].centerZ);
      const edgeGap =
        centerDist -
        (Math.max(lots[i].footprintWidth, lots[i].footprintDepth) * 0.45 +
          Math.max(lots[j].footprintWidth, lots[j].footprintDepth) * 0.45);
      if (edgeGap >= 1.4 && edgeGap <= 5.5) {
        alleyCorridorCount++;
      }
    }
  }

  return {
    streets,
    plazas,
    lots,
    alleyCorridorCount,
  };
}

export function mapKnowledgeToCivilizationArchetypes(
  districtRole: LearnedNeighborhoodPattern['districtRole'],
  dominantHierarchy: StreetHierarchyKind | null,
  meanSpacing: number | null,
): string[] {
  const tags: string[] = [];
  if (districtRole === 'nucleo_residencial') {
    tags.push('burgh_craft_quarter', 'agrarian_hamlet');
  } else if (districtRole === 'eixo_comercial') {
    tags.push('mercantile_burgh', 'river_market_town');
  } else if (districtRole === 'bairro_artesanal') {
    tags.push('artisan_guild_district', 'forge_enclave');
  } else if (districtRole === 'largo_civico') {
    tags.push('civic_plaza_core', 'cathedral_ward');
  } else if (districtRole === 'posto_fronteira') {
    tags.push('frontier_watchpost', 'hilltop_hold');
  } else {
    tags.push('mixed_urban_quarter');
  }

  if (dominantHierarchy === 'viela' || (meanSpacing !== null && meanSpacing < 6)) {
    tags.push('dense_medieval_fabric');
  } else {
    tags.push('open_frontier_layout');
  }
  return tags;
}

/**
 * Registers a guided Neighborhood/District Pattern from player-confirmed buildings, streets & plazas.
 */
export function extractNeighborhoodPattern(input: {
  id: string;
  name: string;
  districtRole: LearnedNeighborhoodPattern['districtRole'];
  notes?: string;
  blueprints: readonly LearnedArchitecturalBlueprint[];
  lots: readonly UrbanLotKnowledge[];
  streets: readonly UrbanStreetKnowledge[];
  plazas: readonly UrbanPlazaKnowledge[];
}): LearnedNeighborhoodPattern {
  const xs = [
    ...input.lots.map((l) => l.centerX),
    ...input.plazas.map((p) => p.centerX),
  ];
  const zs = [
    ...input.lots.map((l) => l.centerZ),
    ...input.plazas.map((p) => p.centerZ),
  ];
  const boundsWidth = xs.length > 0 ? round2(Math.max(12, Math.max(...xs) - Math.min(...xs) + 12)) : 0;
  const boundsDepth = zs.length > 0 ? round2(Math.max(12, Math.max(...zs) - Math.min(...zs) + 12)) : 0;

  const meanLotAreaSqM =
    input.lots.length > 0
      ? round2(input.lots.reduce((acc, l) => acc + l.areaSqM, 0) / input.lots.length)
      : 0;

  const spacings = input.lots
    .map((l) => l.nearestNeighborDist)
    .filter((v): v is number => v !== null);
  const meanBuildingSpacing =
    spacings.length > 0
      ? round2(spacings.reduce((a, b) => a + b, 0) / spacings.length)
      : null;

  const setbacks = input.lots
    .map((l) => l.setbackMeters)
    .filter((v): v is number => v !== null);
  const meanStreetSetback =
    setbacks.length > 0
      ? round2(setbacks.reduce((a, b) => a + b, 0) / setbacks.length)
      : null;

  const meanTerrainSlopeDeg =
    input.lots.length > 0
      ? round2(input.lots.reduce((a, l) => a + l.terrainSlopeDeg, 0) / input.lots.length)
      : 0;

  const hierarchyCount = new Map<StreetHierarchyKind, number>();
  for (const st of input.streets) {
    hierarchyCount.set(st.hierarchy, (hierarchyCount.get(st.hierarchy) ?? 0) + 1);
  }
  let dominantStreetHierarchy: StreetHierarchyKind | null = null;
  let bestCount = 0;
  for (const [h, c] of hierarchyCount.entries()) {
    if (c > bestCount) {
      bestCount = c;
      dominantStreetHierarchy = h;
    }
  }

  return {
    id: input.id,
    name: input.name.trim() || 'Padrão de Bairro',
    districtRole: input.districtRole,
    notes: input.notes?.trim() || '',
    createdAt: Date.now(),
    blueprintIds: input.blueprints.map((b) => b.id),
    streetIds: input.streets.map((s) => s.id),
    plazaIds: input.plazas.map((p) => p.id),
    buildingCount: Math.max(input.lots.length, input.blueprints.length),
    meanLotAreaSqM,
    meanBuildingSpacing,
    meanStreetSetback,
    dominantStreetHierarchy,
    meanTerrainSlopeDeg,
    boundsWidth,
    boundsDepth,
    compatibleCivilizationArchetypes: mapKnowledgeToCivilizationArchetypes(
      input.districtRole,
      dominantStreetHierarchy,
      meanBuildingSpacing,
    ),
  };
}
