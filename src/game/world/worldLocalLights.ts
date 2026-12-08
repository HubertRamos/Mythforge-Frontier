import * as THREE from 'three';
import { SEA_LEVEL } from './worldConfig';
import { collectSubterraneanCrystalAnchors } from './subterraneanGenerator';
import { WorldGeographicModel } from './worldData';

export const MAX_GPU_LOCAL_LIGHTS = 6;
const MAX_GLOW_HALOS = 48;

export interface LocalLightAnchor {
  id: string;
  x: number;
  y: number;
  z: number;
  colorHex: number;
  intensity: number;
  distance: number;
}

interface TransientLight extends LocalLightAnchor {
  age: number;
  maxAge: number;
}

interface ActiveLightCandidate {
  x: number;
  y: number;
  z: number;
  colorHex: number;
  intensity: number;
  distance: number;
  haloRadius: number;
  phase: number;
  score: number;
}

function hash2D(ix: number, iz: number, seed = 41): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function createHaloTexture(): THREE.DataTexture {
  const res = 64;
  const data = new Uint8Array(res * res * 4);
  for (let y = 0; y < res; y++) {
    const ny = (y / (res - 1)) * 2 - 1;
    for (let x = 0; x < res; x++) {
      const nx = (x / (res - 1)) * 2 - 1;
      const r = Math.min(1, Math.hypot(nx, ny));
      const core = Math.exp(-r * r * 6.5);
      const aura = Math.pow(Math.max(0, 1 - r), 2.4) * 0.45;
      const val = Math.min(1, core + aura);
      const idx = (y * res + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(val * 255);
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled hardware PointLight manager (<= 6 GPU PointLights) paired with an InstancedMesh
 * additive radial glow halo batch (<= 48 emitters) for crystals, volcanic vents, nocturnal
 * bioluminescent flora, player lanterns/structures, and combat/spell light bursts.
 */
export class WorldLocalLightManager {
  private readonly world: WorldGeographicModel;
  private readonly gpuLights: THREE.PointLight[] = [];
  private readonly anchors = new Map<string, LocalLightAnchor>();
  private readonly transients: TransientLight[] = [];
  private readonly worldPocketCache: ActiveLightCandidate[] = [];
  private readonly rankedPool: ActiveLightCandidate[] = [];

  private readonly haloTexture: THREE.DataTexture;
  private readonly haloGeometry: THREE.PlaneGeometry;
  private readonly haloMaterial: THREE.MeshBasicMaterial;
  private readonly haloMesh: THREE.InstancedMesh;

  private readonly _dummy = new THREE.Object3D();
  private readonly _tmpColor = new THREE.Color();
  private heroEmitter: {
    active: boolean;
    x: number;
    y: number;
    z: number;
    colorHex: number;
    intensity: number;
    distance: number;
  } = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    colorHex: 0x38d8f8,
    intensity: 0.9,
    distance: 11,
  };

  private lastScanX = Number.NaN;
  private lastScanY = Number.NaN;
  private lastScanZ = Number.NaN;
  private lastScanDaylight = Number.NaN;
  private scanTimer = 0;

  public activeGpuLightCount = 0;
  public activeHaloCount = 0;

  constructor(world: WorldGeographicModel, scene: THREE.Scene) {
    this.world = world;

    for (let i = 0; i < MAX_GPU_LOCAL_LIGHTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 16, 2);
      light.castShadow = false;
      light.visible = false;
      light.name = `PooledLocalLight_${i}`;
      scene.add(light);
      this.gpuLights.push(light);
    }

    this.haloTexture = createHaloTexture();
    this.haloGeometry = new THREE.PlaneGeometry(1, 1);
    this.haloMaterial = new THREE.MeshBasicMaterial({
      map: this.haloTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.65,
      fog: false,
    });
    this.haloMesh = new THREE.InstancedMesh(this.haloGeometry, this.haloMaterial, MAX_GLOW_HALOS);
    this.haloMesh.name = 'WorldLocalLightHalos';
    this.haloMesh.frustumCulled = false;
    this.haloMesh.renderOrder = 6;
    this.haloMesh.count = 0;
    this.haloMesh.userData.cameraIgnore = true;
    this.haloMesh.userData.cameraEnvIgnore = true;
    scene.add(this.haloMesh);
  }

  public registerAnchorLight(anchor: LocalLightAnchor): void {
    this.anchors.set(anchor.id, { ...anchor });
  }

  public removeAnchorLight(id: string): void {
    this.anchors.delete(id);
  }

  public emitTransientLight(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    intensity: number,
    distance: number,
    durationSec: number,
  ): void {
    if (this.transients.length >= 24) {
      this.transients.shift();
    }
    this.transients.push({
      id: `transient_${performance.now()}`,
      x,
      y,
      z,
      colorHex,
      intensity,
      distance,
      age: 0,
      maxAge: Math.max(0.08, durationSec),
    });
  }

  public setHeroEmitter(
    active: boolean,
    x = 0,
    y = 0,
    z = 0,
    colorHex = 0x38d8f8,
    intensity = 0.85,
    distance = 11,
  ): void {
    this.heroEmitter.active = active;
    this.heroEmitter.x = x;
    this.heroEmitter.y = y;
    this.heroEmitter.z = z;
    this.heroEmitter.colorHex = colorHex;
    this.heroEmitter.intensity = intensity;
    this.heroEmitter.distance = distance;
  }

  public clearDynamic(): void {
    this.anchors.clear();
    this.transients.length = 0;
    this.lastScanX = Number.NaN;
    this.lastScanY = Number.NaN;
    this.lastScanZ = Number.NaN;
  }

  public update(
    dt: number,
    elapsed: number,
    focusX: number,
    focusY: number,
    focusZ: number,
    camera: THREE.Camera,
    cameraAltitudeAboveTerrain: number,
    daylightFactor: number,
    maxGpuLights = MAX_GPU_LOCAL_LIGHTS,
  ): void {
    // Advance & prune transients
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const tr = this.transients[i];
      tr.age += dt;
      if (tr.age >= tr.maxAge) {
        this.transients.splice(i, 1);
      }
    }

    const gpuCap = Math.max(0, Math.min(MAX_GPU_LOCAL_LIGHTS, maxGpuLights));
    if (cameraAltitudeAboveTerrain > 260) {
      for (let i = 0; i < this.gpuLights.length; i++) {
        this.gpuLights[i].visible = false;
        this.gpuLights[i].intensity = 0;
      }
      this.haloMesh.visible = false;
      this.haloMesh.count = 0;
      this.activeGpuLightCount = 0;
      this.activeHaloCount = 0;
      return;
    }

    this.scanTimer -= dt;
    const moved = Number.isFinite(this.lastScanX)
      ? Math.hypot(focusX - this.lastScanX, focusZ - this.lastScanZ)
      : Infinity;
    const movedY = Number.isFinite(this.lastScanY)
      ? Math.abs(focusY - this.lastScanY)
      : Infinity;
    const dayShift = Number.isFinite(this.lastScanDaylight)
      ? Math.abs(daylightFactor - this.lastScanDaylight)
      : 1;

    if (moved > 11 || movedY > 8 || dayShift > 0.14 || this.scanTimer <= 0) {
      this.scanWorldEmitters(focusX, focusY, focusZ, daylightFactor);
      this.lastScanX = focusX;
      this.lastScanY = focusY;
      this.lastScanZ = focusZ;
      this.lastScanDaylight = daylightFactor;
      this.scanTimer = 0.55;
    }

    // Gather & rank all candidates
    this.rankedPool.length = 0;
    const nightBoost = 1 + (1 - daylightFactor) * 0.55;

    const pushCandidate = (
      x: number,
      y: number,
      z: number,
      colorHex: number,
      intensity: number,
      distance: number,
      haloRadius: number,
      phase: number,
      priorityBoost = 1,
    ) => {
      const dx = x - focusX;
      const dy = y - focusY;
      const dz = z - focusZ;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > 95 * 95) return;
      const score = (intensity * priorityBoost) / (dSq + 10);
      this.rankedPool.push({
        x,
        y,
        z,
        colorHex,
        intensity,
        distance,
        haloRadius,
        phase,
        score,
      });
    };

    if (this.heroEmitter.active) {
      pushCandidate(
        this.heroEmitter.x,
        this.heroEmitter.y,
        this.heroEmitter.z,
        this.heroEmitter.colorHex,
        this.heroEmitter.intensity * nightBoost,
        this.heroEmitter.distance,
        1.1,
        0.5,
        1.6,
      );
    }

    for (const anchor of this.anchors.values()) {
      pushCandidate(
        anchor.x,
        anchor.y,
        anchor.z,
        anchor.colorHex,
        anchor.intensity * nightBoost,
        anchor.distance,
        1.7,
        (anchor.x + anchor.z) * 0.3,
        1.45,
      );
    }

    for (let i = 0; i < this.transients.length; i++) {
      const tr = this.transients[i];
      const lifeRatio = Math.max(0, 1 - tr.age / tr.maxAge);
      pushCandidate(
        tr.x,
        tr.y,
        tr.z,
        tr.colorHex,
        tr.intensity * lifeRatio,
        tr.distance,
        1.8 + (1 - lifeRatio) * 1.4,
        i * 1.1,
        2.2,
      );
    }

    for (let i = 0; i < this.worldPocketCache.length; i++) {
      const wp = this.worldPocketCache[i];
      pushCandidate(
        wp.x,
        wp.y,
        wp.z,
        wp.colorHex,
        wp.intensity,
        wp.distance,
        wp.haloRadius,
        wp.phase,
        1.0,
      );
    }

    this.rankedPool.sort((a, b) => b.score - a.score);

    // Assign top <= gpuCap candidates to hardware PointLights
    const activeGpus = Math.min(gpuCap, this.rankedPool.length);
    for (let i = 0; i < this.gpuLights.length; i++) {
      const light = this.gpuLights[i];
      if (i < activeGpus) {
        const c = this.rankedPool[i];
        const flicker = 0.9 + 0.1 * Math.sin(elapsed * 3.1 + c.phase);
        light.visible = true;
        light.position.set(c.x, c.y, c.z);
        light.color.setHex(c.colorHex);
        light.intensity = c.intensity * flicker;
        light.distance = c.distance;
      } else {
        light.visible = false;
        light.intensity = 0;
      }
    }
    this.activeGpuLightCount = activeGpus;

    // Render pooled additive glow halos billboarded toward camera
    const haloCount = Math.min(MAX_GLOW_HALOS, this.rankedPool.length);
    this.haloMesh.visible = haloCount > 0;
    for (let i = 0; i < haloCount; i++) {
      const c = this.rankedPool[i];
      const pulse = 0.88 + 0.12 * Math.sin(elapsed * 2.6 + c.phase);
      this._dummy.position.set(c.x, c.y, c.z);
      this._dummy.quaternion.copy(camera.quaternion);
      this._dummy.scale.setScalar(c.haloRadius * pulse);
      this._dummy.updateMatrix();
      this.haloMesh.setMatrixAt(i, this._dummy.matrix);
      this._tmpColor.setHex(c.colorHex).multiplyScalar(Math.min(1.0, 0.35 + c.intensity * 0.2));
      this.haloMesh.setColorAt(i, this._tmpColor);
    }
    this.haloMesh.count = haloCount;
    this.activeHaloCount = haloCount;
    if (haloCount > 0) {
      this.haloMesh.instanceMatrix.needsUpdate = true;
      if (this.haloMesh.instanceColor) {
        this.haloMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private scanWorldEmitters(
    focusX: number,
    focusY: number,
    focusZ: number,
    daylightFactor: number,
  ): void {
    this.worldPocketCache.length = 0;
    const centerSurfY = this.world.getElevationAt(focusX, focusZ);

    if (focusY >= centerSurfY - 16) {
      const step = 18;
      const baseIx = Math.round(focusX / step);
      const baseIz = Math.round(focusZ / step);
      const rad = 4; // +/- 72m

      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dz * dz > rad * rad) continue;
          const ix = baseIx + dx;
          const iz = baseIz + dz;
          const gate = hash2D(ix, iz, 809);
          if (gate < 0.72) continue;

          const wx = ix * step + (hash2D(ix, iz, 823) - 0.5) * 10;
          const wz = iz * step + (hash2D(ix, iz, 857) - 0.5) * 10;
          const sample = this.world.sampleAt(wx, wz);

          if (sample.elevation < SEA_LEVEL - 4) continue;
          const ecoSample = this.world.sampleEcosystemAt(wx, wz);
          const eco = ecoSample.primary;

          if (eco === 'volcanic_barren') {
            this.worldPocketCache.push({
              x: wx,
              y: sample.elevation + 0.65,
              z: wz,
              colorHex: 0xff6b24,
              intensity: 2.4 + (1 - daylightFactor) * 1.4,
              distance: 15,
              haloRadius: 2.2,
              phase: gate * Math.PI * 2,
              score: 0,
            });
          } else if (
            daylightFactor < 0.55 &&
            (eco === 'wetland' || eco === 'tropical_forest')
          ) {
            const nightScale = 1 - daylightFactor / 0.55;
            this.worldPocketCache.push({
              x: wx,
              y: sample.elevation + 1.05,
              z: wz,
              colorHex: eco === 'wetland' ? 0x3ef2b0 : 0x56d8ff,
              intensity: (1.2 + gate * 0.9) * nightScale,
              distance: 13,
              haloRadius: 1.55,
              phase: gate * Math.PI * 2,
              score: 0,
            });
          } else if (
            (eco === 'alpine_tundra' || eco === 'boreal_taiga') &&
            gate > 0.87
          ) {
            this.worldPocketCache.push({
              x: wx,
              y: sample.elevation + 0.75,
              z: wz,
              colorHex: 0x32e0f5,
              intensity: 1.3 + (1 - daylightFactor) * 1.1,
              distance: 13,
              haloRadius: 1.65,
              phase: gate * Math.PI * 2,
              score: 0,
            });
          }
        }
      }
    }

    if (focusY < centerSurfY + 8) {
      const crystalAnchors = collectSubterraneanCrystalAnchors(
        focusX,
        focusY,
        focusZ,
        92,
        this.world.tectonics,
      );
      for (let i = 0; i < crystalAnchors.length; i++) {
        const a = crystalAnchors[i];
        this.worldPocketCache.push({
          x: a.x,
          y: a.y,
          z: a.z,
          colorHex: a.colorHex,
          intensity: a.intensity,
          distance: a.distance,
          haloRadius: 1.85,
          phase: (a.x + a.z) * 0.25,
          score: 0,
        });
      }
    }
  }

  public dispose(): void {
    for (const light of this.gpuLights) {
      if (light.parent) {
        light.parent.remove(light);
      }
      light.dispose();
    }
    this.gpuLights.length = 0;
    if (this.haloMesh.parent) {
      this.haloMesh.parent.remove(this.haloMesh);
    }
    this.haloGeometry.dispose();
    this.haloMaterial.dispose();
    this.haloTexture.dispose();
  }
}
