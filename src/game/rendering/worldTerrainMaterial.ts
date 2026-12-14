import * as THREE from 'three';

export const TERRAIN_TILE_RES = 128;
export const TERRAIN_ATLAS_TILES_PER_ROW = 4;
export const TERRAIN_ATLAS_RES = TERRAIN_TILE_RES * TERRAIN_ATLAS_TILES_PER_ROW; // 512

export interface WorldTerrainAtmosphereState {
  cameraPosition: THREE.Vector3;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  indirectSkyColor: THREE.Color;
  indirectGroundColor: THREE.Color;
  groundMistColor: THREE.Color;
  groundMistIntensity: number;
  groundMistMaxElevation: number;
  groundMistThickness: number;
  indirectFillScale: number;
}

export interface WorldTerrainMaterialOptions {
  mode: 'quadtree' | 'voxel';
  maxAnisotropy?: number;
}

export interface WorldTerrainMaterialHandle {
  material: THREE.MeshStandardMaterial;
  transitionMaterial: THREE.MeshStandardMaterial;
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  setAtmosphereState: (state: WorldTerrainAtmosphereState) => void;
  getMaterials: () => THREE.MeshStandardMaterial[];
  update: (elapsed: number) => void;
  dispose: () => void;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Periodic hash for seamless tileable procedural noise inside a 128x128 tile.
 */
function tileHash2(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  const n = Math.sin(px * 127.1 + py * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = tileHash2(ix, iy, freq, seed);
  const b = tileHash2(ix + 1, iy, freq, seed);
  const c = tileHash2(ix, iy + 1, freq, seed);
  const d = tileHash2(ix + 1, iy + 1, freq, seed);

  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function tileFbm(u: number, v: number, baseFreq: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u, v, freq, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function evaluateTileSample(
  tileIdx: number,
  u: number,
  v: number,
): { r: number; g: number; b: number; height: number; roughness: number } {
  const f1 = tileFbm(u, v, 6, tileIdx * 17 + 3, 3);
  const f2 = tileFbm(u + 0.37, v + 0.19, 14, tileIdx * 29 + 11, 2);

  switch (tileIdx) {
    case 0: {
      // Grass / Highland turf tufts (organic multi-frequency noise without directional stripes)
      const tufts = tileFbm(u + 0.13, v + 0.41, 8, 17, 3);
      const micro = tileFbm(u + 0.67, v + 0.23, 20, 43, 2);
      const h = f1 * 0.42 + tufts * 0.38 + micro * 0.2;
      return {
        r: 146 + h * 42,
        g: 184 + h * 48,
        b: 128 + h * 34,
        height: h,
        roughness: 0.88 - h * 0.08,
      };
    }
    case 1: {
      // Fertile soil / loam
      const clods = tileFbm(u, v, 10, 107, 3);
      const h = f1 * 0.5 + clods * 0.35 + f2 * 0.15;
      return {
        r: 168 + h * 48,
        g: 146 + h * 40,
        b: 120 + h * 34,
        height: h,
        roughness: 0.92 - h * 0.06,
      };
    }
    case 2: {
      // Coastal / dune sand ripples
      const ripple = Math.sin((v * 6 + u * 2 + f1 * 1.1) * Math.PI * 2) * 0.5 + 0.5;
      const h = ripple * 0.48 + f1 * 0.32 + f2 * 0.2;
      return {
        r: 222 + h * 26,
        g: 206 + h * 24,
        b: 166 + h * 22,
        height: h,
        roughness: 0.85 - ripple * 0.06,
      };
    }
    case 3: {
      // Wetland mud / peat
      const h = f1 * 0.65 + f2 * 0.35;
      return {
        r: 146 + h * 44,
        g: 152 + h * 44,
        b: 130 + h * 34,
        height: h,
        roughness: 0.68 - h * 0.1,
      };
    }
    case 4: {
      // Fluvial gravel / cobbles (strong Voronoi-like rounded pebble relief)
      let minD1 = 99;
      let minD2 = 99;
      const grid = 5;
      const gx = u * grid;
      const gy = v * grid;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = ix + dx + 0.2 + tileHash2(ix + dx, iy + dy, grid, 53) * 0.6;
          const cy = iy + dy + 0.2 + tileHash2(ix + dx, iy + dy, grid, 97) * 0.6;
          const d = Math.hypot(gx - cx, gy - cy);
          if (d < minD1) {
            minD2 = minD1;
            minD1 = d;
          } else if (d < minD2) {
            minD2 = d;
          }
        }
      }
      const edge = clamp01((minD2 - minD1) * 2.4);
      const dome = clamp01(1 - minD1 * 1.45);
      const h = edge * (0.45 + dome * 0.45) + f2 * 0.1;
      return {
        r: 168 + h * 64,
        g: 164 + h * 62,
        b: 156 + h * 58,
        height: h,
        roughness: 0.84 - h * 0.12,
      };
    }
    case 5: {
      // Sedimentary limestone strata
      const bands = Math.sin((v * 5 + f1 * 0.75) * Math.PI * 2) * 0.5 + 0.5;
      const cracks = Math.abs(f2 - 0.5) * 2;
      const h = bands * 0.52 + cracks * 0.33 + f1 * 0.15;
      return {
        r: 186 + h * 50,
        g: 178 + h * 46,
        b: 160 + h * 42,
        height: h,
        roughness: 0.86 - h * 0.08,
      };
    }
    case 6: {
      // Alpine granite fractures
      const fracture = Math.abs(f1 - 0.5) * 2;
      const speckle = tileFbm(u, v, 24, 211, 2);
      const h = fracture * 0.58 + f2 * 0.26 + speckle * 0.16;
      return {
        r: 162 + h * 62,
        g: 172 + h * 64,
        b: 188 + h * 60,
        height: h,
        roughness: 0.82 - h * 0.1,
      };
    }
    case 7: {
      // Natural wind-rippled granular alpine snow with cool trough modulation & matte crust roughness
      const drift = Math.sin((u * 4 - v * 2.5 + f1 * 0.9) * Math.PI * 2) * 0.5 + 0.5;
      const grain = tileFbm(u + 0.17, v + 0.63, 22, 239, 2);
      const glacial = tileFbm(u + 0.25, v + 0.45, 10, 179, 2);
      const h = drift * 0.44 + grain * 0.34 + f1 * 0.22;
      return {
        r: 168 + h * 42 - glacial * 10,
        g: 178 + h * 42 - glacial * 6,
        b: 194 + h * 38,
        height: h,
        roughness: 0.78 - drift * 0.08,
      };
    }
    case 8: {
      // Dark volcanic basalt / fractured cooled igneous stone (subtle mineral cracks, no fake orange fill)
      const crack = clamp01(1 - Math.abs(f1 - 0.5) * 8.4);
      const h = (1 - crack * 0.62) * (0.45 + f2 * 0.55);
      return {
        r: 122 + h * 48 + crack * 16,
        g: 118 + h * 46 + crack * 8,
        b: 128 + h * 50 + crack * 6,
        height: h,
        roughness: 0.82 - h * 0.10,
      };
    }
    case 9: {
      // Arid terracotta sandstone strata
      const strata = Math.sin((v * 5 + u * 1.2 + f1 * 1.2) * Math.PI * 2) * 0.5 + 0.5;
      const h = strata * 0.48 + f1 * 0.34 + f2 * 0.18;
      return {
        r: 208 + h * 40,
        g: 158 + h * 36,
        b: 124 + h * 28,
        height: h,
        roughness: 0.89 - h * 0.06,
      };
    }
    case 10: {
      // Mineral ore seam (metallic flecks in host rock)
      const ore = clamp01((f2 - 0.56) * 4.2);
      const h = f1 * 0.55 + ore * 0.45;
      return {
        r: 158 + h * 52 + ore * 42,
        g: 154 + h * 48 + ore * 28,
        b: 146 + h * 44 - ore * 10,
        height: h,
        roughness: 0.78 - ore * 0.35,
      };
    }
    case 11: {
      // Bioluminescent crystal / cyan-blue facets
      const facetA = Math.abs(Math.sin((u * 7 + v * 5 + f1 * 0.6) * Math.PI));
      const facetB = Math.abs(Math.cos((u * 5 - v * 8 + f2 * 0.5) * Math.PI));
      const h = facetA * 0.52 + facetB * 0.36 + f2 * 0.12;
      return {
        r: 112 + h * 48,
        g: 184 + h * 58,
        b: 208 + h * 46,
        height: h,
        roughness: 0.36 - h * 0.12,
      };
    }
    case 12: {
      // Coral reef / algae rock
      const pores = tileFbm(u, v, 16, 409, 2);
      const h = f1 * 0.5 + pores * 0.5;
      return {
        r: 142 + h * 50,
        g: 184 + h * 52,
        b: 160 + h * 48,
        height: h,
        roughness: 0.74 - h * 0.08,
      };
    }
    case 13: {
      // Abyssal silt / hydrothermal mineral crust
      const crust = Math.sin((u * 6 + v * 6 + f1 * 1.8) * Math.PI * 2) * 0.5 + 0.5;
      const h = crust * 0.45 + f1 * 0.35 + f2 * 0.2;
      return {
        r: 146 + h * 54,
        g: 158 + h * 52,
        b: 170 + h * 52,
        height: h,
        roughness: 0.85 - h * 0.08,
      };
    }
    case 14: {
      // Deep slate / bedrock
      const cleavage = Math.abs(Math.sin((v * 7 + u * 2 + f1 * 0.45) * Math.PI));
      const h = cleavage * 0.55 + f1 * 0.3 + f2 * 0.15;
      return {
        r: 144 + h * 56,
        g: 152 + h * 58,
        b: 168 + h * 60,
        height: h,
        roughness: 0.8 - h * 0.08,
      };
    }
    default: {
      // Tile 15: Medieval irregular dressed cobblestone setts & mortar joints
      let minD1 = 99;
      let minD2 = 99;
      let bestTone = 0.5;
      const grid = 9;
      const gx = u * grid;
      const gy = v * grid;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const rowShift = ((iy + dy) & 1) * 0.42;
          const cx = ix + dx + 0.16 + rowShift * 0.25 + tileHash2(ix + dx, iy + dy, grid, 31) * 0.56;
          const cy = iy + dy + 0.16 + tileHash2(ix + dx, iy + dy, grid, 79) * 0.58;
          // Slightly anisotropic Manhattan/Euclidean blend gives squarish medieval stone setts
          const adx = Math.abs(gx - cx);
          const ady = Math.abs(gy - cy);
          const d = Math.hypot(adx, ady) * 0.72 + Math.max(adx, ady) * 0.32;
          if (d < minD1) {
            minD2 = minD1;
            minD1 = d;
            bestTone = tileHash2(ix + dx, iy + dy, grid, 149);
          } else if (d < minD2) {
            minD2 = d;
          }
        }
      }
      const joint = clamp01((minD2 - minD1) * 4.2);
      const crown = clamp01(1 - minD1 * 1.15);
      const h = joint * (0.48 + crown * 0.42) + f2 * 0.1;
      const warmShift = (bestTone - 0.5) * 28;
      const mortarDark = 0.62 + 0.38 * joint;
      return {
        r: (182 + h * 46 + warmShift) * mortarDark,
        g: (174 + h * 44 + warmShift * 0.65) * mortarDark,
        b: (162 + h * 40 - warmShift * 0.45) * mortarDark,
        height: h,
        roughness: 0.88 - joint * 0.12 - f1 * 0.04,
      };
    }
  }
}

/**
 * Generates a paired 512x512 RGBA DataTexture atlas (4x4 tiles of 128x128):
 * - `albedoAtlas`: stylized RPG surface grain & micro-hue modulation
 * - `dataAtlas`: RG = tangent-space normal XY, B = surface roughness, A = height/cavity AO
 */
export function createTerrainAtlasTexturePair(maxAnisotropy = 1): {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
} {
  const res = TERRAIN_ATLAS_RES;
  const tile = TERRAIN_TILE_RES;
  const albedoBytes = new Uint8Array(res * res * 4);
  const dataBytes = new Uint8Array(res * res * 4);
  const tileHeights = new Float32Array(tile * tile);

  for (let tileIdx = 0; tileIdx < 16; tileIdx++) {
    const col = tileIdx % TERRAIN_ATLAS_TILES_PER_ROW;
    const row = Math.floor(tileIdx / TERRAIN_ATLAS_TILES_PER_ROW);
    const ox = col * tile;
    const oy = row * tile;

    // Pass 1: evaluate albedo, roughness, and heightfield per texel inside the tile
    for (let y = 0; y < tile; y++) {
      const v = (y + 0.5) / tile;
      for (let x = 0; x < tile; x++) {
        const u = (x + 0.5) / tile;
        const s = evaluateTileSample(tileIdx, u, v);
        tileHeights[y * tile + x] = s.height;

        const px = ((oy + y) * res + (ox + x)) * 4;
        albedoBytes[px] = clampByte(s.r);
        albedoBytes[px + 1] = clampByte(s.g);
        albedoBytes[px + 2] = clampByte(s.b);
        albedoBytes[px + 3] = 255;

        dataBytes[px + 2] = clampByte(s.roughness * 255);
        dataBytes[px + 3] = clampByte((0.45 + s.height * 0.55) * 255);
      }
    }

    // Pass 2: compute seamless wrapped finite-difference normals for RG channels
    const slopeGain =
      tileIdx === 4 ? 3.4 : tileIdx === 15 ? 3.2 : tileIdx === 7 ? 3.1 : tileIdx === 11 ? 2.8 : 2.35;
    for (let y = 0; y < tile; y++) {
      const ym = (y - 1 + tile) % tile;
      const yp = (y + 1) % tile;
      for (let x = 0; x < tile; x++) {
        const xm = (x - 1 + tile) % tile;
        const xp = (x + 1) % tile;

        const dhdx = (tileHeights[y * tile + xp] - tileHeights[y * tile + xm]) * slopeGain;
        const dhdy = (tileHeights[yp * tile + x] - tileHeights[ym * tile + x]) * slopeGain;
        const invLen = 1 / Math.hypot(-dhdx, -dhdy, 1);
        const nx = -dhdx * invLen;
        const ny = -dhdy * invLen;

        const px = ((oy + y) * res + (ox + x)) * 4;
        dataBytes[px] = clampByte((nx * 0.5 + 0.5) * 255);
        dataBytes[px + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      }
    }
  }

  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  const albedoAtlas = new THREE.DataTexture(albedoBytes, res, res, THREE.RGBAFormat);
  albedoAtlas.colorSpace = THREE.SRGBColorSpace;
  albedoAtlas.magFilter = THREE.LinearFilter;
  albedoAtlas.minFilter = THREE.LinearMipmapLinearFilter;
  albedoAtlas.generateMipmaps = true;
  albedoAtlas.anisotropy = aniso;
  albedoAtlas.needsUpdate = true;

  const dataAtlas = new THREE.DataTexture(dataBytes, res, res, THREE.RGBAFormat);
  dataAtlas.colorSpace = THREE.NoColorSpace;
  dataAtlas.magFilter = THREE.LinearFilter;
  dataAtlas.minFilter = THREE.LinearMipmapLinearFilter;
  dataAtlas.generateMipmaps = true;
  dataAtlas.anisotropy = aniso;
  dataAtlas.needsUpdate = true;

  return { albedoAtlas, dataAtlas };
}

interface SharedAtlasInstance {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  refs: number;
}

let sharedAtlasInstance: SharedAtlasInstance | null = null;

function acquireSharedTerrainAtlasPair(maxAnisotropy = 1): {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  release: () => void;
} {
  if (!sharedAtlasInstance) {
    const pair = createTerrainAtlasTexturePair(maxAnisotropy);
    sharedAtlasInstance = {
      albedoAtlas: pair.albedoAtlas,
      dataAtlas: pair.dataAtlas,
      refs: 0,
    };
  } else {
    const targetAniso = Math.max(1, maxAnisotropy);
    if (sharedAtlasInstance.albedoAtlas.anisotropy < targetAniso) {
      sharedAtlasInstance.albedoAtlas.anisotropy = targetAniso;
      sharedAtlasInstance.albedoAtlas.needsUpdate = true;
      sharedAtlasInstance.dataAtlas.anisotropy = targetAniso;
      sharedAtlasInstance.dataAtlas.needsUpdate = true;
    }
  }
  sharedAtlasInstance.refs++;
  const instance = sharedAtlasInstance;
  let released = false;
  return {
    albedoAtlas: instance.albedoAtlas,
    dataAtlas: instance.dataAtlas,
    release: () => {
      if (released) return;
      released = true;
      instance.refs--;
      if (instance.refs <= 0) {
        instance.albedoAtlas.dispose();
        instance.dataAtlas.dispose();
        if (sharedAtlasInstance === instance) {
          sharedAtlasInstance = null;
        }
      }
    },
  };
}

function buildTerrainMaterialVariant(
  mode: 'quadtree' | 'voxel',
  isTransition: boolean,
  uniforms: {
    uTime: { value: number };
    uAlbedoAtlas: { value: THREE.DataTexture };
    uDataAtlas: { value: THREE.DataTexture };
    uCamPos: { value: THREE.Vector3 };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uIndirectSkyColor: { value: THREE.Color };
    uIndirectGroundColor: { value: THREE.Color };
    uGroundMistColor: { value: THREE.Color };
    uGroundMistIntensity: { value: number };
    uGroundMistMaxElevation: { value: number };
    uGroundMistThickness: { value: number };
    uIndirectFillScale: { value: number };
  },
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
  });

  const revealUniform = { value: 1.0 };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uAlbedoAtlas = uniforms.uAlbedoAtlas;
    shader.uniforms.uDataAtlas = uniforms.uDataAtlas;
    shader.uniforms.uCamPos = uniforms.uCamPos;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uIndirectSkyColor = uniforms.uIndirectSkyColor;
    shader.uniforms.uIndirectGroundColor = uniforms.uIndirectGroundColor;
    shader.uniforms.uGroundMistColor = uniforms.uGroundMistColor;
    shader.uniforms.uGroundMistIntensity = uniforms.uGroundMistIntensity;
    shader.uniforms.uGroundMistMaxElevation = uniforms.uGroundMistMaxElevation;
    shader.uniforms.uGroundMistThickness = uniforms.uGroundMistThickness;
    shader.uniforms.uIndirectFillScale = uniforms.uIndirectFillScale;
    if (isTransition) {
      shader.uniforms.uTerrainRevealProgress = revealUniform;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTerrainData;
        varying vec4 vTerrainData;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainData = aTerrainData;
        vec4 wpTerrain = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wpTerrain.xyz;
        vWorldNorm = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);`,
      );

    let frag = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec4 vTerrainData;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      uniform float uTime;
      uniform sampler2D uAlbedoAtlas;
      uniform sampler2D uDataAtlas;
      uniform vec3 uCamPos;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uIndirectSkyColor;
      uniform vec3 uIndirectGroundColor;
      uniform vec3 uGroundMistColor;
      uniform float uGroundMistIntensity;
      uniform float uGroundMistMaxElevation;
      uniform float uGroundMistThickness;
      uniform float uIndirectFillScale;
      ${
        isTransition
          ? `uniform float uTerrainRevealProgress;
      float terrainBayer4x4(vec2 fragCoord) {
        int x = int(mod(fragCoord.x, 4.0));
        int y = int(mod(fragCoord.y, 4.0));
        int idx = y * 4 + x;
        if (idx == 0) return 0.0625;
        if (idx == 1) return 0.5625;
        if (idx == 2) return 0.1875;
        if (idx == 3) return 0.6875;
        if (idx == 4) return 0.8125;
        if (idx == 5) return 0.3125;
        if (idx == 6) return 0.9375;
        if (idx == 7) return 0.4375;
        if (idx == 8) return 0.25;
        if (idx == 9) return 0.75;
        if (idx == 10) return 0.125;
        if (idx == 11) return 0.625;
        if (idx == 12) return 1.0;
        if (idx == 13) return 0.5;
        if (idx == 14) return 0.875;
        return 0.375;
      }`
          : ''
      }
      vec2 terrainAtlasUv(float tileIndex, vec2 tiledUv) {
        float t = clamp(floor(tileIndex + 0.5), 0.0, 15.0);
        float col = mod(t, 4.0);
        float row = floor(t * 0.25);
        vec2 pad = vec2(2.0 / 512.0);
        vec2 span = vec2(0.25) - pad * 2.0;
        return vec2(col * 0.25, row * 0.25) + pad + fract(tiledUv) * span;
      }`,
    );

    frag = frag.replace(
      '#include <color_fragment>',
      `${
        isTransition
          ? `if (uTerrainRevealProgress < 0.995) {
        if (uTerrainRevealProgress <= 0.002 || uTerrainRevealProgress < terrainBayer4x4(gl_FragCoord.xy)) {
          discard;
        }
      }`
          : ''
      }
      #include <color_fragment>
      vec3 dPosDx = dFdx(vWorldPos);
      vec3 dPosDy = dFdy(vWorldPos);
      vec3 absWNorm = abs(vWorldNorm);
      bool useXFace = absWNorm.x > absWNorm.y && absWNorm.x > absWNorm.z;
      bool useZFace = !useXFace && absWNorm.z > absWNorm.y && absWNorm.z >= absWNorm.x;
      vec2 baseTileUv = (useXFace ? vWorldPos.zy : (useZFace ? vWorldPos.xy : vWorldPos.xz)) * 0.16;
      vec2 baseDx = (useXFace ? dPosDx.zy : (useZFace ? dPosDx.xy : dPosDx.xz)) * 0.16;
      vec2 baseDy = (useXFace ? dPosDy.zy : (useZFace ? dPosDy.xy : dPosDy.xz)) * 0.16;
      vec2 atlasSpan = vec2(0.25) - vec2(2.0 / 512.0) * 2.0;
      vec2 dUvDx = baseDx * atlasSpan;
      vec2 dUvDy = baseDy * atlasSpan;

      float camTerrainDist = length(vWorldPos - uCamPos);
      float detailFade = 1.0 - smoothstep(85.0, 420.0, camTerrainDist);

      vec2 uvP = terrainAtlasUv(vTerrainData.x, baseTileUv);
      vec2 uvS = terrainAtlasUv(vTerrainData.y, baseTileUv);
      vec3 albP = textureGrad(uAlbedoAtlas, uvP, dUvDx, dUvDy).rgb;
      vec3 albS = textureGrad(uAlbedoAtlas, uvS, dUvDx, dUvDy).rgb;
      vec4 datP = textureGrad(uDataAtlas, uvP, dUvDx, dUvDy);
      vec4 datS = textureGrad(uDataAtlas, uvS, dUvDx, dUvDy);

      float matBlend = clamp(vTerrainData.z, 0.0, 1.0);
      vec3 atlasAlb = mix(albP, albS, matBlend);
      vec4 atlasDat = mix(datP, datS, matBlend);

      float extraData = vTerrainData.w;
      float wetness = extraData <= 1.0 ? clamp(extraData, 0.0, 1.0) : 0.0;
      float emissiveAmp = extraData > 1.0 ? max(0.0, extraData - 1.0) : 0.0;

      // Convert perceptual sRGB vertex biome tints to linear RGB so stylized biome saturation survives ACES tone mapping
      diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.001)), vec3(1.85));
      // Preserve crisp stylized vertex tint while layering high-frequency geological grain without over-brightening snow
      vec3 grainMod = mix(vec3(1.0), min(atlasAlb * 1.22, vec3(1.06)), 0.64 * detailFade + 0.20);
      diffuseColor.rgb *= grainMod;
      diffuseColor.rgb *= (1.0 - wetness * 0.16);
      diffuseColor.rgb *= mix(1.0, 0.78 + atlasDat.a * 0.38, detailFade);`,
    );

    frag = frag
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(mix(roughnessFactor, atlasDat.b, 0.75), 0.18, 0.96);
        roughnessFactor = mix(roughnessFactor, 0.24, wetness * 0.65);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (detailFade > 0.02) {
          vec2 tNorm = (atlasDat.rg * 2.0 - 1.0) * 0.34 * detailFade;
          vec3 normOffset = useXFace
            ? vec3(0.0, tNorm.y, tNorm.x)
            : (useZFace ? vec3(tNorm.x, tNorm.y, 0.0) : vec3(tNorm.x, 0.0, tNorm.y));
          vec3 worldPert = normalize(vWorldNorm + normOffset);
          normal = normalize((viewMatrix * vec4(worldPert, 0.0)).xyz);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (emissiveAmp > 0.01) {
          float pulse = 0.86 + 0.14 * sin(uTime * 2.1 + vWorldPos.x * 0.25 + vWorldPos.z * 0.25);
          float warmMask = smoothstep(1.05, 1.45, diffuseColor.r / max(0.03, diffuseColor.b));
          float fissureCrack = smoothstep(0.68, 0.36, atlasDat.a);
          vec3 lavaGlow = vec3(0.58, 0.19, 0.05) * (emissiveAmp * 0.95 * pulse * fissureCrack);
          vec3 crystalGlow = diffuseColor.rgb * (emissiveAmp * 1.35 * pulse);
          totalEmissiveRadiance += mix(crystalGlow, lavaGlow, warmMask);
        }
        float hemiUp = clamp(vWorldNorm.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 hemiBounce = mix(uIndirectGroundColor, uIndirectSkyColor, hemiUp);
        float snowLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float snowSelfGlowAtten = 1.0 - smoothstep(0.42, 0.82, snowLum) * 0.58;
        totalEmissiveRadiance += diffuseColor.rgb * hemiBounce * uIndirectFillScale * snowSelfGlowAtten;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        if (uGroundMistIntensity > 0.005) {
          float elevUnder = max(0.0, uGroundMistMaxElevation - vWorldPos.y);
          float mistBand = clamp(elevUnder / max(2.0, uGroundMistThickness), 0.0, 1.0);
          float mistDist = smoothstep(26.0, 260.0, camTerrainDist);
          float mistAmt = clamp(mistBand * mistDist * uGroundMistIntensity, 0.0, 0.58);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uGroundMistColor, mistAmt);
        }`,
      );

    shader.fragmentShader = frag;
  };

  material.customProgramCacheKey = () =>
    `mythforge-terrain-${mode}-${isTransition ? 'bayer' : 'steady'}-v3`;

  if (isTransition) {
    material.onBeforeRender = (_renderer, _scene, _camera, _geo, object) => {
      const p = object.userData.revealProgress;
      revealUniform.value = typeof p === 'number' ? clamp01(p) : 1.0;
    };
  }

  return material;
}

export function createWorldTerrainMaterial(
  options: WorldTerrainMaterialOptions,
): WorldTerrainMaterialHandle {
  const sharedAtlas = acquireSharedTerrainAtlasPair(options.maxAnisotropy ?? 1);

  const uniforms = {
    uTime: { value: 0 },
    uAlbedoAtlas: { value: sharedAtlas.albedoAtlas },
    uDataAtlas: { value: sharedAtlas.dataAtlas },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1dc) },
    uIndirectSkyColor: { value: new THREE.Color(0x88b4e6) },
    uIndirectGroundColor: { value: new THREE.Color(0x4d4636) },
    uGroundMistColor: { value: new THREE.Color(0xc8dcf0) },
    uGroundMistIntensity: { value: 0.16 },
    uGroundMistMaxElevation: { value: 12 },
    uGroundMistThickness: { value: 14 },
    uIndirectFillScale: { value: 0.24 },
  };

  const material = buildTerrainMaterialVariant(options.mode, false, uniforms);
  const transitionMaterial = buildTerrainMaterialVariant(options.mode, true, uniforms);

  return {
    material,
    transitionMaterial,
    albedoAtlas: sharedAtlas.albedoAtlas,
    dataAtlas: sharedAtlas.dataAtlas,
    setAtmosphereState: (state: WorldTerrainAtmosphereState) => {
      uniforms.uCamPos.value.copy(state.cameraPosition);
      uniforms.uSunDir.value.copy(state.sunDirection).normalize();
      uniforms.uSunColor.value.copy(state.sunColor);
      uniforms.uIndirectSkyColor.value.copy(state.indirectSkyColor);
      uniforms.uIndirectGroundColor.value.copy(state.indirectGroundColor);
      uniforms.uGroundMistColor.value.copy(state.groundMistColor);
      uniforms.uGroundMistIntensity.value = state.groundMistIntensity;
      uniforms.uGroundMistMaxElevation.value = state.groundMistMaxElevation;
      uniforms.uGroundMistThickness.value = state.groundMistThickness;
      uniforms.uIndirectFillScale.value = state.indirectFillScale;
    },
    getMaterials: () => [material, transitionMaterial],
    update: (elapsed: number) => {
      uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      material.dispose();
      transitionMaterial.dispose();
      sharedAtlas.release();
    },
  };
}