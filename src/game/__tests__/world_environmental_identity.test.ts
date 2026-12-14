import test from 'node:test';
import assert from 'node:assert/strict';

import { generateWorldCivilizations } from '../civilization/civilizationGenerator';
import {
  CARTOGRAPHIC_FRAME,
  evaluateContinentalMask,
  uvToWorld,
} from '../world/continentGenerator';
import { EcosystemType } from '../world/ecosystemGenerator';
import {
  DEFAULT_WORLD_SEED,
  SEA_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_SIZE,
} from '../world/worldConfig';
import {
  ATMOSPHERE_QUALITY_PRESETS,
  createAtmosphereFrameOutput,
  evaluateAtmosphereFrame,
} from '../world/worldAtmosphere';
import { WorldGeographicModel } from '../world/worldData';
import { generateChunkVegetationData } from '../world/vegetationPlacement';

function collectContinentBiomes(
  world: WorldGeographicModel,
  continentIndex: number,
  step = 64,
): {
  samples: number;
  counts: Partial<Record<EcosystemType, number>>;
  minTemp: number;
  maxTemp: number;
  meanTemp: number;
  meanMoisture: number;
  maxVolcanic: number;
  magmaFissureCount: number;
  basaltCount: number;
  snowCount: number;
  rockCount: number;
  hydrothermalCount: number;
  sandstoneTerraceCount: number;
} {
  let samples = 0;
  const counts: Partial<Record<EcosystemType, number>> = {};
  let minTemp = Infinity;
  let maxTemp = -Infinity;
  let sumTemp = 0;
  let sumMoisture = 0;
  let maxVolcanic = 0;
  let magmaFissureCount = 0;
  let basaltCount = 0;
  let snowCount = 0;
  let rockCount = 0;
  let hydrothermalCount = 0;
  let sandstoneTerraceCount = 0;

  for (let z = CARTOGRAPHIC_FRAME.minZ; z <= CARTOGRAPHIC_FRAME.maxZ; z += step) {
    for (let x = CARTOGRAPHIC_FRAME.minX; x <= CARTOGRAPHIC_FRAME.maxX; x += step) {
      const mask = evaluateContinentalMask(x, z, world.tectonics);
      if (mask.continentIndex !== continentIndex || mask.continentalness <= 0.02) continue;
      const geo = world.sampleAt(x, z);
      if (geo.isOcean || geo.elevation < SEA_LEVEL + 0.5) continue;

      const eco = world.sampleEcosystemAt(x, z);
      samples++;
      counts[eco.primary] = (counts[eco.primary] ?? 0) + 1;
      if (eco.temperature < minTemp) minTemp = eco.temperature;
      if (eco.temperature > maxTemp) maxTemp = eco.temperature;
      sumTemp += eco.temperature;
      sumMoisture += eco.moisture;
      if (geo.volcanicActivity > maxVolcanic) maxVolcanic = geo.volcanicActivity;
      if (geo.surfaceMaterial === 9) magmaFissureCount++;
      if (geo.surfaceMaterial === 8) basaltCount++;
      if (geo.surfaceMaterial === 7) snowCount++;
      if (geo.surfaceMaterial === 6) rockCount++;
      if (geo.isHydrothermal) hydrothermalCount++;
      if (geo.landform === 'plateau' && (geo.surfaceMaterial === 14 || geo.surfaceMaterial === 5)) sandstoneTerraceCount++;
    }
  }

  return {
    samples,
    counts,
    minTemp,
    maxTemp,
    meanTemp: sumTemp / Math.max(1, samples),
    meanMoisture: sumMoisture / Math.max(1, samples),
    maxVolcanic,
    magmaFissureCount,
    basaltCount,
    snowCount,
    rockCount,
    hydrothermalCount,
    sandstoneTerraceCount,
  };
}

test('Stage-1 macro-geography and Marco 0 Burgo de Pedralva remain preserved and dry', () => {
  assert.equal(WORLD_SIZE, 8192);
  assert.equal(WORLD_HALF_SIZE, 4096);

  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const continents = world.getContinents();
  assert.equal(continents.length, 5);
  assert.deepEqual(
    continents.map((c) => c.archetype),
    ['heartland', 'crescent_arc', 'highland_rift', 'volcanic_bastion', 'boreal_fjord'],
  );

  const { state } = generateWorldCivilizations(world);
  const pedralva = state.settlements.find((s) => s.id === 'set_pedralva_burgh');
  assert.ok(pedralva, 'Pedralva burgh must exist');
  assert.equal(pedralva.physicalLayout.buildings.length, 34, 'All 34 Pedralva buildings must be preserved');

  for (const b of pedralva.physicalLayout.buildings) {
    const geo = world.sampleAt(b.centerX, b.centerZ);
    const water = world.sampleWaterAt(b.centerX, b.centerZ, 0, geo.elevation);
    assert.equal(geo.isOcean, false, `Pedralva building ${b.id} must be on continental land`);
    assert.equal(water.hasWater, false, `Pedralva building ${b.id} must have zero water overlap`);
    assert.ok(
      geo.elevation >= SEA_LEVEL + 2,
      `Pedralva building ${b.id} must sit >= SEA_LEVEL + 2, got ${geo.elevation.toFixed(2)}`,
    );
  }
});

test('All 5 continents express unmistakable environmental, geological, and biome identities', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  const valdris = collectContinentBiomes(world, 0);
  const kaelthar = collectContinentBiomes(world, 1);
  const orodun = collectContinentBiomes(world, 2);
  const ignis = collectContinentBiomes(world, 3);
  const skarnhal = collectContinentBiomes(world, 4);

  // 1. Valdris Magna: temperate heartland (forests + woodlands + meadows) with cool northern ridge
  const valdrisTemperate =
    (valdris.counts.dense_forest ?? 0) +
    (valdris.counts.temperate_forest ?? 0) +
    (valdris.counts.woodland ?? 0) +
    (valdris.counts.grassland ?? 0);
  assert.ok(
    valdrisTemperate / valdris.samples > 0.55,
    `Valdris must be rich in temperate forest/woodland/grassland, got ${(valdrisTemperate / valdris.samples).toFixed(2)}`,
  );
  assert.ok(valdris.minTemp < 0.34, `Valdris northern peaks should drop below 0.34 temp, got ${valdris.minTemp.toFixed(2)}`);

  // 2. Kaelthar Arco: broad grasslands/forests + delta marshes + warm SE Selvas Orun
  const kaeltharPlainsForest =
    (kaelthar.counts.grassland ?? 0) +
    (kaelthar.counts.temperate_forest ?? 0) +
    (kaelthar.counts.dense_forest ?? 0) +
    (kaelthar.counts.tropical_forest ?? 0) +
    (kaelthar.counts.woodland ?? 0);
  assert.ok(
    kaeltharPlainsForest / kaelthar.samples > 0.55,
    'Kaelthar must feature broad prairies, forests, and tropical coast',
  );
  assert.ok((kaelthar.counts.grassland ?? 0) >= 60, `Kaelthar must include broad prairies, got ${kaelthar.counts.grassland ?? 0}`);
  assert.equal(kaelthar.counts.volcanic_barren ?? 0, 0, 'Kaelthar must remain free of volcanic_barren');
  assert.ok(kaelthar.meanTemp > valdris.meanTemp + 0.05, 'Kaelthar should be warmer on average than Valdris');

  const kaeltharLakes = world.getHydrology().lakes.filter((l) => l.continentIndex === 1);
  assert.ok(
    kaeltharLakes.some((l) => l.waterType === 'marsh'),
    'Kaelthar must include delta wetland marshes (Pântanos Velkar)',
  );

  // 3. Orodun Platô: arid desert/savanna plateau with sandstone cliffs & oasis basins (no murky marshes)
  const orodunArid = (orodun.counts.arid_scrub ?? 0) + (orodun.counts.savanna ?? 0);
  assert.ok(
    orodunArid / orodun.samples > 0.65,
    `Orodun must be predominantly arid_scrub/savanna, got ${(orodunArid / orodun.samples).toFixed(2)}`,
  );
  assert.ok(orodun.meanMoisture < valdris.meanMoisture - 0.18, 'Orodun must be significantly drier than Valdris');
  assert.ok(orodun.sandstoneTerraceCount >= 3, 'Orodun must exhibit sandstone plateau strata');

  const orodunLakes = world.getHydrology().lakes.filter((l) => l.continentIndex === 2);
  assert.ok(orodunLakes.length >= 1, 'Orodun must include at least one oasis basin lake');
  assert.ok(
    orodunLakes.every((l) => l.waterType === 'lake' && l.turbidity < 0.2),
    'Orodun oasis lakes must be clear freshwater lakes rather than murky marshes',
  );

  // 4. Ignis Bastion: proportional volcanic cones, dark basalt/ash, restrained crater fissures, cooled Ignara flora
  assert.ok(
    (ignis.counts.volcanic_barren ?? 0) >= 35,
    `Ignis must feature substantial volcanic_barren core/slopes, got ${ignis.counts.volcanic_barren ?? 0}`,
  );
  assert.ok(
    ignis.basaltCount >= 35,
    `Ignis must expose substantial dark basalt surface (mat 8), got ${ignis.basaltCount}`,
  );
  assert.ok(
    ignis.magmaFissureCount / Math.max(1, ignis.samples) < 0.03,
    `Ignis must NOT exhibit giant solid orange magma surfaces (mat 9 share ${ignis.magmaFissureCount}/${ignis.samples})`,
  );
  assert.equal(ignis.counts.alpine_tundra ?? 0, 0, 'Active volcanic Ignis must not accumulate snowy alpine_tundra');
  assert.ok(ignis.maxVolcanic > 0.65, `Ignis must have high volcanic activity peak, got ${ignis.maxVolcanic.toFixed(2)}`);
  assert.ok(ignis.hydrothermalCount >= 1, 'Ignis caldera must expose hydrothermal zones');
  assert.ok(
    (ignis.counts.woodland ?? 0) + (ignis.counts.arid_scrub ?? 0) >= 25,
    'Ignis cooled flanks (Planícies Ignara) must support hardy pioneer woodland/scrub',
  );

  // Verify distributed smaller subaerial volcanic cones across Ignis & strictly localized crater fissures
  const subaerialHotspots = world.tectonics.volcanicHotspots.filter((h) => !h.isSubmarine);
  assert.ok(subaerialHotspots.length >= 3, `Expected >= 3 distributed subaerial Ignis cones, got ${subaerialHotspots.length}`);
  const ignisHotspot = subaerialHotspots[0];
  assert.ok(ignisHotspot.radius <= 155, `Primary Ignis cone must remain proportional (<=155m radius), got ${ignisHotspot.radius}`);

  let craterFissureHits = 0;
  let outerConeFissureHits = 0;
  for (let dz = -140; dz <= 140; dz += 5) {
    for (let dx = -140; dx <= 140; dx += 5) {
      const d = Math.hypot(dx, dz);
      const g = world.sampleAt(ignisHotspot.x + dx, ignisHotspot.z + dz);
      if (g.surfaceMaterial === 9) {
        if (d <= ignisHotspot.calderaRadius) craterFissureHits++;
        else outerConeFissureHits++;
      }
    }
  }
  assert.ok(craterFissureHits >= 1, `Expected subtle localized fissure inside Ignis crater floor, got ${craterFissureHits}`);
  assert.equal(outerConeFissureHits, 0, `Outer volcano flanks must remain basalt/ash without giant orange surface, got ${outerConeFissureHits}`);

  // 5. Skarnhal Fiordes: cold arctic temperature, alpine tundra + boreal taiga, crisp snow & rock contrast, NO tropical flora
  const skarnhalCold = (skarnhal.counts.alpine_tundra ?? 0) + (skarnhal.counts.boreal_taiga ?? 0);
  assert.ok(
    skarnhalCold / skarnhal.samples > 0.72,
    `Skarnhal must be dominated by alpine_tundra & boreal_taiga, got ${(skarnhalCold / skarnhal.samples).toFixed(2)}`,
  );
  assert.ok(skarnhal.meanTemp < 0.24, `Skarnhal mean temp expected < 0.24, got ${skarnhal.meanTemp.toFixed(2)}`);
  assert.ok(
    skarnhal.snowCount / Math.max(1, skarnhal.samples) >= 0.45,
    `Skarnhal must display unmistakable snow coverage (mat 7), got ${skarnhal.snowCount}/${skarnhal.samples}`,
  );
  assert.ok(
    skarnhal.rockCount >= 10,
    `Skarnhal fjords & cliffs must expose contrasting dark granite rock (mat 6), got ${skarnhal.rockCount}`,
  );

  const skarnhalCenter = world.getContinents()[4];
  const skarnChunk = generateChunkVegetationData(
    Math.floor(skarnhalCenter.centerX / 16),
    Math.floor(skarnhalCenter.centerZ / 16),
    world,
  );
  assert.equal(
    skarnChunk.instances.some((inst) => inst.speciesId === 'tropical_emergent' || inst.speciesId === 'coastal_palm'),
    false,
    'Skarnhal must never spawn tropical trees or palms',
  );
});

test('Secondary landmasses (Eryndor, Veyr), archipelagos, ocean palettes, and biome atmospheres reflect distinct regional identities', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  // Eryndor (humid emerald western isle) vs Veyr (cooler eastern boreal/temperate isle)
  const eryndorPt = uvToWorld(0.115, 0.556);
  const veyrPt = uvToWorld(0.884, 0.556);
  const eryndorEco = world.sampleEcosystemAt(eryndorPt.x, eryndorPt.z);
  const veyrEco = world.sampleEcosystemAt(veyrPt.x, veyrPt.z);
  assert.ok(
    eryndorEco.moisture > veyrEco.moisture - 0.05 && eryndorEco.temperature > veyrEco.temperature + 0.08,
    `Eryndor (${eryndorEco.temperature.toFixed(2)}) must be warmer than northern Veyr (${veyrEco.temperature.toFixed(2)})`,
  );

  // Coroa Partida (non-volcanic temperate islands) vs Arquipélago das Cinzas (volcanic cooling gradient)
  const coroaPt = uvToWorld(0.352, 0.456);
  const cinzasPt = uvToWorld(0.715, 0.742);
  const coroaGeo = world.sampleAt(coroaPt.x, coroaPt.z);
  const cinzasGeo = world.sampleAt(cinzasPt.x, cinzasPt.z);
  assert.equal(coroaGeo.volcanicActivity, 0, 'Coroa Partida must remain non-volcanic');
  assert.ok(cinzasGeo.volcanicActivity > 0.12, 'Arquipélago das Cinzas must retain volcanic activity');

  // Regional marine water palettes differ between Arctic Skarnhal, Volcanic Ignis, and Central Seas
  const arcticCoord = uvToWorld(0.765, 0.345); // Bacia Skarn
  const volcanicCoord = uvToWorld(0.755, 0.840); // Ignis coast
  const centralCoord = uvToWorld(0.420, 0.690); // Vast Gulf / Central sea
  const arcticWater = world.sampleWaterAt(arcticCoord.x, arcticCoord.z, 0, SEA_LEVEL - 8);
  const volcanicWater = world.sampleWaterAt(volcanicCoord.x, volcanicCoord.z, 0, SEA_LEVEL - 8);
  const centralShelf = world.sampleWaterAt(centralCoord.x, centralCoord.z, 0, SEA_LEVEL - 6);

  assert.ok(arcticWater.hasWater && volcanicWater.hasWater && centralShelf.hasWater);
  assert.ok(
    arcticWater.shallowColor[2] > volcanicWater.shallowColor[2] + 0.15,
    'Arctic Skarnhal shallow sea must have noticeably bluer/colder tone than volcanic Ignis sea',
  );
  assert.ok(
    centralShelf.shallowColor[1] > volcanicWater.shallowColor[1] + 0.15,
    'Central turquoise shelves must be brighter/greener than dark mineral volcanic coast',
  );

  // Biome atmosphere differs cleanly across cold, arid, and volcanic environments
  const evalAtmo = (ecosystem: EcosystemType, temperature: number, moisture: number) => {
    const out = createAtmosphereFrameOutput();
    return evaluateAtmosphereFrame(
      {
        elapsed: 12,
        timeOfDay: 0.45,
        camX: 0,
        camY: 40,
        camZ: 0,
        focusX: 0,
        focusY: 20,
        focusZ: 0,
        altitudeAboveTerrain: 20,
        terrainElevation: 20,
        ecosystem,
        moisture,
        temperature,
        waterProximity: 0,
        underwater: false,
        submersionDepth: 0,
        waterSample: null,
        confinementScore: 0,
        fpBlend: 0,
        isRangedAim: false,
        isCharacterMode: true,
        effectiveVegetationRadius: 96,
        effectiveChunkRadius: 5,
      },
      ATMOSPHERE_QUALITY_PRESETS.high,
      {
        eclipseStrength: 0,
        tintHex: 0xffffff,
        tintStrength: 0,
      },
      out,
    );
  };
  const coldAtmo = evalAtmo('alpine_tundra', 0.12, 0.55);
  const volcanicAtmo = evalAtmo('volcanic_barren', 0.78, 0.30);
  const aridAtmo = evalAtmo('arid_scrub', 0.80, 0.15);
  assert.ok(coldAtmo.groundMistColor.b > volcanicAtmo.groundMistColor.b, 'Cold mist must be cooler/bluer than volcanic mist');
  assert.ok(
    volcanicAtmo.hemiGroundColor.r - volcanicAtmo.hemiGroundColor.b >
      coldAtmo.hemiGroundColor.r - coldAtmo.hemiGroundColor.b,
    'Volcanic bounce tint must be warmer (red-shifted) than cold bounce tint',
  );
  assert.ok(aridAtmo.horizonColor.r > coldAtmo.horizonColor.r, 'Arid horizon tint must be warmer than cold horizon tint');
  assert.equal(coldAtmo.distanceFogEnabled, false, 'Surface distance fog must remain disabled');

  // Seed determinism check
  const worldSame = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldAlt = new WorldGeographicModel('MYTHFORGE-ENV-ALT-2026');
  assert.deepEqual(
    world.sampleEcosystemAt(1200, 900),
    worldSame.sampleEcosystemAt(1200, 900),
  );
  assert.notDeepEqual(
    world.sampleEcosystemAt(1200, 900),
    worldAlt.sampleEcosystemAt(1200, 900),
  );
});
