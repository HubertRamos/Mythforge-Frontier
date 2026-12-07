import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMovementState,
  setMoveDirection,
  stepMovement,
  stepWaterOxygenAndPressure,
  tryStartJump,
  WaterSamplerFn,
} from '../movement/movementSystem';
import { createVegetationModelLibrary } from '../rendering/vegetationModels';
import { WaterVolumeSample } from '../world/hydrologyGenerator';
import {
  AQUATIC_SPECIES,
  VEGETATION_CATALOG,
} from '../world/vegetationCatalog';
import { generateChunkVegetationData } from '../world/vegetationPlacement';
import { DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

function makeWaterSample(overrides: Partial<WaterVolumeSample>): WaterVolumeSample {
  return {
    hasWater: true,
    waterType: 'lake',
    surfaceY: 12,
    baseSurfaceY: 12,
    bedY: 2,
    depth: 10,
    salinity: 0,
    turbidity: 0.25,
    clarity: 0.75,
    currentX: 0,
    currentY: 0,
    currentZ: 0,
    currentSpeed: 0,
    turbulence: 0.1,
    tideOffset: 0,
    isWaterfall: false,
    waterfallDropHeight: 0,
    shoreDistance: 6,
    shallowColor: [0.16, 0.52, 0.58],
    deepColor: [0.05, 0.22, 0.34],
    fogColor: [0.06, 0.26, 0.38],
    ...overrides,
  };
}

test('Hydrology generator creates rivers, lakes, marshes, and waterfalls with downhill flow and carved beds', () => {
  for (const seed of [DEFAULT_WORLD_SEED, 'AQUA-FRONTIER-77', 'FJORD-CASCADE-19']) {
    const world = new WorldGeographicModel(seed);
    const hydro = world.getHydrology();

    assert.ok(hydro.rivers.length >= 6, `Expected >=6 rivers for ${seed}, got ${hydro.rivers.length}`);
    assert.ok(hydro.lakes.length >= 3, `Expected >=3 lakes for ${seed}, got ${hydro.lakes.length}`);
    assert.ok(
      hydro.waterfalls.length >= (seed === DEFAULT_WORLD_SEED ? 2 : 1),
      `Expected waterfalls for ${seed}, got ${hydro.waterfalls.length}`,
    );

    // Verify monotonic downhill river surface slope and carved beds below surface
    for (const river of hydro.rivers) {
      assert.ok(river.segments.length >= 3, `River ${river.id} must have multi-segment path`);
      for (let i = 0; i < river.segments.length; i++) {
        const seg = river.segments[i];
        assert.ok(
          seg.surfaceY1 <= seg.surfaceY0 + 0.01,
          `River ${river.id} segment ${i} must slope downhill (${seg.surfaceY0} -> ${seg.surfaceY1})`,
        );
        const midX = (seg.x0 + seg.x1) * 0.5;
        const midZ = (seg.z0 + seg.z1) * 0.5;
        const geo = world.sampleAt(midX, midZ);
        const water = world.sampleWaterAt(midX, midZ, 0);
        assert.equal(water.hasWater, true, `River ${river.id} midpoint must have water`);
        assert.ok(
          geo.elevation <= water.baseSurfaceY - 0.15,
          `River ${river.id} bed (${geo.elevation.toFixed(2)}) must be carved below surface (${water.baseSurfaceY.toFixed(2)})`,
        );
      }
    }

    // Verify lakes have water at center and carved bed deeper than surface
    for (const lake of hydro.lakes) {
      const geo = world.sampleAt(lake.centerX, lake.centerZ);
      const water = world.sampleWaterAt(lake.centerX, lake.centerZ, 0);
      assert.equal(water.hasWater, true, `Lake ${lake.id} center must contain water`);
      assert.ok(
        water.waterType === 'lake' || water.waterType === 'marsh',
        `Lake ${lake.id} should resolve to lake or marsh, got ${water.waterType}`,
      );
      assert.ok(
        geo.elevation <= lake.surfaceY - 0.4,
        `Lake ${lake.id} bed (${geo.elevation.toFixed(2)}) must sit below surface (${lake.surfaceY.toFixed(2)})`,
      );
    }

    // Verify waterfalls drop cleanly to lower plunge pools
    for (const wf of hydro.waterfalls) {
      assert.ok(wf.dropHeight >= 3.0, `Waterfall ${wf.id} must have real vertical drop`);
      assert.ok(wf.topY > wf.bottomY + 2.5, `Waterfall ${wf.id} topY must exceed bottomY`);
      const plungeWater = world.sampleWaterAt(wf.bottomX, wf.bottomZ, 0);
      assert.equal(plungeWater.hasWater, true, `Waterfall ${wf.id} plunge pool must have water`);
    }
  }
});

test('Ocean and coastal sea water volumes track depth, salinity, and dynamic wave/tide elevation', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  // Far open ocean corner
  const ocean0 = world.sampleWaterAt(-3800, -3800, 0);
  const oceanLater = world.sampleWaterAt(-3800, -3800, 3.2);
  assert.equal(ocean0.hasWater, true);
  assert.equal(ocean0.waterType, 'ocean');
  assert.ok(ocean0.salinity >= 0.9, 'Open ocean must have high marine salinity');
  assert.ok(ocean0.depth >= 10, 'Open ocean must have deep bathymetry');
  assert.notEqual(
    ocean0.surfaceY.toFixed(4),
    oceanLater.surfaceY.toFixed(4),
    'Ocean wave/tidal surface elevation must animate over time',
  );

  // Dry character spawn must remain strictly out of water
  const spawn = world.findCharacterSpawnPoint();
  const spawnWater = world.sampleWaterAt(spawn.x, spawn.z, 0);
  assert.equal(spawnWater.hasWater, false, 'Character spawn point must stay on dry land');
});

test('Aquatic vegetation catalog and 3D organic models cover all 10 species without voxel blocks', () => {
  assert.equal(AQUATIC_SPECIES.length, 10, 'Expected 10 distinct aquatic flora species');
  const zones = new Set(AQUATIC_SPECIES.map((s) => s.aquaticProfile?.zone));
  assert.equal(zones.has('submerged'), true);
  assert.equal(zones.has('floating'), true);
  assert.equal(zones.has('emergent'), true);

  // Freshwater species reject open marine salinity
  assert.ok((VEGETATION_CATALOG.freshwater_macrophyte.aquaticProfile?.maxSalinity ?? 1) < 0.5);
  assert.ok((VEGETATION_CATALOG.water_lily.aquaticProfile?.maxSalinity ?? 1) < 0.3);
  assert.ok((VEGETATION_CATALOG.lotus_blossom.aquaticProfile?.maxSalinity ?? 1) < 0.3);
  // Kelp & seagrass require marine/brackish salinity
  assert.ok((VEGETATION_CATALOG.kelp_giant.aquaticProfile?.minSalinity ?? 0) >= 0.45);
  assert.ok((VEGETATION_CATALOG.seagrass_meadow.aquaticProfile?.minSalinity ?? 0) >= 0.35);

  const lib = createVegetationModelLibrary(1);
  assert.equal(lib.aquaticSubmergedMaterial.type, 'MeshStandardMaterial');
  assert.equal(lib.aquaticFloatingMaterial.type, 'MeshStandardMaterial');

  for (const sp of AQUATIC_SPECIES) {
    const set = lib.species[sp.id];
    assert.ok(set, `Missing aquatic 3D model set for ${sp.id}`);
    assert.ok(set.lod0Bark || set.lod0Foliage, `Aquatic species ${sp.id} must have LOD0 geometry`);
    if (set.lod0Foliage) {
      const vertCount = set.lod0Foliage.getAttribute('position').count;
      assert.ok(vertCount > 12, `${sp.id} foliage must be rich organic mesh (got ${vertCount})`);
      assert.notEqual(vertCount, 24, `${sp.id} foliage must NOT be a voxel cube`);
    }
    if (set.lod0Bark) {
      const barkCount = set.lod0Bark.getAttribute('position').count;
      assert.ok(barkCount > 12, `${sp.id} stem/root must be organic mesh (got ${barkCount})`);
      assert.notEqual(barkCount, 24, `${sp.id} stem/root must NOT be a voxel cube`);
    }
  }
  lib.dispose();
});

test('Aquatic placement obeys salinity, light depth cutoff, submerged clearance, and suppresses dry land flora on riverbeds', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const hydro = world.getHydrology();

  let aquaticTotal = 0;
  const sampledChunks = new Set<string>();

  // Sample chunks around lakes & rivers & coast
  for (const lake of hydro.lakes.slice(0, 4)) {
    const cx = Math.floor(lake.centerX / 16);
    const cz = Math.floor(lake.centerZ / 16);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        sampledChunks.add(`${cx + dx},${cz + dz}`);
      }
    }
  }
  for (const river of hydro.rivers.slice(0, 4)) {
    for (const seg of river.segments.slice(0, 4)) {
      const cx = Math.floor(seg.x0 / 16);
      const cz = Math.floor(seg.z0 / 16);
      sampledChunks.add(`${cx},${cz}`);
    }
  }
  // Coastal shelf chunks around first continent
  const c0 = world.getContinents()[0];
  const coastCx = Math.floor((c0.centerX + 520) / 16);
  const coastCz = Math.floor(c0.centerZ / 16);
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      sampledChunks.add(`${coastCx + dx},${coastCz + dz}`);
    }
  }

  for (const key of sampledChunks) {
    const [cxStr, czStr] = key.split(',');
    const cx = Number(cxStr);
    const cz = Number(czStr);
    const chunkA = generateChunkVegetationData(cx, cz, world);
    const chunkB = generateChunkVegetationData(cx, cz, world);
    assert.equal(chunkA.instances.length, chunkB.instances.length, 'Chunk flora generation must be deterministic');

    for (const inst of chunkA.instances) {
      const w = world.sampleWaterAt(inst.x, inst.z, 0);
      if (inst.category === 'aquatic') {
        aquaticTotal++;
        const sp = VEGETATION_CATALOG[inst.speciesId];
        const profile = sp.aquaticProfile!;
        assert.equal(w.hasWater, true, `Aquatic plant ${inst.speciesId} placed outside water`);
        assert.ok(
          w.salinity >= profile.minSalinity - 0.01 && w.salinity <= profile.maxSalinity + 0.01,
          `${inst.speciesId} violated salinity range (${w.salinity.toFixed(2)})`,
        );
        assert.ok(w.depth <= 42, `Photosynthetic aquatic flora ${inst.speciesId} must stay above abyssal cutoff`);
        if (profile.zone === 'submerged') {
          const tipY = Math.max(inst.y, inst.smoothY) + sp.baseHeight * inst.scale;
          assert.ok(
            tipY <= w.baseSurfaceY - 0.12,
            `Submerged ${inst.speciesId} tip (${tipY.toFixed(2)}) must not breach water surface (${w.baseSurfaceY.toFixed(2)})`,
          );
        }
      } else {
        // Terrestrial trees/grass/props must never spawn inside deep carved lakes/rivers
        if (w.hasWater) {
          assert.ok(
            w.depth <= 0.25,
            `Dry-land flora ${inst.speciesId} spawned inside deep water (depth ${w.depth.toFixed(2)}, type ${w.waterType})`,
          );
        }
      }
    }
  }

  assert.ok(aquaticTotal >= 15, `Expected healthy aquatic vegetation density across water zones (got ${aquaticTotal})`);
});

test('Character water physics handles wading, buoyant swimming, 3D diving, directional currents, and surface leap', () => {
  const bounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200, radius: 200 };
  const zones: never[] = [];
  // Ground bed at y = 2, water surface at y = 12 (depth = 10m), with +X river current 3.0 m/s
  const waterSampler: WaterSamplerFn = (x, _z) => {
    if (x >= -10) {
      return makeWaterSample({
        waterType: 'river',
        surfaceY: 12,
        baseSurfaceY: 12,
        bedY: 2,
        depth: 10,
        currentX: 3.0,
        currentZ: 0,
        currentSpeed: 3.0,
      });
    }
    return makeWaterSample({ hasWater: false, waterType: 'none', depth: 0 });
  };

  const groundHeightAt = (x: number) => (x < -12 ? 12 : 2);
  const st = createMovementState({ x: -14, z: 0 }, 0, 0.35, zones);
  st.y = 12;
  st.groundY = 12;

  // Move into deep water
  setMoveDirection(st, 1, 0);
  for (let i = 0; i < 90; i++) {
    stepMovement(st, 1 / 60, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, groundHeightAt, undefined, waterSampler);
  }
  assert.equal(st.water.inWater, true);
  assert.equal(st.water.isSwimming, true);
  assert.ok(Math.abs(st.y - (12 - 1.24)) < 0.75, `Buoyant swimmer should float near surface (y=${st.y.toFixed(2)})`);

  // River current must push swimmer downstream even without input
  setMoveDirection(st, 0, 0);
  const startDriftX = st.x;
  for (let i = 0; i < 60; i++) {
    stepMovement(st, 1 / 60, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, groundHeightAt, undefined, waterSampler);
  }
  assert.ok(st.x > startDriftX + 0.5, 'River current must drift stationary swimmer downstream');

  // Dive straight down with verticalInput = -1
  st.water.verticalInput = -1;
  for (let i = 0; i < 90; i++) {
    stepMovement(st, 1 / 60, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, groundHeightAt, undefined, waterSampler);
  }
  assert.equal(st.water.isUnderwater, true, 'Diving swimmer must submerge underwater');
  assert.ok(st.y < 10.2, `Swimmer should descend during dive (y=${st.y.toFixed(2)})`);

  // Ascend back to surface with verticalInput = +1
  st.water.verticalInput = 1;
  for (let i = 0; i < 120; i++) {
    stepMovement(st, 1 / 60, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, groundHeightAt, undefined, waterSampler);
  }
  assert.equal(st.water.isUnderwater, false, 'Ascending swimmer must breach back to breathing surface');

  // Surface leap works when swimming near surface
  st.water.verticalInput = 0;
  const leaped = tryStartJump(st);
  assert.equal(leaped, true);
  assert.ok(st.vy > 5, 'Surface leap must impart upward velocity');
});

test('Oxygen drains underwater, recovers at surface, and abyssal depth triggers pressure hazard & periodic HP loss', () => {
  const bounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200, radius: 200 };
  const zones: never[] = [];
  // Deep ocean trench: surface at 0, bed at -60
  const deepOceanSampler: WaterSamplerFn = () =>
    makeWaterSample({
      waterType: 'ocean',
      surfaceY: 0,
      baseSurfaceY: 0,
      bedY: -60,
      depth: 60,
      salinity: 1,
      turbidity: 0.18,
    });
  const st = createMovementState({ x: 0, z: 0 }, 0, 0.35, zones);
  st.y = -1.24;
  st.groundY = -60;
  st.isGrounded = false;
  const bedAt = () => -60;

  // Dive down below maxSafeDepth (38m)
  st.water.verticalInput = -1;
  st.water.swimBoostHeld = true;
  let totalDamage = 0;
  let sawPressure = false;

  for (let i = 0; i < 1600; i++) {
    stepMovement(st, 1 / 30, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, bedAt, undefined, deepOceanSampler);
    const dmg = stepWaterOxygenAndPressure(st.water, 1 / 30);
    totalDamage += dmg.damageAmount;
    if (st.water.pressureHazard) sawPressure = true;
  }

  assert.equal(st.water.isUnderwater, true);
  assert.equal(sawPressure, true, 'Diving past 38m must trigger abyssal pressure hazard');
  assert.ok(st.water.oxygen < 20, `Underwater diving should deplete oxygen (oxygen=${st.water.oxygen.toFixed(1)})`);
  assert.ok(totalDamage > 0, 'Depleted oxygen / abyssal pressure must deal periodic damage');

  // Return to surface & verify brisk oxygen recovery
  st.y = -1.24;
  st.water.verticalInput = 0;
  st.water.swimBoostHeld = false;
  for (let i = 0; i < 180; i++) {
    stepMovement(st, 1 / 30, 1.0, true, false, [], bounds, zones, undefined, undefined, undefined, bedAt, undefined, deepOceanSampler);
    stepWaterOxygenAndPressure(st.water, 1 / 30);
  }
  assert.equal(st.water.isUnderwater, false);
  assert.equal(st.water.pressureHazard, false);
  assert.ok(st.water.oxygen > 95, `Oxygen must recover briskly at surface (got ${st.water.oxygen.toFixed(1)})`);
});

test('Test Arena ground movement without waterSampler remains 100% untouched', () => {
  const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50, radius: 50 };
  const zones: never[] = [];
  const st = createMovementState({ x: 0, z: 0 }, 0, 0.35, zones);
  setMoveDirection(st, 0, 1);
  for (let i = 0; i < 30; i++) {
    stepMovement(st, 1 / 60, 1.0, true, false, [], bounds, zones);
  }
  assert.equal(st.water.inWater, false);
  assert.equal(st.water.isSwimming, false);
  assert.equal(st.isGrounded, true);
  assert.ok(st.z > 1.5);
});
