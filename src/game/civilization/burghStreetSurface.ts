import { gradientNoise2D } from '../world/prng';
import { VoxelMaterialId } from '../world/worldConfig';
import {
  BURGH_STREET_BOUND_RADIUS,
  BurghRoadTier,
  getResolvedBurghRoadGraph,
} from './burghRoadNetwork';

export interface BurghStreetSample {
  /** 0..1 overall paving influence (0 = untouched natural terrain, 1 = full paved street core). */
  pavingStrength: number;
  /** True when inside solid walkable cobblestone carriageway (`VoxelMaterialId = 13`). */
  isCorePaving: boolean;
  tier: BurghRoadTier | 'pocket';
  primaryMaterial: VoxelMaterialId;
  primaryAtlas: number;
  secondaryAtlas: number;
  atlasBlend: number;
  tintRgb: readonly [number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates flush terrain-integrated medieval cobblestone paving & organic shoulder wear
 * for any `(wx, wz)` inside Burgo de Pedralva's street/pocket network.
 * Allocation-minimal & deterministic; returns `null` immediately outside the burgh bounding box.
 */
export function evaluateBurghStreetAt(
  wx: number,
  wz: number,
  anchorX: number,
  anchorZ: number,
  seedNum: number,
): BurghStreetSample | null {
  if (
    Math.abs(wx - anchorX) > BURGH_STREET_BOUND_RADIUS ||
    Math.abs(wz - anchorZ) > BURGH_STREET_BOUND_RADIUS
  ) {
    return null;
  }

  const graph = getResolvedBurghRoadGraph(anchorX, anchorZ);

  const relX = wx - anchorX;
  const relZ = wz - anchorZ;

  // Compute organic edge jitter in burgh-local space (subtle irregular medieval edge, zero world-offset drift)
  const edgeWobble =
    gradientNoise2D(relX * 0.34, relZ * 0.34, seedNum + 509) * 0.26 +
    gradientNoise2D(relX * 0.11, relZ * 0.11, seedNum + 613) * 0.18;

  let minSignedDist = Infinity;
  let bestTier: BurghRoadTier | 'pocket' = 'alley';

  // 1. Evaluate irregular lobed trading pockets (Largo da Balança, Pátio dos Mercadores, etc.)
  for (let i = 0; i < graph.pockets.length; i++) {
    const p = graph.pockets[i];
    const dx = wx - p.cx;
    const dz = wz - p.cz;
    if (Math.abs(dx) > p.rx + 2.6 || Math.abs(dz) > p.rz + 2.6) continue;
    const lx = dx * p.cosYaw - dz * p.sinYaw;
    const lz = dx * p.sinYaw + dz * p.cosYaw;
    const ang = Math.atan2(lz, lx);
    const lobe =
      1 +
      Math.sin(ang * 3 + i * 1.4) * 0.08 * p.lobeAmp +
      Math.cos(ang * 5 - i * 0.9) * 0.05 * p.lobeAmp;
    const normR = Math.hypot(lx / (p.rx * lobe), lz / (p.rz * lobe));
    const signedDist = (normR - 1.0) * Math.min(p.rx, p.rz) + edgeWobble * 0.85;
    if (signedDist < minSignedDist) {
      minSignedDist = signedDist;
      bestTier = 'pocket';
    }
  }

  // 2. Evaluate curved/bent hierarchical street segments
  for (let i = 0; i < graph.segments.length; i++) {
    const s = graph.segments[i];
    const minX = Math.min(s.x0, s.x1) - s.halfWidth - 1.8;
    const maxX = Math.max(s.x0, s.x1) + s.halfWidth + 1.8;
    const minZ = Math.min(s.z0, s.z1) - s.halfWidth - 1.8;
    const maxZ = Math.max(s.z0, s.z1) + s.halfWidth + 1.8;
    if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;

    const dx = s.x1 - s.x0;
    const dz = s.z1 - s.z0;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? clamp(((wx - s.x0) * dx + (wz - s.z0) * dz) / lenSq, 0, 1) : 0;
    const px = s.x0 + dx * t;
    const pz = s.z0 + dz * t;
    const dist = Math.hypot(wx - px, wz - pz);

    // Subtle organic width breathing along street length
    const signedDist = dist - (s.halfWidth + edgeWobble);
    if (signedDist < minSignedDist) {
      minSignedDist = signedDist;
      bestTier = s.tier;
    }
  }

  // Beyond shoulder blend zone (~0.95m beyond nominal edge) -> untouched terrain
  if (minSignedDist > 0.95) {
    return null;
  }

  // Smooth transition: <= -0.15 -> core paving (1.0), -0.15 .. +0.95 -> feathered earth/cobble verge
  const pavingStrength = 1 - smoothstep(-0.18, 0.95, minSignedDist);
  if (pavingStrength <= 0.04) {
    return null;
  }

  const isCorePaving = minSignedDist <= 0.22;
  const wearNoise = gradientNoise2D(relX * 0.24, relZ * 0.24, seedNum + 733) * 0.5 + 0.5;
  const stoneTone = gradientNoise2D(relX * 0.14, relZ * 0.14, seedNum + 857);

  // Tile 15 = medieval dressed cobblestone setts; Tile 4 = fluvial gravel; Tile 1 = compacted loam/earth; Tile 0 = turf
  let primaryAtlas = 15;
  let secondaryAtlas = 1;
  let atlasBlend = 0;

  if (bestTier === 'main' || bestTier === 'pocket') {
    primaryAtlas = 15;
    secondaryAtlas = minSignedDist > 0.1 ? 1 : 4;
    atlasBlend = isCorePaving
      ? clamp(0.08 + wearNoise * 0.14 + Math.max(0, minSignedDist + 0.35) * 0.22, 0, 0.42)
      : clamp(0.45 + (1 - pavingStrength) * 0.45, 0.35, 0.9);
  } else if (bestTier === 'secondary') {
    primaryAtlas = wearNoise > 0.72 && minSignedDist > -0.35 ? 4 : 15;
    secondaryAtlas = minSignedDist > 0.05 ? 1 : 4;
    atlasBlend = isCorePaving
      ? clamp(0.16 + wearNoise * 0.2, 0.12, 0.48)
      : clamp(0.5 + (1 - pavingStrength) * 0.42, 0.4, 0.92);
  } else {
    // Narrow alleys: blend stone pavers with worn earth & pebbles
    primaryAtlas = wearNoise > 0.55 ? 4 : 15;
    secondaryAtlas = 1;
    atlasBlend = isCorePaving
      ? clamp(0.22 + wearNoise * 0.25, 0.16, 0.54)
      : clamp(0.55 + (1 - pavingStrength) * 0.38, 0.45, 0.94);
  }

  // Warm weathered granite / limestone palette subtly cooler in alleys, warmer on market cobbles
  const warmth = stoneTone * 0.035;
  const baseLum =
    bestTier === 'pocket'
      ? 0.56
      : bestTier === 'main'
        ? 0.53
        : bestTier === 'secondary'
          ? 0.50
          : 0.47;

  return {
    pavingStrength,
    isCorePaving,
    tier: bestTier,
    primaryMaterial: isCorePaving ? 13 : 4,
    primaryAtlas,
    secondaryAtlas,
    atlasBlend,
    tintRgb: [
      clamp(baseLum + 0.03 + warmth, 0.34, 0.68),
      clamp(baseLum + 0.005 + warmth * 0.6, 0.32, 0.65),
      clamp(baseLum - 0.035 - warmth * 0.4, 0.28, 0.60),
    ],
  };
}
