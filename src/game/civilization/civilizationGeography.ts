import { estimateTerrainSlope, EcosystemSample } from '../world/ecosystemGenerator';
import { GeoSample } from '../world/geologyGenerator';
import { WaterVolumeSample, WorldHydrologyModel } from '../world/hydrologyGenerator';
import { querySubterraneanFeaturesInBounds } from '../world/subterraneanGenerator';
import { WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import {
  ResourceProfile,
  SocialOrganizationArchetype,
  TerritoryEnvironmentalProfile,
} from './civilizationTypes';

export interface GeographicSiteEvaluation {
  x: number;
  y: number;
  z: number;
  continentIndex: number;
  continentName: string | null;
  isArchipelago: boolean;
  geo: GeoSample;
  eco: EcosystemSample;
  water: WaterVolumeSample;
  slope: number;
  freshWaterDistance: number;
  coastDistance: number;
  subterraneanFeatureCount: number;
  freshWaterScore: number; // 0..1
  fertilityScore: number; // 0..1
  coastalScore: number; // 0..1
  mineralScore: number; // 0..1
  defensibilityScore: number; // 0..1
  openSteppeScore: number; // 0..1
  highlandScore: number; // 0..1
  livabilityScore: number; // 0..1 overall habitability before org weights
  resourceProfile: ResourceProfile;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampWorldCoord(v: number): number {
  return clamp(v, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32);
}

/**
 * Computes minimum planar distance from `(wx, wz)` to nearest freshwater lake or river segment
 * in the deterministic `WorldHydrologyModel`.
 */
export function computeNearestFreshWaterDistance(
  wx: number,
  wz: number,
  hydro: WorldHydrologyModel,
): number {
  let minDist = Infinity;

  for (let i = 0; i < hydro.lakes.length; i++) {
    const lk = hydro.lakes[i];
    if (lk.waterType === 'marsh') continue;
    const dx = wx - lk.centerX;
    const dz = wz - lk.centerZ;
    const approxR = (lk.radiusX + lk.radiusZ) * 0.5;
    const d = Math.max(0, Math.hypot(dx, dz) - approxR);
    if (d < minDist) minDist = d;
  }

  for (let r = 0; r < hydro.rivers.length; r++) {
    const segs = hydro.rivers[r].segments;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      const lenSq = seg.dx * seg.dx + seg.dz * seg.dz;
      const t = lenSq > 1e-6 ? clamp(((wx - seg.x0) * seg.dx + (wz - seg.z0) * seg.dz) / lenSq, 0, 1) : 0;
      const cx = seg.x0 + seg.dx * t;
      const cz = seg.z0 + seg.dz * t;
      const d = Math.max(0, Math.hypot(wx - cx, wz - cz) - (seg.width0 + seg.width1) * 0.5);
      if (d < minDist) minDist = d;
    }
  }

  return minDist;
}

/**
 * Samples local terrain relief, hydrology, biome, subterranean proximity, and coast access
 * at `(wx, wz)` to judge whether a real society or settlement can exist there.
 */
export function evaluateGeographicSite(
  world: WorldGeographicModel,
  wx: number,
  wz: number,
): GeographicSiteEvaluation {
  const x = clampWorldCoord(wx);
  const z = clampWorldCoord(wz);
  const geo = world.sampleAt(x, z);
  const eco = world.sampleEcosystemAt(x, z);
  const water = world.sampleWaterAt(x, z, 0, geo.elevation);
  const slope = estimateTerrainSlope(x, z, world.tectonics, 6);
  const hydro = world.getHydrology();
  const freshWaterDistance = computeNearestFreshWaterDistance(x, z, hydro);

  // Check coastline proximity on 8 compass rays up to 240m
  let coastDistance = geo.landform === 'coastline' ? 24 : 360;
  if (coastDistance > 40 && !geo.isOcean) {
    for (let ring = 60; ring <= 240; ring += 60) {
      let foundCoast = false;
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const sx = clampWorldCoord(x + Math.cos(ang) * ring);
        const sz = clampWorldCoord(z + Math.sin(ang) * ring);
        const sg = world.sampleAt(sx, sz);
        if (sg.isOcean || sg.elevation <= 0.8) {
          coastDistance = ring;
          foundCoast = true;
          break;
        }
      }
      if (foundCoast) break;
    }
  }

  const subQ = querySubterraneanFeaturesInBounds(
    x - 160,
    x + 160,
    z - 160,
    z + 160,
    world.tectonics,
  );
  const subterraneanFeatureCount =
    subQ.entrances.length + subQ.halls.length + subQ.shafts.length;

  const isDryLand = !geo.isOcean && !water.hasWater && geo.elevation >= 1.2;

  const freshWaterScore = clamp(
    1 - freshWaterDistance / 420 + eco.riparianFactor * 0.25,
    0,
    1,
  );
  const fertilityScore = clamp(
    eco.fertility * 0.72 + eco.moisture * 0.28 - Math.max(0, slope - 0.35) * 0.4,
    0,
    1,
  );
  const coastalScore = isDryLand ? clamp(1 - coastDistance / 280, 0, 1) : 0;
  const mineralScore = clamp(
    geo.tectonicStress * 0.45 +
      (subterraneanFeatureCount > 0 ? 0.28 : 0) +
      (geo.landform === 'mountain_range' || geo.landform === 'isolated_peak' || geo.landform === 'plateau'
        ? 0.22
        : 0) +
      geo.volcanicActivity * 0.18,
    0,
    1,
  );

  // Defensibility rises on moderate plateaus/peaks/mild relief, drops in flat marshes or extreme cliffs
  const elevIdeal = 1 - clamp(Math.abs(geo.elevation - 38) / 85, 0, 1);
  const slopeSafety = slope > 0.68 ? clamp(1 - (slope - 0.68) * 1.8, 0, 1) : 1;
  const defensibilityScore = clamp(
    (elevIdeal * 0.45 +
      clamp(slope * 1.4, 0, 0.4) +
      (geo.landform === 'plateau' || geo.landform === 'mountain_range' || geo.landform === 'isolated_peak'
        ? 0.25
        : 0)) *
      slopeSafety,
    0,
    1,
  );

  const openSteppeScore = clamp(
    (eco.primary === 'grassland' || eco.primary === 'savanna' || eco.primary === 'arid_scrub'
      ? 0.7
      : eco.primary === 'woodland'
        ? 0.35
        : 0.08) *
      (1 - clamp(slope * 1.8, 0, 0.85)),
    0,
    1,
  );

  const highlandScore = clamp(
    (geo.elevation >= 32 && geo.elevation <= 118 ? 0.65 : 0.15) +
      geo.tectonicStress * 0.35,
    0,
    1,
  );

  // Harsh environments penalize livability strongly so barren calderas, abyssal peaks, or ocean never get populated
  let livabilityScore = 0;
  if (isDryLand && geo.elevation <= 128 && slope <= 0.65 && geo.volcanicActivity < 0.64) {
    const tempComfort = 1 - clamp(Math.abs(eco.temperature - 0.5) * 1.15, 0, 0.72);
    const elevPenalty = geo.elevation > 95 ? (geo.elevation - 95) / 55 : 0;
    const slopePenalty = slope > 0.36 ? (slope - 0.36) * 1.1 : 0;
    const volcPenalty = geo.volcanicActivity > 0.35 ? (geo.volcanicActivity - 0.35) * 1.4 : 0;
    livabilityScore = clamp(
      freshWaterScore * 0.32 +
        fertilityScore * 0.34 +
        tempComfort * 0.2 +
        coastalScore * 0.14 -
        elevPenalty -
        slopePenalty -
        volcPenalty,
      0,
      1,
    );
  }

  const continentName =
    geo.continentIndex >= 0 ? world.getContinents()[geo.continentIndex]?.name ?? null : null;

  const resourceProfile: ResourceProfile = {
    food: Math.round((fertilityScore * 65 + coastalScore * 20 + openSteppeScore * 15) * 10) / 10,
    freshWater: Math.round(freshWaterScore * 100),
    timber: Math.round(clamp(eco.treeDensity * 85 + eco.understoryDensity * 15, 0, 100)),
    stone: Math.round(clamp((slope * 40 + (geo.elevation > 22 ? 35 : 15) + mineralScore * 30), 0, 100)),
    metals: Math.round(mineralScore * 100),
    arcaneCrystals: Math.round(
      clamp((subQ.halls.length * 25 + geo.volcanicActivity * 35 + geo.tectonicStress * 40), 0, 100),
    ),
  };

  return {
    x,
    y: Math.round(geo.elevation) + 1,
    z,
    continentIndex: geo.continentIndex,
    continentName,
    isArchipelago: eco.continentArchetype === 'archipelago',
    geo,
    eco,
    water,
    slope,
    freshWaterDistance,
    coastDistance,
    subterraneanFeatureCount,
    freshWaterScore,
    fertilityScore,
    coastalScore,
    mineralScore,
    defensibilityScore,
    openSteppeScore,
    highlandScore,
    livabilityScore,
    resourceProfile,
  };
}

/**
 * Scores how strongly a geographic site matches a given social organization archetype.
 */
export function scoreSiteForOrganization(
  site: GeographicSiteEvaluation,
  arch: SocialOrganizationArchetype,
): number {
  if (site.livabilityScore < 0.18) return 0;

  const p = arch.habitatPreferences;
  const weighted =
    site.freshWaterScore * p.freshWaterWeight +
    site.fertilityScore * p.fertilityWeight +
    site.coastalScore * p.coastWeight +
    site.mineralScore * p.mineralWeight +
    site.defensibilityScore * p.defensibilityWeight +
    site.openSteppeScore * p.openSteppeBonus +
    site.highlandScore * p.highlandBonus;

  const weightSum =
    p.freshWaterWeight +
    p.fertilityWeight +
    p.coastWeight +
    p.mineralWeight +
    p.defensibilityWeight +
    p.openSteppeBonus +
    p.highlandBonus || 1;

  // Large centralized organizations require high baseline fertility/water capacity to sustain multiple towns
  const scaleGate =
    arch.centralization > 0.65 && site.livabilityScore < 0.44
      ? 0.45
      : 1;

  return clamp((weighted / weightSum) * (0.55 + site.livabilityScore * 0.45) * scaleGate, 0, 1);
}

/**
 * Generates organic 8-sector territory radii hugging land, coasts, rivers, and steep ridges
 * so territory boundaries are never rigid circles or squares.
 */
export function buildOrganicSectorRadii(
  world: WorldGeographicModel,
  anchorX: number,
  anchorZ: number,
  targetRadius: number,
  allowCoastalPush = false,
): number[] {
  const sectors: number[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    let bestR = targetRadius * 0.45;
    const steps = 5;
    for (let s = 1; s <= steps; s++) {
      const r = targetRadius * (0.35 + (s / steps) * 0.85);
      const sx = clampWorldCoord(anchorX + Math.cos(angle) * r);
      const sz = clampWorldCoord(anchorZ + Math.sin(angle) * r);
      const g = world.sampleAt(sx, sz);
      if (g.isOcean && !allowCoastalPush) break;
      if (g.isOcean && allowCoastalPush && r > targetRadius * 0.72) break;
      if (g.elevation > 142 || g.volcanicActivity > 0.68) break;
      bestR = r;
    }
    sectors.push(Math.round(bestR));
  }
  return sectors;
}

/**
 * Interpolates organic 8-sector boundary radius for angle `theta` around `(anchorX, anchorZ)`.
 */
export function sampleOrganicSectorRadius(
  sectorRadii: readonly number[],
  dx: number,
  dz: number,
): number {
  const n = sectorRadii.length;
  if (n === 0) return 0;
  let angle = Math.atan2(dz, dx);
  if (angle < 0) angle += Math.PI * 2;
  const f = (angle / (Math.PI * 2)) * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const t = f - Math.floor(f);
  return sectorRadii[i0] * (1 - t) + sectorRadii[i1] * t;
}

export function buildTerritoryEnvironmentProfile(
  site: GeographicSiteEvaluation,
): TerritoryEnvironmentalProfile {
  return {
    dominantBiome: site.eco.primary,
    dominantLandform: site.geo.landform,
    continentIndex: site.continentIndex,
    continentName: site.continentName,
    meanElevation: Math.round(site.geo.elevation * 10) / 10,
    meanTemperature: Math.round(site.eco.temperature * 100) / 100,
    meanMoisture: Math.round(site.eco.moisture * 100) / 100,
    soilFertility: Math.round(site.fertilityScore * 100) / 100,
    hasFreshWater: site.freshWaterDistance <= 260,
    hasCoastalAccess: site.coastDistance <= 240,
    subterraneanProximity: site.subterraneanFeatureCount > 0,
  };
}
