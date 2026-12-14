import {
  ArchipelagoDescriptor,
  buildMacroTectonicModel,
  ContinentDescriptor,
  MacroTectonicModel,
} from './continentGenerator';
import { EcosystemSample, evaluateEcosystem } from './ecosystemGenerator';
import {
  GeoSample,
  getWorldHydrologyModel,
  sampleElevationAt,
  sampleGeography,
  sampleWaterAtPoint,
} from './geologyGenerator';
import { WaterVolumeSample, WorldHydrologyModel } from './hydrologyGenerator';
import {
  getSubterraneanLandmarks,
  isNearSurfaceCaveOpening,
  SubterraneanLandmarks,
} from './subterraneanGenerator';
import { VegetationModificationStore } from './vegetationPlacement';
import {
  CivilizationStorageAdapter,
  CivilizationWorldManager,
} from '../civilization/civilizationSimulation';
import type { FreeBuildPavingData, WorldProfile } from '../learning/freeBuildTypes';
import { PEDRALVA_DEFAULT_ANCHOR } from '../civilization/burghRoadNetwork';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  createWorldConfig,
  DEFAULT_WORLD_SEED,
  LandformType,
  SECTION_SIZE,
  VoxelMaterialId,
  WorldConfig,
} from './worldConfig';
import {
  migrateLegacy16x9WorldMods,
  WORLD_GEO_LAYOUT_VERSION,
} from './worldGeoMigration';

export interface CharacterSpawnCandidate {
  x: number;
  y: number;
  z: number;
  continentIndex: number;
  continentName: string;
  landform: LandformType;
}

export interface WorldBoundsSummary {
  continentCount: number;
  archipelagoCount: number;
  trenchCount: number;
  ridgeCount: number;
  minSampledElevation: number;
  maxSampledElevation: number;
}

export interface SerializedWorldModifications {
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

const WORLD_MOD_STORAGE_PREFIX = 'mythforge_world_edits_v1:';

function getSafeWorldStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Sparse persistence store for chunk/voxel edits.
 * Preserves modifications when chunks unload, across section boundaries, and across browser sessions.
 */
export class WorldModificationStore {
  private readonly voxelEdits = new Map<string, Map<number, VoxelMaterialId>>();
  private readonly chunkEditedSections = new Map<string, Set<number>>();
  private dirty = false;

  private static chunkKey(cx: number, cy: number, cz: number): string {
    return `${cx},${cy},${cz}`;
  }

  private static colKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private static localIndex(lx: number, ly: number, lz: number): number {
    return (ly * SECTION_SIZE + lz) * CHUNK_SIZE_X + lx;
  }

  public setVoxelEdit(
    cx: number,
    cy: number,
    cz: number,
    lx: number,
    ly: number,
    lz: number,
    material: VoxelMaterialId,
  ): void {
    const key = WorldModificationStore.chunkKey(cx, cy, cz);
    let sectionEdits = this.voxelEdits.get(key);
    if (!sectionEdits) {
      sectionEdits = new Map<number, VoxelMaterialId>();
      this.voxelEdits.set(key, sectionEdits);
    }
    sectionEdits.set(WorldModificationStore.localIndex(lx, ly, lz), material);

    const cKey = WorldModificationStore.colKey(cx, cz);
    let secSet = this.chunkEditedSections.get(cKey);
    if (!secSet) {
      secSet = new Set<number>();
      this.chunkEditedSections.set(cKey, secSet);
    }
    secSet.add(cy);
    this.dirty = true;
  }

  public getSectionEdits(cx: number, cy: number, cz: number): ReadonlyMap<number, VoxelMaterialId> | null {
    return this.voxelEdits.get(WorldModificationStore.chunkKey(cx, cy, cz)) ?? null;
  }

  public getEditedSectionsForChunk(cx: number, cz: number): number[] {
    const secSet = this.chunkEditedSections.get(WorldModificationStore.colKey(cx, cz));
    if (!secSet || secSet.size === 0) return [];
    return Array.from(secSet).sort((a, b) => a - b);
  }

  public hasEdits(): boolean {
    return this.voxelEdits.size > 0;
  }

  public getEditedSectionCount(): number {
    return this.voxelEdits.size;
  }

  public getTotalEditCount(): number {
    let total = 0;
    for (const map of this.voxelEdits.values()) {
      total += map.size;
    }
    return total;
  }

  public isDirty(): boolean {
    return this.dirty;
  }

  public markClean(): void {
    this.dirty = false;
  }

  public exportSerializedState(
    seed: string,
    removedVegetationIds?: readonly string[],
    levelTargetY?: number | null,
  ): SerializedWorldModifications {
    const sections: SerializedWorldModifications['sections'] = [];
    for (const [key, map] of this.voxelEdits.entries()) {
      if (map.size === 0) continue;
      sections.push({
        key,
        entries: Array.from(map.entries()),
      });
    }
    return {
      version: 1,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      seed,
      sections,
      removedVegetationIds: removedVegetationIds ? [...removedVegetationIds] : undefined,
      levelTargetY: levelTargetY ?? null,
    };
  }

  public importSerializedState(state: SerializedWorldModifications): void {
    this.clear();
    if (!state || !Array.isArray(state.sections)) return;
    const { state: effectiveState } = migrateLegacy16x9WorldMods(state);
    for (let i = 0; i < effectiveState.sections.length; i++) {
      const sec = effectiveState.sections[i];
      if (!sec || typeof sec.key !== 'string' || !Array.isArray(sec.entries)) continue;
      const parts = sec.key.split(',');
      if (parts.length !== 3) continue;
      const cx = Number(parts[0]);
      const cy = Number(parts[1]);
      const cz = Number(parts[2]);
      if (!Number.isInteger(cx) || !Number.isInteger(cy) || !Number.isInteger(cz)) continue;

      const map = new Map<number, VoxelMaterialId>();
      for (let j = 0; j < sec.entries.length; j++) {
        const entry = sec.entries[j];
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const idx = Number(entry[0]);
        const mat = Number(entry[1]) as VoxelMaterialId;
        if (idx >= 0 && idx < CHUNK_SIZE_X * SECTION_SIZE * CHUNK_SIZE_X && mat >= 0 && mat <= 21) {
          map.set(idx, mat);
        }
      }
      if (map.size > 0) {
        this.voxelEdits.set(sec.key, map);
        const cKey = WorldModificationStore.colKey(cx, cz);
        let secSet = this.chunkEditedSections.get(cKey);
        if (!secSet) {
          secSet = new Set<number>();
          this.chunkEditedSections.set(cKey, secSet);
        }
        secSet.add(cy);
      }
    }
    this.dirty = false;
  }

  public saveToStorage(
    seed: string,
    removedVegetationIds?: readonly string[],
    levelTargetY?: number | null,
    storage: Storage | null = getSafeWorldStorage(),
    keyPrefix = WORLD_MOD_STORAGE_PREFIX,
  ): boolean {
    if (!storage) return false;
    try {
      const payload = this.exportSerializedState(seed, removedVegetationIds, levelTargetY);
      storage.setItem(`${keyPrefix}${seed}`, JSON.stringify(payload));
      this.dirty = false;
      return true;
    } catch {
      return false;
    }
  }

  public loadFromStorage(
    seed: string,
    storage: Storage | null = getSafeWorldStorage(),
    keyPrefix = WORLD_MOD_STORAGE_PREFIX,
  ): SerializedWorldModifications | null {
    if (!storage) return null;
    try {
      const raw = storage.getItem(`${keyPrefix}${seed}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SerializedWorldModifications;
      if (!parsed || parsed.seed !== seed) return null;
      const { state: migratedState, migrated } = migrateLegacy16x9WorldMods(parsed);
      this.importSerializedState(migratedState);
      if (migrated) {
        try {
          storage.setItem(`${keyPrefix}${seed}`, JSON.stringify(migratedState));
        } catch {
          // Ignore writeback quota errors cleanly
        }
      }
      return migratedState;
    } catch {
      return null;
    }
  }

  public clear(): void {
    this.voxelEdits.clear();
    this.chunkEditedSections.clear();
    this.dirty = false;
  }
}

/**
 * Pure geographic data model completely decoupled from Three.js scene objects.
 * Serves as the single source of truth for macro geography, voxel chunk generation,
 * camera collision/scale adaptation, and future biomes/hydrology/civilizations.
 */
export class WorldGeographicModel {
  public readonly config: WorldConfig;
  public readonly tectonics: MacroTectonicModel;
  public readonly worldProfile: WorldProfile;
  public readonly modifications = new WorldModificationStore();
  public readonly vegetationModifications = new VegetationModificationStore();
  private _civilizations: CivilizationWorldManager | null = null;
  private _burghStreetAnchor: { x: number; z: number } | null = null;
  private _freeBuildPaving: FreeBuildPavingData | null = null;

  constructor(seed: string = DEFAULT_WORLD_SEED, worldProfile: WorldProfile = 'exploration') {
    this.worldProfile = worldProfile;
    this.config = createWorldConfig(seed);
    this.tectonics = buildMacroTectonicModel(this.config.seed);
    if (this.config.seed === DEFAULT_WORLD_SEED && worldProfile === 'exploration') {
      const anchorGeo = this.sampleAt(PEDRALVA_DEFAULT_ANCHOR.x, PEDRALVA_DEFAULT_ANCHOR.z);
      const anchorWater = this.sampleWaterAt(
        PEDRALVA_DEFAULT_ANCHOR.x,
        PEDRALVA_DEFAULT_ANCHOR.z,
        0,
        anchorGeo.elevation,
      );
      if (!anchorGeo.isOcean && !anchorWater.hasWater && anchorGeo.elevation >= 1.5) {
        this._burghStreetAnchor = { x: PEDRALVA_DEFAULT_ANCHOR.x, z: PEDRALVA_DEFAULT_ANCHOR.z };
      }
    }
  }

  public setBurghStreetAnchor(x: number, z: number): void {
    this._burghStreetAnchor = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  }

  public clearBurghStreetAnchor(): void {
    this._burghStreetAnchor = null;
  }

  public getBurghStreetAnchor(): { x: number; z: number } | null {
    return this._burghStreetAnchor;
  }

  public setFreeBuildPaving(paving: FreeBuildPavingData | null): void {
    this._freeBuildPaving = paving;
  }

  public getFreeBuildPaving(): FreeBuildPavingData | null {
    return this._freeBuildPaving;
  }

  public getCivilizations(
    storage?: CivilizationStorageAdapter | null,
  ): CivilizationWorldManager {
    if (!this._civilizations) {
      this._civilizations = new CivilizationWorldManager(this, storage, this.worldProfile);
    }
    return this._civilizations;
  }

  public getSeed(): string {
    return this.config.seed;
  }

  public getContinents(): readonly ContinentDescriptor[] {
    return this.tectonics.continents;
  }

  public getArchipelagos(): readonly ArchipelagoDescriptor[] {
    return this.tectonics.archipelagos;
  }

  public sampleAt(worldX: number, worldZ: number): GeoSample {
    return sampleGeography(worldX, worldZ, this.tectonics);
  }

  public sampleEcosystemAt(worldX: number, worldZ: number): EcosystemSample {
    return evaluateEcosystem(worldX, worldZ, this.tectonics);
  }

  public getElevationAt(worldX: number, worldZ: number): number {
    return sampleElevationAt(worldX, worldZ, this.tectonics);
  }

  public getHydrology(): WorldHydrologyModel {
    return getWorldHydrologyModel(this.tectonics);
  }

  public sampleWaterAt(
    worldX: number,
    worldZ: number,
    elapsed = 0,
    terrainElev?: number,
  ): WaterVolumeSample {
    return sampleWaterAtPoint(worldX, worldZ, elapsed, this.tectonics, terrainElev);
  }

  public getSubterraneanLandmarks(): SubterraneanLandmarks {
    return getSubterraneanLandmarks(this.tectonics);
  }

  public isNearCaveOpening(worldX: number, worldZ: number, extraPad = 4): boolean {
    return isNearSurfaceCaveOpening(worldX, worldZ, this.tectonics, extraPad);
  }

  public getWaterLandmarks(): {
    riverFocus: { x: number; y: number; z: number; dirX: number; dirZ: number } | null;
    lakeFocus: { x: number; y: number; z: number; radius: number } | null;
    waterfallFocus: {
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
      dropHeight: number;
      topY: number;
    } | null;
    coastFocus: { x: number; y: number; z: number };
  } {
    const hydro = this.getHydrology();
    const r0 = hydro.rivers[0];
    const midSeg = r0 && r0.segments.length > 0 ? r0.segments[Math.floor(r0.segments.length * 0.5)] : null;
    const l0 = hydro.lakes[0] ?? null;
    const wf0 = hydro.waterfalls[0] ?? null;

    // Find scenic shallow coastline near continent 0
    const c0 = this.tectonics.continents[0];
    let coastFocus = { x: c0.centerX + c0.boundingRadius * 0.55, y: 0, z: c0.centerZ };
    for (let r = 200; r <= c0.boundingRadius * 1.1; r += 90) {
      let found = false;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const cx = c0.centerX + Math.cos(a) * r;
        const cz = c0.centerZ + Math.sin(a) * r;
        const e = this.getElevationAt(cx, cz);
        if (e >= -3.5 && e <= 1.2) {
          coastFocus = { x: cx, y: Math.max(0, e), z: cz };
          found = true;
          break;
        }
      }
      if (found) break;
    }

    return {
      riverFocus: midSeg
        ? {
            x: (midSeg.x0 + midSeg.x1) * 0.5,
            y: (midSeg.surfaceY0 + midSeg.surfaceY1) * 0.5,
            z: (midSeg.z0 + midSeg.z1) * 0.5,
            dirX: midSeg.dirX,
            dirZ: midSeg.dirZ,
          }
        : null,
      lakeFocus: l0
        ? { x: l0.centerX, y: l0.surfaceY, z: l0.centerZ, radius: Math.max(l0.radiusX, l0.radiusZ) }
        : null,
      waterfallFocus: wf0
        ? {
            x: wf0.bottomX,
            y: wf0.bottomY,
            z: wf0.bottomZ,
            dirX: wf0.dirX,
            dirZ: wf0.dirZ,
            dropHeight: wf0.dropHeight,
            topY: wf0.topY,
          }
        : null,
      coastFocus,
    };
  }

  /**
   * Computes key world landmarks for camera presets (e.g. Continental, Cordillera, Local Voxel, Trench).
   */
  public getCameraLandmarks(): {
    globalFocus: { x: number; y: number; z: number };
    continentFocus: { x: number; y: number; z: number; name: string };
    mountainFocus: { x: number; y: number; z: number };
    localFocus: { x: number; y: number; z: number };
    archipelagoFocus: { x: number; y: number; z: number; name: string };
    submarineFocus: { x: number; y: number; z: number };
  } {
    const c0 = this.tectonics.continents[0];
    const c2 = this.tectonics.continents[2] ?? c0;
    const arch = this.tectonics.archipelagos[0];
    const peakY = this.getElevationAt(c0.landmarkPeak.x, c0.landmarkPeak.z);

    // Find deepest actual trench sample across all oceanic trenches
    let bestTrench = { x: 0, y: -120, z: 0 };
    for (const trench of this.tectonics.oceanTrenches) {
      for (const pt of trench.points) {
        const y = this.getElevationAt(pt.x, pt.z);
        if (y < bestTrench.y) {
          bestTrench = { x: pt.x, y, z: pt.z };
        }
      }
    }

    // Find a scenic emergent foothill/valley spot on continent 0 (elevation 14..55m) for local voxel inspection
    let bestLocal = {
      x: c0.centerX,
      y: Math.max(8, this.getElevationAt(c0.centerX, c0.centerZ)),
      z: c0.centerZ,
    };
    for (let r = 180; r <= 780; r += 120) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        const lx = c0.centerX + Math.cos(a) * r;
        const lz = c0.centerZ + Math.sin(a) * r;
        const ly = this.getElevationAt(lx, lz);
        if (ly >= 14 && ly <= 58) {
          bestLocal = { x: lx, y: ly, z: lz };
          r = 9999;
          break;
        }
      }
    }

    return {
      globalFocus: { x: 0, y: 0, z: 0 },
      continentFocus: {
        x: c0.centerX,
        y: Math.max(0, this.getElevationAt(c0.centerX, c0.centerZ)),
        z: c0.centerZ,
        name: c0.name,
      },
      mountainFocus: {
        x: c2.landmarkPeak.x,
        y: Math.max(20, this.getElevationAt(c2.landmarkPeak.x, c2.landmarkPeak.z)),
        z: c2.landmarkPeak.z,
      },
      localFocus: bestLocal,
      archipelagoFocus: {
        x: arch.centerX,
        y: Math.max(0, peakY * 0.25),
        z: arch.centerZ,
        name: arch.name,
      },
      submarineFocus: bestTrench,
    };
  }

  /**
   * Finds a deterministic, solid, dry, gentle-slope spawn location on walkable continental terrain
   * (away from ocean water, steep cliffs, and volcanic calderas), aligned to voxel top surface.
   */
  public findCharacterSpawnPoint(): CharacterSpawnCandidate {
    let bestScore = Infinity;
    let bestCandidate: {
      x: number;
      z: number;
      continentIndex: number;
      continentName: string;
      landform: LandformType;
    } | null = null;

    const continents = this.tectonics.continents;
    for (let ci = 0; ci < continents.length; ci++) {
      const c = continents[ci];
      for (let r = 0; r <= 1200; r += 85) {
        const angleStep = r === 0 ? Math.PI * 2 : Math.PI / 6;
        for (let a = 0; a < Math.PI * 2; a += angleStep) {
          const sx = Math.floor(c.centerX + Math.cos(a) * r) + 0.5;
          const sz = Math.floor(c.centerZ + Math.sin(a) * r) + 0.5;
          const sample = this.sampleAt(sx, sz);

          const water = this.sampleWaterAt(sx, sz, 0, sample.elevation);
          if (
            sample.isOcean ||
            water.hasWater ||
            sample.elevation < 5.5 ||
            sample.elevation > 68 ||
            sample.volcanicActivity > 0.35 ||
            isNearSurfaceCaveOpening(sx, sz, this.tectonics, 14)
          ) {
            continue;
          }

          // Check surrounding dry footing & mild local slope
          let minNeighbor = sample.elevation;
          let maxNeighbor = sample.elevation;
          let wetOrCliff = false;
          for (let k = 0; k < 8; k++) {
            const na = (k / 8) * Math.PI * 2;
            const nx = sx + Math.cos(na) * 6;
            const nz = sz + Math.sin(na) * 6;
            const ne = this.getElevationAt(nx, nz);
            const nw = this.sampleWaterAt(nx, nz, 0, ne);
            if (ne < 2.2 || nw.hasWater) {
              wetOrCliff = true;
              break;
            }
            if (ne < minNeighbor) minNeighbor = ne;
            if (ne > maxNeighbor) maxNeighbor = ne;
          }
          if (wetOrCliff) continue;

          const slopeSpread = maxNeighbor - minNeighbor;
          if (slopeSpread > 7.0) continue;

          // Prefer gentle plains/valleys/foothills around 12..38m altitude
          const elevPenalty = Math.abs(sample.elevation - 22) * 0.14;
          const continentPenalty = ci * 1.5;
          const score = slopeSpread * 2.2 + elevPenalty + continentPenalty;

          if (score < bestScore) {
            bestScore = score;
            bestCandidate = {
              x: sx,
              z: sz,
              continentIndex: sample.continentIndex >= 0 ? sample.continentIndex : ci,
              continentName: c.name,
              landform: sample.landform,
            };
          }

          // Early exit when a very clean flat dry spot is found on primary continent
          if (ci === 0 && slopeSpread <= 2.2 && sample.elevation >= 10 && sample.elevation <= 38) {
            const topY = Math.round(sample.elevation) + 1;
            return {
              x: sx,
              y: topY,
              z: sz,
              continentIndex: sample.continentIndex >= 0 ? sample.continentIndex : ci,
              continentName: c.name,
              landform: sample.landform,
            };
          }
        }
      }
    }

    if (bestCandidate) {
      const topY = Math.round(this.getElevationAt(bestCandidate.x, bestCandidate.z)) + 1;
      return {
        x: bestCandidate.x,
        y: topY,
        z: bestCandidate.z,
        continentIndex: bestCandidate.continentIndex,
        continentName: bestCandidate.continentName,
        landform: bestCandidate.landform,
      };
    }

    // Ultimate deterministic fallback across macro grid
    const c0 = continents[0];
    const fx = Math.floor(c0.centerX) + 0.5;
    const fz = Math.floor(c0.centerZ) + 0.5;
    const fs = this.sampleAt(fx, fz);
    return {
      x: fx,
      y: Math.max(4, Math.round(fs.elevation) + 1),
      z: fz,
      continentIndex: 0,
      continentName: c0.name,
      landform: fs.landform,
    };
  }

  public computeSummaryProbe(): WorldBoundsSummary {
    let minE = Infinity;
    let maxE = -Infinity;
    for (let x = -3600; x <= 3600; x += 300) {
      for (let z = -3600; z <= 3600; z += 300) {
        const e = this.getElevationAt(x, z);
        if (e < minE) minE = e;
        if (e > maxE) maxE = e;
      }
    }
    return {
      continentCount: this.tectonics.continents.length,
      archipelagoCount: this.tectonics.archipelagos.length,
      trenchCount: this.tectonics.oceanTrenches.length,
      ridgeCount: this.tectonics.midOceanRidges.length,
      minSampledElevation: minE,
      maxSampledElevation: maxE,
    };
  }
}
