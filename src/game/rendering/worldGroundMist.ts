import * as THREE from 'three';
import { AtmosphereFrameOutput } from '../world/worldAtmosphere';
import { SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

const MAX_MIST_WISPS = 64;
const MAX_SUN_SHAFTS = 28;

interface MistWispSlot {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleZ: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  alpha: number;
  driftPhase: number;
}

interface SunShaftSlot {
  x: number;
  y: number;
  z: number;
  radius: number;
  length: number;
  alpha: number;
  phase: number;
}

function hash2D(ix: number, iz: number, seed = 17): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = x - ix;
  const ty = y - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = hash2D(ix, iy, seed);
  const n10 = hash2D(ix + 1, iy, seed);
  const n01 = hash2D(ix, iy + 1, seed);
  const n11 = hash2D(ix + 1, iy + 1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function createWispTexture(): THREE.DataTexture {
  const res = 128;
  const data = new Uint8Array(res * res * 4);
  for (let y = 0; y < res; y++) {
    const ny = (y / (res - 1)) * 2 - 1;
    for (let x = 0; x < res; x++) {
      const nx = (x / (res - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const radial = Math.max(0, 1 - r);
      const smoothRadial = radial * radial * (3 - 2 * radial);
      const n1 = valueNoise2D(nx * 2.4 + 8, ny * 2.4 + 8, 91);
      const n2 = valueNoise2D(nx * 5.2 + 21, ny * 5.2 + 13, 211);
      const wisp = smoothRadial * (0.45 + 0.55 * (n1 * 0.65 + n2 * 0.35));
      const alphaByte = Math.max(0, Math.min(255, Math.round(wisp * 255)));
      const idx = (y * res + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alphaByte;
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Low-lying terrain-hugging environmental mist wisps placed strictly in valleys,
 * depressions, wetlands, river/lake margins, and humid forests.
 * Never obscures mountain peaks, distant trees, or the horizon.
 */
export class WorldGroundMistRenderer {
  private readonly world: WorldGeographicModel;
  private readonly wispTexture: THREE.DataTexture;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly alphaBuffer = new Float32Array(MAX_MIST_WISPS);
  private readonly slots: MistWispSlot[] = [];

  private readonly _dummy = new THREE.Object3D();
  private readonly _candidates: { score: number; slot: MistWispSlot }[] = [];
  private lastSampleX = Number.NaN;
  private lastSampleZ = Number.NaN;
  private lastSampleElevMax = Number.NaN;
  private sampleCooldown = 0;

  public activeWispCount = 0;

  constructor(world: WorldGeographicModel, scene: THREE.Scene) {
    this.world = world;
    this.wispTexture = createWispTexture();
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.geometry.rotateX(-Math.PI * 0.5);

    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaBuffer, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aMistAlpha', this.alphaAttr);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uMap: { value: this.wispTexture },
        uMistColor: { value: new THREE.Color(0xc8dcf0) },
        uSunColor: { value: new THREE.Color(0xfff1dc) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3).normalize() },
        uCamPos: { value: new THREE.Vector3() },
        uGlobalOpacity: { value: 0.25 },
      },
      vertexShader: `
        attribute float aMistAlpha;
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vAlpha = aMistAlpha;
          vec4 worldPos = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            worldPos = instanceMatrix * worldPos;
          #endif
          worldPos = modelMatrix * worldPos;
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uMistColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uCamPos;
        uniform float uGlobalOpacity;
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vWorldPos;
        void main() {
          float texAlpha = texture2D(uMap, vUv).a;
          vec3 camToFrag = vWorldPos - uCamPos;
          float camDist = length(camToFrag);
          float nearFade = smoothstep(5.0, 17.0, camDist);
          float farFade = 1.0 - smoothstep(66.0, 98.0, camDist);
          float a = texAlpha * vAlpha * uGlobalOpacity * nearFade * farFade;
          if (a < 0.004) discard;
          vec3 viewDir = camDist > 0.001 ? camToFrag / camDist : vec3(0.0, 0.0, 1.0);
          float sunLen = length(uSunDir);
          vec3 sunN = sunLen > 0.0001 ? uSunDir / sunLen : vec3(0.0, 1.0, 0.0);
          float forwardScatter = pow(max(dot(viewDir, sunN), 0.0001), 4.0);
          vec3 col = uMistColor + uSunColor * (forwardScatter * 0.22);
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.42));
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_MIST_WISPS);
    this.mesh.name = 'WorldGroundMistWisps';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 0;
    this.mesh.userData.cameraIgnore = true;
    this.mesh.userData.cameraEnvIgnore = true;
    scene.add(this.mesh);
  }

  public update(
    dt: number,
    elapsed: number,
    focusX: number,
    focusZ: number,
    cameraPos: THREE.Vector3,
    cameraAltitudeAboveTerrain: number,
    atmosphere: AtmosphereFrameOutput,
    mistDensityConfig: number,
  ): void {
    const disabled =
      atmosphere.isUnderwater ||
      cameraAltitudeAboveTerrain > 220 ||
      atmosphere.groundMistIntensity <= 0.01 ||
      mistDensityConfig <= 0.01;

    if (disabled) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      this.activeWispCount = 0;
      return;
    }

    this.mesh.visible = true;
    this.material.uniforms.uMistColor.value.copy(atmosphere.groundMistColor);
    this.material.uniforms.uSunColor.value.copy(atmosphere.sunColor);
    this.material.uniforms.uSunDir.value.copy(atmosphere.sunDirection);
    this.material.uniforms.uCamPos.value.copy(cameraPos);
    this.material.uniforms.uGlobalOpacity.value = Math.min(
      0.34,
      atmosphere.groundMistIntensity * mistDensityConfig * 0.92,
    );

    this.sampleCooldown -= dt;
    const movedDist = Number.isFinite(this.lastSampleX)
      ? Math.hypot(focusX - this.lastSampleX, focusZ - this.lastSampleZ)
      : Infinity;
    const elevChanged = Math.abs(atmosphere.groundMistMaxElevation - this.lastSampleElevMax) > 2;

    if (movedDist > 9 || elevChanged || this.sampleCooldown <= 0) {
      this.rebuildSlots(focusX, focusZ, atmosphere.groundMistMaxElevation, atmosphere.groundMistThickness);
      this.lastSampleX = focusX;
      this.lastSampleZ = focusZ;
      this.lastSampleElevMax = atmosphere.groundMistMaxElevation;
      this.sampleCooldown = 0.45;
    }

    const count = Math.min(MAX_MIST_WISPS, this.slots.length);
    for (let i = 0; i < count; i++) {
      const s = this.slots[i];
      const driftX = Math.sin(elapsed * 0.19 + s.driftPhase) * 2.2;
      const driftZ = Math.cos(elapsed * 0.15 + s.driftPhase * 1.3) * 2.2;
      const bobY = Math.sin(elapsed * 0.35 + s.driftPhase) * 0.16;

      this._dummy.position.set(s.x + driftX, s.y + bobY, s.z + driftZ);
      this._dummy.rotation.set(s.tiltX, s.rotY + elapsed * 0.025, s.tiltZ);
      this._dummy.scale.set(s.scaleX, 1, s.scaleZ);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.alphaBuffer[i] = s.alpha * (0.84 + 0.16 * Math.sin(elapsed * 0.45 + s.driftPhase));
    }

    this.mesh.count = count;
    this.activeWispCount = count;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
  }

  private rebuildSlots(
    focusX: number,
    focusZ: number,
    maxMistElev: number,
    mistThickness: number,
  ): void {
    this.slots.length = 0;
    const step = 14;
    const baseIx = Math.round(focusX / step);
    const baseIz = Math.round(focusZ / step);
    const gridRadius = 6; // +/- 84m around focus

    const candidates = this._candidates;
    candidates.length = 0;

    for (let dz = -gridRadius; dz <= gridRadius; dz++) {
      for (let dx = -gridRadius; dx <= gridRadius; dx++) {
        if (dx * dx + dz * dz > gridRadius * gridRadius) continue;
        const ix = baseIx + dx;
        const iz = baseIz + dz;
        const jitterX = (hash2D(ix, iz, 31) - 0.5) * 8.5;
        const jitterZ = (hash2D(ix, iz, 73) - 0.5) * 8.5;
        const wx = ix * step + jitterX;
        const wz = iz * step + jitterZ;

        const sample = this.world.sampleAt(wx, wz);
        const ecoSample = this.world.sampleEcosystemAt(wx, wz);
        const eco = ecoSample.primary;

        // Strictly avoid arid plains/deserts & high alpine peaks
        if (eco === 'arid_scrub' || eco === 'coastal_dunes' || eco === 'alpine_tundra') {
          continue;
        }
        if (sample.elevation > maxMistElev + mistThickness * 0.55) {
          continue;
        }

        const water = this.world.sampleWaterAt(wx, wz, 0, sample.elevation);
        const nearWater = water.hasWater && water.depth < 3.5;
        const valleyScore = Math.max(0, 1 - (sample.elevation - SEA_LEVEL) / Math.max(12, maxMistElev + 12));

        let biomeAffinity = 0;
        if (eco === 'wetland') biomeAffinity = 1.0;
        else if (eco === 'tropical_forest') biomeAffinity = 0.78;
        else if (eco === 'temperate_forest' || eco === 'boreal_taiga') biomeAffinity = 0.65;
        else if (nearWater) biomeAffinity = 0.85;
        else if (ecoSample.moisture >= 0.54 && valleyScore > 0.35) biomeAffinity = 0.45;

        if (biomeAffinity <= 0.15) continue;

        const organicGate = hash2D(ix, iz, 137);
        if (organicGate < 0.32) continue;

        const groundY = nearWater
          ? Math.max(sample.elevation, water.surfaceY)
          : sample.elevation;
        const mistLift = 0.65 + hash2D(ix, iz, 199) * 2.6;
        const scaleBase = 12 + hash2D(ix, iz, 251) * 14;
        const aspect = 0.72 + hash2D(ix, iz, 307) * 0.55;

        candidates.push({
          score: biomeAffinity + valleyScore * 0.4 - Math.hypot(wx - focusX, wz - focusZ) * 0.004,
          slot: {
            x: wx,
            y: groundY + mistLift,
            z: wz,
            scaleX: scaleBase,
            scaleZ: scaleBase * aspect,
            rotY: hash2D(ix, iz, 353) * Math.PI * 2,
            tiltX: (hash2D(ix, iz, 401) - 0.5) * 0.06,
            tiltZ: (hash2D(ix, iz, 439) - 0.5) * 0.06,
            alpha: Math.min(1.0, (0.45 + biomeAffinity * 0.55) * (0.65 + valleyScore * 0.35)),
            driftPhase: hash2D(ix, iz, 487) * Math.PI * 2,
          },
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const keep = Math.min(MAX_MIST_WISPS, candidates.length);
    for (let i = 0; i < keep; i++) {
      this.slots.push(candidates[i].slot);
    }
  }

  public dispose(): void {
    if (this.mesh.parent) {
      this.mesh.parent.remove(this.mesh);
    }
    this.geometry.dispose();
    this.material.dispose();
    this.wispTexture.dispose();
  }
}

/**
 * Localized soft volumetric sun shaft cones slanted along the directional light vector
 * near forest clearings, valley rims, and ridges.
 */
export class WorldSunShaftRenderer {
  private readonly world: WorldGeographicModel;
  private readonly geometry: THREE.CylinderGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly alphaBuffer = new Float32Array(MAX_SUN_SHAFTS);
  private readonly slots: SunShaftSlot[] = [];

  private readonly _dummy = new THREE.Object3D();
  private readonly _upVec = new THREE.Vector3(0, 1, 0);
  private readonly _shaftDir = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private lastSampleX = Number.NaN;
  private lastSampleZ = Number.NaN;
  private sampleCooldown = 0;

  constructor(world: WorldGeographicModel, scene: THREE.Scene) {
    this.world = world;
    this.geometry = new THREE.CylinderGeometry(0.35, 1.0, 1.0, 12, 1, true);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaBuffer, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aShaftAlpha', this.alphaAttr);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uShaftColor: { value: new THREE.Color(0xffe7b8) },
        uStrength: { value: 0.25 },
      },
      vertexShader: `
        attribute float aShaftAlpha;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying float vAlpha;
        void main() {
          vUv = uv;
          vAlpha = aShaftAlpha;
          vec4 localPos = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            vec4 mvPos = viewMatrix * modelMatrix * instanceMatrix * localPos;
            vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          #else
            vec4 mvPos = viewMatrix * modelMatrix * localPos;
            vNormalView = normalize(normalMatrix * normal);
          #endif
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uShaftColor;
        uniform float uStrength;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying float vAlpha;
        void main() {
          float verticalFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
          float vLen = length(vViewPos);
          vec3 vDir = vLen > 0.0001 ? vViewPos / vLen : vec3(0.0, 0.0, 1.0);
          float nLen = length(vNormalView);
          vec3 nView = nLen > 0.0001 ? vNormalView / nLen : vec3(0.0, 1.0, 0.0);
          float edgeSoft = pow(max(abs(dot(nView, vDir)), 0.0001), 1.6);
          float a = verticalFade * edgeSoft * vAlpha * uStrength;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uShaftColor * a, a);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SUN_SHAFTS);
    this.mesh.name = 'WorldSunShaftCones';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.count = 0;
    this.mesh.userData.cameraIgnore = true;
    this.mesh.userData.cameraEnvIgnore = true;
    scene.add(this.mesh);
  }

  public update(
    dt: number,
    elapsed: number,
    focusX: number,
    focusZ: number,
    cameraAltitudeAboveTerrain: number,
    atmosphere: AtmosphereFrameOutput,
    sunRaysIntensity: number,
  ): void {
    const strength = atmosphere.sunShaftStrength * sunRaysIntensity;
    if (
      atmosphere.isUnderwater ||
      cameraAltitudeAboveTerrain > 260 ||
      strength <= 0.03 ||
      atmosphere.sunDirection.y < 0.06
    ) {
      this.mesh.visible = false;
      this.mesh.count = 0;
      return;
    }

    this.mesh.visible = true;
    this.material.uniforms.uShaftColor.value.copy(atmosphere.sunColor);
    this.material.uniforms.uStrength.value = Math.min(0.24, strength * 0.24);

    this.sampleCooldown -= dt;
    const moved = Number.isFinite(this.lastSampleX)
      ? Math.hypot(focusX - this.lastSampleX, focusZ - this.lastSampleZ)
      : Infinity;
    if (moved > 14 || this.sampleCooldown <= 0) {
      this.rebuildShafts(focusX, focusZ);
      this.lastSampleX = focusX;
      this.lastSampleZ = focusZ;
      this.sampleCooldown = 0.7;
    }

    this._shaftDir.copy(atmosphere.sunDirection).normalize();
    this._quat.setFromUnitVectors(this._upVec, this._shaftDir);

    const count = Math.min(MAX_SUN_SHAFTS, this.slots.length);
    for (let i = 0; i < count; i++) {
      const s = this.slots[i];
      this._dummy.position.set(s.x, s.y, s.z);
      this._dummy.quaternion.copy(this._quat);
      this._dummy.scale.set(s.radius, s.length, s.radius);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.alphaBuffer[i] = s.alpha * (0.78 + 0.22 * Math.sin(elapsed * 0.65 + s.phase));
    }

    this.mesh.count = count;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
  }

  private rebuildShafts(focusX: number, focusZ: number): void {
    this.slots.length = 0;
    const step = 22;
    const baseIx = Math.round(focusX / step);
    const baseIz = Math.round(focusZ / step);

    for (let dz = -4; dz <= 4 && this.slots.length < MAX_SUN_SHAFTS; dz++) {
      for (let dx = -4; dx <= 4 && this.slots.length < MAX_SUN_SHAFTS; dx++) {
        const dSq = dx * dx + dz * dz;
        if (dSq < 2 || dSq > 20) continue;
        const ix = baseIx + dx;
        const iz = baseIz + dz;
        const h = hash2D(ix, iz, 509);
        if (h < 0.64) continue;
        const wx = ix * step + (hash2D(ix, iz, 541) - 0.5) * 12;
        const wz = iz * step + (hash2D(ix, iz, 577) - 0.5) * 12;
        const sample = this.world.sampleAt(wx, wz);
        if (sample.elevation < SEA_LEVEL + 0.5) continue;

        const length = 26 + hash2D(ix, iz, 613) * 20;
        const radius = 3.2 + hash2D(ix, iz, 643) * 3.4;
        this.slots.push({
          x: wx,
          y: sample.elevation + length * 0.36,
          z: wz,
          radius,
          length,
          alpha: 0.48 + hash2D(ix, iz, 683) * 0.42,
          phase: hash2D(ix, iz, 709) * Math.PI * 2,
        });
      }
    }
  }

  public dispose(): void {
    if (this.mesh.parent) {
      this.mesh.parent.remove(this.mesh);
    }
    this.geometry.dispose();
    this.material.dispose();
  }
}
