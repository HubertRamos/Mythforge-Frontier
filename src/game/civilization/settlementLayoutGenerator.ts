import { isDoorPiece } from '../building/buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BuildingInstance,
  BuildingMaterialTier,
  BuildingPieceId,
  SettlementArchitecturalModuleId,
} from '../building/buildingTypes';
import { hashSeed, mulberry32 } from '../world/prng';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import { generateBurghPhysicalLayout } from './burghLayoutGenerator';
import {
  CivilizationRecord,
  SettlementArchitecturalProp,
  SettlementBuildingBlueprint,
  SettlementBuildingRole,
  SettlementDistrictAnchor,
  SettlementObstacleBox,
  SettlementPhysicalLayout,
  SettlementRecord,
  SettlementRoadSegment,
  SettlementVegetationExclusion,
  SettlementWalkableSurface,
} from './civilizationTypes';

export const SETTLEMENT_LAYOUT_VERSION = 8;

const CELL = BUILDING_CELL_SIZE; // 3.0m
const HALF = CELL * 0.5; // 1.5m
const F_H = BUILDING_FOUNDATION_HEIGHT; // 0.65m
const H = BUILDING_WALL_HEIGHT; // 2.6m
const FL_H = BUILDING_FLOOR_THICKNESS; // 0.22m

const REFERENCE_ROOF_PALETTE = [
  '#b4533c', // Terracotta telha
  '#475c7a', // Ardósia azulada
  '#8c4a32', // Barro queimado
  '#4d6b53', // Cobre verdete musgo
  '#7c4352', // Vinho antigo
  '#9c6b3b', // Cedro dourado
  '#5a566b', // Xisto violeta
] as const;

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

function rotateLocalXZ(lx: number, lz: number, yaw: number): { x: number; z: number } {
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
    settlement.scale === 'city' ||
    rel === 'extractive' ||
    style.includes('cantaria') ||
    style.includes('pedra') ||
    style.includes('cidadela')
  ) {
    return 'stone';
  }
  if (rel === 'harmonious' || rel === 'stewardship' || settlement.biome === 'temperate_forest') {
    return 'wood';
  }
  return 'wood';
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
  if (
    centerGeo.isOcean ||
    centerGeo.elevation < SEA_LEVEL + 0.5 ||
    (centerWater.hasWater && centerWater.depth > 0.12)
  ) {
    return {
      valid: false,
      baseY: SEA_LEVEL,
      maxDelta: 99,
      hasWater: true,
      waterDepth: centerWater.depth,
    };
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
  const distSteps = [
    idealDist,
    idealDist + 5,
    Math.max(5, idealDist - 4),
    idealDist + 11,
    idealDist + 18,
  ];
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
    for (let d = 14; d <= 115; d += 4) {
      const wx = clampCoord(plazaX + dirX * d);
      const wz = clampCoord(plazaZ + dirZ * d);
      const g = world.sampleAt(wx, wz);
      const w = world.sampleWaterAt(wx, wz, 0, g.elevation);
      if (w.hasWater && w.depth >= 0.35 && w.depth <= 4.5 && !w.isWaterfall) {
        const landX = wx - dirX * 4.5;
        const landZ = wz - dirZ * 4.5;
        const lg = world.sampleAt(landX, landZ);
        const lw = world.sampleWaterAt(landX, landZ, 0, lg.elevation);
        if (lw.hasWater && lw.depth > 0.25) continue;

        let overlaps = false;
        for (let e = 0; e < existing.length; e++) {
          if (Math.hypot(wx - existing[e].x, wz - existing[e].z) < existing[e].r + 3.5) {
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
    supportDepth:
      pieceId === 'foundation' ? 0 : pieceId === 'wall' || pieceId === 'pillar' || pieceId === 'doorframe' ? 1 : 2,
    stability: pieceId === 'foundation' ? 1 : 0.85,
    isOpen: isDoorPiece(pieceId) ? Boolean(isOpen) : undefined,
    culturalAccentHex: accentHex,
    settlementId,
    settlementBuildingId: buildingId,
  };
}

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
    push('foundation', 0, 0, 0, 0);
    push('pillar', -HALF, F_H, -HALF, 0);
    push('pillar', HALF, F_H, -HALF, 0);
    push('pillar', -HALF, F_H, HALF, 0);
    push('pillar', HALF, F_H, HALF, 0);

    push('wall', 0, F_H, -HALF, 0);
    push('wall', -HALF, F_H, 0, Math.PI * 0.5);
    push('wall', HALF, F_H, 0, -Math.PI * 0.5);
    push('doorframe', 0, F_H, HALF, Math.PI);
    push('door', 0, F_H, HALF, Math.PI, doorOpen);
    push('roof', 0, F_H + H, 0, 0);
    return out;
  }

  push('foundation', 0, 0, -HALF, 0);
  push('foundation', 0, 0, HALF, 0);

  for (const pz of [-CELL, 0, CELL]) {
    push('pillar', -HALF, F_H, pz, 0);
    push('pillar', HALF, F_H, pz, 0);
  }
  push('wall', 0, F_H, -CELL, 0);
  push('wall', -HALF, F_H, -HALF, Math.PI * 0.5);
  push('wall', -HALF, F_H, HALF, Math.PI * 0.5);
  push('wall', HALF, F_H, -HALF, -Math.PI * 0.5);
  push('wall', HALF, F_H, HALF, -Math.PI * 0.5);
  push('doorframe', 0, F_H, CELL, Math.PI);
  push('door', 0, F_H, CELL, Math.PI, doorOpen);

  if (!twoStory) {
    push('roof', 0, F_H + H, -HALF, Math.PI);
    push('roof', 0, F_H + H, HALF, 0);
    return out;
  }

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

  for (const fx of [-HALF, HALF]) {
    for (const fz of [-HALF, HALF]) {
      push('foundation', fx, 0, fz, 0);
    }
  }
  for (const px of [-CELL, 0, CELL]) {
    for (const pz of [-CELL, 0, CELL]) {
      if (px === 0 && pz === 0) continue;
      push('pillar', px, F_H, pz, 0);
    }
  }

  push('wall', -HALF, F_H, -CELL, 0);
  push('wall', HALF, F_H, -CELL, 0);
  push('wall', -CELL, F_H, -HALF, Math.PI * 0.5);
  push('wall', -CELL, F_H, HALF, Math.PI * 0.5);
  push('wall', CELL, F_H, -HALF, -Math.PI * 0.5);
  push('wall', CELL, F_H, HALF, -Math.PI * 0.5);
  push('doorframe', -HALF, F_H, CELL, Math.PI);
  push('door', -HALF, F_H, CELL, Math.PI, true);
  push('doorframe', HALF, F_H, CELL, Math.PI);
  push('door', HALF, F_H, CELL, Math.PI, false);

  if (!grandTwoStory) {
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

  push('foundation', 0, 0, 0, 0);
  push('pillar', -HALF, F_H, -HALF, 0);
  push('pillar', HALF, F_H, -HALF, 0);
  push('pillar', -HALF, F_H, HALF, 0);
  push('pillar', HALF, F_H, HALF, 0);

  push('wall', 0, F_H, -HALF, 0);
  push('wall', -HALF, F_H, 0, Math.PI * 0.5);
  push('wall', HALF, F_H, 0, -Math.PI * 0.5);
  push('doorframe', 0, F_H, HALF, Math.PI);

  push('stair', CELL, 0.15, 0, 0);

  const y2 = F_H + H;
  push('floor', 0, y2, 0, 0);
  const y2w = y2 + FL_H;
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

function getBoxCollidersForArchitecturalKind(kind: SettlementArchitecturalModuleId): SettlementObstacleBox[] {
  switch (kind) {
    case 'house_l_wing':
      return [
        { idSuffix: 'main', localOffsetX: -1.2, localOffsetZ: -0.3, halfWidth: 2.05, halfDepth: 2.95, height: 6.2 },
        { idSuffix: 'wing', localOffsetX: 1.4, localOffsetZ: 1.0, halfWidth: 1.75, halfDepth: 1.85, height: 5.5 },
      ];
    case 'townhouse_cantilever':
      return [{ idSuffix: 'body', localOffsetX: 0, localOffsetZ: 0, halfWidth: 2.25, halfDepth: 2.55, height: 6.4 }];
    case 'house_courtyard_villa':
      return [
        { idSuffix: 'hall', localOffsetX: 0, localOffsetZ: -1.1, halfWidth: 3.35, halfDepth: 1.65, height: 5.5 },
        { idSuffix: 'pL', localOffsetX: -2.2, localOffsetZ: 1.2, halfWidth: 1.15, halfDepth: 1.25, height: 3.4 },
        { idSuffix: 'pR', localOffsetX: 2.2, localOffsetZ: 1.2, halfWidth: 1.15, halfDepth: 1.25, height: 3.4 },
      ];
    case 'house_timber_cottage':
      return [{ idSuffix: 'body', localOffsetX: 0, localOffsetZ: 0, halfWidth: 2.6, halfDepth: 2.0, height: 4.5 }];
    case 'artisan_loft_house':
      return [{ idSuffix: 'body', localOffsetX: 0, localOffsetZ: 0, halfWidth: 2.55, halfDepth: 2.4, height: 5.6 }];
    case 'market_stall_awning':
      return [{ idSuffix: 'stall', localOffsetX: 0, localOffsetZ: 0.25, halfWidth: 1.65, halfDepth: 0.72, height: 2.6 }];
    case 'guildhall_tavern':
      return [
        { idSuffix: 'hall', localOffsetX: -0.2, localOffsetZ: -0.3, halfWidth: 4.1, halfDepth: 2.65, height: 6.8 },
        { idSuffix: 'turret', localOffsetX: 3.7, localOffsetZ: 1.6, halfWidth: 1.55, halfDepth: 1.55, height: 7.4 },
      ];
    case 'artisan_windmill_forge':
      return [
        { idSuffix: 'shop', localOffsetX: -1.1, localOffsetZ: 0, halfWidth: 2.65, halfDepth: 2.35, height: 4.5 },
        { idSuffix: 'mill', localOffsetX: 2.1, localOffsetZ: -0.2, halfWidth: 1.9, halfDepth: 1.9, height: 7.2 },
      ];
    case 'archive_observatory':
      return [
        { idSuffix: 'rotunda', localOffsetX: 0, localOffsetZ: 0, halfWidth: 3.45, halfDepth: 3.45, height: 6.8 },
        { idSuffix: 'portico', localOffsetX: 0, localOffsetZ: 3.45, halfWidth: 1.35, halfDepth: 0.8, height: 3.2 },
      ];
    case 'garden_pergola':
      return [
        { idSuffix: 'bL', localOffsetX: -1.8, localOffsetZ: 0, halfWidth: 0.55, halfDepth: 1.25, height: 2.8 },
        { idSuffix: 'bR', localOffsetX: 1.8, localOffsetZ: 0, halfWidth: 0.55, halfDepth: 1.25, height: 2.8 },
      ];
    case 'castle_keep_hall':
      return [{ idSuffix: 'keep', localOffsetX: 0, localOffsetZ: -0.2, halfWidth: 5.6, halfDepth: 4.4, height: 11.5 }];
    case 'castle_gallery_wing':
      return [{ idSuffix: 'wing', localOffsetX: 0, localOffsetZ: -0.1, halfWidth: 4.4, halfDepth: 2.35, height: 6.8 }];
    case 'castle_gate_portico':
      // Open 4.0m central archway at local X in [-2.0, +2.0] — collide only with the two flanking stone piers!
      return [
        { idSuffix: 'pierL', localOffsetX: -3.05, localOffsetZ: 0, halfWidth: 1.02, halfDepth: 1.5, height: 6.4 },
        { idSuffix: 'pierR', localOffsetX: 3.05, localOffsetZ: 0, halfWidth: 1.02, halfDepth: 1.5, height: 6.4 },
      ];
    case 'castle_overlook_terrace':
      // Open entry on +Z; waist-high stone balustrades on outer -Z vista edge & +/-X flanks
      return [
        { idSuffix: 'railFront', localOffsetX: 0, localOffsetZ: -3.15, halfWidth: 4.15, halfDepth: 0.24, height: 1.45 },
        { idSuffix: 'railLeft', localOffsetX: -4.05, localOffsetZ: 0, halfWidth: 0.24, halfDepth: 3.25, height: 1.45 },
        { idSuffix: 'railRight', localOffsetX: 4.05, localOffsetZ: 0, halfWidth: 0.24, halfDepth: 3.25, height: 1.45 },
      ];
    default:
      return [];
  }
}

/**
 * Generates the single Reference City V1 ("Auroria · Cidade de Referência"):
 * - Polycentric organic districts following natural relief (no ring walls, no palisades)
 * - Graded curved avenues with stone stairs, gentle ramps, stone arch bridges, and hydronic conduits
 * - Multi-volume architecture across varied cultural silhouettes and warm-slate/terracotta roof hues
 * - Accessible upper Castelo do Conselho with open gate archway, courtyard fountain, flanking wings, and panoramic Mirante
 */
function generateReferenceCityLayout(
  world: WorldGeographicModel,
  settlement: Pick<
    SettlementRecord,
    'id' | 'societyId' | 'name' | 'scale' | 'isCapital' | 'x' | 'y' | 'z' | 'biome' | 'hasCoast' | 'hasRiverOrLake' | 'population' | 'structures'
  >,
  society: Pick<CivilizationRecord, 'id' | 'organizationType' | 'culturalIdentity' | 'arcaneKnowledge'>,
  revision = 1,
): SettlementPhysicalLayout {
  const rng = mulberry32(
    hashSeed(`${world.getSeed()}::ref_city_v2::${settlement.id}::r${revision}`),
  );
  const accentHex = society.culturalIdentity.mapColorHex || '#c2593f';
  const tier: BuildingMaterialTier = 'stone';

  const marketPlot = findBestDryPlot(world, settlement.x, settlement.z, 0.1, 0, 6.2, [], 3.0, 0) ?? {
    x: clampCoord(settlement.x),
    z: clampCoord(settlement.z),
    y: Math.max(SEA_LEVEL + 2, sampleVoxelSurfaceTop(world, settlement.x, settlement.z)),
  };

  const plazaX = round2(marketPlot.x);
  const plazaY = round2(marketPlot.y);
  const plazaZ = round2(marketPlot.z);
  const plazaRadius = 8.4;

  const occupied: Array<{ x: number; z: number; r: number }> = [
    { x: plazaX, z: plazaZ, r: plazaRadius + 1.2 },
  ];
  const buildings: SettlementBuildingBlueprint[] = [];
  const roads: SettlementRoadSegment[] = [];
  const lanterns: SettlementArchitecturalProp[] = [];
  const walkableSurfaces: SettlementWalkableSurface[] = [
    {
      id: `${settlement.id}_surf_plaza`,
      x: plazaX,
      z: plazaZ,
      yaw: 0,
      halfWidth: 5.5,
      halfDepth: 5.5,
      yStart: round2(plazaY + 0.16),
      yEnd: round2(plazaY + 0.16),
      surfaceKind: 'plaza',
    },
  ];
  const vegetationExclusions: SettlementVegetationExclusion[] = [
    // Wide urban clearing keeps tree trunks outside city boulevards and plazas while allowing exterior forests around perimeter
    { x: plazaX, z: plazaZ, radius: 175, excludeGroundcover: false },
    { x: plazaX, z: plazaZ, radius: plazaRadius + 3.5, excludeGroundcover: true },
  ];

  let bSeq = 1;
  const allocBId = (role: SettlementBuildingRole) => `${settlement.id}_b${bSeq++}_${role}`;
  const pickRoofHex = (idx: number) => REFERENCE_ROOF_PALETTE[idx % REFERENCE_ROOF_PALETTE.length];

  // Helper: trace an organically curved Bezier street with automatic stair/ramp/bridge transitions & walkable surface registration
  const traceOrganicAvenue = (opts: {
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    curveOffsetMeters: number;
    idPrefix: string;
    skipStartMargin?: number;
    skipEndMargin?: number;
    withConduit?: boolean;
    lanternStride?: number;
  }): { endY: number; points: Array<{ x: number; y: number; z: number; yaw: number }> } => {
    const {
      startX,
      startZ,
      endX,
      endZ,
      curveOffsetMeters,
      idPrefix,
      skipStartMargin = 4.2,
      skipEndMargin = 3.2,
      withConduit = false,
      lanternStride = 4,
    } = opts;

    const dx = endX - startX;
    const dz = endZ - startZ;
    const chord = Math.hypot(dx, dz);
    const outPoints: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    if (chord < 6) {
      return { endY: sampleVoxelSurfaceTop(world, endX, endZ), points: outPoints };
    }

    const nx = -dz / chord;
    const nz = dx / chord;
    const midX = (startX + endX) * 0.5 + nx * curveOffsetMeters;
    const midZ = (startZ + endZ) * 0.5 + nz * curveOffsetMeters;

    const sampleBezier = (t: number) => {
      const mt = 1 - t;
      return {
        x: clampCoord(mt * mt * startX + 2 * mt * t * midX + t * t * endX),
        z: clampCoord(mt * mt * startZ + 2 * mt * t * midZ + t * t * endZ),
      };
    };

    const approxLen = chord * (1 + Math.abs(curveOffsetMeters) / Math.max(24, chord) * 0.35);
    const steps = Math.max(4, Math.round(approxLen / 3.1));
    const samples: Array<{ x: number; z: number; rawY: number; isWater: boolean; waterBaseY: number }> = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = sampleBezier(t);
      const distFromStart = Math.hypot(p.x - startX, p.z - startZ);
      const distToEnd = Math.hypot(p.x - endX, p.z - endZ);
      if (distFromStart < skipStartMargin || distToEnd < skipEndMargin) continue;

      const g = world.sampleAt(p.x, p.z);
      const w = world.sampleWaterAt(p.x, p.z, 0, g.elevation);
      if (g.isOcean || g.elevation < SEA_LEVEL + 0.1) continue;
      samples.push({
        x: p.x,
        z: p.z,
        rawY: sampleVoxelSurfaceTop(world, p.x, p.z),
        isWater: Boolean(w.hasWater && w.depth > 0.05 && !w.isWaterfall),
        waterBaseY: w.baseSurfaceY,
      });
    }

    if (samples.length === 0) {
      return { endY: sampleVoxelSurfaceTop(world, endX, endZ), points: outPoints };
    }

    // Smooth elevation transitions upward-safe (>= rawY - 0.15) to avoid sudden cliffs or sunken pavers
    const smoothedY: number[] = samples.map((s) =>
      s.isWater ? round2(s.waterBaseY + 0.48) : s.rawY,
    );
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < smoothedY.length; i++) {
        const diff = smoothedY[i] - smoothedY[i - 1];
        if (Math.abs(diff) > 1.05) {
          smoothedY[i] = round2(smoothedY[i - 1] + Math.sign(diff) * 0.98);
        }
        if (!samples[i].isWater && smoothedY[i] < samples[i].rawY - 0.15) {
          smoothedY[i] = round2(samples[i].rawY);
        }
      }
    }

    let bridgeCooldown = 0;
    for (let i = 0; i < samples.length; i++) {
      if (bridgeCooldown > 0) bridgeCooldown--;
      const cur = samples[i];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const prev = samples[Math.max(0, i - 1)];
      const segDx = next.x - prev.x;
      const segDz = next.z - prev.z;
      const segLen = Math.max(0.01, Math.hypot(segDx, segDz));
      const fX = segDx / segLen;
      const fZ = segDz / segLen;
      const fwdYaw = round2(Math.atan2(fX, fZ));

      const sy = smoothedY[i];
      const prevSegY = i > 0 ? smoothedY[i - 1] : sy;
      const deltaY = sy - prevSegY;

      outPoints.push({ x: round2(cur.x), y: sy, z: round2(cur.z), yaw: fwdYaw });
      vegetationExclusions.push({ x: round2(cur.x), z: round2(cur.z), radius: 2.8, excludeGroundcover: true });

      if (cur.isWater) {
        const hasNearbyBridge = buildings.some(
          (b) =>
            b.role === 'bridge_crossing' &&
            Math.hypot(b.centerX - cur.x, b.centerZ - cur.z) < 8.5,
        );
        if (!hasNearbyBridge && bridgeCooldown <= 0) {
          bridgeCooldown = 3;
          const bId = allocBId('bridge_crossing');
          roads.push({
            id: `${settlement.id}_${idPrefix}_br_${i}`,
            kind: 'stone_bridge_arch',
            materialTier: tier,
            x: round2(cur.x),
            y: sy,
            z: round2(cur.z),
            yaw: fwdYaw,
            accentHex,
          });
          buildings.push({
            id: bId,
            role: 'bridge_crossing',
            label: 'Ponte em Arco de Auroria',
            districtId: 'dist_market',
            origin: 'initial',
            state: 'active',
            centerX: round2(cur.x),
            centerY: sy,
            centerZ: round2(cur.z),
            yaw: fwdYaw,
            footprintRadius: 3.4,
            structuralPieces: [],
            architecturalProps: [
              {
                id: `${bId}_col`,
                kind: 'stone_bridge_arch',
                materialTier: tier,
                x: round2(cur.x),
                y: sy,
                z: round2(cur.z),
                yaw: fwdYaw,
                accentHex,
                collisionOnly: true,
                boxObstacles: [
                  { idSuffix: 'pL', localOffsetX: -1.7, localOffsetZ: 0, halfWidth: 0.25, halfDepth: 3.15, height: 1.5 },
                  { idSuffix: 'pR', localOffsetX: 1.7, localOffsetZ: 0, halfWidth: 0.25, halfDepth: 3.15, height: 1.5 },
                ],
              },
            ],
          });
          walkableSurfaces.push({
            id: `${settlement.id}_${idPrefix}_brs_${i}`,
            x: round2(cur.x),
            z: round2(cur.z),
            yaw: fwdYaw,
            halfWidth: 1.5,
            halfDepth: 3.2,
            yStart: round2(sy + 0.61),
            yEnd: round2(sy + 0.61),
            surfaceKind: 'bridge',
          });
        }
        continue;
      }

      if (!cur.isWater && Math.abs(deltaY) >= 0.48) {
        // Stair rises from local +Z to -Z -> orient -Z uphill
        const dirSign = deltaY > 0 ? 1 : -1;
        const upX = fX * dirSign;
        const upZ = fZ * dirSign;
        const stairYaw = round2(Math.atan2(-upX, -upZ));
        const lowY = Math.min(prevSegY, sy);
        const highY = Math.max(prevSegY, sy);
        roads.push({
          id: `${settlement.id}_${idPrefix}_st_${i}`,
          kind: 'city_stair_stone',
          materialTier: tier,
          x: round2(cur.x),
          y: lowY,
          z: round2(cur.z),
          yaw: stairYaw,
          accentHex,
        });
        walkableSurfaces.push({
          id: `${settlement.id}_${idPrefix}_sts_${i}`,
          x: round2(cur.x),
          z: round2(cur.z),
          yaw: stairYaw,
          halfWidth: 1.52,
          halfDepth: 1.68,
          yStart: round2(lowY + 0.14),
          yEnd: round2(Math.max(lowY + 1.05, highY + 0.1)),
          surfaceKind: 'stair',
        });
      } else if (!cur.isWater && Math.abs(deltaY) >= 0.2) {
        const dirSign = deltaY > 0 ? 1 : -1;
        const upX = fX * dirSign;
        const upZ = fZ * dirSign;
        const rampYaw = round2(Math.atan2(-upX, -upZ));
        const lowY = Math.min(prevSegY, sy);
        const highY = Math.max(prevSegY, sy);
        roads.push({
          id: `${settlement.id}_${idPrefix}_rmp_${i}`,
          kind: 'city_ramp_stone',
          materialTier: tier,
          x: round2(cur.x),
          y: lowY,
          z: round2(cur.z),
          yaw: rampYaw,
          accentHex,
        });
        walkableSurfaces.push({
          id: `${settlement.id}_${idPrefix}_rmps_${i}`,
          x: round2(cur.x),
          z: round2(cur.z),
          yaw: rampYaw,
          halfWidth: 1.48,
          halfDepth: 1.7,
          yStart: round2(lowY + 0.12),
          yEnd: round2(Math.max(lowY + 0.85, highY + 0.08)),
          surfaceKind: 'ramp',
        });
      } else {
        roads.push({
          id: `${settlement.id}_${idPrefix}_cob_${i}`,
          kind: 'road_cobble',
          materialTier: tier,
          x: round2(cur.x),
          y: sy,
          z: round2(cur.z),
          yaw: fwdYaw,
          accentHex,
        });
        walkableSurfaces.push({
          id: `${settlement.id}_${idPrefix}_cobs_${i}`,
          x: round2(cur.x),
          z: round2(cur.z),
          yaw: fwdYaw,
          halfWidth: 1.5,
          halfDepth: 1.65,
          yStart: round2(sy + 0.08),
          yEnd: round2(sy + 0.08),
          surfaceKind: 'plaza',
        });
      }

      if (withConduit && !cur.isWater && i % 2 === 0) {
        const cX = round2(cur.x + fZ * 2.15);
        const cZ = round2(cur.z - fX * 2.15);
        roads.push({
          id: `${settlement.id}_${idPrefix}_hyd_${i}`,
          kind: 'hydronic_conduit',
          materialTier: 'metal',
          x: cX,
          y: sampleVoxelSurfaceTop(world, cX, cZ),
          z: cZ,
          yaw: fwdYaw,
          accentHex,
        });
      }

      if (lanternStride > 0 && i % lanternStride === 1) {
        const sideSign = i % 2 === 0 ? 1 : -1;
        const lX = round2(cur.x + fZ * 2.3 * sideSign);
        const lZ = round2(cur.z - fX * 2.3 * sideSign);
        const lY = sampleVoxelSurfaceTop(world, lX, lZ);
        if (Math.abs(lY - sy) <= 2.2) {
          lanterns.push({
            id: `${settlement.id}_${idPrefix}_lamp_${i}`,
            kind: 'lantern_post',
            materialTier: 'metal',
            x: lX,
            y: lY,
            z: lZ,
            yaw: fwdYaw,
            accentHex,
            solidRadius: 0.24,
            solidHeight: 2.8,
            hasWarmLight: true,
          });
        }
      }
    }

    return {
      endY: smoothedY[smoothedY.length - 1],
      points: outPoints,
    };
  };

  // 1. District: Praça Central & Mercado Hidrônico
  const plazaId = allocBId('plaza_hearth');
  buildings.push({
    id: plazaId,
    role: 'plaza_hearth',
    label: 'Fonte Hidrônica da Praça Central',
    districtId: 'dist_market',
    origin: 'initial',
    state: 'active',
    centerX: plazaX,
    centerY: plazaY,
    centerZ: plazaZ,
    yaw: 0,
    footprintRadius: plazaRadius,
    structuralPieces: [],
    architecturalProps: [
      {
        id: `${plazaId}_paving`,
        kind: 'plaza_paving',
        materialTier: tier,
        x: plazaX,
        y: plazaY,
        z: plazaZ,
        yaw: 0,
        accentHex,
      },
      {
        id: `${plazaId}_fountain`,
        kind: 'fountain_plaza',
        materialTier: tier,
        x: plazaX,
        y: round2(plazaY + 0.14),
        z: plazaZ,
        yaw: round2(rng() * Math.PI * 2),
        accentHex,
        solidRadius: 2.25,
        solidHeight: 2.7,
        hasWarmLight: true,
      },
    ],
  });

  // 2. Locate elevated hill/bluff site for Castelo do Conselho (34..78m from Market Plaza)
  let castleSite: { x: number; z: number; y: number; score: number } | null = null;
  for (let ai = 0; ai < 20; ai++) {
    const ang = (ai / 20) * Math.PI * 2 + 0.25;
    for (const dist of [44, 54, 64, 74, 36]) {
      const cx = clampCoord(plazaX + Math.cos(ang) * dist);
      const cz = clampCoord(plazaZ + Math.sin(ang) * dist);
      const assess = assessDryPlot(world, cx, cz, 8.5, 4.8);
      if (!assess.valid) continue;
      const elevGain = assess.baseY - plazaY;
      const distPenalty = Math.abs(dist - 54) * 0.08;
      const slopePenalty = assess.maxDelta * 0.45;
      const score = elevGain * 1.4 - distPenalty - slopePenalty;
      if (!castleSite || score > castleSite.score) {
        castleSite = { x: round2(cx), z: round2(cz), y: assess.baseY, score };
      }
    }
  }
  if (!castleSite) {
    castleSite = {
      x: round2(clampCoord(plazaX)),
      z: round2(clampCoord(plazaZ - 48)),
      y: Math.max(SEA_LEVEL + 2, sampleVoxelSurfaceTop(world, plazaX, plazaZ - 48)),
      score: 0,
    };
  }

  const castleDxToPlaza = plazaX - castleSite.x;
  const castleDzToPlaza = plazaZ - castleSite.z;
  const castleDist = Math.max(1, Math.hypot(castleDxToPlaza, castleDzToPlaza));
  const toPlazaX = castleDxToPlaza / castleDist;
  const toPlazaZ = castleDzToPlaza / castleDist;
  // Local +Z of castle frame points down toward Market Plaza; local -Z points uphill/inward toward Keep!
  const castleYaw = round2(Math.atan2(toPlazaX, toPlazaZ));
  const castleY = round2(Math.max(castleSite.y, plazaY + 1));

  // Grand Terrace Court tiles (3x3 plinth grid) + Courtyard Fountain
  occupied.push({ x: castleSite.x, z: castleSite.z, r: 22.0 });
  vegetationExclusions.push({ x: castleSite.x, z: castleSite.z, radius: 26.0, excludeGroundcover: true });

  const courtId = allocBId('castle_courtyard');
  const courtProps: SettlementArchitecturalProp[] = [
    {
      id: `${courtId}_fountain`,
      kind: 'castle_courtyard_fountain',
      materialTier: tier,
      x: castleSite.x,
      y: round2(castleY + 0.15),
      z: castleSite.z,
      yaw: castleYaw,
      accentHex: '#3b82f6',
      solidRadius: 2.1,
      solidHeight: 2.6,
      hasWarmLight: true,
    },
  ];
  for (const px of [-6.4, 0, 6.4]) {
    for (const pz of [-6.4, 0, 6.4]) {
      const off = rotateLocalXZ(px, pz, castleYaw);
      courtProps.push({
        id: `${courtId}_plinth_${px}_${pz}`,
        kind: 'terrace_plinth',
        materialTier: tier,
        x: round2(castleSite.x + off.x),
        y: castleY,
        z: round2(castleSite.z + off.z),
        yaw: castleYaw,
        accentHex,
      });
    }
  }
  buildings.push({
    id: courtId,
    role: 'castle_courtyard',
    label: 'Pátio Nobre do Castelo',
    districtId: 'dist_castle',
    origin: 'initial',
    state: 'active',
    centerX: castleSite.x,
    centerY: castleY,
    centerZ: castleSite.z,
    yaw: castleYaw,
    footprintRadius: 9.5,
    structuralPieces: [],
    architecturalProps: courtProps,
  });
  walkableSurfaces.push({
    id: `${courtId}_surf`,
    x: castleSite.x,
    z: castleSite.z,
    yaw: castleYaw,
    halfWidth: 9.8,
    halfDepth: 9.8,
    yStart: round2(castleY + 0.16),
    yEnd: round2(castleY + 0.16),
    surfaceKind: 'terrace',
  });

  // Castle Keep (Torreão do Conselho) at local (0, -13.5) facing +Z across courtyard
  const keepOff = rotateLocalXZ(0, -13.5, castleYaw);
  const keepX = round2(castleSite.x + keepOff.x);
  const keepZ = round2(castleSite.z + keepOff.z);
  const keepId = allocBId('castle_keep');
  buildings.push({
    id: keepId,
    role: 'castle_keep',
    label: 'Torreão do Conselho',
    districtId: 'dist_castle',
    origin: 'initial',
    state: 'active',
    centerX: keepX,
    centerY: castleY,
    centerZ: keepZ,
    yaw: castleYaw,
    footprintRadius: 6.5,
    structuralPieces: [],
    architecturalProps: [
      {
        id: `${keepId}_mesh`,
        kind: 'castle_keep_hall',
        materialTier: tier,
        x: keepX,
        y: castleY,
        z: keepZ,
        yaw: castleYaw,
        accentHex: '#475c7a',
        boxObstacles: getBoxCollidersForArchitecturalKind('castle_keep_hall'),
        hasWarmLight: true,
      },
    ],
  });

  // Twin Flanking Gallery Wings at local (-10.8, -1.2) and (+10.8, -1.2) facing inward toward fountain
  for (const side of [-1, 1] as const) {
    const wOff = rotateLocalXZ(side * 10.8, -1.2, castleYaw);
    const wx = round2(castleSite.x + wOff.x);
    const wz = round2(castleSite.z + wOff.z);
    const wYaw = round2(normalizeAngle(castleYaw - side * Math.PI * 0.5));
    const wId = allocBId('castle_wing');
    buildings.push({
      id: wId,
      role: 'castle_wing',
      label: side < 0 ? 'Ala dos Arquivos Reais' : 'Ala da Guarda Cívica',
      districtId: 'dist_castle',
      origin: 'initial',
      state: 'active',
      centerX: wx,
      centerY: castleY,
      centerZ: wz,
      yaw: wYaw,
      footprintRadius: 5.0,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${wId}_wing`,
          kind: 'castle_gallery_wing',
          materialTier: tier,
          x: wx,
          y: castleY,
          z: wz,
          yaw: wYaw,
          accentHex: '#475c7a',
          boxObstacles: getBoxCollidersForArchitecturalKind('castle_gallery_wing'),
          hasWarmLight: true,
        },
      ],
    });
  }

  // Open Ceremonial Gate Portico at local (0, +11.6) — 4.0m central pass-through arch!
  const gateOff = rotateLocalXZ(0, 11.6, castleYaw);
  const gateX = round2(castleSite.x + gateOff.x);
  const gateZ = round2(castleSite.z + gateOff.z);
  const gateGroundY = round2(Math.min(castleY, sampleVoxelSurfaceTop(world, gateX, gateZ)));
  const gateDeckY = round2(Math.max(gateGroundY, castleY - 0.15));
  const gateId = allocBId('gatehouse');
  buildings.push({
    id: gateId,
    role: 'gatehouse',
    label: 'Pórtico do Conselho',
    districtId: 'dist_castle',
    origin: 'initial',
    state: 'active',
    centerX: gateX,
    centerY: gateDeckY,
    centerZ: gateZ,
    yaw: castleYaw,
    footprintRadius: 4.4,
    structuralPieces: [],
    architecturalProps: [
      {
        id: `${gateId}_arch`,
        kind: 'castle_gate_portico',
        materialTier: tier,
        x: gateX,
        y: gateDeckY,
        z: gateZ,
        yaw: castleYaw,
        accentHex,
        boxObstacles: getBoxCollidersForArchitecturalKind('castle_gate_portico'),
        hasWarmLight: true,
      },
    ],
  });
  walkableSurfaces.push({
    id: `${gateId}_threshold`,
    x: gateX,
    z: gateZ,
    yaw: castleYaw,
    halfWidth: 2.0,
    halfDepth: 2.4,
    yStart: round2(gateDeckY + 0.08),
    yEnd: round2(castleY + 0.16),
    surfaceKind: 'ramp',
  });

  // Mirante de Auroria (Panoramic Overlook Terrace) placed on the lowest-drop flank promontory looking out over the city/valley
  const mirCandidates = [
    { lx: 11.8, lz: 7.4, linkLx: 8.2, linkLz: 5.8 },
    { lx: -11.8, lz: 7.4, linkLx: -8.2, linkLz: 5.8 },
    { lx: 14.2, lz: 1.8, linkLx: 9.8, linkLz: 1.8 },
    { lx: -14.2, lz: 1.8, linkLx: -9.8, linkLz: 1.8 },
  ];
  let bestMir = {
    x: castleSite.x,
    z: castleSite.z,
    y: round2(castleY + 0.15),
    yaw: castleYaw,
    linkX: castleSite.x,
    linkZ: castleSite.z,
    score: -999,
  };
  for (const cand of mirCandidates) {
    const mOff = rotateLocalXZ(cand.lx, cand.lz, castleYaw);
    const mx = round2(castleSite.x + mOff.x);
    const mz = round2(castleSite.z + mOff.z);
    const outX = mx - castleSite.x;
    const outZ = mz - castleSite.z;
    const outLen = Math.max(1, Math.hypot(outX, outZ));
    const ux = outX / outLen;
    const uz = outZ / outLen;
    const groundTop = sampleVoxelSurfaceTop(world, mx, mz);
    const outDropNear = castleY - world.getElevationAt(mx + ux * 6.5, mz + uz * 6.5);
    const outDropFar = castleY - world.getElevationAt(mx + ux * 16.0, mz + uz * 16.0);
    const mirFloorY = round2(Math.max(castleY + 0.12, groundTop + 0.25));
    const buryPenalty = groundTop > castleY + 0.8 ? (groundTop - castleY) * 4 : 0;
    const score = outDropNear * 1.4 + outDropFar * 0.7 - buryPenalty;
    if (score > bestMir.score) {
      const lOff = rotateLocalXZ(cand.linkLx, cand.linkLz, castleYaw);
      bestMir = {
        x: mx,
        z: mz,
        y: mirFloorY,
        yaw: round2(Math.atan2(-ux, -uz)), // -Z balustrade looks outward over vista
        linkX: round2(castleSite.x + lOff.x),
        linkZ: round2(castleSite.z + lOff.z),
        score,
      };
    }
  }
  const mirX = bestMir.x;
  const mirZ = bestMir.z;
  const mirYaw = bestMir.yaw;
  const mirY = bestMir.y;
  const mirId = allocBId('castle_overlook');
  walkableSurfaces.push({
    id: `${mirId}_link_surf`,
    x: bestMir.linkX,
    z: bestMir.linkZ,
    yaw: mirYaw,
    halfWidth: 3.1,
    halfDepth: 3.1,
    yStart: round2(castleY + 0.16),
    yEnd: round2(mirY + 0.21),
    surfaceKind: 'terrace',
  });
  buildings.push({
    id: mirId,
    role: 'castle_overlook',
    label: 'Mirante de Auroria',
    districtId: 'dist_castle',
    origin: 'initial',
    state: 'active',
    centerX: mirX,
    centerY: mirY,
    centerZ: mirZ,
    yaw: mirYaw,
    footprintRadius: 4.6,
    structuralPieces: [],
    architecturalProps: [
      {
        id: `${mirId}_link`,
        kind: 'terrace_plinth',
        materialTier: tier,
        x: bestMir.linkX,
        y: round2((castleY + mirY) * 0.5),
        z: bestMir.linkZ,
        yaw: mirYaw,
        accentHex,
      },
      {
        id: `${mirId}_deck`,
        kind: 'castle_overlook_terrace',
        materialTier: tier,
        x: mirX,
        y: mirY,
        z: mirZ,
        yaw: mirYaw,
        accentHex: '#9c6b3b',
        boxObstacles: getBoxCollidersForArchitecturalKind('castle_overlook_terrace'),
        hasWarmLight: true,
      },
    ],
  });
  walkableSurfaces.push({
    id: `${mirId}_surf`,
    x: mirX,
    z: mirZ,
    yaw: mirYaw,
    halfWidth: 3.9,
    halfDepth: 3.3,
    yStart: round2(mirY + 0.21),
    yEnd: round2(mirY + 0.21),
    surfaceKind: 'terrace',
  });

  // Grand Avenue + Hydronic Conduit connecting Market Plaza cleanly to base of Castelo Ceremonial Gate Stairway
  const gateOuterOff = rotateLocalXZ(0, 21.8, castleYaw);
  const gateApproachX = round2(castleSite.x + gateOuterOff.x);
  const gateApproachZ = round2(castleSite.z + gateOuterOff.z);
  const grandAve = traceOrganicAvenue({
    startX: plazaX,
    startZ: plazaZ,
    endX: gateApproachX,
    endZ: gateApproachZ,
    curveOffsetMeters: 5.5,
    idPrefix: 'grand_ave',
    skipStartMargin: 5.2,
    skipEndMargin: 1.6,
    withConduit: true,
    lanternStride: 3,
  });

  // Continuous aligned Ceremonial Gate Stairway climbing smoothly from avenue end up to gateDeckY (no gaps or crooked overlaps!)
  const gateStepFootY = Math.min(gateDeckY - 0.1, sampleVoxelSurfaceTop(world, gateApproachX, gateApproachZ));
  const climbSpan = Math.max(0.2, gateDeckY - gateStepFootY);
  const gateFlightLzs = [19.4, 16.5, 13.9];
  for (let gi = 0; gi < gateFlightLzs.length; gi++) {
    const fOff = rotateLocalXZ(0, gateFlightLzs[gi], castleYaw);
    const fx = round2(castleSite.x + fOff.x);
    const fz = round2(castleSite.z + fOff.z);
    const t0 = gi / gateFlightLzs.length;
    const t1 = (gi + 1) / gateFlightLzs.length;
    const y0 = round2(gateStepFootY + climbSpan * t0);
    const y1 = round2(gateStepFootY + climbSpan * t1);
    const isFinalLanding = gi === gateFlightLzs.length - 1;
    roads.push({
      id: `${settlement.id}_gate_flight_${gi}`,
      kind: isFinalLanding && climbSpan < 0.7 ? 'road_cobble' : 'city_stair_stone',
      materialTier: tier,
      x: fx,
      y: y0,
      z: fz,
      yaw: castleYaw,
      accentHex,
    });
    walkableSurfaces.push({
      id: `${settlement.id}_gate_flights_${gi}`,
      x: fx,
      z: fz,
      yaw: castleYaw,
      halfWidth: 1.65,
      halfDepth: 1.75,
      yStart: round2(y0 + 0.08),
      yEnd: round2(y1 + 0.1),
      surfaceKind: 'stair',
    });
  }
  // Base cobblestone entry pad right where the avenue meets the ceremonial gate stairs
  roads.push({
    id: `${settlement.id}_gate_pad`,
    kind: 'road_cobble',
    materialTier: tier,
    x: gateApproachX,
    y: round2(gateStepFootY),
    z: gateApproachZ,
    yaw: castleYaw,
    accentHex,
  });
  walkableSurfaces.push({
    id: `${settlement.id}_gate_pads`,
    x: gateApproachX,
    z: gateApproachZ,
    yaw: castleYaw,
    halfWidth: 1.8,
    halfDepth: 1.8,
    yStart: round2(gateStepFootY + 0.08),
    yEnd: round2(gateStepFootY + 0.08),
    surfaceKind: 'plaza',
  });

  // 3. Other Polycentric District Anchors & Landmarks
  const plazaToCastleAng = Math.atan2(castleSite.z - plazaZ, castleSite.x - plazaX);

  // Guildhall & Tavern flanking Market Plaza
  const tavernSpot = findBestDryPlot(
    world,
    plazaX,
    plazaZ,
    17.5,
    plazaToCastleAng + Math.PI * 0.52,
    5.4,
    occupied,
    2.8,
    1.8,
  );
  if (tavernSpot) {
    const id = allocBId('tavern_guild');
    const yaw = round2(Math.atan2(plazaX - tavernSpot.x, plazaZ - tavernSpot.z));
    occupied.push({ x: tavernSpot.x, z: tavernSpot.z, r: 5.4 });
    vegetationExclusions.push({ x: tavernSpot.x, z: tavernSpot.z, radius: 7.2, excludeGroundcover: true });
    buildings.push({
      id,
      role: 'tavern_guild',
      label: 'Taverna & Salão dos Mercadores',
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: round2(tavernSpot.x),
      centerY: round2(tavernSpot.y),
      centerZ: round2(tavernSpot.z),
      yaw,
      footprintRadius: 5.4,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${id}_mesh`,
          kind: 'guildhall_tavern',
          materialTier: 'wood',
          x: round2(tavernSpot.x),
          y: round2(tavernSpot.y),
          z: round2(tavernSpot.z),
          yaw,
          accentHex: pickRoofHex(0),
          boxObstacles: getBoxCollidersForArchitecturalKind('guildhall_tavern'),
          hasWarmLight: true,
        },
      ],
    });
    traceOrganicAvenue({
      startX: plazaX,
      startZ: plazaZ,
      endX: tavernSpot.x,
      endZ: tavernSpot.z,
      curveOffsetMeters: 2.2,
      idPrefix: 'tavern_lane',
      skipStartMargin: 5.4,
      skipEndMargin: 4.8,
      lanternStride: 4,
    });
  }

  // Enterable Modular Civic Chamber (preserving genuine BuildingPieceIds + interactive doors)
  const chamberSpot = findBestDryPlot(
    world,
    plazaX,
    plazaZ,
    22.0,
    plazaToCastleAng - Math.PI * 0.38,
    5.0,
    occupied,
    2.4,
    1.8,
  );
  if (chamberSpot) {
    const id = allocBId('civic_hall');
    const yaw = round2(Math.atan2(plazaX - chamberSpot.x, plazaZ - chamberSpot.z));
    occupied.push({ x: chamberSpot.x, z: chamberSpot.z, r: 5.0 });
    vegetationExclusions.push({ x: chamberSpot.x, z: chamberSpot.z, radius: 6.5, excludeGroundcover: true });
    const pieces = buildCivicHallModules({
      settlementId: settlement.id,
      buildingId: id,
      tier: 'stone',
      accentHex: pickRoofHex(1),
      x: chamberSpot.x,
      y: chamberSpot.y,
      z: chamberSpot.z,
      yaw,
      grandTwoStory: true,
    });
    buildings.push({
      id,
      role: 'civic_hall',
      label: 'Câmara dos Emissários',
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: round2(chamberSpot.x),
      centerY: round2(chamberSpot.y),
      centerZ: round2(chamberSpot.z),
      yaw,
      footprintRadius: 5.0,
      structuralPieces: pieces,
      architecturalProps: [],
    });
  }

  // 5 Colorful Market Stalls arcing around the Central Fountain
  for (let ms = 0; ms < 5; ms++) {
    const ang = plazaToCastleAng + Math.PI * 0.8 + (ms - 2) * 0.48;
    const spot = findBestDryPlot(world, plazaX, plazaZ, 12.2, ang, 2.4, occupied, 2.6, 1.4);
    if (!spot) continue;
    const id = allocBId('market_stall');
    const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
    occupied.push({ x: spot.x, z: spot.z, r: 2.4 });
    vegetationExclusions.push({ x: spot.x, z: spot.z, radius: 3.5, excludeGroundcover: true });
    buildings.push({
      id,
      role: 'market_stall',
      label: `Banca do Mercado ${ms + 1}`,
      districtId: 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: round2(spot.x),
      centerY: round2(spot.y),
      centerZ: round2(spot.z),
      yaw,
      footprintRadius: 2.4,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${id}_stall`,
          kind: 'market_stall_awning',
          materialTier: 'wood',
          x: round2(spot.x),
          y: round2(spot.y),
          z: round2(spot.z),
          yaw,
          accentHex: pickRoofHex(ms + 2),
          boxObstacles: getBoxCollidersForArchitecturalKind('market_stall_awning'),
          hasWarmLight: ms % 2 === 0,
        },
      ],
    });
  }

  // District 2: Bairro dos Artífices (Hydronic Mill/Forge + Smithy + Crates)
  const artSpot = findBestDryPlot(
    world,
    plazaX,
    plazaZ,
    36.0,
    plazaToCastleAng + Math.PI * 0.72,
    5.2,
    occupied,
    2.9,
    2.2,
  );
  const artAnchor = artSpot ?? {
    x: round2(clampCoord(plazaX + Math.cos(plazaToCastleAng + 2.2) * 34)),
    z: round2(clampCoord(plazaZ + Math.sin(plazaToCastleAng + 2.2) * 34)),
    y: sampleVoxelSurfaceTop(world, plazaX, plazaZ),
  };
  {
    const id = allocBId('workshop');
    const yaw = round2(Math.atan2(plazaX - artAnchor.x, plazaZ - artAnchor.z));
    occupied.push({ x: artAnchor.x, z: artAnchor.z, r: 5.2 });
    vegetationExclusions.push({ x: artAnchor.x, z: artAnchor.z, radius: 7.0, excludeGroundcover: true });
    buildings.push({
      id,
      role: 'workshop',
      label: 'Moinho Hidrônico & Oficina Real',
      districtId: 'dist_artisans',
      origin: 'initial',
      state: 'active',
      centerX: round2(artAnchor.x),
      centerY: round2(artAnchor.y),
      centerZ: round2(artAnchor.z),
      yaw,
      footprintRadius: 5.2,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${id}_mill`,
          kind: 'artisan_windmill_forge',
          materialTier: 'metal',
          x: round2(artAnchor.x),
          y: round2(artAnchor.y),
          z: round2(artAnchor.z),
          yaw,
          accentHex: pickRoofHex(3),
          boxObstacles: getBoxCollidersForArchitecturalKind('artisan_windmill_forge'),
          hasWarmLight: true,
        },
      ],
    });
    traceOrganicAvenue({
      startX: plazaX,
      startZ: plazaZ,
      endX: artAnchor.x,
      endZ: artAnchor.z,
      curveOffsetMeters: -4.2,
      idPrefix: 'artisans_ave',
      skipStartMargin: 5.6,
      skipEndMargin: 4.5,
      withConduit: true,
      lanternStride: 3,
    });

    const forgeSpot = findBestDryPlot(world, artAnchor.x, artAnchor.z, 11.5, plazaToCastleAng + 1.8, 3.0, occupied, 2.8, 1.8);
    if (forgeSpot) {
      const fId = allocBId('workshop');
      const fYaw = round2(Math.atan2(artAnchor.x - forgeSpot.x, artAnchor.z - forgeSpot.z));
      occupied.push({ x: forgeSpot.x, z: forgeSpot.z, r: 3.0 });
      buildings.push({
        id: fId,
        role: 'workshop',
        label: 'Forja dos Artífices',
        districtId: 'dist_artisans',
        origin: 'initial',
        state: 'active',
        centerX: round2(forgeSpot.x),
        centerY: round2(forgeSpot.y),
        centerZ: round2(forgeSpot.z),
        yaw: fYaw,
        footprintRadius: 3.0,
        structuralPieces: [],
        architecturalProps: [
          {
            id: `${fId}_forge`,
            kind: 'smithy_forge',
            materialTier: 'stone',
            x: round2(forgeSpot.x),
            y: round2(forgeSpot.y),
            z: round2(forgeSpot.z),
            yaw: fYaw,
            accentHex: pickRoofHex(2),
            solidRadius: 1.75,
            solidHeight: 2.5,
            hasWarmLight: true,
          },
        ],
      });
    }

    const crateSpot = findBestDryPlot(world, artAnchor.x, artAnchor.z, 10.5, plazaToCastleAng + 2.9, 2.5, occupied, 2.8, 1.5);
    if (crateSpot) {
      const cId = allocBId('granary');
      occupied.push({ x: crateSpot.x, z: crateSpot.z, r: 2.5 });
      buildings.push({
        id: cId,
        role: 'granary',
        label: 'Pátio de Suprimentos',
        districtId: 'dist_artisans',
        origin: 'initial',
        state: 'active',
        centerX: round2(crateSpot.x),
        centerY: round2(crateSpot.y),
        centerZ: round2(crateSpot.z),
        yaw: 0.4,
        footprintRadius: 2.5,
        structuralPieces: [],
        architecturalProps: [
          {
            id: `${cId}_crates`,
            kind: 'storage_crates',
            materialTier: 'wood',
            x: round2(crateSpot.x),
            y: round2(crateSpot.y),
            z: round2(crateSpot.z),
            yaw: 0.4,
            accentHex,
            solidRadius: 1.35,
            solidHeight: 1.5,
          },
        ],
      });
    }
  }

  // District 3: Arquivo Astral & Jardins (Observatory + 3 Garden Pergolas + Upper Promenade to Castle)
  const archSpot = findBestDryPlot(
    world,
    plazaX,
    plazaZ,
    36.0,
    plazaToCastleAng - Math.PI * 0.62,
    4.8,
    occupied,
    2.9,
    2.0,
  );
  const archAnchor = archSpot ?? {
    x: round2(clampCoord(plazaX + Math.cos(plazaToCastleAng - 1.95) * 35)),
    z: round2(clampCoord(plazaZ + Math.sin(plazaToCastleAng - 1.95) * 35)),
    y: sampleVoxelSurfaceTop(world, plazaX, plazaZ),
  };
  {
    const id = allocBId('identity_monument');
    const yaw = round2(Math.atan2(plazaX - archAnchor.x, plazaZ - archAnchor.z));
    occupied.push({ x: archAnchor.x, z: archAnchor.z, r: 4.8 });
    vegetationExclusions.push({ x: archAnchor.x, z: archAnchor.z, radius: 6.5, excludeGroundcover: true });
    buildings.push({
      id,
      role: 'identity_monument',
      label: 'Arquivo & Rotunda Astral',
      districtId: 'dist_archive',
      origin: 'initial',
      state: 'active',
      centerX: round2(archAnchor.x),
      centerY: round2(archAnchor.y),
      centerZ: round2(archAnchor.z),
      yaw,
      footprintRadius: 4.8,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${id}_obs`,
          kind: 'archive_observatory',
          materialTier: 'arcane',
          x: round2(archAnchor.x),
          y: round2(archAnchor.y),
          z: round2(archAnchor.z),
          yaw,
          accentHex: '#3b82f6',
          boxObstacles: getBoxCollidersForArchitecturalKind('archive_observatory'),
          hasWarmLight: true,
        },
      ],
    });
    traceOrganicAvenue({
      startX: plazaX,
      startZ: plazaZ,
      endX: archAnchor.x,
      endZ: archAnchor.z,
      curveOffsetMeters: 4.5,
      idPrefix: 'archive_ave',
      skipStartMargin: 5.5,
      skipEndMargin: 4.5,
      lanternStride: 3,
    });
    // Scenic upper promenade linking Archive to the outer gate landing (clear of the gate staircase!)
    const promJoinOff = rotateLocalXZ(-3.2, 23.8, castleYaw);
    traceOrganicAvenue({
      startX: archAnchor.x,
      startZ: archAnchor.z,
      endX: round2(castleSite.x + promJoinOff.x),
      endZ: round2(castleSite.z + promJoinOff.z),
      curveOffsetMeters: -4.2,
      idPrefix: 'upper_promenade',
      skipStartMargin: 4.6,
      skipEndMargin: 3.2,
      lanternStride: 4,
    });
  }

  for (let gp = 0; gp < 3; gp++) {
    const gBaseX = gp === 0 ? plazaX : gp === 1 ? archAnchor.x : artAnchor.x;
    const gBaseZ = gp === 0 ? plazaZ : gp === 1 ? archAnchor.z : artAnchor.z;
    const gSpot = findBestDryPlot(world, gBaseX, gBaseZ, gp === 0 ? 15.0 : 12.5, plazaToCastleAng + gp * 1.9, 3.0, occupied, 2.7, 1.4);
    if (!gSpot) continue;
    const gId = allocBId('garden_park');
    const gYaw = round2(Math.atan2(gBaseX - gSpot.x, gBaseZ - gSpot.z));
    occupied.push({ x: gSpot.x, z: gSpot.z, r: 3.0 });
    vegetationExclusions.push({ x: gSpot.x, z: gSpot.z, radius: 4.0, excludeGroundcover: true });
    buildings.push({
      id: gId,
      role: 'garden_park',
      label: `Jardim de Pérgola ${gp + 1}`,
      districtId: gp === 1 ? 'dist_archive' : 'dist_market',
      origin: 'initial',
      state: 'active',
      centerX: round2(gSpot.x),
      centerY: round2(gSpot.y),
      centerZ: round2(gSpot.z),
      yaw: gYaw,
      footprintRadius: 3.0,
      structuralPieces: [],
      architecturalProps: [
        {
          id: `${gId}_perg`,
          kind: 'garden_pergola',
          materialTier: 'wood',
          x: round2(gSpot.x),
          y: round2(gSpot.y),
          z: round2(gSpot.z),
          yaw: gYaw,
          accentHex: '#4d6b53',
          boxObstacles: getBoxCollidersForArchitecturalKind('garden_pergola'),
        },
      ],
    });
  }

  // District 4: Vila dos Alpendres (Varied Multi-Volume Residential Lanes + 2 Enterable Homes + Bell Watchtower)
  const southAnchorX = clampCoord(plazaX + Math.cos(plazaToCastleAng - Math.PI * 0.78) * 34);
  const southAnchorZ = clampCoord(plazaZ + Math.sin(plazaToCastleAng - Math.PI * 0.78) * 34);
  const southAvenue = traceOrganicAvenue({
    startX: plazaX,
    startZ: plazaZ,
    endX: southAnchorX,
    endZ: southAnchorZ,
    curveOffsetMeters: -5.2,
    idPrefix: 'south_ave',
    skipStartMargin: 5.5,
    skipEndMargin: 1.5,
    lanternStride: 3,
  });

  // East & West neighborhood winding lanes
  const eastAnchorX = clampCoord(plazaX + Math.cos(plazaToCastleAng + Math.PI * 0.42) * 38);
  const eastAnchorZ = clampCoord(plazaZ + Math.sin(plazaToCastleAng + Math.PI * 0.42) * 38);
  const eastAvenue = traceOrganicAvenue({
    startX: plazaX,
    startZ: plazaZ,
    endX: eastAnchorX,
    endZ: eastAnchorZ,
    curveOffsetMeters: -5.2,
    idPrefix: 'east_lane',
    skipStartMargin: 5.5,
    skipEndMargin: 1.5,
    lanternStride: 4,
  });

  const streetAnchors: Array<{ x: number; z: number; yaw: number }> = [
    ...grandAve.points.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw })),
    ...southAvenue.points.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw })),
    ...eastAvenue.points.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw })),
  ];

  const dwellingKinds: readonly SettlementArchitecturalModuleId[] = [
    'house_l_wing',
    'townhouse_cantilever',
    'house_courtyard_villa',
    'house_timber_cottage',
    'artisan_loft_house',
  ];
  const dwellingLabels = [
    'Residência em L',
    'Sobrado em Balanço',
    'Casa com Pátio Lateral',
    'Chalé de Alvenaria',
    'Sobrado de Artífice',
  ];

  // CRITICAL: Separate `archHomeSeq` so interactive cottages never mask `house_courtyard_villa` (index 2)!
  let archHomeSeq = 0;
  let placedHomes = 0;
  let placedInteractiveCottages = 0;
  const maxHomes = 15;

  for (let i = 0; i < streetAnchors.length && placedHomes < maxHomes; i += 2) {
    const seg = streetAnchors[i];
    const side = placedHomes % 2 === 0 ? 1 : -1;
    const perpX = Math.cos(seg.yaw) * side;
    const perpZ = -Math.sin(seg.yaw) * side;

    const isInteractiveTurn = placedInteractiveCottages < 2 && placedHomes % 4 === 2;
    const footR = isInteractiveTurn ? 3.55 : 4.2;
    const candX = clampCoord(seg.x + perpX * 6.8);
    const candZ = clampCoord(seg.z + perpZ * 6.8);

    const spot = findBestDryPlot(
      world,
      candX,
      candZ,
      0.5,
      Math.atan2(-perpZ, -perpX),
      footR,
      occupied,
      3.1,
      1.6,
    );
    if (!spot) continue;

    const id = allocBId('dwelling');
    const faceStreetYaw = round2(Math.atan2(seg.x - spot.x, seg.z - spot.z));
    occupied.push({ x: spot.x, z: spot.z, r: footR });
    vegetationExclusions.push({ x: spot.x, z: spot.z, radius: footR + 2.2, excludeGroundcover: true });

    if (isInteractiveTurn) {
      placedInteractiveCottages++;
      const roofColor = pickRoofHex(placedHomes);
      const pieces = buildCottageModules({
        settlementId: settlement.id,
        buildingId: id,
        tier: 'wood',
        accentHex: roofColor,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw: faceStreetYaw,
        twoCellDeep: true,
        twoStory: true,
        doorOpen: placedInteractiveCottages === 1,
      });
      buildings.push({
        id,
        role: 'dwelling',
        label: `Casa Visitável ${placedInteractiveCottages}`,
        districtId: 'dist_residential_south',
        origin: 'initial',
        state: 'active',
        centerX: round2(spot.x),
        centerY: round2(spot.y),
        centerZ: round2(spot.z),
        yaw: faceStreetYaw,
        footprintRadius: footR,
        structuralPieces: pieces,
        architecturalProps: [],
      });
    } else {
      const kindIdx = archHomeSeq % dwellingKinds.length;
      archHomeSeq++;
      const kind = dwellingKinds[kindIdx];
      const roofColor = pickRoofHex(archHomeSeq + 1);
      buildings.push({
        id,
        role: 'dwelling',
        label: `${dwellingLabels[kindIdx]} ${placedHomes + 1}`,
        districtId: 'dist_residential_south',
        origin: 'initial',
        state: 'active',
        centerX: round2(spot.x),
        centerY: round2(spot.y),
        centerZ: round2(spot.z),
        yaw: faceStreetYaw,
        footprintRadius: footR,
        structuralPieces: [],
        architecturalProps: [
          {
            id: `${id}_arch`,
            kind,
            materialTier: kind === 'house_timber_cottage' ? 'wood' : 'stone',
            x: round2(spot.x),
            y: round2(spot.y),
            z: round2(spot.z),
            yaw: faceStreetYaw,
            accentHex: roofColor,
            boxObstacles: getBoxCollidersForArchitecturalKind(kind),
            hasWarmLight: placedHomes % 3 === 0,
          },
        ],
      });
    }
    placedHomes++;
  }

  // Fallback sweep around South Quarter if terrain slope skipped street lots
  for (let k = 0; placedHomes < 11 && k < 12; k++) {
    const ang = plazaToCastleAng + Math.PI * 0.55 + (k / 12) * Math.PI * 1.1;
    const footR = 4.1;
    const spot = findBestDryPlot(world, southAnchorX, southAnchorZ, 12 + (k % 3) * 7, ang, footR, occupied, 3.2, 1.8);
    if (!spot) continue;
    const id = allocBId('dwelling');
    const yaw = round2(Math.atan2(southAnchorX - spot.x, southAnchorZ - spot.z));
    occupied.push({ x: spot.x, z: spot.z, r: footR });
    vegetationExclusions.push({ x: spot.x, z: spot.z, radius: footR + 2.2, excludeGroundcover: true });
    const kindIdx = archHomeSeq % dwellingKinds.length;
    archHomeSeq++;
    const kind = dwellingKinds[kindIdx];
    buildings.push({
      id,
      role: 'dwelling',
      label: `${dwellingLabels[kindIdx]} ${placedHomes + 1}`,
      districtId: 'dist_residential_south',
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
          id: `${id}_arch`,
          kind,
          materialTier: 'stone',
          x: round2(spot.x),
          y: round2(spot.y),
          z: round2(spot.z),
          yaw,
          accentHex: pickRoofHex(archHomeSeq),
          boxObstacles: getBoxCollidersForArchitecturalKind(kind),
        },
      ],
    });
    placedHomes++;
  }

  // Single Civic Bell Watchtower overlooking Southern Quarter (climbable via exterior stair)
  const towerSpot = findBestDryPlot(world, southAnchorX, southAnchorZ, 14, plazaToCastleAng + Math.PI, 3.2, occupied, 2.8, 1.8);
  if (towerSpot) {
    const id = allocBId('watchtower');
    const yaw = round2(Math.atan2(southAnchorX - towerSpot.x, southAnchorZ - towerSpot.z));
    occupied.push({ x: towerSpot.x, z: towerSpot.z, r: 3.2 });
    vegetationExclusions.push({ x: towerSpot.x, z: towerSpot.z, radius: 4.5, excludeGroundcover: true });
    buildings.push({
      id,
      role: 'watchtower',
      label: 'Torre do Sino',
      districtId: 'dist_residential_south',
      origin: 'initial',
      state: 'active',
      centerX: round2(towerSpot.x),
      centerY: round2(towerSpot.y),
      centerZ: round2(towerSpot.z),
      yaw,
      footprintRadius: 3.2,
      structuralPieces: buildWatchtowerModules({
        settlementId: settlement.id,
        buildingId: id,
        tier: 'stone',
        accentHex,
        x: towerSpot.x,
        y: towerSpot.y,
        z: towerSpot.z,
        yaw,
      }),
      architecturalProps: [],
    });
  }

  // Optional Waterfront Pier (Cais da Enseada) if river/lake/coast lies within 115m
  let dockAnchor: { x: number; y: number; z: number } | null = null;
  if (settlement.hasCoast || settlement.hasRiverOrLake) {
    const dockSpot = findShoreDockSpot(world, plazaX, plazaZ, occupied);
    if (dockSpot) {
      const id = allocBId('harbor_dock');
      dockAnchor = { x: dockSpot.x, y: dockSpot.y, z: dockSpot.z };
      occupied.push({ x: dockSpot.x, z: dockSpot.z, r: 3.2 });
      buildings.push({
        id,
        role: 'harbor_dock',
        label: 'Cais da Enseada',
        districtId: 'dist_waterfront',
        origin: 'initial',
        state: 'active',
        centerX: dockSpot.x,
        centerY: dockSpot.y,
        centerZ: dockSpot.z,
        yaw: dockSpot.yaw,
        footprintRadius: 3.0,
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
            hasWarmLight: true,
          },
        ],
      });
      traceOrganicAvenue({
        startX: plazaX,
        startZ: plazaZ,
        endX: dockSpot.x,
        endZ: dockSpot.z,
        curveOffsetMeters: 3.5,
        idPrefix: 'pier_lane',
        skipStartMargin: 5.4,
        skipEndMargin: 4.0,
        lanternStride: 4,
      });
    }
  }

  // District Anchors for Aerial TP & Map Context
  const districts: SettlementDistrictAnchor[] = [
    {
      id: 'dist_castle',
      name: 'Castelo do Conselho',
      x: castleSite.x,
      y: castleY,
      z: castleSite.z,
      description: 'Cidadela cívica no topo da colina com pórtico aberto, pátio real, alas de conselho e mirante.',
    },
    {
      id: 'dist_market',
      name: 'Mercado & Praça Central',
      x: plazaX,
      y: plazaY,
      z: plazaZ,
      description: 'Coração comercial e hidrônico com fonte central, taverna da guilda e bancas coloridas.',
    },
    {
      id: 'dist_artisans',
      name: 'Bairro dos Artífices',
      x: round2(artAnchor.x),
      y: round2(artAnchor.y),
      z: round2(artAnchor.z),
      description: 'Oficinas, moinho hidrônico de bronze, forjas e depósitos de suprimentos.',
    },
    {
      id: 'dist_archive',
      name: 'Arquivo & Jardins',
      x: round2(archAnchor.x),
      y: round2(archAnchor.y),
      z: round2(archAnchor.z),
      description: 'Rotunda astronômica, jardim de pérgolas e passeio panorâmico até o castelo.',
    },
    {
      id: 'dist_residential_south',
      name: 'Vila dos Alpendres',
      x: round2(southAnchorX),
      y: round2(southAvenue.endY),
      z: round2(southAnchorZ),
      description: 'Ruas curvas arborizadas com sobrados variados em pedra, enxaimel e telhados policromáticos.',
    },
  ];
  if (dockAnchor) {
    districts.push({
      id: 'dist_waterfront',
      name: 'Cais da Enseada',
      x: dockAnchor.x,
      y: dockAnchor.y,
      z: dockAnchor.z,
      description: 'Trapiche de madeira e rotas costeiras de abastecimento.',
    });
  }

  let maxSpanR = 75;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const d = Math.hypot(b.centerX - plazaX, b.centerZ - plazaZ) + b.footprintRadius + 8;
    if (d > maxSpanR) maxSpanR = d;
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
    footprintRadius: round2(maxSpanR),
    districts,
    buildings,
    roads,
    lanterns,
    walkableSurfaces,
    vegetationExclusions,
  };
}

/**
 * Generates an open, wall-free emergent or player-founded outpost/camp layout
 * (never emits legacy ring walls or palisades).
 */
function generateOpenOutpostLayout(
  world: WorldGeographicModel,
  settlement: Pick<
    SettlementRecord,
    'id' | 'societyId' | 'name' | 'scale' | 'isCapital' | 'x' | 'y' | 'z' | 'biome' | 'hasCoast' | 'hasRiverOrLake' | 'population' | 'structures'
  >,
  society: Pick<CivilizationRecord, 'id' | 'organizationType' | 'culturalIdentity' | 'arcaneKnowledge'>,
  revision = 1,
): SettlementPhysicalLayout {
  const rng = mulberry32(
    hashSeed(`${world.getSeed()}::open_outpost_v2::${settlement.id}::r${revision}`),
  );
  const accentHex = society.culturalIdentity.mapColorHex || '#c27d38';
  const tier = resolveSocietyMaterialTier(society, settlement);
  const roadKind: 'road_cobble' | 'road_timber' =
    tier === 'stone' || tier === 'metal' || tier === 'arcane' ? 'road_cobble' : 'road_timber';

  const plazaPlot = findBestDryPlot(world, settlement.x, settlement.z, 0.1, 0, 4.4, [], 3.2, 0) ?? {
    x: clampCoord(settlement.x),
    z: clampCoord(settlement.z),
    y: Math.max(SEA_LEVEL + 1, sampleVoxelSurfaceTop(world, settlement.x, settlement.z)),
  };

  const plazaX = round2(plazaPlot.x);
  const plazaY = round2(plazaPlot.y);
  const plazaZ = round2(plazaPlot.z);
  const isCamp = settlement.scale === 'camp' || society.organizationType === 'nomadic';
  const plazaRadius = isCamp ? 4.2 : 5.2;

  const occupied: Array<{ x: number; z: number; r: number }> = [{ x: plazaX, z: plazaZ, r: plazaRadius }];
  const buildings: SettlementBuildingBlueprint[] = [];
  const roads: SettlementRoadSegment[] = [];
  const lanterns: SettlementArchitecturalProp[] = [];
  const vegetationExclusions: SettlementVegetationExclusion[] = [
    { x: plazaX, z: plazaZ, radius: plazaRadius + 3.0, excludeGroundcover: true },
  ];

  let bSeq = 1;
  const allocBId = (role: SettlementBuildingRole) => `${settlement.id}_b${bSeq++}_${role}`;

  const hearthId = allocBId('plaza_hearth');
  buildings.push({
    id: hearthId,
    role: 'plaza_hearth',
    label: isCamp ? 'Fogueira de Pioneiros' : 'Largo do Posto',
    origin: 'initial',
    state: 'active',
    centerX: plazaX,
    centerY: plazaY,
    centerZ: plazaZ,
    yaw: 0,
    footprintRadius: plazaRadius,
    structuralPieces: [],
    architecturalProps: [
      {
        id: `${hearthId}_fire`,
        kind: 'hearth_fire',
        materialTier: tier,
        x: plazaX,
        y: plazaY,
        z: plazaZ,
        yaw: round2(rng() * Math.PI * 2),
        accentHex,
        solidRadius: 1.25,
        solidHeight: 1.2,
        hasWarmLight: true,
      },
    ],
  });

  const registerOutpostBuilding = (
    bp: SettlementBuildingBlueprint,
    connectRoad: boolean,
    roadPrefix: string,
  ) => {
    buildings.push(bp);
    occupied.push({ x: bp.centerX, z: bp.centerZ, r: bp.footprintRadius });
    vegetationExclusions.push({
      x: bp.centerX,
      z: bp.centerZ,
      radius: bp.footprintRadius + 3.2,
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
    }
  };

  // Storage / Workshop
  const workSpot = findBestDryPlot(world, plazaX, plazaZ, 12.0, 0.9, 2.8, occupied, 2.8, 1.6);
  if (workSpot) {
    const id = allocBId('workshop');
    const yaw = round2(Math.atan2(plazaX - workSpot.x, plazaZ - workSpot.z));
    registerOutpostBuilding(
      {
        id,
        role: 'workshop',
        label: 'Oficina de Campo',
        origin: 'initial',
        state: 'active',
        centerX: round2(workSpot.x),
        centerY: round2(workSpot.y),
        centerZ: round2(workSpot.z),
        yaw,
        footprintRadius: 2.8,
        structuralPieces: [],
        architecturalProps: [
          {
            id: `${id}_forge`,
            kind: 'smithy_forge',
            materialTier: tier,
            x: round2(workSpot.x),
            y: round2(workSpot.y),
            z: round2(workSpot.z),
            yaw,
            accentHex,
            solidRadius: 1.7,
            solidHeight: 2.4,
            hasWarmLight: true,
          },
        ],
      },
      !isCamp,
      'work',
    );
  }

  // 4 Open dwellings (varied yurts or multi-piece cottages)
  for (let h = 0; h < 4; h++) {
    const footR = isCamp ? 2.75 : 3.4;
    const spot = findBestDryPlot(world, plazaX, plazaZ, 11.5 + h * 2.5, (h / 4) * Math.PI * 2 + 0.4, footR, occupied, 2.8, 1.8);
    if (!spot) continue;
    const id = allocBId('dwelling');
    const yaw = round2(Math.atan2(plazaX - spot.x, plazaZ - spot.z));
    if (isCamp) {
      registerOutpostBuilding(
        {
          id,
          role: 'dwelling',
          label: `Tenda ${h + 1}`,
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
      registerOutpostBuilding(
        {
          id,
          role: 'dwelling',
          label: `Moradia ${h + 1}`,
          origin: 'initial',
          state: 'active',
          centerX: round2(spot.x),
          centerY: round2(spot.y),
          centerZ: round2(spot.z),
          yaw,
          footprintRadius: footR,
          structuralPieces: buildCottageModules({
            settlementId: settlement.id,
            buildingId: id,
            tier,
            accentHex,
            x: spot.x,
            y: spot.y,
            z: spot.z,
            yaw,
            twoCellDeep: h % 2 === 0,
            twoStory: false,
            doorOpen: h === 0,
          }),
          architecturalProps: [],
        },
        true,
        `dwell_${h}`,
      );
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
    footprintRadius: 34,
    buildings,
    roads,
    lanterns,
    vegetationExclusions,
  };
}

/**
 * Generates the physical 3D layout for a settlement:
 * - Primary fortified burgh (`set_pedralva_burgh` or capital `city`) receives the terrain-anchored modular Burgh layout
 * - Any dynamic/emergent outpost receives an open wall-free outpost layout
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
  if (
    settlement.id === 'set_pedralva_burgh' ||
    settlement.id === 'set_reference_city' ||
    (settlement.scale === 'city' && settlement.isCapital)
  ) {
    return generateBurghPhysicalLayout(world, settlement, society, revision);
  }
  return generateOpenOutpostLayout(world, settlement, society, revision);
}

/**
 * Dynamic evolution / construction API:
 * Allows future civilization growth or player actions to construct a new modular
 * structure inside an existing settlement and update roads & exclusions cleanly.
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
  const roadKind: 'road_cobble' | 'road_timber' =
    layout.roads.some((r) => r.kind === 'road_cobble') ||
    tier !== 'wood' ||
    society.organizationType === 'nomadic'
      ? 'road_cobble'
      : 'road_timber';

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
      label ||= 'Nova Tenda';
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
