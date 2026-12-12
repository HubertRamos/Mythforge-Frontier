import { BurghStreetSample } from '../civilization/burghStreetSurface';
import { gradientNoise2D } from '../world/prng';
import { VoxelMaterialId } from '../world/worldConfig';
import {
  FreeBuildPavingData,
  FreeBuildPlazaArea,
  FreeBuildStreetStroke,
  PavingSurfaceKind,
} from './freeBuildTypes';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function distanceToPolyline(
  wx: number,
  wz: number,
  points: readonly { x: number; z: number }[],
): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) {
    return Math.hypot(wx - points[0].x, wz - points[0].z);
  }
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? clamp(((wx - a.x) * dx + (wz - a.z) * dz) / lenSq, 0, 1) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(wx - px, wz - pz);
    if (d < best) best = d;
  }
  return best;
}

function surfaceStyling(
  surface: PavingSurfaceKind,
  isCore: boolean,
  pavingStrength: number,
  minSignedDist: number,
  wearNoise: number,
  tone: number,
): {
  primaryMaterial: VoxelMaterialId;
  primaryAtlas: number;
  secondaryAtlas: number;
  atlasBlend: number;
  tintRgb: readonly [number, number, number];
} {
  if (surface === 'stone') {
    const base = 0.56 + tone * 0.03;
    return {
      primaryMaterial: isCore ? 5 : 4,
      primaryAtlas: 5,
      secondaryAtlas: isCore ? 15 : 1,
      atlasBlend: isCore ? clamp(0.12 + wearNoise * 0.16, 0.08, 0.36) : clamp(0.42 + (1 - pavingStrength) * 0.45, 0.3, 0.88),
      tintRgb: [clamp(base + 0.01, 0.35, 0.72), clamp(base + 0.01, 0.35, 0.72), clamp(base + 0.02, 0.36, 0.74)],
    };
  }
  if (surface === 'earth') {
    const base = 0.48 + tone * 0.035;
    return {
      primaryMaterial: isCore ? 4 : 1,
      primaryAtlas: wearNoise > 0.52 ? 4 : 1,
      secondaryAtlas: 0,
      atlasBlend: isCore ? clamp(0.18 + wearNoise * 0.22, 0.1, 0.45) : clamp(0.45 + (1 - pavingStrength) * 0.45, 0.35, 0.92),
      tintRgb: [clamp(base + 0.06, 0.34, 0.68), clamp(base, 0.3, 0.62), clamp(base - 0.08, 0.24, 0.52)],
    };
  }
  if (surface === 'timber') {
    const base = 0.5 + tone * 0.03;
    return {
      primaryMaterial: isCore ? 6 : 4,
      primaryAtlas: 10,
      secondaryAtlas: 1,
      atlasBlend: isCore ? clamp(0.08 + wearNoise * 0.14, 0.05, 0.32) : clamp(0.44 + (1 - pavingStrength) * 0.45, 0.32, 0.9),
      tintRgb: [clamp(base + 0.08, 0.35, 0.72), clamp(base - 0.01, 0.28, 0.62), clamp(base - 0.11, 0.22, 0.5)],
    };
  }
  // Default 'cobble'
  const warmth = tone * 0.035;
  const baseLum = 0.54;
  return {
    primaryMaterial: isCore ? 13 : 4,
    primaryAtlas: 15,
    secondaryAtlas: minSignedDist > 0.1 ? 1 : 4,
    atlasBlend: isCore
      ? clamp(0.1 + wearNoise * 0.14 + Math.max(0, minSignedDist + 0.35) * 0.2, 0.08, 0.42)
      : clamp(0.45 + (1 - pavingStrength) * 0.45, 0.35, 0.9),
    tintRgb: [
      clamp(baseLum + 0.03 + warmth, 0.34, 0.68),
      clamp(baseLum + 0.005 + warmth * 0.6, 0.32, 0.65),
      clamp(baseLum - 0.035 - warmth * 0.4, 0.28, 0.6),
    ],
  };
}

/**
 * Evaluates terrain-conforming streets, alleys, and plazas created in Free Building Mode.
 * Returns the exact `BurghStreetSample` shape consumed by `chunkSystem.ts` and `worldMaterialSystem.ts`.
 */
export function evaluateFreeBuildPavingAt(
  wx: number,
  wz: number,
  paving: FreeBuildPavingData | null | undefined,
  seedNum: number,
): BurghStreetSample | null {
  if (!paving || (paving.streets.length === 0 && paving.plazas.length === 0)) {
    return null;
  }

  const edgeWobble =
    gradientNoise2D(wx * 0.32, wz * 0.32, seedNum + 419) * 0.22 +
    gradientNoise2D(wx * 0.12, wz * 0.12, seedNum + 607) * 0.14;

  let minSignedDist = Infinity;
  let chosenSurface: PavingSurfaceKind = 'cobble';
  let chosenTier: BurghStreetSample['tier'] = 'secondary';

  for (let i = 0; i < paving.plazas.length; i++) {
    const plaza = paving.plazas[i];
    const dx = wx - plaza.centerX;
    const dz = wz - plaza.centerZ;
    if (Math.abs(dx) > plaza.radius + 2.2 || Math.abs(dz) > plaza.radius + 2.2) continue;
    const signedDist = Math.hypot(dx, dz) - (plaza.radius + edgeWobble * 0.65);
    if (signedDist < minSignedDist) {
      minSignedDist = signedDist;
      chosenSurface = plaza.surfaceKind;
      chosenTier = 'pocket';
    }
  }

  for (let i = 0; i < paving.streets.length; i++) {
    const st = paving.streets[i];
    if (st.points.length === 0) continue;
    const halfW = Math.max(0.8, st.width * 0.5);
    const d = distanceToPolyline(wx, wz, st.points);
    const signedDist = d - (halfW + edgeWobble * 0.75);
    if (signedDist < minSignedDist) {
      minSignedDist = signedDist;
      chosenSurface = st.surfaceKind;
      chosenTier =
        st.hierarchy === 'avenida' || st.hierarchy === 'rua_principal'
          ? 'main'
          : st.hierarchy === 'rua_secundaria'
            ? 'secondary'
            : 'alley';
    }
  }

  if (minSignedDist > 0.95) {
    return null;
  }

  const pavingStrength = 1 - smoothstep(-0.18, 0.95, minSignedDist);
  if (pavingStrength <= 0.04) {
    return null;
  }

  const isCorePaving = minSignedDist <= 0.22;
  const wearNoise = gradientNoise2D(wx * 0.24, wz * 0.24, seedNum + 733) * 0.5 + 0.5;
  const stoneTone = gradientNoise2D(wx * 0.14, wz * 0.14, seedNum + 857);
  const styled = surfaceStyling(
    chosenSurface,
    isCorePaving,
    pavingStrength,
    minSignedDist,
    wearNoise,
    stoneTone,
  );

  return {
    pavingStrength,
    isCorePaving,
    tier: chosenTier,
    primaryMaterial: styled.primaryMaterial,
    primaryAtlas: styled.primaryAtlas,
    secondaryAtlas: styled.secondaryAtlas,
    atlasBlend: styled.atlasBlend,
    tintRgb: styled.tintRgb,
  };
}

export function isPointOnFreeBuildPaving(
  wx: number,
  wz: number,
  paving: FreeBuildPavingData | null | undefined,
  margin = 0.6,
): boolean {
  if (!paving) return false;
  for (let i = 0; i < paving.plazas.length; i++) {
    const p = paving.plazas[i];
    if (Math.hypot(wx - p.centerX, wz - p.centerZ) <= p.radius + margin) {
      return true;
    }
  }
  for (let i = 0; i < paving.streets.length; i++) {
    const s = paving.streets[i];
    if (distanceToPolyline(wx, wz, s.points) <= s.width * 0.5 + margin) {
      return true;
    }
  }
  return false;
}

export function computeStreetWorldBounds(
  street: FreeBuildStreetStroke,
  pad = 2.5,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const halfW = street.width * 0.5 + pad;
  for (const pt of street.points) {
    if (pt.x - halfW < minX) minX = pt.x - halfW;
    if (pt.x + halfW > maxX) maxX = pt.x + halfW;
    if (pt.z - halfW < minZ) minZ = pt.z - halfW;
    if (pt.z + halfW > maxZ) maxZ = pt.z + halfW;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  }
  return { minX, maxX, minZ, maxZ };
}

export function computePlazaWorldBounds(
  plaza: FreeBuildPlazaArea,
  pad = 2.5,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const r = plaza.radius + pad;
  return {
    minX: plaza.centerX - r,
    maxX: plaza.centerX + r,
    minZ: plaza.centerZ - r,
    maxZ: plaza.centerZ + r,
  };
}
