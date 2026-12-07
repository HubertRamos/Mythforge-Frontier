import * as THREE from 'three';

export const TERRAIN_ATLAS_COLS = 4;
export const TERRAIN_TILE_RES = 128;
export const TERRAIN_ATLAS_RES = TERRAIN_ATLAS_COLS * TERRAIN_TILE_RES; // 512x512

export type WorldTerrainMaterialMode = 'quadtree' | 'voxel';

export interface WorldTerrainMaterialHandle {
  material: THREE.MeshStandardMaterial;
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
  update: (elapsed: number) => void;
  dispose: () => void;
}

interface CachedAtlasBuffers {
  albedo: Uint8Array;
  data: Uint8Array;
}

let cachedBuffers: CachedAtlasBuffers | null = null;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  const n = Math.round(v * 255);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function hashPeriodic2D(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smooth(fx - ix);
  const ty = smooth(fy - iy);

  const n00 = hashPeriodic2D(ix, iy, period, seed);
  const n10 = hashPeriodic2D(ix + 1, iy, period, seed);
  const n01 = hashPeriodic2D(ix, iy + 1, period, seed);
  const n11 = hashPeriodic2D(ix + 1, iy + 1, period, seed);

  return lerp(lerp(n00, n10, tx), lerp(n01, n11, tx), ty);
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicValueNoise(u, v, p, seed + i * 131);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/**
 * Periodic Worley / cellular distance helper returning [f1, edgeDist, cellId].
 */
function periodicWorley(u: number, v: number, cells: number, seed: number): [number, number, number] {
  const fx = u * cells;
  const fy = v * cells;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);

  let d1 = 99;
  let d2 = 99;
  let bestId = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = 0.18 + 0.64 * hashPeriodic2D(cx, cy, cells, seed);
      const jy = 0.18 + 0.64 * hashPeriodic2D(cx, cy, cells, seed + 59);
      const px = cx + jx - fx;
      const py = cy + jy - fy;
      const dist = Math.hypot(px, py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestId = hashPeriodic2D(cx, cy, cells, seed + 173);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return [d1, d2 - d1, bestId];
}

interface TilePixelSample {
  r: number;
  g: number;
  b: number;
  height: number;
  roughness: number;
  ao: number;
}

function sampleProceduralTile(tileIdx: number, u: number, v: number): TilePixelSample {
  const TWO_PI = Math.PI * 2;
  const nCoarse = periodicFbm(u, v, 6, 3, 101 + tileIdx * 37);
  const nFine = periodicFbm(u, v, 16, 2, 409 + tileIdx * 53);

  switch (tileIdx) {
    case 0: {
      // 0: Stylized RPG Grass / Meadow Turf (directional tufts + warm/cool pockets)
      const tuft = periodicValueNoise(u * 2.4 + nCoarse * 0.25, v * 0.8, 12, 19);
      const blade = periodicValueNoise(u * 4.0 + tuft * 0.2, v * 1.4, 20, 43);
      const patch = nCoarse * 0.6 + tuft * 0.4;
      const h = 0.35 + blade * 0.45 + nFine * 0.2;
      return {
        r: 0.45 + patch * 0.2 + blade * 0.16,
        g: 0.56 + patch * 0.22 + blade * 0.18,
        b: 0.41 + patch * 0.14 + nFine * 0.08,
        height: h,
        roughness: 0.88 - blade * 0.08,
        ao: 0.72 + h * 0.28,
      };
    }
    case 1: {
      // 1: Rich Soil / Moist Loam (organic horizontal earth strata + root fibers + fine grit)
      const strata = Math.sin((v * 4.0 + nCoarse * 0.9) * TWO_PI) * 0.5 + 0.5;
      const grit = periodicValueNoise(u, v, 24, 211);
      const fiber = periodicValueNoise(u * 2.2 + nFine * 0.25, v * 0.9, 14, 257);
      const h = 0.32 + strata * 0.32 + fiber * 0.22 + grit * 0.14;
      const shade = 0.44 + strata * 0.14 + fiber * 0.1 + grit * 0.08;
      return {
        r: shade + 0.05,
        g: shade - 0.02,
        b: shade - 0.08,
        height: h,
        roughness: 0.92 - grit * 0.08,
        ao: 0.64 + strata * 0.22 + fiber * 0.14,
      };
    }
    case 2: {
      // 2: Coastal / Desert Sand (gentle wind ripples + fine quartz speckle)
      const ripple = Math.sin((u * 4 + v * 1.5 + nCoarse * 1.2) * TWO_PI) * 0.5 + 0.5;
      const grain = periodicValueNoise(u, v, 32, 317);
      const h = 0.38 + ripple * 0.38 + grain * 0.24;
      return {
        r: 0.58 + ripple * 0.11 + grain * 0.06,
        g: 0.54 + ripple * 0.1 + grain * 0.05,
        b: 0.46 + ripple * 0.08 + grain * 0.04,
        height: h,
        roughness: 0.86 - grain * 0.08,
        ao: 0.8 + ripple * 0.2,
      };
    }
    case 3: {
      // 3: Wetland Mud / Peat (glossy wet hollows + dark reed loam)
      const puddle = smooth(clamp01((nCoarse - 0.38) * 2.6));
      const fiber = periodicValueNoise(u * 2.5 + nFine * 0.3, v * 1.2, 16, 449);
      const h = 0.55 - puddle * 0.38 + fiber * 0.15;
      return {
        r: 0.42 + (1 - puddle) * 0.14 + fiber * 0.08,
        g: 0.44 + (1 - puddle) * 0.13 + fiber * 0.1,
        b: 0.39 + (1 - puddle) * 0.1 + fiber * 0.06,
        height: h,
        roughness: lerp(0.84, 0.28, puddle),
        ao: 0.68 + h * 0.3,
      };
    }
    case 4: {
      // 4: River Cobble / Coarse Gravel (rounded Worley river stones + sandy mortar)
      const [, edge, cid] = periodicWorley(u + nCoarse * 0.04, v + nFine * 0.04, 5, 503);
      const stoneMask = smooth(clamp01((edge - 0.055) * 7.5));
      const tone = 0.5 + (cid - 0.5) * 0.28 + nFine * 0.14;
      const h = lerp(0.16, 0.88, stoneMask) + nFine * 0.1;
      return {
        r: lerp(0.36, tone + 0.04, stoneMask),
        g: lerp(0.35, tone + 0.02, stoneMask),
        b: lerp(0.33, tone - 0.01, stoneMask),
        height: h,
        roughness: lerp(0.92, 0.66 - cid * 0.12, stoneMask),
        ao: lerp(0.45, 1.0, stoneMask),
      };
    }
    case 5: {
      // 5: Sedimentary Limestone Strata (layered bands + vertical weathered joints)
      const strata = Math.sin((v * 5 + nCoarse * 0.75) * TWO_PI) * 0.5 + 0.5;
      const joint = Math.abs(Math.sin((u * 2 + nCoarse * 0.45) * TWO_PI));
      const crack = smooth(clamp01((joint - 0.04) * 14));
      const h = (0.35 + strata * 0.38 + nFine * 0.2) * (0.55 + 0.45 * crack);
      const base = 0.52 + strata * 0.18 + nFine * 0.1;
      return {
        r: (base + 0.04) * (0.65 + 0.35 * crack),
        g: (base + 0.01) * (0.65 + 0.35 * crack),
        b: (base - 0.04) * (0.65 + 0.35 * crack),
        height: h,
        roughness: 0.87 - strata * 0.08,
        ao: (0.62 + strata * 0.35) * (0.55 + 0.45 * crack),
      };
    }
    case 6: {
      // 6: Alpine Granite (angular fractured crystal facets + mica fleck)
      const [, edge, cid] = periodicWorley(u + nFine * 0.03, v + nCoarse * 0.03, 4, 617);
      const facet = smooth(clamp01(edge * 5.2));
      const mica = periodicValueNoise(u, v, 32, 691) > 0.78 ? 0.18 : 0;
      const tone = 0.48 + (cid - 0.5) * 0.2 + nFine * 0.14 + mica;
      const h = 0.25 + facet * 0.6 + nFine * 0.15;
      return {
        r: (tone - 0.02) * (0.72 + 0.28 * facet),
        g: tone * (0.72 + 0.28 * facet),
        b: (tone + 0.04) * (0.72 + 0.28 * facet),
        height: h,
        roughness: 0.82 - mica * 1.1,
        ao: 0.52 + 0.48 * facet,
      };
    }
    case 7: {
      // 7: Wind-Sculpted Alpine Snow & Ice
      const drift = Math.sin((u * 2.5 - v * 1.5 + nCoarse * 1.2) * TWO_PI) * 0.5 + 0.5;
      const sparkle = periodicValueNoise(u, v, 32, 733) > 0.84 ? 0.12 : 0;
      const h = 0.45 + drift * 0.42 + nFine * 0.13;
      return {
        r: 0.64 + drift * 0.14 + sparkle,
        g: 0.68 + drift * 0.13 + sparkle,
        b: 0.74 + drift * 0.12 + sparkle,
        height: h,
        roughness: 0.52 - sparkle * 1.4,
        ao: 0.82 + drift * 0.18,
      };
    }
    case 8: {
      // 8: Volcanic Basalt / Obsidian
      const [, edge, cid] = periodicWorley(u, v, 5, 809);
      const crack = smooth(clamp01((edge - 0.04) * 9));
      const obsidian = cid > 0.72 ? 0.15 : 0;
      const h = 0.22 + crack * 0.58 + nFine * 0.18;
      return {
        r: 0.34 + nFine * 0.12 + (1 - crack) * 0.08,
        g: 0.33 + nFine * 0.11 + (1 - crack) * 0.03,
        b: 0.36 + nFine * 0.12 + obsidian * 0.14,
        height: h,
        roughness: lerp(0.86, 0.36, obsidian * 4),
        ao: 0.48 + 0.52 * crack,
      };
    }
    case 9: {
      // 9: Arid Red Earth / Terracotta Clay (sun-cracked plates)
      const [, edge, cid] = periodicWorley(u + nCoarse * 0.05, v + nFine * 0.05, 4, 911);
      const plate = smooth(clamp01((edge - 0.035) * 11));
      const tone = 0.55 + (cid - 0.5) * 0.16 + nFine * 0.12;
      return {
        r: (tone + 0.14) * (0.64 + 0.36 * plate),
        g: (tone - 0.04) * (0.64 + 0.36 * plate),
        b: (tone - 0.14) * (0.64 + 0.36 * plate),
        height: 0.25 + plate * 0.6 + nFine * 0.15,
        roughness: 0.9,
        ao: 0.45 + 0.55 * plate,
      };
    }
    case 10: {
      // 10: Subterranean Mineral Ore Vein (slate host rock + golden-copper metallic seams)
      const veinField = Math.abs(periodicFbm(u * 1.4, v * 1.4, 5, 3, 1031) - 0.5);
      const vein = smooth(clamp01((0.1 - veinField) * 14));
      const host = 0.36 + nCoarse * 0.14 + nFine * 0.1;
      return {
        r: lerp(host, 0.94, vein),
        g: lerp(host + 0.01, 0.72, vein),
        b: lerp(host + 0.04, 0.34, vein),
        height: 0.35 + nFine * 0.25 + vein * 0.4,
        roughness: lerp(0.84, 0.24, vein),
        ao: 0.62 + nFine * 0.2 + vein * 0.18,
      };
    }
    case 11: {
      // 11: Cavern Crystal / Bioluminescent Crust
      const [w1, edge, cid] = periodicWorley(u, v, 5, 1151);
      const shard = smooth(clamp01((0.36 - w1) * 4.5)) * (cid > 0.42 ? 1 : 0.25);
      const glint = smooth(clamp01((0.18 - edge) * 6)) * shard;
      const base = 0.28 + nCoarse * 0.14;
      return {
        r: lerp(base, 0.32 + glint * 0.35, shard),
        g: lerp(base + 0.04, 0.84 + glint * 0.16, shard),
        b: lerp(base + 0.08, 0.92 + glint * 0.08, shard),
        height: 0.28 + nFine * 0.22 + shard * 0.5,
        roughness: lerp(0.82, 0.22, shard),
        ao: 0.58 + shard * 0.42,
      };
    }
    case 12: {
      // 12: Submerged Reef Algae / Coral Rock
      const [w1, edge, cid] = periodicWorley(u + nCoarse * 0.04, v, 6, 1277);
      const polyp = smooth(clamp01((0.32 - w1) * 5.2));
      const algae = smooth(clamp01((nCoarse - 0.42) * 2.5));
      const h = 0.32 + polyp * 0.44 + clamp01(edge * 2) * 0.24;
      return {
        r: lerp(0.46, cid > 0.68 ? 0.68 : 0.36, algae * 0.65 + polyp * 0.35),
        g: lerp(0.54, 0.7, algae * 0.75 + polyp * 0.25),
        b: lerp(0.46, cid > 0.68 ? 0.56 : 0.42, algae * 0.5 + polyp * 0.3),
        height: h,
        roughness: lerp(0.84, 0.58, algae),
        ao: 0.58 + h * 0.42,
      };
    }
    case 13: {
      // 13: Abyssal Silt & Hydrothermal Mineral Crust
      const wave = Math.sin((u * 3 + v * 1 + nCoarse * 1.1) * TWO_PI) * 0.5 + 0.5;
      const nodule = periodicValueNoise(u, v, 16, 1399) > 0.74 ? 1 : 0;
      const h = 0.35 + wave * 0.35 + nodule * 0.28;
      return {
        r: lerp(0.44 + wave * 0.12, 0.78, nodule * 0.65),
        g: lerp(0.49 + wave * 0.12, 0.64, nodule * 0.65),
        b: lerp(0.55 + wave * 0.1, 0.42, nodule * 0.65),
        height: h,
        roughness: lerp(0.88, 0.46, nodule),
        ao: 0.68 + h * 0.3,
      };
    }
    case 14:
    default: {
      // 14 / 15: Deep Slate / Metamorphic Bedrock
      const lamina = Math.sin((v * 7 + u * 1 + nCoarse * 0.6) * TWO_PI) * 0.5 + 0.5;
      const cleavage = smooth(clamp01((Math.abs(Math.sin((u * 3 + v * 2 + nCoarse) * TWO_PI)) - 0.05) * 12));
      const tone = 0.36 + lamina * 0.16 + nFine * 0.1;
      const h = (0.3 + lamina * 0.42 + nFine * 0.22) * (0.6 + 0.4 * cleavage);
      return {
        r: tone * (0.7 + 0.3 * cleavage),
        g: (tone + 0.02) * (0.7 + 0.3 * cleavage),
        b: (tone + 0.06) * (0.7 + 0.3 * cleavage),
        height: h,
        roughness: 0.78 - lamina * 0.1,
        ao: 0.52 + 0.48 * cleavage,
      };
    }
  }
}

function getAtlasPixelBuffers(): CachedAtlasBuffers {
  if (cachedBuffers) return cachedBuffers;

  const size = TERRAIN_ATLAS_RES;
  const tileRes = TERRAIN_TILE_RES;
  const albedo = new Uint8Array(size * size * 4);
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(tileRes * tileRes);

  for (let tileIdx = 0; tileIdx < 16; tileIdx++) {
    const col = tileIdx % TERRAIN_ATLAS_COLS;
    const row = Math.floor(tileIdx / TERRAIN_ATLAS_COLS);
    const ox = col * tileRes;
    const oy = row * tileRes;

    // Pass 1: synthesize tile albedo, roughness, AO, and heightfield
    for (let y = 0; y < tileRes; y++) {
      const v = y / tileRes;
      for (let x = 0; x < tileRes; x++) {
        const u = x / tileRes;
        const s = sampleProceduralTile(tileIdx, u, v);
        heights[y * tileRes + x] = s.height;

        const px = ((oy + y) * size + (ox + x)) * 4;
        albedo[px] = clampByte(s.r);
        albedo[px + 1] = clampByte(s.g);
        albedo[px + 2] = clampByte(s.b);
        albedo[px + 3] = 255;

        data[px + 2] = clampByte(s.roughness);
        data[px + 3] = clampByte(s.ao);
      }
    }

    // Pass 2: compute periodic central-difference tangent normal (RG) inside tile
    for (let y = 0; y < tileRes; y++) {
      const ym = (y - 1 + tileRes) % tileRes;
      const yp = (y + 1) % tileRes;
      for (let x = 0; x < tileRes; x++) {
        const xm = (x - 1 + tileRes) % tileRes;
        const xp = (x + 1) % tileRes;
        const dhx = (heights[y * tileRes + xm] - heights[y * tileRes + xp]) * 2.2;
        const dhy = (heights[ym * tileRes + x] - heights[yp * tileRes + x]) * 2.2;
        const nx = clamp01(dhx * 0.5 + 0.5);
        const ny = clamp01(dhy * 0.5 + 0.5);
        const px = ((oy + y) * size + (ox + x)) * 4;
        data[px] = clampByte(nx);
        data[px + 1] = clampByte(ny);
      }
    }
  }

  cachedBuffers = { albedo, data };
  return cachedBuffers;
}

/**
 * Generates shared procedural PBR terrain atlas textures (works identically in headless Node & WebGL).
 */
export function createTerrainAtlasTexturePair(maxAnisotropy = 1): {
  albedoAtlas: THREE.DataTexture;
  dataAtlas: THREE.DataTexture;
} {
  const { albedo, data } = getAtlasPixelBuffers();

  const albedoAtlas = new THREE.DataTexture(
    albedo,
    TERRAIN_ATLAS_RES,
    TERRAIN_ATLAS_RES,
    THREE.RGBAFormat,
  );
  albedoAtlas.colorSpace = THREE.SRGBColorSpace;
  albedoAtlas.wrapS = THREE.ClampToEdgeWrapping;
  albedoAtlas.wrapT = THREE.ClampToEdgeWrapping;
  albedoAtlas.minFilter = THREE.LinearMipmapLinearFilter;
  albedoAtlas.magFilter = THREE.LinearFilter;
  albedoAtlas.generateMipmaps = true;
  albedoAtlas.anisotropy = Math.max(1, maxAnisotropy);
  albedoAtlas.needsUpdate = true;

  const dataAtlas = new THREE.DataTexture(
    data,
    TERRAIN_ATLAS_RES,
    TERRAIN_ATLAS_RES,
    THREE.RGBAFormat,
  );
  dataAtlas.colorSpace = THREE.NoColorSpace;
  dataAtlas.wrapS = THREE.ClampToEdgeWrapping;
  dataAtlas.wrapT = THREE.ClampToEdgeWrapping;
  dataAtlas.minFilter = THREE.LinearMipmapLinearFilter;
  dataAtlas.magFilter = THREE.LinearFilter;
  dataAtlas.generateMipmaps = true;
  dataAtlas.anisotropy = Math.max(1, maxAnisotropy);
  dataAtlas.needsUpdate = true;

  return { albedoAtlas, dataAtlas };
}

/**
 * Creates a PBR-extended stylized world terrain material using Three.js `onBeforeCompile`
 * and world-space seamless multi-material blending (`aTerrainData`).
 * Shared across Quadtree LOD terrain and 16x16x16 Voxel chunks for zero visual seam on LOD handoff.
 */
export function createWorldTerrainMaterial(options: {
  mode: WorldTerrainMaterialMode;
  maxAnisotropy?: number;
}): WorldTerrainMaterialHandle {
  const { albedoAtlas, dataAtlas } = createTerrainAtlasTexturePair(options.maxAnisotropy ?? 1);
  const isVoxelMode = options.mode === 'voxel';

  const uniforms = {
    uTerrainAlbedoAtlas: { value: albedoAtlas },
    uTerrainDataAtlas: { value: dataAtlas },
    uTime: { value: 0 },
    uIsVoxelMode: { value: isVoxelMode ? 1.0 : 0.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTerrainAlbedoAtlas = uniforms.uTerrainAlbedoAtlas;
    shader.uniforms.uTerrainDataAtlas = uniforms.uTerrainDataAtlas;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uIsVoxelMode = uniforms.uIsVoxelMode;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTerrainData;
        varying vec4 vTerrainData;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainData = aTerrainData;
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uTerrainAlbedoAtlas;
        uniform sampler2D uTerrainDataAtlas;
        uniform float uTime;
        uniform float uIsVoxelMode;
        varying vec4 vTerrainData;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        vec4 sampleTerrainAtlasTile(sampler2D atlas, float tileIdx, vec2 uv, vec2 duvDx, vec2 duvDy) {
          float idx = clamp(floor(tileIdx + 0.5), 0.0, 15.0);
          float col = mod(idx, 4.0);
          float row = floor(idx / 4.0);
          float pad = 1.0 / 512.0;
          float span = 0.25 - 2.0 * pad;
          vec2 tileOrigin = vec2(col * 0.25 + pad, row * 0.25 + pad);
          vec2 tileUv = tileOrigin + fract(uv) * span;
          return textureGrad(atlas, tileUv, duvDx * span, duvDy * span);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 tAbsN = abs(normalize(vTerrainWorldNormal));
        float tWallMask = smoothstep(0.42, 0.82, 1.0 - tAbsN.y);
        vec2 tTopUv = vTerrainWorldPos.xz * 0.21;
        vec2 tSideUv = (tAbsN.x > tAbsN.z ? vTerrainWorldPos.zy : vTerrainWorldPos.xy) * vec2(0.21, 0.26);
        vec2 tBaseUv = mix(tTopUv, tSideUv, tWallMask);

        // Organic world-space anti-tiling flow offset & subtle macro tint variation (seamless across chunks)
        vec2 tWarp = vec2(
          sin(vTerrainWorldPos.z * 0.037 + vTerrainWorldPos.x * 0.019),
          cos(vTerrainWorldPos.x * 0.041 - vTerrainWorldPos.z * 0.023)
        ) * 0.34;
        vec2 tSampleUv = tBaseUv + tWarp;
        vec2 tDuvDx = dFdx(tSampleUv);
        vec2 tDuvDy = dFdy(tSampleUv);

        float tPrimaryIdx = vTerrainData.x;
        float tSecondaryIdx = vTerrainData.y;
        float tBlend = clamp(vTerrainData.z, 0.0, 1.0);

        // On voxel side walls, transition grass/snow surface overhang smoothly into exposed subsoil/strata
        if (uIsVoxelMode > 0.5 && tWallMask > 0.45) {
          bool isTopCover = (tPrimaryIdx < 0.5) || (abs(tPrimaryIdx - 7.0) < 0.25);
          if (isTopCover) {
            float lip = 1.0 - smoothstep(0.66, 0.86, fract(vTerrainWorldPos.y));
            tBlend = max(tBlend, lip * 0.92);
          }
        }

        vec3 tAlbP = sampleTerrainAtlasTile(uTerrainAlbedoAtlas, tPrimaryIdx, tSampleUv, tDuvDx, tDuvDy).rgb;
        vec3 tAlbS = sampleTerrainAtlasTile(uTerrainAlbedoAtlas, tSecondaryIdx, tSampleUv, tDuvDx, tDuvDy).rgb;
        vec4 tDatP = sampleTerrainAtlasTile(uTerrainDataAtlas, tPrimaryIdx, tSampleUv, tDuvDx, tDuvDy);
        vec4 tDatS = sampleTerrainAtlasTile(uTerrainDataAtlas, tSecondaryIdx, tSampleUv, tDuvDx, tDuvDy);

        vec3 tAlbedoMix = mix(tAlbP, tAlbS, tBlend);
        vec4 tDataMix = mix(tDatP, tDatS, tBlend);

        float macroVar = 0.93 + 0.09 * sin(vTerrainWorldPos.x * 0.029) * cos(vTerrainWorldPos.z * 0.033);
        diffuseColor.rgb *= mix(vec3(1.0), tAlbedoMix * 1.36, 0.76) * macroVar;
        diffuseColor.rgb *= mix(0.76, 1.12, tDataMix.a);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float tWet = clamp(vTerrainData.w, 0.0, 1.0);
        if (vTerrainData.w > 1.0) {
          tWet = 0.0;
        }
        roughnessFactor = clamp(mix(roughnessFactor, tDataMix.b, 0.84) * mix(1.0, 0.36, tWet * 0.78), 0.16, 0.98);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 tNormOffset = tDataMix.rg * 2.0 - 1.0;
        vec3 tPertWorld = mix(
          vec3(tNormOffset.x, 0.0, tNormOffset.y),
          tAbsN.x > tAbsN.z ? vec3(0.0, tNormOffset.y, tNormOffset.x) : vec3(tNormOffset.x, tNormOffset.y, 0.0),
          tWallMask
        );
        normal = normalize(normal + (viewMatrix * vec4(tPertWorld, 0.0)).xyz * 0.38);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vTerrainData.w > 1.01) {
          float eStrength = vTerrainData.w - 1.0;
          float ePulse = 0.86 + 0.14 * sin(uTime * 2.2 + vTerrainWorldPos.x * 0.4 + vTerrainWorldPos.z * 0.4);
          if (abs(tPrimaryIdx - 11.0) < 0.3) {
            float crystMask = smoothstep(0.55, 0.92, tAlbedoMix.b);
            totalEmissiveRadiance += vec3(0.16, 0.76, 0.88) * eStrength * crystMask * ePulse * 1.35;
          } else {
            float emberMask = smoothstep(0.45, 0.85, tAlbedoMix.r);
            totalEmissiveRadiance += vec3(0.88, 0.38, 0.1) * eStrength * emberMask * ePulse;
          }
        }`,
      );
  };

  material.customProgramCacheKey = () => `mythforge-terrain-v1-${options.mode}`;

  return {
    material,
    albedoAtlas,
    dataAtlas,
    update: (elapsed: number) => {
      uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      material.dispose();
      albedoAtlas.dispose();
      dataAtlas.dispose();
    },
  };
}
