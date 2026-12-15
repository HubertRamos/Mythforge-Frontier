import * as THREE from 'three';
import {
  BUILDING_PIECES,
  buildBarHudView,
  DEFAULT_BUILD_BAR_SLOTS,
  getBuildingPieceMaterialCost,
  isDoorPiece,
  isFortificationWallPiece,
} from './buildingCatalog';
import {
  buildObstaclesForProjectiles,
  buildObstaclesForStructures,
  getWalkableGroundHeightAt,
} from './buildingCollision';
import { BuildingModelLibrary } from './buildingModels';
import { BuildingRayHit } from './buildingRaycast';
import { findBestSnapCandidate } from './buildingSnap';
import {
  BUILDING_MAX_REACH,
  BuildingHudSnapshot,
  BuildingInstance,
  BuildingMaterialCostEntry,
  BuildingPieceId,
  BuildingPreviewState,
  BuildingTargetInfo,
  PlacementMode,
  SnapAnchorEvaluation,
} from './buildingTypes';
import { ITEM_REGISTRY } from '../inventory/itemRegistry';
import {
  computeConnectableWallPreviewState,
  computeConnectableWallState,
  CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN,
  CONNECTABLE_WALL_MAX_VERTICAL_STEP,
  ConnectableWallState,
  detectFortifiedSquarePerimeters,
  isConnectableWallPiece,
  isConventionalWallForConnectable,
} from './connectableWall';
import { validatePlacement, ValidationContext } from './buildingValidation';
import { recomputeStructuralIntegrity } from './structuralIntegrity';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  GameEnvironmentConfig,
} from '../core/environmentConfig';
import { clamp, normalizeAngle } from '../core/math';
import { ArenaBounds, ObstacleShape, TerrainZone, Vec3 } from '../core/types';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';

const _bMinVec = new THREE.Vector3();
const _bMaxVec = new THREE.Vector3();
const _buildingTestBox = new THREE.Box3();

export interface BuildingRenderStats {
  totalPieces: number;
  renderedPieces: number;
  frustumCulledPieces: number;
  occlusionCulledPieces: number;
}

interface PlacedBoundRecord {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  pieceId: BuildingPieceId;
  posX: number;
  baseY: number;
  posZ: number;
  yaw: number;
  width: number;
  height: number;
  isOpen: boolean;
}

export interface PlaceResult {
  placed: boolean;
  instance: BuildingInstance | null;
  reason: string | null;
}

export interface RemoveResult {
  removed: BuildingInstance | null;
  collapsed: BuildingInstance[];
}

export interface BuildingManagerSyncContext {
  playerPos: Vec3;
  playerRadius: number;
  enemyPos: Vec3 | null;
  enemyRadius: number;
  cameraYaw: number;
  obstacles: readonly ObstacleShape[];
  bounds: ArenaBounds;
  zones: readonly TerrainZone[];
  terrainHeightAt?: (x: number, z: number, refY: number) => number;
}

const EMPTY_VALIDATION = {
  valid: false,
  reason: null,
  hasSurface: false,
  hasSupport: false,
  stability: 0,
  supportDepth: 99,
  connectedIds: [],
};

function useUnifiedConnectableWalls(env: GameEnvironmentConfig): boolean {
  return env.experimentalConnectableWalls !== false;
}

function resolveDefaultBarSlots(
  env: GameEnvironmentConfig,
): (BuildingPieceId | null)[] {
  const unified = useUnifiedConnectableWalls(env);
  return DEFAULT_BUILD_BAR_SLOTS.map((slot) =>
    unified && slot && isFortificationWallPiece(slot)
      ? 'wall_connectable'
      : slot,
  );
}

export function createInitialBuildingHudSnapshot(): BuildingHudSnapshot {
  const initialSlots = resolveDefaultBarSlots(DEFAULT_TEST_ARENA_CONFIG);
  const firstPiece = initialSlots[0];
  const def = firstPiece ? BUILDING_PIECES[firstPiece] : null;
  return {
    active: false,
    catalogOpen: false,
    snapEnabled: true,
    placementCancelled: false,
    placementMode: 'snap',
    selectedBarIndex: 0,
    selectedPieceId: firstPiece,
    selectedPieceName: def?.name ?? null,
    selectedPieceCategory: def?.categoryLabel ?? null,
    heightOffset: 0,
    rotationDeg: 0,
    isValidPlacement: false,
    invalidReason: null,
    snappedToName: null,
    placedCount: 0,
    infiniteResources: DEFAULT_TEST_ARENA_CONFIG.infiniteBuildingResources,
    experimentalConnectableWalls: Boolean(DEFAULT_TEST_ARENA_CONFIG.experimentalConnectableWalls),
    environmentLabel: DEFAULT_TEST_ARENA_CONFIG.label,
    barSlots: buildBarHudView(initialSlots),
    targetBuilding: null,
    statusBanner: null,
  };
}

/**
 * Core Building System Manager.
 * Runs pure modular placement/snap/validation/structural-integrity logic and
 * optionally syncs 3D meshes & ghost previews when bound to a Three.js Scene.
 */
export class BuildingManager {
  public active = false;
  public catalogOpen = false;
  public snapEnabled = true;
  public placementCancelled = false;
  public selectedBarIndex = 0;
  public barSlots: (BuildingPieceId | null)[] = [...DEFAULT_BUILD_BAR_SLOTS];

  public quarterSteps = 0;
  public freeAngleRad = 0;
  public pitchRad = 0;
  public rollRad = 0;
  public activeRotationAxis: 'yaw' | 'pitch' | 'roll' = 'yaw';
  public heightOffset = 0;

  public creativeModeEnabled = false;
  public creativeAllowFloating = true;
  public creativeMaxReach = BUILDING_MAX_REACH;
  public selectedPieceIds = new Set<string>();

  public readonly structures: BuildingInstance[] = [];
  public preview: BuildingPreviewState = {
    visible: false,
    pieceId: null,
    mode: 'snap',
    position: { x: 0, y: 0, z: 0 },
    yaw: 0,
    heightOffset: 0,
    snapCandidate: null,
    validation: { ...EMPTY_VALIDATION },
  };
  public targetBuilding: BuildingTargetInfo | null = null;
  public statusBanner: string | null = null;
  private statusBannerTimer = 0;

  private nextIdCounter = 1;
  private lastSnapKey: string | null = null;
  private environment: GameEnvironmentConfig;
  private materialPool: Record<'wood' | 'stone' | 'metal' | 'arcane', number> = {
    wood: 0,
    stone: 0,
    metal: 0,
    arcane: 0,
  };
  private itemStockReader: ((itemId: string) => number) | null = null;

  // Optional Three.js rendering attachments
  private scene: THREE.Scene | null = null;
  private modelLib: BuildingModelLibrary | null = null;
  private readonly placedMeshes = new Map<string, THREE.Group>();
  private placedMeshesArrayCache: THREE.Object3D[] | null = null;
  private previewMesh: THREE.Group | null = null;
  private previewMeshPieceId: BuildingPieceId | null = null;
  private previewConnectableSignature: string | null = null;
  private highlightedBuildingId: string | null = null;

  // Performance caches (invalidated only when structures or barSlots change)
  private structureVersion = 1;
  private readonly EMPTY_OBSTACLES: ObstacleShape[] = [];
  private actorObstaclesCache = new Map<string, ObstacleShape[]>();
  private actorObstaclesCacheVersion = -1;
  private projectileObstaclesCache: ObstacleShape[] = [];
  private projectileObstaclesCacheVersion = -1;
  private barSlotsDirty = true;
  private cachedBarSlotsView = buildBarHudView(DEFAULT_BUILD_BAR_SLOTS);
  private readonly animatingDoors = new Map<string, number>();
  private readonly placedBounds = new Map<string, PlacedBoundRecord>();
  private lastVisStructureVersion = -1;

  public renderStats: BuildingRenderStats = {
    totalPieces: 0,
    renderedPieces: 0,
    frustumCulledPieces: 0,
    occlusionCulledPieces: 0,
  };

  constructor(environment: GameEnvironmentConfig = DEFAULT_TEST_ARENA_CONFIG) {
    this.environment = { ...environment };
    this.barSlots = resolveDefaultBarSlots(this.environment);
    this.barSlotsDirty = true;
  }

  public setEnvironmentConfig(environment: GameEnvironmentConfig): void {
    this.environment = { ...environment };
    const unified = useUnifiedConnectableWalls(this.environment);
    this.barSlots = this.barSlots.map((slot) => {
      if (unified && slot && isFortificationWallPiece(slot)) {
        return 'wall_connectable';
      }
      if (!unified && slot && isConnectableWallPiece(slot)) {
        return 'wall_battlement';
      }
      return slot;
    });
    this.barSlotsDirty = true;
  }

  public getEnvironmentConfig(): GameEnvironmentConfig {
    return this.environment;
  }

  public setItemStockReader(reader: ((itemId: string) => number) | null): void {
    this.itemStockReader = reader;
  }

  public setMaterialStock(tier: 'wood' | 'stone' | 'metal' | 'arcane', amount: number): void {
    this.materialPool[tier] = Math.max(0, Math.floor(amount));
  }

  public getMaterialStock(tier: 'wood' | 'stone' | 'metal' | 'arcane'): number {
    return this.environment.infiniteBuildingResources ? Infinity : this.materialPool[tier];
  }

  public hasResourcesForPiece(pieceId: BuildingPieceId): boolean {
    if (this.environment.infiniteBuildingResources || !this.environment.consumeBuildingMaterials) {
      return true;
    }
    const pieceDef = BUILDING_PIECES[pieceId];
    const costs = getBuildingPieceMaterialCost(pieceId);
    if (this.itemStockReader) {
      return costs.every((entry) => this.itemStockReader!(entry.itemId) >= entry.quantity);
    }
    const totalUnits = costs.reduce((acc, entry) => acc + entry.quantity, 0);
    return this.materialPool[pieceDef.materialTier] >= Math.max(1, totalUnits);
  }

  private formatMissingResourcesReason(pieceId: BuildingPieceId): string {
    const pieceDef = BUILDING_PIECES[pieceId];
    const costs = getBuildingPieceMaterialCost(pieceId);
    if (!this.itemStockReader) {
      return `Sem recursos (${pieceDef.materialTier})`;
    }
    const missing = costs
      .map((entry) => {
        const have = this.itemStockReader!(entry.itemId);
        if (have >= entry.quantity) return null;
        const label = ITEM_REGISTRY[entry.itemId]?.name ?? entry.itemId;
        return `${entry.quantity - have}× ${label}`;
      })
      .filter((s): s is string => Boolean(s));
    if (missing.length === 0) {
      return `Sem recursos (${pieceDef.materialTier})`;
    }
    return `Sem recursos (${missing.join(', ')})`;
  }

  public attachScene(scene: THREE.Scene, modelLib: BuildingModelLibrary): void {
    this.scene = scene;
    this.modelLib = modelLib;
  }

  public getPlacedMeshObjects(): THREE.Object3D[] {
    if (!this.placedMeshesArrayCache) {
      this.placedMeshesArrayCache = Array.from(this.placedMeshes.values());
    }
    return this.placedMeshesArrayCache;
  }

  public getPlacedMeshObjectsNear(x: number, z: number, radius: number): THREE.Object3D[] {
    const rSq = radius * radius;
    const out: THREE.Object3D[] = [];
    for (const [id, group] of this.placedMeshes) {
      const b = this.placedBounds.get(id);
      if (!b) {
        out.push(group);
        continue;
      }
      const dx = b.centerX - x;
      const dz = b.centerZ - z;
      if (dx * dx + dz * dz <= rSq) {
        out.push(group);
      }
    }
    return out;
  }

  public getDoorMeshGroup(id: string): THREE.Group | null {
    return this.placedMeshes.get(id) ?? null;
  }

  public setPieceVisualVisible(id: string, visible: boolean): void {
    const group = this.placedMeshes.get(id);
    if (group) {
      group.visible = visible;
    }
  }

  public getStructureVersion(): number {
    return this.structureVersion;
  }

  /**
   * Registers opaque solid structural walls and closed doors into ConservativeVisibilitySystem.
   */
  public registerStructureOccluders(
    visibility: ConservativeVisibilitySystem,
    camX: number,
    camY: number,
    camZ: number,
    maxDist = 110,
  ): void {
    const maxDistSq = maxDist * maxDist;
    for (const b of this.placedBounds.values()) {
      const isOpaqueWall =
        b.pieceId === 'wall' ||
        b.pieceId === 'wall_stone' ||
        b.pieceId === 'wall_plaster' ||
        b.pieceId === 'wall_battlement' ||
        b.pieceId === 'wall_timber_tudor' ||
        b.pieceId === 'wall_arch_window' ||
        b.pieceId === 'wall_tall_timber' ||
        b.pieceId === 'wall_tall_plaster' ||
        b.pieceId === 'wall_tall_stone' ||
        b.pieceId === 'wall_fortress_tall' ||
        b.pieceId === 'wall_hall_lancet';
      if (!isOpaqueWall && !(isDoorPiece(b.pieceId) && !b.isOpen)) continue;
      const dx = b.centerX - camX;
      const dz = b.centerZ - camZ;
      if (dx * dx + dz * dz > maxDistSq || Math.abs(b.centerY - camY) > maxDist) continue;
      visibility.rasterizeVerticalWallOccluder(
        b.posX,
        b.baseY,
        b.posZ,
        b.yaw,
        b.width,
        b.height,
        0.78,
        0.82,
      );
    }
  }

  /**
   * Culls individual placed structural pieces against camera frustum and HZB occlusion pyramid.
   * Preserves simulation/collision structures unchanged.
   */
  public updateVisibility(
    frustum: THREE.Frustum,
    visibility?: ConservativeVisibilitySystem,
    focusX?: number,
    focusZ?: number,
    maxRenderDist = 380,
  ): void {
    if (
      visibility?.isStaticVisibilityCacheValid() &&
      this.lastVisStructureVersion === this.structureVersion
    ) {
      visibility.metrics.buildingsFrustumCulled = this.renderStats.frustumCulledPieces;
      visibility.metrics.buildingsOcclusionCulled = this.renderStats.occlusionCulledPieces;
      return;
    }

    let rendered = 0;
    let frustumCulled = 0;
    let occlusionCulled = 0;
    const maxDistSq = maxRenderDist * maxRenderDist;
    const checkDist = focusX !== undefined && focusZ !== undefined;

    for (const [id, group] of this.placedMeshes) {
      const b = this.placedBounds.get(id);
      if (!b) {
        group.visible = true;
        rendered++;
        continue;
      }

      if (checkDist) {
        const dx = b.centerX - focusX!;
        const dz = b.centerZ - focusZ!;
        if (dx * dx + dz * dz > maxDistSq) {
          group.visible = false;
          frustumCulled++;
          continue;
        }
      }

      const vis = visibility
        ? visibility.testBoxVisibility(
            b.minX,
            b.minY,
            b.minZ,
            b.maxX,
            b.maxY,
            b.maxZ,
            frustum,
            0.85,
            14,
          )
        : frustum.intersectsBox(
              _buildingTestBox.set(
                _bMinVec.set(b.minX, b.minY, b.minZ),
                _bMaxVec.set(b.maxX, b.maxY, b.maxZ),
              ),
            )
          ? 'visible'
          : 'frustum';

      if (vis === 'visible') {
        group.visible = true;
        rendered++;
      } else {
        group.visible = false;
        if (vis === 'occluded') occlusionCulled++;
        else frustumCulled++;
      }
    }

    this.lastVisStructureVersion = this.structureVersion;
    this.renderStats.totalPieces = this.placedMeshes.size;
    this.renderStats.renderedPieces = rendered;
    this.renderStats.frustumCulledPieces = frustumCulled;
    this.renderStats.occlusionCulledPieces = occlusionCulled;
    if (visibility) {
      visibility.metrics.buildingsFrustumCulled = frustumCulled;
      visibility.metrics.buildingsOcclusionCulled = occlusionCulled;
    }
  }

  public setStatusBanner(message: string, duration = 2.6): void {
    this.statusBanner = message;
    this.statusBannerTimer = duration;
  }

  public stepTimers(dt: number): void {
    if (this.statusBannerTimer > 0) {
      this.statusBannerTimer = Math.max(0, this.statusBannerTimer - dt);
      if (this.statusBannerTimer <= 0) {
        this.statusBanner = null;
      }
    }
    if (this.modelLib && this.animatingDoors.size > 0) {
      for (const [doorId, remaining] of this.animatingDoors.entries()) {
        const inst = this.structures.find((s) => s.id === doorId);
        const mesh = this.placedMeshes.get(doorId);
        if (!inst || !mesh) {
          this.animatingDoors.delete(doorId);
          continue;
        }
        const nextRem = remaining - dt;
        if (nextRem <= 0) {
          this.modelLib.setDoorOpenVisual(mesh, Boolean(inst.isOpen), 1);
          this.animatingDoors.delete(doorId);
        } else {
          this.modelLib.setDoorOpenVisual(mesh, Boolean(inst.isOpen), dt);
          this.animatingDoors.set(doorId, nextRem);
        }
      }
    }
  }

  public enterBuildMode(): void {
    this.active = true;
    this.catalogOpen = false;
    this.placementCancelled = false;
    if (!this.barSlots[this.selectedBarIndex]) {
      const firstValid = this.barSlots.findIndex((p) => p !== null);
      if (firstValid >= 0) this.selectedBarIndex = firstValid;
    }
  }

  public exitBuildMode(): void {
    this.active = false;
    this.catalogOpen = false;
    this.preview.visible = false;
    this.targetBuilding = null;
    this.syncPreviewVisibility(false);
    this.updateHighlightMesh(null);
  }

  public toggleCatalog(force?: boolean): boolean {
    if (!this.active) return false;
    this.catalogOpen = force !== undefined ? force : !this.catalogOpen;
    return this.catalogOpen;
  }

  public selectBarSlot(slotIndex: number): boolean {
    if (slotIndex < 0 || slotIndex >= this.barSlots.length) return false;
    this.selectedBarIndex = slotIndex;
    this.placementCancelled = false;
    this.heightOffset = 0;
    return true;
  }

  public selectPieceFromCatalog(pieceId: BuildingPieceId): void {
    const unified = useUnifiedConnectableWalls(this.environment);
    if (isConnectableWallPiece(pieceId) && !unified) {
      this.setStatusBanner('Muralha Medieval desativada neste perfil de compatibilidade', 2.0);
      return;
    }
    if (isFortificationWallPiece(pieceId) && unified) {
      this.setStatusBanner('Peça legada substituída pela Muralha Medieval', 2.0);
      return;
    }
    const existingIdx = this.barSlots.indexOf(pieceId);
    if (existingIdx >= 0) {
      this.selectedBarIndex = existingIdx;
    } else {
      this.barSlots[this.selectedBarIndex] = pieceId;
      this.barSlotsDirty = true;
    }
    this.placementCancelled = false;
    this.catalogOpen = false;
    this.heightOffset = 0;
  }

  public cancelPlacement(): void {
    if (!this.active) return;
    this.placementCancelled = true;
    this.preview.visible = false;
    this.syncPreviewVisibility(false);
  }

  public toggleSnap(): boolean {
    this.snapEnabled = !this.snapEnabled;
    this.setStatusBanner(
      this.snapEnabled ? 'Encaixe automático ativado' : 'Posicionamento livre ativado',
      1.8,
    );
    return this.snapEnabled;
  }

  public setCreativeOptions(opts: {
    enabled: boolean;
    allowFloating?: boolean;
    maxReach?: number;
  }): void {
    this.creativeModeEnabled = opts.enabled;
    if (opts.allowFloating !== undefined) {
      this.creativeAllowFloating = opts.allowFloating;
    }
    this.creativeMaxReach = opts.maxReach ?? (opts.enabled ? 75 : BUILDING_MAX_REACH);
  }

  public setRotationAxis(axis: 'yaw' | 'pitch' | 'roll'): void {
    this.activeRotationAxis = axis;
    const labels = { yaw: 'Eixo Y (Rotação)', pitch: 'Eixo X (Inclinação)', roll: 'Eixo Z (Rolagem)' };
    this.setStatusBanner(`Eixo ativo: ${labels[axis]}`, 1.4);
  }

  public cycleRotationAxis(): 'yaw' | 'pitch' | 'roll' {
    const order: ('yaw' | 'pitch' | 'roll')[] = ['yaw', 'pitch', 'roll'];
    const next = order[(order.indexOf(this.activeRotationAxis) + 1) % order.length];
    this.setRotationAxis(next);
    return next;
  }

  public resetExtraAxes(): void {
    this.pitchRad = 0;
    this.rollRad = 0;
  }

  public rotatePreview(reverse = false): void {
    if (!this.active || this.placementCancelled) return;
    const step = reverse ? -1 : 1;
    if (this.creativeModeEnabled && this.activeRotationAxis === 'pitch') {
      this.pitchRad = normalizeAngle(this.pitchRad + step * (Math.PI / 12));
      return;
    }
    if (this.creativeModeEnabled && this.activeRotationAxis === 'roll') {
      this.rollRad = normalizeAngle(this.rollRad + step * (Math.PI / 12));
      return;
    }
    this.quarterSteps += step;
    this.freeAngleRad = normalizeAngle(this.freeAngleRad + step * (Math.PI / 8));
  }

  public adjustHeight(wheelDeltaY: number): void {
    if (!this.active || this.placementCancelled) return;
    const dir = -Math.sign(wheelDeltaY);
    if (dir === 0) return;
    const minH = this.creativeModeEnabled ? -12 : -1.25;
    const maxH = this.creativeModeEnabled ? 36 : 6.0;
    this.heightOffset = Number(clamp(this.heightOffset + dir * 0.25, minH, maxH).toFixed(2));
  }

  public getSelectedPieceId(): BuildingPieceId | null {
    if (!this.active || this.placementCancelled) return null;
    return this.barSlots[this.selectedBarIndex] ?? null;
  }

  /**
   * Updates the current target highlight and 3D preview transform/validation based on aim hit.
   * Returns true if a new snap connection was just locked onto (for subtle audio feedback).
   */
  public updateAimAndPreview(
    hit: BuildingRayHit | null,
    ctx: BuildingManagerSyncContext,
  ): { snapChanged: boolean } {
    let snapChanged = false;

    if (!this.active) {
      this.preview.visible = false;
      this.targetBuilding = null;
      this.syncPreviewVisibility(false);
      this.updateHighlightMesh(null);
      return { snapChanged: false };
    }

    // Update targeted existing building (for removal, inspection, selection, or door interaction)
    const reachLimit = this.creativeModeEnabled ? this.creativeMaxReach : BUILDING_MAX_REACH;
    if (hit?.hitBuildingId && hit.distanceToPlayer <= reachLimit) {
      const target = this.structures.find((s) => s.id === hit.hitBuildingId) ?? null;
      if (target) {
        const def = BUILDING_PIECES[target.pieceId];
        this.targetBuilding = {
          id: target.id,
          pieceId: target.pieceId,
          name: def.name,
          stability: target.stability,
          isDoor: isDoorPiece(target.pieceId),
          isDoorOpen: Boolean(target.isOpen),
        };
      } else {
        this.targetBuilding = null;
      }
    } else {
      this.targetBuilding = null;
    }

    const pieceId = this.getSelectedPieceId();
    if (!pieceId || !hit || this.catalogOpen) {
      this.preview.visible = false;
      this.syncPreviewVisibility(false);
      this.updateHighlightMesh(this.placementCancelled ? this.targetBuilding?.id ?? null : null);
      this.lastSnapKey = null;
      return { snapChanged: false };
    }

    const pieceDef = BUILDING_PIECES[pieceId];
    const snapCandidate = this.snapEnabled
      ? findBestSnapCandidate(
          hit.point,
          hit.hitBuildingId,
          pieceDef,
          this.quarterSteps,
          this.structures,
          ctx.terrainHeightAt,
        )
      : null;

    let mode: PlacementMode = 'free';
    let pos: Vec3;
    let yaw: number;

    if (snapCandidate) {
      mode = 'snap';
      pos = { ...snapCandidate.position };
      if (
        ((isFortificationWallPiece(pieceId) && isFortificationWallPiece(snapCandidate.hostPieceId)) ||
          (isConnectableWallPiece(pieceId) && isConnectableWallPiece(snapCandidate.hostPieceId))) &&
        this.heightOffset !== 0
      ) {
        pos.y += this.heightOffset;
      }
      yaw = snapCandidate.yaw;
      const snapKey = `${snapCandidate.hostId}:${snapCandidate.socketId}`;
      if (snapKey !== this.lastSnapKey) {
        this.lastSnapKey = snapKey;
        snapChanged = true;
      }
    } else {
      this.lastSnapKey = null;
      mode = 'free';
      pos = {
        x: hit.point.x,
        y: hit.point.y + this.heightOffset,
        z: hit.point.z,
      };
      yaw = normalizeAngle(ctx.cameraYaw + this.freeAngleRad);
    }

    const valCtx: ValidationContext = {
      playerPos: ctx.playerPos,
      playerRadius: ctx.playerRadius,
      enemyPos: ctx.enemyPos,
      enemyRadius: ctx.enemyRadius,
      obstacles: ctx.obstacles,
      bounds: ctx.bounds,
      zones: ctx.zones,
      structures: this.structures,
      terrainHeightAt: ctx.terrainHeightAt,
      creativeOptions: this.creativeModeEnabled
        ? {
            maxReach: this.creativeMaxReach,
            allowFloating: this.creativeAllowFloating,
            ignoreActorCollision: true,
            ignoreOverlap: !this.snapEnabled,
          }
        : undefined,
    };

    const validation = validatePlacement(pieceDef, pos, yaw, mode, snapCandidate, valCtx);

    const pitch = this.creativeModeEnabled ? this.pitchRad : 0;
    const roll = this.creativeModeEnabled ? this.rollRad : 0;

    this.preview = {
      visible: true,
      pieceId,
      mode,
      position: pos,
      yaw,
      pitch,
      roll,
      heightOffset: this.heightOffset,
      snapCandidate,
      validation,
    };

    const previewWallState = isConnectableWallPiece(pieceId)
      ? computeConnectableWallPreviewState(pos, yaw, this.structures)
      : undefined;
    const anchorEvaluation =
      validation.anchorEvaluation ?? snapCandidate?.anchorEvaluation;
    this.syncPreviewMesh(
      pieceId,
      pos,
      yaw,
      validation.valid,
      mode === 'snap',
      previewWallState,
      pitch,
      roll,
      anchorEvaluation,
    );
    this.updateHighlightMesh(this.targetBuilding?.id ?? null);

    return { snapChanged };
  }

  public confirmPlacement(ctx: BuildingManagerSyncContext): PlaceResult {
    if (!this.active || this.catalogOpen || this.placementCancelled || !this.preview.visible || !this.preview.pieceId) {
      return { placed: false, instance: null, reason: 'Nenhuma peça ativa' };
    }

    const pieceDef = BUILDING_PIECES[this.preview.pieceId];
    const unified = useUnifiedConnectableWalls(this.environment);
    if (isConnectableWallPiece(pieceDef.id) && !unified) {
      return { placed: false, instance: null, reason: 'Muralha Medieval desativada neste perfil' };
    }
    if (isFortificationWallPiece(pieceDef.id) && unified) {
      return { placed: false, instance: null, reason: 'Peça legada substituída pela Muralha Medieval' };
    }
    const valCtx: ValidationContext = {
      playerPos: ctx.playerPos,
      playerRadius: ctx.playerRadius,
      enemyPos: ctx.enemyPos,
      enemyRadius: ctx.enemyRadius,
      obstacles: ctx.obstacles,
      bounds: ctx.bounds,
      zones: ctx.zones,
      structures: this.structures,
      terrainHeightAt: ctx.terrainHeightAt,
      creativeOptions: this.creativeModeEnabled
        ? {
            maxReach: this.creativeMaxReach,
            allowFloating: this.creativeAllowFloating,
            ignoreActorCollision: true,
            ignoreOverlap: !this.snapEnabled,
          }
        : undefined,
    };

    const recheck = validatePlacement(
      pieceDef,
      this.preview.position,
      this.preview.yaw,
      this.preview.mode,
      this.preview.snapCandidate,
      valCtx,
    );
    this.preview.validation = recheck;

    if (!recheck.valid) {
      if (recheck.reason) {
        this.setStatusBanner(`Posição inválida: ${recheck.reason}`, 1.8);
      }
      return { placed: false, instance: null, reason: recheck.reason };
    }

    if (!this.hasResourcesForPiece(pieceDef.id)) {
      const reason = this.formatMissingResourcesReason(pieceDef.id);
      this.setStatusBanner(reason, 1.8);
      return { placed: false, instance: null, reason };
    }

    let paidMaterials: BuildingMaterialCostEntry[] | undefined;
    if (
      this.environment.consumeBuildingMaterials &&
      !this.environment.infiniteBuildingResources &&
      !this.creativeModeEnabled
    ) {
      const costs = getBuildingPieceMaterialCost(pieceDef.id);
      paidMaterials = costs.map((c) => ({ ...c }));
      if (!this.itemStockReader) {
        const totalUnits = costs.reduce((acc, entry) => acc + entry.quantity, 0);
        this.materialPool[pieceDef.materialTier] = Math.max(
          0,
          this.materialPool[pieceDef.materialTier] - Math.max(1, totalUnits),
        );
      }
    }

    const instance: BuildingInstance = {
      id: `build_${this.nextIdCounter++}`,
      pieceId: pieceDef.id,
      materialTier: pieceDef.materialTier,
      position: { ...this.preview.position },
      yaw: this.preview.yaw,
      pitch: this.preview.pitch ?? 0,
      roll: this.preview.roll ?? 0,
      connections: [...recheck.connectedIds],
      supported: true,
      supportDepth: recheck.supportDepth,
      stability: recheck.stability,
      isOpen: isDoorPiece(pieceDef.id) ? false : undefined,
      paidMaterials,
    };

    this.structures.push(instance);
    if (this.creativeModeEnabled && this.creativeAllowFloating) {
      instance.supported = true;
      instance.stability = Math.max(0.75, recheck.stability || 1);
    } else if (this.structures.length <= 260 && !this.structures.some((s) => Boolean(s.settlementId))) {
      recomputeStructuralIntegrity(this.structures, ctx.zones, ctx.terrainHeightAt);
    } else {
      const localSub = this.structures.filter(
        (s) =>
          Math.hypot(s.position.x - instance.position.x, s.position.z - instance.position.z) <= 28,
      );
      recomputeStructuralIntegrity(localSub, ctx.zones, ctx.terrainHeightAt);
      for (let i = 0; i < localSub.length; i++) {
        if (localSub[i].settlementId) {
          localSub[i].supported = true;
          localSub[i].stability = 1;
        }
      }
      // Keep the newly placed player piece anchored if it connected to a settlement host piece
      if (recheck.connectedIds.length > 0 && !instance.supported) {
        instance.supported = true;
        instance.stability = recheck.stability;
        instance.supportDepth = recheck.supportDepth;
      }
    }
    this.structureVersion++;
    if (isConnectableWallPiece(instance.pieceId)) {
      this.refreshConnectableWallMeshes();
    } else {
      this.spawnPlacedMesh(instance);
      if (isConventionalWallForConnectable(instance.pieceId)) {
        this.refreshConnectableWallMeshes();
      }
    }

    return { placed: true, instance, reason: null };
  }

  public removeBuildingById(
    id: string,
    zones: readonly TerrainZone[],
    terrainHeightAt?: (x: number, z: number, refY: number) => number,
  ): RemoveResult {
    const idx = this.structures.findIndex((s) => s.id === id);
    if (idx < 0) {
      return { removed: null, collapsed: [] };
    }

    const [removed] = this.structures.splice(idx, 1);
    this.despawnPlacedMesh(removed.id);
    this.selectedPieceIds.delete(removed.id);

    const collapsed: BuildingInstance[] = [];
    if (this.creativeModeEnabled && this.creativeAllowFloating) {
      for (const s of this.structures) {
        if (s.connections.includes(removed.id)) {
          s.connections = s.connections.filter((cid) => cid !== removed.id);
        }
      }
    } else if (this.structures.length <= 260 && !this.structures.some((s) => Boolean(s.settlementId))) {
      const integrity = recomputeStructuralIntegrity(this.structures, zones, terrainHeightAt);
      if (integrity.unsupportedIds.length > 0) {
        const dropSet = new Set(integrity.unsupportedIds);
        for (let i = this.structures.length - 1; i >= 0; i--) {
          if (dropSet.has(this.structures[i].id)) {
            const [lost] = this.structures.splice(i, 1);
            this.despawnPlacedMesh(lost.id);
            collapsed.push(lost);
          }
        }
        recomputeStructuralIntegrity(this.structures, zones, terrainHeightAt);
        this.setStatusBanner(
          `${collapsed.length} estrutura(s) perderam sustentação e colapsaram`,
          2.6,
        );
      }
    } else {
      // Run integrity check only on local player-built pieces around the removed piece
      const localSub = this.structures.filter(
        (s) =>
          !s.settlementId &&
          Math.hypot(s.position.x - removed.position.x, s.position.z - removed.position.z) <= 28,
      );
      const purgedIds = new Set<string>([removed.id]);
      if (localSub.length > 0) {
        const integrity = recomputeStructuralIntegrity(localSub, zones, terrainHeightAt);
        if (integrity.unsupportedIds.length > 0) {
          const dropSet = new Set(integrity.unsupportedIds);
          for (let i = this.structures.length - 1; i >= 0; i--) {
            if (!this.structures[i].settlementId && dropSet.has(this.structures[i].id)) {
              const [lost] = this.structures.splice(i, 1);
              this.despawnPlacedMesh(lost.id);
              collapsed.push(lost);
              purgedIds.add(lost.id);
            }
          }
          if (collapsed.length > 0) {
            const survivingLocal = localSub.filter((s) => !purgedIds.has(s.id));
            if (survivingLocal.length > 0) {
              recomputeStructuralIntegrity(survivingLocal, zones, terrainHeightAt);
            }
            this.setStatusBanner(
              `${collapsed.length} estrutura(s) perderam sustentação e colapsaram`,
              2.6,
            );
          }
        }
      }
      for (const s of this.structures) {
        if (s.connections.some((connId) => purgedIds.has(connId))) {
          s.connections = s.connections.filter((connId) => !purgedIds.has(connId));
        }
      }
    }

    if (
      isConnectableWallPiece(removed.pieceId) ||
      isConventionalWallForConnectable(removed.pieceId) ||
      collapsed.some(
        (c) => isConnectableWallPiece(c.pieceId) || isConventionalWallForConnectable(c.pieceId),
      )
    ) {
      this.refreshConnectableWallMeshes();
    }

    this.structureVersion++;

    if (this.targetBuilding?.id === id) {
      this.targetBuilding = null;
    }

    return { removed, collapsed };
  }

  public removeTargetedBuilding(
    zones: readonly TerrainZone[],
    terrainHeightAt?: (x: number, z: number, refY: number) => number,
  ): RemoveResult {
    if (!this.active || !this.targetBuilding) {
      return { removed: null, collapsed: [] };
    }
    return this.removeBuildingById(this.targetBuilding.id, zones, terrainHeightAt);
  }

  public toggleDoorById(id: string): BuildingInstance | null {
    const targetDoor = this.structures.find((s) => s.id === id && isDoorPiece(s.pieceId)) ?? null;
    if (!targetDoor) return null;

    targetDoor.isOpen = !targetDoor.isOpen;
    const doorBound = this.placedBounds.get(targetDoor.id);
    if (doorBound) {
      doorBound.isOpen = Boolean(targetDoor.isOpen);
    }
    this.structureVersion++;
    this.animatingDoors.set(targetDoor.id, 0.55);
    if (this.targetBuilding?.id === targetDoor.id) {
      this.targetBuilding = {
        ...this.targetBuilding,
        isDoorOpen: Boolean(targetDoor.isOpen),
      };
    }
    return targetDoor;
  }

  public toggleDoorNearOrTargeted(playerPos: Vec3): BuildingInstance | null {
    let targetDoor: BuildingInstance | null = null;
    if (this.targetBuilding?.isDoor) {
      targetDoor = this.structures.find((s) => s.id === this.targetBuilding!.id) ?? null;
    }
    if (!targetDoor) {
      let bestDist = 3.35;
      for (const s of this.structures) {
        if (!isDoorPiece(s.pieceId)) continue;
        const d = Math.hypot(
          s.position.x - playerPos.x,
          s.position.y - playerPos.y,
          s.position.z - playerPos.z,
        );
        if (d < bestDist) {
          bestDist = d;
          targetDoor = s;
        }
      }
    }
    if (!targetDoor) return null;
    return this.toggleDoorById(targetDoor.id);
  }

  /**
   * Bulk-mounts pre-validated settlement structural pieces (or persisted player pieces)
   * into the active scene and collision cache without O(N^2) full-world recomputation.
   */
  public mountExternalStructures(instances: readonly BuildingInstance[]): number {
    let added = 0;
    const existingIds = new Set(this.structures.map((s) => s.id));
    for (let i = 0; i < instances.length; i++) {
      const src = instances[i];
      if (existingIds.has(src.id)) continue;
      existingIds.add(src.id);
      const copy: BuildingInstance = {
        ...src,
        position: { ...src.position },
        connections: [...src.connections],
      };
      this.structures.push(copy);
      if (!isConnectableWallPiece(copy.pieceId)) {
        this.spawnPlacedMesh(copy);
      }
      added++;
    }
    if (added > 0) {
      this.syncIdCounterFromIds(this.structures.map((s) => s.id));
      if (instances.some((src) => isConnectableWallPiece(src.pieceId) || isConventionalWallForConnectable(src.pieceId))) {
        this.refreshConnectableWallMeshes();
      }
      this.structureVersion++;
    }
    return added;
  }

  public syncIdCounterFromIds(ids: Iterable<string>): void {
    let maxNum = 0;
    for (const id of ids) {
      if (!id.startsWith('build_')) continue;
      const num = Number(id.slice(6));
      if (Number.isInteger(num) && num > maxNum) {
        maxNum = num;
      }
    }
    if (maxNum >= this.nextIdCounter) {
      this.nextIdCounter = maxNum + 1;
    }
  }

  public unmountIndependentStructuresByIds(ids: ReadonlySet<string>): number {
    if (ids.size === 0) return 0;
    let removedCount = 0;
    let hadWallChange = false;
    for (let i = this.structures.length - 1; i >= 0; i--) {
      const s = this.structures[i];
      if (!s.settlementId && ids.has(s.id)) {
        const [removed] = this.structures.splice(i, 1);
        if (isConnectableWallPiece(removed.pieceId) || isConventionalWallForConnectable(removed.pieceId)) {
          hadWallChange = true;
        }
        this.despawnPlacedMesh(removed.id);
        if (this.targetBuilding?.id === removed.id) {
          this.targetBuilding = null;
        }
        removedCount++;
      }
    }
    if (removedCount > 0) {
      if (hadWallChange) {
        this.refreshConnectableWallMeshes();
      }
      this.structureVersion++;
    }
    return removedCount;
  }

  public unmountStructuresBySettlementId(settlementId: string): number {
    let removedCount = 0;
    let hadWallChange = false;
    for (let i = this.structures.length - 1; i >= 0; i--) {
      if (this.structures[i].settlementId === settlementId) {
        const [removed] = this.structures.splice(i, 1);
        if (isConnectableWallPiece(removed.pieceId) || isConventionalWallForConnectable(removed.pieceId)) {
          hadWallChange = true;
        }
        this.despawnPlacedMesh(removed.id);
        if (this.targetBuilding?.id === removed.id) {
          this.targetBuilding = null;
        }
        removedCount++;
      }
    }
    if (removedCount > 0) {
      if (hadWallChange) {
        this.refreshConnectableWallMeshes();
      }
      this.structureVersion++;
    }
    return removedCount;
  }

  public allocateNextId(): string {
    return `build_${this.nextIdCounter++}`;
  }

  public getConnectedClusterIds(seedId: string): string[] {
    const byId = new Map(this.structures.map((s) => [s.id, s]));
    const seed = byId.get(seedId);
    if (!seed) return [];
    const visited = new Set<string>([seedId]);
    const queue: BuildingInstance[] = [seed];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const cid of cur.connections) {
        if (!visited.has(cid)) {
          const next = byId.get(cid);
          if (next) {
            visited.add(cid);
            queue.push(next);
          }
        }
      }
      for (const other of this.structures) {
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
    return Array.from(visited);
  }

  public setSelectedPieceIds(ids: Iterable<string>): void {
    const next = new Set(ids);
    const prev = Array.from(this.selectedPieceIds);
    this.selectedPieceIds = next;
    if (this.modelLib) {
      for (const id of prev) {
        if (!next.has(id) && id !== this.highlightedBuildingId) {
          const grp = this.placedMeshes.get(id);
          if (grp) this.modelLib.setTargetHighlight(grp, false);
        }
      }
      for (const id of next) {
        const grp = this.placedMeshes.get(id);
        if (grp) this.modelLib.setTargetHighlight(grp, true);
      }
    }
  }

  public removeBatchByIds(ids: readonly string[]): BuildingInstance[] {
    const idSet = new Set(ids);
    const removed: BuildingInstance[] = [];
    let hadWallChange = false;
    for (let i = this.structures.length - 1; i >= 0; i--) {
      if (idSet.has(this.structures[i].id)) {
        const [item] = this.structures.splice(i, 1);
        removed.push(item);
        this.selectedPieceIds.delete(item.id);
        this.despawnPlacedMesh(item.id);
        if (isConnectableWallPiece(item.pieceId) || isConventionalWallForConnectable(item.pieceId)) {
          hadWallChange = true;
        }
      }
    }
    if (removed.length > 0) {
      for (const s of this.structures) {
        if (s.connections.some((c) => idSet.has(c))) {
          s.connections = s.connections.filter((c) => !idSet.has(c));
        }
      }
      if (hadWallChange) this.refreshConnectableWallMeshes();
      this.structureVersion++;
    }
    return removed.reverse();
  }

  public applyTransforms(
    updates: readonly {
      id: string;
      position: Vec3;
      yaw: number;
      pitch?: number;
      roll?: number;
    }[],
  ): void {
    const byId = new Map(this.structures.map((s) => [s.id, s]));
    let hadWallChange = false;
    for (const u of updates) {
      const target = byId.get(u.id);
      if (!target) continue;
      target.position = { ...u.position };
      target.yaw = u.yaw;
      target.pitch = u.pitch ?? target.pitch ?? 0;
      target.roll = u.roll ?? target.roll ?? 0;
      if (isConnectableWallPiece(target.pieceId) || isConventionalWallForConnectable(target.pieceId)) {
        hadWallChange = true;
      } else {
        this.despawnPlacedMesh(target.id);
        this.spawnPlacedMesh(target);
        if (this.selectedPieceIds.has(target.id) && this.modelLib) {
          const grp = this.placedMeshes.get(target.id);
          if (grp) this.modelLib.setTargetHighlight(grp, true);
        }
      }
    }
    if (hadWallChange) {
      this.refreshConnectableWallMeshes();
    }
    if (updates.length > 0) {
      this.structureVersion++;
    }
  }

  public duplicateIds(
    ids: readonly string[],
    offset: Vec3,
  ): BuildingInstance[] {
    const idSet = new Set(ids);
    const sources = this.structures.filter((s) => idSet.has(s.id));
    if (sources.length === 0) return [];
    const oldToNew = new Map<string, string>();
    for (const src of sources) {
      oldToNew.set(src.id, this.allocateNextId());
    }
    const copies: BuildingInstance[] = sources.map((src) => ({
      ...src,
      id: oldToNew.get(src.id)!,
      position: {
        x: Math.round((src.position.x + offset.x) * 1000) / 1000,
        y: Math.round((src.position.y + offset.y) * 1000) / 1000,
        z: Math.round((src.position.z + offset.z) * 1000) / 1000,
      },
      connections: src.connections
        .map((cid) => oldToNew.get(cid))
        .filter((nid): nid is string => Boolean(nid)),
    }));
    this.mountExternalStructures(copies);
    return copies;
  }

  public inspectStructure(id: string) {
    const target = this.structures.find((s) => s.id === id);
    if (!target) return null;
    const def = BUILDING_PIECES[target.pieceId];
    return {
      id: target.id,
      pieceId: target.pieceId,
      name: def.name,
      categoryLabel: def.categoryLabel,
      materialTier: target.materialTier,
      position: { ...target.position },
      yawDeg: Math.round(((target.yaw * 180) / Math.PI + 360) % 360),
      pitchDeg: Math.round((((target.pitch ?? 0) * 180) / Math.PI + 360) % 360),
      rollDeg: Math.round((((target.roll ?? 0) * 180) / Math.PI + 360) % 360),
      dimensions: { ...def.dimensions },
      stability: target.stability,
      supportDepth: target.supportDepth,
      supported: target.supported,
      connectionsCount: target.connections.length,
      connectedIds: [...target.connections],
    };
  }

  public getObstaclesForActor(actorY: number, actorHeight = 1.75): ObstacleShape[] {
    if (this.structures.length === 0) {
      return this.EMPTY_OBSTACLES;
    }
    if (this.actorObstaclesCacheVersion !== this.structureVersion) {
      this.actorObstaclesCache.clear();
      this.actorObstaclesCacheVersion = this.structureVersion;
    }
    const bucketKey = `${Math.round(actorY * 20)}_${Math.round(actorHeight * 20)}`;
    const cached = this.actorObstaclesCache.get(bucketKey);
    if (cached) {
      return cached;
    }
    const built = buildObstaclesForStructures(this.structures, actorY, actorHeight);
    if (this.actorObstaclesCache.size > 12) {
      this.actorObstaclesCache.clear();
    }
    this.actorObstaclesCache.set(bucketKey, built);
    return built;
  }

  public getObstaclesForProjectiles(): ObstacleShape[] {
    if (this.structures.length === 0) {
      return this.EMPTY_OBSTACLES;
    }
    if (this.projectileObstaclesCacheVersion !== this.structureVersion) {
      this.projectileObstaclesCache = buildObstaclesForProjectiles(this.structures);
      this.projectileObstaclesCacheVersion = this.structureVersion;
    }
    return this.projectileObstaclesCache;
  }

  public getWalkableHeightAt(
    x: number,
    z: number,
    actorY: number,
    zones: readonly TerrainZone[],
    terrainHeightAt?: (x: number, z: number, refY: number) => number,
  ): number {
    return getWalkableGroundHeightAt(x, z, actorY, zones, this.structures, terrainHeightAt);
  }

  public resetAll(): void {
    for (const id of Array.from(this.placedMeshes.keys())) {
      this.despawnPlacedMesh(id);
    }
    this.structures.length = 0;
    this.structureVersion++;
    this.animatingDoors.clear();
    this.nextIdCounter = 1;
    this.active = false;
    this.catalogOpen = false;
    this.placementCancelled = false;
    this.selectedBarIndex = 0;
    this.quarterSteps = 0;
    this.freeAngleRad = 0;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.activeRotationAxis = 'yaw';
    this.selectedPieceIds.clear();
    this.heightOffset = 0;
    this.targetBuilding = null;
    this.statusBanner = null;
    this.statusBannerTimer = 0;
    this.lastSnapKey = null;
    this.preview.visible = false;
    this.syncPreviewVisibility(false);
  }

  public buildHudSnapshot(): BuildingHudSnapshot {
    const pieceId = this.barSlots[this.selectedBarIndex] ?? null;
    const pieceDef = pieceId ? BUILDING_PIECES[pieceId] : null;
    const activeAngle = this.preview.visible
      ? this.preview.yaw
      : this.snapEnabled
        ? this.quarterSteps * Math.PI * 0.5
        : this.freeAngleRad;
    const deg = ((Math.round((activeAngle * 180) / Math.PI) % 360) + 360) % 360;
    const pitchDeg = ((Math.round((this.pitchRad * 180) / Math.PI) % 360) + 360) % 360;
    const rollDeg = ((Math.round((this.rollRad * 180) / Math.PI) % 360) + 360) % 360;

    if (this.barSlotsDirty) {
      this.cachedBarSlotsView = buildBarHudView(this.barSlots);
      this.barSlotsDirty = false;
    }

    const anchorEval = this.preview.visible
      ? this.preview.validation.anchorEvaluation ?? this.preview.snapCandidate?.anchorEvaluation
      : undefined;
    return {
      active: this.active,
      catalogOpen: this.catalogOpen,
      snapEnabled: this.snapEnabled,
      placementCancelled: this.placementCancelled,
      placementMode: this.preview.visible
        ? this.preview.mode
        : this.snapEnabled
          ? 'snap'
          : 'free',
      selectedBarIndex: this.selectedBarIndex,
      selectedPieceId: pieceId,
      selectedPieceName: pieceDef?.name ?? null,
      selectedPieceCategory: pieceDef?.categoryLabel ?? null,
      selectedPieceCost: pieceId
        ? getBuildingPieceMaterialCost(pieceId).map((cost) => ({
            itemId: cost.itemId,
            itemName: ITEM_REGISTRY[cost.itemId]?.name ?? cost.itemId,
            required: cost.quantity,
            available: this.itemStockReader ? this.itemStockReader(cost.itemId) : 0,
          }))
        : undefined,
      heightOffset: this.heightOffset,
      rotationDeg: deg,
      pitchDeg,
      rollDeg,
      activeRotationAxis: this.activeRotationAxis,
      creativeMode: this.creativeModeEnabled,
      isValidPlacement: this.preview.visible ? this.preview.validation.valid : false,
      invalidReason: this.preview.visible ? this.preview.validation.reason : null,
      snappedToName:
        this.preview.visible && this.preview.snapCandidate
          ? BUILDING_PIECES[this.preview.snapCandidate.hostPieceId].shortName
          : null,
      snapAnchorsRequired: anchorEval?.requiredCount,
      snapAnchorsMatched: anchorEval?.matchedCount,
      placedCount: this.structures.length,
      infiniteResources: this.environment.infiniteBuildingResources,
      experimentalConnectableWalls: useUnifiedConnectableWalls(this.environment),
      environmentLabel: this.environment.label,
      barSlots: this.cachedBarSlotsView,
      targetBuilding: this.targetBuilding,
      statusBanner: this.statusBanner,
    };
  }

  private refreshConnectableWallMeshes(): void {
    const perimeters = detectFortifiedSquarePerimeters(this.structures);
    for (let i = 0; i < this.structures.length; i++) {
      const inst = this.structures[i];
      if (!isConnectableWallPiece(inst.pieceId)) continue;
      const nextState = computeConnectableWallState(inst, this.structures, perimeters);
      const changed = inst.connectableWallSignature !== nextState.signature;
      inst.connectableWallSignature = nextState.signature;
      if (this.scene && this.modelLib && (changed || !this.placedMeshes.has(inst.id))) {
        const wasHighlighted = this.highlightedBuildingId === inst.id;
        this.despawnPlacedMesh(inst.id);
        this.spawnPlacedMesh(inst, nextState);
        if (wasHighlighted) {
          this.updateHighlightMesh(inst.id);
        }
      }
    }
  }

  private spawnPlacedMesh(
    inst: BuildingInstance,
    precomputedWallState?: ConnectableWallState,
  ): void {
    const isConnWall = isConnectableWallPiece(inst.pieceId);
    const wallState = isConnWall
      ? precomputedWallState ?? computeConnectableWallState(inst, this.structures)
      : undefined;
    if (isConnWall && wallState) {
      inst.connectableWallSignature = wallState.signature;
    }
    if (!this.scene || !this.modelLib) return;
    const group = this.modelLib.createPieceMesh(
      inst.pieceId,
      inst.materialTier,
      false,
      inst.culturalAccentHex,
      wallState,
    );
    group.position.set(inst.position.x, inst.position.y, inst.position.z);
    group.rotation.order = 'YXZ';
    group.rotation.set(inst.pitch ?? 0, inst.yaw, inst.roll ?? 0);
    group.userData.buildingId = inst.id;
    group.userData.pieceId = inst.pieceId;
    group.userData.settlementId = inst.settlementId ?? null;
    group.userData.cameraFadeUnit = true;
    if (isDoorPiece(inst.pieceId)) {
      this.modelLib.setDoorOpenVisual(group, Boolean(inst.isOpen), 1);
    }
    this.scene.add(group);
    this.placedMeshes.set(inst.id, group);
    this.placedMeshesArrayCache = null;

    const dims = BUILDING_PIECES[inst.pieceId].dimensions;
    const connPad = wallState ? wallState.profileSpec.bastionHalf + 0.25 : 0.85;
    const hw = isConnWall ? CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN * 0.5 + connPad : dims.width * 0.5 + 0.35;
    const hd = isConnWall ? CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN * 0.5 + connPad : dims.depth * 0.5 + 0.35;
    const ac = Math.abs(Math.cos(inst.yaw));
    const as = Math.abs(Math.sin(inst.yaw));
    const rx = isConnWall ? hw : ac * hw + as * hd;
    const rz = isConnWall ? hd : as * hw + ac * hd;
    const minY =
      inst.position.y -
      Math.max(isConnWall ? CONNECTABLE_WALL_MAX_VERTICAL_STEP + 0.55 : 0.55, dims.height * 0.25);
    const maxY =
      inst.position.y +
      (wallState ? wallState.profileSpec.outerCrestHeight : dims.height) +
      0.65;
    this.placedBounds.set(inst.id, {
      minX: inst.position.x - rx,
      minY,
      minZ: inst.position.z - rz,
      maxX: inst.position.x + rx,
      maxY,
      maxZ: inst.position.z + rz,
      centerX: inst.position.x,
      centerY: (minY + maxY) * 0.5,
      centerZ: inst.position.z,
      pieceId: inst.pieceId,
      posX: inst.position.x,
      baseY: inst.position.y,
      posZ: inst.position.z,
      yaw: inst.yaw,
      width: dims.width,
      height: dims.height,
      isOpen: Boolean(inst.isOpen),
    });
  }

  private despawnPlacedMesh(id: string): void {
    const group = this.placedMeshes.get(id);
    if (group && this.scene) {
      this.scene.remove(group);
    }
    this.placedMeshes.delete(id);
    this.placedBounds.delete(id);
    this.placedMeshesArrayCache = null;
    this.animatingDoors.delete(id);
    if (this.highlightedBuildingId === id) {
      this.highlightedBuildingId = null;
    }
  }

  private syncPreviewMesh(
    pieceId: BuildingPieceId,
    pos: Vec3,
    yaw: number,
    valid: boolean,
    snapped: boolean,
    connectableWallState?: ConnectableWallState,
    pitch = 0,
    roll = 0,
    anchorEvaluation?: SnapAnchorEvaluation,
  ): void {
    if (!this.scene || !this.modelLib) return;

    const nextSig = connectableWallState ? connectableWallState.signature : null;
    if (
      !this.previewMesh ||
      this.previewMeshPieceId !== pieceId ||
      this.previewConnectableSignature !== nextSig
    ) {
      if (this.previewMesh) {
        this.scene.remove(this.previewMesh);
      }
      this.previewMesh = this.modelLib.createPieceMesh(
        pieceId,
        'wood',
        true,
        undefined,
        connectableWallState,
      );
      this.previewMesh.renderOrder = 5;
      this.previewMesh.userData.cameraIgnore = true;
      this.previewMeshPieceId = pieceId;
      this.previewConnectableSignature = nextSig;
      this.scene.add(this.previewMesh);
    }

    this.previewMesh.visible = true;
    this.previewMesh.position.set(pos.x, pos.y, pos.z);
    this.previewMesh.rotation.order = 'YXZ';
    this.previewMesh.rotation.set(pitch, yaw, roll);
    this.modelLib.setPreviewVisualState(
      this.previewMesh,
      valid,
      snapped,
      anchorEvaluation,
    );
  }

  private syncPreviewVisibility(visible: boolean): void {
    if (this.previewMesh) {
      this.previewMesh.visible = visible;
    }
  }

  private updateHighlightMesh(targetId: string | null): void {
    if (!this.modelLib || this.highlightedBuildingId === targetId) return;
    if (this.highlightedBuildingId && !this.selectedPieceIds.has(this.highlightedBuildingId)) {
      const prev = this.placedMeshes.get(this.highlightedBuildingId);
      if (prev) this.modelLib.setTargetHighlight(prev, false);
    }
    this.highlightedBuildingId = targetId;
    if (targetId) {
      const next = this.placedMeshes.get(targetId);
      if (next) this.modelLib.setTargetHighlight(next, true);
    }
  }

  public dispose(): void {
    this.resetAll();
    if (this.previewMesh && this.scene) {
      this.scene.remove(this.previewMesh);
    }
    this.previewMesh = null;
    this.previewMeshPieceId = null;
    this.previewConnectableSignature = null;
    this.modelLib?.dispose();
    this.modelLib = null;
    this.scene = null;
  }
}
