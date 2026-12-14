import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CARTOGRAPHIC_FRAME,
  MAP_SPAN,
  evaluateContinentalMask,
  uvToWorld,
} from '../world/continentGenerator';
import {
  buildSectionMeshGeometry,
  generateVoxelChunkData,
} from '../world/chunkSystem';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  DEFAULT_WORLD_SEED,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  SEA_LEVEL,
} from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { generateWorldCivilizations } from '../civilization/civilizationGenerator';

interface ContinentStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  pctUnder40: number;
  pctPlateau: number;
  pctHighland: number;
}

function measureContinentStats(world: WorldGeographicModel, continentIndex: number, step = 48): ContinentStats {
  let count = 0;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let under40 = 0;
  let plateau = 0;
  let highland = 0;

  for (let z = CARTOGRAPHIC_FRAME.minZ; z <= CARTOGRAPHIC_FRAME.maxZ; z += step) {
    for (let x = CARTOGRAPHIC_FRAME.minX; x <= CARTOGRAPHIC_FRAME.maxX; x += step) {
      const mask = evaluateContinentalMask(x, z, world.tectonics);
      if (mask.continentIndex !== continentIndex || mask.continentalness < 0) continue;
      const s = world.sampleAt(x, z);
      if (s.isOcean) continue;
      count++;
      sum += s.elevation;
      if (s.elevation < min) min = s.elevation;
      if (s.elevation > max) max = s.elevation;
      if (s.elevation < 40) under40++;
      if (s.landform === 'plateau') plateau++;
      if (s.elevation >= 65) highland++;
    }
  }

  return {
    count,
    min,
    max,
    mean: sum / Math.max(1, count),
    pctUnder40: (under40 / Math.max(1, count)) * 100,
    pctPlateau: (plateau / Math.max(1, count)) * 100,
    pctHighland: (highland / Math.max(1, count)) * 100,
  };
}

test('Stage-2 Continental Relief Differentiation: Valdris, Kaelthar, Orodun, Ignis, and Skarnhal have distinct habitable vs highland signatures', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  const valdris = measureContinentStats(world, 0);
  const kaelthar = measureContinentStats(world, 1);
  const orodun = measureContinentStats(world, 2);
  const ignis = measureContinentStats(world, 3);
  const skarnhal = measureContinentStats(world, 4);

  // Valdris Magna: continuous western cordillera + predominantly habitable plains/hills
  assert.ok(valdris.max > 165, `Valdris western cordillera peak expected > 165m, got ${valdris.max.toFixed(1)}`);
  assert.ok(valdris.pctUnder40 > 70, `Valdris must be predominantly habitable (<40m), got ${valdris.pctUnder40.toFixed(1)}%`);

  // Kaelthar Arco: Altos Kharum highlands + extensive habitable lowlands/plains
  assert.ok(kaelthar.max > 115, `Kaelthar Altos Kharum peak expected > 115m, got ${kaelthar.max.toFixed(1)}`);
  assert.ok(kaelthar.pctUnder40 > 75, `Kaelthar must stay spacious & habitable (<40m), got ${kaelthar.pctUnder40.toFixed(1)}%`);

  // Orodun Platô: strongest plateau proportion among continents + crisp highlands
  assert.ok(orodun.pctPlateau > 6.5, `Orodun plateau coverage expected > 6.5%, got ${orodun.pctPlateau.toFixed(1)}%`);
  assert.ok(orodun.pctPlateau > valdris.pctPlateau + 5, 'Orodun must have clearly higher plateau share than Valdris');

  // Ignis Bastion: highest peak (stratovolcano) & highest mean elevation among continents
  assert.ok(ignis.max > 200, `Ignis stratovolcano rim expected > 200m, got ${ignis.max.toFixed(1)}`);
  assert.ok(ignis.max < MAX_WORLD_Y - 6.5, `Ignis volcano rim should stay organic below ceiling clamp, got ${ignis.max.toFixed(1)}`);
  assert.ok(ignis.mean > kaelthar.mean + 6, 'Ignis mean elevation should exceed Kaelthar mean');

  // Skarnhal Fiordes: northern/eastern massifs while Taiga Nyr stays moderate (<40m >= 65%)
  assert.ok(skarnhal.max > 140, `Skarnhal northern/eastern massifs expected > 140m, got ${skarnhal.max.toFixed(1)}`);
  assert.ok(skarnhal.pctUnder40 > 68, `Skarnhal Taiga Nyr should keep most interior moderate (<40m), got ${skarnhal.pctUnder40.toFixed(1)}%`);
});

test('Stage-2 Named Regional Relief Features: Valdris, Orodun, Skarnhal, Kaelthar, Ignis caldera, Veyr & Eryndor', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  // Valdris: Cordilheira Oeste > Campos Edras > Bacia Auren
  const valCord = world.getElevationAt(uvToWorld(0.155, 0.240).x, uvToWorld(0.155, 0.240).z);
  const camposEdras = world.getElevationAt(uvToWorld(0.372, 0.295).x, uvToWorld(0.372, 0.295).z);
  const baciaAuren = world.getElevationAt(uvToWorld(0.305, 0.295).x, uvToWorld(0.305, 0.295).z);
  assert.ok(valCord > camposEdras + 65, `Valdris Cordilheira (${valCord.toFixed(1)}) must tower above Campos Edras (${camposEdras.toFixed(1)})`);
  assert.ok(camposEdras >= 8 && camposEdras <= 30, `Campos Edras must be gentle habitable plains, got ${camposEdras.toFixed(1)}`);
  assert.ok(baciaAuren < camposEdras + 4, `Bacia Auren (${baciaAuren.toFixed(1)}) should sit lower/sheltered relative to plains`);

  // Orodun: Planalto Oros flat-topped highland vs Bacia Sular vs Vale Kord
  const orosCenter = uvToWorld(0.192, 0.708);
  const orosElev = world.sampleAt(orosCenter.x, orosCenter.z);
  const orosNear = world.getElevationAt(orosCenter.x + 65, orosCenter.z + 25);
  const sular = world.getElevationAt(uvToWorld(0.285, 0.755).x, uvToWorld(0.285, 0.755).z);
  const valeKord = world.getElevationAt(uvToWorld(0.232, 0.848).x, uvToWorld(0.232, 0.848).z);
  assert.equal(orosElev.landform, 'plateau', 'Planalto Oros core must classify as plateau');
  assert.ok(orosElev.elevation > 62 && orosElev.elevation < 92, `Planalto Oros height expected 62..92m, got ${orosElev.elevation.toFixed(1)}`);
  assert.ok(Math.abs(orosElev.elevation - orosNear) < 12, 'Planalto Oros top should remain relatively flat');
  assert.ok(orosElev.elevation > sular + 42, `Planalto Oros (${orosElev.elevation.toFixed(1)}) must tower over Bacia Sular (${sular.toFixed(1)})`);
  assert.ok(orosElev.elevation > valeKord + 36, `Planalto Oros must sit well above Vale Kord (${valeKord.toFixed(1)})`);

  // Skarnhal: Altos Haldren high vs Taiga Nyr moderate
  const haldren = world.getElevationAt(uvToWorld(0.905, 0.245).x, uvToWorld(0.905, 0.245).z);
  const taigaNyr = world.getElevationAt(uvToWorld(0.688, 0.235).x, uvToWorld(0.688, 0.235).z);
  assert.ok(haldren > taigaNyr + 50, `Altos Haldren (${haldren.toFixed(1)}) must rise clearly over Taiga Nyr (${taigaNyr.toFixed(1)})`);
  assert.ok(taigaNyr >= 8 && taigaNyr <= 32, `Taiga Nyr must be moderate habitable terrain, got ${taigaNyr.toFixed(1)}`);

  // Kaelthar: Altos Kharum > Terras Sairath > Pântanos Velkar
  const kharum = world.getElevationAt(uvToWorld(0.605, 0.430).x, uvToWorld(0.605, 0.430).z);
  const sairath = world.getElevationAt(uvToWorld(0.525, 0.555).x, uvToWorld(0.525, 0.555).z);
  const velkar = world.getElevationAt(uvToWorld(0.582, 0.688).x, uvToWorld(0.582, 0.688).z);
  assert.ok(kharum > sairath + 45, `Altos Kharum (${kharum.toFixed(1)}) must rise above Terras Sairath (${sairath.toFixed(1)})`);
  assert.ok(velkar >= 0.3 && velkar <= 7.5, `Pântanos Velkar lowlands expected 0.3..7.5m, got ${velkar.toFixed(1)}`);

  // Ignis Stratovolcano: real 3D caldera where ring rim sits dramatically higher than central crater pit
  const hs = world.tectonics.volcanicHotspots.find((h) => !h.isSubmarine);
  assert.ok(hs, 'Ignis volcanic hotspot must exist');
  const craterCenter = world.getElevationAt(hs.x, hs.z);
  let rimMax = -Infinity;
  let rimMin = Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rx = hs.x + Math.cos(a) * hs.calderaRadius * 1.05;
    const rz = hs.z + Math.sin(a) * hs.calderaRadius * 1.05;
    const e = world.getElevationAt(rx, rz);
    if (e > rimMax) rimMax = e;
    if (e < rimMin) rimMin = e;
  }
  assert.ok(rimMin > craterCenter + 35, `Volcano caldera rim (${rimMin.toFixed(1)}m) must encircle crater center (${craterCenter.toFixed(1)}m)`);
  assert.ok(rimMax - craterCenter > 65, `Ignis caldera relief expected > 65m, got ${(rimMax - craterCenter).toFixed(1)}m`);

  // Secondary landmasses Veyr & Eryndor have independent non-trivial relief (no flat-pancake islands)
  const veyrPlat = world.sampleAt(uvToWorld(0.886, 0.552).x, uvToWorld(0.886, 0.552).z);
  const veyrBasin = world.getElevationAt(uvToWorld(0.882, 0.588).x, uvToWorld(0.882, 0.588).z);
  const eryRidge = world.getElevationAt(uvToWorld(0.095, 0.556).x, uvToWorld(0.095, 0.556).z);
  const eryValley = world.getElevationAt(uvToWorld(0.128, 0.556).x, uvToWorld(0.128, 0.556).z);
  assert.equal(veyrPlat.continentIndex, -1);
  assert.ok(veyrPlat.elevation > veyrBasin + 18, `Veyr plateau (${veyrPlat.elevation.toFixed(1)}) must stand clearly above basin (${veyrBasin.toFixed(1)})`);
  assert.ok(eryRidge > eryValley + 20, `Eryndor western ridge (${eryRidge.toFixed(1)}) must rise above eastern valley (${eryValley.toFixed(1)})`);
});

test('Stage-2 Submarine Bathymetry: shelf, slope, Central vs Deep Ocean abyss, trenches, ridges with axial rifts, canyons & seamounts', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  let centralSum = 0;
  let centralN = 0;
  let deepSum = 0;
  let deepN = 0;
  let shelfN = 0;
  let abyssN = 0;
  let trenchMin = Infinity;

  for (let z = CARTOGRAPHIC_FRAME.minZ; z <= CARTOGRAPHIC_FRAME.maxZ; z += 64) {
    for (let x = CARTOGRAPHIC_FRAME.minX; x <= CARTOGRAPHIC_FRAME.maxX; x += 64) {
      const s = world.sampleAt(x, z);
      if (!s.isOcean) continue;
      if (s.elevation < trenchMin) trenchMin = s.elevation;
      if (s.landform === 'continental_shelf') shelfN++;
      if (s.landform === 'abyssal_plain') abyssN++;
      const u = x / MAP_SPAN + 0.5;
      const v = z / MAP_SPAN + 0.5;
      if (u > 0.25 && u < 0.75 && v > 0.25 && v < 0.75) {
        centralSum += s.elevation;
        centralN++;
      } else {
        deepSum += s.elevation;
        deepN++;
      }
    }
  }

  const centralMean = centralSum / Math.max(1, centralN);
  const deepMean = deepSum / Math.max(1, deepN);
  assert.ok(deepMean < centralMean - 12, `Deep outer ocean (${deepMean.toFixed(1)}m) must average clearly deeper than Central Ocean (${centralMean.toFixed(1)}m)`);
  assert.ok(shelfN > 100 && abyssN > shelfN, `Abyssal plain samples (${abyssN}) should exceed shelf (${shelfN})`);
  assert.ok(trenchMin < -145 && trenchMin > MIN_WORLD_Y + 1, `Ocean trenches should reach -145..-215m safely, got ${trenchMin.toFixed(1)}m`);

  // Verify Mid-Ocean Ridge actually rises above surrounding abyss and dips at axial rift along transect
  const ridge = world.tectonics.midOceanRidges[0];
  const segIdx = Math.min(ridge.points.length - 2, 4);
  const midPt = ridge.points[segIdx];
  const pNext = ridge.points[segIdx + 1];
  const tx = pNext.x - midPt.x;
  const tz = pNext.z - midPt.z;
  const len = Math.max(1, Math.hypot(tx, tz));
  const nx = -tz / len;
  const nz = tx / len;
  // Scan perpendicular transect across ridge crest & axial rift (accounting for tectonic warp)
  let axialMin = Infinity;
  let flankMax = -Infinity;
  for (let off = -ridge.width * 0.45; off <= ridge.width * 0.45; off += 12) {
    const e = world.getElevationAt(midPt.x + nx * off, midPt.z + nz * off);
    if (Math.abs(off) <= ridge.width * 0.18 && e < axialMin) axialMin = e;
    if (Math.abs(off) >= ridge.width * 0.18 && e > flankMax) flankMax = e;
  }
  const farAbyssY = world.getElevationAt(midPt.x + nx * ridge.width * 1.4, midPt.z + nz * ridge.width * 1.4);
  assert.ok(flankMax > farAbyssY + 18, `Mid-ocean ridge flank (${flankMax.toFixed(1)}) must rise above abyss (${farAbyssY.toFixed(1)})`);
  assert.ok(flankMax > axialMin + 6, `Mid-ocean ridge crest (${flankMax.toFixed(1)}) must border deeper central axial rift (${axialMin.toFixed(1)})`);
});

test('Stage-2 Relief Continuity, Voxel Chunk Alignment, and Alternate Seed Adaptation', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const ignisHs = world.tectonics.volcanicHotspots.find((h) => !h.isSubmarine)!;

  // Check true 1m-step terrain continuity across continental interiors (no vertical step tears)
  let maxJump1m = 0;
  let maxPlainsJump16m = 0;
  for (let x = -3400; x <= 3400; x += 240) {
    let prevM = evaluateContinentalMask(x, -1800, world.tectonics);
    let prev16 = world.getElevationAt(x, -1800);
    for (let z = -1784; z <= 1800; z += 16) {
      const currM = evaluateContinentalMask(x, z, world.tectonics);
      const curr16 = world.getElevationAt(x, z);
      const nearCalderaWall = Math.hypot(x - ignisHs.x, z - ignisHs.z) < ignisHs.calderaRadius * 1.6;
      if (
        !nearCalderaWall &&
        prevM.continentalness > 0.05 &&
        currM.continentalness > 0.05 &&
        prevM.islandElevationBoost === 0 &&
        currM.islandElevationBoost === 0
      ) {
        if (prev16 < 42 && curr16 < 42) {
          const inRiver =
            world.sampleWaterAt(x, z, 0, curr16).waterType === 'river' ||
            world.sampleWaterAt(x, z - 16, 0, prev16).waterType === 'river';
          if (!inRiver) {
            const jump16 = Math.abs(curr16 - prev16);
            if (jump16 > maxPlainsJump16m) maxPlainsJump16m = jump16;
          }
        }
        // Check fine 1m gradient continuity inside the step
        const step1 = Math.abs(curr16 - world.getElevationAt(x, z - 1));
        if (step1 > maxJump1m) maxJump1m = step1;
      }
      assert.ok(Number.isFinite(curr16));
      assert.ok(curr16 >= MIN_WORLD_Y && curr16 <= MAX_WORLD_Y);
      prevM = currM;
      prev16 = curr16;
    }
  }
  assert.ok(maxJump1m < 5.0, `Expected smooth continuous continental slopes (<5m/m), got max 1m step=${maxJump1m.toFixed(2)}m`);
  assert.ok(maxPlainsJump16m < 20.0, `Expected smooth foothill/lowland gradients (<20m/16m), got ${maxPlainsJump16m.toFixed(1)}m`);

  // Verify true habitable plains cores (Campos Edras & Terras Sairath) are genuinely gentle (<6m per 16m step)
  for (const [u, v] of [[0.372, 0.295], [0.525, 0.555]] as const) {
    const pt = uvToWorld(u, v);
    let maxCoreSlope = 0;
    for (let dz = -128; dz <= 128; dz += 16) {
      const a = world.getElevationAt(pt.x, pt.z + dz);
      const b = world.getElevationAt(pt.x, pt.z + dz + 16);
      maxCoreSlope = Math.max(maxCoreSlope, Math.abs(b - a));
    }
    assert.ok(maxCoreSlope < 6.0, `Plains core at (${u}, ${v}) should stay gentle (<6m/16m), got ${maxCoreSlope.toFixed(1)}m`);
  }

  // Voxel chunk 16x16x16 integrity on Orodun plateau and Ignis caldera
  const orosPt = uvToWorld(0.192, 0.708);
  const cx = Math.floor(orosPt.x / CHUNK_SIZE_X);
  const cz = Math.floor(orosPt.z / CHUNK_SIZE_Z);
  const chunk = generateVoxelChunkData(cx, cz, world);
  assert.ok(chunk.sections.size >= 1, 'Orodun plateau chunk should populate 16x16x16 surface sections');
  assert.ok(Math.max(...chunk.sections.keys()) >= 4, 'Orodun plateau sections should sit at highland elevation (>= 64m)');
  for (const sec of chunk.sections.values()) {
    assert.equal(sec.voxels.length, CHUNK_SIZE_X * 16 * CHUNK_SIZE_Z);
    buildSectionMeshGeometry(chunk, sec, world);
  }

  // Alternate seed preserves regional names/contrasts while diverging locally
  const alt = new WorldGeographicModel('MYTHFORGE-STAGE2-ALT');
  const altIgnis = measureContinentStats(alt, 3, 64);
  const altKaelthar = measureContinentStats(alt, 1, 64);
  assert.ok(altIgnis.mean > altKaelthar.mean, 'Alternate seed should maintain Ignis vs Kaelthar contrast');
  assert.notEqual(
    world.getElevationAt(orosPt.x, orosPt.z),
    alt.getElevationAt(orosPt.x, orosPt.z),
  );
});

test('Stage-2 + Marco 0 Contract: Burgo de Pedralva preserves all 34 buildings on dry continental land while old (2056, -432) remains ocean relief', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const { state } = generateWorldCivilizations(world);
  const pedralva = state.settlements.find((s) => s.id === 'set_pedralva_burgh');

  assert.ok(pedralva, 'set_pedralva_burgh must remain registered in civilization registry');
  assert.equal(pedralva.physicalLayout.buildings.length, 34, 'All 34 Pedralva buildings must remain intact');

  const anchorGeo = world.sampleAt(pedralva.x, pedralva.z);
  const anchorWater = world.sampleWaterAt(pedralva.x, pedralva.z, 0, anchorGeo.elevation);
  assert.equal(anchorGeo.isOcean, false, 'Pedralva anchor must sit on continental land');
  assert.equal(anchorWater.hasWater, false, 'Pedralva anchor must not be submerged in water');
  assert.ok(
    anchorGeo.elevation >= SEA_LEVEL + 2,
    `Pedralva anchor must clear SEA_LEVEL, got ${anchorGeo.elevation.toFixed(2)}m`,
  );

  const legacyOceanGeo = world.sampleAt(2056, -432);
  assert.ok(
    legacyOceanGeo.isOcean && legacyOceanGeo.elevation < SEA_LEVEL - 4,
    `Stage-2 ocean relief at (2056, -432) must remain untouched, got ${legacyOceanGeo.elevation.toFixed(2)}m`,
  );
});
