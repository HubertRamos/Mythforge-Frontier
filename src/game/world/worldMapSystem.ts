import { ECOSYSTEM_LABELS } from './ecosystemGenerator';
import {
  getMacroSubterraneanCell,
  GrandHallFeature,
  querySubterraneanFeaturesInBounds,
  SurfaceCaveEntrance,
  TunnelSegment,
  VerticalRiftFeature,
  VerticalShaftFeature,
} from './subterraneanGenerator';
import {
  LANDFORM_LABELS,
  SEA_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_SIZE,
} from './worldConfig';
import { WorldGeographicModel } from './worldData';
import {
  migrateLegacy16x9Bitset,
  migrateLegacy16x9Coord,
  WORLD_GEO_LAYOUT_VERSION,
} from './worldGeoMigration';
import { resolveSubterraneanLayer, SubterraneanLayer } from './worldMaterialSystem';
import type {
  CivilizationRecord,
  SettlementRecord,
  TerritoryZone,
} from '../civilization/civilizationTypes';

export type MapLayerMode = 'surface' | 'subterranean';

export type MapMarkerCategory =
  | 'base'
  | 'cave_entrance'
  | 'resources'
  | 'ruins'
  | 'danger'
  | 'exploration'
  | 'important_path';

export interface MapMarkerCategoryMeta {
  id: MapMarkerCategory;
  label: string;
  color: string;
  shortGlyph: string;
}

export const MAP_MARKER_CATEGORIES: readonly MapMarkerCategoryMeta[] = [
  { id: 'base', label: 'Base', color: '#38bdf8', shortGlyph: 'B' },
  { id: 'cave_entrance', label: 'Entrada de caverna', color: '#f59e0b', shortGlyph: 'C' },
  { id: 'resources', label: 'Recursos', color: '#4ade80', shortGlyph: 'R' },
  { id: 'ruins', label: 'Ruínas', color: '#e2c07d', shortGlyph: 'U' },
  { id: 'danger', label: 'Perigo', color: '#f87171', shortGlyph: '!' },
  { id: 'exploration', label: 'Exploração', color: '#a78bfa', shortGlyph: 'E' },
  { id: 'important_path', label: 'Caminho importante', color: '#2dd4bf', shortGlyph: 'P' },
] as const;

export const MAP_MARKER_CATEGORY_BY_ID: Record<MapMarkerCategory, MapMarkerCategoryMeta> =
  MAP_MARKER_CATEGORIES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<MapMarkerCategory, MapMarkerCategoryMeta>,
  );

export interface MapMarker {
  id: string;
  name: string;
  category: MapMarkerCategory;
  layer: MapLayerMode;
  x: number;
  y: number;
  z: number;
  createdAt: number;
}

export interface MapStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface MapPlayerTelemetry {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  surfaceElevation: number;
  depthBelowSurface: number;
  isUnderground: boolean;
  continentName: string | null;
  biomeLabel: string;
  landformLabel: string;
  subterraneanLayer: SubterraneanLayer | null;
  subterraneanLayerLabel: string | null;
}

export interface DiscoveredSubterraneanSnapshot {
  entrances: SurfaceCaveEntrance[];
  tunnels: TunnelSegment[];
  halls: GrandHallFeature[];
  shafts: VerticalShaftFeature[];
  rifts: VerticalRiftFeature[];
  aquiferSpots: { x: number; z: number; depth: number; label: string }[];
}

export interface DiscoveredCivilizationSnapshot {
  societies: CivilizationRecord[];
  territories: TerritoryZone[];
  settlements: SettlementRecord[];
}

export interface MapExplorationStats {
  surfaceExploredCells: number;
  subterraneanExploredCells: number;
  totalGridCells: number;
  surfacePercent: number;
  subterraneanPercent: number;
  discoveredEntranceCount: number;
  discoveredHallCount: number;
  discoveredShaftCount: number;
  discoveredSocietyCount: number;
  discoveredSettlementCount: number;
  markerCount: number;
}

export const MAP_CELL_SIZE = 32;
export const MAP_GRID_DIM = WORLD_SIZE / MAP_CELL_SIZE; // 256 -> 65,536 cells covering -4096..+4096
export const MAP_TOTAL_CELLS = MAP_GRID_DIM * MAP_GRID_DIM;
const BITSET_BYTES = Math.ceil(MAP_TOTAL_CELLS / 8); // 8192 bytes

export const SURFACE_CARTOGRAPHY_RES = 512; // 16m per pixel

const SUBTERRANEAN_LAYER_LABELS: Record<SubterraneanLayer, string> = {
  superficial: 'Camada Superficial',
  intermediaria: 'Camada Intermediária',
  profunda: 'Camada Profunda',
  abissal: 'Camada Abissal',
};

function getTunnelId(t: TunnelSegment): string {
  return `${Math.round(t.x0)}_${Math.round(t.y0)}_${Math.round(t.z0)}_${Math.round(t.x1)}_${Math.round(t.y1)}_${Math.round(t.z1)}`;
}

const STORAGE_PREFIX = 'mythforge_world_map_v1_';

function getDefaultStorage(): MapStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function encodeBitsetRle(bytes: Uint8Array): string {
  const parts: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const val = bytes[i];
    let run = 1;
    while (i + run < bytes.length && bytes[i + run] === val) {
      run++;
    }
    if (run > 2 || val === 0 || val === 255) {
      parts.push(`${val.toString(16)}:${run.toString(36)}`);
    } else {
      for (let k = 0; k < run; k++) {
        parts.push(val.toString(16));
      }
    }
    i += run;
  }
  return parts.join(',');
}

function decodeBitsetRle(encoded: string, target: Uint8Array): void {
  target.fill(0);
  if (!encoded) return;
  const tokens = encoded.split(',');
  let ptr = 0;
  for (let i = 0; i < tokens.length && ptr < target.length; i++) {
    const tok = tokens[i];
    const colonIdx = tok.indexOf(':');
    if (colonIdx === -1) {
      const val = Number.parseInt(tok, 16);
      if (Number.isFinite(val)) {
        target[ptr++] = val & 0xff;
      }
    } else {
      const val = Number.parseInt(tok.slice(0, colonIdx), 16) & 0xff;
      const run = Number.parseInt(tok.slice(colonIdx + 1), 36);
      if (Number.isFinite(val) && Number.isFinite(run) && run > 0) {
        const end = Math.min(target.length, ptr + run);
        while (ptr < end) {
          target[ptr++] = val;
        }
      }
    }
  }
}

function countBitsInBytes(bytes: Uint8Array): number {
  let total = 0;
  for (let i = 0; i < bytes.length; i++) {
    let v = bytes[i];
    while (v !== 0) {
      v &= v - 1;
      total++;
    }
  }
  return total;
}

interface SerializedWorldMapState {
  version: 1;
  geoLayoutVersion?: number;
  seed: string;
  surfaceRle: string;
  subterraneanRle: string;
  discoveredEntrances: string[];
  discoveredTunnels: string[];
  discoveredHalls: string[];
  discoveredShafts: string[];
  discoveredRifts: string[];
  discoveredSocieties?: string[];
  discoveredTerritories?: string[];
  discoveredSettlements?: string[];
  markers: MapMarker[];
}

/**
 * Cartographic Navigation, Progressive Fog-of-War, Subterranean Topology Discovery & Marker Store.
 * Strictly sourced from WorldGeographicModel & deterministic subterranean geology.
 */
export class WorldMapSystem {
  public readonly world: WorldGeographicModel;
  private readonly storage: MapStorageAdapter | null;

  private readonly surfaceVisited = new Uint8Array(BITSET_BYTES);
  private readonly subterraneanVisited = new Uint8Array(BITSET_BYTES);

  private surfaceVisitedCount = 0;
  private subterraneanVisitedCount = 0;

  private readonly discoveredEntranceIds = new Set<string>();
  private readonly discoveredTunnelIds = new Set<string>();
  private readonly discoveredHallIds = new Set<string>();
  private readonly discoveredShaftIds = new Set<string>();
  private readonly discoveredRiftIds = new Set<string>();
  private readonly discoveredSocietyIds = new Set<string>();
  private readonly discoveredTerritoryIds = new Set<string>();
  private readonly discoveredSettlementIds = new Set<string>();

  private markers: MapMarker[] = [];
  private nextMarkerSeq = 1;

  private surfaceRasterCache: Uint8ClampedArray | null = null;
  private dirty = false;
  private lastPersistMs = 0;
  private changeVersion = 1;

  // Subterranean cell cache to avoid redundant feature lookups while walking
  private subCellCacheX = Number.NaN;
  private subCellCacheZ = Number.NaN;

  constructor(world: WorldGeographicModel, storage: MapStorageAdapter | null = getDefaultStorage()) {
    this.world = world;
    this.storage = storage;
    this.loadFromStorage();
  }

  public getStorageKey(): string {
    return `${STORAGE_PREFIX}${this.world.getSeed()}`;
  }

  public getChangeVersion(): number {
    return this.changeVersion;
  }

  public static worldToCell(coord: number): number {
    return clamp(Math.floor((coord + WORLD_HALF_SIZE) / MAP_CELL_SIZE), 0, MAP_GRID_DIM - 1);
  }

  public static cellToWorldCenter(cellIdx: number): number {
    return -WORLD_HALF_SIZE + (cellIdx + 0.5) * MAP_CELL_SIZE;
  }

  public isSurfaceCellExplored(cx: number, cz: number): boolean {
    if (cx < 0 || cx >= MAP_GRID_DIM || cz < 0 || cz >= MAP_GRID_DIM) return false;
    const idx = cz * MAP_GRID_DIM + cx;
    return (this.surfaceVisited[idx >> 3] & (1 << (idx & 7))) !== 0;
  }

  public isSubterraneanCellExplored(cx: number, cz: number): boolean {
    if (cx < 0 || cx >= MAP_GRID_DIM || cz < 0 || cz >= MAP_GRID_DIM) return false;
    const idx = cz * MAP_GRID_DIM + cx;
    return (this.subterraneanVisited[idx >> 3] & (1 << (idx & 7))) !== 0;
  }

  public isSurfacePointExplored(wx: number, wz: number): boolean {
    return this.isSurfaceCellExplored(
      WorldMapSystem.worldToCell(wx),
      WorldMapSystem.worldToCell(wz),
    );
  }

  public isSubterraneanPointExplored(wx: number, wz: number): boolean {
    return this.isSubterraneanCellExplored(
      WorldMapSystem.worldToCell(wx),
      WorldMapSystem.worldToCell(wz),
    );
  }

  private markCell(
    bytes: Uint8Array,
    cx: number,
    cz: number,
    isSurface: boolean,
  ): boolean {
    const idx = cz * MAP_GRID_DIM + cx;
    const byteIdx = idx >> 3;
    const mask = 1 << (idx & 7);
    if ((bytes[byteIdx] & mask) !== 0) return false;
    bytes[byteIdx] |= mask;
    if (isSurface) {
      this.surfaceVisitedCount++;
    } else {
      this.subterraneanVisitedCount++;
    }
    return true;
  }

  private revealCircle(wx: number, wz: number, radiusMeters: number, isSurface: boolean): boolean {
    const minCx = WorldMapSystem.worldToCell(wx - radiusMeters);
    const maxCx = WorldMapSystem.worldToCell(wx + radiusMeters);
    const minCz = WorldMapSystem.worldToCell(wz - radiusMeters);
    const maxCz = WorldMapSystem.worldToCell(wz + radiusMeters);
    const rSq = radiusMeters * radiusMeters;
    const targetBytes = isSurface ? this.surfaceVisited : this.subterraneanVisited;

    let changed = false;
    for (let cz = minCz; cz <= maxCz; cz++) {
      const centerZ = WorldMapSystem.cellToWorldCenter(cz);
      const dz = centerZ - wz;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const centerX = WorldMapSystem.cellToWorldCenter(cx);
        const dx = centerX - wx;
        if (dx * dx + dz * dz <= rSq) {
          if (this.markCell(targetBytes, cx, cz, isSurface)) {
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  /**
   * Records explorer or low-altitude camera presence and updates progressive fog-of-war.
   * High orbital altitude (> 220m above terrain) never clears unexplored fog.
   */
  public recordObserverPosition(input: {
    x: number;
    y: number;
    z: number;
    mode: 'character' | 'aerial';
    surfaceElevation?: number;
    nowMs?: number;
  }): boolean {
    if (
      input.x < -WORLD_HALF_SIZE - 128 ||
      input.x > WORLD_HALF_SIZE + 128 ||
      input.z < -WORLD_HALF_SIZE - 128 ||
      input.z > WORLD_HALF_SIZE + 128
    ) {
      return false;
    }

    const surfElev = input.surfaceElevation ?? this.world.getElevationAt(input.x, input.z);
    const altAboveTerrain = input.y - surfElev;
    let changed = false;

    // 1. Surface exploration: character near surface OR aerial camera flying below 220m
    if (altAboveTerrain >= -4.5 && (input.mode === 'character' || altAboveTerrain <= 220)) {
      const surfaceRadius = input.mode === 'character' ? 112 : 128;
      if (this.revealCircle(input.x, input.z, surfaceRadius, true)) {
        changed = true;
      }
      // Discover surface cave mouths only when explorer gets close to the real opening
      if (this.discoverNearbyEntrances(input.x, input.y, input.z, 42)) {
        changed = true;
      }
      // Discover nearby settlements, territories, and societies progressively as explorer visits them
      if (this.discoverNearbyCivilizations(input.x, input.z, surfaceRadius + 40)) {
        changed = true;
      }
    }

    // 2. Subterranean exploration: strictly when inside a cave mouth or below terrain roof
    const isUnderground = altAboveTerrain < -2.2;
    if (isUnderground) {
      if (this.revealCircle(input.x, input.z, 56, false)) {
        changed = true;
      }
      if (this.discoverSubterraneanFeaturesAround(input.x, input.y, input.z, 60)) {
        changed = true;
      }
    }

    if (changed) {
      this.dirty = true;
      this.changeVersion++;
      const now = input.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (now - this.lastPersistMs > 1500) {
        this.saveToStorage(now);
      }
    }
    return changed;
  }

  private discoverNearbyEntrances(wx: number, wy: number, wz: number, radius: number): boolean {
    const q = querySubterraneanFeaturesInBounds(
      wx - radius,
      wx + radius,
      wz - radius,
      wz + radius,
      this.world.tectonics,
    );
    let changed = false;
    for (let i = 0; i < q.entrances.length; i++) {
      const ent = q.entrances[i];
      const dOut = Math.hypot(wx - ent.mouthX, wz - ent.mouthZ);
      const dIn = Math.hypot(wx - ent.endX, wz - ent.endZ);
      if (Math.min(dOut, dIn) <= radius && Math.abs(wy - ent.mouthY) <= 45) {
        if (!this.discoveredEntranceIds.has(ent.id)) {
          this.discoveredEntranceIds.add(ent.id);
          changed = true;
        }
        // If physically right inside the throat, also mark the mouth on the subterranean map
        if (dIn <= 22 || dOut <= 14) {
          if (this.revealCircle(ent.endX, ent.endZ, 28, false)) {
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  private discoverNearbyCivilizations(wx: number, wz: number, radius: number): boolean {
    const civMgr = this.world.getCivilizations();
    const res = civMgr.queryAtPoint(wx, wz, radius);
    let changed = false;

    for (let i = 0; i < res.territories.length; i++) {
      const t = res.territories[i];
      if (!this.discoveredTerritoryIds.has(t.id)) {
        this.discoveredTerritoryIds.add(t.id);
        changed = true;
      }
      if (!this.discoveredSocietyIds.has(t.ownerSocietyId)) {
        this.discoveredSocietyIds.add(t.ownerSocietyId);
        changed = true;
      }
    }

    for (let i = 0; i < res.nearbySettlements.length; i++) {
      const st = res.nearbySettlements[i];
      if (!this.discoveredSettlementIds.has(st.id)) {
        this.discoveredSettlementIds.add(st.id);
        changed = true;
      }
      if (!this.discoveredTerritoryIds.has(st.territoryId)) {
        this.discoveredTerritoryIds.add(st.territoryId);
        changed = true;
      }
      if (!this.discoveredSocietyIds.has(st.societyId)) {
        this.discoveredSocietyIds.add(st.societyId);
        changed = true;
      }
    }

    return changed;
  }

  private discoverSubterraneanFeaturesAround(
    wx: number,
    wy: number,
    wz: number,
    radius: number,
  ): boolean {
    const q = querySubterraneanFeaturesInBounds(
      wx - radius,
      wx + radius,
      wz - radius,
      wz + radius,
      this.world.tectonics,
    );
    let changed = false;

    for (let i = 0; i < q.entrances.length; i++) {
      const ent = q.entrances[i];
      if (!this.discoveredEntranceIds.has(ent.id)) {
        this.discoveredEntranceIds.add(ent.id);
        changed = true;
      }
    }

    for (let i = 0; i < q.tunnels.length; i++) {
      const seg = q.tunnels[i];
      const segId = getTunnelId(seg);
      if (wy < seg.minY - 12 || wy > seg.maxY + 12 || this.discoveredTunnelIds.has(segId)) {
        continue;
      }
      let minHorizSq = Infinity;
      for (let s = 0; s <= 4; s++) {
        const t = s * 0.25;
        const u = 1 - t;
        const sx = u * u * seg.x0 + 2 * u * t * seg.cx + t * t * seg.x1;
        const sz = u * u * seg.z0 + 2 * u * t * seg.cz + t * t * seg.z1;
        const dSq = (wx - sx) * (wx - sx) + (wz - sz) * (wz - sz);
        if (dSq < minHorizSq) minHorizSq = dSq;
      }
      const maxHitR = seg.radiusXZ + 34;
      if (minHorizSq <= maxHitR * maxHitR) {
        this.discoveredTunnelIds.add(segId);
        changed = true;
      }
    }

    for (let i = 0; i < q.halls.length; i++) {
      const h = q.halls[i];
      const dist = Math.hypot(wx - h.centerX, wz - h.centerZ);
      if (
        dist <= h.radiusXZ + radius * 0.5 &&
        wy >= h.minY - 14 &&
        wy <= h.maxY + 14 &&
        !this.discoveredHallIds.has(h.id)
      ) {
        this.discoveredHallIds.add(h.id);
        changed = true;
      }
    }

    for (let i = 0; i < q.shafts.length; i++) {
      const sh = q.shafts[i];
      const dist = Math.hypot(wx - sh.centerX, wz - sh.centerZ);
      if (
        dist <= sh.radius + radius * 0.6 &&
        wy >= sh.minY - 16 &&
        wy <= sh.maxY + 16 &&
        !this.discoveredShaftIds.has(sh.id)
      ) {
        this.discoveredShaftIds.add(sh.id);
        changed = true;
      }
    }

    for (let i = 0; i < q.rifts.length; i++) {
      const rf = q.rifts[i];
      if (wy < rf.minY - 14 || wy > rf.maxY + 14 || this.discoveredRiftIds.has(rf.id)) {
        continue;
      }
      const vx = rf.x1 - rf.x0;
      const vz = rf.z1 - rf.z0;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 1e-6 ? clamp(((wx - rf.x0) * vx + (wz - rf.z0) * vz) / lenSq, 0, 1) : 0;
      const dist = Math.hypot(wx - (rf.x0 + vx * t), wz - (rf.z0 + vz * t));
      if (dist <= rf.halfWidth + 28) {
        this.discoveredRiftIds.add(rf.id);
        changed = true;
      }
    }

    return changed;
  }

  public getStats(): MapExplorationStats {
    return {
      surfaceExploredCells: this.surfaceVisitedCount,
      subterraneanExploredCells: this.subterraneanVisitedCount,
      totalGridCells: MAP_TOTAL_CELLS,
      surfacePercent: Number(((this.surfaceVisitedCount / MAP_TOTAL_CELLS) * 100).toFixed(2)),
      subterraneanPercent: Number(
        ((this.subterraneanVisitedCount / MAP_TOTAL_CELLS) * 100).toFixed(2),
      ),
      discoveredEntranceCount: this.discoveredEntranceIds.size,
      discoveredHallCount: this.discoveredHallIds.size,
      discoveredShaftCount: this.discoveredShaftIds.size,
      discoveredSocietyCount: this.discoveredSocietyIds.size,
      discoveredSettlementCount: this.discoveredSettlementIds.size,
      markerCount: this.markers.length,
    };
  }

  public getMarkers(layer?: MapLayerMode): readonly MapMarker[] {
    if (!layer) return this.markers;
    return this.markers.filter((m) => m.layer === layer);
  }

  public createMarker(input: {
    name: string;
    category: MapMarkerCategory;
    layer: MapLayerMode;
    x: number;
    y: number;
    z: number;
  }): MapMarker {
    const cleanName = input.name.trim() || MAP_MARKER_CATEGORY_BY_ID[input.category].label;
    const marker: MapMarker = {
      id: `mk_${Date.now().toString(36)}_${this.nextMarkerSeq++}`,
      name: cleanName.slice(0, 48),
      category: input.category,
      layer: input.layer,
      x: Math.round(clamp(input.x, -WORLD_HALF_SIZE, WORLD_HALF_SIZE)),
      y: Math.round(input.y),
      z: Math.round(clamp(input.z, -WORLD_HALF_SIZE, WORLD_HALF_SIZE)),
      createdAt: Date.now(),
    };
    this.markers = [...this.markers, marker];
    this.dirty = true;
    this.changeVersion++;
    this.saveToStorage();
    return marker;
  }

  public renameMarker(markerId: string, nextName: string): MapMarker | null {
    const trimmed = nextName.trim().slice(0, 48);
    if (!trimmed) return null;
    let updated: MapMarker | null = null;
    this.markers = this.markers.map((m) => {
      if (m.id === markerId) {
        updated = { ...m, name: trimmed };
        return updated;
      }
      return m;
    });
    if (updated) {
      this.dirty = true;
      this.changeVersion++;
      this.saveToStorage();
    }
    return updated;
  }

  public updateMarkerCategory(markerId: string, category: MapMarkerCategory): MapMarker | null {
    let updated: MapMarker | null = null;
    this.markers = this.markers.map((m) => {
      if (m.id === markerId) {
        updated = { ...m, category };
        return updated;
      }
      return m;
    });
    if (updated) {
      this.dirty = true;
      this.changeVersion++;
      this.saveToStorage();
    }
    return updated;
  }

  public deleteMarker(markerId: string): boolean {
    const next = this.markers.filter((m) => m.id !== markerId);
    if (next.length === this.markers.length) return false;
    this.markers = next;
    this.dirty = true;
    this.changeVersion++;
    this.saveToStorage();
    return true;
  }

  public sampleTelemetryAt(x: number, y: number, z: number, yawDeg = 0): MapPlayerTelemetry {
    const geo = this.world.sampleAt(x, z);
    const eco = this.world.sampleEcosystemAt(x, z);
    const water = this.world.sampleWaterAt(x, z, 0, geo.elevation);
    const depthBelowSurface = Math.max(0, geo.elevation - y);
    const isUnderground = y < geo.elevation - 2.2;
    const continentName =
      geo.continentIndex >= 0 ? this.world.getContinents()[geo.continentIndex]?.name ?? null : null;

    let biomeLabel = ECOSYSTEM_LABELS[eco.primary];
    if (water.hasWater) {
      if (water.waterType === 'ocean') biomeLabel = 'Oceano Aberto';
      else if (water.waterType === 'sea') biomeLabel = 'Mar Costeiro';
      else if (water.waterType === 'river') biomeLabel = 'Rio';
      else if (water.waterType === 'lake') biomeLabel = 'Lago';
      else if (water.waterType === 'waterfall') biomeLabel = 'Cachoeira';
      else if (water.waterType === 'marsh') biomeLabel = 'Pântano';
    } else if (geo.isOcean) {
      biomeLabel = 'Oceano Aberto';
    }

    const subLayer = isUnderground ? resolveSubterraneanLayer(y, geo.elevation) : null;

    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      z: Number(z.toFixed(1)),
      yawDeg,
      surfaceElevation: Number(geo.elevation.toFixed(1)),
      depthBelowSurface: Number(depthBelowSurface.toFixed(1)),
      isUnderground,
      continentName,
      biomeLabel,
      landformLabel: LANDFORM_LABELS[geo.landform],
      subterraneanLayer: subLayer,
      subterraneanLayerLabel: subLayer ? SUBTERRANEAN_LAYER_LABELS[subLayer] : null,
    };
  }

  /**
   * Lazily builds and caches the 512x512 world surface cartography RGBA raster from real geography,
   * ecosystems, relief hillshading, and inland hydrology.
   */
  public getSurfaceCartographyBuffer(): Uint8ClampedArray {
    if (this.surfaceRasterCache) return this.surfaceRasterCache;

    const res = SURFACE_CARTOGRAPHY_RES;
    const rgba = new Uint8ClampedArray(res * res * 4);
    const step = WORLD_SIZE / res; // 16m per pixel
    const elevGrid = new Float32Array(res * res);

    for (let pz = 0; pz < res; pz++) {
      const wz = -WORLD_HALF_SIZE + (pz + 0.5) * step;
      for (let px = 0; px < res; px++) {
        const wx = -WORLD_HALF_SIZE + (px + 0.5) * step;
        elevGrid[pz * res + px] = this.world.getElevationAt(wx, wz);
      }
    }

    for (let pz = 0; pz < res; pz++) {
      const wz = -WORLD_HALF_SIZE + (pz + 0.5) * step;
      const pzN = Math.max(0, pz - 1);
      const pzS = Math.min(res - 1, pz + 1);
      for (let px = 0; px < res; px++) {
        const wx = -WORLD_HALF_SIZE + (px + 0.5) * step;
        const idx = pz * res + px;
        const elev = elevGrid[idx];
        const pxW = Math.max(0, px - 1);
        const pxE = Math.min(res - 1, px + 1);
        const gx = (elevGrid[pz * res + pxE] - elevGrid[pz * res + pxW]) / (2 * step);
        const gz = (elevGrid[pzS * res + px] - elevGrid[pzN * res + px]) / (2 * step);

        // NW directional relief hillshading
        const shade = clamp(0.92 + (-gx * 0.68 - gz * 0.62) * 1.15, 0.56, 1.24);

        const geo = this.world.sampleAt(wx, wz);
        const water = this.world.sampleWaterAt(wx, wz, 0, elev);
        let r = 40;
        let g = 80;
        let b = 120;

        if (water.hasWater && (water.waterType === 'ocean' || water.waterType === 'sea' || geo.isOcean)) {
          const depth = Math.max(0, SEA_LEVEL - elev);
          const sc = water.shallowColor;
          const dc = water.deepColor;
          if (depth < 16) {
            const t = depth / 16;
            const shallowR = sc[0] * 220;
            const shallowG = sc[1] * 238;
            const shallowB = sc[2] * 244;
            const midR = sc[0] * 140 + 6;
            const midG = sc[1] * 170 + 18;
            const midB = sc[2] * 205 + 24;
            r = shallowR * (1 - t) + midR * t;
            g = shallowG * (1 - t) + midG * t;
            b = shallowB * (1 - t) + midB * t;
          } else {
            const t = clamp((depth - 16) / 115, 0, 1);
            const midR = sc[0] * 140 + 6;
            const midG = sc[1] * 170 + 18;
            const midB = sc[2] * 205 + 24;
            const deepR = dc[0] * 480;
            const deepG = dc[1] * 410;
            const deepB = dc[2] * 355;
            r = midR * (1 - t) + deepR * t;
            g = midG * (1 - t) + deepG * t;
            b = midB * (1 - t) + deepB * t;
          }
          // Subtle submarine relief shading for trenches & ridges
          const subShade = clamp(0.95 + (-gx - gz) * 0.35, 0.8, 1.12);
          r *= subShade;
          g *= subShade;
          b *= subShade;
        } else if (water.hasWater && water.waterType !== 'marsh') {
          // Inland river, lake, or waterfall using regional water palette
          r = water.waterType === 'waterfall' ? 132 : water.shallowColor[0] * 240 + 18;
          g = water.waterType === 'waterfall' ? 216 : water.shallowColor[1] * 215 + 18;
          b = water.waterType === 'waterfall' ? 245 : water.shallowColor[2] * 235 + 32;
        } else {
          const eco = this.world.sampleEcosystemAt(wx, wz);
          const gt = eco.groundTint;
          // Lift stylized eco ground tint into readable cartographic relief palette
          r = (gt[0] * 180 + 36) * shade;
          g = (gt[1] * 180 + 36) * shade;
          b = (gt[2] * 180 + 32) * shade;

          if (water.hasWater && water.waterType === 'marsh') {
            r = r * 0.55 + 46 * 0.45;
            g = g * 0.55 + 106 * 0.45;
            b = b * 0.55 + 88 * 0.45;
          } else if (geo.surfaceMaterial === 9 || geo.isHydrothermal) {
            // Discrete dark volcanic crater fissures / subtle hydrothermal mineral vents (no giant orange block)
            r = (geo.isHydrothermal ? 132 : 112) * shade;
            g = (geo.isHydrothermal ? 96 : 68) * shade;
            b = (geo.isHydrothermal ? 64 : 52) * shade;
          } else if (geo.landform === 'coastline' && elev < 4.5 && geo.continentIndex !== 4) {
            r = 216 * shade;
            g = 194 * shade;
            b = 140 * shade;
          } else if (geo.continentIndex === 4) {
            // Skarnhal Fiordes: crisp snowfields, dark exposed granite ridges/cliffs & sheltered boreal pockets
            const slopeMag = Math.hypot(gx, gz);
            if (slopeMag > 0.34 || (elev < 4.2 && elev >= 0.4)) {
              r = 92 * shade;
              g = 104 * shade;
              b = 122 * shade;
            } else if (elev > 9.5 || eco.primary === 'alpine_tundra') {
              const snowT = clamp((elev - 7) / 22, 0.72, 1);
              r = r * (1 - snowT) + 238 * snowT * shade;
              g = g * (1 - snowT) + 245 * snowT * shade;
              b = b * (1 - snowT) + 252 * snowT * shade;
            } else {
              // Deep boreal taiga evergreen pockets
              r = 54 * shade;
              g = 104 * shade;
              b = 70 * shade;
            }
          } else if (elev > (eco.temperature < 0.25 ? 105 : 142)) {
            const snowStart = eco.temperature < 0.25 ? 105 : 142;
            const snowT = clamp((elev - snowStart) / 48, 0.35, 1);
            r = r * (1 - snowT) + 232 * snowT * shade;
            g = g * (1 - snowT) + 240 * snowT * shade;
            b = b * (1 - snowT) + 249 * snowT * shade;
          } else if (geo.continentIndex === 2 && (elev > 38 || eco.primary === 'arid_scrub')) {
            // Orodun terracotta plateau & arid escarpments
            r = r * 0.5 + 198 * 0.5 * shade;
            g = g * 0.5 + 122 * 0.5 * shade;
            b = b * 0.5 + 68 * 0.5 * shade;
          } else if (geo.volcanicActivity > 0.28) {
            // Cooled basalt / volcanic ash cones & dark crags
            const vMix = clamp((geo.volcanicActivity - 0.24) * 1.4, 0.35, 0.85);
            r = r * (1 - vMix) + 66 * vMix * shade;
            g = g * (1 - vMix) + 56 * vMix * shade;
            b = b * (1 - vMix) + 60 * vMix * shade;
          }
        }

        const out = idx * 4;
        rgba[out] = clamp(Math.round(r), 0, 255);
        rgba[out + 1] = clamp(Math.round(g), 0, 255);
        rgba[out + 2] = clamp(Math.round(b), 0, 255);
        rgba[out + 3] = 255;
      }
    }

    this.surfaceRasterCache = rgba;
    return rgba;
  }

  /**
   * Returns ONLY discovered subterranean features and aquifers intersecting explored underground cells.
   * Never reveals undiscovered caves or hidden underground passages.
   */
  public getDiscoveredSubterraneanSnapshot(): DiscoveredSubterraneanSnapshot {
    const entrances: SurfaceCaveEntrance[] = [];
    const tunnels: TunnelSegment[] = [];
    const halls: GrandHallFeature[] = [];
    const shafts: VerticalShaftFeature[] = [];
    const rifts: VerticalRiftFeature[] = [];
    const aquiferSpots: { x: number; z: number; depth: number; label: string }[] = [];

    if (
      this.discoveredEntranceIds.size === 0 &&
      this.discoveredTunnelIds.size === 0 &&
      this.discoveredHallIds.size === 0 &&
      this.discoveredShaftIds.size === 0 &&
      this.discoveredRiftIds.size === 0 &&
      this.subterraneanVisitedCount === 0
    ) {
      return { entrances, tunnels, halls, shafts, rifts, aquiferSpots };
    }

    // Determine bounding box of explored subterranean cells to query macro cells lazily
    let minCx = MAP_GRID_DIM;
    let maxCx = -1;
    let minCz = MAP_GRID_DIM;
    let maxCz = -1;

    for (let cz = 0; cz < MAP_GRID_DIM; cz++) {
      for (let cx = 0; cx < MAP_GRID_DIM; cx++) {
        if (this.isSubterraneanCellExplored(cx, cz)) {
          if (cx < minCx) minCx = cx;
          if (cx > maxCx) maxCx = cx;
          if (cz < minCz) minCz = cz;
          if (cz > maxCz) maxCz = cz;
        }
      }
    }

    // Also include bounds of spawn landmarks if an entrance was discovered before entering deep
    if (this.discoveredEntranceIds.size > 0) {
      const lm = this.world.getSubterraneanLandmarks();
      const ex = WorldMapSystem.worldToCell(lm.surfaceEntrance.outsideX);
      const ez = WorldMapSystem.worldToCell(lm.surfaceEntrance.outsideZ);
      minCx = Math.min(minCx, ex);
      maxCx = Math.max(maxCx, ex);
      minCz = Math.min(minCz, ez);
      maxCz = Math.max(maxCz, ez);
    }

    if (maxCx < minCx || maxCz < minCz) {
      return { entrances, tunnels, halls, shafts, rifts, aquiferSpots };
    }

    const minWx = WorldMapSystem.cellToWorldCenter(minCx) - 160;
    const maxWx = WorldMapSystem.cellToWorldCenter(maxCx) + 160;
    const minWz = WorldMapSystem.cellToWorldCenter(minCz) - 160;
    const maxWz = WorldMapSystem.cellToWorldCenter(maxCz) + 160;

    const q = querySubterraneanFeaturesInBounds(
      minWx,
      maxWx,
      minWz,
      maxWz,
      this.world.tectonics,
    );

    const seenEnt = new Set<string>();
    for (let i = 0; i < q.entrances.length; i++) {
      const e = q.entrances[i];
      if (!seenEnt.has(e.id) && this.discoveredEntranceIds.has(e.id)) {
        seenEnt.add(e.id);
        entrances.push(e);
      }
    }

    const seenTun = new Set<string>();
    for (let i = 0; i < q.tunnels.length; i++) {
      const t = q.tunnels[i];
      const tid = getTunnelId(t);
      const midX = 0.25 * t.x0 + 0.5 * t.cx + 0.25 * t.x1;
      const midZ = 0.25 * t.z0 + 0.5 * t.cz + 0.25 * t.z1;
      if (
        !seenTun.has(tid) &&
        (this.discoveredTunnelIds.has(tid) || this.isSubterraneanPointExplored(midX, midZ))
      ) {
        seenTun.add(tid);
        tunnels.push(t);
      }
    }

    const seenHall = new Set<string>();
    for (let i = 0; i < q.halls.length; i++) {
      const h = q.halls[i];
      if (
        !seenHall.has(h.id) &&
        (this.discoveredHallIds.has(h.id) || this.isSubterraneanPointExplored(h.centerX, h.centerZ))
      ) {
        seenHall.add(h.id);
        halls.push(h);
        if (h.abyssFissure) {
          aquiferSpots.push({
            x: h.abyssFissure.x,
            z: h.abyssFissure.z,
            depth: h.abyssFissure.depth,
            label: 'Fissura Abissal / Aquífero',
          });
        }
      }
    }

    const seenShaft = new Set<string>();
    for (let i = 0; i < q.shafts.length; i++) {
      const s = q.shafts[i];
      if (
        !seenShaft.has(s.id) &&
        (this.discoveredShaftIds.has(s.id) || this.isSubterraneanPointExplored(s.centerX, s.centerZ))
      ) {
        seenShaft.add(s.id);
        shafts.push(s);
      }
    }

    const seenRift = new Set<string>();
    for (let i = 0; i < q.rifts.length; i++) {
      const r = q.rifts[i];
      if (
        !seenRift.has(r.id) &&
        (this.discoveredRiftIds.has(r.id) ||
          this.isSubterraneanPointExplored((r.x0 + r.x1) * 0.5, (r.z0 + r.z1) * 0.5))
      ) {
        seenRift.add(r.id);
        rifts.push(r);
      }
    }

    void this.subCellCacheX;
    void this.subCellCacheZ;
    void getMacroSubterraneanCell;

    return { entrances, tunnels, halls, shafts, rifts, aquiferSpots };
  }

  public getDiscoveredEntrancesForSurface(): SurfaceCaveEntrance[] {
    if (this.discoveredEntranceIds.size === 0) return [];
    const snap = this.getDiscoveredSubterraneanSnapshot();
    return snap.entrances;
  }

  /**
   * Returns ONLY civilizations, territories, and settlements discovered by exploration.
   * Never exposes undiscovered societies across unexplored fog-of-war.
   */
  public getDiscoveredCivilizationSnapshot(): DiscoveredCivilizationSnapshot {
    if (
      this.discoveredSocietyIds.size === 0 &&
      this.discoveredTerritoryIds.size === 0 &&
      this.discoveredSettlementIds.size === 0
    ) {
      return { societies: [], territories: [], settlements: [] };
    }

    const civMgr = this.world.getCivilizations();
    const societies: CivilizationRecord[] = [];
    const territories: TerritoryZone[] = [];
    const settlements: SettlementRecord[] = [];

    for (const s of civMgr.getSocieties()) {
      if (this.discoveredSocietyIds.has(s.id)) {
        societies.push(s);
      }
    }
    for (const t of civMgr.getTerritories()) {
      if (
        this.discoveredTerritoryIds.has(t.id) ||
        this.isSurfacePointExplored(t.anchorX, t.anchorZ)
      ) {
        territories.push(t);
      }
    }
    for (const st of civMgr.getSettlements()) {
      if (
        this.discoveredSettlementIds.has(st.id) ||
        this.isSurfacePointExplored(st.x, st.z)
      ) {
        settlements.push(st);
      }
    }

    return { societies, territories, settlements };
  }

  public saveToStorage(nowMs?: number): void {
    if (!this.storage) return;
    const payload: SerializedWorldMapState = {
      version: 1,
      seed: this.world.getSeed(),
      surfaceRle: encodeBitsetRle(this.surfaceVisited),
      subterraneanRle: encodeBitsetRle(this.subterraneanVisited),
      discoveredEntrances: Array.from(this.discoveredEntranceIds),
      discoveredTunnels: Array.from(this.discoveredTunnelIds),
      discoveredHalls: Array.from(this.discoveredHallIds),
      discoveredShafts: Array.from(this.discoveredShaftIds),
      discoveredRifts: Array.from(this.discoveredRiftIds),
      discoveredSocieties: Array.from(this.discoveredSocietyIds),
      discoveredTerritories: Array.from(this.discoveredTerritoryIds),
      discoveredSettlements: Array.from(this.discoveredSettlementIds),
      markers: this.markers,
    };
    try {
      this.storage.setItem(this.getStorageKey(), JSON.stringify(payload));
      this.dirty = false;
      this.lastPersistMs =
        nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    } catch {
      // Ignore storage quota errors gracefully
    }
  }

  public flushPersistence(): void {
    if (this.dirty) {
      this.saveToStorage();
    }
  }

  private loadFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.getStorageKey());
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SerializedWorldMapState>;
      if (parsed.version !== 1 || parsed.seed !== this.world.getSeed()) return;

      if (typeof parsed.surfaceRle === 'string') {
        decodeBitsetRle(parsed.surfaceRle, this.surfaceVisited);
        this.surfaceVisitedCount = countBitsInBytes(this.surfaceVisited);
      }
      if (typeof parsed.subterraneanRle === 'string') {
        decodeBitsetRle(parsed.subterraneanRle, this.subterraneanVisited);
        this.subterraneanVisitedCount = countBitsInBytes(this.subterraneanVisited);
      }

      if (Array.isArray(parsed.discoveredEntrances)) {
        parsed.discoveredEntrances.forEach((id) => this.discoveredEntranceIds.add(id));
      }
      if (Array.isArray(parsed.discoveredTunnels)) {
        parsed.discoveredTunnels.forEach((id) => this.discoveredTunnelIds.add(id));
      }
      if (Array.isArray(parsed.discoveredHalls)) {
        parsed.discoveredHalls.forEach((id) => this.discoveredHallIds.add(id));
      }
      if (Array.isArray(parsed.discoveredShafts)) {
        parsed.discoveredShafts.forEach((id) => this.discoveredShaftIds.add(id));
      }
      if (Array.isArray(parsed.discoveredRifts)) {
        parsed.discoveredRifts.forEach((id) => this.discoveredRiftIds.add(id));
      }
      if (Array.isArray(parsed.discoveredSocieties)) {
        parsed.discoveredSocieties.forEach((id) => this.discoveredSocietyIds.add(id));
      }
      if (Array.isArray(parsed.discoveredTerritories)) {
        parsed.discoveredTerritories.forEach((id) => this.discoveredTerritoryIds.add(id));
      }
      if (Array.isArray(parsed.discoveredSettlements)) {
        parsed.discoveredSettlements.forEach((id) => this.discoveredSettlementIds.add(id));
      }

      if (Array.isArray(parsed.markers)) {
        this.markers = parsed.markers.filter(
          (m): m is MapMarker =>
            Boolean(m) &&
            typeof m.id === 'string' &&
            typeof m.name === 'string' &&
            typeof m.x === 'number' &&
            typeof m.y === 'number' &&
            typeof m.z === 'number' &&
            (m.layer === 'surface' || m.layer === 'subterranean') &&
            m.category in MAP_MARKER_CATEGORY_BY_ID,
        );
      }
      this.changeVersion++;
    } catch {
      // Ignore malformed stored map JSON cleanly
    }
  }
}
