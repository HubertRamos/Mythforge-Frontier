import * as THREE from 'three';

export type VisibilityCullReason = 'visible' | 'frustum' | 'occluded';

export interface OcclusionMetricsSnapshot {
  terrainSectionsFrustumCulled: number;
  terrainSectionsOcclusionCulled: number;
  quadNodesFrustumCulled: number;
  quadNodesOcclusionCulled: number;
  vegSlotsFrustumCulled: number;
  vegSlotsOcclusionCulled: number;
  vegUnderstoryCulled: number;
  vegAquaticCulled: number;
  buildingsFrustumCulled: number;
  buildingsOcclusionCulled: number;
  settlementsFrustumCulled: number;
  settlementsOcclusionCulled: number;
  faunaFrustumCulled: number;
  faunaOcclusionCulled: number;
  waterSectorsFrustumCulled: number;
  waterSectorsOcclusionCulled: number;
  dropsCulled: number;
  cullingCpuMs: number;
  cacheHitFrames: number;
  hzbOccludersRasterized: number;
  greedyTrianglesSaved: number;
  greedyRawFaces: number;
  greedyMergedQuads: number;
}

export interface OccluderQuadSpec {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  x3: number;
  y3: number;
  z3: number;
}

const HZB_W0 = 64;
const HZB_H0 = 36;
const MIP_WIDTHS = [64, 32, 16, 8, 4] as const;
const MIP_HEIGHTS = [36, 18, 9, 5, 3] as const;
const MIP_COUNT = MIP_WIDTHS.length;

const _vpMat = new THREE.Matrix4();
const _fwdVec = new THREE.Vector3();
const _upVec = new THREE.Vector3();
const _testBox = new THREE.Box3();

const _cornerX = new Float64Array(8);
const _cornerY = new Float64Array(8);
const _cornerZ = new Float64Array(8);

/**
 * Conservative Software Hierarchical Z-Buffer (Max-Depth HZB) + Camera-Dirty Visibility Cache.
 *
 * Guarantees zero visual popping:
 * 1. Occluders (shrunk terrain ridges, solid 4096 rock sections, opaque walls/closed doors) are
 *    rasterized ONLY onto Mip 0 pixels that are 100% covered inside the quad, writing the
 *    conservative maximum NDC depth over each pixel footprint.
 * 2. Coarser mips store MAX(2x2 children), initialized to 1.0 (far plane), so any partially
 *    uncovered region automatically reports depth = 1.0 and refuses culling.
 * 3. Occludees are tested with padded AABBs, near-camera bypass, near-plane bypass, and optional
 *    temporal grace frames for moving creatures.
 */
export class ConservativeVisibilitySystem {
  private readonly hzbMips: Float32Array[];
  private readonly vpElements = new Float64Array(16);

  private camX = Number.NaN;
  private camY = Number.NaN;
  private camZ = Number.NaN;
  private camFwdX = 0;
  private camFwdY = 0;
  private camFwdZ = -1;
  private camUpX = 0;
  private camUpY = 1;
  private camUpZ = 0;
  private camFov = Number.NaN;
  private camAspect = Number.NaN;
  private camNear = 0.5;
  private camFar = 32000;
  private lastWorldRevision = -1;
  private lastUnderground = false;

  private staticCacheValid = false;
  private hzbReady = false;
  private occludersRasterized = 0;
  private totalCacheHitFrames = 0;
  private frameCpuAccumMs = 0;

  private readonly dynamicGraceFrames = new Map<string, number>();

  public readonly metrics: OcclusionMetricsSnapshot = {
    terrainSectionsFrustumCulled: 0,
    terrainSectionsOcclusionCulled: 0,
    quadNodesFrustumCulled: 0,
    quadNodesOcclusionCulled: 0,
    vegSlotsFrustumCulled: 0,
    vegSlotsOcclusionCulled: 0,
    vegUnderstoryCulled: 0,
    vegAquaticCulled: 0,
    buildingsFrustumCulled: 0,
    buildingsOcclusionCulled: 0,
    settlementsFrustumCulled: 0,
    settlementsOcclusionCulled: 0,
    faunaFrustumCulled: 0,
    faunaOcclusionCulled: 0,
    waterSectorsFrustumCulled: 0,
    waterSectorsOcclusionCulled: 0,
    dropsCulled: 0,
    cullingCpuMs: 0,
    cacheHitFrames: 0,
    hzbOccludersRasterized: 0,
    greedyTrianglesSaved: 0,
    greedyRawFaces: 0,
    greedyMergedQuads: 0,
  };

  constructor() {
    this.hzbMips = new Array(MIP_COUNT);
    for (let m = 0; m < MIP_COUNT; m++) {
      const arr = new Float32Array(MIP_WIDTHS[m] * MIP_HEIGHTS[m]);
      arr.fill(1.0);
      this.hzbMips[m] = arr;
    }
  }

  public beginFrame(
    camera: THREE.PerspectiveCamera,
    worldRevision: number,
    isUnderground: boolean,
  ): void {
    const t0 = performance.now();
    camera.updateMatrixWorld();
    camera.getWorldDirection(_fwdVec);
    _upVec.set(0, 1, 0).applyQuaternion(camera.quaternion);

    const movedDistSq = Number.isFinite(this.camX)
      ? (camera.position.x - this.camX) ** 2 +
        (camera.position.y - this.camY) ** 2 +
        (camera.position.z - this.camZ) ** 2
      : Infinity;
    const fwdDot = this.camFwdX * _fwdVec.x + this.camFwdY * _fwdVec.y + this.camFwdZ * _fwdVec.z;
    const upDot = this.camUpX * _upVec.x + this.camUpY * _upVec.y + this.camUpZ * _upVec.z;

    const sameProjection =
      Math.abs(camera.fov - this.camFov) < 1e-4 &&
      Math.abs(camera.aspect - this.camAspect) < 1e-4 &&
      Math.abs(camera.near - this.camNear) < 1e-4 &&
      Math.abs(camera.far - this.camFar) < 1e-4;

    const stationary =
      movedDistSq <= 0.0036 && // <= 6cm
      fwdDot >= 0.99995 &&
      upDot >= 0.99995 &&
      sameProjection &&
      worldRevision === this.lastWorldRevision &&
      isUnderground === this.lastUnderground &&
      this.hzbReady;

    this.staticCacheValid = stationary;

    // Dynamic counters refresh every frame; static counters refresh when cache is rebuilt
    this.metrics.faunaFrustumCulled = 0;
    this.metrics.faunaOcclusionCulled = 0;
    this.metrics.dropsCulled = 0;
    this.frameCpuAccumMs = 0;

    if (stationary) {
      this.totalCacheHitFrames++;
      this.metrics.cacheHitFrames = this.totalCacheHitFrames;
      this.frameCpuAccumMs += performance.now() - t0;
      return;
    }

    this.camX = camera.position.x;
    this.camY = camera.position.y;
    this.camZ = camera.position.z;
    this.camFwdX = _fwdVec.x;
    this.camFwdY = _fwdVec.y;
    this.camFwdZ = _fwdVec.z;
    this.camUpX = _upVec.x;
    this.camUpY = _upVec.y;
    this.camUpZ = _upVec.z;
    this.camFov = camera.fov;
    this.camAspect = camera.aspect;
    this.camNear = camera.near;
    this.camFar = camera.far;
    this.lastWorldRevision = worldRevision;
    this.lastUnderground = isUnderground;

    _vpMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = _vpMat.elements;
    for (let i = 0; i < 16; i++) {
      this.vpElements[i] = e[i];
    }

    this.hzbMips[0].fill(1.0);
    this.occludersRasterized = 0;
    this.hzbReady = false;

    this.metrics.terrainSectionsFrustumCulled = 0;
    this.metrics.terrainSectionsOcclusionCulled = 0;
    this.metrics.quadNodesFrustumCulled = 0;
    this.metrics.quadNodesOcclusionCulled = 0;
    this.metrics.vegSlotsFrustumCulled = 0;
    this.metrics.vegSlotsOcclusionCulled = 0;
    this.metrics.vegUnderstoryCulled = 0;
    this.metrics.vegAquaticCulled = 0;
    this.metrics.buildingsFrustumCulled = 0;
    this.metrics.buildingsOcclusionCulled = 0;
    this.metrics.settlementsFrustumCulled = 0;
    this.metrics.settlementsOcclusionCulled = 0;
    this.metrics.waterSectorsFrustumCulled = 0;
    this.metrics.waterSectorsOcclusionCulled = 0;
    this.metrics.hzbOccludersRasterized = 0;
    this.frameCpuAccumMs += performance.now() - t0;
  }

  public isStaticVisibilityCacheValid(): boolean {
    return this.staticCacheValid;
  }

  public invalidateStaticCache(): void {
    this.lastWorldRevision = -1;
    this.staticCacheValid = false;
  }

  public isHzbReady(): boolean {
    return this.hzbReady;
  }

  public getCameraPosition(): { x: number; y: number; z: number } {
    return { x: this.camX, y: this.camY, z: this.camZ };
  }

  /**
   * Rasterizes a 3D convex quad occluder onto Mip 0 using strict full-pixel coverage
   * (all 4 corners of a Mip 0 texel must fall inside the quad) and conservative max NDC depth.
   */
  public rasterizeOccluderQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
  ): boolean {
    const m = this.vpElements;
    const minW = Math.max(0.5, this.camNear + 0.35);

    const w0 = m[3] * x0 + m[7] * y0 + m[11] * z0 + m[15];
    const w1 = m[3] * x1 + m[7] * y1 + m[11] * z1 + m[15];
    const w2 = m[3] * x2 + m[7] * y2 + m[11] * z2 + m[15];
    const w3 = m[3] * x3 + m[7] * y3 + m[11] * z3 + m[15];
    if (w0 <= minW || w1 <= minW || w2 <= minW || w3 <= minW) {
      return false;
    }

    const invW0 = 1 / w0;
    const invW1 = 1 / w1;
    const invW2 = 1 / w2;
    const invW3 = 1 / w3;

    const sx0 = (m[0] * x0 + m[4] * y0 + m[8] * z0 + m[12]) * invW0;
    const sy0 = (m[1] * x0 + m[5] * y0 + m[9] * z0 + m[13]) * invW0;
    const sz0 = (m[2] * x0 + m[6] * y0 + m[10] * z0 + m[14]) * invW0;

    const sx1 = (m[0] * x1 + m[4] * y1 + m[8] * z1 + m[12]) * invW1;
    const sy1 = (m[1] * x1 + m[5] * y1 + m[9] * z1 + m[13]) * invW1;
    const sz1 = (m[2] * x1 + m[6] * y1 + m[10] * z1 + m[14]) * invW1;

    const sx2 = (m[0] * x2 + m[4] * y2 + m[8] * z2 + m[12]) * invW2;
    const sy2 = (m[1] * x2 + m[5] * y2 + m[9] * z2 + m[13]) * invW2;
    const sz2 = (m[2] * x2 + m[6] * y2 + m[10] * z2 + m[14]) * invW2;

    const sx3 = (m[0] * x3 + m[4] * y3 + m[8] * z3 + m[12]) * invW3;
    const sy3 = (m[1] * x3 + m[5] * y3 + m[9] * z3 + m[13]) * invW3;
    const sz3 = (m[2] * x3 + m[6] * y3 + m[10] * z3 + m[14]) * invW3;

    const minNdcX = Math.min(sx0, sx1, sx2, sx3);
    const maxNdcX = Math.max(sx0, sx1, sx2, sx3);
    const minNdcY = Math.min(sy0, sy1, sy2, sy3);
    const maxNdcY = Math.max(sy0, sy1, sy2, sy3);

    if (maxNdcX < -1 || minNdcX > 1 || maxNdcY < -1 || minNdcY > 1) {
      return false;
    }

    // Check signed area in NDC (allow either winding, normalize edge sign dynamically)
    const area2 = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0);
    if (Math.abs(area2) < 1e-6) {
      return false;
    }
    const sign = area2 > 0 ? 1 : -1;

    const pxMin = Math.max(0, Math.floor((minNdcX * 0.5 + 0.5) * HZB_W0));
    const pxMax = Math.min(HZB_W0 - 1, Math.floor((maxNdcX * 0.5 + 0.5) * HZB_W0));
    const pyMin = Math.max(0, Math.floor((minNdcY * 0.5 + 0.5) * HZB_H0));
    const pyMax = Math.min(HZB_H0 - 1, Math.floor((maxNdcY * 0.5 + 0.5) * HZB_H0));

    if (pxMin > pxMax || pyMin > pyMax) {
      return false;
    }

    // Compute exact affine depth gradient across the planar quad: z(x, y) = A*x + B*y + C
    // Uses triangle (0, 1, 2)
    const invDet = 1 / area2;
    const dzdx = ((sz1 - sz0) * (sy2 - sy0) - (sz2 - sz0) * (sy1 - sy0)) * invDet;
    const dzdy = ((sx1 - sx0) * (sz2 - sz0) - (sx2 - sx0) * (sz1 - sz0)) * invDet;
    const cellNdcW = 2 / HZB_W0;
    const cellNdcH = 2 / HZB_H0;
    const cellDepthPad = Math.abs(dzdx) * (cellNdcW * 0.5) + Math.abs(dzdy) * (cellNdcH * 0.5) + 0.0005;
    const quadMaxZ = Math.max(sz0, sz1, sz2, sz3);
    const quadMinZ = Math.min(sz0, sz1, sz2, sz3);

    const e01x = sx1 - sx0;
    const e01y = sy1 - sy0;
    const e12x = sx2 - sx1;
    const e12y = sy2 - sy1;
    const e23x = sx3 - sx2;
    const e23y = sy3 - sy2;
    const e30x = sx0 - sx3;
    const e30y = sy0 - sy3;

    const mip0 = this.hzbMips[0];
    let wroteAny = false;

    for (let py = pyMin; py <= pyMax; py++) {
      const yLo = (py / HZB_H0) * 2 - 1;
      const yHi = ((py + 1) / HZB_H0) * 2 - 1;
      const yMid = (yLo + yHi) * 0.5;
      const rowOff = py * HZB_W0;

      for (let px = pxMin; px <= pxMax; px++) {
        const xLo = (px / HZB_W0) * 2 - 1;
        const xHi = ((px + 1) / HZB_W0) * 2 - 1;

        // Every corner of the pixel box must lie inside all 4 edges (conservative coverage)
        if (
          !this.pointInQuad(xLo, yLo, sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3, e01x, e01y, e12x, e12y, e23x, e23y, e30x, e30y, sign) ||
          !this.pointInQuad(xHi, yLo, sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3, e01x, e01y, e12x, e12y, e23x, e23y, e30x, e30y, sign) ||
          !this.pointInQuad(xHi, yHi, sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3, e01x, e01y, e12x, e12y, e23x, e23y, e30x, e30y, sign) ||
          !this.pointInQuad(xLo, yHi, sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3, e01x, e01y, e12x, e12y, e23x, e23y, e30x, e30y, sign)
        ) {
          continue;
        }

        const xMid = (xLo + xHi) * 0.5;
        let zVal = sz0 + dzdx * (xMid - sx0) + dzdy * (yMid - sy0) + cellDepthPad;
        if (zVal > quadMaxZ) zVal = quadMaxZ + 0.0005;
        if (zVal < quadMinZ) zVal = quadMinZ;

        const idx = rowOff + px;
        if (zVal < mip0[idx]) {
          mip0[idx] = zVal;
          wroteAny = true;
        }
      }
    }

    if (wroteAny) {
      this.occludersRasterized++;
    }
    return wroteAny;
  }

  private pointInQuad(
    x: number,
    y: number,
    sx0: number,
    sy0: number,
    sx1: number,
    sy1: number,
    sx2: number,
    sy2: number,
    sx3: number,
    sy3: number,
    e01x: number,
    e01y: number,
    e12x: number,
    e12y: number,
    e23x: number,
    e23y: number,
    e30x: number,
    e30y: number,
    sign: number,
  ): boolean {
    if ((e01x * (y - sy0) - e01y * (x - sx0)) * sign < 0) return false;
    if ((e12x * (y - sy1) - e12y * (x - sx1)) * sign < 0) return false;
    if ((e23x * (y - sy2) - e23y * (x - sx2)) * sign < 0) return false;
    if ((e30x * (y - sy3) - e30y * (x - sx3)) * sign < 0) return false;
    return true;
  }

  /**
   * Rasterizes the visible front-facing shrunk faces of a conservative solid axis-aligned box
   * (e.g., 100% solid 16x16x16 underground section or terrain ridge pillar).
   */
  public rasterizeOccluderBoxFaces(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): void {
    if (minX >= maxX || minY >= maxY || minZ >= maxZ) return;

    if (this.camX > maxX) {
      this.rasterizeOccluderQuad(maxX, minY, maxZ, maxX, minY, minZ, maxX, maxY, minZ, maxX, maxY, maxZ);
    } else if (this.camX < minX) {
      this.rasterizeOccluderQuad(minX, minY, minZ, minX, minY, maxZ, minX, maxY, maxZ, minX, maxY, minZ);
    }

    if (this.camY > maxY) {
      this.rasterizeOccluderQuad(minX, maxY, maxZ, maxX, maxY, maxZ, maxX, maxY, minZ, minX, maxY, minZ);
    } else if (this.camY < minY) {
      this.rasterizeOccluderQuad(minX, minY, minZ, maxX, minY, minZ, maxX, minY, maxZ, minX, minY, maxZ);
    }

    if (this.camZ > maxZ) {
      this.rasterizeOccluderQuad(minX, minY, maxZ, maxX, minY, maxZ, maxX, maxY, maxZ, minX, maxY, maxZ);
    } else if (this.camZ < minZ) {
      this.rasterizeOccluderQuad(maxX, minY, minZ, minX, minY, minZ, minX, maxY, minZ, maxX, maxY, minZ);
    }
  }

  /**
   * Rasterizes a vertical rectangular wall centered at `(cx, baseY, cz)` with yaw rotation `yaw`,
   * shrunk by `shrinkFactor` on width and height so openings/edges never over-occlude.
   */
  public rasterizeVerticalWallOccluder(
    cx: number,
    baseY: number,
    cz: number,
    yaw: number,
    width: number,
    height: number,
    shrinkW = 0.78,
    shrinkH = 0.82,
  ): void {
    const hw = width * shrinkW * 0.5;
    const h = height * shrinkH;
    if (hw < 0.35 || h < 0.45) return;

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const xA = cx - hw * c;
    const zA = cz + hw * s;
    const xB = cx + hw * c;
    const zB = cz - hw * s;
    const y0 = baseY + (height - h) * 0.4;
    const y1 = y0 + h;

    this.rasterizeOccluderQuad(xA, y0, zA, xB, y0, zB, xB, y1, zB, xA, y1, zA);
  }

  /**
   * Builds Max-Depth HZB pyramid Mip 1..4 from Mip 0.
   */
  public finalizeHzb(): void {
    const t0 = performance.now();
    for (let m = 1; m < MIP_COUNT; m++) {
      const prev = this.hzbMips[m - 1];
      const curr = this.hzbMips[m];
      const prevW = MIP_WIDTHS[m - 1];
      const prevH = MIP_HEIGHTS[m - 1];
      const currW = MIP_WIDTHS[m];
      const currH = MIP_HEIGHTS[m];

      for (let y = 0; y < currH; y++) {
        const sy0 = Math.min(prevH - 1, y * 2);
        const sy1 = Math.min(prevH - 1, sy0 + 1);
        const r0 = sy0 * prevW;
        const r1 = sy1 * prevW;
        const dstRow = y * currW;

        for (let x = 0; x < currW; x++) {
          const sx0 = Math.min(prevW - 1, x * 2);
          const sx1 = Math.min(prevW - 1, sx0 + 1);
          const d00 = prev[r0 + sx0];
          const d10 = prev[r0 + sx1];
          const d01 = prev[r1 + sx0];
          const d11 = prev[r1 + sx1];
          const maxA = d00 > d10 ? d00 : d10;
          const maxB = d01 > d11 ? d01 : d11;
          curr[dstRow + x] = maxA > maxB ? maxA : maxB;
        }
      }
    }

    this.hzbReady = true;
    this.metrics.hzbOccludersRasterized = this.occludersRasterized;
    this.frameCpuAccumMs += performance.now() - t0;
    this.metrics.cullingCpuMs = Number(this.frameCpuAccumMs.toFixed(3));
  }

  public addCpuTimeMs(ms: number): void {
    this.frameCpuAccumMs += ms;
    this.metrics.cullingCpuMs = Number(this.frameCpuAccumMs.toFixed(3));
  }

  /**
   * Conservative visibility test combining Frustum Culling + Near-Camera Bypass + Max-Depth HZB query.
   */
  public testBoxVisibility(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    frustum: THREE.Frustum,
    padding = 1.25,
    nearBypassDist = 16,
  ): VisibilityCullReason {
    _testBox.min.set(minX, minY, minZ);
    _testBox.max.set(maxX, maxY, maxZ);
    if (!frustum.intersectsBox(_testBox)) {
      return 'frustum';
    }

    if (!this.hzbReady || this.occludersRasterized === 0) {
      return 'visible';
    }

    const pMinX = minX - padding;
    const pMinY = minY - padding;
    const pMinZ = minZ - padding;
    const pMaxX = maxX + padding;
    const pMaxY = maxY + padding;
    const pMaxZ = maxZ + padding;

    // Closest point on padded box to camera
    const clX = this.camX < pMinX ? pMinX : this.camX > pMaxX ? pMaxX : this.camX;
    const clY = this.camY < pMinY ? pMinY : this.camY > pMaxY ? pMaxY : this.camY;
    const clZ = this.camZ < pMinZ ? pMinZ : this.camZ > pMaxZ ? pMaxZ : this.camZ;
    const dSq = (clX - this.camX) ** 2 + (clY - this.camY) ** 2 + (clZ - this.camZ) ** 2;
    if (dSq <= nearBypassDist * nearBypassDist) {
      return 'visible';
    }

    const m = this.vpElements;
    const minW = Math.max(0.45, this.camNear + 0.35);

    _cornerX[0] = pMinX; _cornerY[0] = pMinY; _cornerZ[0] = pMinZ;
    _cornerX[1] = pMaxX; _cornerY[1] = pMinY; _cornerZ[1] = pMinZ;
    _cornerX[2] = pMinX; _cornerY[2] = pMaxY; _cornerZ[2] = pMinZ;
    _cornerX[3] = pMaxX; _cornerY[3] = pMaxY; _cornerZ[3] = pMinZ;
    _cornerX[4] = pMinX; _cornerY[4] = pMinY; _cornerZ[4] = pMaxZ;
    _cornerX[5] = pMaxX; _cornerY[5] = pMinY; _cornerZ[5] = pMaxZ;
    _cornerX[6] = pMinX; _cornerY[6] = pMaxY; _cornerZ[6] = pMaxZ;
    _cornerX[7] = pMaxX; _cornerY[7] = pMaxY; _cornerZ[7] = pMaxZ;

    let minNdcX = Infinity;
    let maxNdcX = -Infinity;
    let minNdcY = Infinity;
    let maxNdcY = -Infinity;
    let closestNdcZ = Infinity;

    for (let i = 0; i < 8; i++) {
      const cx = _cornerX[i];
      const cy = _cornerY[i];
      const cz = _cornerZ[i];
      const w = m[3] * cx + m[7] * cy + m[11] * cz + m[15];
      if (w <= minW) {
        return 'visible'; // Touches near plane -> never cull
      }
      const invW = 1 / w;
      const sx = (m[0] * cx + m[4] * cy + m[8] * cz + m[12]) * invW;
      const sy = (m[1] * cx + m[5] * cy + m[9] * cz + m[13]) * invW;
      const sz = (m[2] * cx + m[6] * cy + m[10] * cz + m[14]) * invW;
      if (sx < minNdcX) minNdcX = sx;
      if (sx > maxNdcX) maxNdcX = sx;
      if (sy < minNdcY) minNdcY = sy;
      if (sy > maxNdcY) maxNdcY = sy;
      if (sz < closestNdcZ) closestNdcZ = sz;
    }

    if (maxNdcX < -1 || minNdcX > 1 || maxNdcY < -1 || minNdcY > 1) {
      return 'frustum';
    }

    const cMinX = minNdcX < -1 ? -1 : minNdcX;
    const cMaxX = maxNdcX > 1 ? 1 : maxNdcX;
    const cMinY = minNdcY < -1 ? -1 : minNdcY;
    const cMaxY = maxNdcY > 1 ? 1 : maxNdcY;

    const u0 = cMinX * 0.5 + 0.5;
    const u1 = cMaxX * 0.5 + 0.5;
    const v0 = cMinY * 0.5 + 0.5;
    const v1 = cMaxY * 0.5 + 0.5;

    const spanX0 = (u1 - u0) * HZB_W0;
    const spanY0 = (v1 - v0) * HZB_H0;

    let mipIdx = 0;
    let maxSpan = spanX0 > spanY0 ? spanX0 : spanY0;
    while (mipIdx < MIP_COUNT - 1 && maxSpan > 2.0) {
      mipIdx++;
      maxSpan *= 0.5;
    }

    const mipW = MIP_WIDTHS[mipIdx];
    const mipH = MIP_HEIGHTS[mipIdx];
    const mip = this.hzbMips[mipIdx];

    const gx0 = Math.max(0, Math.min(mipW - 1, Math.floor(u0 * mipW)));
    const gx1 = Math.max(0, Math.min(mipW - 1, Math.floor(Math.max(0, u1 - 1e-5) * mipW)));
    const gy0 = Math.max(0, Math.min(mipH - 1, Math.floor(v0 * mipH)));
    const gy1 = Math.max(0, Math.min(mipH - 1, Math.floor(Math.max(0, v1 - 1e-5) * mipH)));

    let maxOcclDepth = -1;
    for (let gy = gy0; gy <= gy1; gy++) {
      const row = gy * mipW;
      for (let gx = gx0; gx <= gx1; gx++) {
        const d = mip[row + gx];
        if (d > maxOcclDepth) maxOcclDepth = d;
      }
    }

    // Closest corner of occludee must be strictly behind every covered HZB cell
    if (closestNdcZ > maxOcclDepth + 0.0035) {
      return 'occluded';
    }
    return 'visible';
  }

  /**
   * Visibility test with temporal hysteresis (graceFrames) for dynamic actors (fauna, drops)
   * so moving entities never flicker near occluder edges.
   */
  public testDynamicEntityVisibility(
    entityId: string,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    frustum: THREE.Frustum,
    padding = 2.2,
    nearBypassDist = 18,
    graceFrames = 2,
  ): VisibilityCullReason {
    const raw = this.testBoxVisibility(
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      frustum,
      padding,
      nearBypassDist,
    );
    if (raw === 'visible') {
      this.dynamicGraceFrames.set(entityId, graceFrames);
      return 'visible';
    }
    if (raw === 'frustum') {
      this.dynamicGraceFrames.delete(entityId);
      return 'frustum';
    }
    const rem = this.dynamicGraceFrames.get(entityId) ?? 0;
    if (rem > 0) {
      this.dynamicGraceFrames.set(entityId, rem - 1);
      return 'visible';
    }
    return 'occluded';
  }

  public pruneDynamicGraceCache(maxEntries = 1024): void {
    if (this.dynamicGraceFrames.size > maxEntries) {
      this.dynamicGraceFrames.clear();
    }
  }
}
