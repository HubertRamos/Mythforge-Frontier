import * as THREE from 'three';
import { ObstacleShape } from '../core/types';
import { EcosystemSample } from '../world/ecosystemGenerator';
import {
  ALL_VEGETATION_SPECIES,
  VEGETATION_CATALOG,
  VegetationSpeciesId,
} from '../world/vegetationCatalog';
import {
  collectVegetationObstaclesFromRecords,
  generateChunkVegetationData,
  VegetationInstanceRecord,
  VegetationModificationStore,
} from '../world/vegetationPlacement';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { createVegetationModelLibrary, VegetationModelLibrary } from './vegetationModels';

/** Super-chunk span in 16m chunks: 2x2 = 32m x 32m blocks for efficient InstancedMesh batching */
export const VEGETATION_SUPER_CHUNK_CHUNKS = 2;
export const VEGETATION_SUPER_CHUNK_METERS = CHUNK_SIZE_X * VEGETATION_SUPER_CHUNK_CHUNKS; // 32m

const NEAR_OCCLUDER_PROMOTE_RADIUS = 24.5;
const NEAR_OCCLUDER_DEMOTE_RADIUS = 28.5;

export interface VegetationStreamingStats {
  loadedSuperChunks: number;
  pendingSuperChunks: number;
  activeTrees: number;
  activeUnderstory: number;
  activeProps: number;
  activeInstancedMeshes: number;
  activeNearOccluders?: number;
  lastBuildMs: number;
}

type SuperChunkTier = 'none' | 'lod0' | 'lod1' | 'lod2';

interface BatchBinding {
  rec: VegetationInstanceRecord;
  barkMesh: THREE.InstancedMesh | null;
  folMesh: THREE.InstancedMesh | null;
  instanceIndex: number;
}

interface NearOccluderUnit {
  id: string;
  slotKey: string;
  rec: VegetationInstanceRecord;
  anchoredToVoxels: boolean;
  group: THREE.Group;
  barkMesh: THREE.InstancedMesh | null;
  folMesh: THREE.InstancedMesh | null;
}

interface SuperChunkSlot {
  key: string;
  scx: number;
  scz: number;
  x0: number;
  z0: number;
  centerX: number;
  centerZ: number;
  minY: number;
  maxY: number;
  boundingBox: THREE.Box3;
  records: VegetationInstanceRecord[];
  builtTier: SuperChunkTier;
  /** Whether records were anchored to voxel surface (+1) or smooth quadtree elevation */
  anchoredToVoxels: boolean;
  group: THREE.Group;
  meshes: THREE.InstancedMesh[];
  batchBindings: Map<string, BatchBinding>;
}

const _dummy = new THREE.Object3D();
const _identityMatrix = new THREE.Matrix4();
const _zeroScaleMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _tmpColor = new THREE.Color();
const _tmpSecColor = new THREE.Color();
const _boxCenter = new THREE.Vector3();

function superKey(scx: number, scz: number): string {
  return `${scx},${scz}`;
}

function getContinentalTintHex(
  speciesId: VegetationSpeciesId,
  continentIndex: number,
  world: WorldGeographicModel,
  isBark: boolean,
): number {
  const sp = VEGETATION_CATALOG[speciesId];
  if (isBark) return sp.barkColorHex;

  if (continentIndex >= 0) {
    const cont = world.getContinents()[continentIndex];
    if (cont && sp.regionalFoliageHex) {
      const archTint = sp.regionalFoliageHex[cont.archetype as EcosystemSample['continentArchetype']];
      if (archTint !== undefined) return archTint;
    }
  }
  return sp.foliageColorHex;
}

function writeInstanceTransform(rec: VegetationInstanceRecord, useVoxelAnchor: boolean, targetMatrix: THREE.Matrix4): void {
  const anchorY = useVoxelAnchor ? rec.y : rec.smoothY;
  _dummy.position.set(rec.x, anchorY, rec.z);
  _dummy.rotation.set(rec.tiltX, rec.yaw, rec.tiltZ);
  _dummy.scale.setScalar(rec.scale);
  _dummy.updateMatrix();
  targetMatrix.copy(_dummy.matrix);
}

/**
 * Multi-tier chunked vegetation streaming & instanced rendering manager.
 * Streams 32m x 32m super-chunks progressively around camera/character focus,
 * applying frustum culling, distance LOD transitions (LOD0 hero / LOD1 mid / LOD2 canopy),
 * individual near-player `cameraFadeUnit` promotion for OcclusionFader, and selective spatial collision queries.
 */
export class VegetationStreamingManager {
  private readonly world: WorldGeographicModel;
  private readonly modStore: VegetationModificationStore;
  private readonly lib: VegetationModelLibrary;
  private readonly rootGroup = new THREE.Group();
  private readonly nearOccludersGroup = new THREE.Group();
  private readonly superChunks = new Map<string, SuperChunkSlot>();
  private readonly nearOccluders = new Map<string, NearOccluderUnit>();
  private readonly pendingQueue: { key: string; scx: number; scz: number; distSq: number }[] = [];
  private readonly pendingSet = new Set<string>();
  private spawnExclusion: { x: number; z: number; radius: number } | undefined;

  public stats: VegetationStreamingStats = {
    loadedSuperChunks: 0,
    pendingSuperChunks: 0,
    activeTrees: 0,
    activeUnderstory: 0,
    activeProps: 0,
    activeInstancedMeshes: 0,
    activeNearOccluders: 0,
    lastBuildMs: 0,
  };

  constructor(
    world: WorldGeographicModel,
    scene: THREE.Scene,
    modStore: VegetationModificationStore,
    maxAnisotropy = 4,
    spawnExclusion?: { x: number; z: number; radius: number },
  ) {
    this.world = world;
    this.modStore = modStore;
    this.spawnExclusion = spawnExclusion;
    this.lib = createVegetationModelLibrary(maxAnisotropy);

    this.rootGroup.name = 'ProceduralVegetationRoot';
    // Prevent camera environment raycasts from fading entire InstancedMesh forests or triggering false 1P mode inside leaves
    this.rootGroup.userData.cameraNoFade = true;
    this.rootGroup.userData.cameraEnvIgnore = true;
    scene.add(this.rootGroup);

    this.nearOccludersGroup.name = 'NearVegetationOccluders';
    // Inspected selectively by SceneCameraEnvironment for per-tree/per-boulder OcclusionFader raycasts
    this.nearOccludersGroup.userData.cameraFadeContainer = true;
    this.nearOccludersGroup.visible = false;
    scene.add(this.nearOccludersGroup);
  }

  public setSpawnExclusion(exclusion?: { x: number; z: number; radius: number }): void {
    this.spawnExclusion = exclusion;
  }

  public getNearOccluderObjects(): readonly THREE.Object3D[] {
    return this.nearOccludersGroup.children;
  }

  /**
   * Queries selective solid vegetation obstacles for character/entity horizontal collision around `(x, z)`
   * strictly within loaded super-chunks, filtering out non-blocking flora (grass/flowers/ferns/reeds)
   * and vertical non-overlaps (e.g. jumping cleanly over fallen logs).
   */
  public queryActorObstacles(
    x: number,
    z: number,
    actorY: number,
    radius = 14,
    out: ObstacleShape[],
    actorHeight = 1.75,
  ): void {
    out.length = 0;
    this.queryOverlappingSlots(x, z, radius + 3.5, (slot) => {
      collectVegetationObstaclesFromRecords(
        slot.records,
        x,
        z,
        radius,
        actorY,
        actorHeight,
        false,
        slot.anchoredToVoxels,
        out,
        this.modStore,
        false,
      );
    });
  }

  /**
   * Queries solid vegetation trunks, boulders, fallen logs, and large shrubs for projectile hits across all elevations.
   */
  public queryProjectileObstacles(
    x: number,
    z: number,
    radius = 44,
    out: ObstacleShape[],
  ): void {
    out.length = 0;
    this.queryOverlappingSlots(x, z, radius + 3.5, (slot) => {
      collectVegetationObstaclesFromRecords(
        slot.records,
        x,
        z,
        radius,
        0,
        2,
        true,
        slot.anchoredToVoxels,
        out,
        this.modStore,
        false,
      );
    });
  }

  /**
   * Queries solid tree trunks, boulders, and cacti (`cameraSolidStop: true`) so physical camera clamping
   * never allows the camera lens to sit inside solid wood or stone.
   */
  public queryCameraSolidObstacles(
    x: number,
    z: number,
    radius = 10,
    out: ObstacleShape[],
  ): void {
    out.length = 0;
    this.queryOverlappingSlots(x, z, radius + 3.5, (slot) => {
      collectVegetationObstaclesFromRecords(
        slot.records,
        x,
        z,
        radius,
        0,
        2,
        true,
        slot.anchoredToVoxels,
        out,
        this.modStore,
        true,
      );
    });
  }

  private queryOverlappingSlots(
    x: number,
    z: number,
    radius: number,
    visitor: (slot: SuperChunkSlot) => void,
  ): void {
    const minScx = Math.floor((x - radius) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScx = Math.floor((x + radius) / VEGETATION_SUPER_CHUNK_METERS);
    const minScz = Math.floor((z - radius) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScz = Math.floor((z + radius) / VEGETATION_SUPER_CHUNK_METERS);

    for (let scz = minScz; scz <= maxScz; scz++) {
      for (let scx = minScx; scx <= maxScx; scx++) {
        const slot = this.superChunks.get(superKey(scx, scz));
        if (slot && slot.records.length > 0) {
          visitor(slot);
        }
      }
    }
  }

  /**
   * Synchronously preloads high-detail LOD0 vegetation around the character spawn/focus
   * so entering third-person exploration never shows barren terrain popping in slowly.
   */
  public preloadPatchSync(centerX: number, centerZ: number, radiusSuperChunks = 2, useVoxelAnchor = true): void {
    const cScx = Math.floor(centerX / VEGETATION_SUPER_CHUNK_METERS);
    const cScz = Math.floor(centerZ / VEGETATION_SUPER_CHUNK_METERS);

    for (let dz = -radiusSuperChunks; dz <= radiusSuperChunks; dz++) {
      for (let dx = -radiusSuperChunks; dx <= radiusSuperChunks; dx++) {
        if (dx * dx + dz * dz > radiusSuperChunks * radiusSuperChunks + 1) continue;
        const scx = cScx + dx;
        const scz = cScz + dz;
        const slot = this.getOrGenerateSlot(scx, scz);
        if (slot.builtTier !== 'lod0' || slot.anchoredToVoxels !== useVoxelAnchor) {
          this.buildSlotMeshes(slot, 'lod0', useVoxelAnchor);
        }
        slot.group.visible = true;
      }
    }
    this.syncNearOccluders(centerX, centerZ, true);
  }

  /**
   * Per-frame progressive streaming, LOD switching, near-player camera occluder sync, wind animation, and frustum culling.
   */
  public update(
    elapsedSeconds: number,
    focusX: number,
    focusZ: number,
    cameraAltitudeAboveTerrain: number,
    frustum: THREE.Frustum,
    isSoftwareGl: boolean,
    isCharacterActive: boolean,
  ): void {
    this.lib.windUniform.value = elapsedSeconds;

    // Above 820m orbital altitude, skip 3D foliage meshes (macro terrain biome vertex colors carry continents)
    const active = isCharacterActive || cameraAltitudeAboveTerrain <= 760;
    this.rootGroup.visible = active;

    if (!active) {
      this.clearAllNearOccluders();
      this.nearOccludersGroup.visible = false;
      if (this.superChunks.size > 0) {
        this.unloadAll();
      }
      this.pendingQueue.length = 0;
      this.pendingSet.clear();
      this.stats = {
        loadedSuperChunks: 0,
        pendingSuperChunks: 0,
        activeTrees: 0,
        activeUnderstory: 0,
        activeProps: 0,
        activeInstancedMeshes: 0,
        activeNearOccluders: 0,
        lastBuildMs: 0,
      };
      return;
    }

    const lod0Radius = isSoftwareGl ? 68 : 94;
    const lod1Radius = isSoftwareGl ? 195 : 275;
    const lod2Radius = isSoftwareGl ? 360 : 540;
    const streamRadiusMeters = isCharacterActive ? lod2Radius : Math.min(lod2Radius, 460);
    const streamRadSc = Math.ceil(streamRadiusMeters / VEGETATION_SUPER_CHUNK_METERS);
    const unloadDistSq = (streamRadiusMeters + 64) * (streamRadiusMeters + 64);

    const centerScx = Math.floor(focusX / VEGETATION_SUPER_CHUNK_METERS);
    const centerScz = Math.floor(focusZ / VEGETATION_SUPER_CHUNK_METERS);

    // 1. Unload distant super-chunks cleanly
    for (const [key, slot] of this.superChunks) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      if (dx * dx + dz * dz > unloadDistSq) {
        this.unloadSlot(key, slot);
      }
    }

    // 2. Discover desired super-chunks & target LOD tiers
    const neededBuilds: { slot: SuperChunkSlot; targetTier: SuperChunkTier; distSq: number; useVoxel: boolean }[] = [];

    for (let dz = -streamRadSc; dz <= streamRadSc; dz++) {
      for (let dx = -streamRadSc; dx <= streamRadSc; dx++) {
        const scx = centerScx + dx;
        const scz = centerScz + dz;
        const cx = (scx + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const cz = (scz + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const ddx = cx - focusX;
        const ddz = cz - focusZ;
        const distSq = ddx * ddx + ddz * ddz;
        if (distSq > streamRadiusMeters * streamRadiusMeters) continue;

        const dist = Math.sqrt(distSq);
        const desiredTier: SuperChunkTier =
          dist <= lod0Radius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
        const wantVoxelAnchor = isCharacterActive && dist <= 78;

        const key = superKey(scx, scz);
        const existing = this.superChunks.get(key);
        if (!existing) {
          if (!this.pendingSet.has(key)) {
            this.pendingSet.add(key);
            this.pendingQueue.push({ key, scx, scz, distSq });
          }
        } else if (
          existing.builtTier !== desiredTier ||
          (desiredTier === 'lod0' && existing.anchoredToVoxels !== wantVoxelAnchor)
        ) {
          neededBuilds.push({
            slot: existing,
            targetTier: desiredTier,
            distSq,
            useVoxel: wantVoxelAnchor,
          });
        }
      }
    }

    // 3. Process progressive CPU-budgeted generation + LOD mesh rebuilds (nearest first)
    const startMs = performance.now();
    const budgetMs = isSoftwareGl ? 3.5 : 5.5;
    const maxActions = isSoftwareGl ? 4 : 9;
    let actions = 0;

    // Guarantee immediate 1-super-chunk ring around focus builds synchronously when character active
    if (isCharacterActive && this.pendingQueue.length > 0) {
      for (let i = this.pendingQueue.length - 1; i >= 0; i--) {
        const item = this.pendingQueue[i];
        if (item.distSq <= 48 * 48) {
          this.pendingQueue.splice(i, 1);
          this.pendingSet.delete(item.key);
          const slot = this.getOrGenerateSlot(item.scx, item.scz);
          this.buildSlotMeshes(slot, 'lod0', true);
          actions++;
        }
      }
    }

    if (this.pendingQueue.length > 0) {
      this.pendingQueue.sort((a, b) => a.distSq - b.distSq);
    }

    while (this.pendingQueue.length > 0 && actions < maxActions) {
      if (actions > 0 && performance.now() - startMs > budgetMs) break;
      const item = this.pendingQueue.shift()!;
      this.pendingSet.delete(item.key);
      if (this.superChunks.has(item.key)) continue;

      const dist = Math.sqrt(item.distSq);
      const tier: SuperChunkTier =
        dist <= lod0Radius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
      const slot = this.getOrGenerateSlot(item.scx, item.scz);
      this.buildSlotMeshes(slot, tier, isCharacterActive && dist <= 78);
      actions++;
    }

    if (neededBuilds.length > 0 && actions < maxActions) {
      neededBuilds.sort((a, b) => a.distSq - b.distSq);
      for (let i = 0; i < neededBuilds.length && actions < maxActions; i++) {
        if (actions > 0 && performance.now() - startMs > budgetMs) break;
        const job = neededBuilds[i];
        this.buildSlotMeshes(job.slot, job.targetTier, job.useVoxel);
        actions++;
      }
    }

    // 4. Sync near-player individual occludable tree/boulder units for native OcclusionFader
    this.syncNearOccluders(focusX, focusZ, isCharacterActive);

    const buildMs = performance.now() - startMs;

    // 5. Frustum Culling & Stats
    let activeTrees = 0;
    let activeUnderstory = 0;
    let activeProps = 0;
    let activeInstancedMeshes = 0;

    for (const slot of this.superChunks.values()) {
      if (slot.meshes.length === 0) {
        slot.group.visible = false;
        continue;
      }

      const center = _boxCenter.set(
        slot.centerX,
        (slot.minY + slot.maxY) * 0.5,
        slot.centerZ,
      );
      const dist = Math.hypot(center.x - focusX, center.z - focusZ);
      const inRange = dist <= streamRadiusMeters + 32;
      const inFrustum = inRange && frustum.intersectsBox(slot.boundingBox);

      slot.group.visible = inFrustum;
      if (!inFrustum) continue;

      activeInstancedMeshes += slot.meshes.length;
      for (let i = 0; i < slot.records.length; i++) {
        const rec = slot.records[i];
        if (rec.category === 'tree') {
          activeTrees++;
        } else if (slot.builtTier === 'lod0') {
          if (rec.category === 'prop') activeProps++;
          else activeUnderstory++;
        } else if (slot.builtTier === 'lod1' && rec.category === 'prop') {
          activeProps++;
        }
      }
    }

    this.stats = {
      loadedSuperChunks: this.superChunks.size,
      pendingSuperChunks: this.pendingQueue.length,
      activeTrees,
      activeUnderstory,
      activeProps,
      activeInstancedMeshes,
      activeNearOccluders: this.nearOccluders.size,
      lastBuildMs: Number(buildMs.toFixed(2)),
    };
  }

  private syncNearOccluders(focusX: number, focusZ: number, isCharacterActive: boolean): void {
    if (!isCharacterActive) {
      this.clearAllNearOccluders();
      this.nearOccludersGroup.visible = false;
      return;
    }

    this.nearOccludersGroup.visible = true;
    const demoteSq = NEAR_OCCLUDER_DEMOTE_RADIUS * NEAR_OCCLUDER_DEMOTE_RADIUS;
    const promoteSq = NEAR_OCCLUDER_PROMOTE_RADIUS * NEAR_OCCLUDER_PROMOTE_RADIUS;

    // 1. Demote units that drifted beyond hysteresis radius or belong to non-LOD0/missing slots
    for (const [id, unit] of this.nearOccluders) {
      const slot = this.superChunks.get(unit.slotKey);
      const dx = unit.rec.x - focusX;
      const dz = unit.rec.z - focusZ;
      if (
        !slot ||
        slot.builtTier !== 'lod0' ||
        slot.anchoredToVoxels !== unit.anchoredToVoxels ||
        this.modStore.isRemoved(id) ||
        dx * dx + dz * dz > demoteSq
      ) {
        this.demoteNearUnit(unit, slot);
      }
    }

    // 2. Promote nearby LOD0 occludable trees/boulders/large shrubs inside promote radius
    this.queryOverlappingSlots(focusX, focusZ, NEAR_OCCLUDER_PROMOTE_RADIUS + 2, (slot) => {
      if (slot.builtTier !== 'lod0') return;
      for (let i = 0; i < slot.records.length; i++) {
        const rec = slot.records[i];
        if (this.nearOccluders.has(rec.id)) continue;
        if (this.modStore.isRemoved(rec.id)) continue;

        const sp = VEGETATION_CATALOG[rec.speciesId];
        if (!sp.collision.cameraOccludes) continue;

        const dx = rec.x - focusX;
        const dz = rec.z - focusZ;
        if (dx * dx + dz * dz > promoteSq) continue;

        this.promoteNearUnit(slot, rec);
      }
    });
  }

  private promoteNearUnit(slot: SuperChunkSlot, rec: VegetationInstanceRecord): void {
    const binding = slot.batchBindings.get(rec.id);
    if (!binding) return;

    // Hide the instance inside the batched SuperChunk InstancedMesh so there is zero double-rendering
    this.setBatchBindingHidden(binding, true, slot.anchoredToVoxels);

    const geoSet = this.lib.species[rec.speciesId];
    const spDef = VEGETATION_CATALOG[rec.speciesId];
    const aqZone = spDef.aquaticProfile?.zone;
    const barkMat =
      rec.speciesId === 'boulder_mossy' || rec.speciesId === 'rock_cluster'
        ? this.lib.rockMaterial
        : rec.speciesId === 'desert_cactus'
          ? this.lib.staticFoliageMaterial
          : aqZone === 'floating'
            ? this.lib.aquaticFloatingMaterial
            : aqZone === 'submerged'
              ? this.lib.aquaticSubmergedMaterial
              : this.lib.barkMaterial;
    const folMat =
      aqZone === 'floating'
        ? this.lib.aquaticFloatingMaterial
        : aqZone === 'submerged'
          ? this.lib.aquaticSubmergedMaterial
          : spDef.windSwayStrength > 0.05
            ? this.lib.foliageMaterial
            : this.lib.staticFoliageMaterial;

    const group = new THREE.Group();
    group.name = `VegOccluder_${rec.id}`;
    group.userData.cameraFadeUnit = true;
    group.userData.vegetationId = rec.id;
    group.userData.vegetationSpeciesId = rec.speciesId;

    const anchorY = slot.anchoredToVoxels ? rec.y : rec.smoothY;
    group.position.set(rec.x, anchorY, rec.z);
    group.rotation.set(rec.tiltX, rec.yaw, rec.tiltZ);
    group.scale.setScalar(rec.scale);

    let barkMesh: THREE.InstancedMesh | null = null;
    if (geoSet.lod0Bark) {
      barkMesh = new THREE.InstancedMesh(geoSet.lod0Bark, barkMat, 1);
      barkMesh.frustumCulled = false;
      barkMesh.castShadow = false;
      barkMesh.receiveShadow = true;
      barkMesh.setMatrixAt(0, _identityMatrix);

      const baseHex = getContinentalTintHex(rec.speciesId, rec.continentIndex, this.world, true);
      _tmpColor.setHex(baseHex);
      _tmpColor.offsetHSL(rec.hueJitter * 0.12, 0, rec.hueJitter * 0.18);
      barkMesh.setColorAt(0, _tmpColor);
      barkMesh.instanceMatrix.needsUpdate = true;
      if (barkMesh.instanceColor) barkMesh.instanceColor.needsUpdate = true;
      barkMesh.computeBoundingSphere();

      // Natural vegetation (trees/shrubs/boulders) fades on LOS without falsely forcing interior 1P room mode;
      // slender non-solid stems also ignore RangedAim physical pull-in.
      barkMesh.userData.cameraNoConfinement = true;
      if (!spDef.collision.cameraSolidStop) {
        barkMesh.userData.cameraAimIgnore = true;
      }
      group.add(barkMesh);
    }

    let folMesh: THREE.InstancedMesh | null = null;
    if (geoSet.lod0Foliage) {
      folMesh = new THREE.InstancedMesh(geoSet.lod0Foliage, folMat, 1);
      folMesh.frustumCulled = false;
      folMesh.castShadow = false;
      folMesh.receiveShadow = true;
      folMesh.setMatrixAt(0, _identityMatrix);

      const baseHex = getContinentalTintHex(rec.speciesId, rec.continentIndex, this.world, false);
      _tmpColor.setHex(baseHex);
      _tmpSecColor.setHex(spDef.secondaryColorHex);
      _tmpColor.lerp(_tmpSecColor, Math.max(0, Math.min(1, 0.35 + rec.hueJitter * 2.2)));
      _tmpColor.offsetHSL(rec.hueJitter * 0.2, rec.hueJitter * 0.25, rec.hueJitter * 0.16);
      folMesh.setColorAt(0, _tmpColor);
      folMesh.instanceMatrix.needsUpdate = true;
      if (folMesh.instanceColor) folMesh.instanceColor.needsUpdate = true;
      folMesh.computeBoundingSphere();

      // Canopies/leaves fade smoothly on LOS rays but never falsely trigger interior 1P mode or jerky aim pull-in
      folMesh.userData.cameraNoConfinement = true;
      folMesh.userData.cameraAimIgnore = true;
      group.add(folMesh);
    }

    group.updateMatrixWorld(true);
    this.nearOccludersGroup.add(group);
    this.nearOccluders.set(rec.id, {
      id: rec.id,
      slotKey: slot.key,
      rec,
      anchoredToVoxels: slot.anchoredToVoxels,
      group,
      barkMesh,
      folMesh,
    });
  }

  private demoteNearUnit(unit: NearOccluderUnit, slot?: SuperChunkSlot): void {
    if (slot) {
      const binding = slot.batchBindings.get(unit.id);
      if (binding) {
        this.setBatchBindingHidden(binding, false, slot.anchoredToVoxels);
      }
    }
    this.nearOccludersGroup.remove(unit.group);
    unit.barkMesh?.dispose();
    unit.folMesh?.dispose();
    this.nearOccluders.delete(unit.id);
  }

  private clearSlotNearOccluders(slot: SuperChunkSlot): void {
    for (const [id, unit] of this.nearOccluders) {
      if (unit.slotKey === slot.key) {
        this.nearOccludersGroup.remove(unit.group);
        unit.barkMesh?.dispose();
        unit.folMesh?.dispose();
        this.nearOccluders.delete(id);
      }
    }
  }

  private clearAllNearOccluders(): void {
    for (const unit of this.nearOccluders.values()) {
      const slot = this.superChunks.get(unit.slotKey);
      if (slot) {
        const binding = slot.batchBindings.get(unit.id);
        if (binding) {
          this.setBatchBindingHidden(binding, false, slot.anchoredToVoxels);
        }
      }
      this.nearOccludersGroup.remove(unit.group);
      unit.barkMesh?.dispose();
      unit.folMesh?.dispose();
    }
    this.nearOccluders.clear();
  }

  private setBatchBindingHidden(
    binding: BatchBinding,
    hidden: boolean,
    useVoxelAnchor: boolean,
  ): void {
    if (hidden) {
      _dummy.matrix.copy(_zeroScaleMatrix);
    } else {
      writeInstanceTransform(binding.rec, useVoxelAnchor, _dummy.matrix);
    }
    if (binding.barkMesh) {
      binding.barkMesh.setMatrixAt(binding.instanceIndex, _dummy.matrix);
      binding.barkMesh.instanceMatrix.needsUpdate = true;
    }
    if (binding.folMesh) {
      binding.folMesh.setMatrixAt(binding.instanceIndex, _dummy.matrix);
      binding.folMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private getOrGenerateSlot(scx: number, scz: number): SuperChunkSlot {
    const key = superKey(scx, scz);
    let slot = this.superChunks.get(key);
    if (slot) return slot;

    const baseCx = scx * VEGETATION_SUPER_CHUNK_CHUNKS;
    const baseCz = scz * VEGETATION_SUPER_CHUNK_CHUNKS;
    const records: VegetationInstanceRecord[] = [];
    let minY = Infinity;
    let maxY = -Infinity;

    for (let dz = 0; dz < VEGETATION_SUPER_CHUNK_CHUNKS; dz++) {
      for (let dx = 0; dx < VEGETATION_SUPER_CHUNK_CHUNKS; dx++) {
        const chunkData = generateChunkVegetationData(
          baseCx + dx,
          baseCz + dz,
          this.world,
          this.modStore,
          this.spawnExclusion,
        );
        for (let i = 0; i < chunkData.instances.length; i++) {
          const rec = chunkData.instances[i];
          records.push(rec);
          if (rec.smoothY < minY) minY = rec.smoothY;
          if (rec.y + 14 > maxY) maxY = rec.y + 14;
        }
      }
    }

    if (!Number.isFinite(minY)) {
      minY = 0;
      maxY = 20;
    }

    const x0 = baseCx * CHUNK_SIZE_X;
    const z0 = baseCz * CHUNK_SIZE_Z;
    const group = new THREE.Group();
    group.name = `VegSuperChunk_${scx}_${scz}`;
    group.visible = false;
    this.rootGroup.add(group);

    slot = {
      key,
      scx,
      scz,
      x0,
      z0,
      centerX: x0 + VEGETATION_SUPER_CHUNK_METERS * 0.5,
      centerZ: z0 + VEGETATION_SUPER_CHUNK_METERS * 0.5,
      minY: minY - 2,
      maxY,
      boundingBox: new THREE.Box3(
        new THREE.Vector3(x0 - 4, minY - 2, z0 - 4),
        new THREE.Vector3(x0 + VEGETATION_SUPER_CHUNK_METERS + 4, maxY, z0 + VEGETATION_SUPER_CHUNK_METERS + 4),
      ),
      records,
      builtTier: 'none',
      anchoredToVoxels: false,
      group,
      meshes: [],
      batchBindings: new Map(),
    };
    this.superChunks.set(key, slot);
    return slot;
  }

  private clearSlotMeshes(slot: SuperChunkSlot): void {
    this.clearSlotNearOccluders(slot);
    slot.batchBindings.clear();
    for (let i = 0; i < slot.meshes.length; i++) {
      const m = slot.meshes[i];
      slot.group.remove(m);
      m.dispose();
    }
    slot.meshes.length = 0;
  }

  private buildSlotMeshes(
    slot: SuperChunkSlot,
    tier: SuperChunkTier,
    useVoxelAnchor: boolean,
  ): void {
    this.clearSlotMeshes(slot);
    slot.builtTier = tier;
    slot.anchoredToVoxels = useVoxelAnchor;

    if (tier === 'none' || slot.records.length === 0) return;

    // Group records cleanly by speciesId for minimal InstancedMesh draw calls
    const bySpecies = new Map<VegetationSpeciesId, VegetationInstanceRecord[]>();
    for (let i = 0; i < slot.records.length; i++) {
      const rec = slot.records[i];
      if (tier === 'lod2' && rec.category !== 'tree' && rec.speciesId !== 'mangrove_root') continue;
      if (
        tier === 'lod1' &&
        ((rec.category === 'understory' && rec.speciesId !== 'shrub_berry' && rec.speciesId !== 'desert_cactus') ||
          (rec.category === 'aquatic' && rec.speciesId !== 'kelp_giant' && rec.speciesId !== 'mangrove_root'))
      ) {
        continue;
      }
      let arr = bySpecies.get(rec.speciesId);
      if (!arr) {
        arr = [];
        bySpecies.set(rec.speciesId, arr);
      }
      arr.push(rec);
    }

    for (const [speciesId, list] of bySpecies) {
      const count = list.length;
      if (count === 0) continue;

      const geoSet = this.lib.species[speciesId];
      const spDef = VEGETATION_CATALOG[speciesId];
      const aqZone = spDef.aquaticProfile?.zone;

      let barkGeo: THREE.BufferGeometry | null = null;
      let folGeo: THREE.BufferGeometry | null = null;

      if (tier === 'lod0') {
        barkGeo = geoSet.lod0Bark;
        folGeo = geoSet.lod0Foliage;
      } else if (tier === 'lod1') {
        barkGeo = geoSet.lod1Bark;
        folGeo = geoSet.lod1Foliage;
      } else {
        folGeo = geoSet.lod2Canopy;
      }

      const barkMat =
        speciesId === 'boulder_mossy' || speciesId === 'rock_cluster'
          ? this.lib.rockMaterial
          : speciesId === 'desert_cactus'
            ? this.lib.staticFoliageMaterial
            : aqZone === 'floating'
              ? this.lib.aquaticFloatingMaterial
              : aqZone === 'submerged'
                ? this.lib.aquaticSubmergedMaterial
                : this.lib.barkMaterial;

      const folMat =
        tier === 'lod2'
          ? this.lib.lod2Material
          : aqZone === 'floating'
            ? this.lib.aquaticFloatingMaterial
            : aqZone === 'submerged'
              ? this.lib.aquaticSubmergedMaterial
              : spDef.windSwayStrength > 0.05
                ? this.lib.foliageMaterial
                : this.lib.staticFoliageMaterial;

      let barkIm: THREE.InstancedMesh | null = null;
      if (barkGeo) {
        barkIm = new THREE.InstancedMesh(barkGeo, barkMat, count);
        barkIm.frustumCulled = false; // SuperChunk bounding box drives culling cleanly
        barkIm.castShadow = false;
        barkIm.receiveShadow = true;

        for (let i = 0; i < count; i++) {
          const rec = list[i];
          writeInstanceTransform(rec, useVoxelAnchor, _dummy.matrix);
          barkIm.setMatrixAt(i, _dummy.matrix);

          const baseHex = getContinentalTintHex(speciesId, rec.continentIndex, this.world, true);
          _tmpColor.setHex(baseHex);
          _tmpColor.offsetHSL(rec.hueJitter * 0.12, 0, rec.hueJitter * 0.18);
          barkIm.setColorAt(i, _tmpColor);
        }
        barkIm.instanceMatrix.needsUpdate = true;
        if (barkIm.instanceColor) barkIm.instanceColor.needsUpdate = true;
        barkIm.computeBoundingSphere();
        slot.group.add(barkIm);
        slot.meshes.push(barkIm);
      }

      let folIm: THREE.InstancedMesh | null = null;
      if (folGeo) {
        folIm = new THREE.InstancedMesh(folGeo, folMat, count);
        folIm.frustumCulled = false;
        folIm.castShadow = false;
        folIm.receiveShadow = true;

        for (let i = 0; i < count; i++) {
          const rec = list[i];
          writeInstanceTransform(rec, useVoxelAnchor, _dummy.matrix);
          folIm.setMatrixAt(i, _dummy.matrix);

          const baseHex = getContinentalTintHex(speciesId, rec.continentIndex, this.world, false);
          _tmpColor.setHex(baseHex);
          _tmpSecColor.setHex(spDef.secondaryColorHex);
          _tmpColor.lerp(_tmpSecColor, Math.max(0, Math.min(1, 0.35 + rec.hueJitter * 2.2)));
          _tmpColor.offsetHSL(rec.hueJitter * 0.2, rec.hueJitter * 0.25, rec.hueJitter * 0.16);
          folIm.setColorAt(i, _tmpColor);
        }
        folIm.instanceMatrix.needsUpdate = true;
        if (folIm.instanceColor) folIm.instanceColor.needsUpdate = true;
        folIm.computeBoundingSphere();
        slot.group.add(folIm);
        slot.meshes.push(folIm);
      }

      if (tier === 'lod0' && spDef.collision.cameraOccludes) {
        for (let i = 0; i < count; i++) {
          const rec = list[i];
          slot.batchBindings.set(rec.id, {
            rec,
            barkMesh: barkIm,
            folMesh: folIm,
            instanceIndex: i,
          });
        }
      }
    }
  }

  private unloadSlot(key: string, slot: SuperChunkSlot): void {
    this.clearSlotMeshes(slot);
    this.rootGroup.remove(slot.group);
    this.superChunks.delete(key);
  }

  private unloadAll(): void {
    for (const [key, slot] of this.superChunks) {
      this.unloadSlot(key, slot);
    }
  }

  public dispose(): void {
    this.pendingQueue.length = 0;
    this.pendingSet.clear();
    this.clearAllNearOccluders();
    this.unloadAll();
    this.lib.dispose();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    if (this.nearOccludersGroup.parent) {
      this.nearOccludersGroup.parent.remove(this.nearOccludersGroup);
    }
  }
}

export function getCatalogSpeciesCount(): number {
  return ALL_VEGETATION_SPECIES.length;
}
