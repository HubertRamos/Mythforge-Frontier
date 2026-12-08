import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
} from '../building/buildingTypes';
import { hashSeed, mulberry32 } from '../world/prng';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import {
  CivilizationRecord,
  SettlementArchitecturalProp,
  SettlementBuildingBlueprint,
  SettlementBuildingRole,
  SettlementPhysicalLayout,
  SettlementRecord,
  SettlementRoadSegment,
  SettlementVegetationExclusion,
} from './civilizationTypes';

export const SETTLEMENT_LAYOUT_VERSION = 1;

const CELL = BUILDING_CELL_SIZE; // 3.0m
const HALF = CELL * 0.5; // 1.5m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const H = BUILDING_WALL_HEIGHT; // 2.6m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampCoord(v: number): number {
  return clamp(v, -WORLD_HALF_SIZE + 28, WORLD_HALF_SIZE - 28);
}

function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rotateLocalXZ(
  lx: number,
  lz: number,
  yaw: number,
): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: lx * c + lz * s,
    z: -lx * s + lz * c,
  };
}

/**
 * Matches voxel surface top height used by ChunkStreamingManager & Terrain physics:
 * `Math.round(world.getElevationAt(x, z)) + 1`.
 */
function sampleVoxelSurfaceTop(world: WorldGeographicModel, x: number, z: number): number {
  return Math.round(world.getElevationAt(x, z)) + 1;
}

export function resolveSocietyMaterialTier(
  society: Pick<CivilizationRecord, 'organizationType' | 'culturalIdentity' | 'arcaneKnowledge'>,
  settlement: Pick<SettlementRecord, 'scale' | 'biome'>,
): BuildingMaterialTier {
  const rel = society.culturalIdentity.environmentRelation;
  const style = society.culturalIdentity.architecturalStyle.toLowerCase();

  if (
    settlement.scale === 'specialized' &&
    society.arcaneKnowledge.length > 0 &&
    (style.includes('observat') || style.includes('cúpula') || style.includes('monólito'))
  ) {
    return 'arcane';
  }
  if (settlement.scale === 'camp' || society.organizationType === 'nomadic') {
    return 'wood';
  }
  if (
    settlement.scale === 'fortress' ||
    settlement.scale === 'administrative_center' ||
    rel === 'extractive' ||
    style.includes('pedra') ||
    style.includes('muralha') ||
    style.includes('escarpada') ||
    style.includes('cidadela')
  ) {
    return 'stone';
  }
  if (
    settlement.scale === 'city' &&
    (society.organizationType === 'empire' || society.organizationType === 'kingdom')
  ) {
    return style.includes('ferro') || style.includes('bronze') ? 'metal' : 'stone';
  }
  if (rel === 'harmonious' || rel === 'stewardship' || settlement.biome === 'temperate_forest') {
    return 'wood';
  }
  return settlement.scale === 'city' ? 'stone' : 'wood';
}

interface TerrainPlotAssessment {
  valid: boolean;
  baseY: number;
  maxDelta: number;
  hasWater: boolean;
  waterDepth: number;
}

function assessDryPlot(
  world: WorldGeographicModel,
  cx: number,
  cz: number,
  radius: number,
  maxAllowedDelta: number,
): TerrainPlotAssessment {
  if (
    cx - radius < -WORLD_HALF_SIZE + 16 ||
    cx + radius > WORLD_HALF_SIZE - 16 ||
    cz - radius < -WORLD_HALF_SIZE + 16 ||
    cz + radius > WORLD_HALF_SIZE - 16
  ) {
    return { valid: false, baseY: SEA_LEVEL, maxDelta: 99, hasWater: true, waterDepth: 99 };
  }

  const centerGeo = world.sampleAt(cx, cz);
  const centerWater = world.sampleWaterAt(cx, cz, 0, centerGeo.elevation);
  if (centerGeo.isOcean || centerGeo.elevation < SEA_LEVEL + 0.5 || (centerWater.hasWater && centerWater.depth > 0.12)) {
    return { valid: false, baseY: SEA_LEVEL, maxDelta: 99, hasWater: true, waterDepth: centerWater.depth };
  }

  let minE = centerGeo.elevation;
  let maxE = centerGeo.elevation;
  const rProbe = Math.max(1.5, radius * 0.8);
  const probes = [
    [cx + rProbe, cz],
    [cx - rProbe, cz],
    [cx, cz + rProbe],
    [cx, cz - rProbe],
  ];
  for (let i = 0; i < probes.length; i++) {
    const px = probes[i][0];
    const pz = probes[i][1];
    const g = world.sampleAt(px, pz);
    const w = world.sampleWaterAt(px, pz, 0, g.elevation);
    if (g.isOcean || g.elevation < SEA_LEVEL + 0.1 || (w.hasWater && w.depth > 0.22)) {
      return { valid: false, baseY: SEA_LEVEL, maxDelta: 99, hasWater: true, waterDepth: w.depth };
    }
    if (g.elevation < minE) minE = g.elevation;
    if (g.elevation > maxE) maxE = g.elevation;
  }

  const maxDelta = maxE - minE;
  // Anchor toward plot center so deep -1.25m plinth skirts cover downhill edges without burying uphill faces
  const anchorElev = centerGeo.elevation * 0.8 + minE * 0.2;
  return {
    valid: maxDelta <= maxAllowedDelta,
    baseY: Math.round(anchorElev) + 1,
    maxDelta,
    hasWater: false,
    waterDepth: 0,
  };
}

function findBestDryPlot(
  world: WorldGeographicModel,
  anchorX: number,
  anchorZ: number,
  idealDist: number,
  preferredAngle: number,
  footprintRadius: number,
  existing: readonly { x: number; z: number; r: number }[],
  maxSlopeDelta = 2.6,
  extraMargin = 1.6,
): { x: number; z: number; y: number } | null {
  let best: { x: number; z: number; y: number; score: number } | null = null;
  const distSteps = [idealDist, idealDist + 5, Math.max(5, idealDist - 4), idealDist + 11, idealDist + 18];
  const angSteps = [0, 0.35, -0.35, 0.72, -0.72, 1.15, -1.15, 1.65, -1.65, 2.2, -2.2, Math.PI];

  for (let di = 0; di < distSteps.length; di++) {
    const d = distSteps[di];
    for (let ai = 0; ai < angSteps.length; ai++) {
      const ang = preferredAngle + angSteps[ai];
      const cx = clampCoord(anchorX + Math.cos(ang) * d);
      const cz = clampCoord(anchorZ + Math.sin(ang) * d);

      let overlaps = false;
      for (let e = 0; e < existing.length; e++) {
        const minGap = existing[e].r + footprintRadius + extraMargin;
        const dx = cx - existing[e].x;
        const dz = cz - existing[e].z;
        if (dx * dx + dz * dz < minGap * minGap) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      const assess = assessDryPlot(world, cx, cz, footprintRadius, maxSlopeDelta);
      if (!assess.valid) continue;

      const score = assess.maxDelta * 2.5 + di * 1.4 + Math.abs(angSteps[ai]) * 0.8;
      if (!best || score < best.score) {
        best = { x: cx, z: cz, y: assess.baseY, score };
      }
    }
    if (best && best.score < 2.2) break;
  }

  return best ? { x: best.x, z: best.z, y: best.y } : null;
}

function findShoreDockSpot(
  world: WorldGeographicModel,
  plazaX: number,
  plazaZ: number,
  existing: readonly { x: number; z: number; r: number }[],
): { x: number; z: number; y: number; yaw: number } | null {
  let best: { x: number; z: number; y: number; yaw: number; dist: number } | null = null;
  for (let ai = 0; ai < 16; ai++) {
    const ang = (ai / 16) * Math.PI * 2;
    const dirX = Math.cos(ang);
    const dirZ = Math.sin(ang);
    for (let d = 14; d <= 92; d += 4) {
      const wx = clampCoord(plazaX + dirX * d);
      const wz = clampCoord(plazaZ + dirZ * d);
      const g = world.sampleAt(wx, wz);
      const w = world.sampleWaterAt(wx, wz, 0, g.elevation);
      if (w.hasWater && w.depth >= 0.35 && w.depth <= 4.5 && !w.isWaterfall) {
        // Ensure previous step toward plaza is dry shoreline
        const landX = wx - dirX * 4.5;
        const landZ = wz - dirZ * 4.5;
        const lg = world.sampleAt(landX, landZ);
        const lw = world.sampleWaterAt(landX, landZ, 0, lg.elevation);
        if (lw.hasWater && lw.depth > 0.25) continue;

        let overlaps = false;
        for (let e = 0; e < existing.length; e++) {
          if (Math.hypot(wx - existing[e].x, wz - existing[e].z) < existing[e].r + 3.2) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        const yaw = Math.atan2(dirX, dirZ);
        const waterDeckY = round2(w.baseSurfaceY + 0.55);
        if (!best || d < best.dist) {
          best = { x: round2(wx), z: round2(wz), y: waterDeckY, yaw: round2(yaw), dist: d };
        }
        break;
      }
    }
  }
  return best ? { x: best.x, z: best.z, y: best.y, yaw: best.yaw } : null;
}

function makeStructuralPiece(
  id: string,
  pieceId: BuildingPieceId,
  tier: BuildingMaterialTier,
  originX: number,
  originY: number,
  originZ: number,
  buildingYaw: number,
  localX: number,
  localY: number,
  localZ: number,
  localYaw: number,
  accentHex: string,
  settlementId: string,
  buildingId: string,
  isOpen?: boolean,
): BuildingInstance {
  const off = rotateLocalXZ(localX, localZ, buildingYaw);
  return {
    id,
    pieceId,
    materialTier: tier,
    position: {
      x: round2(originX + off.x),
      y: round2(originY + localY),
      z: round2(originZ + off.z),
    },
    yaw: round2(normalizeAngle(buildingYaw + localYaw)),
    connections: [],
    supported: true,
    supportDepth: pieceId === 'foundation' ? 0 : pieceId === 'wall' || pieceId === 'pillar' || pieceId === 'doorframe' ? 1 : 2,
    stability: pieceId === 'foundation' ? 1 : 0.85,
    isOpen: pieceId === 'door' ? Boolean(isOpen) : undefined,
    culturalAccentHex: accentHex,
    settlementId,
    settlementBuildingId: buildingId,
  };
}

/**
 * Helper to assemble genuine multi-piece modular buildings from the 8 architectural
 * BuildingPieceIds (foundation, pillar, wall, doorframe, door, floor, stair, roof).
 */
function buildCottageModules(params: {
  settlementId: string;
  buildingId: string;
  tier: BuildingMaterialTier;
  accentHex: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  twoCellDeep: boolean;
  twoStory: boolean;
  doorOpen: boolean;
}): BuildingInstance[] {
  const {
    settlementId,
    buildingId,
    tier,
    accentHex,
    x,
    y,
    z,
    yaw,
    twoCellDeep,
    twoStory,
    doorOpen,
  } = params;
  const out: BuildingInstance[] = [];
  let seq = 0;
  const push = (
    pieceId: BuildingPieceId,
    lx: number,
    ly: number,
    lz: number,
    lyaw: number,
    open?: boolean,
  ) => {
    out.push(
      makeStructuralPiece(
        `${buildingId}_p${seq++}`,
        pieceId,
        tier,
        x,
        y,
        z,
        yaw,
        lx,
        ly,
        lz,
        lyaw,
        accentHex,
        settlementId,
        buildingId,
        open,
      ),
    );
  };

  if (!twoCellDeep) {
    // Cozy 1x1 cell cottage/cabin (3m x 3m) facing +Z
    push('foundation', 0, 0, 0, 0);
    push('pillar', -HALF, F_H, -HALF, 0);
    push('pillar', HALF, F_H, -HALF, 0);
    push('pillar', -HALF, F_H, HALF, 0);
    push('pillar', HALF, F_H, HALF, 0);

    push('wall', 0, F_H, -HALF, 0); // Back
    push('wall', -HALF, F_H, 0, Math.PI * 0.5); // West
    push('wall', HALF, F_H, 0, -Math.PI * 0.5); // East
    push('doorframe', 0, F_H, HALF, Math.PI); // Front (+Z)
    push('door', 0, F_H, HALF, Math.PI, doorOpen);
    push('roof', 0, F_H + H, 0, 0);
    return out;
  }

  // 1x2 cell hall/house (3m wide x 6m deep) with symmetrical pitched gable roof
  // Front cell center z=+HALF, Back cell center z=-HALF
  push('foundation', 0, 0, -HALF, 0);
  push('foundation', 0, 0, HALF, 0);

  // Story 1 walls + pillars
  for (const pz of [-CELL, 0, CELL]) {
    push('pillar', -HALF, F_H, pz, 0);
    push('pillar', HALF, F_H, pz, 0);
  }
  push('wall', 0, F_H, -CELL, 0); // North back wall
  push('wall', -HALF, F_H, -HALF, Math.PI * 0.5);
  push('wall', -HALF, F_H, HALF, Math.PI * 0.5);
  push('wall', HALF, F_H, -HALF, -Math.PI * 0.5);
  push('wall', HALF, F_H, HALF, -Math.PI * 0.5);
  push('doorframe', 0, F_H, CELL, Math.PI); // Front entrance (+Z)
  push('door', 0, F_H, CELL, Math.PI, doorOpen);

  if (!twoStory) {
    // Symmetric gable roof ridge at z=0
    push('roof', 0, F_H + H, -HALF, Math.PI);
    push('roof', 0, F_H + H, HALF, 0);
    return out;
  }

  // Story 2 ceiling/floor + upper walls + roof
  const y2 = F_H + H;
  push('floor', 0, y2, -HALF, 0);
  push('floor', 0, y2, HALF, 0);
  const y2Wall = y2 + FL_H;
  for (const pz of [-CELL, 0, CELL]) {
    push('pillar', -HALF, y2Wall, pz, 0);
    push('pillar', HALF, y2Wall, pz, 0);
  }
  push('wall', 0, y2Wall, -CELL, 0);
  push('wall', 0, y2Wall, CELL, Math.PI);
  push('wall', -HALF, y2Wall, -HALF, Math.PI * 0.5);
  push('wall', -HALF, y2Wall, HALF, Math.PI * 0.5);
  push('wall', HALF, y2Wall, -HALF, -Math.PI * 0.5);
  push('wall', HALF, y2Wall, HALF, -Math.PI * 0.5);
  push('roof', 0, y2Wall + H, -HALF, Math.PI);
  push('roof', 0, y2Wall + H, HALF, 0);
  return out;
}

function buildCivicHallModules(params: {
  settlementId: string;
  buildingId: string;
  tier: BuildingMaterialTier;
  accentHex: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  grandTwoStory: boolean;
}): BuildingInstance[] {
  const { settlementId, buildingId, tier, accentHex, x, y, z, yaw, grandTwoStory } = params;
  const out: BuildingInstance[] = [];
  let seq = 0;
  const push = (
    pieceId: BuildingPieceId,
    lx: number,
    ly: number,
    lz: number,
    lyaw: number,
    open?: boolean,
  ) => {
    out.push(
      makeStructuralPiece(
        `${buildingId}_p${seq++}`,
        pieceId,
        tier,
        x,
        y,
        z,
        yaw,
        lx,
        ly,
        lz,
        lyaw,
        accentHex,
        settlementId,
        buildingId,
        open,
      ),
    );
  };

  // 2x2 cell hall (6m x 6m) facing +Z
  for (const fx of [-HALF, HALF]) {
    for (const fz of [-HALF, HALF]) {
      push('foundation', fx, 0, fz, 0);
    }
  }
  for (const px of [-CELL, 0, CELL]) {
    for (const pz of [-CELL, 0, CELL]) {
      if (px === 0 && pz === 0) continue; // open grand interior
      push('pillar', px, F_H, pz, 0);
    }
  }

  // Back walls (z = -CELL)
  push('wall', -HALF, F_H, -CELL, 0);
  push('wall', HALF, F_H, -CELL, 0);
  // Left & Right walls
  push('wall', -CELL, F_H, -HALF, Math.PI * 0.5);
  push('wall', -CELL, F_H, HALF, Math.PI * 0.5);
  push('wall', CELL, F_H, -HALF, -Math.PI * 0.5);
  push('wall', CELL, F_H, HALF, -Math.PI * 0.5);
  // Front wall with welcoming twin entrance portals
  push('doorframe', -HALF, F_H, CELL, Math.PI);
  push('door', -HALF, F_H, CELL, Math.PI, true);
  push('doorframe', HALF, F_H, CELL, Math.PI);
  push('door', HALF, F_H, CELL, Math.PI, false);

  if (!grandTwoStory) {
    // Symmetric gable roofs meeting at z=0
    push('roof', -HALF, F_H + H, -HALF, Math.PI);
    push('roof', HALF, F_H + H, -HALF, Math.PI);
    push('roof', -HALF, F_H + H, HALF, 0);
    push('roof', HALF, F_H + H, HALF, 0);
    return out;
  }

  const y2 = F_H + H;
  for (const fx of [-HALF, HALF]) {
    for (const fz of [-HALF, HALF]) {
      push('floor', fx, y2, fz, 0);
    }
  }
  const y2w = y2 + FL_H;
  for (const px of [-CELL, CELL]) {
    for (const pz of [-CELL, CELL]) {
      push('pillar', px, y2w, pz, 0);
    }
  }
  push('wall', -HALF, y2w, -CELL, 0);
  push('wall', HALF, y2w, -CELL, 0);
  push('wall', -HALF, y2w, CELL, Math.PI);
  push('wall', HALF, y2w, CELL, Math.PI);
  push('wall', -CELL, y2w, -HALF, Math.PI * 0.5);
  push('wall', -CELL, y2w, HALF, Math.PI * 0.5);
  push('wall', CELL, y2w, -HALF, -Math.PI * 0.5);
  push('wall', CELL, y2w, HALF, -Math.PI * 0.5);

  push('roof', -HALF, y2w + H, -HALF, Math.PI);
  push('roof', HALF, y2w + H, -HALF, Math.PI);
  push('roof', -HALF, y2w + H, HALF, 0);
  push('roof', HALF, y2w + H, HALF, 0);
  return out;
}

function buildWatchtowerModules(params: {
  settlementId: string;
  buildingId: string;
  tier: BuildingMaterialTier;
  accentHex: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}): BuildingInstance[] {
  const { settlementId, buildingId, tier, accentHex, x, y, z, yaw } = params;
  const out: BuildingInstance[] = [];
  let seq = 0;
  const push = (pieceId: BuildingPieceId, lx: number, ly: number, lz: number, lyaw: number) => {
    out.push(
      makeStructuralPiece(
        `${buildingId}_p${seq++}`,
        pieceId,
        tier,
        x,
        y,
        z,
        yaw,
        lx,
        ly,
        lz,
        lyaw,
        accentHex,
        settlementId,
        buildingId,
      ),
    );
  };

  // Base 1x1 armored room + exterior climbable stair on -X flank + covered lookout tier above
  push('foundation', 0, 0, 0, 0);
  push('pillar', -HALF, F_H, -HALF, 0);
  push('pillar', HALF, F_H, -HALF, 0);
  push('pillar', -HALF, F_H, HALF, 0);
  push('pillar', HALF, F_H, HALF, 0);

  push('wall', 0, F_H, -HALF, 0);
  push('wall', -HALF, F_H, 0, Math.PI * 0.5);
  push('wall', HALF, F_H, 0, -Math.PI * 0.5);
  push('doorframe', 0, F_H, HALF, Math.PI);

  // Exterior stairs rising along East edge (+CELL) so tower platform is reachable on foot
  push('stair', CELL, 0.15, 0, 0);

  const y2 = F_H + H;
  push('floor', 0, y2, 0, 0);
  const y2w = y2 + FL_H;
  // Open battlement lookout pillars supporting peaked timber roof
  push('pillar', -HALF, y2w, -HALF, 0);
  push('pillar', HALF, y2w, -HALF, 0);
  push('pillar', -HALF, y2w, HALF, 0);
  push('pillar', HALF, y2w, HALF, 0);
  push('roof', 0, y2w + H, 0, 0);

  return out;
}

function traceRoadSegments(params: {
  world: WorldGeographicModel;
  settlementId: string;
  roadKind: 'road_cobble' | 'road_timber';
  tier: BuildingMaterialTier;
  accentHex: string;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  idPrefix: string;
  skipEndMargin: number;
}): { segments: SettlementRoadSegment[]; exclusions: SettlementVegetationExclusion[] } {
  const {
    world,
    settlementId,
    roadKind,
    tier,
    accentHex,
    startX,
    startZ,
    endX,
    endZ,
    idPrefix,
    skipEndMargin,
  } = params;
  const dx = endX - startX;
  const dz = endZ - startZ;
  const totalDist = Math.hypot(dx, dz);
  const segments: SettlementRoadSegment[] = [];
  const exclusions: SettlementVegetationExclusion[] = [];
  if (totalDist < 6.0) return { segments, exclusions };

  const dirX = dx / totalDist;
  const dirZ = dz / totalDist;
  const yaw = round2(Math.atan2(dirX, dirZ));
  const step = 3.15;
  const maxD = Math.max(4.5, totalDist - skipEndMargin);

  let idx = 0;
  let prevY = sampleVoxelSurfaceTop(world, clampCoord(startX + dirX * 3.2), clampCoord(startZ + dirZ * 3.2));
  for (let d = 4.6; d <= maxD; d += step) {
    const sx = clampCoord(startX + dirX * d);
    const sz = clampCoord(startZ + dirZ * d);
    const g = world.sampleAt(sx, sz);
    const w = world.sampleWaterAt(sx, sz, 0, g.elevation);
    if (g.isOcean || g.elevation < SEA_LEVEL + 0.15) continue;
    // If crossing shallow stream, use timber bridge/boardwalk automatically
    const segKind = w.hasWater && w.depth > 0.12 ? 'road_timber' : roadKind;
    const sy =
      w.hasWater && w.depth > 0.12
        ? round2(w.baseSurfaceY + 0.35)
        : sampleVoxelSurfaceTop(world, sx, sz);

    if (!w.hasWater && Math.abs(sy - prevY) > 2.45) {
      prevY = sy;
      continue;
    }
    prevY = sy;

    segments.push({
      id: `${settlementId}_${idPrefix}_${idx++}`,
      kind: segKind,
      materialTier: tier,
      x: round2(sx),
      y: sy,
      z: round2(sz),
      yaw,
      accentHex,
    });
    exclusions.push({ x: round2(sx), z: round2(sz), radius: 2.35, excludeGroundcover: true });
  }

  return { segments, exclusions };
}

/**
 * Deterministically builds a complete, terrain-grounded, scale-coherent modular 3D
 * physical settlement layout with habitations, community structures, storage,
 * work/production buildings, circulation roads, defenses, and cultural landmarks.
 */
export function generateSettlementPhysicalLayout(
  world: WorldGeographicModel,
  settlement: Pick<
    SettlementRecord,
    'id' | 'societyId' | 'name' | 'scale' | 'isCapital' | 'x' | 'y' | 'z' | 'biome' | 'hasCoast' | 'hasRiverOrLake' | 'population' | 'structures'
  >,
  society: Pick<CivilizationRecord, 'id' | 'organizationType' | 'culturalIdentity' | 'arcaneKnowledge'>,
  revision = 1,
): SettlementPhysicalLayout {
  const rng = mulberry32(
    hashSeed(`${world.getSeed()}::set_layout::${settlement.id}::r${revision}`),
  );
  const accentHex = society.culturalIdentity.mapColorHex || '#c27d38';
  const tier = resolveSocietyMaterialTier(society, settlement);
  const roadKind: 'road_cobble' | 'road_timber' =
    tier === 'stone' || tier === 'metal' || tier === 'arcane' || settlement.scale === 'city' || settlement.scale === 'administrative_center' || settlement.scale === 'town'
      ? 'road_cobble'
      : 'road_timber';

  const plazaAssessment =
    findBestDryPlot(world, settlement.x, settlement.z, 0.1, 0, 4.4, [], 3.2, 0) ??
    {
      x: clampCoord(settlement.x),
      z: clampCoord(settlement.z),
      y: Math.max(SEA_LEVEL + 1, sampleVoxelSurfaceTop(world, settlement.x, settlement.z)),
    };

  const plazaX = round2(plazaAssessment.x);
  const plazaY = round2(plazaAssessment.y);
  const plazaZ = round2(plazaAssessment.z);
  const isCamp = settlement.scale === 'camp' || society.organizationType === 'nomadic';
  const plazaRadius =
    settlement.scale === 'city' || settlement.scale === 'administrative_center'
      ? 6.2
      : settlement.scale === 'camp'
        ? 4.0
        : 5.0;

  const occupied: Array<{ x: number; z: number; r: number }> = [
    { x: plazaX, z: plazaZ, r: plazaRadius },
  ];
  const buildings: SettlementBuildingBlueprint[] = [];
  const roads: SettlementRoadSegment[] = [];
  const lanterns: SettlementArchitecturalProp[] = [];
  const vegetationExclusions: SettlementVegetationExclusion[] = [
    { x: plazaX, z: plazaZ, radius: plazaRadius + 2.5, excludeGroundcover: true },
  ];

  let bSeq = 1;
  const allocBId = (role: SettlementBuildingRole) => `${settlement.id}_b${bSeq++}_${role}`;

  // 1. Central Plaza Paving & Community Hearth
  const hearthId = allocBId('plaza_hearth');
  const plazaProps: SettlementArchitecturalProp[] = [];
  if (!isCamp) {
    plazaProps.push({
      id: `${hearthId}_paving`,
      kind: 'plaza_paving',
      materialTier: tier,
      x: plazaX,
      y: plazaY,
      z: plazaZ,
      yaw: round2(rng() * Math.PI * 2),
      accentHex,
    });
  }
  plazaProps.push({
    id: `${hearthId}_fire`,
    kind: 'hearth_fire',
    materialTier: tier,
    x: plazaX,
    y: isCamp ? plazaY : round2(plazaY + 0.18),
    z: plazaZ,
    yaw: round2(rng() * Math.PI * 2),
    accentHex,
    solidRadius: 1.3,
    solidHeight: 1.2,
    hasWarmLight: true,
  });
  // Civic banner flanking the plaza
  const bannerAngle = rng() * Math.PI * 2;
  const bannerX = round2(plazaX + Math.cos(bannerAngle) * (plazaRadius - 0.8));
  const bannerZ = round2(plazaZ + Math.sin(bannerAngle) * (plazaRadius - 0.8));
  plazaProps.push({
    id: `${hearthId}_banner`,
    kind: 'banner_standard',
    materialTier: tier,
    x: bannerX,
    y: sampleVoxelSurfaceTop(world, bannerX, bannerZ),
    z: bannerZ,
    yaw: round2(Math.atan2(plazaX - bannerX, plazaZ - bannerZ)),
    accentHex,
  });
  buildings.push({
    id: hearthId,
    role: 'plaza_hearth',
    label: isCamp ? 'Fogueira Central' : 'Praça Comunitária',
    origin: 'initial',
    state: 'active',
    centerX: plazaX,
    centerY: plazaY,
    centerZ: plazaZ,
    yaw: 0,
    footprintRadius: plazaRadius,
    structuralPieces: [],
    architecturalProps: plazaProps,
  });

  // Helper to place a building + trace road + lanterns + vegetation clear zone
  const registerPlacedBuilding = (
    bp: SettlementBuildingBlueprint,
    connectRoad: boolean,
    roadPrefix: string,
  ) => {
    buildings.push(bp);
    occupied.push({ x: bp.centerX, z: bp.centerZ, r: bp.footprintRadius });
    vegetationExclusions.push({
      x: bp.centerX,
      z: bp.centerZ,
      radius: bp.footprintRadius + 3.6,
      excludeGroundcover: true,
    });
    if (connectRoad) {
      const roadRes = traceRoadSegments({
        world,
        settlementId: settlement.id,
        roadKind,
        tier,
        accentHex,
        startX: plazaX,
        startZ: plazaZ,
        endX: bp.centerX,
        endZ: bp.centerZ,
        idPrefix: roadPrefix,
        skipEndMargin: bp.footprintRadius + 0.8,
      });
      roads.push(...roadRes.segments);
      vegetationExclusions.push(...roadRes.exclusions);
      if (roadRes.segments.length >= 2) {
        const midSeg = roadRes.segments[Math.floor(roadRes.segments.length * 0.5)];
        const sideX = round2(midSeg.x + Math.cos(midSeg.yaw) * 1.65);
        const sideZ = round2(midSeg.z - Math.sin(midSeg.yaw) * 1.65);
        const sideY = sampleVoxelSurfaceTop(world, sideX, sideZ);
        if (Math.abs(sideY - midSeg.y) <= 2.2) {
          lanterns.push({
            id: `${bp.id}_lantern`,
            kind: 'lantern_post',
            materialTier: tier,
            x: sideX,
            y: sideY,
            z: sideZ,
            yaw: round2(midSeg.yaw + Math.PI * 0.5),
            accentHex,
            solidRadius: 0.25,
            solidHeight: 2.8,
            hasWarmLight: true,
          });
        }
      }
    }
  };

  // 2. Community / Civic Hall (villages -> modest hall; towns/cities/fortresses -> grand 2x2 hall)
  if (!isCamp && (settlement.structures.civicHalls > 0 || settlement.scale !== 'specialized')) {
    const isGrand =
      settlement.scale === 'city' ||
      settlement.scale === 'administrative_center' ||
      settlement.scale === 'fortress';
    const footR = 4.9;
    const spot = findBestDryPlot(world, plazaX, plazaZ, 13.5, -Math.PI * 0.5, footR, occupied, 2.6, 2.0);
    if (spot) {
      const id = allocBId('civic_hall');
      const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
      const pieces = buildCivicHallModules({
        settlementId: settlement.id,
        buildingId: id,
        tier,
        accentHex,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw,
        grandTwoStory: isGrand,
      });
      // Twin heraldic banners flanking civic entrance
      const bLeft = rotateLocalXZ(-2.4, 3.6, yaw);
      const bRight = rotateLocalXZ(2.4, 3.6, yaw);
      const props: SettlementArchitecturalProp[] = [
        {
          id: `${id}_bannerL`,
          kind: 'banner_standard',
          materialTier: tier,
          x: round2(spot.x + bLeft.x),
          y: sampleVoxelSurfaceTop(world, spot.x + bLeft.x, spot.z + bLeft.z),
          z: round2(spot.z + bLeft.z),
          yaw,
          accentHex,
        },
        {
          id: `${id}_bannerR`,
          kind: 'banner_standard',
          materialTier: tier,
          x: round2(spot.x + bRight.x),
          y: sampleVoxelSurfaceTop(world, spot.x + bRight.x, spot.z + bRight.z),
          z: round2(spot.z + bRight.z),
          yaw,
          accentHex,
        },
      ];
      registerPlacedBuilding(
        {
          id,
          role: 'civic_hall',
          label: isGrand ? 'Salão do Conselho' : 'Casa Comunitária',
          origin: 'initial',
          state: 'active',
          centerX: round2(spot.x),
          centerY: round2(spot.y),
          centerZ: round2(spot.z),
          yaw,
          footprintRadius: footR,
          structuralPieces: pieces,
          architecturalProps: props,
        },
        true,
        'civic',
      );
    }
  }

  // 3. Society Identity Monument (Shrine / Celestial Observatory / Cultural Totem)
  const monCount = Math.max(1, settlement.structures.shrinesOrObservatories);
  for (let m = 0; m < Math.min(2, monCount); m++) {
    const monKind =
      society.arcaneKnowledge.length >= 2 || settlement.scale === 'specialized'
        ? m === 0
          ? 'celestial_observatory'
          : 'shrine_sanctuary'
        : isCamp
          ? 'cultural_totem'
          : society.culturalIdentity.environmentRelation === 'harmonious'
            ? 'cultural_totem'
            : 'shrine_sanctuary';
    const footR = monKind === 'cultural_totem' ? 2.2 : 3.4;
    const prefAng = Math.PI * 0.25 + m * Math.PI * 0.7;
    const spot = findBestDryPlot(
      world,
      plazaX,
      plazaZ,
      isCamp ? 8.5 : 15 + m * 6,
      prefAng,
      footR,
      occupied,
      2.6,
      1.6,
    );
    if (spot) {
      const id = allocBId('identity_monument');
      const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
      registerPlacedBuilding(
        {
          id,
          role: 'identity_monument',
          label:
            monKind === 'celestial_observatory'
              ? 'Observatório Celeste'
              : monKind === 'shrine_sanctuary'
                ? 'Santuário Cultural'
                : 'Totem da Sociedade',
          origin: 'initial',
          state: 'active',
          centerX: round2(spot.x),
          centerY: round2(spot.y),
          centerZ: round2(spot.z),
          yaw,
          footprintRadius: footR,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${id}_mon`,
              kind: monKind,
              materialTier: tier,
              x: round2(spot.x),
              y: round2(spot.y),
              z: round2(spot.z),
              yaw,
              accentHex,
              solidRadius: footR * 0.72,
              solidHeight: 3.4,
              hasWarmLight: monKind !== 'cultural_totem',
            },
          ],
        },
        !isCamp,
        `mon_${m}`,
      );
    }
  }

  // 4. Storage Structures (Granaries / Supply Compounds)
  const granaryTarget =
    settlement.scale === 'camp'
      ? 1
      : clamp(settlement.structures.granaries || 1, 1, 3);
  for (let g = 0; g < granaryTarget; g++) {
    const isCrateYard = isCamp || g >= 2;
    const footR = isCrateYard ? 2.4 : 3.1;
    const spot = findBestDryPlot(
      world,
      plazaX,
      plazaZ,
      isCamp ? 9.5 + g * 3 : 16 + g * 7,
      -Math.PI * 0.8 + g * 1.35,
      footR,
      occupied,
      2.6,
      1.6,
    );
    if (!spot) continue;
    const id = allocBId('granary');
    const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
    const pieces = isCrateYard
      ? []
      : buildCottageModules({
          settlementId: settlement.id,
          buildingId: id,
          tier: tier === 'arcane' ? 'stone' : tier,
          accentHex,
          x: spot.x,
          y: spot.y,
          z: spot.z,
          yaw,
          twoCellDeep: false,
          twoStory: false,
          doorOpen: false,
        });
    const crateOffset = isCrateYard ? { x: 0, z: 0 } : rotateLocalXZ(2.1, 1.4, yaw);
    const crateX = round2(spot.x + crateOffset.x);
    const crateZ = round2(spot.z + crateOffset.z);
    registerPlacedBuilding(
      {
        id,
        role: 'granary',
        label: isCrateYard ? 'Depósito de Suprimentos' : 'Celeiro Comunitário',
        origin: 'initial',
        state: 'active',
        centerX: round2(spot.x),
        centerY: round2(spot.y),
        centerZ: round2(spot.z),
        yaw,
        footprintRadius: footR,
        structuralPieces: pieces,
        architecturalProps: [
          {
            id: `${id}_crates`,
            kind: 'storage_crates',
            materialTier: tier,
            x: crateX,
            y: sampleVoxelSurfaceTop(world, crateX, crateZ),
            z: crateZ,
            yaw: round2(yaw + 0.35),
            accentHex,
            solidRadius: 1.25,
            solidHeight: 1.5,
          },
        ],
      },
      !isCamp,
      `gran_${g}`,
    );
  }

  // 5. Production & Work Areas (Workshops / Forges / Mine Headframes / Harbor Docks)
  const workshopTarget =
    settlement.scale === 'camp'
      ? 1
      : settlement.scale === 'village'
        ? 1
        : settlement.scale === 'city' || settlement.scale === 'administrative_center'
          ? 3
          : 2;
  for (let w = 0; w < workshopTarget; w++) {
    const footR = 3.0;
    const spot = findBestDryPlot(
      world,
      plazaX,
      plazaZ,
      isCamp ? 11 + w * 4 : 18 + w * 6,
      Math.PI * 0.72 + w * 1.05,
      footR,
      occupied,
      2.6,
      1.8,
    );
    if (!spot) continue;
    const id = allocBId('workshop');
    const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
    registerPlacedBuilding(
      {
        id,
        role: 'workshop',
        label: w === 0 ? 'Forja & Oficina' : 'Área de Produção',
        origin: 'initial',
        state: 'active',
        centerX: round2(spot.x),
        centerY: round2(spot.y),
        centerZ: round2(spot.z),
        yaw,
        footprintRadius: footR,
        structuralPieces: [],
        architecturalProps: [
          {
            id: `${id}_forge`,
            kind: 'smithy_forge',
            materialTier: tier,
            x: round2(spot.x),
            y: round2(spot.y),
            z: round2(spot.z),
            yaw,
            accentHex,
            solidRadius: 1.75,
            solidHeight: 2.5,
            hasWarmLight: true,
          },
        ],
      },
      !isCamp,
      `work_${w}`,
    );
  }

  // 5b. Mine / Quarry Headframe if geography/settlement has mining activity
  if (settlement.structures.minesOrQuarries > 0) {
    const mineSpot = findBestDryPlot(
      world,
      plazaX,
      plazaZ,
      28,
      -Math.PI * 0.25,
      3.2,
      occupied,
      3.8,
      2.0,
    );
    if (mineSpot) {
      const id = allocBId('mine_headframe');
      const yaw = round2(Math.atan2(plazaX - mineSpot.x, plazaZ - mineSpot.z));
      registerPlacedBuilding(
        {
          id,
          role: 'mine_headframe',
          label: 'Torre de Extração Mineral',
          origin: 'initial',
          state: 'active',
          centerX: round2(mineSpot.x),
          centerY: round2(mineSpot.y),
          centerZ: round2(mineSpot.z),
          yaw,
          footprintRadius: 3.2,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${id}_hoist`,
              kind: 'mine_headframe',
              materialTier: tier,
              x: round2(mineSpot.x),
              y: round2(mineSpot.y),
              z: round2(mineSpot.z),
              yaw,
              accentHex,
              solidRadius: 1.7,
              solidHeight: 3.8,
            },
          ],
        },
        true,
        'mine',
      );
    }
  }

  // 5c. Harbor Docks if near water/coast
  if (settlement.structures.harborDocks > 0 || settlement.hasCoast || settlement.hasRiverOrLake) {
    const dockTarget = Math.max(1, Math.min(2, settlement.structures.harborDocks || 1));
    for (let d = 0; d < dockTarget; d++) {
      const dockSpot = findShoreDockSpot(world, plazaX, plazaZ, occupied);
      if (!dockSpot) break;
      const id = allocBId('harbor_dock');
      registerPlacedBuilding(
        {
          id,
          role: 'harbor_dock',
          label: 'Ancadouro & Trapiche',
          origin: 'initial',
          state: 'active',
          centerX: dockSpot.x,
          centerY: dockSpot.y,
          centerZ: dockSpot.z,
          yaw: dockSpot.yaw,
          footprintRadius: 2.8,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${id}_pier`,
              kind: 'dock_pier',
              materialTier: 'wood',
              x: dockSpot.x,
              y: dockSpot.y,
              z: dockSpot.z,
              yaw: dockSpot.yaw,
              accentHex,
            },
          ],
        },
        false,
        `dock_${d}`,
      );
    }
  }

  // 6. Habitations (Dwellings coherent with settlement scale & population)
  const dwellingTarget =
    settlement.scale === 'camp'
      ? clamp(Math.round(settlement.population / 18), 3, 5)
      : settlement.scale === 'village'
        ? clamp(Math.round(settlement.population / 36), 4, 6)
        : settlement.scale === 'town'
          ? clamp(Math.round(settlement.population / 75), 6, 9)
          : settlement.scale === 'fortress'
            ? 5
            : settlement.scale === 'specialized'
              ? 4
              : clamp(Math.round(settlement.population / 145), 9, 13);

  for (let h = 0; h < dwellingTarget; h++) {
    const isYurt = isCamp;
    const isTwoCell = !isYurt && (settlement.scale === 'city' || settlement.scale === 'administrative_center' || h % 3 === 0);
    const isTwoStory =
      !isYurt &&
      isTwoCell &&
      (settlement.scale === 'city' || settlement.scale === 'administrative_center') &&
      h < 4;
    const footR = isYurt ? 2.75 : isTwoCell ? 3.55 : 2.65;

    const ringDist = isCamp
      ? 9.5 + (h % 2) * 5.2
      : 15.5 + Math.floor(h / 4) * 10.5 + (h % 2) * 3.5;
    const prefAng = (h / Math.max(1, dwellingTarget)) * Math.PI * 2 + 0.32;

    const spot = findBestDryPlot(world, plazaX, plazaZ, ringDist, prefAng, footR, occupied, 2.8, 1.7);
    if (!spot) continue;

    const id = allocBId('dwelling');
    const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
    if (isYurt) {
      registerPlacedBuilding(
        {
          id,
          role: 'dwelling',
          label: `Tenda Residencial ${h + 1}`,
          origin: 'initial',
          state: 'active',
          centerX: round2(spot.x),
          centerY: round2(spot.y),
          centerZ: round2(spot.z),
          yaw,
          footprintRadius: footR,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${id}_yurt`,
              kind: 'nomad_yurt',
              materialTier: tier,
              x: round2(spot.x),
              y: round2(spot.y),
              z: round2(spot.z),
              yaw,
              accentHex,
              solidRadius: 2.35,
              solidHeight: 2.9,
            },
          ],
        },
        false,
        `dwell_${h}`,
      );
    } else {
      const pieces = buildCottageModules({
        settlementId: settlement.id,
        buildingId: id,
        tier: h % 2 === 1 && tier === 'stone' ? 'wood' : tier,
        accentHex,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw,
        twoCellDeep: isTwoCell,
        twoStory: isTwoStory,
        doorOpen: h % 4 === 0,
      });
      registerPlacedBuilding(
        {
          id,
          role: 'dwelling',
          label: isTwoStory ? `Sobrado Urbano ${h + 1}` : `Habitação ${h + 1}`,
          origin: 'initial',
          state: 'active',
          centerX: round2(spot.x),
          centerY: round2(spot.y),
          centerZ: round2(spot.z),
          yaw,
          footprintRadius: footR,
          structuralPieces: pieces,
          architecturalProps: [],
        },
        h < 5,
        `dwell_${h}`,
      );
    }
  }

  // 7. Defensive Structures (Watchtowers, Perimeter Palisades/Stone Walls, & Gatehouses)
  const towerCount =
    settlement.scale === 'fortress'
      ? 4
      : settlement.scale === 'city' || settlement.scale === 'administrative_center'
        ? 4
        : settlement.scale === 'town'
          ? 2
          : settlement.scale === 'village'
            ? 1
            : 0;
  const wallLevel = settlement.structures.palisadeOrWallLevel;
  const perimeterRadius =
    settlement.scale === 'city' || settlement.scale === 'administrative_center'
      ? 40
      : settlement.scale === 'fortress'
        ? 31
        : settlement.scale === 'town'
          ? 32
          : 23;

  const towerPositions: Array<{ x: number; z: number; ang: number }> = [];
  for (let t = 0; t < towerCount; t++) {
    const ang = (t / Math.max(1, towerCount)) * Math.PI * 2 + Math.PI * 0.25;
    const spot = findBestDryPlot(
      world,
      plazaX,
      plazaZ,
      perimeterRadius,
      ang,
      3.1,
      occupied,
      3.2,
      1.6,
    );
    if (!spot) continue;
    const id = allocBId('watchtower');
    // Face outward defensively
    const yaw = round2(Math.atan2(spot.x - plazaX, spot.z - plazaZ));
    const pieces = buildWatchtowerModules({
      settlementId: settlement.id,
      buildingId: id,
      tier: wallLevel >= 2 ? 'stone' : tier,
      accentHex,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw,
    });
    registerPlacedBuilding(
      {
        id,
        role: 'watchtower',
        label: `Torre de Vigia ${t + 1}`,
        origin: 'initial',
        state: 'active',
        centerX: round2(spot.x),
        centerY: round2(spot.y),
        centerZ: round2(spot.z),
        yaw,
        footprintRadius: 3.1,
        structuralPieces: pieces,
        architecturalProps: [],
      },
      false,
      `tower_${t}`,
    );
    towerPositions.push({ x: spot.x, z: spot.z, ang: Math.atan2(spot.z - plazaZ, spot.x - plazaX) });
  }

  // Perimeter Curtain Walls / Palisades + Gatehouse Entrances (when wallLevel > 0)
  if (wallLevel > 0) {
    // Keep walled town compound clear of tree trunks and boulders so canopies never clip inside walls
    vegetationExclusions.push({
      x: plazaX,
      z: plazaZ,
      radius: perimeterRadius + 2.5,
      excludeGroundcover: false,
    });
    const wallKind: 'stone_curtain_wall' | 'palisade_wall' =
      wallLevel >= 2 || settlement.scale === 'fortress' || tier === 'stone'
        ? 'stone_curtain_wall'
        : 'palisade_wall';
    const segSpanMeters = 3.2;
    const circumference = Math.PI * 2 * perimeterRadius;
    const totalSlots = Math.min(48, Math.max(16, Math.round(circumference / segSpanMeters)));
    const gateAngles =
      settlement.scale === 'fortress' || settlement.scale === 'city' || settlement.scale === 'administrative_center'
        ? [0, Math.PI]
        : [Math.PI * 0.5];

    for (let sIdx = 0; sIdx < totalSlots; sIdx++) {
      const ang = (sIdx / totalSlots) * Math.PI * 2;
      const wx = clampCoord(plazaX + Math.cos(ang) * perimeterRadius);
      const wz = clampCoord(plazaZ + Math.sin(ang) * perimeterRadius);

      // Leave clear gate openings near gate angles & trace road through gate
      let isGateCenter = false;
      let nearGateGap = false;
      for (const ga of gateAngles) {
        const diff = Math.abs(normalizeAngle(ang - ga));
        if (diff < 0.085) isGateCenter = true;
        else if (diff < 0.16) nearGateGap = true;
      }
      if (nearGateGap) continue;

      // Skip where a tower or existing building already occupies perimeter
      let blocked = false;
      for (let e = 0; e < occupied.length; e++) {
        if (Math.hypot(wx - occupied[e].x, wz - occupied[e].z) < occupied[e].r + 1.4) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const assess = assessDryPlot(world, wx, wz, 1.5, 2.8);
      if (!assess.valid) continue;

      // Face tangent along perimeter circle
      const outwardYaw = Math.atan2(wx - plazaX, wz - plazaZ);
      if (isGateCenter) {
        const gateId = allocBId('gatehouse');
        registerPlacedBuilding(
          {
            id: gateId,
            role: 'gatehouse',
            label: 'Pórtico de Entrada',
            origin: 'initial',
            state: 'active',
            centerX: round2(wx),
            centerY: round2(assess.baseY),
            centerZ: round2(wz),
            yaw: round2(outwardYaw),
            footprintRadius: 2.5,
            structuralPieces: [],
            architecturalProps: [
              {
                id: `${gateId}_arch`,
                kind: 'gate_arch',
                materialTier: wallLevel >= 2 ? 'stone' : tier,
                x: round2(wx),
                y: round2(assess.baseY),
                z: round2(wz),
                yaw: round2(outwardYaw),
                accentHex,
              },
            ],
          },
          true,
          `gate_${sIdx}`,
        );
      } else {
        const wId = allocBId('wall_segment');
        buildings.push({
          id: wId,
          role: 'wall_segment',
          label: wallKind === 'stone_curtain_wall' ? 'Muralha de Pedra' : 'Paliçada Defensiva',
          origin: 'initial',
          state: 'active',
          centerX: round2(wx),
          centerY: round2(assess.baseY),
          centerZ: round2(wz),
          yaw: round2(outwardYaw),
          footprintRadius: 1.6,
          structuralPieces: [],
          architecturalProps: [
            {
              id: `${wId}_seg`,
              kind: wallKind,
              materialTier: wallLevel >= 2 ? 'stone' : tier,
              x: round2(wx),
              y: round2(assess.baseY),
              z: round2(wz),
              yaw: round2(outwardYaw),
              accentHex,
              solidRadius: 1.45,
              solidHeight: 3.3,
            },
          ],
        });
        vegetationExclusions.push({
          x: round2(wx),
          z: round2(wz),
          radius: 2.8,
          excludeGroundcover: true,
        });
      }
    }
  }

  return {
    version: SETTLEMENT_LAYOUT_VERSION,
    revision,
    materialTier: tier,
    accentHex,
    plazaX,
    plazaY,
    plazaZ,
    plazaRadius,
    buildings,
    roads,
    lanterns,
    vegetationExclusions,
  };
}

/**
 * Dynamic evolution / construction API (Requirement 7):
 * Allows future civilization growth, upgrades, events, or player actions to physically
 * construct a new modular structure within an existing settlement and update its layout & roads.
 */
export function addStructureToSettlementLayout(
  world: WorldGeographicModel,
  settlement: SettlementRecord,
  society: CivilizationRecord,
  role: Extract<SettlementBuildingRole, 'dwelling' | 'granary' | 'workshop' | 'watchtower' | 'civic_hall' | 'identity_monument'>,
  options?: {
    origin?: 'evolved' | 'player';
    label?: string;
    twoStory?: boolean;
  },
): SettlementBuildingBlueprint | null {
  const layout = settlement.physicalLayout;
  const rng = mulberry32(
    hashSeed(`${world.getSeed()}::evolve::${settlement.id}::rev${layout.revision + 1}::${role}`),
  );
  const occupied = layout.buildings
    .filter((b) => b.state !== 'demolished')
    .map((b) => ({ x: b.centerX, z: b.centerZ, r: b.footprintRadius }));

  const footR = role === 'civic_hall' ? 4.9 : role === 'dwelling' ? 3.55 : 3.1;
  const ringDist = 20 + (layout.buildings.length % 4) * 7;
  const spot = findBestDryPlot(
    world,
    layout.plazaX,
    layout.plazaZ,
    ringDist,
    rng() * Math.PI * 2,
    footR,
    occupied,
    3.0,
    1.8,
  );
  if (!spot) return null;

  const id = `${settlement.id}_ev${layout.revision + 1}_${layout.buildings.length + 1}_${role}`;
  const yaw = round2(Math.atan2(layout.plazaX - spot.x, layout.plazaZ - spot.z));
  const tier = layout.materialTier || resolveSocietyMaterialTier(society, settlement);
  const accentHex = layout.accentHex || society.culturalIdentity.mapColorHex;

  let structuralPieces: BuildingInstance[] = [];
  let architecturalProps: SettlementArchitecturalProp[] = [];
  let label = options?.label ?? '';

  if (role === 'dwelling') {
    if (settlement.scale === 'camp' || society.organizationType === 'nomadic') {
      architecturalProps = [
        {
          id: `${id}_yurt`,
          kind: 'nomad_yurt',
          materialTier: tier,
          x: round2(spot.x),
          y: round2(spot.y),
          z: round2(spot.z),
          yaw,
          accentHex,
          solidRadius: 2.35,
          solidHeight: 2.9,
        },
      ];
      label ||= `Nova Tenda`;
    } else {
      structuralPieces = buildCottageModules({
        settlementId: settlement.id,
        buildingId: id,
        tier,
        accentHex,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw,
        twoCellDeep: true,
        twoStory: Boolean(options?.twoStory),
        doorOpen: false,
      });
      label ||= options?.twoStory ? 'Novo Sobrado' : 'Nova Habitação';
    }
  } else if (role === 'civic_hall') {
    structuralPieces = buildCivicHallModules({
      settlementId: settlement.id,
      buildingId: id,
      tier,
      accentHex,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw,
      grandTwoStory: Boolean(options?.twoStory),
    });
    label ||= 'Novo Salão Comunitário';
  } else if (role === 'watchtower') {
    structuralPieces = buildWatchtowerModules({
      settlementId: settlement.id,
      buildingId: id,
      tier: 'stone',
      accentHex,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw,
    });
    label ||= 'Torre de Reforço';
  } else if (role === 'granary') {
    structuralPieces = buildCottageModules({
      settlementId: settlement.id,
      buildingId: id,
      tier,
      accentHex,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw,
      twoCellDeep: false,
      twoStory: false,
      doorOpen: false,
    });
    architecturalProps = [
      {
        id: `${id}_crates`,
        kind: 'storage_crates',
        materialTier: tier,
        x: round2(spot.x + 2.0),
        y: sampleVoxelSurfaceTop(world, spot.x + 2.0, spot.z),
        z: round2(spot.z),
        yaw,
        accentHex,
        solidRadius: 1.25,
        solidHeight: 1.5,
      },
    ];
    label ||= 'Novo Armazém';
  } else if (role === 'workshop') {
    architecturalProps = [
      {
        id: `${id}_forge`,
        kind: 'smithy_forge',
        materialTier: tier,
        x: round2(spot.x),
        y: round2(spot.y),
        z: round2(spot.z),
        yaw,
        accentHex,
        solidRadius: 1.75,
        solidHeight: 2.5,
        hasWarmLight: true,
      },
    ];
    label ||= 'Nova Oficina';
  } else {
    architecturalProps = [
      {
        id: `${id}_shrine`,
        kind: 'shrine_sanctuary',
        materialTier: tier,
        x: round2(spot.x),
        y: round2(spot.y),
        z: round2(spot.z),
        yaw,
        accentHex,
        solidRadius: 2.3,
        solidHeight: 3.4,
        hasWarmLight: true,
      },
    ];
    label ||= 'Novo Marco Cultural';
  }

  const bp: SettlementBuildingBlueprint = {
    id,
    role,
    label,
    origin: options?.origin ?? 'evolved',
    state: 'active',
    centerX: round2(spot.x),
    centerY: round2(spot.y),
    centerZ: round2(spot.z),
    yaw,
    footprintRadius: footR,
    structuralPieces,
    architecturalProps,
  };

  layout.buildings.push(bp);
  layout.vegetationExclusions.push({
    x: bp.centerX,
    z: bp.centerZ,
    radius: bp.footprintRadius + 2.2,
    excludeGroundcover: true,
  });

  const roadKind: 'road_cobble' | 'road_timber' =
    tier === 'stone' || tier === 'metal' || tier === 'arcane' ? 'road_cobble' : 'road_timber';
  const roadRes = traceRoadSegments({
    world,
    settlementId: settlement.id,
    roadKind,
    tier,
    accentHex,
    startX: layout.plazaX,
    startZ: layout.plazaZ,
    endX: bp.centerX,
    endZ: bp.centerZ,
    idPrefix: `evroad_${layout.revision + 1}`,
    skipEndMargin: bp.footprintRadius + 0.8,
  });
  layout.roads.push(...roadRes.segments);
  layout.vegetationExclusions.push(...roadRes.exclusions);
  layout.revision += 1;

  if (role === 'dwelling') {
    settlement.housingCapacity += options?.twoStory ? 60 : 35;
  } else if (role === 'granary') {
    settlement.structures.granaries += 1;
  } else if (role === 'workshop') {
    settlement.structures.workshops += 1;
  } else if (role === 'watchtower') {
    settlement.structures.watchtowers += 1;
    settlement.defenseRating = Math.min(100, settlement.defenseRating + 6);
  } else if (role === 'civic_hall') {
    settlement.structures.civicHalls += 1;
  } else if (role === 'identity_monument') {
    settlement.structures.shrinesOrObservatories += 1;
  }

  return bp;
}
