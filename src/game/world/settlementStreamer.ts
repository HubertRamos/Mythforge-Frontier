import * as THREE from 'three';
import { BuildingManager } from '../building/buildingManager';
import { BuildingModelLibrary } from '../building/buildingModels';
import { BuildingInstance } from '../building/buildingTypes';
import { CivilizationWorldManager } from '../civilization/civilizationSimulation';
import { SettlementRecord } from '../civilization/civilizationTypes';
import { ObstacleShape } from '../core/types';
import { WorldGeographicModel } from './worldData';

export interface SettlementStreamingStats {
  loadedSettlements: number;
  activeStructuralPieces: number;
  activeArchitecturalProps: number;
}

interface MountedSettlementSlot {
  settlementId: string;
  revision: number;
  centerX: number;
  centerZ: number;
  maxRadius: number;
  boundingBox: THREE.Box3;
  group: THREE.Group;
  structuralPieceIds: string[];
  propObstacles: ObstacleShape[];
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

  public stats: SettlementStreamingStats = {
    loadedSettlements: 0,
    activeStructuralPieces: 0,
    activeArchitecturalProps: 0,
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
    const base = (isSoftwareGl ? 360 : 520) * this.streamRadiusScale;
    return isCharacterActive ? base : Math.min(base, 460 * this.streamRadiusScale);
  }

  public isSettlementLoaded(settlementId: string): boolean {
    return this.mounted.has(settlementId);
  }

  public getMountedSettlement(settlementId: string): MountedSettlementSlot | undefined {
    return this.mounted.get(settlementId);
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
  public preloadAroundSync(centerX: number, centerZ: number, radiusMeters = 220): number {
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
  ): void {
    const active = isCharacterActive || cameraAltitudeAboveTerrain <= 760;
    this.rootGroup.visible = active;

    if (!active) {
      if (this.mounted.size > 0) {
        this.unloadAll();
      }
      this.syncStats();
      return;
    }

    const streamRadius = this.getEffectiveStreamRadius(isSoftwareGl, isCharacterActive);
    const unloadDist = streamRadius + 110;
    const unloadDistSq = unloadDist * unloadDist;

    // 1. Unmount distant or abandoned settlements
    for (const [id, slot] of this.mounted) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      if (dx * dx + dz * dz > unloadDistSq) {
        this.unmountSettlement(id);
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
        }
        continue;
      }

      if (builtThisFrame < maxBuildsPerFrame) {
        this.mountSettlement(st);
        builtThisFrame++;
      }
    }

    // 3. Frustum culling for mounted prop groups
    for (const slot of this.mounted.values()) {
      const dx = slot.centerX - focusX;
      const dz = slot.centerZ - focusZ;
      const inRange = dx * dx + dz * dz <= (streamRadius + slot.maxRadius + 32) ** 2;
      slot.group.visible = inRange && frustum.intersectsBox(slot.boundingBox);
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
    const rSq = radius * radius;
    for (const slot of this.mounted.values()) {
      const dxC = slot.centerX - centerX;
      const dzC = slot.centerZ - centerZ;
      const span = slot.maxRadius + radius + 4;
      if (dxC * dxC + dzC * dzC > span * span) continue;

      for (let i = 0; i < slot.propObstacles.length; i++) {
        const obs = slot.propObstacles[i];
        const dx = obs.x - centerX;
        const dz = obs.z - centerZ;
        if (dx * dx + dz * dz > rSq) continue;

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
    let propCount = 0;

    let minX = layout.plazaX - 10;
    let maxX = layout.plazaX + 10;
    let minY = layout.plazaY - 4;
    let maxY = layout.plazaY + 12;
    let minZ = layout.plazaZ - 10;
    let maxZ = layout.plazaZ + 10;

    const expandBounds = (x: number, y: number, z: number, padH = 5, padTop = 8): void => {
      if (x - padH < minX) minX = x - padH;
      if (x + padH > maxX) maxX = x + padH;
      if (y - 3 < minY) minY = y - 3;
      if (y + padTop > maxY) maxY = y + padTop;
      if (z - padH < minZ) minZ = z - padH;
      if (z + padH > maxZ) maxZ = z + padH;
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
      isGroundRoad = false,
    ): void => {
      const mesh = this.buildingModels.createSettlementPropMesh(kind, tier, accentHex);
      mesh.position.set(x, y, z);
      mesh.rotation.set(0, yaw, 0);
      mesh.userData.propId = id;
      mesh.userData.settlementId = settlement.id;
      mesh.userData.cameraFadeUnit = !isGroundRoad;
      if (isGroundRoad) {
        mesh.userData.cameraIgnore = true;
      }
      group.add(mesh);
      propCount++;
      expandBounds(x, y, z, 4, 8);

      if (solidRadius && solidRadius > 0) {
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
      structuralPieceIds: structuralPieces.map((s) => s.id),
      propObstacles,
      propCount,
    });
  }

  private unmountSettlement(settlementId: string): void {
    const slot = this.mounted.get(settlementId);
    if (!slot) return;
    this.buildingManager.unmountStructuresBySettlementId(settlementId);
    this.rootGroup.remove(slot.group);
    this.mounted.delete(settlementId);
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
