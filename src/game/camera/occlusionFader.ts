import * as THREE from 'three';

export interface OcclusionFaderConfig {
  /** Target opacity multiplier (0..1) while an object obstructs camera line-of-sight */
  fadedOpacity: number;
  /** Exponential damping rate when fading out obstructing objects */
  fadeOutSpeed: number;
  /** Exponential damping rate when restoring unobscured objects */
  restoreSpeed: number;
  /** Visibility cutoff when falling back to temporary hiding for non-transparent materials */
  hideFallbackThreshold: number;
}

export const DEFAULT_OCCLUSION_FADER_CONFIG: OcclusionFaderConfig = {
  fadedOpacity: 0.18,
  fadeOutSpeed: 13.5,
  restoreSpeed: 7.5,
  hideFallbackThreshold: 0.42,
};

interface MaterialBackup {
  original: THREE.Material;
  fadeClone: THREE.Material | null;
  originalOpacity: number;
  supportsOpacity: boolean;
}

interface MeshFadeRecord {
  mesh: THREE.Mesh;
  originalMaterialProp: THREE.Material | THREE.Material[];
  originalVisible: boolean;
  isMulti: boolean;
  entries: MaterialBackup[];
  fadeMaterialProp: THREE.Material | THREE.Material[] | null;
  usingFadeMaterial: boolean;
}

interface OccluderUnitState {
  root: THREE.Object3D;
  alpha: number;
  targetAlpha: number;
  records: MeshFadeRecord[];
}

function createMaterialBackup(mat: THREE.Material): MaterialBackup {
  const rec = mat as THREE.Material & { opacity?: number };
  const supportsOpacity =
    typeof rec.opacity === 'number' &&
    !(mat instanceof THREE.ShaderMaterial && mat.uniforms?.opacity === undefined) &&
    mat.userData?.cameraNoFadeOpacity !== true;
  return {
    original: mat,
    fadeClone: null,
    originalOpacity: supportsOpacity ? rec.opacity! : 1,
    supportsOpacity,
  };
}

function getOrCloneFadeMaterial(backup: MaterialBackup): THREE.Material {
  if (backup.fadeClone) return backup.fadeClone;
  const clone = backup.original.clone();
  if (backup.original.onBeforeCompile) {
    clone.onBeforeCompile = backup.original.onBeforeCompile;
  }
  if (backup.original.customProgramCacheKey) {
    const origKeyFn = backup.original.customProgramCacheKey;
    clone.customProgramCacheKey = () => `${origKeyFn.call(backup.original)}_fade`;
  }
  clone.userData = { ...backup.original.userData, isCameraFadeClone: true };
  backup.fadeClone = clone;
  return clone;
}

/**
 * Resolves the logical occluder unit root for any hit mesh so fading a single
 * column, wall, roof, or boulder never accidentally turns unrelated geometry transparent.
 */
export function findOccluderUnitRoot(obj: THREE.Object3D | null): THREE.Object3D | null {
  let curr: THREE.Object3D | null = obj;
  let topNonScene: THREE.Object3D | null = null;

  while (curr) {
    if (curr.userData?.cameraIgnore === true || curr.userData?.cameraNoFade === true) {
      return null;
    }
    if (curr.userData?.cameraFadeUnit === true || typeof curr.userData?.buildingId === 'string') {
      return curr;
    }
    if (curr.parent && curr.parent.type === 'Scene') {
      topNonScene = curr;
      break;
    }
    curr = curr.parent;
  }

  return topNonScene ?? obj;
}

/**
 * Checks whether an object or any of its ancestors is marked as ignored for camera sensing.
 */
export function isCameraIgnoredObject(obj: THREE.Object3D | null): boolean {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (curr.userData?.cameraIgnore === true) return true;
    curr = curr.parent;
  }
  return false;
}

/**
 * Manages smooth, non-destructive progressive transparency and automatic restoration
 * for any 3D meshes obstructing the camera-to-player line of sight.
 * - Zero per-frame material allocations (clones once on first occlusion and reuses)
 * - Supports multi-material meshes and InstancedMeshes
 * - Cleanly restores exact original Material references and visibility on exit
 * - Provides temporary hide fallback for shaders/materials that cannot alpha-fade
 */
export class OcclusionFader {
  public readonly config: OcclusionFaderConfig;
  private readonly tracked = new Map<THREE.Object3D, OccluderUnitState>();
  private readonly activeThisFrame = new Map<THREE.Object3D, number>();

  constructor(config: OcclusionFaderConfig = DEFAULT_OCCLUSION_FADER_CONFIG) {
    this.config = { ...config };
  }

  /**
   * Clears frame marks before collecting current-frame obstructions.
   */
  public beginFrame(): void {
    this.activeThisFrame.clear();
  }

  /**
   * Marks an occluder unit (resolved from a hit Object3D) as obstructing this frame.
   * Lower `targetAlpha` wins if hit by multiple rays.
   */
  public markOccluding(hitObject: THREE.Object3D, targetAlpha = this.config.fadedOpacity): void {
    const unitRoot = findOccluderUnitRoot(hitObject);
    if (!unitRoot) return;

    const existing = this.activeThisFrame.get(unitRoot);
    if (existing === undefined || targetAlpha < existing) {
      this.activeThisFrame.set(unitRoot, Math.max(0.05, Math.min(1, targetAlpha)));
    }
  }

  /**
   * Advances all tracked units smoothly and restores/prunes unoccluded or removed objects.
   */
  public step(dt: number): void {
    // 1. Ensure every currently obstructing unit is registered
    for (const [unitRoot, targetAlpha] of this.activeThisFrame) {
      let state = this.tracked.get(unitRoot);
      if (!state) {
        state = this.createUnitState(unitRoot);
        this.tracked.set(unitRoot, state);
      }
      state.targetAlpha = targetAlpha;
    }

    // 2. Step all tracked units (target = 1.0 if no longer obstructing this frame)
    for (const [unitRoot, state] of this.tracked) {
      // Prune detached scene objects
      if (!this.isAttachedToScene(unitRoot)) {
        this.restoreUnit(state);
        this.disposeUnitClones(state);
        this.tracked.delete(unitRoot);
        continue;
      }

      if (!this.activeThisFrame.has(unitRoot)) {
        state.targetAlpha = 1;
      }

      const speed =
        state.targetAlpha < state.alpha ? this.config.fadeOutSpeed : this.config.restoreSpeed;
      const factor = 1 - Math.exp(-speed * dt);
      state.alpha += (state.targetAlpha - state.alpha) * factor;

      if (state.targetAlpha >= 1 && state.alpha >= 0.992) {
        state.alpha = 1;
        this.restoreUnit(state);
        // Keep tracked entry only while faded; if restored, clean up clones unless wanted
        // Keeping clones cached avoids re-cloning if player walks right back behind the same wall!
        delete unitRoot.userData._cameraOccludedAlpha;
      } else {
        this.applyUnitAlpha(state, state.alpha);
        unitRoot.userData._cameraOccludedAlpha = state.alpha;
      }
    }
  }

  /**
   * Immediately restores all original materials and visibility across all tracked units.
   */
  public restoreAll(): void {
    for (const [unitRoot, state] of this.tracked) {
      state.alpha = 1;
      state.targetAlpha = 1;
      this.restoreUnit(state);
      delete unitRoot.userData._cameraOccludedAlpha;
    }
    this.activeThisFrame.clear();
  }

  /**
   * Restores all original materials and disposes all cloned fade materials.
   */
  public dispose(): void {
    for (const [unitRoot, state] of this.tracked) {
      this.restoreUnit(state);
      this.disposeUnitClones(state);
      delete unitRoot.userData._cameraOccludedAlpha;
    }
    this.tracked.clear();
    this.activeThisFrame.clear();
  }

  public getUnitAlpha(unitRoot: THREE.Object3D): number {
    return this.tracked.get(unitRoot)?.alpha ?? 1;
  }

  public getActiveFadedCount(): number {
    let count = 0;
    for (const state of this.tracked.values()) {
      if (state.alpha < 0.99) count++;
    }
    return count;
  }

  private isAttachedToScene(obj: THREE.Object3D): boolean {
    let curr: THREE.Object3D | null = obj;
    while (curr.parent) {
      curr = curr.parent;
    }
    return curr.type === 'Scene';
  }

  private createUnitState(root: THREE.Object3D): OccluderUnitState {
    const records: MeshFadeRecord[] = [];
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (child.userData?.cameraIgnore === true || child.userData?.cameraNoFade === true) {
        return;
      }
      const matProp = mesh.material;
      if (!matProp) return;

      const isMulti = Array.isArray(matProp);
      const mats = isMulti ? matProp : [matProp];
      const entries = mats.map(createMaterialBackup);

      records.push({
        mesh,
        originalMaterialProp: matProp,
        originalVisible: mesh.visible,
        isMulti,
        entries,
        fadeMaterialProp: null,
        usingFadeMaterial: false,
      });
    });

    return {
      root,
      alpha: 1,
      targetAlpha: 1,
      records,
    };
  }

  private applyUnitAlpha(state: OccluderUnitState, alpha: number): void {
    for (const rec of state.records) {
      if (!rec.usingFadeMaterial) {
        if (!rec.fadeMaterialProp) {
          rec.fadeMaterialProp = rec.isMulti
            ? rec.entries.map(getOrCloneFadeMaterial)
            : getOrCloneFadeMaterial(rec.entries[0]);
        }
        rec.mesh.material = rec.fadeMaterialProp;
        rec.usingFadeMaterial = true;
      }

      let allSupportOpacity = true;
      for (const entry of rec.entries) {
        if (!entry.supportsOpacity || !entry.fadeClone) {
          allSupportOpacity = false;
          continue;
        }
        const clone = entry.fadeClone as THREE.Material & {
          opacity: number;
          transparent: boolean;
          depthWrite: boolean;
        };
        clone.transparent = true;
        clone.opacity = entry.originalOpacity * alpha;
        clone.depthWrite = alpha > 0.72 ? entry.original.depthWrite : false;
      }

      if (!allSupportOpacity) {
        rec.mesh.visible = rec.originalVisible && alpha > this.config.hideFallbackThreshold;
      } else {
        rec.mesh.visible = rec.originalVisible;
      }
    }
  }

  private restoreUnit(state: OccluderUnitState): void {
    for (const rec of state.records) {
      if (rec.usingFadeMaterial) {
        rec.mesh.material = rec.originalMaterialProp;
        rec.usingFadeMaterial = false;
      }
      rec.mesh.visible = rec.originalVisible;
    }
  }

  private disposeUnitClones(state: OccluderUnitState): void {
    for (const rec of state.records) {
      for (const entry of rec.entries) {
        entry.fadeClone?.dispose();
        entry.fadeClone = null;
      }
      rec.fadeMaterialProp = null;
    }
  }
}
