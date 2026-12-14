import { BuildingInstance } from '../building/buildingTypes';
import {
  CivilizationRecord,
  SerializedCivilizationState,
  SettlementBuildingBlueprint,
  SettlementRecord,
  TerritoryZone,
} from '../civilization/civilizationTypes';
import { generateBurghPhysicalLayout } from '../civilization/burghLayoutGenerator';
import { PEDRALVA_DEFAULT_ANCHOR } from '../civilization/burghRoadNetwork';
import { buildOrganicSectorRadii } from '../civilization/civilizationGeography';
import { FreeBuildWorldSave } from '../learning/freeBuildTypes';
import { CHUNK_SIZE_X, SECTION_SIZE, VoxelMaterialId, WORLD_HALF_SIZE } from './worldConfig';
import type { WorldGeographicModel } from './worldData';

export const WORLD_GEO_LAYOUT_VERSION = 2;

export const PEDRALVA_LEGACY_V1_ANCHOR = {
  x: -1260,
  z: -194,
} as const;

interface RegionMigrationAnchor {
  readonly id: string;
  readonly v1X: number;
  readonly v1Z: number;
  readonly v2X: number;
  readonly v2Z: number;
  readonly radius: number;
}

const REGION_MIGRATION_ANCHORS: readonly RegionMigrationAnchor[] = [
  {
    id: 'pedralva',
    v1X: PEDRALVA_LEGACY_V1_ANCHOR.x,
    v1Z: PEDRALVA_LEGACY_V1_ANCHOR.z,
    v2X: PEDRALVA_DEFAULT_ANCHOR.x,
    v2Z: PEDRALVA_DEFAULT_ANCHOR.z,
    radius: 360,
  },
  {
    id: 'valdris',
    v1X: -1738,
    v1Z: -882,
    v2X: -1434,
    v2Z: -1516,
    radius: 1450,
  },
  {
    id: 'kaelthar',
    v1X: 975,
    v1Z: 763,
    v2X: 369,
    v2Z: 492,
    radius: 1350,
  },
  {
    id: 'orodun',
    v1X: -2374,
    v1Z: 1145,
    v2X: -2253,
    v2Z: 2007,
    radius: 1200,
  },
  {
    id: 'ignis',
    v1X: 3392,
    v1Z: 1192,
    v2X: 2867,
    v2Z: 2499,
    radius: 1050,
  },
  {
    id: 'skarnhal',
    v1X: 2714,
    v1Z: -1240,
    v2X: 1573,
    v2Z: -2335,
    radius: 1250,
  },
  {
    id: 'eryndor',
    v1X: -1187,
    v1Z: 611,
    v2X: -3154,
    v2Z: 459,
    radius: 750,
  },
  {
    id: 'veyr',
    v1X: 2408,
    v1Z: -114,
    v2X: 3146,
    v2Z: 459,
    radius: 750,
  },
  {
    id: 'coroa_partida',
    v1X: 271,
    v1Z: -973,
    v2X: -918,
    v2Z: -262,
    radius: 750,
  },
  {
    id: 'cinzas',
    v1X: 2357,
    v1Z: 1355,
    v2X: 1597,
    v2Z: 2335,
    radius: 750,
  },
];

function clampCoord(v: number, pad = 8): number {
  const limit = WORLD_HALF_SIZE - pad;
  return v < -limit ? -limit : v > limit ? limit : v;
}

/**
 * Translates a world coordinate from legacy 16:9 cartography (v1) into
 * the corresponding continent/landmass location in the 1:1 square cartography (v2).
 * Exact Pedralva vicinity coordinates preserve exact relative offsets around PEDRALVA_DEFAULT_ANCHOR.
 */
export function migrateLegacy16x9Coord(x: number, z: number): { x: number; z: number } {
  const ped = REGION_MIGRATION_ANCHORS[0];
  const distPed = Math.hypot(x - ped.v1X, z - ped.v1Z);
  if (distPed <= ped.radius) {
    return {
      x: clampCoord(x + (ped.v2X - ped.v1X)),
      z: clampCoord(z + (ped.v2Z - ped.v1Z)),
    };
  }

  let bestAnchor = REGION_MIGRATION_ANCHORS[1];
  let bestDist = Infinity;
  let weightSum = 0;
  let dxWeighted = 0;
  let dzWeighted = 0;

  for (let i = 1; i < REGION_MIGRATION_ANCHORS.length; i++) {
    const a = REGION_MIGRATION_ANCHORS[i];
    const d = Math.hypot(x - a.v1X, z - a.v1Z);
    if (d < bestDist) {
      bestDist = d;
      bestAnchor = a;
    }
    const normD = Math.max(0.08, d / a.radius);
    const w = 1 / (normD * normD + 0.15);
    weightSum += w;
    dxWeighted += (a.v2X - a.v1X) * w;
    dzWeighted += (a.v2Z - a.v1Z) * w;
  }

  if (bestDist <= bestAnchor.radius * 0.65) {
    return {
      x: clampCoord(x + (bestAnchor.v2X - bestAnchor.v1X)),
      z: clampCoord(z + (bestAnchor.v2Z - bestAnchor.v1Z)),
    };
  }

  const dx = weightSum > 0 ? dxWeighted / weightSum : 0;
  const dz = weightSum > 0 ? dzWeighted / weightSum : 0;
  return {
    x: clampCoord(x + dx),
    z: clampCoord(z + dz),
  };
}

export interface LegacyPlayerPayloadLike {
  geoLayoutVersion?: number;
  x: number;
  y: number;
  z: number;
}

export function migrateLegacy16x9PlayerState<T extends LegacyPlayerPayloadLike>(
  state: T,
): { state: T; migrated: boolean } {
  if (state.geoLayoutVersion !== undefined && state.geoLayoutVersion >= WORLD_GEO_LAYOUT_VERSION) {
    return { state, migrated: false };
  }
  const shifted = migrateLegacy16x9Coord(state.x, state.z);
  return {
    state: {
      ...state,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      x: Number(shifted.x.toFixed(3)),
      z: Number(shifted.z.toFixed(3)),
    },
    migrated: true,
  };
}

export interface LegacyWorldModsLike {
  version: number;
  geoLayoutVersion?: number;
  seed: string;
  sections: Array<{
    key: string;
    entries: Array<[number, VoxelMaterialId]>;
  }>;
  removedVegetationIds?: string[];
  levelTargetY?: number | null;
}

export function migrateLegacy16x9WorldMods<T extends LegacyWorldModsLike>(
  state: T,
): { state: T; migrated: boolean } {
  if (state.geoLayoutVersion !== undefined && state.geoLayoutVersion >= WORLD_GEO_LAYOUT_VERSION) {
    return { state, migrated: false };
  }

  const remappedSections = new Map<string, Map<number, VoxelMaterialId>>();
  for (let i = 0; i < state.sections.length; i++) {
    const sec = state.sections[i];
    if (!sec || typeof sec.key !== 'string' || !Array.isArray(sec.entries)) continue;
    const parts = sec.key.split(',');
    if (parts.length !== 3) continue;
    const cx = Number(parts[0]);
    const cy = Number(parts[1]);
    const cz = Number(parts[2]);
    if (!Number.isInteger(cx) || !Number.isInteger(cy) || !Number.isInteger(cz)) continue;

    for (let j = 0; j < sec.entries.length; j++) {
      const entry = sec.entries[j];
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const idx = Number(entry[0]);
      const mat = Number(entry[1]) as VoxelMaterialId;
      if (idx < 0 || idx >= CHUNK_SIZE_X * SECTION_SIZE * CHUNK_SIZE_X) continue;

      const lx = idx % CHUNK_SIZE_X;
      const rem = (idx - lx) / CHUNK_SIZE_X;
      const lz = rem % SECTION_SIZE;
      const ly = Math.floor(rem / SECTION_SIZE);

      const oldWx = cx * CHUNK_SIZE_X + lx + 0.5;
      const oldWz = cz * CHUNK_SIZE_X + lz + 0.5;
      const shifted = migrateLegacy16x9Coord(oldWx, oldWz);

      const wxFloor = Math.floor(shifted.x);
      const wzFloor = Math.floor(shifted.z);
      const ncx = Math.floor(wxFloor / CHUNK_SIZE_X);
      const ncz = Math.floor(wzFloor / CHUNK_SIZE_X);
      const nlx = wxFloor - ncx * CHUNK_SIZE_X;
      const nlz = wzFloor - ncz * CHUNK_SIZE_X;
      const newIdx = (ly * SECTION_SIZE + nlz) * CHUNK_SIZE_X + nlx;
      const newKey = `${ncx},${cy},${ncz}`;

      let secMap = remappedSections.get(newKey);
      if (!secMap) {
        secMap = new Map<number, VoxelMaterialId>();
        remappedSections.set(newKey, secMap);
      }
      secMap.set(newIdx, mat);
    }
  }

  const sections: LegacyWorldModsLike['sections'] = [];
  for (const [key, map] of remappedSections.entries()) {
    sections.push({ key, entries: Array.from(map.entries()) });
  }

  let removedVegetationIds = state.removedVegetationIds;
  if (Array.isArray(state.removedVegetationIds)) {
    removedVegetationIds = state.removedVegetationIds.map((id) => {
      const colon1 = id.indexOf(':');
      if (colon1 <= 0) return id;
      const chunkPart = id.slice(0, colon1);
      const rest = id.slice(colon1);
      const comma = chunkPart.indexOf(',');
      if (comma <= 0) return id;
      const oldCx = Number(chunkPart.slice(0, comma));
      const oldCz = Number(chunkPart.slice(comma + 1));
      if (!Number.isInteger(oldCx) || !Number.isInteger(oldCz)) return id;
      const shifted = migrateLegacy16x9Coord(
        oldCx * CHUNK_SIZE_X + CHUNK_SIZE_X * 0.5,
        oldCz * CHUNK_SIZE_X + CHUNK_SIZE_X * 0.5,
      );
      const newCx = Math.floor(shifted.x / CHUNK_SIZE_X);
      const newCz = Math.floor(shifted.z / CHUNK_SIZE_X);
      return `${newCx},${newCz}${rest}`;
    });
  }

  return {
    state: {
      ...state,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      sections,
      removedVegetationIds,
    },
    migrated: true,
  };
}

export function migrateLegacy16x9Bitset(
  srcBytes: Uint8Array,
  dstBytes: Uint8Array,
  gridDim: number,
  cellSize: number,
  worldHalfSize: number,
): number {
  dstBytes.fill(0);
  let count = 0;
  for (let cz = 0; cz < gridDim; cz++) {
    const oldWz = -worldHalfSize + (cz + 0.5) * cellSize;
    for (let cx = 0; cx < gridDim; cx++) {
      const idx = cz * gridDim + cx;
      if ((srcBytes[idx >> 3] & (1 << (idx & 7))) === 0) continue;
      const oldWx = -worldHalfSize + (cx + 0.5) * cellSize;
      const shifted = migrateLegacy16x9Coord(oldWx, oldWz);
      const ncx = Math.max(
        0,
        Math.min(gridDim - 1, Math.floor((shifted.x + worldHalfSize) / cellSize)),
      );
      const ncz = Math.max(
        0,
        Math.min(gridDim - 1, Math.floor((shifted.z + worldHalfSize) / cellSize)),
      );
      const nIdx = ncz * gridDim + ncx;
      const byteIdx = nIdx >> 3;
      const mask = 1 << (nIdx & 7);
      if ((dstBytes[byteIdx] & mask) === 0) {
        dstBytes[byteIdx] |= mask;
        count++;
      }
    }
  }
  return count;
}

function shiftBuildingInstance(
  piece: BuildingInstance,
  dx: number,
  dy: number,
  dz: number,
): BuildingInstance {
  return {
    ...piece,
    position: {
      x: Number((piece.position.x + dx).toFixed(3)),
      y: Number((piece.position.y + dy).toFixed(3)),
      z: Number((piece.position.z + dz).toFixed(3)),
    },
    connections: Array.isArray(piece.connections) ? [...piece.connections] : [],
  };
}

function shiftBlueprint(
  bp: SettlementBuildingBlueprint,
  dx: number,
  dy: number,
  dz: number,
): SettlementBuildingBlueprint {
  return {
    ...bp,
    centerX: Number((bp.centerX + dx).toFixed(3)),
    centerY: Number((bp.centerY + dy).toFixed(3)),
    centerZ: Number((bp.centerZ + dz).toFixed(3)),
    structuralPieces: bp.structuralPieces.map((p) => shiftBuildingInstance(p, dx, dy, dz)),
    architecturalProps: bp.architecturalProps.map((pr) => ({
      ...pr,
      x: Number((pr.x + dx).toFixed(3)),
      y: Number((pr.y + dy).toFixed(3)),
      z: Number((pr.z + dz).toFixed(3)),
    })),
  };
}

/**
 * Migrates a legacy v1 (16:9) civilization save into 1:1 square geography (v2).
 * Relocates Burgo de Pedralva onto PEDRALVA_DEFAULT_ANCHOR cleanly while preserving
 * worldYear, simulationTick, player-placed extraPlayerPieces, evolved buildings, and emergent factions.
 */
export function migrateLegacy16x9CivState(
  payload: SerializedCivilizationState,
  world: WorldGeographicModel,
): { state: SerializedCivilizationState; migrated: boolean } {
  if (
    payload.geoLayoutVersion !== undefined &&
    payload.geoLayoutVersion >= WORLD_GEO_LAYOUT_VERSION
  ) {
    return { state: payload, migrated: false };
  }

  const societyById = new Map<string, CivilizationRecord>();
  for (const s of payload.societies) {
    societyById.set(s.id, s);
  }

  const settlementShiftMap = new Map<string, { dx: number; dy: number; dz: number; newX: number; newY: number; newZ: number }>();

  const settlements: SettlementRecord[] = payload.settlements.map((st) => {
    const isPedralva = st.id === 'set_pedralva_burgh' || st.id === 'set_reference_city';
    if (isPedralva) {
      // Do not silently resurrect invalid ocean bug saves (e.g., old (2056, -432));
      // only migrate legitimate Pedralva saves anchored near Valdris coast or PEDRALVA_LEGACY_V1_ANCHOR
      const nearLegacyAnchor =
        Math.hypot(st.x - PEDRALVA_LEGACY_V1_ANCHOR.x, st.z - PEDRALVA_LEGACY_V1_ANCHOR.z) < 600;
      const oldGeo = world.sampleAt(st.x, st.z);
      if (!nearLegacyAnchor && oldGeo.isOcean) {
        return st;
      }

      const newX = PEDRALVA_DEFAULT_ANCHOR.x;
      const newZ = PEDRALVA_DEFAULT_ANCHOR.z;
      const newGeo = world.sampleAt(newX, newZ);
      const newY = Number((newGeo.elevation + 1).toFixed(2));
      const dx = newX - st.x;
      const dz = newZ - st.z;
      const dy = newY - st.y;
      settlementShiftMap.set(st.id, { dx, dy, dz, newX, newY, newZ });

      const updatedBase: SettlementRecord = {
        ...st,
        x: newX,
        y: newY,
        z: newZ,
        continentIndex: newGeo.continentIndex,
      };
      const society = societyById.get(st.societyId);
      const freshLayout = society
        ? generateBurghPhysicalLayout(world, updatedBase, society, st.physicalLayout.revision ?? 1)
        : st.physicalLayout;

      const preservedCustomBuildings = st.physicalLayout.buildings
        .filter((b) => b.origin === 'evolved' || b.origin === 'player')
        .map((b) => shiftBlueprint(b, dx, dy, dz));
      const preservedExtraPieces = (st.physicalLayout.extraPlayerPieces ?? []).map((p) =>
        shiftBuildingInstance(p, dx, dy, dz),
      );

      return {
        ...updatedBase,
        physicalLayout: {
          ...freshLayout,
          buildings: [...freshLayout.buildings, ...preservedCustomBuildings],
          extraPlayerPieces: preservedExtraPieces,
        },
      };
    }

    const shifted = migrateLegacy16x9Coord(st.x, st.z);
    const newGeo = world.sampleAt(shifted.x, shifted.z);
    const newX = Math.round(shifted.x);
    const newZ = Math.round(shifted.z);
    const newY = Number((newGeo.elevation + 1).toFixed(2));
    const dx = newX - st.x;
    const dy = newY - st.y;
    const dz = newZ - st.z;
    settlementShiftMap.set(st.id, { dx, dy, dz, newX, newY, newZ });

    return {
      ...st,
      x: newX,
      y: newY,
      z: newZ,
      continentIndex: newGeo.continentIndex,
      physicalLayout: {
        ...st.physicalLayout,
        plazaX: Number((st.physicalLayout.plazaX + dx).toFixed(2)),
        plazaY: Number((st.physicalLayout.plazaY + dy).toFixed(2)),
        plazaZ: Number((st.physicalLayout.plazaZ + dz).toFixed(2)),
        buildings: st.physicalLayout.buildings.map((b) => shiftBlueprint(b, dx, dy, dz)),
        extraPlayerPieces: (st.physicalLayout.extraPlayerPieces ?? []).map((p) =>
          shiftBuildingInstance(p, dx, dy, dz),
        ),
        roads: st.physicalLayout.roads.map((r) => ({
          ...r,
          x: Number((r.x + dx).toFixed(2)),
          y: Number((r.y + dy).toFixed(2)),
          z: Number((r.z + dz).toFixed(2)),
        })),
        lanterns: st.physicalLayout.lanterns.map((l) => ({
          ...l,
          x: Number((l.x + dx).toFixed(2)),
          y: Number((l.y + dy).toFixed(2)),
          z: Number((l.z + dz).toFixed(2)),
        })),
        walkableSurfaces: (st.physicalLayout.walkableSurfaces ?? []).map((ws) => ({
          ...ws,
          x: Number((ws.x + dx).toFixed(2)),
          z: Number((ws.z + dz).toFixed(2)),
          yStart: Number((ws.yStart + dy).toFixed(2)),
          yEnd: Number((ws.yEnd + dy).toFixed(2)),
        })),
        vegetationExclusions: st.physicalLayout.vegetationExclusions.map((ve) => ({
          ...ve,
          x: Number((ve.x + dx).toFixed(2)),
          z: Number((ve.z + dz).toFixed(2)),
        })),
      },
    };
  });

  const territories: TerritoryZone[] = payload.territories.map((t) => {
    const primarySetShift = t.settlementIds
      .map((sid) => settlementShiftMap.get(sid))
      .find((s) => s !== undefined);
    const nextAnchor = primarySetShift
      ? { x: primarySetShift.newX, z: primarySetShift.newZ }
      : migrateLegacy16x9Coord(t.anchorX, t.anchorZ);
    const nx = Math.round(nextAnchor.x);
    const nz = Math.round(nextAnchor.z);
    const sectorRadii = buildOrganicSectorRadii(
      world,
      nx,
      nz,
      Math.max(120, t.maxRadius || 240),
      t.environment?.hasCoastalAccess ?? false,
    );
    const maxR = Math.max(...sectorRadii, t.maxRadius || 240);
    return {
      ...t,
      anchorX: nx,
      anchorZ: nz,
      sectorRadii,
      maxRadius: maxR,
      minX: Math.round(nx - maxR),
      maxX: Math.round(nx + maxR),
      minZ: Math.round(nz - maxR),
      maxZ: Math.round(nz + maxR),
    };
  });

  const historicalEvents = (payload.historicalEvents ?? []).map((ev) => {
    const shifted = ev.settlementId ? settlementShiftMap.get(ev.settlementId) : undefined;
    const coords = shifted
      ? { x: shifted.newX, z: shifted.newZ }
      : migrateLegacy16x9Coord(ev.x, ev.z);
    return {
      ...ev,
      x: Math.round(coords.x),
      z: Math.round(coords.z),
    };
  });

  return {
    state: {
      ...payload,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      societies: payload.societies,
      territories,
      settlements,
      historicalEvents,
    },
    migrated: true,
  };
}

export function migrateLegacyFreeBuildSave(
  save: FreeBuildWorldSave,
): { state: FreeBuildWorldSave; migrated: boolean } {
  if (save.geoLayoutVersion !== undefined && save.geoLayoutVersion >= WORLD_GEO_LAYOUT_VERSION) {
    return { state: save, migrated: false };
  }
  const shiftPiece = (p: BuildingInstance) => {
    const c = migrateLegacy16x9Coord(p.position.x, p.position.z);
    return {
      ...p,
      position: { x: Number(c.x.toFixed(3)), y: p.position.y, z: Number(c.z.toFixed(3)) },
    };
  };
  return {
    state: {
      ...save,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      preservedPlayerPieces: save.preservedPlayerPieces.map(shiftPiece),
      structures: save.structures.map(shiftPiece),
      paving: {
        streets: save.paving.streets.map((s) => ({
          ...s,
          points: s.points.map((pt) => {
            const c = migrateLegacy16x9Coord(pt.x, pt.z);
            return { x: Number(c.x.toFixed(2)), z: Number(c.z.toFixed(2)) };
          }),
        })),
        plazas: save.paving.plazas.map((pl) => {
          const c = migrateLegacy16x9Coord(pl.centerX, pl.centerZ);
          return { ...pl, centerX: Number(c.x.toFixed(2)), centerZ: Number(c.z.toFixed(2)) };
        }),
      },
      cameraState: save.cameraState
        ? (() => {
            const c = migrateLegacy16x9Coord(save.cameraState!.x, save.cameraState!.z);
            return { ...save.cameraState!, x: Number(c.x.toFixed(2)), z: Number(c.z.toFixed(2)) };
          })()
        : undefined,
    },
    migrated: true,
  };
}
