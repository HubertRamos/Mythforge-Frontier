import {
  distanceToPolylineSq,
  evaluateContinentalMask,
  MacroTectonicModel,
} from './continentGenerator';
import {
  evaluateHydrologyTerrainCarve,
  getOrBuildWorldHydrology,
  sampleWaterVolumeAt,
  WaterVolumeSample,
  WorldHydrologyModel,
} from './hydrologyGenerator';
import { fbm2D, gradientNoise2D, ridgedFbm2D, smoothstep } from './prng';
import {
  LandformType,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  SEA_LEVEL,
  VoxelMaterialId,
} from './worldConfig';

export interface GeoSample {
  worldX: number;
  worldZ: number;
  elevation: number;
  continentalness: number;
  tectonicStress: number;
  volcanicActivity: number;
  hydrologyPotential: number;
  isHydrothermal: boolean;
  isOcean: boolean;
  oceanDepth: number;
  continentId: string | null;
  continentIndex: number;
  landform: LandformType;
  surfaceMaterial: VoxelMaterialId;
  subsurfaceMaterial: VoxelMaterialId;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Evaluates raw pre-hydrology terrain relief for routing rivers and anchoring lake rims.
 */
function sampleGeographyCore(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
  applyHydrologyCarve: boolean,
): GeoSample {
  const seed = model.seedNum;
  const mask = evaluateContinentalMask(worldX, worldZ, model);
  const cont = mask.continentalness;
  const wx = mask.warpedX;
  const wz = mask.warpedZ;

  // Regional & local fractal noise layers
  const regionalFbm = fbm2D(worldX * 0.0018, worldZ * 0.0018, seed + 1103, 4);
  const localHill = fbm2D(worldX * 0.0075, worldZ * 0.0075, seed + 1307, 3);
  const microDetail = gradientNoise2D(worldX * 0.028, worldZ * 0.028, seed + 1609);
  const ridgedMacro = ridgedFbm2D(wx * 0.0024, wz * 0.0024, seed + 1901, 4);
  const ridgedLocal = ridgedFbm2D(worldX * 0.0085, worldZ * 0.0085, seed + 2203, 3);

  // 1. Base Continental Shelf -> Slope -> Abyssal Plain curve
  let elevation: number;
  if (cont >= 0) {
    // Land elevation baseline: coastal plains rising smoothly inland
    const inland = smoothstep(0.0, 0.55, cont);
    elevation = 1.5 + inland * 24 + regionalFbm * 7.5 + localHill * 3.8 + microDetail * 1.1;
  } else if (cont > -0.22) {
    // Continental Shelf (0m down to -24m)
    const shelfT = smoothstep(0.0, -0.22, cont);
    elevation = -1.2 - shelfT * 22.5 + localHill * 2.5 + microDetail * 0.8;
  } else {
    // Continental Slope (-24m to -76m) -> Abyssal Plain (-76m to -104m)
    const slopeT = smoothstep(-0.22, -0.58, cont);
    const abyssNoise = regionalFbm * 11.0 + localHill * 4.0 + microDetail * 1.2;
    elevation = -23.7 - slopeT * 58.0 + abyssNoise;
  }

  // Apply archipelago island boost
  if (mask.islandElevationBoost > 0) {
    elevation = Math.max(elevation, mask.islandElevationBoost - 4.0 + localHill * 3.5);
  }

  let tectonicStress = 0;
  let valleyFactor = 0;
  let plateauFactor = 0;
  let volcanicActivity = mask.islandIsVolcanic ? 0.55 : 0;
  let isHydrothermal = false;
  let isTrench = false;
  let isMidOceanRidge = false;
  let isSubmarineCanyon = false;
  let isIsolatedPeak = false;

  // 2. Continental Tectonics: Mountain Cordilleras, Plateaus, Rift Valleys & Isolated Peaks
  if (mask.continentIndex >= 0 && cont > -0.14) {
    const continent = model.continents[mask.continentIndex];
    const landSupport = smoothstep(-0.08, 0.14, cont);

    // Primary & secondary cordilleras anchored to tectonic spines
    for (let s = 0; s < continent.mountainSpines.length; s++) {
      const spine = continent.mountainSpines[s];
      if (wx < spine.minX || wx > spine.maxX || wz < spine.minZ || wz > spine.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, spine);
      const maxR = spine.width * 1.45;
      if (distSq < maxR * maxR) {
        const d = Math.sqrt(distSq);
        const prox = 1 - smoothstep(0, maxR, d);
        const spineBoost =
          prox *
          spine.intensity *
          landSupport *
          (68 + ridgedMacro * 125 + ridgedLocal * 48);
        tectonicStress = Math.max(tectonicStress, prox * spine.intensity);
        elevation += spineBoost;
      }
    }

    // Elevated Continental Plateaus (Planaltos) with terraced escarpment transition
    const pl = continent.plateauCenter;
    const pdx = (wx - pl.x) / pl.rx;
    const pdz = (wz - pl.z) / pl.rz;
    const pRSq = pdx * pdx + pdz * pdz;
    if (pRSq < 1.35) {
      const plateauMask = (1 - smoothstep(0.45, 1.25, pRSq)) * landSupport * pl.strength;
      if (plateauMask > 0.02) {
        plateauFactor = Math.max(plateauFactor, plateauMask);
        const targetPlateauHeight = 48 + Math.round((regionalFbm * 0.5 + 0.5) * 3) * 8 + localHill * 2.5;
        elevation = Math.max(elevation, elevation * (1 - plateauMask) + targetPlateauHeight * plateauMask);
      }
    }

    // Tectonic Rift Valleys & Pre-Hydrographic Drainage Channels
    for (let v = 0; v < continent.riftValleys.length; v++) {
      const rv = continent.riftValleys[v];
      if (wx < rv.minX || wx > rv.maxX || wz < rv.minZ || wz > rv.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, rv);
      const maxR = rv.width * 1.3;
      if (distSq < maxR * maxR) {
        const d = Math.sqrt(distSq);
        const carve = (1 - smoothstep(0, maxR, d)) * rv.intensity * landSupport;
        valleyFactor = Math.max(valleyFactor, carve);
        elevation -= carve * (24 + Math.max(0, elevation) * 0.35);
      }
    }

    // Isolated craton monadnocks / lone mountains rising from plains
    const isoSignal = ridgedFbm2D(worldX * 0.0031, worldZ * 0.0031, seed + 2909, 3);
    if (isoSignal > 0.78 && tectonicStress < 0.25 && cont > 0.16) {
      const peakWeight = smoothstep(0.78, 0.94, isoSignal) * landSupport;
      elevation += peakWeight * 78;
      if (peakWeight > 0.32) {
        isIsolatedPeak = true;
      }
    }
  }

  // 3. Volcanic Hotspots (Continental Stratovolcanoes & Submarine Seamounts with Calderas)
  for (let h = 0; h < model.volcanicHotspots.length; h++) {
    const hs = model.volcanicHotspots[h];
    const dx = worldX - hs.x;
    const dz = worldZ - hs.z;
    const rSq = dx * dx + dz * dz;
    if (rSq > hs.radius * hs.radius * 1.35) continue;
    const d = Math.sqrt(rSq);
    const cone = 1 - smoothstep(hs.calderaRadius * 0.65, hs.radius, d);
    const crater = 1 - smoothstep(0, hs.calderaRadius, d);
    const volcShape = cone * hs.peakHeight - crater * (hs.peakHeight * 0.28);
    if (hs.isSubmarine) {
      elevation = Math.max(elevation, -92 + volcShape + microDetail * 2.5);
    } else {
      elevation += Math.max(0, volcShape * 0.62);
    }
    volcanicActivity = Math.max(volcanicActivity, cone);
  }

  // 4. Submarine Relief: Oceanic Trenches, Mid-Ocean Ridges & Submarine Canyons
  if (cont < 0.08) {
    const oceanWeight = smoothstep(0.06, -0.18, cont);

    // Deep Oceanic Trenches (-140m to -195m)
    for (let t = 0; t < model.oceanTrenches.length; t++) {
      const tr = model.oceanTrenches[t];
      if (wx < tr.minX || wx > tr.maxX || wz < tr.minZ || wz > tr.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, tr);
      if (distSq < tr.width * tr.width) {
        const d = Math.sqrt(distSq);
        const trenchDepth = (1 - smoothstep(0, tr.width, d)) * oceanWeight;
        if (trenchDepth > 0.12) isTrench = true;
        elevation -= trenchDepth * (86 + ridgedLocal * 24);
      }
    }

    // Mid-Ocean Ridges (-25m to -52m) with central rift & hydrothermal fields
    for (let r = 0; r < model.midOceanRidges.length; r++) {
      const mr = model.midOceanRidges[r];
      if (wx < mr.minX || wx > mr.maxX || wz < mr.minZ || wz > mr.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, mr);
      if (distSq < mr.width * mr.width) {
        const d = Math.sqrt(distSq);
        const ridgeSlope = 1 - smoothstep(0, mr.width, d);
        const axialRift = 1 - smoothstep(0, mr.width * 0.16, d);
        const ridgeLift = ridgeSlope * (48 + ridgedLocal * 22) - axialRift * 16;
        if (ridgeSlope > 0.2) isMidOceanRidge = true;
        if (axialRift > 0.48 && gradientNoise2D(worldX * 0.025, worldZ * 0.025, seed + 4409) > 0.15) {
          isHydrothermal = true;
        }
        elevation += ridgeLift * oceanWeight;
      }
    }

    // Submarine Canyons cutting across continental shelves & slopes
    for (let c = 0; c < model.submarineCanyons.length; c++) {
      const sc = model.submarineCanyons[c];
      if (wx < sc.minX || wx > sc.maxX || wz < sc.minZ || wz > sc.maxZ) continue;
      const { distSq } = distanceToPolylineSq(wx, wz, sc);
      if (distSq < sc.width * sc.width) {
        const d = Math.sqrt(distSq);
        const canyonFactor = (1 - smoothstep(0, sc.width, d)) * oceanWeight;
        if (canyonFactor > 0.25 && cont < -0.05) isSubmarineCanyon = true;
        elevation -= canyonFactor * 26;
      }
    }
  }

  let hydroCarvedChannel = false;
  let hydroBankSand = false;
  let hydroMarshBed = false;

  if (applyHydrologyCarve) {
    const carve = evaluateHydrologyTerrainCarve(
      worldX,
      worldZ,
      elevation,
      model,
      sampleRawBaseElevation,
    );
    elevation = carve.elevation;
    hydroCarvedChannel = carve.inChannel;
    hydroBankSand = carve.isRiverBankSand;
    hydroMarshBed = carve.isMarshBed;
  }

  // Clamp elevation safely within global vertical bounds
  elevation = clamp(elevation, MIN_WORLD_Y + 4, MAX_WORLD_Y - 6);

  // Pre-hydrographic drainage potential (higher in valleys, foothills & depressions)
  const hydrologyPotential = clamp(
    (hydroCarvedChannel ? 0.95 : 0) +
      valleyFactor * 0.65 +
      (elevation > 0 && elevation < 38 ? (1 - elevation / 38) * 0.35 : 0) +
      tectonicStress * 0.25,
    0,
    1,
  );

  const isOcean = elevation < SEA_LEVEL;
  const oceanDepth = isOcean ? SEA_LEVEL - elevation : 0;

  // Classify Landform & Surface/Subsurface Geological Materials
  let landform: LandformType;
  let surfaceMaterial: VoxelMaterialId;
  let subsurfaceMaterial: VoxelMaterialId = 5;

  if (isOcean) {
    if (isHydrothermal) {
      landform = 'hydrothermal_field';
      surfaceMaterial = 11;
      subsurfaceMaterial = 8;
    } else if (isTrench || elevation < -118) {
      landform = 'ocean_trench';
      surfaceMaterial = 10;
      subsurfaceMaterial = 8;
    } else if (isMidOceanRidge) {
      landform = 'mid_ocean_ridge';
      surfaceMaterial = 8;
      subsurfaceMaterial = 8;
    } else if (isSubmarineCanyon) {
      landform = 'submarine_canyon';
      surfaceMaterial = 5;
      subsurfaceMaterial = 6;
    } else if (volcanicActivity > 0.35) {
      landform = 'seamount';
      surfaceMaterial = 8;
      subsurfaceMaterial = 8;
    } else if (elevation > -26) {
      landform = 'continental_shelf';
      surfaceMaterial = 3;
      subsurfaceMaterial = 5;
    } else {
      landform = 'abyssal_plain';
      surfaceMaterial = 10;
      subsurfaceMaterial = 5;
    }
  } else {
    if (volcanicActivity > 0.42) {
      landform = 'volcanic_region';
      surfaceMaterial = elevation > 120 ? 9 : 8;
      subsurfaceMaterial = 8;
    } else if (elevation >= 165 || (tectonicStress > 0.36 && elevation >= 92)) {
      landform = 'mountain_range';
      surfaceMaterial = elevation >= 168 ? 7 : 6;
      subsurfaceMaterial = 6;
    } else if (isIsolatedPeak && elevation >= 65) {
      landform = 'isolated_peak';
      surfaceMaterial = elevation >= 158 ? 7 : 6;
      subsurfaceMaterial = 6;
    } else if (plateauFactor > 0.38 && elevation >= 34) {
      landform = 'plateau';
      surfaceMaterial = elevation >= 72 ? 5 : 2;
      subsurfaceMaterial = 5;
    } else if (valleyFactor > 0.32) {
      landform = elevation < 7 ? 'depression' : 'valley';
      surfaceMaterial = elevation < 3.2 ? 3 : 4;
      subsurfaceMaterial = 4;
    } else if (elevation < 3.8) {
      landform = 'coastline';
      surfaceMaterial = 3;
      subsurfaceMaterial = 4;
    } else {
      landform = 'plains';
      surfaceMaterial = 2;
      subsurfaceMaterial = 4;
    }
  }

  if (!isOcean) {
    if (hydroMarshBed) {
      landform = 'depression';
      surfaceMaterial = 4;
      subsurfaceMaterial = 4;
    } else if (hydroCarvedChannel) {
      landform = elevation < 12 ? 'depression' : 'valley';
      surfaceMaterial = elevation < 18 ? 3 : 4;
      subsurfaceMaterial = 5;
    } else if (hydroBankSand && surfaceMaterial === 2) {
      surfaceMaterial = elevation < 22 ? 3 : 4;
    }
  }

  return {
    worldX,
    worldZ,
    elevation,
    continentalness: cont,
    tectonicStress,
    volcanicActivity,
    hydrologyPotential,
    isHydrothermal,
    isOcean,
    oceanDepth,
    continentId: mask.continentId,
    continentIndex: mask.continentIndex,
    landform,
    surfaceMaterial,
    subsurfaceMaterial,
  };
}

export function sampleRawBaseElevation(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): number {
  return sampleGeographyCore(worldX, worldZ, model, false).elevation;
}

/**
 * Evaluates deterministic continental, regional, and local geological relief + submarine topography
 * + carved hydrology beds (rivers, lakes, marshes, waterfall plunge pools).
 */
export function sampleGeography(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): GeoSample {
  return sampleGeographyCore(worldX, worldZ, model, true);
}

/**
 * Fast elevation-only query for terrain mesh vertices and raycasting.
 */
export function sampleElevationAt(
  worldX: number,
  worldZ: number,
  model: MacroTectonicModel,
): number {
  return sampleGeographyCore(worldX, worldZ, model, true).elevation;
}

export function getWorldHydrologyModel(model: MacroTectonicModel): WorldHydrologyModel {
  return getOrBuildWorldHydrology(model, sampleRawBaseElevation);
}

export function sampleWaterAtPoint(
  worldX: number,
  worldZ: number,
  elapsed: number,
  model: MacroTectonicModel,
  terrainElev?: number,
): WaterVolumeSample {
  const groundY = terrainElev ?? sampleElevationAt(worldX, worldZ, model);
  return sampleWaterVolumeAt(worldX, worldZ, elapsed, model, groundY, sampleRawBaseElevation);
}
