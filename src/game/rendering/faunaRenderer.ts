import * as THREE from 'three';
import { FaunaManager } from '../fauna/faunaAI';
import { FaunaActor } from '../fauna/faunaPopulation';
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
}

/**
 * Renders active `near` and `mid` fauna actors using shared geometry/material composite rigs,
 * distance prioritization, and frustum culling.
 */
export class FaunaRenderer {
  private readonly rootGroup = new THREE.Group();
  private readonly cache = createFaunaResourceCache();
  private readonly activeRigs = new Map<string, FaunaRig>();
  private readonly candidates: { actor: FaunaActor; distSq: number }[] = [];
  private readonly keepIds = new Set<string>();
  private onRigCreated: ((root: THREE.Object3D) => void) | null = null;

  public stats: FaunaRenderStats = {
    renderedRigs: 0,
    frustumCulledRigs: 0,
  };

  constructor(scene: THREE.Scene) {
    this.rootGroup.name = 'FaunaRoot';
    this.rootGroup.userData.cameraFadeIgnore = true;
    this.rootGroup.userData.cameraNoFade = true;
    scene.add(this.rootGroup);
  }

  public setOnRigCreated(cb: (root: THREE.Object3D) => void): void {
    this.onRigCreated = cb;
    for (const rig of this.activeRigs.values()) {
      cb(rig.root);
    }
  }

  public update(
    manager: FaunaManager,
    camPos: THREE.Vector3,
    frustum: THREE.Frustum,
    elapsed: number,
    isSoftwareGl: boolean,
    shadowMaxRadius = isSoftwareGl ? 0 : 62,
  ): void {
    const maxVisibleRigs = isSoftwareGl ? 34 : 72;
    const maxRenderDistSq = 158 * 158;
    const shadowDistSq = shadowMaxRadius > 0 ? shadowMaxRadius * shadowMaxRadius : 0;

    this.candidates.length = 0;
    for (const actor of manager.getAllActors()) {
      if (actor.tier === 'far') continue;
      const dx = actor.x - camPos.x;
      const dy = actor.y - camPos.y;
      const dz = actor.z - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxRenderDistSq) continue;

      _sphere.center.set(actor.x, actor.y + 0.7, actor.z);
      _sphere.radius = 2.4 * actor.scale;
      if (!frustum.intersectsSphere(_sphere)) continue;

      this.candidates.push({ actor, distSq });
    }

    if (this.candidates.length > maxVisibleRigs) {
      this.candidates.sort((a, b) => a.distSq - b.distSq);
      this.candidates.length = maxVisibleRigs;
    }

    this.keepIds.clear();
    let rendered = 0;
    for (let i = 0; i < this.candidates.length; i++) {
      const { actor, distSq } = this.candidates[i];
      this.keepIds.add(actor.id);
      let rig = this.activeRigs.get(actor.id);
      if (!rig) {
        rig = buildFaunaRig(actor.speciesId, this.cache, actor.scale);
        this.activeRigs.set(actor.id, rig);
        this.rootGroup.add(rig.root);
        if (this.onRigCreated) {
          this.onRigCreated(rig.root);
        }
      }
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

    for (const [id, rig] of this.activeRigs) {
      if (!this.keepIds.has(id)) {
        this.rootGroup.remove(rig.root);
        this.activeRigs.delete(id);
      }
    }

    const totalEligible = manager.stats.nearCount + manager.stats.midCount;
    this.stats = {
      renderedRigs: rendered,
      frustumCulledRigs: Math.max(0, totalEligible - rendered),
    };
  }

  public clear(): void {
    for (const rig of this.activeRigs.values()) {
      this.rootGroup.remove(rig.root);
    }
    this.activeRigs.clear();
    this.candidates.length = 0;
    this.keepIds.clear();
  }

  public dispose(): void {
    this.clear();
    this.cache.disposeAll();
    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
