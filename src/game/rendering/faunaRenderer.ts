import * as THREE from 'three';
import { FaunaManager } from '../fauna/faunaAI';
import { FAUNA_CATALOG, FaunaSpeciesId } from '../fauna/faunaCatalog';
import { FaunaActor } from '../fauna/faunaPopulation';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';
import {
  buildFaunaRig,
  createFaunaResourceCache,
  FaunaRig,
  updateFaunaRigAnimation,
} from './faunaModels';

const _sphere = new THREE.Sphere(new THREE.Vector3(), 2.5);

export interface FaunaRenderStats {
  renderedRigs: number;
  frustumCulledRigs: number;
  occlusionCulledRigs?: number;
  pooledRigs?: number;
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
 * Renders active `near` and `mid` fauna actors using shared geometry/material composite rigs,
 * per-species rig pooling (zero rig rebuilds during movement/culling), distance prioritization,
 * and frustum culling.
 */
export class FaunaRenderer {
  private readonly rootGroup = new THREE.Group();
  private readonly cache = createFaunaResourceCache();
  private readonly activeRigs = new Map<string, ActiveFaunaBinding>();
  private readonly rigPool = new Map<FaunaSpeciesId, FaunaRig[]>();
  private readonly candidates: CandidateSlot[] = [];
  private readonly candidatePool: CandidateSlot[] = [];
  private readonly keepIds = new Set<string>();
  private onRigCreated: ((root: THREE.Object3D) => void) | null = null;

  public stats: FaunaRenderStats = {
    renderedRigs: 0,
    frustumCulledRigs: 0,
    occlusionCulledRigs: 0,
    pooledRigs: 0,
  };

  constructor(scene: THREE.Scene) {
    this.rootGroup.name = 'FaunaRoot';
    this.rootGroup.userData.cameraFadeIgnore = true;
    this.rootGroup.userData.cameraNoFade = true;
    scene.add(this.rootGroup);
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

  private acquireRig(actor: FaunaActor): FaunaRig {
    const pool = this.rigPool.get(actor.speciesId);
    let rig = pool && pool.length > 0 ? pool.pop()! : undefined;
    if (!rig) {
      rig = buildFaunaRig(actor.speciesId, this.cache, actor.scale);
      if (this.onRigCreated) {
        this.onRigCreated(rig.root);
      }
    } else {
      rig.baseScale = actor.scale;
      rig.root.scale.setScalar(actor.scale);
      rig.root.rotation.set(0, 0, 0);
      rig.bodyPivot.position.y = rig.baseBodyY;
      rig.bodyPivot.rotation.set(0, 0, 0);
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
    let rendered = 0;
    for (let i = 0; i < this.candidates.length; i++) {
      const { actor, distSq } = this.candidates[i];
      this.keepIds.add(actor.id);
      let binding = this.activeRigs.get(actor.id);
      if (!binding) {
        const rig = this.acquireRig(actor);
        binding = { speciesId: actor.speciesId, rig };
        this.activeRigs.set(actor.id, binding);
        this.rootGroup.add(rig.root);
      }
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

    let pooledCount = 0;
    for (const pool of this.rigPool.values()) {
      pooledCount += pool.length;
    }

    this.stats.renderedRigs = rendered;
    this.stats.frustumCulledRigs = frustumCulled;
    this.stats.occlusionCulledRigs = occlusionCulled;
    this.stats.pooledRigs = pooledCount;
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
    this.cache.disposeAll();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
