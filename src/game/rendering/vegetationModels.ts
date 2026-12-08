import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ALL_VEGETATION_SPECIES, VegetationSpeciesId } from '../world/vegetationCatalog';

export interface SpeciesGeometrySet {
  lod0Bark: THREE.BufferGeometry | null;
  lod0Foliage: THREE.BufferGeometry | null;
  lod1Bark: THREE.BufferGeometry | null;
  lod1Foliage: THREE.BufferGeometry | null;
  lod2Canopy: THREE.BufferGeometry | null;
}

export interface VegetationModelLibrary {
  species: Record<VegetationSpeciesId, SpeciesGeometrySet>;
  barkMaterial: THREE.MeshStandardMaterial;
  foliageMaterial: THREE.MeshStandardMaterial;
  staticFoliageMaterial: THREE.MeshStandardMaterial;
  aquaticSubmergedMaterial: THREE.MeshStandardMaterial;
  aquaticFloatingMaterial: THREE.MeshStandardMaterial;
  rockMaterial: THREE.MeshStandardMaterial;
  lod2Material: THREE.MeshStandardMaterial;
  transitionMaterials: THREE.MeshStandardMaterial[];
  getTransitionMaterial: (steadyMat: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial;
  getMaterials: () => THREE.MeshStandardMaterial[];
  windUniform: { value: number };
  textures: THREE.CanvasTexture[];
  dispose: () => void;
}

function createHashNoise(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createCanvasAlbedoTexture(
  drawFn: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = 128,
): THREE.CanvasTexture {
  // Support pure Node.js unit test environments gracefully without throwing if document is missing
  if (typeof document === 'undefined') {
    const data = new Uint8Array([220, 220, 220, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex as unknown as THREE.CanvasTexture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawFn(ctx, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ensures consistent attributes (position, normal, uv, color) + non-indexed or indexed match,
 * and paints subtle organic vertical AO + sunlight gradient into vertex colors.
 */
function tintAndPreparePart(
  geo: THREE.BufferGeometry,
  bottomHex: number,
  topHex: number,
  jitterStrength = 0.08,
  seedOffset = 1,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.computeVertexNormals();
  const pos = g.attributes.position;
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.25 + 0.5;
      uvs[i * 2 + 1] = pos.getY(i) * 0.25 + 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(0.05, maxY - minY);

  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const cTmp = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / spanY));
    cTmp.copy(cBot).lerp(cTop, t);
    const j = (createHashNoise(i * 1.37 + seedOffset) - 0.5) * jitterStrength;
    colors[i * 3] = Math.max(0.02, Math.min(1, cTmp.r + j));
    colors[i * 3 + 1] = Math.max(0.02, Math.min(1, cTmp.g + j));
    colors[i * 3 + 2] = Math.max(0.02, Math.min(1, cTmp.b + j * 0.6));
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function jitterVertices(geo: THREE.BufferGeometry, amount: number, seed: number): void {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = Math.sin(x * 7.1 + y * 5.3 + z * 9.7 + seed) * 43758.5453;
    const f = (h - Math.floor(h)) * 2 - 1;
    const h2 = Math.cos(x * 11.3 - y * 6.9 + z * 4.1 + seed) * 23421.631;
    const f2 = (h2 - Math.floor(h2)) * 2 - 1;
    pos.setXYZ(i, x + f * amount, y + f2 * amount * 0.65, z + (f - f2) * 0.5 * amount);
  }
  pos.needsUpdate = true;
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) return null;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeBranchSegment(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  rBot: number,
  rTop: number,
  radialSegs: number,
  botHex: number,
  topHex: number,
  seed: number,
): THREE.BufferGeometry {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.max(0.05, Math.hypot(dx, dy, dz));
  const cyl = new THREE.CylinderGeometry(rTop, rBot, len, radialSegs, 1);
  cyl.translate(0, len * 0.5, 0);

  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(x0, y0, z0),
    quat,
    new THREE.Vector3(1, 1, 1),
  );
  cyl.applyMatrix4(mat);
  const out = tintAndPreparePart(cyl, botHex, topHex, 0.06, seed);
  cyl.dispose();
  return out;
}

function makeFoliageCluster(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  detail: number,
  botHex: number,
  topHex: number,
  jitter: number,
  seed: number,
): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  ico.scale(rx, ry, rz);
  jitterVertices(ico, jitter, seed);
  ico.translate(x, y, z);
  const out = tintAndPreparePart(ico, botHex, topHex, 0.08, seed);
  ico.dispose();
  return out;
}

function makeConiferTier(
  yBase: number,
  radius: number,
  height: number,
  radialSegs: number,
  botHex: number,
  topHex: number,
  jitter: number,
  seed: number,
): THREE.BufferGeometry {
  const cone = new THREE.ConeGeometry(radius, height, radialSegs, 2);
  cone.translate(0, yBase + height * 0.5, 0);
  jitterVertices(cone, jitter, seed);
  const out = tintAndPreparePart(cone, botHex, topHex, 0.09, seed);
  cone.dispose();
  return out;
}

function buildOakSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    // Root flare + buried anchor collar (-0.42m so slopes never show floating trunks)
    makeBranchSegment(0, -0.42, 0, 0.08, 2.2, 0.05, 0.66, 0.42, 7, barkHex, barkHex, 1),
    makeBranchSegment(0.08, 2.1, 0.05, -0.1, 4.6, 0.12, 0.42, 0.28, 6, barkHex, barkHex, 2),
    makeBranchSegment(0, 3.3, 0, 1.55, 5.4, 0.75, 0.22, 0.11, 5, barkHex, barkHex, 3),
    makeBranchSegment(-0.05, 3.6, 0.06, -1.45, 5.6, -0.85, 0.21, 0.11, 5, barkHex, barkHex, 4),
    makeBranchSegment(0.02, 3.9, 0.08, 0.25, 5.9, -1.5, 0.19, 0.1, 5, barkHex, barkHex, 5),
    makeBranchSegment(-0.05, 4.1, 0.1, -0.45, 5.8, 1.4, 0.19, 0.1, 5, barkHex, barkHex, 6),
  ];

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0, 6.4, 0, 2.55, 1.85, 2.45, 1, folBot, folTop, 0.28, 11),
    makeFoliageCluster(1.65, 5.6, 0.75, 1.85, 1.45, 1.75, 1, folBot, folTop, 0.24, 12),
    makeFoliageCluster(-1.55, 5.8, -0.85, 1.9, 1.5, 1.8, 1, folBot, folTop, 0.24, 13),
    makeFoliageCluster(0.3, 6.0, -1.55, 1.8, 1.4, 1.75, 1, folBot, folTop, 0.22, 14),
    makeFoliageCluster(-0.5, 5.9, 1.45, 1.75, 1.45, 1.7, 1, folBot, folTop, 0.22, 15),
    makeFoliageCluster(0.15, 7.6, -0.1, 1.95, 1.4, 1.9, 1, folBot, folTop, 0.22, 16),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.42, 0, 0.05, 4.8, 0.05, 0.58, 0.28, 5, barkHex, barkHex, 20),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0, 6.2, 0, 3.1, 2.1, 3.0, 0, folBot, folTop, 0.18, 21),
    makeFoliageCluster(0.5, 7.3, 0.2, 2.1, 1.4, 2.0, 0, folBot, folTop, 0.15, 22),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0, 5.8, 0, 3.4, 2.8, 3.3, 0, folBot, folTop, 0.1, 23),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildPineSet(barkHex: number, folBot: number, folTop: number, narrow = false): SpeciesGeometrySet {
  const hScale = narrow ? 0.92 : 1.05;
  const rScale = narrow ? 0.78 : 1.0;
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.42, 0, 0.05, 5.2 * hScale, 0.04, 0.44 * rScale, 0.24 * rScale, 6, barkHex, barkHex, 31),
    makeBranchSegment(0.05, 5.1 * hScale, 0.04, -0.02, 9.6 * hScale, -0.02, 0.24 * rScale, 0.06, 5, barkHex, barkHex, 32),
  ];

  const tiers = narrow ? 6 : 5;
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const yBase = (2.3 + t * 5.6) * hScale;
    const rad = (2.35 - t * 1.45) * rScale;
    const th = (2.8 - t * 0.9) * hScale;
    folParts.push(makeConiferTier(yBase, rad, th, 7, folBot, folTop, 0.15, 35 + i));
  }

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.42, 0, 0, 6.2 * hScale, 0, 0.42 * rScale, 0.14, 5, barkHex, barkHex, 42),
  ]);
  const lod1Fol = mergeSafe([
    makeConiferTier(2.4 * hScale, 2.3 * rScale, 4.4 * hScale, 6, folBot, folTop, 0.1, 43),
    makeConiferTier(5.2 * hScale, 1.65 * rScale, 4.4 * hScale, 6, folBot, folTop, 0.08, 44),
  ]);
  const lod2 = mergeSafe([
    makeConiferTier(2.0 * hScale, 2.4 * rScale, 7.8 * hScale, 5, folBot, folTop, 0.04, 45),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildTropicalEmergentSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    // Fluted buttress roots + towering main bole
    makeBranchSegment(0, -0.45, 0, 0.04, 4.5, 0.05, 0.85, 0.48, 7, barkHex, barkHex, 51),
    makeBranchSegment(0.04, 4.4, 0.05, -0.06, 8.6, 0.02, 0.48, 0.3, 6, barkHex, barkHex, 52),
    makeBranchSegment(-0.04, 7.4, 0.03, 2.2, 10.1, 1.1, 0.22, 0.1, 5, barkHex, barkHex, 53),
    makeBranchSegment(-0.04, 7.6, 0.03, -2.1, 10.3, -1.0, 0.22, 0.1, 5, barkHex, barkHex, 54),
    makeBranchSegment(-0.05, 8.0, 0.02, 0.4, 10.5, -2.0, 0.2, 0.1, 5, barkHex, barkHex, 55),
  ];

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0, 11.2, 0, 3.2, 1.45, 3.1, 1, folBot, folTop, 0.28, 56),
    makeFoliageCluster(2.3, 10.4, 1.1, 2.3, 1.1, 2.2, 1, folBot, folTop, 0.24, 57),
    makeFoliageCluster(-2.2, 10.6, -1.0, 2.35, 1.15, 2.15, 1, folBot, folTop, 0.24, 58),
    makeFoliageCluster(0.45, 10.8, -2.1, 2.1, 1.1, 2.05, 1, folBot, folTop, 0.22, 59),
    makeFoliageCluster(-0.4, 10.5, 1.9, 2.0, 1.05, 2.0, 1, folBot, folTop, 0.22, 60),
    makeFoliageCluster(0, 12.2, 0, 2.2, 1.05, 2.1, 1, folBot, folTop, 0.2, 61),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.45, 0, 0, 9.2, 0, 0.72, 0.28, 5, barkHex, barkHex, 62),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0, 10.9, 0, 4.1, 1.7, 3.9, 0, folBot, folTop, 0.14, 63),
    makeFoliageCluster(0.4, 11.9, -0.2, 2.6, 1.2, 2.5, 0, folBot, folTop, 0.12, 64),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0, 10.6, 0, 4.3, 2.2, 4.1, 0, folBot, folTop, 0.08, 65),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildPalmSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [];
  let px = 0;
  let py = -0.35;
  let pz = 0;
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const t = (i + 1) / segs;
    const nx = Math.sin(t * 1.4) * 0.85;
    const ny = -0.35 + t * 7.8;
    const nz = t * 0.35;
    barkParts.push(
      makeBranchSegment(px, py, pz, nx, ny, nz, 0.32 - t * 0.14, 0.3 - t * 0.15, 6, barkHex, barkHex, 70 + i),
    );
    px = nx;
    py = ny;
    pz = nz;
  }

  const folParts: THREE.BufferGeometry[] = [];
  const frondCount = 8;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const frond = new THREE.BoxGeometry(0.42, 0.07, 2.75, 1, 1, 4);
    const pos = frond.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const z = pos.getZ(k) + 1.38; // 0 .. 2.75 outward
      const droop = z * 0.25 - z * z * 0.22;
      const taper = 1 - (z / 2.9) * 0.72;
      pos.setXYZ(k, pos.getX(k) * taper, pos.getY(k) + droop, z);
    }
    pos.needsUpdate = true;
    frond.rotateY(ang);
    frond.translate(px, py, pz);
    folParts.push(tintAndPreparePart(frond, folBot, folTop, 0.08, 80 + f));
    frond.dispose();
  }

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.35, 0, px, py, pz, 0.28, 0.14, 5, barkHex, barkHex, 90),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(px, py + 0.15, pz, 2.4, 0.72, 2.4, 0, folBot, folTop, 0.16, 91),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(px, py + 0.1, pz, 2.5, 0.85, 2.5, 0, folBot, folTop, 0.08, 92),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildAcaciaSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.4, 0, 0.15, 2.8, 0.08, 0.48, 0.3, 6, barkHex, barkHex, 101),
    makeBranchSegment(0.15, 2.7, 0.08, 1.45, 5.2, 0.65, 0.24, 0.11, 5, barkHex, barkHex, 102),
    makeBranchSegment(0.12, 2.9, 0.06, -1.5, 5.4, -0.45, 0.22, 0.1, 5, barkHex, barkHex, 103),
    makeBranchSegment(0.1, 3.1, 0.08, 0.15, 5.5, -1.35, 0.2, 0.1, 5, barkHex, barkHex, 104),
  ];

  // Wide flat umbrella canopy pads characteristic of savannas
  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0.1, 5.7, 0.1, 3.1, 0.62, 2.9, 1, folBot, folTop, 0.18, 105),
    makeFoliageCluster(1.55, 5.35, 0.7, 2.1, 0.52, 1.95, 1, folBot, folTop, 0.15, 106),
    makeFoliageCluster(-1.55, 5.55, -0.5, 2.15, 0.52, 2.0, 1, folBot, folTop, 0.15, 107),
    makeFoliageCluster(0.2, 6.2, -0.8, 2.2, 0.55, 2.05, 1, folBot, folTop, 0.15, 108),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.4, 0, 0.1, 5.1, 0, 0.44, 0.18, 5, barkHex, barkHex, 109),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0.1, 5.7, 0, 3.8, 0.85, 3.6, 0, folBot, folTop, 0.12, 110),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0.1, 5.6, 0, 4.0, 1.0, 3.8, 0, folBot, folTop, 0.06, 111),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildBirchSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(-0.18, -0.35, 0, -0.42, 4.9, 0.18, 0.24, 0.09, 5, barkHex, barkHex, 121),
    makeBranchSegment(0.15, -0.35, 0.08, 0.46, 5.4, -0.22, 0.22, 0.08, 5, barkHex, barkHex, 122),
    makeBranchSegment(0.4, 3.8, -0.15, 1.05, 5.6, -0.4, 0.11, 0.05, 4, barkHex, barkHex, 123),
  ];

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(-0.45, 5.4, 0.2, 1.45, 1.75, 1.4, 1, folBot, folTop, 0.2, 124),
    makeFoliageCluster(0.55, 6.1, -0.25, 1.55, 1.85, 1.5, 1, folBot, folTop, 0.2, 125),
    makeFoliageCluster(0.05, 6.9, 0.0, 1.3, 1.45, 1.3, 1, folBot, folTop, 0.18, 126),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.35, 0, 0.05, 5.0, 0, 0.26, 0.1, 5, barkHex, barkHex, 127),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0, 6.0, 0, 2.0, 2.3, 1.9, 0, folBot, folTop, 0.12, 128),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0, 5.8, 0, 2.1, 2.4, 2.0, 0, folBot, folTop, 0.06, 129),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildCypressSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    // Flared swamp buttress + leaning tall bole
    makeBranchSegment(0, -0.45, 0, 0.12, 3.6, 0.08, 0.88, 0.36, 7, barkHex, barkHex, 131),
    makeBranchSegment(0.12, 3.5, 0.08, -0.05, 7.2, -0.05, 0.36, 0.18, 6, barkHex, barkHex, 132),
    makeBranchSegment(0.05, 5.0, 0.02, 1.45, 6.8, 0.85, 0.16, 0.07, 5, barkHex, barkHex, 133),
    makeBranchSegment(0.02, 5.3, 0.0, -1.35, 7.1, -0.75, 0.16, 0.07, 5, barkHex, barkHex, 134),
  ];

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0, 7.7, 0, 2.4, 1.5, 2.3, 1, folBot, folTop, 0.25, 135),
    makeFoliageCluster(1.5, 6.7, 0.85, 1.55, 1.7, 1.5, 1, folBot, folTop, 0.22, 136),
    makeFoliageCluster(-1.45, 6.9, -0.8, 1.6, 1.75, 1.55, 1, folBot, folTop, 0.22, 137),
    makeFoliageCluster(0.1, 8.7, -0.1, 1.75, 1.15, 1.7, 1, folBot, folTop, 0.2, 138),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.45, 0, 0, 6.8, 0, 0.72, 0.2, 5, barkHex, barkHex, 139),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0, 7.5, 0, 2.75, 2.2, 2.65, 0, folBot, folTop, 0.14, 140),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0, 7.2, 0, 2.9, 2.4, 2.8, 0, folBot, folTop, 0.08, 141),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildJuniperSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.35, 0, 0.45, 1.65, 0.22, 0.36, 0.22, 6, barkHex, barkHex, 151),
    makeBranchSegment(0.45, 1.6, 0.22, -0.25, 3.1, -0.35, 0.22, 0.11, 5, barkHex, barkHex, 152),
    makeBranchSegment(0.4, 1.55, 0.2, 1.35, 2.65, 0.65, 0.16, 0.08, 5, barkHex, barkHex, 153),
  ];

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(-0.3, 3.4, -0.35, 1.45, 0.92, 1.35, 1, folBot, folTop, 0.22, 154),
    makeFoliageCluster(1.4, 2.8, 0.65, 1.15, 0.75, 1.1, 1, folBot, folTop, 0.18, 155),
    makeFoliageCluster(0.35, 4.1, -0.1, 1.1, 0.75, 1.05, 1, folBot, folTop, 0.16, 156),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.35, 0, 0.2, 2.9, 0, 0.34, 0.14, 5, barkHex, barkHex, 157),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0.35, 3.3, 0.05, 1.9, 1.25, 1.75, 0, folBot, folTop, 0.14, 158),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0.3, 3.2, 0, 2.0, 1.35, 1.85, 0, folBot, folTop, 0.08, 159),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function buildGrassClumpSet(botHex: number, topHex: number, tall = false): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  const count = 6;
  const hBase = tall ? 0.85 : 0.65;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (i % 2) * 0.25;
    const h = hBase * (0.78 + (i % 3) * 0.16);
    const blade = new THREE.ConeGeometry(0.11, h, 3, 2);
    blade.translate(0, h * 0.45, 0);
    blade.rotateX(0.22 + (i % 2) * 0.15);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.12, -0.18, Math.sin(ang) * 0.12);
    folParts.push(tintAndPreparePart(blade, botHex, topHex, 0.1, 170 + i));
    blade.dispose();
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildWildflowerSet(stemHex: number, petalA: number, petalB: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [];
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.4;
    const ox = Math.cos(ang) * 0.18;
    const oz = Math.sin(ang) * 0.18;
    const h = 0.36 + (i % 2) * 0.14;
    barkParts.push(makeBranchSegment(ox, -0.15, oz, ox * 1.25, h, oz * 1.25, 0.025, 0.015, 4, stemHex, stemHex, 180 + i));
    const head = new THREE.DodecahedronGeometry(0.11, 0);
    head.scale(1.15, 0.65, 1.15);
    head.translate(ox * 1.25, h + 0.02, oz * 1.25);
    folParts.push(tintAndPreparePart(head, i % 2 === 0 ? petalA : petalB, petalA, 0.12, 190 + i));
    head.dispose();
  }
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildFernSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2;
    const frond = new THREE.BoxGeometry(0.28, 0.04, 0.95, 1, 1, 3);
    const pos = frond.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const z = pos.getZ(k) + 0.48;
      const arch = z * 0.65 - z * z * 0.42;
      const taper = 1 - Math.abs(z / 0.98 - 0.35) * 0.65;
      pos.setXYZ(k, pos.getX(k) * taper, pos.getY(k) + arch, z);
    }
    pos.needsUpdate = true;
    frond.rotateY(ang);
    frond.translate(0, -0.12, 0);
    folParts.push(tintAndPreparePart(frond, botHex, topHex, 0.1, 200 + i));
    frond.dispose();
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildShrubSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.25, 0, 0.18, 0.55, 0.12, 0.11, 0.05, 4, barkHex, barkHex, 210),
    makeBranchSegment(0, -0.25, 0, -0.22, 0.52, -0.14, 0.1, 0.05, 4, barkHex, barkHex, 211),
  ];
  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0, 0.58, 0, 0.85, 0.65, 0.82, 1, folBot, folTop, 0.14, 212),
    makeFoliageCluster(0.45, 0.45, 0.32, 0.58, 0.46, 0.55, 0, folBot, folTop, 0.12, 213),
    makeFoliageCluster(-0.42, 0.48, -0.35, 0.56, 0.48, 0.56, 0, folBot, folTop, 0.12, 214),
  ];
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: mergeSafe([makeFoliageCluster(0, 0.55, 0, 0.95, 0.7, 0.92, 0, folBot, folTop, 0.1, 215)]),
    lod2Canopy: null,
  };
}

function buildReedsSet(cattailHex: number, reedBot: number, reedTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [];
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const ox = Math.cos(ang) * 0.22;
    const oz = Math.sin(ang) * 0.22;
    const h = 1.15 + (i % 3) * 0.24;
    folParts.push(makeBranchSegment(ox, -0.2, oz, ox * 1.45, h, oz * 1.45, 0.04, 0.015, 4, reedBot, reedTop, 220 + i));
    if (i % 2 === 0) {
      barkParts.push(
        makeBranchSegment(ox * 1.38, h - 0.26, oz * 1.38, ox * 1.44, h - 0.04, oz * 1.44, 0.055, 0.052, 5, cattailHex, cattailHex, 226 + i),
      );
    }
  }
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildCactusSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const parts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.28, 0, 0, 2.25, 0, 0.26, 0.23, 7, botHex, topHex, 230),
    makeBranchSegment(0.2, 0.95, 0, 0.62, 1.12, 0, 0.15, 0.14, 6, botHex, topHex, 231),
    makeBranchSegment(0.62, 1.08, 0, 0.62, 1.85, 0, 0.14, 0.13, 6, botHex, topHex, 232),
    makeBranchSegment(-0.2, 1.2, 0.05, -0.56, 1.35, 0.05, 0.14, 0.13, 6, botHex, topHex, 233),
    makeBranchSegment(-0.56, 1.3, 0.05, -0.56, 1.98, 0.05, 0.13, 0.12, 6, botHex, topHex, 234),
  ];
  const merged = mergeSafe(parts);
  return {
    lod0Bark: merged,
    lod0Foliage: null,
    lod1Bark: merged?.clone() ?? null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildBoulderMossySet(rockHex: number, mossHex: number): SpeciesGeometrySet {
  const rockParts: THREE.BufferGeometry[] = [];
  const mainRock = new THREE.DodecahedronGeometry(1.05, 1);
  mainRock.scale(1.25, 0.82, 1.08);
  jitterVertices(mainRock, 0.16, 240);
  mainRock.translate(0, 0.34, 0);
  rockParts.push(tintAndPreparePart(mainRock, rockHex, 0x80858c, 0.08, 240));
  mainRock.dispose();

  const sideRock = new THREE.DodecahedronGeometry(0.62, 0);
  sideRock.scale(1.15, 0.78, 0.95);
  jitterVertices(sideRock, 0.1, 241);
  sideRock.translate(0.95, 0.15, 0.45);
  rockParts.push(tintAndPreparePart(sideRock, rockHex, 0x7a7e84, 0.08, 241));
  sideRock.dispose();

  const mossParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(-0.1, 0.88, 0.05, 0.78, 0.24, 0.72, 0, mossHex, 0x57873f, 0.08, 242),
  ];

  const lod1Rock = mergeSafe([
    (() => {
      const r = new THREE.DodecahedronGeometry(1.15, 0);
      r.scale(1.25, 0.8, 1.1);
      r.translate(0, 0.3, 0);
      const out = tintAndPreparePart(r, rockHex, 0x7e8388, 0.06, 243);
      r.dispose();
      return out;
    })(),
  ]);

  return {
    lod0Bark: mergeSafe(rockParts),
    lod0Foliage: mergeSafe(mossParts),
    lod1Bark: lod1Rock,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildRockClusterSet(rockHex: number, accentHex: number): SpeciesGeometrySet {
  const parts: THREE.BufferGeometry[] = [];
  const specs = [
    { x: 0, y: 0.32, z: 0, sx: 1.1, sy: 0.75, sz: 0.95, s: 250 },
    { x: 0.82, y: 0.18, z: -0.35, sx: 0.65, sy: 0.55, sz: 0.6, s: 251 },
    { x: -0.72, y: 0.15, z: 0.48, sx: 0.58, sy: 0.48, sz: 0.62, s: 252 },
  ];
  for (const sp of specs) {
    const r = new THREE.DodecahedronGeometry(0.9, 0);
    r.scale(sp.sx, sp.sy, sp.sz);
    jitterVertices(r, 0.14, sp.s);
    r.translate(sp.x, sp.y, sp.z);
    parts.push(tintAndPreparePart(r, rockHex, accentHex, 0.09, sp.s));
    r.dispose();
  }
  const merged = mergeSafe(parts);
  return {
    lod0Bark: merged,
    lod0Foliage: null,
    lod1Bark: merged?.clone() ?? null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildFallenLogSet(barkHex: number, mossHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(-1.45, 0.16, 0, 1.55, 0.24, 0.12, 0.36, 0.28, 7, barkHex, barkHex, 260),
    makeBranchSegment(0.45, 0.25, 0.05, 0.95, 0.72, 0.48, 0.12, 0.06, 5, barkHex, barkHex, 261),
  ];
  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(-0.25, 0.45, 0.02, 0.72, 0.16, 0.3, 0, mossHex, 0x52803a, 0.07, 262),
  ];
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildExposedRootsSet(barkHex: number, mossHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeBranchSegment(0, -0.35, 0, 0.05, 0.95, 0.02, 0.56, 0.38, 7, barkHex, barkHex, 270),
    makeBranchSegment(0.2, 0.25, 0.15, 1.15, -0.18, 0.65, 0.2, 0.07, 5, barkHex, barkHex, 271),
    makeBranchSegment(-0.2, 0.22, -0.12, -1.05, -0.2, -0.75, 0.2, 0.07, 5, barkHex, barkHex, 272),
    makeBranchSegment(0.12, 0.2, -0.18, 0.65, -0.18, -1.05, 0.18, 0.06, 5, barkHex, barkHex, 273),
  ];
  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0.1, 0.95, 0.05, 0.38, 0.18, 0.35, 0, mossHex, 0x54823c, 0.07, 274),
  ];
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function makeCurvedRibbonBlade(
  width: number,
  height: number,
  bend: number,
  twist: number,
  botHex: number,
  topHex: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 1, 5);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / Math.max(0.05, height)));
    const taper = 1 - Math.pow(t, 1.45) * 0.85;
    const waveX = Math.sin(t * Math.PI * 2.2 + seed) * width * 0.35;
    const archZ = bend * t * t;
    const ang = twist * t;
    const nx = x * taper * Math.cos(ang) + waveX;
    const nz = x * taper * Math.sin(ang) + archZ;
    pos.setXYZ(i, nx, y, nz);
  }
  pos.needsUpdate = true;
  const out = tintAndPreparePart(geo, botHex, topHex, 0.09, seed);
  geo.dispose();
  return out;
}

function buildKelpGiantSet(stemHex: number, botHex: number, topHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [];
  const folParts: THREE.BufferGeometry[] = [];
  let px = 0;
  let py = -0.25;
  let pz = 0;
  const segs = 7;
  for (let i = 0; i < segs; i++) {
    const t = (i + 1) / segs;
    const nx = Math.sin(t * 4.2) * 0.22;
    const ny = -0.25 + t * 5.4;
    const nz = Math.cos(t * 3.8) * 0.18;
    barkParts.push(makeBranchSegment(px, py, pz, nx, ny, nz, 0.065 - t * 0.03, 0.055 - t * 0.03, 5, stemHex, stemHex, 300 + i));

    // Spiraling undulating kelp fronds + small gas bladder floats
    for (let f = 0; f < 2; f++) {
      const ang = i * 1.45 + f * Math.PI;
      const blade = makeCurvedRibbonBlade(0.32, 1.15, 0.55, 0.9, botHex, topHex, 310 + i * 2 + f);
      blade.rotateX(0.65);
      blade.rotateY(ang);
      blade.translate(nx, ny - 0.15, nz);
      folParts.push(blade);
    }
    px = nx;
    py = ny;
    pz = nz;
  }
  const lod1Fol = mergeSafe([
    makeCurvedRibbonBlade(0.42, 5.2, 0.4, 1.8, botHex, topHex, 330),
    makeCurvedRibbonBlade(0.38, 4.9, -0.35, -1.6, botHex, topHex, 331),
  ]);
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: lod1Fol,
    lod2Canopy: null,
  };
}

function buildSeagrassSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (i % 2) * 0.28;
    const h = 0.65 + (i % 3) * 0.14;
    const blade = makeCurvedRibbonBlade(0.11, h, 0.24 + (i % 2) * 0.12, 0.45, botHex, topHex, 340 + i);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.16, -0.18, Math.sin(ang) * 0.16);
    folParts.push(blade);
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildMacrophyteSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 5; s++) {
    const ang = (s / 5) * Math.PI * 2;
    const ox = Math.cos(ang) * 0.14;
    const oz = Math.sin(ang) * 0.14;
    const h = 0.58 + (s % 3) * 0.12;
    folParts.push(makeBranchSegment(ox, -0.15, oz, ox * 1.4, h, oz * 1.4, 0.025, 0.012, 4, botHex, topHex, 355 + s));
    for (let w = 0; w < 3; w++) {
      const wy = 0.16 + w * 0.17;
      const frond = makeCurvedRibbonBlade(0.14, 0.34, 0.18, 0.6, botHex, topHex, 360 + s * 3 + w);
      frond.rotateX(0.95);
      frond.rotateY(ang + w * 1.1);
      frond.translate(ox * 1.2, wy, oz * 1.2);
      folParts.push(frond);
    }
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildReefAlgaeSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.2;
    const fan = new THREE.CylinderGeometry(0.42, 0.07, 0.85, 6, 2, true, -0.9, 1.8);
    fan.translate(0, 0.42, 0);
    jitterVertices(fan, 0.07, 375 + i);
    fan.rotateX(0.28 + (i % 2) * 0.16);
    fan.rotateY(ang);
    fan.translate(Math.cos(ang) * 0.12, -0.15, Math.sin(ang) * 0.12);
    folParts.push(tintAndPreparePart(fan, botHex, topHex, 0.1, 375 + i));
    fan.dispose();
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function makeNotchedLilyPad(radius: number, padHex: number, rimHex: number, seed: number): THREE.BufferGeometry {
  // Open notched cylinder disc (thetaLength < 2*PI creates natural V-notch of water lilies)
  const pad = new THREE.CylinderGeometry(radius, radius * 0.96, 0.032, 14, 1, false, 0.26, Math.PI * 2 - 0.52);
  const pos = pad.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z) / Math.max(0.05, radius);
    // Subtle upturned giant water-lily rim
    const cup = r > 0.78 ? Math.pow((r - 0.78) / 0.22, 1.5) * 0.055 : 0;
    pos.setY(i, pos.getY(i) + cup);
  }
  pos.needsUpdate = true;
  const out = tintAndPreparePart(pad, padHex, rimHex, 0.06, seed);
  pad.dispose();
  return out;
}

function buildWaterLilySet(padHex: number, flowerHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeNotchedLilyPad(0.56, padHex, 0x6ba64c, 390),
    (() => {
      const p2 = makeNotchedLilyPad(0.38, padHex, 0x629d48, 391);
      p2.rotateY(2.1);
      p2.translate(0.52, -0.005, 0.28);
      return p2;
    })(),
    (() => {
      const p3 = makeNotchedLilyPad(0.32, padHex, 0x5c9644, 392);
      p3.rotateY(-1.3);
      p3.translate(-0.44, -0.006, 0.36);
      return p3;
    })(),
  ];

  // Multi-petal floating blossom resting on primary lily pad
  const folParts: THREE.BufferGeometry[] = [];
  for (let p = 0; p < 7; p++) {
    const a = (p / 7) * Math.PI * 2;
    const petal = new THREE.ConeGeometry(0.065, 0.16, 4);
    petal.rotateX(0.92);
    petal.rotateY(a);
    petal.translate(Math.cos(a) * 0.06, 0.06, Math.sin(a) * 0.06);
    folParts.push(tintAndPreparePart(petal, flowerHex, 0xffffff, 0.06, 395 + p));
    petal.dispose();
  }
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildLotusSet(padHex: number, petalHex: number, centerHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    makeNotchedLilyPad(0.46, padHex, 0x5f9c4a, 410),
    (() => {
      const p2 = makeNotchedLilyPad(0.34, padHex, 0x589444, 411);
      p2.rotateY(1.8);
      p2.translate(-0.38, -0.004, -0.25);
      return p2;
    })(),
  ];
  const folParts: THREE.BufferGeometry[] = [];
  for (let tier = 0; tier < 2; tier++) {
    const count = tier === 0 ? 8 : 6;
    const tilt = tier === 0 ? 0.88 : 0.45;
    const rad = tier === 0 ? 0.09 : 0.055;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + tier * 0.35;
      const petal = new THREE.ConeGeometry(0.068, 0.21, 4);
      petal.rotateX(tilt);
      petal.rotateY(a);
      petal.translate(Math.cos(a) * rad, 0.12 + tier * 0.04, Math.sin(a) * rad);
      folParts.push(tintAndPreparePart(petal, petalHex, 0xffeef4, 0.06, 415 + tier * 10 + i));
      petal.dispose();
    }
  }
  const core = new THREE.SphereGeometry(0.055, 6, 5);
  core.translate(0, 0.17, 0);
  folParts.push(tintAndPreparePart(core, centerHex, 0xfff3a8, 0.05, 435));
  core.dispose();

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildDuckweedSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  const discs = [
    { x: 0, z: 0, r: 0.24 },
    { x: 0.28, z: 0.16, r: 0.18 },
    { x: -0.24, z: 0.2, r: 0.2 },
    { x: 0.15, z: -0.26, r: 0.17 },
    { x: -0.22, z: -0.18, r: 0.16 },
    { x: 0.38, z: -0.08, r: 0.13 },
  ];
  for (let i = 0; i < discs.length; i++) {
    const d = discs[i];
    const disc = new THREE.CylinderGeometry(d.r, d.r * 0.92, 0.022, 7);
    disc.translate(d.x, 0.01, d.z);
    folParts.push(tintAndPreparePart(disc, botHex, topHex, 0.08, 445 + i));
    disc.dispose();
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildCattailClusterSet(spikeHex: number, botHex: number, topHex: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [];
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const ox = Math.cos(ang) * 0.2;
    const oz = Math.sin(ang) * 0.2;
    const h = 1.25 + (i % 3) * 0.22;
    const blade = makeCurvedRibbonBlade(0.085, h, 0.22, 0.2, botHex, topHex, 460 + i);
    blade.rotateY(ang);
    blade.translate(ox, -0.22, oz);
    folParts.push(blade);
    if (i % 2 === 0) {
      folParts.push(makeBranchSegment(ox, -0.2, oz, ox * 1.35, h - 0.05, oz * 1.35, 0.024, 0.014, 4, botHex, topHex, 470 + i));
      barkParts.push(
        makeBranchSegment(ox * 1.28, h - 0.32, oz * 1.28, ox * 1.34, h - 0.07, oz * 1.34, 0.052, 0.048, 6, spikeHex, spikeHex, 480 + i),
      );
    }
  }
  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildMarshSedgeSet(botHex: number, topHex: number): SpeciesGeometrySet {
  const folParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + 0.15;
    const h = 0.85 + (i % 3) * 0.18;
    const blade = makeCurvedRibbonBlade(0.095, h, 0.32, 0.3, botHex, topHex, 495 + i);
    blade.rotateX(0.18);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.14, -0.2, Math.sin(ang) * 0.14);
    folParts.push(blade);
  }
  return {
    lod0Bark: null,
    lod0Foliage: mergeSafe(folParts),
    lod1Bark: null,
    lod1Foliage: null,
    lod2Canopy: null,
  };
}

function buildMangroveRootSet(barkHex: number, folBot: number, folTop: number): SpeciesGeometrySet {
  const barkParts: THREE.BufferGeometry[] = [
    // Elevated trunk supported by arched aerial stilt roots descending into shallow water/mud
    makeBranchSegment(0, 1.05, 0, 0.08, 3.25, 0.05, 0.34, 0.2, 6, barkHex, barkHex, 510),
    makeBranchSegment(0.08, 2.7, 0.05, 1.05, 3.85, 0.55, 0.15, 0.07, 5, barkHex, barkHex, 511),
    makeBranchSegment(0.05, 2.8, 0.04, -0.95, 3.9, -0.6, 0.14, 0.07, 5, barkHex, barkHex, 512),
  ];
  // 5 arched aerial stilt roots
  for (let r = 0; r < 5; r++) {
    const ang = (r / 5) * Math.PI * 2 + 0.3;
    const kx = Math.cos(ang) * 0.65;
    const kz = Math.sin(ang) * 0.65;
    const fx = Math.cos(ang) * 1.15;
    const fz = Math.sin(ang) * 1.15;
    barkParts.push(makeBranchSegment(0, 1.25, 0, kx, 0.72, kz, 0.12, 0.085, 5, barkHex, barkHex, 515 + r * 2));
    barkParts.push(makeBranchSegment(kx, 0.72, kz, fx, -0.45, fz, 0.085, 0.045, 5, barkHex, barkHex, 516 + r * 2));
  }

  const folParts: THREE.BufferGeometry[] = [
    makeFoliageCluster(0, 4.1, 0, 1.85, 1.05, 1.75, 1, folBot, folTop, 0.2, 530),
    makeFoliageCluster(1.05, 3.9, 0.55, 1.15, 0.8, 1.1, 0, folBot, folTop, 0.16, 531),
    makeFoliageCluster(-0.95, 3.95, -0.55, 1.1, 0.8, 1.05, 0, folBot, folTop, 0.16, 532),
  ];

  const lod1Bark = mergeSafe([
    makeBranchSegment(0, -0.4, 0, 0, 3.2, 0, 0.42, 0.16, 5, barkHex, barkHex, 535),
  ]);
  const lod1Fol = mergeSafe([
    makeFoliageCluster(0, 4.0, 0, 2.0, 1.15, 1.9, 0, folBot, folTop, 0.12, 536),
  ]);
  const lod2 = mergeSafe([
    makeFoliageCluster(0, 3.9, 0, 2.1, 1.3, 2.0, 0, folBot, folTop, 0.08, 537),
  ]);

  return {
    lod0Bark: mergeSafe(barkParts),
    lod0Foliage: mergeSafe(folParts),
    lod1Bark,
    lod1Foliage: lod1Fol,
    lod2Canopy: lod2,
  };
}

function attachWindSwayShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
  swayAmp: number,
  swayFreq: number,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader =
      `uniform float uWindTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float heightWeight = clamp(transformed.y * 0.25, 0.0, 2.2);
        #ifdef USE_INSTANCING
          vec3 instWorld = vec3(
            modelMatrix[3][0] + instanceMatrix[3][0],
            modelMatrix[3][1] + instanceMatrix[3][1],
            modelMatrix[3][2] + instanceMatrix[3][2]
          );
        #else
          vec3 instWorld = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
        #endif
        float phase = instWorld.x * 0.37 + instWorld.z * 0.43 + transformed.x * 0.7;
        float gust = sin(uWindTime * ${swayFreq.toFixed(2)} + phase) + 0.35 * sin(uWindTime * ${(swayFreq * 1.9).toFixed(2)} + phase * 1.7);
        transformed.x += gust * ${swayAmp.toFixed(4)} * heightWeight;
        transformed.z += cos(uWindTime * ${(swayFreq * 0.85).toFixed(2)} + phase) * ${(swayAmp * 0.65).toFixed(4)} * heightWeight;
        `,
      );
  };
  mat.customProgramCacheKey = () => `flora_wind_${swayAmp}_${swayFreq}`;
}

function attachFloatingBobShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader =
      `uniform float uWindTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 instWorld = vec3(
            modelMatrix[3][0] + instanceMatrix[3][0],
            modelMatrix[3][1] + instanceMatrix[3][1],
            modelMatrix[3][2] + instanceMatrix[3][2]
          );
        #else
          vec3 instWorld = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
        #endif
        float phase = instWorld.x * 0.24 + instWorld.z * 0.29;
        transformed.y += sin(uWindTime * 1.55 + phase) * 0.028;
        `,
      );
  };
  mat.customProgramCacheKey = () => 'flora_floating_bob_v1';
}

function createVegetationTransitionClone(
  steadyMat: THREE.MeshStandardMaterial,
  tag: string,
): THREE.MeshStandardMaterial {
  const cloneMat = steadyMat.clone();
  const revealUniform = { value: 1.0 };
  const prevCompile = steadyMat.onBeforeCompile;
  const prevKey = steadyMat.customProgramCacheKey;

  cloneMat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(cloneMat, shader, renderer);
    }
    shader.uniforms.uVegRevealProgress = revealUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uVegRevealProgress;
        float vegBayer4x4(vec2 fragCoord) {
          int x = int(mod(fragCoord.x, 4.0));
          int y = int(mod(fragCoord.y, 4.0));
          int idx = x + y * 4;
          float b = float(
            (idx == 0) ? 0 : (idx == 1) ? 8 : (idx == 2) ? 2 : (idx == 3) ? 10 :
            (idx == 4) ? 12 : (idx == 5) ? 4 : (idx == 6) ? 14 : (idx == 7) ? 6 :
            (idx == 8) ? 3 : (idx == 9) ? 11 : (idx == 10) ? 1 : (idx == 11) ? 9 :
            (idx == 12) ? 15 : (idx == 13) ? 7 : (idx == 14) ? 13 : 5
          );
          return (b + 0.5) / 16.0;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `if (uVegRevealProgress < 0.995) {
          if (uVegRevealProgress <= 0.002 || uVegRevealProgress < vegBayer4x4(gl_FragCoord.xy)) {
            discard;
          }
        }
        #include <color_fragment>`,
      );
  };

  cloneMat.customProgramCacheKey = () => {
    const base = prevKey ? prevKey.call(cloneMat) : tag;
    return `${base}__veg_bayer_v1`;
  };

  cloneMat.onBeforeRender = (_renderer, _scene, _camera, _geo, object) => {
    const p = object.userData.revealProgress;
    revealUniform.value = typeof p === 'number' ? Math.max(0, Math.min(1, p)) : 1.0;
  };

  return cloneMat;
}

export function createVegetationModelLibrary(maxAnisotropy = 4): VegetationModelLibrary {
  const windUniform = { value: 0 };

  const barkTex = createCanvasAlbedoTexture((ctx, s) => {
    ctx.fillStyle = '#dadada';
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 4) {
      const shade = 188 + Math.round(createHashNoise(x * 3.1) * 52);
      ctx.fillStyle = `rgb(${shade},${shade - 5},${shade - 10})`;
      ctx.fillRect(x, 0, 3, s);
    }
    for (let i = 0; i < 160; i++) {
      const rx = createHashNoise(i * 7.3) * s;
      const ry = createHashNoise(i * 11.1) * s;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(42,32,24,0.14)' : 'rgba(255,250,242,0.11)';
      ctx.fillRect(rx, ry, 2, 10 + createHashNoise(i) * 14);
    }
  });
  barkTex.anisotropy = Math.min(maxAnisotropy, 4);

  const leafTex = createCanvasAlbedoTexture((ctx, s) => {
    ctx.fillStyle = '#ebebeb';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      const rx = createHashNoise(i * 5.7) * s;
      const ry = createHashNoise(i * 9.3) * s;
      const rad = 4 + createHashNoise(i * 2.1) * 9;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(22,42,20,0.13)';
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  leafTex.anisotropy = Math.min(maxAnisotropy, 4);

  const rockTex = createCanvasAlbedoTexture((ctx, s) => {
    ctx.fillStyle = '#dfdfdf';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const rx = createHashNoise(i * 4.3) * s;
      const ry = createHashNoise(i * 8.9) * s;
      const rw = 4 + createHashNoise(i * 1.7) * 14;
      const rh = 3 + createHashNoise(i * 2.9) * 11;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(35,35,38,0.13)' : 'rgba(255,255,255,0.14)';
      ctx.fillRect(rx, ry, rw, rh);
    }
  });
  rockTex.anisotropy = Math.min(maxAnisotropy, 4);

  const barkMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkTex,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });

  const foliageMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  attachWindSwayShader(foliageMaterial, windUniform, 0.055, 1.55);

  const staticFoliageMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const aquaticSubmergedMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  attachWindSwayShader(aquaticSubmergedMaterial, windUniform, 0.095, 1.2);

  const aquaticFloatingMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: leafTex,
    vertexColors: true,
    roughness: 0.48,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  attachFloatingBobShader(aquaticFloatingMaterial, windUniform);

  const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: rockTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
  });

  const lod2Material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
  });

  // Build neutral white-tinted foliage base on species when regional instanceColor tints it,
  // or build rich organic baked gradients directly with subtle white headroom so instanceColor multiplies cleanly!
  const species: Record<VegetationSpeciesId, SpeciesGeometrySet> = {
    oak_ancient: buildOakSet(0xffffff, 0xb2cbb2, 0xffffff),
    pine_tall: buildPineSet(0xffffff, 0xa2bca2, 0xffffff, false),
    spruce_boreal: buildPineSet(0xffffff, 0x9cb8b0, 0xffffff, true),
    tropical_emergent: buildTropicalEmergentSet(0xffffff, 0xacceac, 0xffffff),
    coastal_palm: buildPalmSet(0xffffff, 0xb3d4ac, 0xffffff),
    acacia_savanna: buildAcaciaSet(0xffffff, 0xbcc79a, 0xffffff),
    birch_silver: buildBirchSet(0xffffff, 0xbccf9f, 0xffffff),
    cypress_wetland: buildCypressSet(0xffffff, 0xa2bda0, 0xffffff),
    juniper_gnarled: buildJuniperSet(0xffffff, 0xaabaa0, 0xffffff),
    grass_lush: buildGrassClumpSet(0x88b582, 0xffffff, false),
    grass_dry: buildGrassClumpSet(0xaba078, 0xffffff, false),
    wildflower_cluster: buildWildflowerSet(0x528f36, 0xffffff, 0xfcd2df),
    fern_broad: buildFernSet(0x88b885, 0xffffff),
    shrub_berry: buildShrubSet(0xffffff, 0x99ba94, 0xffffff),
    wetland_reeds: buildReedsSet(0x755237, 0x8cb07a, 0xffffff),
    desert_cactus: buildCactusSet(0x96bf8a, 0xffffff),
    boulder_mossy: buildBoulderMossySet(0xb0b5bc, 0x96c48a),
    rock_cluster: buildRockClusterSet(0xb8b4ac, 0xffffff),
    fallen_log: buildFallenLogSet(0xffffff, 0x96c289),
    exposed_roots: buildExposedRootsSet(0xffffff, 0x96c289),
    kelp_giant: buildKelpGiantSet(0x8cad78, 0x98bf8a, 0xffffff),
    seagrass_meadow: buildSeagrassSet(0x7eb88c, 0xffffff),
    freshwater_macrophyte: buildMacrophyteSet(0x7eb88c, 0xffffff),
    reef_algae: buildReefAlgaeSet(0xbe858d, 0xffffff),
    water_lily: buildWaterLilySet(0x8ecc88, 0xffffff),
    lotus_blossom: buildLotusSet(0x8ecc88, 0xffffff, 0xffec88),
    duckweed_mat: buildDuckweedSet(0xa2cc86, 0xffffff),
    cattail_reed_cluster: buildCattailClusterSet(0xffffff, 0x8bb67e, 0xffffff),
    marsh_sedge: buildMarshSedgeSet(0x94b67b, 0xffffff),
    mangrove_root: buildMangroveRootSet(0xffffff, 0x9ecc9b, 0xffffff),
  };

  const steadyMaterials = [
    barkMaterial,
    foliageMaterial,
    staticFoliageMaterial,
    aquaticSubmergedMaterial,
    aquaticFloatingMaterial,
    rockMaterial,
    lod2Material,
  ];
  const transitionMap = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const transitionMaterials: THREE.MeshStandardMaterial[] = [];
  steadyMaterials.forEach((mat, idx) => {
    const tMat = createVegetationTransitionClone(mat, `veg_${idx}`);
    transitionMap.set(mat, tMat);
    transitionMaterials.push(tMat);
  });

  const textures = [barkTex, leafTex, rockTex];

  return {
    species,
    barkMaterial,
    foliageMaterial,
    staticFoliageMaterial,
    aquaticSubmergedMaterial,
    aquaticFloatingMaterial,
    rockMaterial,
    lod2Material,
    transitionMaterials,
    getTransitionMaterial: (steadyMat: THREE.MeshStandardMaterial) =>
      transitionMap.get(steadyMat) ?? steadyMat,
    getMaterials: () => [...steadyMaterials, ...transitionMaterials],
    windUniform,
    textures,
    dispose: () => {
      for (const sp of ALL_VEGETATION_SPECIES) {
        const set = species[sp.id];
        set.lod0Bark?.dispose();
        set.lod0Foliage?.dispose();
        set.lod1Bark?.dispose();
        set.lod1Foliage?.dispose();
        set.lod2Canopy?.dispose();
      }
      for (const m of steadyMaterials) m.dispose();
      for (const m of transitionMaterials) m.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
