import { MacroTectonicModel } from './continentGenerator';
import { GeoSample, sampleRawBaseElevation } from './geologyGenerator';
import { getOrBuildWorldHydrology, sampleWaterVolumeAt } from './hydrologyGenerator';
import { hash2i, hash3i, noise3D, smoothstep } from './prng';
import { MAX_WORLD_Y, MIN_WORLD_Y, SEA_LEVEL, VoxelMaterialId, WORLD_HALF_SIZE } from './worldConfig';
import {
  classifySubterraneanVoxel,
  resolveSubterraneanLayer,
  SubterraneanLayer,
} from './worldMaterialSystem';

export const SUB_CELL_SIZE = 128;

export type SubterraneanCavityKind =
  | 'solid'
  | 'surface_entrance'
  | 'tunnel'
  | 'grand_hall'
  | 'vertical_shaft'
  | 'vertical_rift'
  | 'organic_cavern';

export interface SubterraneanPointEvaluation {
  solid: boolean;
  material: VoxelMaterialId;
  layer: SubterraneanLayer;
  cavityKind: SubterraneanCavityKind;
}

export interface TunnelSegment {
  x0: number;
  y0: number;
  z0: number;
  cx: number;
  cy: number;
  cz: number;
  x1: number;
  y1: number;
  z1: number;
  radiusXZ: number;
  heightY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  layer: SubterraneanLayer;
  hasConstriction: boolean;
  constrictionT: number;
}

export interface HallPillar {
  x: number;
  z: number;
  baseRadius: number;
}

export interface HallSpeleothem {
  x: number;
  z: number;
  radius: number;
  length: number;
  fromCeiling: boolean;
}

export interface HallAbyssFissure {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  halfLen: number;
  halfWidth: number;
  depth: number;
}

export interface GrandHallFeature {
  id: string;
  centerX: number;
  floorY: number;
  centerZ: number;
  radiusXZ: number;
  domeHeight: number;
  layer: SubterraneanLayer;
  pillars: HallPillar[];
  speleothems: HallSpeleothem[];
  abyssFissure: HallAbyssFissure | null;
  lobePhase: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface VerticalShaftFeature {
  id: string;
  centerX: number;
  centerZ: number;
  topY: number;
  bottomY: number;
  radius: number;
  spiralPitch: number; // vertical meters per full turn
  spiralPhase: number;
  spiralDir: 1 | -1;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface VerticalRiftFeature {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  topY: number;
  bottomY: number;
  halfWidth: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface SurfaceCaveEntrance {
  id: string;
  isSpawnLandmark: boolean;
  mouthX: number;
  mouthY: number;
  mouthZ: number;
  dirX: number;
  dirZ: number;
  radius: number;
  targetFloorY: number;
  endX: number;
  endY: number;
  endZ: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface SubterraneanCrystalAnchor {
  x: number;
  y: number;
  z: number;
  colorHex: number;
  intensity: number;
  distance: number;
}

export interface MacroSubterraneanCell {
  gx: number;
  gz: number;
  tunnels: TunnelSegment[];
  halls: GrandHallFeature[];
  shafts: VerticalShaftFeature[];
  rifts: VerticalRiftFeature[];
  entrances: SurfaceCaveEntrance[];
  crystalAnchors: SubterraneanCrystalAnchor[];
}

export interface SubterraneanLandmarks {
  surfaceEntrance: {
    outsideX: number;
    outsideY: number;
    outsideZ: number;
    insideX: number;
    insideY: number;
    insideZ: number;
  };
  superficialTunnel: { x: number; y: number; z: number };
  grandHall: { x: number; y: number; z: number; floorY: number; ceilingY: number };
  verticalShaft: {
    x: number;
    y: number;
    z: number;
    topY: number;
    bottomY: number;
    centerX?: number;
    centerZ?: number;
  };
  deepRift: { x: number; y: number; z: number; topY: number; bottomY: number };
  abyssalVault: { x: number; y: number; z: number };
}

interface SubterraneanWorldCache {
  tectonics: MacroTectonicModel;
  cells: Map<string, MacroSubterraneanCell>;
  spawnLandmarkEntrance: SurfaceCaveEntrance;
  landmarks: SubterraneanLandmarks;
}

const _worldCacheMap = new WeakMap<MacroTectonicModel, SubterraneanWorldCache>();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function evalQuadBezier(p0: number, c: number, p1: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * c + t * t * p1;
}

function distSqPointToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { distSq: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return { distSq: dx * dx + dz * dz, t: 0 };
  }
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return { distSq: dx * dx + dz * dz, t };
}

/**
 * Evaluates minimum horizontal distance squared from `(px, pz)` to a quadratic spline sampled into
 * 12 horizontal segments. Returning `cy` purely from horizontal `(px, pz)` projection guarantees
 * `floorY` is strictly single-valued per `(wx, wz)` column (eliminating height-dependent floor pits).
 */
function distanceToTunnelSpline2D(
  px: number,
  pz: number,
  seg: TunnelSegment,
): { t: number; cx: number; cy: number; cz: number; horizDistSq: number } {
  let bestT = 0;
  let bestDistSq = Infinity;
  let bestCx = seg.x0;
  let bestCy = seg.y0;
  let bestCz = seg.z0;

  const steps = 12;
  let prevX = seg.x0;
  let prevY = seg.y0;
  let prevZ = seg.z0;

  for (let i = 1; i <= steps; i++) {
    const t1 = i / steps;
    const curX = evalQuadBezier(seg.x0, seg.cx, seg.x1, t1);
    const curY = evalQuadBezier(seg.y0, seg.cy, seg.y1, t1);
    const curZ = evalQuadBezier(seg.z0, seg.cz, seg.z1, t1);

    const sx = curX - prevX;
    const sz = curZ - prevZ;
    const segLenSq = sx * sx + sz * sz;
    const localT =
      segLenSq > 1e-6
        ? clamp(((px - prevX) * sx + (pz - prevZ) * sz) / segLenSq, 0, 1)
        : 0;
    const qx = prevX + sx * localT;
    const qz = prevZ + sz * localT;
    const dx = px - qx;
    const dz = pz - qz;
    const dSq = dx * dx + dz * dz;

    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = ((i - 1) + localT) / steps;
      bestCx = qx;
      bestCy = prevY + (curY - prevY) * localT;
      bestCz = qz;
    }

    prevX = curX;
    prevY = curY;
    prevZ = curZ;
  }

  return {
    t: bestT,
    cx: bestCx,
    cy: bestCy,
    cz: bestCz,
    horizDistSq: bestDistSq,
  };
}

function makeTunnelSegment(
  x0: number,
  y0: number,
  z0: number,
  cx: number,
  cy: number,
  cz: number,
  x1: number,
  y1: number,
  z1: number,
  radiusXZ: number,
  heightY: number,
  layer: SubterraneanLayer,
  seedNum: number,
  salt: number,
): TunnelSegment {
  const padXZ = radiusXZ + 4;
  const padY = heightY + 4;
  const minX = Math.min(x0, cx, x1) - padXZ;
  const maxX = Math.max(x0, cx, x1) + padXZ;
  const minY = Math.min(y0, cy, y1) - 6;
  const maxY = Math.max(y0, cy, y1) + padY;
  const minZ = Math.min(z0, cz, z1) - padXZ;
  const maxZ = Math.max(z0, cz, z1) + padXZ;

  const hConstr = hash3i(Math.round(x0), Math.round(y0), salt, seedNum + 6113);
  return {
    x0,
    y0,
    z0,
    cx,
    cy,
    cz,
    x1,
    y1,
    z1,
    radiusXZ,
    heightY,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    layer,
    hasConstriction: hConstr > 0.56,
    constrictionT: 0.3 + hConstr * 0.4,
  };
}

function isDryLandForEntrance(
  wx: number,
  wz: number,
  tectonics: MacroTectonicModel,
): { ok: boolean; elev: number } {
  const elev = sampleRawBaseElevation(wx, wz, tectonics);
  if (elev < 9.5 || elev > 115) {
    return { ok: false, elev };
  }
  const water = sampleWaterVolumeAt(wx, wz, 0, tectonics, elev, sampleRawBaseElevation);
  if (water.hasWater) {
    return { ok: false, elev };
  }
  return { ok: true, elev };
}

function buildSpawnLandmarkEntrance(tectonics: MacroTectonicModel): {
  entrance: SurfaceCaveEntrance;
  superficialHubY: number;
} {
  const c0 = tectonics.continents[0];
  // Search concentric foothill rings around Continent 0 for a dry, walkable 12..42m hillside cave mouth
  let mouthX = c0.centerX + Math.min(260, c0.boundingRadius * 0.42);
  let mouthZ = c0.centerZ + Math.min(180, c0.boundingRadius * 0.28);
  let mouthElev = sampleRawBaseElevation(mouthX, mouthZ, tectonics);
  let bestScore = Infinity;

  const maxSearchR = Math.max(240, Math.min(680, c0.boundingRadius * 0.85));
  for (let r = 72; r <= maxSearchR; r += 26) {
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2 + 0.37;
      const candX = Math.round(c0.centerX + Math.cos(ang) * r) + 0.5;
      const candZ = Math.round(c0.centerZ + Math.sin(ang) * r) + 0.5;
      const check = isDryLandForEntrance(candX, candZ, tectonics);
      if (!check.ok || check.elev < 11 || check.elev > 44) continue;

      const nx = candX + Math.cos(ang) * 14;
      const nz = candZ + Math.sin(ang) * 14;
      const outer = isDryLandForEntrance(nx, nz, tectonics);
      if (!outer.ok) continue;

      const score = Math.abs(check.elev - 24) + r * 0.04;
      if (score < bestScore) {
        bestScore = score;
        mouthX = candX;
        mouthZ = candZ;
        mouthElev = check.elev;
      }
    }
  }

  // Aim tunnel inward toward rising hillside relief so rock overhang forms an unmistakable natural arch
  let dirX = -0.78;
  let dirZ = 0.62;
  let bestSlope = -Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const aheadElev = sampleRawBaseElevation(mouthX + dx * 22, mouthZ + dz * 22, tectonics);
    const backElev = sampleRawBaseElevation(mouthX - dx * 12, mouthZ - dz * 12, tectonics);
    const relief = aheadElev - backElev;
    if (relief > bestSlope && aheadElev > 10 && backElev > 8) {
      bestSlope = relief;
      dirX = dx;
      dirZ = dz;
    }
  }

  const mouthY = Math.round(mouthElev);
  const targetFloorY = -18;
  const runDist = 44;
  const endX = mouthX + dirX * runDist;
  const endZ = mouthZ + dirZ * runDist;

  const minX = Math.min(mouthX, endX) - 10;
  const maxX = Math.max(mouthX, endX) + 10;
  const minZ = Math.min(mouthZ, endZ) - 10;
  const maxZ = Math.max(mouthZ, endZ) + 10;

  return {
    entrance: {
      id: 'spawn_landmark_entrance',
      isSpawnLandmark: true,
      mouthX,
      mouthY,
      mouthZ,
      dirX,
      dirZ,
      radius: 4.8,
      targetFloorY,
      endX,
      endY: targetFloorY,
      endZ,
      minX,
      maxX,
      minY: targetFloorY - 4,
      maxY: mouthY + 8,
      minZ,
      maxZ,
    },
    superficialHubY: targetFloorY,
  };
}

function getBorderPortalAnchor(
  edgeAxis: 'x' | 'z',
  ex: number,
  ez: number,
  layerIdx: number,
  seedNum: number,
): { x: number; y: number; z: number } {
  const h1 = hash3i(ex, ez, layerIdx * 31 + (edgeAxis === 'x' ? 7 : 19), seedNum + 5101);
  const h2 = hash3i(ex, ez, layerIdx * 47 + (edgeAxis === 'x' ? 13 : 29), seedNum + 5209);
  const baseLayersY = [-18, -64, -124, -174];
  const baseY = baseLayersY[layerIdx] ?? -64;
  const y = Math.round(baseY + (h2 - 0.5) * 14);

  if (edgeAxis === 'x') {
    return {
      x: ex * SUB_CELL_SIZE,
      y,
      z: ez * SUB_CELL_SIZE + (0.2 + h1 * 0.6) * SUB_CELL_SIZE,
    };
  }
  return {
    x: ex * SUB_CELL_SIZE + (0.2 + h1 * 0.6) * SUB_CELL_SIZE,
    y,
    z: ez * SUB_CELL_SIZE,
  };
}

function buildMacroSubterraneanCell(
  gx: number,
  gz: number,
  cache: SubterraneanWorldCache,
): MacroSubterraneanCell {
  const key = `${gx},${gz}`;
  const existing = cache.cells.get(key);
  if (existing) return existing;

  const tectonics = cache.tectonics;
  const seedNum = tectonics.seedNum;
  const x0 = gx * SUB_CELL_SIZE;
  const z0 = gz * SUB_CELL_SIZE;
  const centerX = x0 + SUB_CELL_SIZE * 0.5;
  const centerZ = z0 + SUB_CELL_SIZE * 0.5;

  const tunnels: TunnelSegment[] = [];
  const halls: GrandHallFeature[] = [];
  const shafts: VerticalShaftFeature[] = [];
  const rifts: VerticalRiftFeature[] = [];
  const entrances: SurfaceCaveEntrance[] = [];
  const crystalAnchors: SubterraneanCrystalAnchor[] = [];

  // Keep world margin clean beyond +-4096
  if (
    Math.abs(centerX) > WORLD_HALF_SIZE + 128 ||
    Math.abs(centerZ) > WORLD_HALF_SIZE + 128
  ) {
    const empty: MacroSubterraneanCell = {
      gx,
      gz,
      tunnels,
      halls,
      shafts,
      rifts,
      entrances,
      crystalAnchors,
    };
    cache.cells.set(key, empty);
    return empty;
  }

  // Deterministic cell hubs for layers 0..3 (superficial, intermediaria, profunda, abissal)
  const hubJitterX = (layerIdx: number) =>
    x0 + (0.28 + hash3i(gx, gz, layerIdx * 11 + 1, seedNum + 3109) * 0.44) * SUB_CELL_SIZE;
  const hubJitterZ = (layerIdx: number) =>
    z0 + (0.28 + hash3i(gx, gz, layerIdx * 17 + 3, seedNum + 3203) * 0.44) * SUB_CELL_SIZE;

  const layerBaseY = [-18, -64, -124, -174];
  const layerNames: SubterraneanLayer[] = ['superficial', 'intermediaria', 'profunda', 'abissal'];

  const hubs = layerBaseY.map((baseY, lIdx) => {
    const hy = Math.round(
      baseY + (hash3i(gx, gz, lIdx * 23 + 5, seedNum + 3307) - 0.5) * 12,
    );
    return { x: hubJitterX(lIdx), y: hy, z: hubJitterZ(lIdx), layer: layerNames[lIdx] };
  });

  // Check if the spawn landmark entrance lies inside or very near this cell
  const spEnt = cache.spawnLandmarkEntrance;
  const spEndGx = Math.floor(spEnt.endX / SUB_CELL_SIZE);
  const spEndGz = Math.floor(spEnt.endZ / SUB_CELL_SIZE);
  if (
    Math.floor(spEnt.mouthX / SUB_CELL_SIZE) === gx &&
    Math.floor(spEnt.mouthZ / SUB_CELL_SIZE) === gz
  ) {
    entrances.push(spEnt);
  }
  if (spEndGx === gx && spEndGz === gz) {
    // Anchor superficial hub to align seamlessly with the guaranteed spawn cave entrance
    hubs[0].x = spEnt.endX + spEnt.dirX * 14;
    hubs[0].y = spEnt.targetFloorY;
    hubs[0].z = spEnt.endZ + spEnt.dirZ * 14;

    tunnels.push(
      makeTunnelSegment(
        spEnt.endX,
        spEnt.endY,
        spEnt.endZ,
        (spEnt.endX + hubs[0].x) * 0.5 + spEnt.dirZ * 4,
        spEnt.endY - 1,
        (spEnt.endZ + hubs[0].z) * 0.5 - spEnt.dirX * 4,
        hubs[0].x,
        hubs[0].y,
        hubs[0].z,
        4.4,
        5.5,
        'superficial',
        seedNum,
        901,
      ),
    );
  }

  // Check for additional dry regional surface cave entrances
  const entGate = hash2i(gx, gz, seedNum + 6421);
  if (entGate > 0.62 && !(spEndGx === gx && spEndGz === gz)) {
    const candX = x0 + (0.25 + hash2i(gx, gz, seedNum + 6449) * 0.5) * SUB_CELL_SIZE;
    const candZ = z0 + (0.25 + hash2i(gx, gz, seedNum + 6481) * 0.5) * SUB_CELL_SIZE;
    const dryCheck = isDryLandForEntrance(candX, candZ, tectonics);
    if (dryCheck.ok && Math.hypot(candX - spEnt.mouthX, candZ - spEnt.mouthZ) > 70) {
      const dirAng = hash2i(gx, gz, seedNum + 6529) * Math.PI * 2;
      const dx = Math.cos(dirAng);
      const dz = Math.sin(dirAng);
      const mouthY = Math.round(dryCheck.elev);
      const targetFloorY = hubs[0].y;
      const runDist = clamp(Math.abs(mouthY - targetFloorY) * 1.4, 24, 52);
      const endX = lerp(candX, hubs[0].x, 0.55) + dx * 6;
      const endZ = lerp(candZ, hubs[0].z, 0.55) + dz * 6;
      const entRadius = 3.8 + hash2i(gx, gz, seedNum + 6571) * 1.3;

      entrances.push({
        id: `ent_${gx}_${gz}`,
        isSpawnLandmark: false,
        mouthX: candX,
        mouthY,
        mouthZ: candZ,
        dirX: dx,
        dirZ: dz,
        radius: entRadius,
        targetFloorY,
        endX,
        endY: targetFloorY,
        endZ,
        minX: Math.min(candX, endX) - 10,
        maxX: Math.max(candX, endX) + 10,
        minY: targetFloorY - 4,
        maxY: mouthY + 8,
        minZ: Math.min(candZ, endZ) - 10,
        maxZ: Math.max(candZ, endZ) + 10,
      });

      tunnels.push(
        makeTunnelSegment(
          endX,
          targetFloorY,
          endZ,
          (endX + hubs[0].x) * 0.5 - dz * 5,
          targetFloorY,
          (endZ + hubs[0].z) * 0.5 + dx * 5,
          hubs[0].x,
          hubs[0].y,
          hubs[0].z,
          3.9,
          5.0,
          'superficial',
          seedNum,
          902,
        ),
      );
      void runDist;
    }
  }

  // Build continuous cross-border sinuous tunnel networks across layers 0..3
  for (let lIdx = 0; lIdx < 4; lIdx++) {
    const hub = hubs[lIdx];
    const layer = layerNames[lIdx];
    const densityRoll = hash3i(gx, gz, lIdx * 19 + 41, seedNum + 7001);
    const hasNetwork = lIdx < 3 ? densityRoll > 0.22 : densityRoll > 0.42;
    if (!hasNetwork && !(spEndGx === gx && spEndGz === gz && lIdx <= 2)) continue;

    const pWest = getBorderPortalAnchor('x', gx, gz, lIdx, seedNum);
    const pEast = getBorderPortalAnchor('x', gx + 1, gz, lIdx, seedNum);
    const pNorth = getBorderPortalAnchor('z', gx, gz, lIdx, seedNum);
    const pSouth = getBorderPortalAnchor('z', gx, gz + 1, lIdx, seedNum);

    const connMask = hash3i(gx, gz, lIdx * 29 + 7, seedNum + 7129);
    const linkWest = connMask > 0.25 || (spEndGx === gx && spEndGz === gz);
    const linkEast = connMask > 0.18;
    const linkNorth = hash3i(gx, gz, lIdx * 37 + 13, seedNum + 7211) > 0.34;
    const linkSouth = hash3i(gx, gz, lIdx * 43 + 17, seedNum + 7307) > 0.34;

    const baseRad =
      lIdx === 0 ? 3.4 : lIdx === 1 ? 4.2 : lIdx === 2 ? 3.8 : 4.5;
    const baseH = lIdx === 0 ? 4.8 : lIdx === 1 ? 5.8 : lIdx === 2 ? 5.6 : 6.4;

    const pushPortalTunnel = (
      portal: { x: number; y: number; z: number },
      salt: number,
      bendScale: number,
    ) => {
      const mx = (hub.x + portal.x) * 0.5;
      const mz = (hub.z + portal.z) * 0.5;
      const dx = portal.x - hub.x;
      const dz = portal.z - hub.z;
      const len = Math.max(1, Math.hypot(dx, dz));
      const px = (-dz / len) * bendScale;
      const pz = (dx / len) * bendScale;
      tunnels.push(
        makeTunnelSegment(
          hub.x,
          hub.y,
          hub.z,
          mx + px,
          (hub.y + portal.y) * 0.5,
          mz + pz,
          portal.x,
          portal.y,
          portal.z,
          baseRad + (hash3i(gx, gz, salt, seedNum + 7411) - 0.5) * 1.4,
          baseH + (hash3i(gx, gz, salt + 3, seedNum + 7433) - 0.5) * 1.4,
          layer,
          seedNum,
          salt,
        ),
      );
    };

    if (linkWest) pushPortalTunnel(pWest, lIdx * 10 + 1, 14);
    if (linkEast) pushPortalTunnel(pEast, lIdx * 10 + 2, -16);
    if (linkNorth) pushPortalTunnel(pNorth, lIdx * 10 + 3, 15);
    if (linkSouth) pushPortalTunnel(pSouth, lIdx * 10 + 4, -14);

    // Optional bifurcation spur leading to a hidden mineral chamber or deeper alcove
    if (hash3i(gx, gz, lIdx * 53 + 9, seedNum + 7517) > 0.58) {
      const ang = hash3i(gx, gz, lIdx * 61, seedNum + 7541) * Math.PI * 2;
      const spurLen = 24 + hash3i(gx, gz, lIdx * 67, seedNum + 7561) * 18;
      const sx1 = hub.x + Math.cos(ang) * spurLen;
      const sz1 = hub.z + Math.sin(ang) * spurLen;
      const sy1 = hub.y - 4;
      tunnels.push(
        makeTunnelSegment(
          hub.x,
          hub.y,
          hub.z,
          hub.x + Math.cos(ang + 0.35) * (spurLen * 0.55),
          hub.y - 2,
          hub.z + Math.sin(ang + 0.35) * (spurLen * 0.55),
          sx1,
          sy1,
          sz1,
          baseRad * 0.92,
          baseH * 0.95,
          layer,
          seedNum,
          lIdx * 10 + 8,
        ),
      );

      if (lIdx >= 1) {
        crystalAnchors.push({
          x: sx1,
          y: sy1 + 1.8,
          z: sz1,
          colorHex: lIdx >= 2 ? 0x8b6cff : 0x35d8f5,
          intensity: lIdx === 3 ? 2.4 : 1.75,
          distance: 20,
        });
      }
    }
  }

  // Connect spawn landmark region cleanly between layers with walkable spiral shafts & a nearby Grand Hall
  const isSpawnCell = spEndGx === gx && spEndGz === gz;
  const hallRoll = hash2i(gx, gz, seedNum + 8111);
  const spawnHall = isSpawnCell || (hallRoll > 0.78 && !tectonics.continents.every((c) => Math.hypot(centerX - c.centerX, centerZ - c.centerZ) > c.boundingRadius * 1.15));

  if (spawnHall) {
    const hLayerIdx = isSpawnCell
      ? 1
      : hallRoll > 0.94
        ? 3
        : hallRoll > 0.87
          ? 2
          : 1;
    const hHub = hubs[hLayerIdx];
    const radiusXZ = isSpawnCell
      ? 24
      : 20 + hash2i(gx, gz, seedNum + 8147) * 14;
    const domeHeight = isSpawnCell
      ? 18
      : 15 + hash2i(gx, gz, seedNum + 8179) * 10;
    const floorY = hHub.y - 3;

    const pillarCount = 4 + Math.floor(hash2i(gx, gz, seedNum + 8209) * 3);
    const pillars: HallPillar[] = [];
    for (let p = 0; p < pillarCount; p++) {
      const ang = (p / pillarCount) * Math.PI * 2 + 0.45;
      const dist = radiusXZ * (0.48 + hash3i(gx, gz, p + 11, seedNum + 8231) * 0.24);
      pillars.push({
        x: hHub.x + Math.cos(ang) * dist,
        z: hHub.z + Math.sin(ang) * dist,
        baseRadius: 1.8 + hash3i(gx, gz, p + 21, seedNum + 8263) * 1.1,
      });
    }

    const speleoCount = 10 + Math.floor(hash2i(gx, gz, seedNum + 8311) * 8);
    const speleothems: HallSpeleothem[] = [];
    for (let s = 0; s < speleoCount; s++) {
      const ang = (s / speleoCount) * Math.PI * 2 + hash3i(gx, gz, s, seedNum + 8353) * 0.4;
      const fromCeiling = s % 3 !== 0;
      const dist = radiusXZ * ((fromCeiling ? 0.26 : 0.46) + hash3i(gx, gz, s + 31, seedNum + 8377) * 0.44);
      speleothems.push({
        x: hHub.x + Math.cos(ang) * dist,
        z: hHub.z + Math.sin(ang) * dist,
        radius: 1.1 + hash3i(gx, gz, s + 41, seedNum + 8419) * 1.1,
        length: 3.5 + hash3i(gx, gz, s + 51, seedNum + 8443) * 4.5,
        fromCeiling,
      });
    }

    const hasAbyss = hLayerIdx >= 2 || (isSpawnCell && false);
    const abyssFissure: HallAbyssFissure | null = hasAbyss
      ? {
          x: hHub.x + radiusXZ * 0.28,
          z: hHub.z - radiusXZ * 0.16,
          dirX: 0.72,
          dirZ: 0.69,
          halfLen: radiusXZ * 0.48,
          halfWidth: 3.4,
          depth: hLayerIdx === 3 ? 20 : 28,
        }
      : null;

    const lobePhase = hash2i(gx, gz, seedNum + 8491) * Math.PI * 2;
    const pad = radiusXZ + 6;
    halls.push({
      id: `hall_${gx}_${gz}_${hLayerIdx}`,
      centerX: hHub.x,
      floorY,
      centerZ: hHub.z,
      radiusXZ,
      domeHeight,
      layer: layerNames[hLayerIdx],
      pillars,
      speleothems,
      abyssFissure,
      lobePhase,
      minX: hHub.x - pad,
      maxX: hHub.x + pad,
      minY: floorY - (abyssFissure ? abyssFissure.depth + 3 : 4),
      maxY: floorY + domeHeight + 4,
      minZ: hHub.z - pad,
      maxZ: hHub.z + pad,
    });

    // Crystal light anchors illuminating the Grand Hall
    const hallColor = hLayerIdx >= 2 ? 0x9b72ff : 0x2de0f5;
    crystalAnchors.push({
      x: hHub.x,
      y: floorY + 3.8,
      z: hHub.z,
      colorHex: hallColor,
      intensity: 2.8,
      distance: 28,
    });
    for (let p = 0; p < Math.min(3, pillars.length); p++) {
      crystalAnchors.push({
        x: pillars[p].x,
        y: floorY + 2.6,
        z: pillars[p].z,
        colorHex: p % 2 === 0 ? 0x3ae8e0 : 0x9f75ff,
        intensity: 2.2,
        distance: 20,
      });
    }
  }

  // Walkable spiral vertical shafts linking Superficial <-> Intermediaria <-> Profunda <-> Abissal
  const shaftRoll = hash2i(gx, gz, seedNum + 8609);
  if (isSpawnCell || shaftRoll > 0.66) {
    const shaftR = 8.0;
    const sx = isSpawnCell
      ? hubs[0].x + 18
      : hubs[0].x + (hash2i(gx, gz, seedNum + 8641) - 0.5) * 24;
    const sz = isSpawnCell
      ? hubs[0].z - 14
      : hubs[0].z + (hash2i(gx, gz, seedNum + 8663) - 0.5) * 24;

    const topY = hubs[0].y + 4;
    const bottomY = isSpawnCell
      ? hubs[3].y
      : shaftRoll > 0.84
        ? hubs[3].y
        : hubs[2].y;

    shafts.push({
      id: `shaft_${gx}_${gz}`,
      centerX: sx,
      centerZ: sz,
      topY,
      bottomY,
      radius: shaftR,
      spiralPitch: 13.5,
      spiralPhase: hash2i(gx, gz, seedNum + 8699) * Math.PI * 2,
      spiralDir: hash2i(gx, gz, seedNum + 8713) > 0.5 ? 1 : -1,
      minX: sx - shaftR - 4,
      maxX: sx + shaftR + 4,
      minY: bottomY - 3,
      maxY: topY + 5,
      minZ: sz - shaftR - 4,
      maxZ: sz + shaftR + 4,
    });

    // Connect each traversed layer hub cleanly into the spiral shaft perimeter
    for (let lIdx = 0; lIdx <= (bottomY < -140 ? 3 : 2); lIdx++) {
      const h = hubs[lIdx];
      tunnels.push(
        makeTunnelSegment(
          h.x,
          h.y,
          h.z,
          (h.x + sx) * 0.5,
          Math.round((h.y + clamp(h.y, bottomY, topY - 4)) * 0.5),
          (h.z + sz) * 0.5,
          sx,
          clamp(h.y, bottomY, topY - 4),
          sz,
          4.1,
          5.6,
          layerNames[lIdx],
          seedNum,
          8730 + lIdx,
        ),
      );
    }

    crystalAnchors.push({
      x: sx,
      y: Math.round((topY + bottomY) * 0.5),
      z: sz,
      colorHex: 0x3be0ff,
      intensity: 2.3,
      distance: 24,
    });
  }

  // Deep tectonic vertical rifts / fissures (Intermediaria -> Profunda / Abissal)
  const riftRoll = hash2i(gx, gz, seedNum + 8819);
  if (isSpawnCell || riftRoll > 0.72) {
    const rAng = hash2i(gx, gz, seedNum + 8849) * Math.PI;
    const halfLen = 18 + hash2i(gx, gz, seedNum + 8867) * 14;
    const rxC = isSpawnCell
      ? hubs[2].x - 22
      : x0 + (0.3 + hash2i(gx, gz, seedNum + 8887) * 0.4) * SUB_CELL_SIZE;
    const rzC = isSpawnCell
      ? hubs[2].z + 24
      : z0 + (0.3 + hash2i(gx, gz, seedNum + 8923) * 0.4) * SUB_CELL_SIZE;
    const rx0 = rxC - Math.cos(rAng) * halfLen;
    const rz0 = rzC - Math.sin(rAng) * halfLen;
    const rx1 = rxC + Math.cos(rAng) * halfLen;
    const rz1 = rzC + Math.sin(rAng) * halfLen;
    const topY = hubs[1].y + 8;
    const bottomY = hubs[3].y - 6;
    const halfW = 3.2 + hash2i(gx, gz, seedNum + 8951) * 2.2;

    rifts.push({
      id: `rift_${gx}_${gz}`,
      x0: rx0,
      z0: rz0,
      x1: rx1,
      z1: rz1,
      topY,
      bottomY,
      halfWidth: halfW,
      minX: Math.min(rx0, rx1) - halfW - 4,
      maxX: Math.max(rx0, rx1) + halfW + 4,
      minY: bottomY - 3,
      maxY: topY + 4,
      minZ: Math.min(rz0, rz1) - halfW - 4,
      maxZ: Math.max(rz0, rz1) + halfW + 4,
    });

    // Link layer 2 and layer 3 tunnels across rift ledges
    tunnels.push(
      makeTunnelSegment(
        hubs[2].x,
        hubs[2].y,
        hubs[2].z,
        (hubs[2].x + rxC) * 0.5,
        hubs[2].y,
        (hubs[2].z + rzC) * 0.5,
        rxC,
        hubs[2].y,
        rzC,
        3.9,
        5.5,
        'profunda',
        seedNum,
        8971,
      ),
    );
    tunnels.push(
      makeTunnelSegment(
        hubs[3].x,
        hubs[3].y,
        hubs[3].z,
        (hubs[3].x + rxC) * 0.5,
        hubs[3].y,
        (hubs[3].z + rzC) * 0.5,
        rxC,
        hubs[3].y,
        rzC,
        4.4,
        6.4,
        'abissal',
        seedNum,
        8993,
      ),
    );
  }

  // Guarantee an abyssal vault crystal hall inside layer 3 hub in spawn cell
  if (isSpawnCell) {
    const abHub = hubs[3];
    const abFloorY = abHub.y - 2;
    const abRad = 18;
    const abDomeH = 15;
    halls.push({
      id: `hall_abyssal_${gx}_${gz}`,
      centerX: abHub.x,
      floorY: abFloorY,
      centerZ: abHub.z,
      radiusXZ: abRad,
      domeHeight: abDomeH,
      layer: 'abissal',
      pillars: [
        { x: abHub.x + 8, z: abHub.z - 6, baseRadius: 2.0 },
        { x: abHub.x - 8, z: abHub.z + 6, baseRadius: 2.0 },
        { x: abHub.x + 6, z: abHub.z + 8, baseRadius: 1.8 },
      ],
      speleothems: [
        { x: abHub.x - 5, z: abHub.z - 5, radius: 1.4, length: 5.5, fromCeiling: true },
        { x: abHub.x + 4, z: abHub.z - 10, radius: 1.3, length: 4.5, fromCeiling: true },
        { x: abHub.x - 10, z: abHub.z + 2, radius: 1.4, length: 4.0, fromCeiling: false },
      ],
      abyssFissure: null,
      lobePhase: 1.15,
      minX: abHub.x - abRad - 5,
      maxX: abHub.x + abRad + 5,
      minY: abFloorY - 4,
      maxY: abFloorY + abDomeH + 4,
      minZ: abHub.z - abRad - 5,
      maxZ: abHub.z + abRad + 5,
    });
    crystalAnchors.push(
      {
        x: abHub.x,
        y: abFloorY + 3.2,
        z: abHub.z,
        colorHex: 0xa266ff,
        intensity: 3.0,
        distance: 28,
      },
      {
        x: abHub.x + 7,
        y: abFloorY + 2.8,
        z: abHub.z - 5,
        colorHex: 0x35d8f5,
        intensity: 2.4,
        distance: 22,
      },
    );
  } else if (hubs[3]) {
    crystalAnchors.push({
      x: hubs[3].x,
      y: hubs[3].y + 2.4,
      z: hubs[3].z,
      colorHex: 0xa266ff,
      intensity: 2.6,
      distance: 24,
    });
  }

  const cell: MacroSubterraneanCell = {
    gx,
    gz,
    tunnels,
    halls,
    shafts,
    rifts,
    entrances,
    crystalAnchors,
  };
  cache.cells.set(key, cell);
  return cell;
}

function getOrBuildSubterraneanCache(tectonics: MacroTectonicModel): SubterraneanWorldCache {
  let cache = _worldCacheMap.get(tectonics);
  if (cache) return cache;

  // Ensure hydrology is initialized before entrance placement checks
  getOrBuildWorldHydrology(tectonics, sampleRawBaseElevation);

  const { entrance } = buildSpawnLandmarkEntrance(tectonics);
  const outsideX = entrance.mouthX - entrance.dirX * 11;
  const outsideZ = entrance.mouthZ - entrance.dirZ * 11;
  const outsideElev = Math.round(sampleRawBaseElevation(outsideX, outsideZ, tectonics));
  const cells = new Map<string, MacroSubterraneanCell>();

  cache = {
    tectonics,
    cells,
    spawnLandmarkEntrance: entrance,
    landmarks: {
      surfaceEntrance: {
        outsideX,
        outsideY: outsideElev + 2,
        outsideZ,
        insideX: entrance.mouthX + entrance.dirX * 12,
        insideY: Math.round(lerp(entrance.mouthY, entrance.targetFloorY, 0.25)) + 1,
        insideZ: entrance.mouthZ + entrance.dirZ * 12,
      },
      superficialTunnel: {
        x: entrance.endX,
        y: entrance.endY,
        z: entrance.endZ,
      },
      grandHall: {
        x: entrance.endX,
        y: -67,
        z: entrance.endZ,
        floorY: -67,
        ceilingY: -49,
      },
      verticalShaft: {
        x: entrance.endX + 18,
        y: -40,
        z: entrance.endZ - 14,
        topY: entrance.targetFloorY + 4,
        bottomY: -174,
      },
      deepRift: {
        x: entrance.endX - 18,
        y: -124,
        z: entrance.endZ + 18,
        topY: -56,
        bottomY: -180,
      },
      abyssalVault: {
        x: entrance.endX,
        y: -174,
        z: entrance.endZ,
      },
    },
  };

  // Pre-seed spawn end cell and extract exact landmark coordinates
  const endGx = Math.floor(entrance.endX / SUB_CELL_SIZE);
  const endGz = Math.floor(entrance.endZ / SUB_CELL_SIZE);
  const spawnCell = buildMacroSubterraneanCell(endGx, endGz, cache);

  if (spawnCell.halls.length > 0) {
    const h = spawnCell.halls[0];
    cache.landmarks.grandHall = {
      x: h.centerX,
      y: h.floorY + 1,
      z: h.centerZ,
      floorY: h.floorY,
      ceilingY: h.floorY + h.domeHeight,
    };
  }
  if (spawnCell.shafts.length > 0) {
    const sh = spawnCell.shafts[0];
    const midY = Math.round((sh.topY + sh.bottomY) * 0.5);
    const turns = (midY - sh.bottomY) / sh.spiralPitch;
    const ledgeAng = sh.spiralPhase + sh.spiralDir * turns * Math.PI * 2;
    const ledgeR = sh.radius - 1.5;
    cache.landmarks.verticalShaft = {
      x: sh.centerX + Math.cos(ledgeAng) * ledgeR,
      y: midY + 1,
      z: sh.centerZ + Math.sin(ledgeAng) * ledgeR,
      topY: sh.topY,
      bottomY: sh.bottomY,
      centerX: sh.centerX,
      centerZ: sh.centerZ,
    };
  }
  if (spawnCell.rifts.length > 0) {
    const rf = spawnCell.rifts[0];
    cache.landmarks.deepRift = {
      x: (rf.x0 + rf.x1) * 0.5,
      y: Math.round((rf.topY + rf.bottomY) * 0.5),
      z: (rf.z0 + rf.z1) * 0.5,
      topY: rf.topY,
      bottomY: rf.bottomY,
    };
  }
  const abyssalHall = spawnCell.halls.find((h) => h.layer === 'abissal');
  if (abyssalHall) {
    cache.landmarks.abyssalVault = {
      x: abyssalHall.centerX - 3,
      y: abyssalHall.floorY + 1,
      z: abyssalHall.centerZ + 3,
    };
  } else {
    const deepHubX = entrance.endX + entrance.dirX * 14;
    const deepHubZ = entrance.endZ + entrance.dirZ * 14;
    cache.landmarks.abyssalVault = {
      x: deepHubX,
      y: -174,
      z: deepHubZ,
    };
  }
  if (spawnCell.tunnels.length > 0) {
    const supT = spawnCell.tunnels[0];
    cache.landmarks.superficialTunnel = {
      x: (supT.x0 + supT.x1) * 0.5,
      y: Math.round((supT.y0 + supT.y1) * 0.5),
      z: (supT.z0 + supT.z1) * 0.5,
    };
  }

  _worldCacheMap.set(tectonics, cache);
  return cache;
}

export function getSubterraneanLandmarks(tectonics: MacroTectonicModel): SubterraneanLandmarks {
  return getOrBuildSubterraneanCache(tectonics).landmarks;
}

/**
 * Checks whether surface position `(wx, wz)` lies inside or right next to a carved surface cave opening
 * so spawn placement, canopy trees, boulders, and terrestrial wildlife never spawn inside entrance pits.
 */
export function isNearSurfaceCaveOpening(
  wx: number,
  wz: number,
  tectonics: MacroTectonicModel,
  extraPad = 4,
): boolean {
  const cache = getOrBuildSubterraneanCache(tectonics);
  const gx = Math.floor(wx / SUB_CELL_SIZE);
  const gz = Math.floor(wz / SUB_CELL_SIZE);

  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cell = buildMacroSubterraneanCell(gx + dx, gz + dz, cache);
      for (let i = 0; i < cell.entrances.length; i++) {
        const ent = cell.entrances[i];
        const padR = ent.radius + extraPad;
        if (
          wx < ent.minX - extraPad ||
          wx > ent.maxX + extraPad ||
          wz < ent.minZ - extraPad ||
          wz > ent.maxZ + extraPad
        ) {
          continue;
        }
        // Check distance from mouth opening and first 16m of descending entrance throat
        const throatEndX = ent.mouthX + ent.dirX * 16;
        const throatEndZ = ent.mouthZ + ent.dirZ * 16;
        const { distSq } = distSqPointToSegment2D(wx, wz, ent.mouthX, ent.mouthZ, throatEndX, throatEndZ);
        if (distSq <= padR * padR) {
          return true;
        }
      }
    }
  }
  return false;
}

export function collectSubterraneanCrystalAnchors(
  focusX: number,
  focusY: number,
  focusZ: number,
  radiusMeters: number,
  tectonics: MacroTectonicModel,
): SubterraneanCrystalAnchor[] {
  const cache = getOrBuildSubterraneanCache(tectonics);
  const minGx = Math.floor((focusX - radiusMeters) / SUB_CELL_SIZE);
  const maxGx = Math.floor((focusX + radiusMeters) / SUB_CELL_SIZE);
  const minGz = Math.floor((focusZ - radiusMeters) / SUB_CELL_SIZE);
  const maxGz = Math.floor((focusZ + radiusMeters) / SUB_CELL_SIZE);
  const rSq = radiusMeters * radiusMeters;
  const result: SubterraneanCrystalAnchor[] = [];

  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cell = buildMacroSubterraneanCell(gx, gz, cache);
      for (let i = 0; i < cell.crystalAnchors.length; i++) {
        const a = cell.crystalAnchors[i];
        const dx = a.x - focusX;
        const dy = a.y - focusY;
        const dz = a.z - focusZ;
        if (dx * dx + dy * dy + dz * dz <= rSq) {
          result.push(a);
        }
      }
    }
  }
  return result;
}

export function getMacroSubterraneanCell(
  gx: number,
  gz: number,
  tectonics: MacroTectonicModel,
): MacroSubterraneanCell {
  const cache = getOrBuildSubterraneanCache(tectonics);
  return buildMacroSubterraneanCell(gx, gz, cache);
}

export function querySubterraneanFeaturesInBounds(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  tectonics: MacroTectonicModel,
): {
  tunnels: TunnelSegment[];
  halls: GrandHallFeature[];
  shafts: VerticalShaftFeature[];
  rifts: VerticalRiftFeature[];
  entrances: SurfaceCaveEntrance[];
} {
  const cache = getOrBuildSubterraneanCache(tectonics);
  const minGx = Math.floor(minX / SUB_CELL_SIZE) - 1;
  const maxGx = Math.floor(maxX / SUB_CELL_SIZE) + 1;
  const minGz = Math.floor(minZ / SUB_CELL_SIZE) - 1;
  const maxGz = Math.floor(maxZ / SUB_CELL_SIZE) + 1;

  const tunnels: TunnelSegment[] = [];
  const halls: GrandHallFeature[] = [];
  const shafts: VerticalShaftFeature[] = [];
  const rifts: VerticalRiftFeature[] = [];
  const entrances: SurfaceCaveEntrance[] = [];

  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cell = buildMacroSubterraneanCell(gx, gz, cache);
      for (let i = 0; i < cell.tunnels.length; i++) {
        const t = cell.tunnels[i];
        if (t.maxX >= minX && t.minX <= maxX && t.maxZ >= minZ && t.minZ <= maxZ) tunnels.push(t);
      }
      for (let i = 0; i < cell.halls.length; i++) {
        const h = cell.halls[i];
        if (h.maxX >= minX && h.minX <= maxX && h.maxZ >= minZ && h.minZ <= maxZ) halls.push(h);
      }
      for (let i = 0; i < cell.shafts.length; i++) {
        const sh = cell.shafts[i];
        if (sh.maxX >= minX && sh.minX <= maxX && sh.maxZ >= minZ && sh.minZ <= maxZ) shafts.push(sh);
      }
      for (let i = 0; i < cell.rifts.length; i++) {
        const rf = cell.rifts[i];
        if (rf.maxX >= minX && rf.minX <= maxX && rf.maxZ >= minZ && rf.minZ <= maxZ) rifts.push(rf);
      }
      for (let i = 0; i < cell.entrances.length; i++) {
        const ent = cell.entrances[i];
        if (ent.maxX >= minX && ent.minX <= maxX && ent.maxZ >= minZ && ent.minZ <= maxZ) {
          entrances.push(ent);
        }
      }
    }
  }

  return { tunnels, halls, shafts, rifts, entrances };
}

/**
 * Evaluates raw 3D volumetric organic cave density at global 4m lattice nodes.
 * Positive values > threshold indicate hollow cavern space; bedrock & shallow roof masks are applied after.
 */
function sampleOrganicCavernDensityAtNode(
  wx: number,
  wy: number,
  wz: number,
  seedNum: number,
): number {
  // Warped 3D fields create organic winding chambers rather than repetitive spheres
  const warpX = noise3D(wx * 0.018, wy * 0.022, wz * 0.018, seedNum + 1901) * 14;
  const warpY = noise3D(wx * 0.022, wy * 0.024, wz * 0.022, seedNum + 1933) * 6.5;
  const warpZ = noise3D(wx * 0.018, wy * 0.022, wz * 0.018, seedNum + 1979) * 14;

  const qx = wx + warpX;
  const qy = wy + warpY;
  const qz = wz + warpZ;

  // Dual ridge-tunnel intersection (values close to 0 form interconnected winding caverns)
  const nA = noise3D(qx * 0.024, qy * 0.032, qz * 0.024, seedNum + 2011);
  const nB = noise3D(qx * 0.031 + 17.3, qy * 0.038, qz * 0.031 - 11.7, seedNum + 2063);
  const tubeScore = 1 - Math.hypot(nA, nB) * 1.45;

  // Pocket chambers (large organic voids modulated gently by geological strata)
  const pocket = noise3D(qx * 0.016, qy * 0.022, qz * 0.016, seedNum + 2113);
  const strataMod = noise3D(wx * 0.008, wy * 0.024, wz * 0.008, seedNum + 2153) * 0.16;

  return Math.max(tubeScore, pocket - 0.34) + strataMod;
}

export interface ChunkSubterraneanFeatures {
  tunnels: TunnelSegment[];
  halls: GrandHallFeature[];
  shafts: VerticalShaftFeature[];
  rifts: VerticalRiftFeature[];
  entrances: SurfaceCaveEntrance[];
  minOpeningY: number;
  hasSurfaceOpening: boolean;
  seedNum: number;
}

/**
 * Collects all subterranean macro-features intersecting `[wx0..wx0+16] x [wz0..wz0+16]` ONCE per chunk
 * so voxel generation runs in microseconds across 16x16x16 sections.
 */
export function prepareChunkSubterraneanFeatures(
  cx: number,
  cz: number,
  tectonics: MacroTectonicModel,
): ChunkSubterraneanFeatures {
  const cache = getOrBuildSubterraneanCache(tectonics);
  const wx0 = cx * 16 - 2;
  const wx1 = cx * 16 + 18;
  const wz0 = cz * 16 - 2;
  const wz1 = cz * 16 + 18;

  const minGx = Math.floor(wx0 / SUB_CELL_SIZE) - 1;
  const maxGx = Math.floor(wx1 / SUB_CELL_SIZE) + 1;
  const minGz = Math.floor(wz0 / SUB_CELL_SIZE) - 1;
  const maxGz = Math.floor(wz1 / SUB_CELL_SIZE) + 1;

  const tunnels: TunnelSegment[] = [];
  const halls: GrandHallFeature[] = [];
  const shafts: VerticalShaftFeature[] = [];
  const rifts: VerticalRiftFeature[] = [];
  const entrances: SurfaceCaveEntrance[] = [];
  let minOpeningY = MAX_WORLD_Y;
  let hasSurfaceOpening = false;

  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cell = buildMacroSubterraneanCell(gx, gz, cache);

      for (let i = 0; i < cell.tunnels.length; i++) {
        const t = cell.tunnels[i];
        if (t.maxX >= wx0 && t.minX <= wx1 && t.maxZ >= wz0 && t.minZ <= wz1) {
          tunnels.push(t);
        }
      }
      for (let i = 0; i < cell.halls.length; i++) {
        const h = cell.halls[i];
        if (h.maxX >= wx0 && h.minX <= wx1 && h.maxZ >= wz0 && h.minZ <= wz1) {
          halls.push(h);
        }
      }
      for (let i = 0; i < cell.shafts.length; i++) {
        const sh = cell.shafts[i];
        if (sh.maxX >= wx0 && sh.minX <= wx1 && sh.maxZ >= wz0 && sh.minZ <= wz1) {
          shafts.push(sh);
        }
      }
      for (let i = 0; i < cell.rifts.length; i++) {
        const rf = cell.rifts[i];
        if (rf.maxX >= wx0 && rf.minX <= wx1 && rf.maxZ >= wz0 && rf.minZ <= wz1) {
          rifts.push(rf);
        }
      }
      for (let i = 0; i < cell.entrances.length; i++) {
        const ent = cell.entrances[i];
        if (ent.maxX >= wx0 && ent.minX <= wx1 && ent.maxZ >= wz0 && ent.minZ <= wz1) {
          entrances.push(ent);
          hasSurfaceOpening = true;
          if (ent.minY < minOpeningY) minOpeningY = ent.minY;
        }
      }
    }
  }

  return {
    tunnels,
    halls,
    shafts,
    rifts,
    entrances,
    minOpeningY,
    hasSurfaceOpening,
    seedNum: tectonics.seedNum,
  };
}

/**
 * Evaluates a `5x5x5` global 4m lattice covering a `16x16x16` section `(cx, cy, cz)`
 * so 4096 voxels share smooth trilinear organic cave density (32x faster than per-voxel 3D noise!).
 */
export function buildSectionDensityLattice(
  cx: number,
  cy: number,
  cz: number,
  seedNum: number,
): Float32Array {
  const lattice = new Float32Array(125); // 5 * 5 * 5
  const wx0 = cx * 16;
  const wy0 = cy * 16;
  const wz0 = cz * 16;
  let ptr = 0;
  for (let gy = 0; gy < 5; gy++) {
    const wy = wy0 + gy * 4;
    for (let gz = 0; gz < 5; gz++) {
      const wz = wz0 + gz * 4;
      for (let gx = 0; gx < 5; gx++) {
        lattice[ptr++] = sampleOrganicCavernDensityAtNode(wx0 + gx * 4, wy, wz, seedNum);
      }
    }
  }
  return lattice;
}

function sampleLatticeTrilinear(lattice: Float32Array, lx: number, ly: number, lz: number): number {
  const gx = lx >> 2;
  const gy = ly >> 2;
  const gz = lz >> 2;
  const tx = (lx & 3) * 0.25;
  const ty = (ly & 3) * 0.25;
  const tz = (lz & 3) * 0.25;

  // Packing in buildSectionDensityLattice is (gy * 5 + gz) * 5 + gx:
  // +1 = +X, +5 = +Z, +25 = +Y
  const base = (gy * 5 + gz) * 5 + gx;
  const c000 = lattice[base];
  const c100 = lattice[base + 1];
  const c001 = lattice[base + 5];
  const c101 = lattice[base + 6];
  const c010 = lattice[base + 25];
  const c110 = lattice[base + 26];
  const c011 = lattice[base + 30];
  const c111 = lattice[base + 31];

  const xY0Z0 = c000 + (c100 - c000) * tx;
  const xY0Z1 = c001 + (c101 - c001) * tx;
  const xY1Z0 = c010 + (c110 - c010) * tx;
  const xY1Z1 = c011 + (c111 - c011) * tx;

  const y0 = xY0Z0 + (xY0Z1 - xY0Z0) * tz;
  const y1 = xY1Z0 + (xY1Z1 - xY1Z0) * tz;
  return y0 + (y1 - y0) * ty;
}

function sampleSingleVoxelLatticeDensity(
  ix: number,
  iy: number,
  iz: number,
  seedNum: number,
): number {
  const gx = Math.floor(ix / 4);
  const gy = Math.floor(iy / 4);
  const gz = Math.floor(iz / 4);
  const tx = (ix - gx * 4) * 0.25;
  const ty = (iy - gy * 4) * 0.25;
  const tz = (iz - gz * 4) * 0.25;

  const x0 = gx * 4;
  const y0 = gy * 4;
  const z0 = gz * 4;

  const c000 = sampleOrganicCavernDensityAtNode(x0, y0, z0, seedNum);
  const c100 = sampleOrganicCavernDensityAtNode(x0 + 4, y0, z0, seedNum);
  const c001 = sampleOrganicCavernDensityAtNode(x0, y0, z0 + 4, seedNum);
  const c101 = sampleOrganicCavernDensityAtNode(x0 + 4, y0, z0 + 4, seedNum);
  const c010 = sampleOrganicCavernDensityAtNode(x0, y0 + 4, z0, seedNum);
  const c110 = sampleOrganicCavernDensityAtNode(x0 + 4, y0 + 4, z0, seedNum);
  const c011 = sampleOrganicCavernDensityAtNode(x0, y0 + 4, z0 + 4, seedNum);
  const c111 = sampleOrganicCavernDensityAtNode(x0 + 4, y0 + 4, z0 + 4, seedNum);

  const xY0Z0 = c000 + (c100 - c000) * tx;
  const xY0Z1 = c001 + (c101 - c001) * tx;
  const xY1Z0 = c010 + (c110 - c010) * tx;
  const xY1Z1 = c011 + (c111 - c011) * tx;

  const y0v = xY0Z0 + (xY0Z1 - xY0Z0) * tz;
  const y1v = xY1Z0 + (xY1Z1 - xY1Z0) * tz;
  return y0v + (y1v - y0v) * ty;
}

/**
 * Evaluates exact deterministic subterranean solidity & geological material at integer voxel `(ix, iy, iz)`.
 * Pre-filtered chunk features & optional 5x5x5 density lattice are supported for high-throughput section generation.
 */
export function evaluateSubterraneanVoxel(
  ix: number,
  iy: number,
  iz: number,
  surfaceY: number,
  surfaceMat: VoxelMaterialId,
  subsurfaceMat: VoxelMaterialId,
  geo: Pick<GeoSample, 'volcanicActivity' | 'isOcean' | 'landform' | 'tectonicStress'>,
  tectonics: MacroTectonicModel,
  hasSurfaceWater = false,
  preFeatures?: ChunkSubterraneanFeatures,
  densityLattice?: Float32Array,
  lx = 0,
  ly = 0,
  lz = 0,
): SubterraneanPointEvaluation {
  const depth = surfaceY - iy;
  const layer = resolveSubterraneanLayer(iy, Math.max(0, depth));

  if (iy > surfaceY) {
    return { solid: false, material: 0, layer, cavityKind: 'solid' };
  }

  // Deep Bedrock cushion near bottom bound (-208..-205) is strictly solid everywhere
  if (iy <= MIN_WORLD_Y + 3) {
    return { solid: true, material: 9, layer: 'abissal', cavityKind: 'solid' };
  }

  // Water seal cap: unbroken minimum rock roof beneath oceans, seas, rivers, lakes & marshes
  const inWaterColumn = geo.isOcean || hasSurfaceWater;
  const minRoofThickness = inWaterColumn ? 9 : 5;

  const seedNum = tectonics.seedNum;
  const features =
    preFeatures ??
    prepareChunkSubterraneanFeatures(Math.floor(ix / 16), Math.floor(iz / 16), tectonics);

  const wx = ix + 0.5;
  const wz = iz + 0.5;

  // 1. Surface Cave Entrances (only carved on dry continental terrain!)
  if (!inWaterColumn && features.entrances.length > 0 && depth <= 55) {
    for (let i = 0; i < features.entrances.length; i++) {
      const ent = features.entrances[i];
      if (
        wx < ent.minX ||
        wx > ent.maxX ||
        wz < ent.minZ ||
        wz > ent.maxZ ||
        iy < ent.minY ||
        iy > ent.maxY
      ) {
        continue;
      }

      const { distSq, t } = distSqPointToSegment2D(
        wx,
        wz,
        ent.mouthX,
        ent.mouthZ,
        ent.endX,
        ent.endZ,
      );
      const roughWobble = Math.sin(wx * 0.32 + wz * 0.28) * 0.65;
      const archRad = ent.radius * (0.95 - t * 0.14) + roughWobble;
      const horizD = Math.sqrt(distSq);

      // Amphitheater mouth lip flares slightly near t = 0 so terrain opens organically without hard square edges
      const lipFlare = t < 0.25 ? (1 - t / 0.25) * 1.6 : 0;
      const effectiveRad = archRad + lipFlare;

      if (horizD < effectiveRad) {
        const floorProfileY = Math.round(lerp(ent.mouthY, ent.targetFloorY, smoothstep(0.04, 0.96, t)));
        // Vault height tapers cleanly along ellipse profile
        const archRatio = clamp(horizD / Math.max(0.5, effectiveRad), 0, 1);
        const vaultH = Math.max(2.6, (5.2 + lipFlare * 0.8) * Math.sqrt(1 - archRatio * archRatio * 0.72));
        if (iy >= floorProfileY && iy <= floorProfileY + vaultH) {
          return { solid: false, material: 0, layer, cavityKind: 'surface_entrance' };
        }
        // Solidify natural entrance floor collar right under stepped ramp so no 3D pocket undercuts the ramp
        if (iy >= floorProfileY - 2 && iy < floorProfileY) {
          return {
            solid: true,
            material: classifySubterraneanVoxel(
              ix,
              iy,
              iz,
              surfaceY,
              surfaceMat,
              subsurfaceMat,
              geo,
              seedNum,
              'speleothem',
            ),
            layer,
            cavityKind: 'solid',
          };
        }
      }
    }
  }

  // Enforce unbroken protective cap above underground caves
  if (depth < minRoofThickness) {
    const mat =
      iy === surfaceY
        ? surfaceMat
        : classifySubterraneanVoxel(ix, iy, iz, surfaceY, surfaceMat, subsurfaceMat, geo, seedNum);
    return { solid: true, material: mat, layer, cavityKind: 'solid' };
  }

  // 2. Vertical Spiral Terraced Shafts (walkable helical rock ledge hugging outer perimeter!)
  for (let i = 0; i < features.shafts.length; i++) {
    const sh = features.shafts[i];
    if (
      wx < sh.minX ||
      wx > sh.maxX ||
      wz < sh.minZ ||
      wz > sh.maxZ ||
      iy < sh.minY ||
      iy > sh.maxY
    ) {
      continue;
    }

    const dx = wx - sh.centerX;
    const dz = wz - sh.centerZ;
    const dist = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);
    const wallWarp = Math.sin(angle * 3 + iy * 0.14 + sh.spiralPhase) * 0.85;
    const effectiveR = sh.radius + wallWarp;

    if (dist <= effectiveR && iy >= sh.bottomY && iy <= sh.topY) {
      // Spiral terraced ramp hugging wall [effectiveR - 2.6 .. effectiveR]
      if (dist >= effectiveR - 2.65) {
        const relY = iy - sh.bottomY;
        const turns = relY / sh.spiralPitch;
        const targetAng =
          ((angle - sh.spiralPhase) * sh.spiralDir) / (Math.PI * 2);
        const turnBase = Math.round(turns - targetAng);
        const rampY = sh.bottomY + (turnBase + targetAng) * sh.spiralPitch;
        const steppedRampY = Math.round(clamp(rampY, sh.bottomY, sh.topY - 2));

        // Solidify ledge steps [-1..0] below rampY while keeping >5m headroom above!
        if (iy <= steppedRampY && iy >= steppedRampY - 1) {
          const mat = classifySubterraneanVoxel(
            ix,
            iy,
            iz,
            surfaceY,
            surfaceMat,
            subsurfaceMat,
            geo,
            seedNum,
            'speleothem',
          );
          return { solid: true, material: mat, layer, cavityKind: 'solid' };
        }
      }
      return { solid: false, material: 0, layer, cavityKind: 'vertical_shaft' };
    }

    // Bottom safety floor slab for vertical shaft
    if (dist <= effectiveR + 1.5 && iy >= sh.bottomY - 3 && iy < sh.bottomY) {
      return {
        solid: true,
        material: classifySubterraneanVoxel(
          ix,
          iy,
          iz,
          surfaceY,
          surfaceMat,
          subsurfaceMat,
          geo,
          seedNum,
          'abyss_rim',
        ),
        layer,
        cavityKind: 'solid',
      };
    }
  }

  // 3. Rare Grand Subterranean Halls (pillars, vaulted dome, speleothems, terraced ledges, optional abyss)
  for (let i = 0; i < features.halls.length; i++) {
    const h = features.halls[i];
    if (
      wx < h.minX ||
      wx > h.maxX ||
      wz < h.minZ ||
      wz > h.maxZ ||
      iy < h.minY ||
      iy > h.maxY
    ) {
      continue;
    }

    const dx = wx - h.centerX;
    const dz = wz - h.centerZ;
    const horizDist = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const organicRim =
      1 +
      0.16 * Math.sin(ang * 3 + h.lobePhase) +
      0.09 * Math.cos(ang * 5 - h.lobePhase * 1.3);
    const maxR = h.radiusXZ * organicRim;

    if (horizDist < maxR) {
      const radialT = horizDist / maxR;
      // Terraced perimeter rocky shelf around outer ring (stepped gently in 1m levels)
      const terraceLift =
        radialT > 0.66
          ? Math.round(smoothstep(0.66, 0.96, radialT) * 3.5)
          : 0;
      const floorJitter = Math.round(Math.sin(wx * 0.12) * Math.cos(wz * 0.12) * 0.65);
      let hallFloorY = h.floorY + terraceLift + floorJitter;

      // Internal chasm/abyss fissure on one quadrant of deep halls
      if (h.abyssFissure) {
        const af = h.abyssFissure;
        const ax0 = af.x - af.dirX * af.halfLen;
        const az0 = af.z - af.dirZ * af.halfLen;
        const ax1 = af.x + af.dirX * af.halfLen;
        const az1 = af.z + af.dirZ * af.halfLen;
        const seg = distSqPointToSegment2D(wx, wz, ax0, az0, ax1, az1);
        const wWarp = Math.sin(seg.t * Math.PI * 3) * 0.85;
        if (Math.sqrt(seg.distSq) < af.halfWidth + wWarp) {
          hallFloorY = h.floorY - af.depth;
        }
      }

      const domeProfile = Math.sqrt(Math.max(0, 1 - radialT * radialT * 0.86));
      const ceilWave = Math.sin(wx * 0.14 + wz * 0.11) * 1.4;
      const hallCeilY = h.floorY + Math.max(4.5, h.domeHeight * domeProfile + ceilWave);

      if (iy >= hallFloorY && iy <= hallCeilY) {
        // Check natural flared rock pillars supporting vaulted dome
        for (let p = 0; p < h.pillars.length; p++) {
          const pil = h.pillars[p];
          const pDist = Math.hypot(wx - pil.x, wz - pil.z);
          const midT = clamp((iy - hallFloorY) / Math.max(4, hallCeilY - hallFloorY), 0, 1);
          const flare = 1 + Math.pow(Math.abs(midT - 0.5) * 2, 1.8) * 0.65;
          const pWobble = Math.sin(iy * 0.45 + p * 2.1) * 0.25;
          if (pDist <= pil.baseRadius * flare + pWobble) {
            const isCrystalBand = midT > 0.16 && midT < 0.34 && hash3i(ix, iy, iz, seedNum + 991) > 0.82;
            return {
              solid: true,
              material: classifySubterraneanVoxel(
                ix,
                iy,
                iz,
                surfaceY,
                surfaceMat,
                subsurfaceMat,
                geo,
                seedNum,
                isCrystalBand ? 'crystal' : 'pillar',
              ),
              layer,
              cavityKind: 'solid',
            };
          }
        }

        // Check hanging stalactites & floor stalagmites
        for (let s = 0; s < h.speleothems.length; s++) {
          const sp = h.speleothems[s];
          const sDist = Math.hypot(wx - sp.x, wz - sp.z);
          if (sDist > sp.radius + 0.5) continue;
          if (sp.fromCeiling) {
            const drop = hallCeilY - iy;
            if (drop >= 0 && drop <= sp.length) {
              const coneR = sp.radius * (1 - drop / sp.length);
              if (sDist <= coneR) {
                return {
                  solid: true,
                  material: classifySubterraneanVoxel(
                    ix,
                    iy,
                    iz,
                    surfaceY,
                    surfaceMat,
                    subsurfaceMat,
                    geo,
                    seedNum,
                    'speleothem',
                  ),
                  layer,
                  cavityKind: 'solid',
                };
              }
            }
          } else {
            const rise = iy - hallFloorY;
            if (rise >= 0 && rise <= sp.length) {
              const coneR = sp.radius * (1 - rise / sp.length);
              if (sDist <= coneR) {
                const crystalTip = rise > sp.length * 0.72 && hash3i(ix, iy, iz, seedNum + 955) > 0.6;
                return {
                  solid: true,
                  material: classifySubterraneanVoxel(
                    ix,
                    iy,
                    iz,
                    surfaceY,
                    surfaceMat,
                    subsurfaceMat,
                    geo,
                    seedNum,
                    crystalTip ? 'crystal' : 'speleothem',
                  ),
                  layer,
                  cavityKind: 'solid',
                };
              }
            }
          }
        }

        return { solid: false, material: 0, layer, cavityKind: 'grand_hall' };
      }

      // Luminous crystal vein floor/wall crust lining Grand Hall perimeter
      if (iy >= hallFloorY - 2 && iy < hallFloorY) {
        const edgeCrystal =
          radialT > 0.72 && hash3i(ix >> 1, iy, iz >> 1, seedNum + 881) > 0.84;
        return {
          solid: true,
          material: classifySubterraneanVoxel(
            ix,
            iy,
            iz,
            surfaceY,
            surfaceMat,
            subsurfaceMat,
            geo,
            seedNum,
            edgeCrystal ? 'crystal' : 'rock',
          ),
          layer,
          cavityKind: 'solid',
        };
      }
    }
  }

  // 4. Deep Vertical Tectonic Rifts & Abysmal Fissures
  for (let i = 0; i < features.rifts.length; i++) {
    const rf = features.rifts[i];
    if (
      wx < rf.minX ||
      wx > rf.maxX ||
      wz < rf.minZ ||
      wz > rf.maxZ ||
      iy < rf.minY ||
      iy > rf.maxY
    ) {
      continue;
    }
    const { distSq, t } = distSqPointToSegment2D(wx, wz, rf.x0, rf.z0, rf.x1, rf.z1);
    const fissureBend = Math.sin(t * Math.PI * 3 + iy * 0.08) * 1.4;
    const widthAtY = rf.halfWidth * (0.75 + 0.35 * smoothstep(rf.bottomY, rf.topY, iy));
    const taperEnds = Math.sin(t * Math.PI);
    const effW = (widthAtY + Math.abs(fissureBend) * 0.3) * (0.35 + 0.65 * taperEnds);

    if (distSq <= effW * effW && iy >= rf.bottomY && iy <= rf.topY) {
      return { solid: false, material: 0, layer, cavityKind: 'vertical_rift' };
    }
  }

  // 5. Continuous Winding Spline Tunnel Networks
  // Evaluate all airways first, while tracking whether any tunnel floor collar sits right above (ix, iy, iz)
  // so intersecting tunnels never plug each other, yet organic caverns underneath never punch floor holes.
  let inTunnelFloorCollar = false;
  for (let i = 0; i < features.tunnels.length; i++) {
    const seg = features.tunnels[i];
    if (
      wx < seg.minX ||
      wx > seg.maxX ||
      wz < seg.minZ ||
      wz > seg.maxZ ||
      iy < seg.minY ||
      iy > seg.maxY
    ) {
      continue;
    }

    const hit = distanceToTunnelSpline2D(wx, wz, seg);
    const floorY = Math.round(hit.cy);
    const roughRaw = Math.sin(wx * 0.22 + iy * 0.27) * Math.cos(wz * 0.22 - iy * 0.21) * 0.58;
    const rough = iy <= floorY + 1 ? roughRaw * 0.22 : roughRaw;
    let rXZ = seg.radiusXZ + rough;

    // Optional natural rockfall constriction on one side while preserving >= 2.3m walkable pass
    if (seg.hasConstriction) {
      const cDist = Math.abs(hit.t - seg.constrictionT);
      if (cDist < 0.14) {
        const pinch = (1 - cDist / 0.14) * 0.36;
        rXZ = Math.max(2.3, rXZ * (1 - pinch));
      }
    }

    const hDist = Math.sqrt(hit.horizDistSq);
    if (hDist <= rXZ) {
      const radialFrac = hDist / Math.max(0.6, rXZ);
      const ceilH = Math.max(2.8, seg.heightY * Math.sqrt(Math.max(0, 1 - radialFrac * radialFrac * 0.72)));
      if (iy >= floorY && iy <= floorY + ceilH) {
        return { solid: false, material: 0, layer, cavityKind: 'tunnel' };
      }
    }
    if (hDist <= rXZ + 0.65 && iy >= floorY - 2 && iy < floorY) {
      inTunnelFloorCollar = true;
    }
  }

  if (inTunnelFloorCollar) {
    const mat = classifySubterraneanVoxel(
      ix,
      iy,
      iz,
      surfaceY,
      surfaceMat,
      subsurfaceMat,
      geo,
      seedNum,
      'rock',
    );
    return { solid: true, material: mat, layer, cavityKind: 'solid' };
  }

  // 6. Volumetric 3D Organic Cavern Field (smooth gradual transition across depth & strata without sudden shelves)
  // Uses exact 4m world lattice trilinear interpolation
  const rawDensity = densityLattice
    ? sampleLatticeTrilinear(densityLattice, lx, ly, lz)
    : sampleSingleVoxelLatticeDensity(ix, iy, iz, seedNum);

  const depthBlend = lerp(0.64, 0.56, smoothstep(12, 46, depth));
  const interBlend = lerp(depthBlend, 0.52, smoothstep(-84, -106, iy));
  const smoothThreshold = lerp(interBlend, 0.58, smoothstep(-146, -168, iy));

  // Slightly increase tectonic cavern prevalence under cordilleras & volcanic hotspots
  const stressBonus = geo.tectonicStress * 0.06 + (geo.volcanicActivity > 0.45 ? 0.05 : 0);
  if (rawDensity + stressBonus > smoothThreshold) {
    return { solid: false, material: 0, layer, cavityKind: 'organic_cavern' };
  }

  // Solid rock voxel: classify realistic regional & depth-layered mineral / crystal / rock material
  const mat = classifySubterraneanVoxel(
    ix,
    iy,
    iz,
    surfaceY,
    surfaceMat,
    subsurfaceMat,
    geo,
    seedNum,
  );
  return { solid: true, material: mat, layer, cavityKind: 'solid' };
}
