import * as THREE from 'three';
import { BuildingManager } from '../building/buildingManager';
import { BuildingModelLibrary } from '../building/buildingModels';
import { BuildingInstance } from '../building/buildingTypes';
import { CivilizationWorldManager } from '../civilization/civilizationSimulation';
import {
  SettlementObstacleBox,
  SettlementRecord,
  SettlementWalkableSurface,
} from '../civilization/civilizationTypes';
import { ObstacleShape } from '../core/types';
import { WorldGeographicModel } from './worldData';
import { ConservativeVisibilitySystem } from './visibilityOcclusion';
import { LocalLightAnchor } from './worldLocalLights';

export interface SettlementStreamingStats {
  loadedSettlements: number;
  activeStructuralPieces: number;
  activeArchitecturalProps: number;
  frustumCulledSlots?: number;
  occlusionCulledSlots?: number;
  culledProps?: number;
}

interface PropSubCluster {
  group: THREE.Group;
  boundingBox: THREE.Box3;
  propCount: number;
}

interface WallOccluderSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
}

interface MountedSettlementSlot {
  settlementId: string;
  revision: number;
  centerX: number;
  centerZ: number;
  maxRadius: number;
  boundingBox: THREE.Box3;
  group: THREE.Group;
  subClusters: PropSubCluster[];
  wallOccluders: WallOccluderSpec[];
  structuralPieceIds: string[];
  propObstacles: ObstacleShape[];
  walkableSurfaces: SettlementWalkableSurface[];
  warmLights: LocalLightAnchor[];
  propCount: number;
}

/**
 * Streams physical 3D civilization settlements seamlessly alongside terrain & vegetation chunks.
 * - Mounts interactive structural building modules (walls, doors, stairs, roofs, floors) into BuildingManager.
 * - Spawns non-voxel 3D cultural architectural props (yurts, forges, shrines, observatories, totems,
 *   palisades, curtain walls, gate arches, docks, paved plazas, cobblestone/timber roads, and lanterns).
 * - Exposes spatial collision queries and synchronous preloading for instant, pop-free flight teleports.
 */
export class SettlementStreamingManager {
  private readonly world: WorldGeographicModel;
  private readonly scene: THREE.Scene;
  private readonly buildingManager: BuildingManager;
  private readonly buildingModels: BuildingModelLibrary;
  private readonly rootGroup = new THREE.Group();
  private readonly mounted = new Map<string, MountedSettlementSlot>();
  private streamRadiusScale = 1;
  private settlementVersion = 1;
  private visibilityDirty = true;

  public stats: SettlementStreamingStats = {
    loadedSettlements: 0,
    activeStructuralPieces: 0,
    activeArchitecturalProps: 0,
    frustumCulledSlots: 0,
    occlusionCulledSlots: 0,
    culledProps: 0,
  };

  constructor(
    world: WorldGeographicModel,
    scene: THREE.Scene,
    buildingManager: BuildingManager,
    buildingModels: BuildingModelLibrary,
  ) {
    this.world = world;
    this.scene = scene;
    this.buildingManager = buildingManager;
    this.buildingModels = buildingModels;

    this.rootGroup.name = 'ProceduralSettlementPropsRoot';
    this.rootGroup.userData.cameraFadeContainer = true;
    this.scene.add(this.rootGroup);
  }

  public setQualityScale(streamRadiusScale: number): void {
    this.streamRadiusScale = Math.max(0.6, Math.min(1.25, streamRadiusScale));
  }

  public getEffectiveStreamRadius(isSoftwareGl: boolean, isCharacterActive: boolean): number {
    const base = (isSoftwareGl ? 420 : 580) * this.streamRadiusScale;
    return isCharacterActive ? base : Math.min(base, 500 * this.streamRadiusScale);
  }

  public isSettlementLoaded(settlementId: string): boolean {
    return this.mounted.has(settlementId);
  }

  public getMountedSettlement(settlementId: string): MountedSettlementSlot | undefined {
    return this.mounted.get(settlementId);
  }

  public getSettlementVersion(): number {
    return this.settlementVersion;
  }

  public registerOccluderProps(
    visibility: ConservativeVisibilitySystem,
    camX: number,
    camY: number,
    camZ: number,
    maxDist = 130,
  ): void {
    const maxDistSq = maxDist * maxDist;
    for (const slot of this.mounted.values()) {
      if (slot.wallOccluders.length === 0) continue;
      const dxC = slot.centerX - camX;
      const dzC = slot.centerZ - camZ;
      const range = slot.maxRadius + maxDist;
      if (dxC * dxC + dzC * dzC > range * range) continue;

      for (let i = 0; i < slot.wallOccluders.length; i++) {
        const w = slot.wallOccluders[i];
        const dx = w.x - camX;
        const dz = w.z - camZ;
        if (dx * dx + dz * dz > maxDistSq || Math.abs(w.y - camY) > maxDist) continue;
        visibility.rasterizeVerticalWallOccluder(
          w.x,
          w.y,
          w.z,
          w.yaw,
          w.width,
          w.height,
          0.78,
          0.82,
        );
      }
    }
  }

  /**
   * Synchronously builds and mounts a specific settlement so teleport arrival or character spawn
   * immediately displays every modular building, road, wall, and cultural monument on the terrain.
   */
  public preloadSettlementSync(settlementId: string): boolean {
    const civMgr = this.world.getCivilizations();
    const settlement = civMgr.getSettlementById(settlementId);
    if (!settlement || !settlement.physicalLayout) return false;
    if (settlement.lifecycleState === 'destroyed' || settlement.lifecycleState === 'abandoned') {
      return false;
    }

    const existing = this.mounted.get(settlementId);
    if (existing) {
      if (existing.revision === settlement.physicalLayout.revision) {
        existing.group.visible = true;
        for (let i = 0; i < existing.subClusters.length; i++) {
          existing.subClusters[i].group.visible = true;
        }
        this.visibilityDirty = true;
        this.syncStats();
        return true;
      }
      this.unmountSettlement(settlementId);
    }

    this.mountSettlement(settlement);
    this.syncStats();
    return true;
  }

  /**
   * Synchronously preloads all settlements within `radiusMeters` of `(centerX, centerZ)`.
   */
  public preloadAroundSync(centerX: number, centerZ: number, radiusMeters = 260): number {
    const civMgr: CivilizationWorldManager = this.world.getCivilizations();
    const res = civMgr.queryInBounds(
      centerX - radiusMeters,
      centerX + radiusMeters,
      centerZ - radiusMeters,
      centerZ + radiusMeters,
    );

    let count = 0;
    for (let i = 0; i < res.settlements.length; i++) {
      const st = res.settlements[i];
      if (Math.hypot(st.x - centerX, st.z - centerZ) <= radiusMeters) {
        if (this.preloadSettlementSync(st.id)) {
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Per-frame streaming, revision synchronization, frustum culling, and distant unloading.
   */
  public update(
    focusX: number,
    focusZ: number,
    cameraAltitudeAboveTerrain: number,
    frustum: THREE.Frustum,
    isSoftwareGl: boolean,
    isCharacterActive: boolean,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    const active = isCharacterActive || cameraAltitudeAboveTerrain <= 760;
    this.rootGroup.visible = active;

    if (!active) {
      if (this.mounted.size > 0) {
        this.unloadAll();
      }
      this.stats.frustumCulledSlots = 0;
      this.stats.occlusionCulledSlots = 0;
      this.stats.culledProps = 0;
      this.syncStats();
      return;
    }

    const streamRadius = this.getEffectiveStreamRadius(isSoftwareGl, isCharacterActive);
    const unloadDist = streamRadius + 110;
    const unloadDistSq = unloadDist * unloadDist;
    let topologyChanged = false;

    // 1. Unmount distant or abandoned settlements
    for (const [id, slot] of this.mounted) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      if (dx * dx + dz * dz > unloadDistSq) {
        this.unmountSettlement(id);
        topologyChanged = true;
      }
    }

    // 2. Query nearby settlements and mount/update within frame budget
    const civMgr = this.world.getCivilizations();
    const query = civMgr.queryInBounds(
      focusX - streamRadius,
      focusX + streamRadius,
      focusZ - streamRadius,
      focusZ + streamRadius,
    );

    let builtThisFrame = 0;
    const maxBuildsPerFrame = isCharacterActive ? 2 : 1;

    // Sort closest first so nearest village/city builds before distant outposts
    const candidates = query.settlements
      .filter((st) => {
        if (!st.physicalLayout) return false;
        if (st.lifecycleState === 'destroyed' || st.lifecycleState === 'abandoned') return false;
        return Math.hypot(st.x - focusX, st.z - focusZ) <= streamRadius;
      })
      .sort((a, b) => Math.hypot(a.x - focusX, a.z - focusZ) - Math.hypot(b.x - focusX, b.z - focusZ));

    for (let i = 0; i < candidates.length; i++) {
      const st = candidates[i];
      const existing = this.mounted.get(st.id);
      if (existing) {
        if (existing.revision !== st.physicalLayout.revision && builtThisFrame < maxBuildsPerFrame) {
          this.unmountSettlement(st.id);
          this.mountSettlement(st);
          builtThisFrame++;
          topologyChanged = true;
        }
        continue;
      }

      if (builtThisFrame < maxBuildsPerFrame) {
        this.mountSettlement(st);
        builtThisFrame++;
        topologyChanged = true;
      }
    }

    if (
      !topologyChanged &&
      !this.visibilityDirty &&
      visibility?.isStaticVisibilityCacheValid()
    ) {
      visibility.metrics.settlementsFrustumCulled = this.stats.frustumCulledSlots ?? 0;
      visibility.metrics.settlementsOcclusionCulled = this.stats.occlusionCulledSlots ?? 0;
      this.syncStats();
      return;
    }

    // 3. Settlement & spatial sub-cluster frustum + HZB occlusion culling
    let frustumCulledSlots = 0;
    let occlusionCulledSlots = 0;
    let culledProps = 0;

    for (const slot of this.mounted.values()) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      const inRange = dx * dx + dz * dz <= (streamRadius + slot.maxRadius + 32) ** 2;
      if (!inRange) {
        slot.group.visible = false;
        frustumCulledSlots++;
        culledProps += slot.propCount;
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
            2.0,
            24,
          )
        : frustum.intersectsBox(slot.boundingBox)
          ? 'visible'
          : 'frustum';

      if (slotVis !== 'visible') {
        slot.group.visible = false;
        if (slotVis === 'occluded') occlusionCulledSlots++;
        else frustumCulledSlots++;
        culledProps += slot.propCount;
        continue;
      }

      slot.group.visible = true;
      for (let i = 0; i < slot.subClusters.length; i++) {
        const sub = slot.subClusters[i];
        const subVis = visibility
          ? visibility.testBoxVisibility(
              sub.boundingBox.min.x,
              sub.boundingBox.min.y,
              sub.boundingBox.min.z,
              sub.boundingBox.max.x,
              sub.boundingBox.max.y,
              sub.boundingBox.max.z,
              frustum,
              1.4,
              18,
            )
          : frustum.intersectsBox(sub.boundingBox)
            ? 'visible'
            : 'frustum';

        sub.group.visible = subVis === 'visible';
        if (subVis !== 'visible') {
          culledProps += sub.propCount;
        }
      }
    }

    this.visibilityDirty = false;
    this.stats.frustumCulledSlots = frustumCulledSlots;
    this.stats.occlusionCulledSlots = occlusionCulledSlots;
    this.stats.culledProps = culledProps;
    if (visibility) {
      visibility.metrics.settlementsFrustumCulled = frustumCulledSlots;
      visibility.metrics.settlementsOcclusionCulled = occlusionCulledSlots;
    }

    this.syncStats();
  }

  /**
   * Collects horizontal cylinder/box collision shapes for solid settlement architectural props
   * (palisades, curtain walls, forges, shrines, yurts, crates, mine headframes).
   */
  public collectObstaclesNear(
    centerX: number,
    centerZ: number,
    radius: number,
    actorY: number | null,
    actorHeight: number,
    out: ObstacleShape[],
  ): void {
    for (const slot of this.mounted.values()) {
      const dxC = slot.centerX - centerX;
      const dzC = slot.centerZ - centerZ;
      const span = slot.maxRadius + radius + 8;
      if (dxC * dxC + dzC * dzC > span * span) continue;

      for (let i = 0; i < slot.propObstacles.length; i++) {
        const obs = slot.propObstacles[i];
        const obsReach =
          obs.kind === 'circle'
            ? obs.radius
            : Math.hypot(obs.halfWidth, obs.halfDepth);
        const limit = radius + obsReach;
        const dx = obs.x - centerX;
        const dz = obs.z - centerZ;
        if (dx * dx + dz * dz > limit * limit) continue;

        if (actorY !== null) {
          const minY = obs.baseY ?? actorY;
          const maxY = minY + obs.height;
          if (actorY + actorHeight <= minY + 0.08 || actorY >= maxY - 0.1) {
            continue;
          }
        }
        out.push(obs);
      }
    }
  }

  /**
   * Resolves walkable surface height over stone stairs, ramps, arch bridges, terraces, and paved avenues.
   */
  public getWalkableHeightAt(x: number, z: number, actorY: number): number | null {
    let bestY: number | null = null;
    for (const slot of this.mounted.values()) {
      if (slot.walkableSurfaces.length === 0) continue;
      const dxC = slot.centerX - x;
      const dzC = slot.centerZ - z;
      const span = slot.maxRadius + 8;
      if (dxC * dxC + dzC * dzC > span * span) continue;

      for (let i = 0; i < slot.walkableSurfaces.length; i++) {
        const s = slot.walkableSurfaces[i];
        const relX = x - s.x;
        const relZ = z - s.z;
        const cos = Math.cos(s.yaw);
        const sin = Math.sin(s.yaw);
        const localX = relX * cos - relZ * sin;
        const localZ = relX * sin + relZ * cos;

        if (Math.abs(localX) > s.halfWidth + 0.12 || Math.abs(localZ) > s.halfDepth + 0.12) {
          continue;
        }

        let surfaceY = s.yStart;
        if (s.surfaceKind === 'stair' || s.surfaceKind === 'ramp') {
          // Local +Z is start (yStart), local -Z is uphill exit (yEnd)
          const rawT = (s.halfDepth - localZ) / Math.max(0.1, s.halfDepth * 2);
          const t = Math.max(0, Math.min(1, rawT));
          surfaceY = s.yStart + (s.yEnd - s.yStart) * t;
        }

        if (surfaceY <= actorY + 1.15 && (bestY === null || surfaceY > bestY)) {
          bestY = surfaceY;
        }
      }
    }
    return bestY;
  }

  /**
   * Collects pooled warm local light anchors for fountains, lanterns, hearths, and civic halls.
   */
  public collectWarmLightAnchors(out: LocalLightAnchor[]): void {
    out.length = 0;
    for (const slot of this.mounted.values()) {
      for (let i = 0; i < slot.warmLights.length; i++) {
        out.push(slot.warmLights[i]);
      }
    }
  }

  /**
   * Exposes solid architectural prop meshes near character for ranged aim collision checks.
   */
  public collectMeshGroupsInScene(out: THREE.Object3D[]): void {
    for (const slot of this.mounted.values()) {
      if (slot.group.visible) {
        out.push(slot.group);
      }
    }
  }

  private mountSettlement(settlement: SettlementRecord): void {
    const layout = settlement.physicalLayout;
    if (!layout) return;

    const group = new THREE.Group();
    group.name = `Settlement_${settlement.id}`;
    group.userData.settlementId = settlement.id;
    group.userData.cameraFadeUnit = false;

    const structuralPieces: BuildingInstance[] = [];
    const propObstacles: ObstacleShape[] = [];
    const walkableSurfaces: SettlementWalkableSurface[] = layout.walkableSurfaces
      ? layout.walkableSurfaces.map((s) => ({ ...s }))
      : [];
    const warmLights: LocalLightAnchor[] = [];
    const subClusterMap = new Map<string, PropSubCluster>();
    const wallOccluders: WallOccluderSpec[] = [];
    let propCount = 0;

    let minX = layout.plazaX - 10;
    let maxX = layout.plazaX + 10;
    let minY = layout.plazaY - 4;
    let maxY = layout.plazaY + 12;
    let minZ = layout.plazaZ - 10;
    let maxZ = layout.plazaZ + 10;

    const expandBounds = (x: number, y: number, z: number, padH = 6, padTop = 10): void => {
      if (x - padH < minX) minX = x - padH;
      if (x + padH > maxX) maxX = x + padH;
      if (y - 3 < minY) minY = y - 3;
      if (y + padTop > maxY) maxY = y + padTop;
      if (z - padH < minZ) minZ = z - padH;
      if (z + padH > maxZ) maxZ = z + padH;
    };

    const getSubCluster = (x: number, y: number, z: number): PropSubCluster => {
      const cx = Math.floor(x / 16);
      const cz = Math.floor(z / 16);
      const key = `${cx},${cz}`;
      let sub = subClusterMap.get(key);
      if (!sub) {
        const subGroup = new THREE.Group();
        subGroup.name = `SettlementSub_${cx}_${cz}`;
        group.add(subGroup);
        sub = {
          group: subGroup,
          boundingBox: new THREE.Box3(),
          propCount: 0,
        };
        subClusterMap.set(key, sub);
      }
      if (x - 6.0 < sub.boundingBox.min.x) sub.boundingBox.min.x = x - 6.0;
      if (x + 6.0 > sub.boundingBox.max.x) sub.boundingBox.max.x = x + 6.0;
      if (y - 3.5 < sub.boundingBox.min.y) sub.boundingBox.min.y = y - 3.5;
      if (y + 11.0 > sub.boundingBox.max.y) sub.boundingBox.max.y = y + 11.0;
      if (z - 6.0 < sub.boundingBox.min.z) sub.boundingBox.min.z = z - 6.0;
      if (z + 6.0 > sub.boundingBox.max.z) sub.boundingBox.max.z = z + 6.0;
      return sub;
    };

    const isWalkableDeckKind = (
      kind: Parameters<BuildingModelLibrary['createSettlementPropMesh']>[0],
    ): boolean =>
      kind === 'plaza_paving' ||
      kind === 'road_cobble' ||
      kind === 'cobble_tile' ||
      kind === 'road_timber' ||
      kind === 'city_stair_stone' ||
      kind === 'city_ramp_stone' ||
      kind === 'stone_bridge_arch' ||
      kind === 'terrace_plinth' ||
      kind === 'hydronic_conduit' ||
      kind === 'castle_overlook_terrace';

    const appendBoxObstacles = (
      propId: string,
      px: number,
      py: number,
      pz: number,
      yaw: number,
      label: string,
      boxes: readonly SettlementObstacleBox[],
    ): void => {
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const worldOffX = b.localOffsetX * cos + b.localOffsetZ * sin;
        const worldOffZ = -b.localOffsetX * sin + b.localOffsetZ * cos;
        propObstacles.push({
          id: `sbox_${propId}_${b.idSuffix ?? i}`,
          kind: 'box',
          x: px + worldOffX,
          z: pz + worldOffZ,
          halfWidth: b.halfWidth,
          halfDepth: b.halfDepth,
          height: b.height,
          baseY: py + (b.baseOffsetY ?? 0),
          rotationY: yaw,
          label,
        });
      }
    };

    const spawnProp = (
      id: string,
      kind: Parameters<BuildingModelLibrary['createSettlementPropMesh']>[0],
      tier: Parameters<BuildingModelLibrary['createSettlementPropMesh']>[1],
      x: number,
      y: number,
      z: number,
      yaw: number,
      accentHex: string,
      solidRadius?: number,
      solidHeight?: number,
      label?: string,
      forceGroundRoad = false,
      boxObstacles?: readonly SettlementObstacleBox[],
      collisionOnly = false,
      hasWarmLight = false,
    ): void => {
      const isDeck = forceGroundRoad || isWalkableDeckKind(kind);

      if (!collisionOnly) {
        const mesh = this.buildingModels.createSettlementPropMesh(kind, tier, accentHex);
        mesh.position.set(x, y, z);
        mesh.rotation.set(0, yaw, 0);
        mesh.userData.propId = id;
        mesh.userData.settlementId = settlement.id;
        mesh.userData.cameraFadeUnit = !isDeck;
        if (isDeck) {
          mesh.userData.cameraIgnore = true;
        }
        const sub = getSubCluster(x, y, z);
        sub.group.add(mesh);
        sub.propCount++;
        propCount++;
        expandBounds(x, y, z, 6, 12);
      }

      if (kind === 'stone_curtain_wall') {
        wallOccluders.push({ x, y, z, yaw, width: 3.18, height: 3.25 });
      }

      if (boxObstacles && boxObstacles.length > 0) {
        appendBoxObstacles(id, x, y, z, yaw, label ?? kind, boxObstacles);
      } else if (solidRadius && solidRadius > 0) {
        propObstacles.push({
          id: `sprop_${id}`,
          kind: 'circle',
          x,
          z,
          radius: solidRadius,
          baseY: y,
          height: solidHeight ?? 2.6,
          label: label ?? kind,
        });
      }

      if (hasWarmLight) {
        warmLights.push({
          id: `slight_${settlement.id}_${id}`,
          x,
          y: y + (kind === 'lantern_post' ? 2.85 : kind === 'castle_keep_hall' ? 4.2 : 1.7),
          z,
          colorHex: kind === 'archive_observatory' || kind === 'castle_courtyard_fountain' ? 0x7dd3fc : 0xffb86b,
          intensity: kind === 'lantern_post' ? 1.15 : 1.55,
          distance: kind === 'lantern_post' ? 14 : 18,
        });
      }
    };

    for (let i = 0; i < layout.buildings.length; i++) {
      const bp = layout.buildings[i];
      if (bp.state === 'demolished') continue;

      for (let j = 0; j < bp.structuralPieces.length; j++) {
        const piece = bp.structuralPieces[j];
        structuralPieces.push(piece);
        expandBounds(piece.position.x, piece.position.y, piece.position.z, 4, 6);
      }

      for (let j = 0; j < bp.architecturalProps.length; j++) {
        const prop = bp.architecturalProps[j];
        spawnProp(
          prop.id,
          prop.kind,
          prop.materialTier,
          prop.x,
          prop.y,
          prop.z,
          prop.yaw,
          prop.accentHex,
          prop.solidRadius,
          prop.solidHeight,
          bp.label,
          prop.kind === 'plaza_paving',
          prop.boxObstacles,
          Boolean(prop.collisionOnly),
          Boolean(prop.hasWarmLight),
        );
      }
    }

    if (layout.extraPlayerPieces) {
      for (let i = 0; i < layout.extraPlayerPieces.length; i++) {
        const piece = layout.extraPlayerPieces[i];
        structuralPieces.push(piece);
        expandBounds(piece.position.x, piece.position.y, piece.position.z, 4, 6);
      }
    }

    for (let i = 0; i < layout.roads.length; i++) {
      const seg = layout.roads[i];
      spawnProp(
        seg.id,
        seg.kind,
        seg.materialTier,
        seg.x,
        seg.y,
        seg.z,
        seg.yaw,
        seg.accentHex,
        undefined,
        undefined,
        undefined,
        true,
      );
    }

    for (let i = 0; i < layout.lanterns.length; i++) {
      const lamp = layout.lanterns[i];
      spawnProp(
        lamp.id,
        lamp.kind,
        lamp.materialTier,
        lamp.x,
        lamp.y,
        lamp.z,
        lamp.yaw,
        lamp.accentHex,
        lamp.solidRadius,
        lamp.solidHeight,
        'Poste de Iluminação',
        false,
        lamp.boxObstacles,
        false,
        Boolean(lamp.hasWarmLight ?? true),
      );
    }

    this.buildingManager.mountExternalStructures(structuralPieces);
    group.updateMatrixWorld(true);
    this.rootGroup.add(group);

    const maxRadius = Math.max(
      layout.footprintRadius ?? layout.plazaRadius,
      Math.hypot(maxX - layout.plazaX, maxZ - layout.plazaZ),
      Math.hypot(layout.plazaX - minX, layout.plazaZ - minZ),
    );

    this.mounted.set(settlement.id, {
      settlementId: settlement.id,
      revision: layout.revision,
      centerX: layout.plazaX,
      centerZ: layout.plazaZ,
      maxRadius,
      boundingBox: new THREE.Box3(
        new THREE.Vector3(minX, minY, minZ),
        new THREE.Vector3(maxX, maxY, maxZ),
      ),
      group,
      subClusters: Array.from(subClusterMap.values()),
      wallOccluders,
      structuralPieceIds: structuralPieces.map((s) => s.id),
      propObstacles,
      walkableSurfaces,
      warmLights,
      propCount,
    });
    this.settlementVersion++;
    this.visibilityDirty = true;
  }

  private unmountSettlement(settlementId: string): void {
    const slot = this.mounted.get(settlementId);
    if (!slot) return;
    this.buildingManager.unmountStructuresBySettlementId(settlementId);
    this.rootGroup.remove(slot.group);
    this.mounted.delete(settlementId);
    this.settlementVersion++;
    this.visibilityDirty = true;
  }

  private syncStats(): void {
    let pieces = 0;
    let props = 0;
    for (const slot of this.mounted.values()) {
      pieces += slot.structuralPieceIds.length;
      props += slot.propCount;
    }
    this.stats.loadedSettlements = this.mounted.size;
    this.stats.activeStructuralPieces = pieces;
    this.stats.activeArchitecturalProps = props;
  }

  public unloadAll(): void {
    for (const id of Array.from(this.mounted.keys())) {
      this.unmountSettlement(id);
    }
    this.syncStats();
  }

  public dispose(): void {
    this.unloadAll();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
