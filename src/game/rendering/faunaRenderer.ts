import * as THREE from 'three';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { FaunaManager } from '../fauna/faunaAI';
import { FAUNA_CATALOG, FaunaSpeciesId } from '../fauna/faunaCatalog';
import { FAUNA_ECOLOGY_PROFILES } from '../fauna/faunaEcology';
import { FaunaActor } from '../fauna/faunaPopulation';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';
import {
  createFaunaResourceCache,
  FaunaRig,
  getCreatureAssetId,
  resetFaunaRigPose,
  tryBuildFaunaRig,
  updateFaunaRigAnimation,
} from './faunaModels';

const _sphere = new THREE.Sphere(new THREE.Vector3(), 2.5);
const MAX_DEBUG_VERTICES = 12000;

export interface FaunaRenderStats {
  renderedRigs: number;
  frustumCulledRigs: number;
  occlusionCulledRigs?: number;
  pooledRigs?: number;
  pendingMfsCount: number;
  missingMfsSpecies: FaunaSpeciesId[];
}

interface ActiveFaunaBinding {
  speciesId: FaunaSpeciesId;
  rig: FaunaRig;
}

interface CandidateSlot {
  actor: FaunaActor;
  distSq: number;
}

/**
 * Renders active `near` and `mid` fauna actors strictly from their real `.mfs` voxel models,
 * using shared template BufferGeometries/materials, per-species rig pooling, visibility culling,
 * and an optional 3D ecological perception/FOV debug overlay.
 */
export class FaunaRenderer {
  private readonly rootGroup = new THREE.Group();
  private readonly cache = createFaunaResourceCache();
  private readonly activeRigs = new Map<string, ActiveFaunaBinding>();
  private readonly rigPool = new Map<FaunaSpeciesId, FaunaRig[]>();
  private readonly candidates: CandidateSlot[] = [];
  private readonly candidatePool: CandidateSlot[] = [];
  private readonly keepIds = new Set<string>();
  private readonly missingSet = new Set<FaunaSpeciesId>();
  private onRigCreated: ((root: THREE.Object3D) => void) | null = null;

  private debugOverlayEnabled = false;
  private debugLines: THREE.LineSegments | null = null;
  private debugPositions: Float32Array | null = null;
  private debugColors: Float32Array | null = null;

  public stats: FaunaRenderStats = {
    renderedRigs: 0,
    frustumCulledRigs: 0,
    occlusionCulledRigs: 0,
    pooledRigs: 0,
    pendingMfsCount: 0,
    missingMfsSpecies: [],
  };

  constructor(scene: THREE.Scene) {
    this.rootGroup.name = 'FaunaRoot';
    this.rootGroup.userData.cameraFadeIgnore = true;
    this.rootGroup.userData.cameraNoFade = true;
    scene.add(this.rootGroup);
  }

  public isDebugOverlayEnabled(): boolean {
    return this.debugOverlayEnabled;
  }

  public setDebugOverlayEnabled(enabled: boolean): void {
    this.debugOverlayEnabled = enabled;
    if (this.debugLines) {
      this.debugLines.visible = enabled;
    }
  }

  public getTemplateStats(speciesId: FaunaSpeciesId): {
    loaded: boolean;
    voxels: number;
    triangles: number;
  } {
    const tpl = this.cache.getTemplate(speciesId);
    if (!tpl) {
      return { loaded: false, voxels: 0, triangles: 0 };
    }
    return {
      loaded: true,
      voxels: tpl.totalVoxels,
      triangles: tpl.totalTriangles,
    };
  }

  public setOnRigCreated(cb: (root: THREE.Object3D) => void): void {
    this.onRigCreated = cb;
    for (const binding of this.activeRigs.values()) {
      cb(binding.rig.root);
    }
    for (const pool of this.rigPool.values()) {
      for (let i = 0; i < pool.length; i++) {
        cb(pool[i].root);
      }
    }
  }

  private acquireRig(actor: FaunaActor): FaunaRig | null {
    const pool = this.rigPool.get(actor.speciesId);
    let rig = pool && pool.length > 0 ? pool.pop()! : undefined;
    if (!rig) {
      rig = tryBuildFaunaRig(actor.speciesId, this.cache, actor.scale) ?? undefined;
      if (!rig) {
        const assetId = getCreatureAssetId(actor.speciesId);
        if (externalAssetLoader.getParsedMfsStatus(assetId) === 'idle') {
          void externalAssetLoader.loadParsedMfs(assetId);
        }
        return null;
      }
      if (this.onRigCreated) {
        this.onRigCreated(rig.root);
      }
    } else {
      rig.baseScale = actor.scale;
      resetFaunaRigPose(rig);
      rig.root.scale.setScalar(actor.scale);
    }
    return rig;
  }

  private releaseRig(binding: ActiveFaunaBinding): void {
    this.rootGroup.remove(binding.rig.root);
    let pool = this.rigPool.get(binding.speciesId);
    if (!pool) {
      pool = [];
      this.rigPool.set(binding.speciesId, pool);
    }
    if (pool.length < 28) {
      pool.push(binding.rig);
    }
  }

  private ensureDebugOverlay(): THREE.LineSegments {
    if (this.debugLines) return this.debugLines;
    const positions = new Float32Array(MAX_DEBUG_VERTICES * 3);
    const colors = new Float32Array(MAX_DEBUG_VERTICES * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = 'FaunaPerceptionDebugLines';
    lines.frustumCulled = false;
    lines.renderOrder = 9;
    this.rootGroup.add(lines);
    this.debugLines = lines;
    this.debugPositions = positions;
    this.debugColors = colors;
    return lines;
  }

  private updateDebugOverlay(candidates: readonly CandidateSlot[]): void {
    if (!this.debugOverlayEnabled) {
      if (this.debugLines) this.debugLines.visible = false;
      return;
    }

    const lines = this.ensureDebugOverlay();
    lines.visible = true;
    const pos = this.debugPositions!;
    const col = this.debugColors!;
    let vertIdx = 0;

    const pushSeg = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      r: number,
      g: number,
      b: number,
    ) => {
      if (vertIdx + 2 >= MAX_DEBUG_VERTICES) return;
      const o0 = vertIdx * 3;
      pos[o0] = x0;
      pos[o0 + 1] = y0;
      pos[o0 + 2] = z0;
      col[o0] = r;
      col[o0 + 1] = g;
      col[o0 + 2] = b;

      const o1 = (vertIdx + 1) * 3;
      pos[o1] = x1;
      pos[o1 + 1] = y1;
      pos[o1 + 2] = z1;
      col[o1] = r;
      col[o1 + 1] = g;
      col[o1 + 2] = b;
      vertIdx += 2;
    };

    const limit = Math.min(candidates.length, 28);
    for (let i = 0; i < limit; i++) {
      const { actor } = candidates[i];
      if (!actor.alive) continue;
      const profile = FAUNA_ECOLOGY_PROFILES[actor.speciesId];
      const y = actor.y + 0.45;

      // Color by state: calm = green, alert/forage/drink = amber, flee/hunt/defend/dive = red
      let r = 0.18;
      let g = 0.85;
      let b = 0.35;
      if (
        actor.state === 'flee' ||
        actor.state === 'hunt' ||
        actor.state === 'defend' ||
        actor.state === 'dive'
      ) {
        r = 0.96;
        g = 0.25;
        b = 0.25;
      } else if (
        actor.state === 'alert' ||
        actor.state === 'investigate' ||
        actor.state === 'forage' ||
        actor.state === 'drink'
      ) {
        r = 0.96;
        g = 0.72;
        b = 0.14;
      }

      // 1. FOV sight cone
      const halfFovRad = (profile.perception.fovDeg * 0.5 * Math.PI) / 180;
      const sightDist = profile.perception.sightDistance;
      const leftYaw = actor.yaw + halfFovRad;
      const rightYaw = actor.yaw - halfFovRad;
      const lx = actor.x + Math.sin(leftYaw) * sightDist;
      const lz = actor.z + Math.cos(leftYaw) * sightDist;
      const rx = actor.x + Math.sin(rightYaw) * sightDist;
      const rz = actor.z + Math.cos(rightYaw) * sightDist;
      pushSeg(actor.x, y, actor.z, lx, y, lz, r, g, b);
      pushSeg(actor.x, y, actor.z, rx, y, rz, r, g, b);

      // Arc across FOV outer edge
      const arcSteps = 6;
      for (let s = 0; s < arcSteps; s++) {
        const a0 = rightYaw + ((leftYaw - rightYaw) * s) / arcSteps;
        const a1 = rightYaw + ((leftYaw - rightYaw) * (s + 1)) / arcSteps;
        pushSeg(
          actor.x + Math.sin(a0) * sightDist,
          y,
          actor.z + Math.cos(a0) * sightDist,
          actor.x + Math.sin(a1) * sightDist,
          y,
          actor.z + Math.cos(a1) * sightDist,
          r,
          g,
          b,
        );
      }

      // 2. Hearing radius circle (dim cyan)
      const hearR = profile.perception.hearingRadius;
      const hearSegs = 12;
      for (let s = 0; s < hearSegs; s++) {
        const a0 = (s / hearSegs) * Math.PI * 2;
        const a1 = ((s + 1) / hearSegs) * Math.PI * 2;
        pushSeg(
          actor.x + Math.cos(a0) * hearR,
          y - 0.1,
          actor.z + Math.sin(a0) * hearR,
          actor.x + Math.cos(a1) * hearR,
          y - 0.1,
          actor.z + Math.sin(a1) * hearR,
          0.22,
          0.74,
          0.97,
        );
      }

      // 3. Vector line to current movement / perceived target
      pushSeg(
        actor.x,
        y + 0.2,
        actor.z,
        actor.wanderTargetX,
        actor.domain === 'flying' ? actor.wanderTargetY : y + 0.2,
        actor.wanderTargetZ,
        r,
        g,
        b,
      );
    }

    const posAttr = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = lines.geometry.getAttribute('color') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    lines.geometry.setDrawRange(0, vertIdx);
  }

  public update(
    manager: FaunaManager,
    camPos: THREE.Vector3,
    frustum: THREE.Frustum,
    elapsed: number,
    isSoftwareGl: boolean,
    shadowMaxRadius = isSoftwareGl ? 0 : 62,
    visibility?: ConservativeVisibilitySystem,
  ): void {
    const maxVisibleRigs = isSoftwareGl ? 34 : 72;
    const maxRenderDistSq = 158 * 158;
    const shadowDistSq = shadowMaxRadius > 0 ? shadowMaxRadius * shadowMaxRadius : 0;

    let candCount = 0;
    let frustumCulled = 0;
    let occlusionCulled = 0;
    for (const actor of manager.getAllActors()) {
      if (actor.tier === 'far') continue;
      const dx = actor.x - camPos.x;
      const dy = actor.y - camPos.y;
      const dz = actor.z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxRenderDistSq) {
        frustumCulled++;
        continue;
      }

      if (visibility) {
        const sp = FAUNA_CATALOG[actor.speciesId];
        const r = Math.max(0.65, sp.radius * actor.scale);
        const h = Math.max(1.1, sp.height * actor.scale);
        const vis = visibility.testDynamicEntityVisibility(
          actor.id,
          actor.x - r,
          actor.y - 0.35,
          actor.z - r,
          actor.x + r,
          actor.y + h,
          actor.z + r,
          frustum,
          2.2,
          18,
          2,
        );
        if (vis !== 'visible') {
          if (vis === 'occluded') occlusionCulled++;
          else frustumCulled++;
          continue;
        }
      } else {
        _sphere.center.set(actor.x, actor.y + 0.7, actor.z);
        _sphere.radius = 2.4 * actor.scale;
        if (!frustum.intersectsSphere(_sphere)) {
          frustumCulled++;
          continue;
        }
      }

      let slot = this.candidatePool[candCount];
      if (!slot) {
        slot = { actor, distSq };
        this.candidatePool.push(slot);
      } else {
        slot.actor = actor;
        slot.distSq = distSq;
      }
      this.candidates[candCount++] = slot;
    }
    this.candidates.length = candCount;

    if (candCount > maxVisibleRigs) {
      this.candidates.sort((a, b) => a.distSq - b.distSq);
      this.candidates.length = maxVisibleRigs;
    }

    this.keepIds.clear();
    this.missingSet.clear();
    let rendered = 0;
    let pendingMfsCount = 0;

    for (let i = 0; i < this.candidates.length; i++) {
      const { actor, distSq } = this.candidates[i];
      let binding = this.activeRigs.get(actor.id);
      if (!binding) {
        const rig = this.acquireRig(actor);
        if (!rig) {
          pendingMfsCount++;
          this.missingSet.add(actor.speciesId);
          continue;
        }
        binding = { speciesId: actor.speciesId, rig };
        this.activeRigs.set(actor.id, binding);
        this.rootGroup.add(rig.root);
      }
      this.keepIds.add(actor.id);
      const rig = binding.rig;
      const wantShadow =
        shadowDistSq > 0 &&
        rig.shadowEligible &&
        actor.tier === 'near' &&
        distSq <= shadowDistSq;
      if (rig.castsShadowActive !== wantShadow) {
        rig.castsShadowActive = wantShadow;
        rig.root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).castShadow = wantShadow;
          }
        });
      }
      rig.root.visible = true;
      updateFaunaRigAnimation(rig, actor, elapsed);
      rendered++;
    }

    for (const [id, binding] of this.activeRigs) {
      if (!this.keepIds.has(id)) {
        this.releaseRig(binding);
        this.activeRigs.delete(id);
      }
    }

    this.updateDebugOverlay(this.candidates);

    let pooledCount = 0;
    for (const pool of this.rigPool.values()) {
      pooledCount += pool.length;
    }

    this.stats.renderedRigs = rendered;
    this.stats.frustumCulledRigs = frustumCulled;
    this.stats.occlusionCulledRigs = occlusionCulled;
    this.stats.pooledRigs = pooledCount;
    this.stats.pendingMfsCount = pendingMfsCount;
    this.stats.missingMfsSpecies = Array.from(this.missingSet);
    if (visibility) {
      visibility.metrics.faunaFrustumCulled = frustumCulled;
      visibility.metrics.faunaOcclusionCulled = occlusionCulled;
      visibility.pruneDynamicGraceCache();
    }
  }

  public clear(): void {
    for (const binding of this.activeRigs.values()) {
      this.releaseRig(binding);
    }
    this.activeRigs.clear();
    this.candidates.length = 0;
    this.keepIds.clear();
  }

  public dispose(): void {
    this.clear();
    this.rigPool.clear();
    this.candidatePool.length = 0;
    if (this.debugLines) {
      this.debugLines.geometry.dispose();
      (this.debugLines.material as THREE.Material).dispose();
      this.rootGroup.remove(this.debugLines);
      this.debugLines = null;
    }
    this.cache.disposeAll();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
