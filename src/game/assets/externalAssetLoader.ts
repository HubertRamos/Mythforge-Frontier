import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ACTIVE_PLAYER_VISUAL_CONFIG } from '../character/playerVisualConfig';
import { getExternalAssetById, getExternalAssetByVisualId } from './assetRegistry';
import { ExternalAssetRecord, ParsedMfsAsset } from './assetTypes';
import { compileMfsToObject3D } from './mfsGeometryCompiler';
import { parseMfsText } from './mfsParser';

export type ExternalAssetRenderContext = 'native' | 'hand' | 'world_drop' | 'preview';
export type MfsAssetLoadStatus = 'idle' | 'loading' | 'loaded' | 'missing';

export function resolveScaleForContext(
  record: ExternalAssetRecord,
  context: ExternalAssetRenderContext,
): number {
  switch (context) {
    case 'hand':
      return record.scale.hand;
    case 'world_drop':
      return record.scale.worldDrop;
    case 'preview':
      return record.scale.preview;
    case 'native':
    default:
      return record.scale.native;
  }
}

export function cloneExternalAssetGroup(
  template: THREE.Group,
  record: ExternalAssetRecord,
  context: ExternalAssetRenderContext = 'native',
): THREE.Group {
  const clone = template.clone(true);
  clone.name = `ExternalAsset_${record.id}`;
  clone.userData.externalAssetId = record.id;
  clone.userData.visualId = record.visualId;
  clone.userData.renderContext = context;
  const s = resolveScaleForContext(record, context);
  clone.scale.setScalar(s);

  clone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m && 'envMapIntensity' in m) {
        const std = m as THREE.MeshStandardMaterial;
        std.envMapIntensity = Math.min(0.55, std.envMapIntensity || 0.5);
      }
    }
  });
  return clone;
}

export function disposeExternalAssetInstance(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry) geos.add(mesh.geometry);
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((m) => m && mats.add(m));
    } else if (mesh.material) {
      mats.add(mesh.material);
    }
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

/**
 * Centralized runtime loader & template cache for external 3D models.
 * Loads optimized GLB runtime files via GLTFLoader, transparently falls back
 * to compiling preserved .mfs source files, and caches parsed MFS v1.4.0
 * articulated character documents for the playable hero rig.
 */
class ExternalAssetLoader {
  private readonly templatePromises = new Map<string, Promise<THREE.Group | null>>();
  private readonly templateSyncCache = new Map<string, THREE.Group>();
  private readonly parsedMfsPromises = new Map<string, Promise<ParsedMfsAsset | null>>();
  private readonly parsedMfsSyncCache = new Map<string, ParsedMfsAsset>();
  private readonly parsedMfsStatus = new Map<string, MfsAssetLoadStatus>();
  private gltfLoader: GLTFLoader | null = null;

  private getGltfLoader(): GLTFLoader {
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
    }
    return this.gltfLoader;
  }

  public resolveRecord(idOrVisualId: string): ExternalAssetRecord | null {
    return getExternalAssetById(idOrVisualId) ?? getExternalAssetByVisualId(idOrVisualId);
  }

  public getCachedTemplateSync(idOrVisualId: string): THREE.Group | null {
    const record = this.resolveRecord(idOrVisualId);
    if (!record) return null;
    return this.templateSyncCache.get(record.id) ?? null;
  }

  public registerTemplate(idOrVisualId: string, template: THREE.Group): void {
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    this.templateSyncCache.set(key, template);
    this.templatePromises.set(key, Promise.resolve(template));
  }

  public getCachedParsedMfsSync(idOrVisualId: string): ParsedMfsAsset | null {
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    return this.parsedMfsSyncCache.get(key) ?? null;
  }

  public registerParsedMfs(idOrVisualId: string, parsed: ParsedMfsAsset): void {
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    this.parsedMfsSyncCache.set(key, parsed);
    this.parsedMfsPromises.set(key, Promise.resolve(parsed));
    this.parsedMfsStatus.set(key, 'loaded');
  }

  public getParsedMfsStatus(idOrVisualId: string): MfsAssetLoadStatus {
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    if (this.parsedMfsSyncCache.has(key)) return 'loaded';
    return this.parsedMfsStatus.get(key) ?? 'idle';
  }

  public clearParsedMfsCache(idOrVisualId?: string): void {
    if (!idOrVisualId) {
      this.parsedMfsSyncCache.clear();
      this.parsedMfsPromises.clear();
      this.parsedMfsStatus.clear();
      return;
    }
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    this.parsedMfsSyncCache.delete(key);
    this.parsedMfsPromises.delete(key);
    this.parsedMfsStatus.delete(key);
  }

  public async loadParsedMfs(
    idOrVisualId: string,
    explicitPath?: string,
  ): Promise<ParsedMfsAsset | null> {
    const record = this.resolveRecord(idOrVisualId);
    const key = record ? record.id : idOrVisualId;
    const cached = this.parsedMfsSyncCache.get(key);
    if (cached) {
      this.parsedMfsStatus.set(key, 'loaded');
      return cached;
    }

    const existingPromise = this.parsedMfsPromises.get(key);
    if (existingPromise) return existingPromise;

    const url = explicitPath ?? record?.originalPath;
    if (!url || typeof fetch !== 'function') {
      return null;
    }

    this.parsedMfsStatus.set(key, 'loading');
    const promise = fetch(url, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) return null;
        return res.text();
      })
      .then((text) => {
        if (!text) {
          this.parsedMfsStatus.set(key, 'missing');
          this.parsedMfsPromises.delete(key);
          return null;
        }
        const parsed = parseMfsText(text);
        this.parsedMfsSyncCache.set(key, parsed);
        this.parsedMfsStatus.set(key, 'loaded');
        return parsed;
      })
      .catch(() => {
        this.parsedMfsStatus.set(key, 'missing');
        this.parsedMfsPromises.delete(key);
        return null;
      });

    this.parsedMfsPromises.set(key, promise);
    return promise;
  }

  public preloadPlayerCharacter(): Promise<ParsedMfsAsset | null> {
    if (ACTIVE_PLAYER_VISUAL_CONFIG.loaderKind !== 'mfs_character') {
      return Promise.resolve(null);
    }
    return this.loadParsedMfs(
      ACTIVE_PLAYER_VISUAL_CONFIG.assetId,
      ACTIVE_PLAYER_VISUAL_CONFIG.modelPath,
    );
  }

  public preloadCreatures(): Promise<void> {
    const creatureIds = [
      'creature_meadow_stag',
      'creature_wild_boar',
      'creature_meadow_hare',
      'creature_timber_wolf',
      'creature_brown_bear',
      'creature_highland_eagle',
      'creature_highland_aurochs',
      'creature_dune_stalker',
      'creature_marsh_toad',
      'creature_ember_golem',
      'creature_river_trout',
      'creature_coral_reef_fish',
      'creature_reef_shark',
      'creature_abyssal_leviathan_ray',
      'creature_forest_songbird',
      'creature_coastal_gull',
      'creature_aether_wyvern',
    ];
    return Promise.all(creatureIds.map((id) => this.loadParsedMfs(id))).then(() => undefined);
  }

  public async loadTemplate(idOrVisualId: string): Promise<THREE.Group | null> {
    const record = this.resolveRecord(idOrVisualId);
    if (!record) return null;

    const cachedSync = this.templateSyncCache.get(record.id);
    if (cachedSync) return cachedSync;

    const existingPromise = this.templatePromises.get(record.id);
    if (existingPromise) return existingPromise;

    const loadPromise = this.fetchAndBuildTemplate(record).then((group) => {
      if (group) {
        this.templateSyncCache.set(record.id, group);
      }
      return group;
    });
    this.templatePromises.set(record.id, loadPromise);
    return loadPromise;
  }

  public async instantiate(
    idOrVisualId: string,
    context: ExternalAssetRenderContext = 'native',
  ): Promise<THREE.Group | null> {
    const record = this.resolveRecord(idOrVisualId);
    if (!record) return null;
    const template = await this.loadTemplate(record.id);
    if (!template) return null;
    return cloneExternalAssetGroup(template, record, context);
  }

  public instantiateSync(
    idOrVisualId: string,
    context: ExternalAssetRenderContext = 'native',
  ): THREE.Group | null {
    const record = this.resolveRecord(idOrVisualId);
    if (!record) return null;
    const template = this.templateSyncCache.get(record.id);
    if (!template) {
      // Trigger background preload if not yet cached
      void this.loadTemplate(record.id);
      return null;
    }
    return cloneExternalAssetGroup(template, record, context);
  }

  public preloadAll(): Promise<void> {
    return Promise.all([
      this.loadTemplate('healing_potion_test'),
      this.preloadPlayerCharacter(),
      this.preloadCreatures(),
    ]).then(() => undefined);
  }

  private async fetchAndBuildTemplate(record: ExternalAssetRecord): Promise<THREE.Group | null> {
    if (typeof fetch !== 'function') {
      return null;
    }

    // 1. Prefer optimized GLB runtime file when convertedFormat is GLB
    if (record.convertedFormat === 'GLB') {
      try {
        const res = await fetch(record.convertedPath);
        if (res.ok) {
          const buffer = await res.arrayBuffer();
          const gltf = await this.getGltfLoader().parseAsync(buffer, '');
          if (gltf?.scene) {
            // Preserve renderOrder for translucent shell over inner liquid
            gltf.scene.traverse((obj) => {
              const mesh = obj as THREE.Mesh;
              if (!mesh.isMesh) return;
              const mat = mesh.material as THREE.MeshStandardMaterial;
              if (mat && mat.transparent) {
                mat.depthWrite = true;
                mat.envMapIntensity = Math.min(0.52, mat.envMapIntensity || 0.5);
                if (mesh.name.endsWith('_1')) {
                  mesh.renderOrder = 1;
                } else if (mesh.name.endsWith('_2')) {
                  mesh.renderOrder = 2;
                }
              }
            });
            return gltf.scene;
          }
        }
      } catch {
        // Fall back cleanly to .mfs source runtime compilation
      }
    }

    // 2. Fallback: fetch original .mfs and compile on the fly
    try {
      const res = await fetch(record.originalPath, { cache: 'no-store' });
      if (!res.ok) return null;
      const text = await res.text();
      const parsed = parseMfsText(text);
      this.parsedMfsSyncCache.set(record.id, parsed);
      const compiled = compileMfsToObject3D(parsed);
      return compiled.group;
    } catch {
      return null;
    }
  }
}

export const externalAssetLoader = new ExternalAssetLoader();
