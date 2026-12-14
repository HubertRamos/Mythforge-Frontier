import * as THREE from 'three';
import { ObstacleShape } from '../core/types';
import { EcosystemSample } from '../world/ecosystemGenerator';
import {
  ALL_VEGETATION_SPECIES,
  VEGETATION_CATALOG,
  VegetationCategory,
  VegetationSpeciesId,
} from '../world/vegetationCatalog';
import {
  collectVegetationObstaclesFromRecords,
  generateChunkVegetationData,
  VegetationInstanceRecord,
  VegetationLayer,
  VegetationModificationStore,
} from '../world/vegetationPlacement';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';
import { raycastTreeRecords, TreeRaycastHit } from '../terrain/treeFellingSystem';
import { isForageableFloraSpecies } from '../terrain/resourceNodeSystem';
import { createVegetationModelLibrary, VegetationModelLibrary } from './vegetationModels';

/** Super-chunk span in 16m chunks: 2x2 = 32m x 32m blocks for efficient InstancedMesh batching */
export const VEGETATION_SUPER_CHUNK_CHUNKS = 2;
export const VEGETATION_SUPER_CHUNK_METERS = CHUNK_SIZE_X * VEGETATION_SUPER_CHUNK_CHUNKS; // 32m

const NEAR_OCCLUDER_PROMOTE_RADIUS = 24.5;
const NEAR_OCCLUDER_DEMOTE_RADIUS = 28.5;

export interface VegetationMotionHint {
  vx: number;
  vz: number;
  fwdX: number;
  fwdZ: number;
  lookaheadStrength?: number;
}

/**
 * Selective shadow policy: only tall canopies, large cacti, mangroves, and sizeable boulders
 * cast dynamic shadows at LOD0; small grass, wildflowers, ferns, reeds, and LOD1/LOD2 stay cheap.
 */
export function shouldVegetationCastShadow(
  speciesId: VegetationSpeciesId,
  category: VegetationCategory,
): boolean {
  if (category === 'tree') return true;
  return (
    speciesId === 'boulder_mossy' ||
    speciesId === 'rock_cluster' ||
    speciesId === 'desert_cactus' ||
    speciesId === 'mangrove_root'
  );
}

export interface VegetationStreamingStats {
  loadedSuperChunks: number;
  pendingSuperChunks: number;
  activeTrees: number;
  activeUnderstory: number;
  activeProps: number;
  activeInstancedMeshes: number;
  activeNearOccluders?: number;
  frustumCulledSlots?: number;
  occlusionCulledSlots?: number;
  understoryCulledSlots?: number;
  aquaticCulledSlots?: number;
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

interface FellingTreeAnim {
  rec: VegetationInstanceRecord;
  anchorY: number;
  rootPivot: THREE.Group;
  fallAxis: THREE.Vector3;
  fallDirX: number;
  fallDirZ: number;
  treeHeight: number;
  barkMesh: THREE.InstancedMesh | null;
  folMesh: THREE.InstancedMesh | null;
  elapsed: number;
  impactFired: boolean;
  onImpact?: (rec: VegetationInstanceRecord, impactX: number, impactY: number, impactZ: number) => void;
}

interface NeededSlotBuild {
  slot: SuperChunkSlot;
  targetTier: SuperChunkTier;
  distSq: number;
  priorityScore: number;
  useVoxel: boolean;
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
  revealProgress: number;
  group: THREE.Group;
  treeGroup: THREE.Group;
  propGroup: THREE.Group;
  understoryGroup: THREE.Group;
  aquaticGroup: THREE.Group;
  treeBox: THREE.Box3;
  propBox: THREE.Box3;
  understoryBox: THREE.Box3;
  aquaticBox: THREE.Box3;
  treeCount: number;
  propCount: number;
  understoryCount: number;
  aquaticCount: number;
  treeMeshCount: number;
  propMeshCount: number;
  understoryMeshCount: number;
  aquaticMeshCount: number;
  meshes: THREE.InstancedMesh[];
  batchBindings: Map<string, BatchBinding>;
}

const _dummy = new THREE.Object3D();
const _identityMatrix = new THREE.Matrix4();
const _zeroScaleMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _tmpColor = new THREE.Color();
const _tmpSecColor = new THREE.Color();
const _tmpAccentColor = new THREE.Color();
const _boxCenter = new THREE.Vector3();

const FLOWER_DEFAULT_PALETTE = [0xf5c32e, 0x4d8ef0, 0xe84848, 0xa65ee8, 0xf06b98, 0xf5efe0] as const;
const FLOWER_TROPICAL_PALETTE = [0xf2463a, 0xf7b924, 0xd948b8, 0xff6e40, 0xf7e34a] as const;
const FLOWER_BOREAL_PALETTE = [0x5c96f5, 0x9b66e8, 0xf2f0e6, 0xde5b98, 0x70b8e8] as const;
const FLOWER_ARID_PALETTE = [0xf5b324, 0xeb5e30, 0xf7cf3b, 0xd94e88, 0xf08c2e] as const;

function superKey(scx: number, scz: number): string {
  return `${scx},${scz}`;
}

function deterministicUnitHash(x: number, z: number, salt: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return s - Math.floor(s);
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

function applyVegetationInstanceColor(
  rec: VegetationInstanceRecord,
  isBark: boolean,
  world: WorldGeographicModel,
  outColor: THREE.Color,
): THREE.Color {
  const spDef = VEGETATION_CATALOG[rec.speciesId];
  const instHash = deterministicUnitHash(rec.x, rec.z, isBark ? 17 : 53);
  const patchWave = Math.sin(rec.x * 0.042 + rec.z * 0.031) * 0.5 + 0.5;
  const sunWave = Math.cos(rec.x * 0.025 - rec.z * 0.038) * 0.5 + 0.5;

  if (isBark && rec.speciesId !== 'desert_cactus') {
    const baseHex = getContinentalTintHex(rec.speciesId, rec.continentIndex, world, true);
    outColor.setHex(baseHex);

    if (rec.speciesId === 'boulder_mossy' || rec.speciesId === 'rock_cluster') {
      if (rec.ecosystem === 'volcanic_barren') {
        _tmpAccentColor.setHex(0x322d30);
        outColor.lerp(_tmpAccentColor, 0.58);
      } else if (rec.ecosystem === 'arid_scrub' || rec.ecosystem === 'savanna') {
        _tmpAccentColor.setHex(0x9a7b54);
        outColor.lerp(_tmpAccentColor, 0.42);
      } else if (rec.ecosystem === 'boreal_taiga' || rec.ecosystem === 'alpine_tundra') {
        _tmpAccentColor.setHex(0x5e6b78);
        outColor.lerp(_tmpAccentColor, 0.36);
      } else if (rec.ecosystem === 'wetland') {
        _tmpAccentColor.setHex(0x4b5852);
        outColor.lerp(_tmpAccentColor, 0.3);
      }
      outColor.offsetHSL((instHash - 0.5) * 0.03, (patchWave - 0.5) * 0.06, rec.hueJitter * 0.25 + (instHash - 0.5) * 0.12);
      return outColor;
    }

    outColor.offsetHSL(
      rec.hueJitter * 0.14 + (instHash - 0.5) * 0.02,
      (patchWave - 0.5) * 0.07,
      rec.hueJitter * 0.22 + (instHash - 0.5) * 0.08,
    );
    return outColor;
  }

  // Wildflowers get varied species-like color palettes per biome & individual intensity diversity
  if (rec.speciesId === 'wildflower_cluster') {
    const palette =
      rec.ecosystem === 'tropical_forest'
        ? FLOWER_TROPICAL_PALETTE
        : rec.ecosystem === 'boreal_taiga' || rec.ecosystem === 'alpine_tundra'
          ? FLOWER_BOREAL_PALETTE
          : rec.ecosystem === 'savanna' || rec.ecosystem === 'arid_scrub' || rec.ecosystem === 'coastal_dunes'
            ? FLOWER_ARID_PALETTE
            : FLOWER_DEFAULT_PALETTE;
    const idx = Math.floor(instHash * palette.length) % palette.length;
    outColor.setHex(palette[idx]);
    const intensityHash = deterministicUnitHash(rec.x, rec.z, 109);
    outColor.offsetHSL((intensityHash - 0.5) * 0.04, (patchWave - 0.45) * 0.18, (intensityHash - 0.5) * 0.14);
    return outColor;
  }

  // Aquatic submerged, floating, and emergent flora keep clean marine/wetland hues without dry terrestrial tinting
  if (spDef.category === 'aquatic') {
    outColor.setHex(spDef.foliageColorHex);
    _tmpSecColor.setHex(spDef.secondaryColorHex);
    const secondaryMix = Math.max(0, Math.min(1, 0.25 + rec.hueJitter * 1.8 + sunWave * 0.28));
    outColor.lerp(_tmpSecColor, secondaryMix);
    if (rec.speciesId === 'lotus_blossom' || rec.speciesId === 'reef_algae') {
      outColor.offsetHSL((instHash - 0.5) * 0.04, (patchWave - 0.45) * 0.14, (sunWave - 0.45) * 0.08);
    } else {
      outColor.offsetHSL((instHash - 0.5) * 0.025 + rec.hueJitter * 0.18, (patchWave - 0.45) * 0.09, (sunWave - 0.48) * 0.07);
    }
    return outColor;
  }

  const baseHex = getContinentalTintHex(rec.speciesId, rec.continentIndex, world, false);
  outColor.setHex(baseHex);
  _tmpSecColor.setHex(spDef.secondaryColorHex);

  const scaleSpan = Math.max(0.05, spDef.scaleMax - spDef.scaleMin);
  const ageRatio = Math.max(0, Math.min(1, (rec.scale - spDef.scaleMin) / scaleSpan));
  const vitality = Math.max(0, Math.min(1, rec.growthStage));

  // Blend toward brighter secondary pigment on younger/sun-exposed specimens and patches
  const secondaryMix = Math.max(
    0,
    Math.min(1, 0.28 + rec.hueJitter * 2.1 + sunWave * 0.24 + (1 - ageRatio) * 0.16),
  );
  outColor.lerp(_tmpSecColor, secondaryMix);

  // Biome chromatic identity harmonization
  if (rec.ecosystem === 'tropical_forest') {
    outColor.offsetHSL(-0.008, 0.08, 0.015 * (sunWave - 0.3));
  } else if (rec.ecosystem === 'wetland') {
    _tmpAccentColor.setHex(0x286442);
    outColor.lerp(_tmpAccentColor, 0.22);
  } else if (rec.ecosystem === 'savanna' || rec.ecosystem === 'arid_scrub') {
    if (rec.speciesId !== 'desert_cactus') {
      _tmpAccentColor.setHex(0xc49f35);
      outColor.lerp(_tmpAccentColor, 0.2 + sunWave * 0.12);
    }
  } else if (rec.ecosystem === 'boreal_taiga' || rec.ecosystem === 'alpine_tundra') {
    if (rec.speciesId !== 'birch_silver') {
      _tmpAccentColor.setHex(0x1f5948);
      outColor.lerp(_tmpAccentColor, 0.18);
    }
  } else if (rec.ecosystem === 'volcanic_barren') {
    outColor.offsetHSL(-0.01, -0.09, -0.04);
  } else if (rec.ecosystem === 'grassland' || rec.ecosystem === 'woodland') {
    // Rich moisture & sun patches across open meadows
    if (rec.speciesId === 'grass_lush' || rec.speciesId === 'grass_dry') {
      _tmpAccentColor.setHex(patchWave > 0.52 ? 0x62b234 : 0x2c7828);
      outColor.lerp(_tmpAccentColor, 0.18);
    }
  }

  // Young vs mature vs sun-cured tonal differentiation
  if (ageRatio < 0.35 || vitality < 0.72) {
    outColor.offsetHSL(-0.014, 0.05, 0.032);
  } else if (ageRatio > 0.74) {
    outColor.offsetHSL(0.01, 0.03, -0.032);
  }

  // Sun-cured / dry golden accent on exposed older non-wetland foliage
  const dryRoll = deterministicUnitHash(rec.x, rec.z, 211);
  if (
    dryRoll > 0.82 &&
    rec.ecosystem !== 'wetland' &&
    rec.ecosystem !== 'tropical_forest' &&
    rec.speciesId !== 'desert_cactus' &&
    rec.speciesId !== 'rock_cluster'
  ) {
    _tmpAccentColor.setHex(0xc29e32);
    outColor.lerp(_tmpAccentColor, 0.16 + (dryRoll - 0.82) * 0.7);
  }

  outColor.offsetHSL(
    rec.hueJitter * 0.24 + (instHash - 0.5) * 0.025,
    (patchWave - 0.45) * 0.08 + rec.hueJitter * 0.25,
    (sunWave - 0.48) * 0.06 + rec.hueJitter * 0.16,
  );
  return outColor;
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
  private readonly fellingTreesGroup = new THREE.Group();
  private readonly superChunks = new Map<string, SuperChunkSlot>();
  private readonly nearOccluders = new Map<string, NearOccluderUnit>();
  private readonly nearOccluderPool: NearOccluderUnit[] = [];
  private readonly fellingTrees: FellingTreeAnim[] = [];
  private readonly pendingQueue: {
    key: string;
    scx: number;
    scz: number;
    distSq: number;
    priorityScore: number;
  }[] = [];
  private readonly pendingSet = new Set<string>();
  private readonly scratchNeededBuilds: NeededSlotBuild[] = [];
  private readonly scratchBySpecies = new Map<VegetationSpeciesId, VegetationInstanceRecord[]>();
  private readonly scratchSpeciesArrays = new Map<VegetationSpeciesId, VegetationInstanceRecord[]>();
  private readonly dummyEmptyGeo = new THREE.BufferGeometry();
  private spawnExclusion: { x: number; z: number; radius: number } | undefined;
  private extraExclusion: ((x: number, z: number, layer: VegetationLayer) => boolean) | undefined;
  private concealmentDurationMs = 280;
  private streamRadiusScale = 1;
  private lodDistanceScale = 1;
  private lastElapsedSeconds = 0;
  private visibilityDirty = true;
  private hasRevealingSlots = false;

  public stats: VegetationStreamingStats = {
    loadedSuperChunks: 0,
    pendingSuperChunks: 0,
    activeTrees: 0,
    activeUnderstory: 0,
    activeProps: 0,
    activeInstancedMeshes: 0,
    activeNearOccluders: 0,
    frustumCulledSlots: 0,
    occlusionCulledSlots: 0,
    understoryCulledSlots: 0,
    aquaticCulledSlots: 0,
    lastBuildMs: 0,
  };

  constructor(
    world: WorldGeographicModel,
    scene: THREE.Scene,
    modStore: VegetationModificationStore,
    maxAnisotropy = 4,
    spawnExclusion?: { x: number; z: number; radius: number },
    extraExclusion?: (x: number, z: number, layer: VegetationLayer) => boolean,
  ) {
    this.world = world;
    this.modStore = modStore;
    this.spawnExclusion = spawnExclusion;
    this.extraExclusion = extraExclusion;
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

    this.fellingTreesGroup.name = 'FellingTreesRoot';
    this.fellingTreesGroup.userData.cameraNoFade = true;
    this.fellingTreesGroup.userData.cameraEnvIgnore = true;
    scene.add(this.fellingTreesGroup);
  }

  public getMaterials(): THREE.MeshStandardMaterial[] {
    return this.lib.getMaterials();
  }

  public setConcealmentDurationMs(ms: number): void {
    this.concealmentDurationMs = Math.max(0, ms);
  }

  public setQualityScale(streamRadiusScale: number, lodDistanceScale: number): void {
    this.streamRadiusScale = Math.max(0.55, Math.min(1.3, streamRadiusScale));
    this.lodDistanceScale = Math.max(0.6, Math.min(1.3, lodDistanceScale));
  }

  public setSpawnExclusion(exclusion?: { x: number; z: number; radius: number }): void {
    this.spawnExclusion = exclusion;
  }

  public setExtraExclusion(fn?: (x: number, z: number, layer: VegetationLayer) => boolean): void {
    this.extraExclusion = fn;
  }

  /**
   * Unloads super-chunks overlapping a world circle so newly constructed or expanded
   * settlements regenerate vegetation around updated exclusion footprints.
   */
  public invalidateArea(x: number, z: number, radius: number): void {
    const keysToDrop: string[] = [];
    const padRadiusSq = (radius + VEGETATION_SUPER_CHUNK_METERS) * (radius + VEGETATION_SUPER_CHUNK_METERS);
    for (const [key, slot] of this.superChunks) {
      const dx = slot.centerX - x;
      const dz = slot.centerZ - z;
      if (dx * dx + dz * dz <= padRadiusSq) {
        keysToDrop.push(key);
      }
    }
    for (let i = 0; i < keysToDrop.length; i++) {
      const slot = this.superChunks.get(keysToDrop[i]);
      if (slot) this.unloadSlot(keysToDrop[i], slot);
    }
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
   * Removes trees, boulders, shrubs, or props rooted near modified/excavated terrain
   * so excavated craters and leveled pads clear vegetation both visually and physically.
   */
  public removeInstancesNear(wx: number, wy: number, wz: number, radius: number): number {
    let removedCount = 0;
    const rSq = radius * radius;
    const dirtySlots: SuperChunkSlot[] = [];

    this.queryOverlappingSlots(wx, wz, radius + 2, (slot) => {
      let slotChanged = false;
      for (let i = 0; i < slot.records.length; i++) {
        const rec = slot.records[i];
        if (this.modStore.isRemoved(rec.id)) continue;
        const dx = rec.x - wx;
        const dz = rec.z - wz;
        if (dx * dx + dz * dz > rSq) continue;
        const baseY = slot.anchoredToVoxels ? rec.y : rec.smoothY;
        if (Math.abs(baseY - wy) > 4.0) continue;

        this.modStore.markRemoved(rec.id);
        removedCount++;
        slotChanged = true;

        const nearUnit = this.nearOccluders.get(rec.id);
        if (nearUnit) {
          this.demoteNearUnit(nearUnit, slot);
        }
      }
      if (slotChanged && slot.builtTier !== 'none') {
        dirtySlots.push(slot);
      }
    });

    for (let i = 0; i < dirtySlots.length; i++) {
      const slot = dirtySlots[i];
      this.buildSlotMeshes(slot, slot.builtTier, slot.anchoredToVoxels, true);
    }

    return removedCount;
  }

  /**
   * Raycasts strictly against standing tree records in loaded super-chunks.
   * Never matches shrubs, grass, flowers, rocks, or already-removed trees.
   */
  public raycastTree(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDistance: number,
  ): TreeRaycastHit | null {
    const endX = ox + dx * maxDistance;
    const endZ = oz + dz * maxDistance;
    const pad = 6.5;
    const minScx = Math.floor((Math.min(ox, endX) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScx = Math.floor((Math.max(ox, endX) + pad) / VEGETATION_SUPER_CHUNK_METERS);
    const minScz = Math.floor((Math.min(oz, endZ) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScz = Math.floor((Math.max(oz, endZ) + pad) / VEGETATION_SUPER_CHUNK_METERS);

    let bestHit: TreeRaycastHit | null = null;
    for (let scz = minScz; scz <= maxScz; scz++) {
      for (let scx = minScx; scx <= maxScx; scx++) {
        const slot = this.superChunks.get(superKey(scx, scz));
        if (!slot || slot.records.length === 0 || slot.builtTier === 'none') continue;
        const hit = raycastTreeRecords(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          bestHit ? bestHit.distance : maxDistance,
          slot.records,
          slot.anchoredToVoxels,
          (id) => this.modStore.isRemoved(id),
        );
        if (hit && (!bestHit || hit.distance < bestHit.distance)) {
          bestHit = hit;
        }
      }
    }
    return bestHit;
  }

  /**
   * Raycasts against standing harvestable rock props (boulders and rock clusters) in loaded super-chunks.
   */
  public raycastRockProp(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDistance: number,
  ): {
    rec: VegetationInstanceRecord;
    anchorY: number;
    radius: number;
    height: number;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null {
    const endX = ox + dx * maxDistance;
    const endZ = oz + dz * maxDistance;
    const pad = 4.5;
    const minScx = Math.floor((Math.min(ox, endX) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScx = Math.floor((Math.max(ox, endX) + pad) / VEGETATION_SUPER_CHUNK_METERS);
    const minScz = Math.floor((Math.min(oz, endZ) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScz = Math.floor((Math.max(oz, endZ) + pad) / VEGETATION_SUPER_CHUNK_METERS);

    let bestDist = maxDistance;
    let best: {
      rec: VegetationInstanceRecord;
      anchorY: number;
      radius: number;
      height: number;
      distance: number;
      hitPoint: { x: number; y: number; z: number };
    } | null = null;

    for (let scz = minScz; scz <= maxScz; scz++) {
      for (let scx = minScx; scx <= maxScx; scx++) {
        const slot = this.superChunks.get(superKey(scx, scz));
        if (!slot || slot.records.length === 0 || slot.builtTier === 'none') continue;
        for (let i = 0; i < slot.records.length; i++) {
          const rec = slot.records[i];
          if (rec.speciesId !== 'boulder_mossy' && rec.speciesId !== 'rock_cluster') continue;
          if (this.modStore.isRemoved(rec.id)) continue;

          const sp = VEGETATION_CATALOG[rec.speciesId];
          const anchorY = slot.anchoredToVoxels ? rec.y : rec.smoothY;
          const r = Math.max(0.6, sp.collision.radius * rec.scale * 1.15);
          const h = Math.max(0.75, sp.collision.height * rec.scale);
          const cx = rec.x;
          const cy = anchorY + h * 0.48;
          const cz = rec.z;

          const ocX = ox - cx;
          const ocY = oy - cy;
          const ocZ = oz - cz;
          const b = ocX * dx + ocY * dy + ocZ * dz;
          const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
          const disc = b * b - c;
          if (disc < 0) continue;

          const sqrtDisc = Math.sqrt(disc);
          let t = -b - sqrtDisc;
          if (t < 0) t = -b + sqrtDisc;
          if (t < 0 || t > bestDist) continue;

          bestDist = t;
          best = {
            rec,
            anchorY,
            radius: r,
            height: h,
            distance: t,
            hitPoint: {
              x: ox + dx * t,
              y: oy + dy * t,
              z: oz + dz * t,
            },
          };
        }
      }
    }
    return best;
  }

  /**
   * Raycasts against standing forageable understory, fallen logs, roots, and aquatic flora.
   */
  public raycastForageableFlora(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDistance: number,
  ): {
    rec: VegetationInstanceRecord;
    anchorY: number;
    radius: number;
    height: number;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null {
    const endX = ox + dx * maxDistance;
    const endZ = oz + dz * maxDistance;
    const pad = 3.5;
    const minScx = Math.floor((Math.min(ox, endX) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScx = Math.floor((Math.max(ox, endX) + pad) / VEGETATION_SUPER_CHUNK_METERS);
    const minScz = Math.floor((Math.min(oz, endZ) - pad) / VEGETATION_SUPER_CHUNK_METERS);
    const maxScz = Math.floor((Math.max(oz, endZ) + pad) / VEGETATION_SUPER_CHUNK_METERS);

    let bestDist = maxDistance;
    let best: {
      rec: VegetationInstanceRecord;
      anchorY: number;
      radius: number;
      height: number;
      distance: number;
      hitPoint: { x: number; y: number; z: number };
    } | null = null;

    for (let scz = minScz; scz <= maxScz; scz++) {
      for (let scx = minScx; scx <= maxScx; scx++) {
        const slot = this.superChunks.get(superKey(scx, scz));
        if (!slot || slot.records.length === 0 || slot.builtTier === 'none') continue;
        for (let i = 0; i < slot.records.length; i++) {
          const rec = slot.records[i];
          if (rec.category === 'tree') continue;
          if (!isForageableFloraSpecies(rec.speciesId)) continue;
          if (this.modStore.isRemoved(rec.id)) continue;

          const sp = VEGETATION_CATALOG[rec.speciesId];
          const anchorY = slot.anchoredToVoxels ? rec.y : rec.smoothY;
          const r = Math.max(0.55, Math.min(1.8, (sp?.baseRadius ?? 0.6) * rec.scale * 0.95));
          const h = Math.max(0.55, Math.min(2.2, (sp?.baseHeight ?? 0.8) * rec.scale));
          const cx = rec.x;
          const cy = anchorY + h * 0.42;
          const cz = rec.z;

          const ocX = ox - cx;
          const ocY = oy - cy;
          const ocZ = oz - cz;
          const b = ocX * dx + ocY * dy + ocZ * dz;
          const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
          const disc = b * b - c;
          if (disc < 0) continue;

          const sqrtDisc = Math.sqrt(disc);
          let t = -b - sqrtDisc;
          if (t < 0) t = -b + sqrtDisc;
          if (t < 0 || t > bestDist) continue;

          bestDist = t;
          best = {
            rec,
            anchorY,
            radius: r,
            height: h,
            distance: t,
            hitPoint: {
              x: ox + dx * t,
              y: oy + dy * t,
              z: oz + dz * t,
            },
          };
        }
      }
    }
    return best;
  }

  /**
   * Removes a single vegetation instance cleanly (trunk, branches, canopy) and prevents regeneration.
   */
  public removeInstanceById(
    instanceId: string,
  ): { rec: VegetationInstanceRecord; useVoxelAnchor: boolean } | null {
    if (this.modStore.isRemoved(instanceId)) return null;

    let foundSlot: SuperChunkSlot | null = null;
    let foundRec: VegetationInstanceRecord | null = null;

    for (const slot of this.superChunks.values()) {
      for (let i = 0; i < slot.records.length; i++) {
        if (slot.records[i].id === instanceId) {
          foundSlot = slot;
          foundRec = slot.records[i];
          break;
        }
      }
      if (foundRec) break;
    }

    if (!foundSlot || !foundRec) return null;

    this.modStore.markRemoved(instanceId);
    const nearUnit = this.nearOccluders.get(instanceId);
    if (nearUnit) {
      this.demoteNearUnit(nearUnit, foundSlot);
    }
    if (foundSlot.builtTier !== 'none') {
      this.buildSlotMeshes(foundSlot, foundSlot.builtTier, foundSlot.anchoredToVoxels, true);
    }
    return { rec: foundRec, useVoxelAnchor: foundSlot.anchoredToVoxels };
  }

  /**
   * Removes a targeted tree from the persistent forest and spawns a gravity-driven
   * falling transition of that exact tree (trunk + branches + canopy) before cleanup.
   */
  public fellTreeById(
    instanceId: string,
    fallDirX: number,
    fallDirZ: number,
    onImpact?: (rec: VegetationInstanceRecord, impactX: number, impactY: number, impactZ: number) => void,
  ): { rec: VegetationInstanceRecord; anchorY: number } | null {
    const removed = this.removeInstanceById(instanceId);
    if (!removed) return null;

    const { rec, useVoxelAnchor } = removed;
    const anchorY = useVoxelAnchor ? rec.y : rec.smoothY;
    const spDef = VEGETATION_CATALOG[rec.speciesId];
    const geoSet = this.lib.species[rec.speciesId];
    const treeHeight = Math.max(4.5, spDef.baseHeight * rec.scale);

    const len = Math.hypot(fallDirX, fallDirZ);
    const dirX = len > 0.05 ? fallDirX / len : Math.sin(rec.yaw);
    const dirZ = len > 0.05 ? fallDirZ / len : Math.cos(rec.yaw);

    const rootPivot = new THREE.Group();
    rootPivot.name = `FellingTree_${rec.id}`;
    rootPivot.position.set(rec.x, anchorY, rec.z);

    const innerGroup = new THREE.Group();
    innerGroup.rotation.set(rec.tiltX, rec.yaw, rec.tiltZ);
    innerGroup.scale.setScalar(rec.scale);
    rootPivot.add(innerGroup);

    const barkMat =
      rec.speciesId === 'desert_cactus' ? this.lib.staticFoliageMaterial : this.lib.barkMaterial;
    const folMat =
      spDef.windSwayStrength > 0.05 ? this.lib.foliageMaterial : this.lib.staticFoliageMaterial;

    let barkMesh: THREE.InstancedMesh | null = null;
    if (geoSet.lod0Bark) {
      barkMesh = new THREE.InstancedMesh(geoSet.lod0Bark, barkMat, 1);
      barkMesh.frustumCulled = false;
      barkMesh.castShadow = true;
      barkMesh.receiveShadow = true;
      barkMesh.setMatrixAt(0, _identityMatrix);
      applyVegetationInstanceColor(rec, true, this.world, _tmpColor);
      barkMesh.setColorAt(0, _tmpColor);
      barkMesh.instanceMatrix.needsUpdate = true;
      if (barkMesh.instanceColor) barkMesh.instanceColor.needsUpdate = true;
      innerGroup.add(barkMesh);
    }

    let folMesh: THREE.InstancedMesh | null = null;
    if (geoSet.lod0Foliage) {
      folMesh = new THREE.InstancedMesh(geoSet.lod0Foliage, folMat, 1);
      folMesh.frustumCulled = false;
      folMesh.castShadow = true;
      folMesh.receiveShadow = true;
      folMesh.setMatrixAt(0, _identityMatrix);
      applyVegetationInstanceColor(rec, false, this.world, _tmpColor);
      folMesh.setColorAt(0, _tmpColor);
      folMesh.instanceMatrix.needsUpdate = true;
      if (folMesh.instanceColor) folMesh.instanceColor.needsUpdate = true;
      innerGroup.add(folMesh);
    }

    this.fellingTreesGroup.add(rootPivot);
    this.fellingTrees.push({
      rec,
      anchorY,
      rootPivot,
      fallAxis: new THREE.Vector3(dirZ, 0, -dirX).normalize(),
      fallDirX: dirX,
      fallDirZ: dirZ,
      treeHeight,
      barkMesh,
      folMesh,
      elapsed: 0,
      impactFired: false,
      onImpact,
    });

    return { rec, anchorY };
  }

  private stepFellingTrees(dtSeconds: number): void {
    if (this.fellingTrees.length === 0) return;
    const fallDuration = 0.72;
    const settleDuration = 0.36;
    const totalDuration = fallDuration + settleDuration;
    const targetAngle = 1.49; // ~85.4 deg

    for (let i = this.fellingTrees.length - 1; i >= 0; i--) {
      const anim = this.fellingTrees[i];
      anim.elapsed += dtSeconds;

      if (anim.elapsed < fallDuration) {
        const u = Math.min(1, anim.elapsed / fallDuration);
        // Gravity-accelerated topple
        const angle = targetAngle * (u * u * (0.35 + 0.65 * u));
        anim.rootPivot.setRotationFromAxisAngle(anim.fallAxis, angle);
      } else {
        if (!anim.impactFired) {
          anim.impactFired = true;
          if (anim.onImpact) {
            const ix = anim.rec.x + anim.fallDirX * (anim.treeHeight * 0.48);
            const iz = anim.rec.z + anim.fallDirZ * (anim.treeHeight * 0.48);
            anim.onImpact(anim.rec, ix, anim.anchorY + 0.35, iz);
          }
        }
        const settleT = Math.min(1, (anim.elapsed - fallDuration) / settleDuration);
        const bounce = Math.sin(settleT * Math.PI) * 0.055 * (1 - settleT);
        anim.rootPivot.setRotationFromAxisAngle(anim.fallAxis, targetAngle - bounce);
        const fadeScale = Math.max(0.02, 1 - settleT * settleT);
        anim.rootPivot.scale.setScalar(fadeScale);
        anim.rootPivot.position.y = anim.anchorY - settleT * 0.45;
      }

      if (anim.elapsed >= totalDuration) {
        this.fellingTreesGroup.remove(anim.rootPivot);
        anim.barkMesh?.dispose();
        anim.folMesh?.dispose();
        this.fellingTrees.splice(i, 1);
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
          this.buildSlotMeshes(slot, 'lod0', useVoxelAnchor, true);
        }
        slot.group.visible = true;
      }
    }
    this.syncNearOccluders(centerX, centerZ, true);
  }

  public getEffectiveStreamRadius(isSoftwareGl: boolean, isCharacterActive: boolean): number {
    const lod2Radius = (isSoftwareGl ? 360 : 540) * this.streamRadiusScale;
    return isCharacterActive ? lod2Radius : Math.min(lod2Radius, 460 * this.streamRadiusScale);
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
    motionHint: VegetationMotionHint | null = null,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    const dtMs =
      this.lastElapsedSeconds > 0
        ? Math.min(80, Math.max(4, (elapsedSeconds - this.lastElapsedSeconds) * 1000))
        : 16.6;
    this.lastElapsedSeconds = elapsedSeconds;
    this.lib.windUniform.value = elapsedSeconds;
    this.stepFellingTrees(dtMs * 0.001);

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
      this.visibilityDirty = true;
      this.hasRevealingSlots = false;
      this.stats.loadedSuperChunks = 0;
      this.stats.pendingSuperChunks = 0;
      this.stats.activeTrees = 0;
      this.stats.activeUnderstory = 0;
      this.stats.activeProps = 0;
      this.stats.activeInstancedMeshes = 0;
      this.stats.activeNearOccluders = 0;
      this.stats.frustumCulledSlots = 0;
      this.stats.occlusionCulledSlots = 0;
      this.stats.understoryCulledSlots = 0;
      this.stats.aquaticCulledSlots = 0;
      this.stats.lastBuildMs = 0;
      return;
    }

    const lod0Radius = (isSoftwareGl ? 68 : 94) * this.lodDistanceScale;
    const lod1Radius = (isSoftwareGl ? 195 : 275) * this.lodDistanceScale;
    const lod0DemoteRadius = lod0Radius + 16;
    const lod1DemoteRadius = lod1Radius + 24;
    const streamRadiusMeters = this.getEffectiveStreamRadius(isSoftwareGl, isCharacterActive);
    const streamRadSc = Math.ceil(streamRadiusMeters / VEGETATION_SUPER_CHUNK_METERS);
    const unloadDistSq = (streamRadiusMeters + 84) * (streamRadiusMeters + 84);

    let dirX = 0;
    let dirZ = 0;
    let leadX = 0;
    let leadZ = 0;
    if (motionHint) {
      const lookScale = motionHint.lookaheadStrength ?? 1;
      const speed = Math.hypot(motionHint.vx, motionHint.vz);
      const fLen = Math.hypot(motionHint.fwdX, motionHint.fwdZ);
      const nfX = fLen > 1e-4 ? motionHint.fwdX / fLen : 0;
      const nfZ = fLen > 1e-4 ? motionHint.fwdZ / fLen : 0;
      if (speed > 0.35) {
        const nvX = motionHint.vx / speed;
        const nvZ = motionHint.vz / speed;
        dirX = nvX * 0.72 + nfX * 0.28;
        dirZ = nvZ * 0.72 + nfZ * 0.28;
        const dLen = Math.hypot(dirX, dirZ);
        if (dLen > 1e-4) {
          dirX /= dLen;
          dirZ /= dLen;
        }
        const leadDist = Math.min(28, speed * 1.85) * lookScale;
        leadX = dirX * leadDist;
        leadZ = dirZ * leadDist;
      } else if (fLen > 1e-4) {
        dirX = nfX;
        dirZ = nfZ;
        const leadDist = 12 * lookScale;
        leadX = dirX * leadDist;
        leadZ = dirZ * leadDist;
      }
    }

    const predFocusX = focusX + leadX;
    const predFocusZ = focusZ + leadZ;
    const centerScx = Math.floor(predFocusX / VEGETATION_SUPER_CHUNK_METERS);
    const centerScz = Math.floor(predFocusZ / VEGETATION_SUPER_CHUNK_METERS);

    // 1. Unload distant super-chunks cleanly with hysteresis margin beyond fog horizon
    for (const [key, slot] of this.superChunks) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      if (dx * dx + dz * dz > unloadDistSq) {
        this.unloadSlot(key, slot);
      }
    }

    // 2. Discover desired super-chunks & target LOD tiers (with tier-downgrade hysteresis + directional priority)
    const neededBuilds = this.scratchNeededBuilds;
    neededBuilds.length = 0;

    for (let dz = -streamRadSc; dz <= streamRadSc; dz++) {
      for (let dx = -streamRadSc; dx <= streamRadSc; dx++) {
        const scx = centerScx + dx;
        const scz = centerScz + dz;
        const cx = (scx + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const cz = (scz + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const ddx = cx - focusX;
        const ddz = cz - focusZ;
        const distSq = ddx * ddx + ddz * ddz;
        const pdx = cx - predFocusX;
        const pdz = cz - predFocusZ;
        const predDistSq = pdx * pdx + pdz * pdz;
        if (
          distSq > streamRadiusMeters * streamRadiusMeters &&
          predDistSq > (streamRadiusMeters * 0.92) * (streamRadiusMeters * 0.92)
        ) {
          continue;
        }

        const dist = Math.sqrt(distSq);
        let dirBias = 1;
        if (dist > 4 && (dirX !== 0 || dirZ !== 0)) {
          const forwardDot = (ddx * dirX + ddz * dirZ) / dist;
          dirBias = 1 - Math.max(-0.15, forwardDot) * 0.42;
        }
        const priorityScore = distSq * dirBias;

        const wantVoxelAnchor = isCharacterActive && dist <= 78;
        const key = superKey(scx, scz);
        const existing = this.superChunks.get(key);

        let desiredTier: SuperChunkTier;
        if (!existing || existing.builtTier === 'none') {
          desiredTier = dist <= lod0Radius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
        } else if (existing.builtTier === 'lod0') {
          desiredTier = dist <= lod0DemoteRadius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
        } else if (existing.builtTier === 'lod1') {
          desiredTier = dist <= lod0Radius ? 'lod0' : dist <= lod1DemoteRadius ? 'lod1' : 'lod2';
        } else {
          desiredTier = dist <= lod0Radius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
        }

        if (!existing) {
          if (!this.pendingSet.has(key)) {
            this.pendingSet.add(key);
            this.pendingQueue.push({ key, scx, scz, distSq, priorityScore });
          }
        } else if (
          existing.builtTier !== desiredTier ||
          (desiredTier === 'lod0' && existing.anchoredToVoxels !== wantVoxelAnchor)
        ) {
          neededBuilds.push({
            slot: existing,
            targetTier: desiredTier,
            distSq,
            priorityScore,
            useVoxel: wantVoxelAnchor,
          });
        }
      }
    }

    // 3. Process progressive CPU-budgeted generation + LOD mesh rebuilds (directional priority first)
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
          this.buildSlotMeshes(slot, 'lod0', true, true);
          actions++;
        }
      }
    }

    if (this.pendingQueue.length > 0) {
      // Refresh priority scores for stale queued slots relative to moving focus
      for (let i = 0; i < this.pendingQueue.length; i++) {
        const it = this.pendingQueue[i];
        const cx = (it.scx + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const cz = (it.scz + 0.5) * VEGETATION_SUPER_CHUNK_METERS;
        const ddx = cx - focusX;
        const ddz = cz - focusZ;
        const dSq = ddx * ddx + ddz * ddz;
        it.distSq = dSq;
        const d = Math.sqrt(dSq);
        const fDot = d > 4 && (dirX !== 0 || dirZ !== 0) ? (ddx * dirX + ddz * dirZ) / d : 0;
        it.priorityScore = dSq * (1 - Math.max(-0.15, fDot) * 0.42);
      }
      if (this.pendingQueue.length > 1) {
        this.pendingQueue.sort((a, b) => a.priorityScore - b.priorityScore);
      }
    }

    const useConceal = this.concealmentDurationMs > 1;
    while (this.pendingQueue.length > 0 && actions < maxActions) {
      if (actions > 0 && performance.now() - startMs > budgetMs) break;
      const item = this.pendingQueue.shift()!;
      this.pendingSet.delete(item.key);
      if (this.superChunks.has(item.key)) continue;

      const dist = Math.sqrt(item.distSq);
      const tier: SuperChunkTier =
        dist <= lod0Radius ? 'lod0' : dist <= lod1Radius ? 'lod1' : 'lod2';
      const slot = this.getOrGenerateSlot(item.scx, item.scz);
      this.buildSlotMeshes(slot, tier, isCharacterActive && dist <= 78, !useConceal);
      actions++;
    }

    if (neededBuilds.length > 0 && actions < maxActions) {
      if (neededBuilds.length > 1) {
        neededBuilds.sort((a, b) => a.priorityScore - b.priorityScore);
      }
      for (let i = 0; i < neededBuilds.length && actions < maxActions; i++) {
        if (actions > 0 && performance.now() - startMs > budgetMs) break;
        const job = neededBuilds[i];
        this.buildSlotMeshes(job.slot, job.targetTier, job.useVoxel, !useConceal);
        actions++;
      }
    }

    // 4. Sync near-player individual occludable tree/boulder units for native OcclusionFader
    this.syncNearOccluders(focusX, focusZ, isCharacterActive);

    const buildMs = performance.now() - startMs;
    const revealStep = this.concealmentDurationMs > 1 ? dtMs / this.concealmentDurationMs : 1;

    // 5. Layered Frustum + HZB Occlusion Culling, Bayer reveal completion & Stationary Cache Skip
    if (
      actions === 0 &&
      !this.visibilityDirty &&
      !this.hasRevealingSlots &&
      visibility?.isStaticVisibilityCacheValid()
    ) {
      visibility.metrics.vegSlotsFrustumCulled = this.stats.frustumCulledSlots ?? 0;
      visibility.metrics.vegSlotsOcclusionCulled = this.stats.occlusionCulledSlots ?? 0;
      visibility.metrics.vegUnderstoryCulled = this.stats.understoryCulledSlots ?? 0;
      visibility.metrics.vegAquaticCulled = this.stats.aquaticCulledSlots ?? 0;
      this.stats.loadedSuperChunks = this.superChunks.size;
      this.stats.pendingSuperChunks = this.pendingQueue.length;
      this.stats.activeNearOccluders = this.nearOccluders.size;
      this.stats.lastBuildMs = Number(buildMs.toFixed(2));
      return;
    }

    let activeTrees = 0;
    let activeUnderstory = 0;
    let activeProps = 0;
    let activeInstancedMeshes = 0;
    let frustumCulledSlots = 0;
    let occlusionCulledSlots = 0;
    let understoryCulledSlots = 0;
    let aquaticCulledSlots = 0;
    let anyRevealing = false;
    const understoryMaxDist = lod0Radius + 18;

    for (const slot of this.superChunks.values()) {
      if (slot.meshes.length === 0) {
        slot.group.visible = false;
        continue;
      }

      const wasRevealing = slot.revealProgress < 1;
      if (wasRevealing) {
        slot.revealProgress = Math.min(1, slot.revealProgress + revealStep);
        if (slot.revealProgress < 1) anyRevealing = true;
      }
      const justFinished = wasRevealing && slot.revealProgress >= 1;
      if (wasRevealing) {
        for (let i = 0; i < slot.meshes.length; i++) {
          const m = slot.meshes[i];
          m.userData.revealProgress = slot.revealProgress;
          if (justFinished && m.userData.steadyMaterial) {
            m.material = m.userData.steadyMaterial as THREE.Material;
          }
        }
      }

      const center = _boxCenter.set(
        slot.centerX,
        (slot.minY + slot.maxY) * 0.5,
        slot.centerZ,
      );
      const dist = Math.hypot(center.x - focusX, center.z - focusZ);
      const inRange = dist <= streamRadiusMeters + 32;
      if (!inRange) {
        slot.group.visible = false;
        frustumCulledSlots++;
        continue;
      }

      const slotVis = visibility
        ? visibility.testBoxVisibility(
            slot.boundingBox.min.x,
            slot.boundingBox.min.y,
            slot.boundingBox.min.z,
            slot.boundingBox.max.x,
            slot.boundingBox.max.y,
            slot.boundingBox.max.z,
            frustum,
            1.6,
            22,
          )
        : frustum.intersectsBox(slot.boundingBox)
          ? 'visible'
          : 'frustum';

      if (slotVis !== 'visible') {
        slot.group.visible = false;
        if (slotVis === 'occluded') occlusionCulledSlots++;
        else frustumCulledSlots++;
        continue;
      }

      slot.group.visible = true;

      // Independent per-layer culling (trees/props/understory/aquatic)
      if (slot.treeMeshCount > 0) {
        const vis = visibility
          ? visibility.testBoxVisibility(
              slot.treeBox.min.x,
              slot.treeBox.min.y,
              slot.treeBox.min.z,
              slot.treeBox.max.x,
              slot.treeBox.max.y,
              slot.treeBox.max.z,
              frustum,
              1.6,
              22,
            ) === 'visible'
          : frustum.intersectsBox(slot.treeBox);
        slot.treeGroup.visible = vis;
        if (vis) {
          activeTrees += slot.treeCount;
          activeInstancedMeshes += slot.treeMeshCount;
        }
      } else {
        slot.treeGroup.visible = false;
      }

      if (slot.propMeshCount > 0) {
        const vis = visibility
          ? visibility.testBoxVisibility(
              slot.propBox.min.x,
              slot.propBox.min.y,
              slot.propBox.min.z,
              slot.propBox.max.x,
              slot.propBox.max.y,
              slot.propBox.max.z,
              frustum,
              1.1,
              16,
            ) === 'visible'
          : frustum.intersectsBox(slot.propBox);
        slot.propGroup.visible = vis;
        if (vis) {
          activeProps += slot.propCount;
          activeInstancedMeshes += slot.propMeshCount;
        }
      } else {
        slot.propGroup.visible = false;
      }

      if (slot.understoryMeshCount > 0) {
        let vis = dist <= understoryMaxDist;
        if (vis) {
          vis = visibility
            ? visibility.testBoxVisibility(
                slot.understoryBox.min.x,
                slot.understoryBox.min.y,
                slot.understoryBox.min.z,
                slot.understoryBox.max.x,
                slot.understoryBox.max.y,
                slot.understoryBox.max.z,
                frustum,
                0.9,
                14,
              ) === 'visible'
            : frustum.intersectsBox(slot.understoryBox);
        }
        slot.understoryGroup.visible = vis;
        if (vis) {
          activeUnderstory += slot.understoryCount;
          activeInstancedMeshes += slot.understoryMeshCount;
        } else {
          understoryCulledSlots++;
        }
      } else {
        slot.understoryGroup.visible = false;
      }

      if (slot.aquaticMeshCount > 0) {
        const vis = visibility
          ? visibility.testBoxVisibility(
              slot.aquaticBox.min.x,
              slot.aquaticBox.min.y,
              slot.aquaticBox.min.z,
              slot.aquaticBox.max.x,
              slot.aquaticBox.max.y,
              slot.aquaticBox.max.z,
              frustum,
              1.2,
              18,
            ) === 'visible'
          : frustum.intersectsBox(slot.aquaticBox);
        slot.aquaticGroup.visible = vis;
        if (vis) {
          activeUnderstory += slot.aquaticCount;
          activeInstancedMeshes += slot.aquaticMeshCount;
        } else {
          aquaticCulledSlots++;
        }
      } else {
        slot.aquaticGroup.visible = false;
      }
    }

    this.hasRevealingSlots = anyRevealing;
    this.visibilityDirty = false;
    this.stats.loadedSuperChunks = this.superChunks.size;
    this.stats.pendingSuperChunks = this.pendingQueue.length;
    this.stats.activeTrees = activeTrees;
    this.stats.activeUnderstory = activeUnderstory;
    this.stats.activeProps = activeProps;
    this.stats.activeInstancedMeshes = activeInstancedMeshes;
    this.stats.activeNearOccluders = this.nearOccluders.size;
    this.stats.frustumCulledSlots = frustumCulledSlots;
    this.stats.occlusionCulledSlots = occlusionCulledSlots;
    this.stats.understoryCulledSlots = understoryCulledSlots;
    this.stats.aquaticCulledSlots = aquaticCulledSlots;
    this.stats.lastBuildMs = Number(buildMs.toFixed(2));
    if (visibility) {
      visibility.metrics.vegSlotsFrustumCulled = frustumCulledSlots;
      visibility.metrics.vegSlotsOcclusionCulled = occlusionCulledSlots;
      visibility.metrics.vegUnderstoryCulled = understoryCulledSlots;
      visibility.metrics.vegAquaticCulled = aquaticCulledSlots;
    }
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

  private recycleNearUnit(unit: NearOccluderUnit): void {
    this.nearOccludersGroup.remove(unit.group);
    if (this.nearOccluderPool.length < 72) {
      this.nearOccluderPool.push(unit);
    } else {
      unit.barkMesh?.dispose();
      unit.folMesh?.dispose();
    }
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

    let unit = this.nearOccluderPool.pop();
    if (!unit) {
      const group = new THREE.Group();
      group.userData.cameraFadeUnit = true;
      unit = {
        id: rec.id,
        slotKey: slot.key,
        rec,
        anchoredToVoxels: slot.anchoredToVoxels,
        group,
        barkMesh: null,
        folMesh: null,
      };
    } else {
      unit.id = rec.id;
      unit.slotKey = slot.key;
      unit.rec = rec;
      unit.anchoredToVoxels = slot.anchoredToVoxels;
    }

    const group = unit.group;
    group.name = `VegOccluder_${rec.id}`;
    group.userData.cameraFadeUnit = true;
    group.userData.vegetationId = rec.id;
    group.userData.vegetationSpeciesId = rec.speciesId;

    const anchorY = slot.anchoredToVoxels ? rec.y : rec.smoothY;
    group.position.set(rec.x, anchorY, rec.z);
    group.rotation.set(rec.tiltX, rec.yaw, rec.tiltZ);
    group.scale.setScalar(rec.scale);

    const castsShadow = shouldVegetationCastShadow(rec.speciesId, spDef.category);

    if (geoSet.lod0Bark) {
      let barkMesh = unit.barkMesh;
      if (!barkMesh) {
        barkMesh = new THREE.InstancedMesh(geoSet.lod0Bark, barkMat, 1);
        barkMesh.frustumCulled = false;
        barkMesh.receiveShadow = true;
        barkMesh.userData.cameraNoConfinement = true;
        unit.barkMesh = barkMesh;
      } else {
        barkMesh.geometry = geoSet.lod0Bark;
        barkMesh.material = barkMat;
      }
      barkMesh.castShadow = castsShadow;
      barkMesh.setMatrixAt(0, _identityMatrix);
      applyVegetationInstanceColor(rec, true, this.world, _tmpColor);
      barkMesh.setColorAt(0, _tmpColor);
      barkMesh.instanceMatrix.needsUpdate = true;
      if (barkMesh.instanceColor) barkMesh.instanceColor.needsUpdate = true;
      barkMesh.boundingSphere = null;
      barkMesh.computeBoundingSphere();
      barkMesh.userData.cameraAimIgnore = !spDef.collision.cameraSolidStop;
      if (barkMesh.parent !== group) {
        group.add(barkMesh);
      }
    } else if (unit.barkMesh && unit.barkMesh.parent === group) {
      group.remove(unit.barkMesh);
    }

    if (geoSet.lod0Foliage) {
      let folMesh = unit.folMesh;
      if (!folMesh) {
        folMesh = new THREE.InstancedMesh(geoSet.lod0Foliage, folMat, 1);
        folMesh.frustumCulled = false;
        folMesh.receiveShadow = true;
        folMesh.userData.cameraNoConfinement = true;
        folMesh.userData.cameraAimIgnore = true;
        unit.folMesh = folMesh;
      } else {
        folMesh.geometry = geoSet.lod0Foliage;
        folMesh.material = folMat;
      }
      folMesh.castShadow = castsShadow;
      folMesh.setMatrixAt(0, _identityMatrix);
      applyVegetationInstanceColor(rec, false, this.world, _tmpColor);
      folMesh.setColorAt(0, _tmpColor);
      folMesh.instanceMatrix.needsUpdate = true;
      if (folMesh.instanceColor) folMesh.instanceColor.needsUpdate = true;
      folMesh.boundingSphere = null;
      folMesh.computeBoundingSphere();
      if (folMesh.parent !== group) {
        group.add(folMesh);
      }
    } else if (unit.folMesh && unit.folMesh.parent === group) {
      group.remove(unit.folMesh);
    }

    group.updateMatrixWorld(true);
    this.nearOccludersGroup.add(group);
    this.nearOccluders.set(rec.id, unit);
  }

  private demoteNearUnit(unit: NearOccluderUnit, slot?: SuperChunkSlot): void {
    if (slot) {
      const binding = slot.batchBindings.get(unit.id);
      if (binding) {
        this.setBatchBindingHidden(binding, false, slot.anchoredToVoxels);
      }
    }
    this.recycleNearUnit(unit);
    this.nearOccluders.delete(unit.id);
  }

  private clearSlotNearOccluders(slot: SuperChunkSlot): void {
    for (const [id, unit] of this.nearOccluders) {
      if (unit.slotKey === slot.key) {
        this.recycleNearUnit(unit);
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
      this.recycleNearUnit(unit);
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
          this.extraExclusion,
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

    const treeGroup = new THREE.Group();
    treeGroup.name = `VegTrees_${scx}_${scz}`;
    const propGroup = new THREE.Group();
    propGroup.name = `VegProps_${scx}_${scz}`;
    const understoryGroup = new THREE.Group();
    understoryGroup.name = `VegUnderstory_${scx}_${scz}`;
    const aquaticGroup = new THREE.Group();
    aquaticGroup.name = `VegAquatic_${scx}_${scz}`;
    group.add(treeGroup, propGroup, understoryGroup, aquaticGroup);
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
      revealProgress: 1,
      group,
      treeGroup,
      propGroup,
      understoryGroup,
      aquaticGroup,
      treeBox: new THREE.Box3(),
      propBox: new THREE.Box3(),
      understoryBox: new THREE.Box3(),
      aquaticBox: new THREE.Box3(),
      treeCount: 0,
      propCount: 0,
      understoryCount: 0,
      aquaticCount: 0,
      treeMeshCount: 0,
      propMeshCount: 0,
      understoryMeshCount: 0,
      aquaticMeshCount: 0,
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
      m.parent?.remove(m);
      m.dispose();
    }
    slot.meshes.length = 0;
    slot.treeBox.makeEmpty();
    slot.propBox.makeEmpty();
    slot.understoryBox.makeEmpty();
    slot.aquaticBox.makeEmpty();
    slot.treeCount = 0;
    slot.propCount = 0;
    slot.understoryCount = 0;
    slot.aquaticCount = 0;
    slot.treeMeshCount = 0;
    slot.propMeshCount = 0;
    slot.understoryMeshCount = 0;
    slot.aquaticMeshCount = 0;
    this.visibilityDirty = true;
  }

  private buildSlotMeshes(
    slot: SuperChunkSlot,
    tier: SuperChunkTier,
    useVoxelAnchor: boolean,
    instantReveal = true,
  ): void {
    this.clearSlotMeshes(slot);
    slot.builtTier = tier;
    slot.anchoredToVoxels = useVoxelAnchor;
    slot.revealProgress = instantReveal || this.concealmentDurationMs <= 1 ? 1 : 0.06;
    this.visibilityDirty = true;
    if (slot.revealProgress < 1) {
      this.hasRevealingSlots = true;
    }

    if (tier === 'none' || slot.records.length === 0) return;

    // Group records cleanly by speciesId for minimal InstancedMesh draw calls (reusing scratch maps/arrays)
    const bySpecies = this.scratchBySpecies;
    bySpecies.clear();
    for (let i = 0; i < slot.records.length; i++) {
      const rec = slot.records[i];
      if (this.modStore.isRemoved(rec.id)) continue;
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
        arr = this.scratchSpeciesArrays.get(rec.speciesId);
        if (!arr) {
          arr = [];
          this.scratchSpeciesArrays.set(rec.speciesId, arr);
        } else {
          arr.length = 0;
        }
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

      const castsShadow =
        tier === 'lod0' && shouldVegetationCastShadow(speciesId, spDef.category);

      const useTransMat = slot.revealProgress < 1;
      const barkMatActive = useTransMat ? this.lib.getTransitionMaterial(barkMat) : barkMat;
      const folMatActive = useTransMat ? this.lib.getTransitionMaterial(folMat) : folMat;

      const layerGroup =
        spDef.category === 'tree'
          ? slot.treeGroup
          : spDef.category === 'prop'
            ? slot.propGroup
            : spDef.category === 'aquatic'
              ? slot.aquaticGroup
              : slot.understoryGroup;
      const layerBox =
        spDef.category === 'tree'
          ? slot.treeBox
          : spDef.category === 'prop'
            ? slot.propBox
            : spDef.category === 'aquatic'
              ? slot.aquaticBox
              : slot.understoryBox;
      const hPad = spDef.category === 'tree' ? 4.2 : spDef.category === 'prop' ? 2.4 : 1.4;
      const yPadTop =
        spDef.category === 'tree'
          ? 14
          : speciesId === 'mangrove_root' || speciesId === 'kelp_giant'
            ? 8.5
            : spDef.category === 'prop'
              ? 3.6
              : 2.3;

      for (let i = 0; i < count; i++) {
        const rec = list[i];
        const ay = useVoxelAnchor ? rec.y : rec.smoothY;
        if (rec.x - hPad < layerBox.min.x) layerBox.min.x = rec.x - hPad;
        if (rec.x + hPad > layerBox.max.x) layerBox.max.x = rec.x + hPad;
        if (ay - 1.5 < layerBox.min.y) layerBox.min.y = ay - 1.5;
        if (ay + yPadTop > layerBox.max.y) layerBox.max.y = ay + yPadTop;
        if (rec.z - hPad < layerBox.min.z) layerBox.min.z = rec.z - hPad;
        if (rec.z + hPad > layerBox.max.z) layerBox.max.z = rec.z + hPad;
      }

      if (spDef.category === 'tree') slot.treeCount += count;
      else if (spDef.category === 'prop') slot.propCount += count;
      else if (spDef.category === 'aquatic') slot.aquaticCount += count;
      else slot.understoryCount += count;

      let barkIm: THREE.InstancedMesh | null = null;
      if (barkGeo) {
        barkIm = new THREE.InstancedMesh(barkGeo, barkMatActive, count);
        barkIm.frustumCulled = false; // SuperChunk & per-layer bounding boxes drive culling cleanly
        barkIm.castShadow = castsShadow;
        barkIm.receiveShadow = true;
        barkIm.userData.steadyMaterial = barkMat;
        barkIm.userData.revealProgress = slot.revealProgress;

        for (let i = 0; i < count; i++) {
          const rec = list[i];
          writeInstanceTransform(rec, useVoxelAnchor, _dummy.matrix);
          barkIm.setMatrixAt(i, _dummy.matrix);

          applyVegetationInstanceColor(rec, true, this.world, _tmpColor);
          barkIm.setColorAt(i, _tmpColor);
        }
        barkIm.instanceMatrix.needsUpdate = true;
        if (barkIm.instanceColor) barkIm.instanceColor.needsUpdate = true;
        barkIm.computeBoundingSphere();
        layerGroup.add(barkIm);
        slot.meshes.push(barkIm);
        if (spDef.category === 'tree') slot.treeMeshCount++;
        else if (spDef.category === 'prop') slot.propMeshCount++;
        else if (spDef.category === 'aquatic') slot.aquaticMeshCount++;
        else slot.understoryMeshCount++;
      }

      let folIm: THREE.InstancedMesh | null = null;
      if (folGeo) {
        folIm = new THREE.InstancedMesh(folGeo, folMatActive, count);
        folIm.frustumCulled = false;
        folIm.castShadow = castsShadow;
        folIm.receiveShadow = true;
        folIm.userData.steadyMaterial = folMat;
        folIm.userData.revealProgress = slot.revealProgress;

        for (let i = 0; i < count; i++) {
          const rec = list[i];
          writeInstanceTransform(rec, useVoxelAnchor, _dummy.matrix);
          folIm.setMatrixAt(i, _dummy.matrix);

          applyVegetationInstanceColor(rec, false, this.world, _tmpColor);
          folIm.setColorAt(i, _tmpColor);
        }
        folIm.instanceMatrix.needsUpdate = true;
        if (folIm.instanceColor) folIm.instanceColor.needsUpdate = true;
        folIm.computeBoundingSphere();
        layerGroup.add(folIm);
        slot.meshes.push(folIm);
        if (spDef.category === 'tree') slot.treeMeshCount++;
        else if (spDef.category === 'prop') slot.propMeshCount++;
        else if (spDef.category === 'aquatic') slot.aquaticMeshCount++;
        else slot.understoryMeshCount++;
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
    this.visibilityDirty = true;
  }

  private unloadAll(): void {
    for (const [key, slot] of this.superChunks) {
      this.unloadSlot(key, slot);
    }
  }

  public dispose(): void {
    this.pendingQueue.length = 0;
    this.pendingSet.clear();
    this.scratchNeededBuilds.length = 0;
    this.scratchBySpecies.clear();
    this.clearAllNearOccluders();
    for (let i = 0; i < this.nearOccluderPool.length; i++) {
      const u = this.nearOccluderPool[i];
      u.barkMesh?.dispose();
      u.folMesh?.dispose();
    }
    this.nearOccluderPool.length = 0;
    for (let i = 0; i < this.fellingTrees.length; i++) {
      const anim = this.fellingTrees[i];
      this.fellingTreesGroup.remove(anim.rootPivot);
      anim.barkMesh?.dispose();
      anim.folMesh?.dispose();
    }
    this.fellingTrees.length = 0;
    this.dummyEmptyGeo.dispose();
    this.unloadAll();
    this.lib.dispose();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
    if (this.nearOccludersGroup.parent) {
      this.nearOccludersGroup.parent.remove(this.nearOccludersGroup);
    }
    if (this.fellingTreesGroup.parent) {
      this.fellingTreesGroup.parent.remove(this.fellingTreesGroup);
    }
  }
}

export function getCatalogSpeciesCount(): number {
  return ALL_VEGETATION_SPECIES.length;
}
