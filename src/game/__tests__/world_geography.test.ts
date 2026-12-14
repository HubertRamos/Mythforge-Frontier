import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { FreeWorldCameraController } from '../camera/freeWorldCamera';
import {
  buildSectionMeshGeometry,
  ChunkStreamingManager,
  generateVoxelChunkData,
} from '../world/chunkSystem';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  DEFAULT_WORLD_SEED,
  LandformType,
  SEA_LEVEL,
  SECTION_SIZE,
  VOXEL_STREAM_ALTITUDE_THRESHOLD,
} from '../world/worldConfig';
import {
  CARTOGRAPHIC_FRAME,
  evaluateContinentalMask,
  uvToWorld,
} from '../world/continentGenerator';
import { WorldGeographicModel } from '../world/worldData';

test('World seed determinism: same seed reproduces identical geography, different seed diverges', () => {
  const worldA1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldA2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldB = new WorldGeographicModel('MYTHFORGE-VERDANT-99');

  const contA1 = worldA1.getContinents();
  const contA2 = worldA2.getContinents();
  const contB = worldB.getContinents();

  assert.equal(contA1.length, 5);
  assert.equal(contA2.length, 5);
  assert.equal(contB.length, 5);

  for (let i = 0; i < 5; i++) {
    assert.equal(contA1[i].centerX, contA2[i].centerX);
    assert.equal(contA1[i].centerZ, contA2[i].centerZ);
    assert.equal(contA1[i].baseScale, contA2[i].baseScale);
  }

  let identicalSamples = 0;
  let divergentSamples = 0;
  for (let x = -3200; x <= 3200; x += 400) {
    for (let z = -3200; z <= 3200; z += 400) {
      const s1 = worldA1.sampleAt(x, z);
      const s2 = worldA2.sampleAt(x, z);
      const sB = worldB.sampleAt(x, z);
      assert.equal(s1.elevation, s2.elevation);
      assert.equal(s1.landform, s2.landform);
      assert.equal(s1.surfaceMaterial, s2.surfaceMaterial);
      identicalSamples++;
      if (Math.abs(s1.elevation - sB.elevation) > 2.0) {
        divergentSamples++;
      }
    }
  }

  assert.ok(identicalSamples > 200);
  assert.ok(divergentSamples > 100, `Expected divergent elevations for different seed, got ${divergentSamples}`);
});

test('World macro geography: 5 distinct asymmetric continents, archipelagos, and interconnected oceans', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const continents = world.getContinents();
  const archipelagos = world.getArchipelagos();

  assert.equal(continents.length, 5);
  assert.equal(archipelagos.length, 5);

  // Verify continents have distinct scales and separated centers
  const scales = continents.map((c) => c.baseScale);
  const minScale = Math.min(...scales);
  const maxScale = Math.max(...scales);
  assert.ok(maxScale - minScale > 0.35, `Continents should vary in size (${minScale}..${maxScale})`);

  for (let i = 0; i < continents.length; i++) {
    for (let j = i + 1; j < continents.length; j++) {
      const dist = Math.hypot(
        continents[i].centerX - continents[j].centerX,
        continents[i].centerZ - continents[j].centerZ,
      );
      assert.ok(dist > 900, `Continents ${i} and ${j} centers too close: ${dist}`);
    }

    // Each continent must actually emerge above sea level near its landmark or lobes
    let maxContElev = -Infinity;
    const c = continents[i];
    for (const lobe of c.lobes) {
      const e = world.getElevationAt(lobe.x, lobe.z);
      if (e > maxContElev) maxContElev = e;
    }
    const landmarkElev = world.getElevationAt(c.landmarkPeak.x, c.landmarkPeak.z);
    if (landmarkElev > maxContElev) maxContElev = landmarkElev;
    assert.ok(maxContElev > 20, `Continent ${c.name} should rise well above sea level, got ${maxContElev}`);
  }

  // Verify at least several archipelago islands break above sea level
  let emergentIslands = 0;
  for (const arch of archipelagos) {
    for (const isl of arch.islands) {
      if (world.getElevationAt(isl.x, isl.z) > SEA_LEVEL + 1) {
        emergentIslands++;
      }
    }
  }
  assert.ok(emergentIslands >= 10, `Expected emergent archipelago islands, got ${emergentIslands}`);
});

test('Geological & submarine relief diversity: cordilleras, plateaus, valleys, volcanic regions, shelves, abyss, trenches, ridges', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const observedLandforms = new Set<LandformType>();

  let minElev = Infinity;
  let maxElev = -Infinity;
  let hydrothermalCount = 0;

  // 1. Broad grid scan across world
  for (let x = -3800; x <= 3800; x += 120) {
    for (let z = -3800; z <= 3800; z += 120) {
      const s = world.sampleAt(x, z);
      observedLandforms.add(s.landform);
      if (s.elevation < minElev) minElev = s.elevation;
      if (s.elevation > maxElev) maxElev = s.elevation;
      if (s.isHydrothermal) hydrothermalCount++;
    }
  }

  // 2. Targeted structural probes (trenches, ridges, hotspots, plateaus, valleys, canyons)
  for (const t of world.tectonics.oceanTrenches) {
    for (const p of t.points) {
      const s = world.sampleAt(p.x, p.z);
      observedLandforms.add(s.landform);
      if (s.elevation < minElev) minElev = s.elevation;
    }
  }
  for (const r of world.tectonics.midOceanRidges) {
    for (const p of r.points) {
      const s = world.sampleAt(p.x, p.z);
      observedLandforms.add(s.landform);
      if (s.isHydrothermal) hydrothermalCount++;
    }
  }
  for (const v of world.tectonics.volcanicHotspots) {
    const s = world.sampleAt(v.x + v.calderaRadius * 0.9, v.z);
    observedLandforms.add(s.landform);
    if (s.elevation > maxElev) maxElev = s.elevation;
  }
  for (const c of world.tectonics.continents) {
    const plat = world.sampleAt(c.plateauCenter.x, c.plateauCenter.z);
    observedLandforms.add(plat.landform);
    for (const rv of c.riftValleys) {
      for (const p of rv.points) {
        observedLandforms.add(world.sampleAt(p.x, p.z).landform);
      }
    }
  }
  for (const sc of world.tectonics.submarineCanyons) {
    for (const p of sc.points) {
      observedLandforms.add(world.sampleAt(p.x, p.z).landform);
    }
  }

  assert.ok(maxElev > 120, `Expected high cordillera/volcanic peaks > 120m, got ${maxElev}`);
  assert.ok(minElev < -115, `Expected deep oceanic trenches < -115m, got ${minElev}`);
  assert.ok(hydrothermalCount > 0, 'Expected hydrothermal regions along ridges/vents');

  const requiredLandforms: LandformType[] = [
    'mountain_range',
    'plateau',
    'plains',
    'valley',
    'volcanic_region',
    'continental_shelf',
    'abyssal_plain',
    'ocean_trench',
    'mid_ocean_ridge',
  ];
  for (const lf of requiredLandforms) {
    assert.ok(
      observedLandforms.has(lf),
      `Missing expected landform "${lf}". Observed: ${[...observedLandforms].join(', ')}`,
    );
  }
});

test('Chunk architecture (16x16 horizontal, 16x16x16 vertical), occlusion culling, frustum culling, and edit persistence', () => {
  assert.equal(CHUNK_SIZE_X, 16);
  assert.equal(CHUNK_SIZE_Z, 16);
  assert.equal(SECTION_SIZE, 16);

  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.getContinents()[0];
  const cx = Math.floor(c0.centerX / CHUNK_SIZE_X);
  const cz = Math.floor(c0.centerZ / CHUNK_SIZE_Z);

  const chunk = generateVoxelChunkData(cx, cz, world);
  assert.ok(chunk.sections.size >= 1, 'Expected at least one 16x16x16 section');

  for (const sec of chunk.sections.values()) {
    assert.equal(sec.voxels.length, CHUNK_SIZE_X * SECTION_SIZE * CHUNK_SIZE_Z);
    buildSectionMeshGeometry(chunk, sec, world);
  }

  // Test persistence store across chunk regeneration (unload -> reload)
  const sortedSectionKeys = [...chunk.sections.keys()].sort((a, b) => b - a);
  const topSecY = sortedSectionKeys[0];
  world.modifications.setVoxelEdit(cx, topSecY, cz, 4, 8, 4, 9); // Obsidian marker

  const reloaded = generateVoxelChunkData(cx, cz, world);
  const reloadedSec = reloaded.sections.get(topSecY);
  assert.ok(reloadedSec, 'Edited section must exist after reload');
  const idx = (8 * SECTION_SIZE + 4) * CHUNK_SIZE_X + 4;
  assert.equal(reloadedSec.voxels[idx], 9, 'Persisted voxel modification must survive chunk unload/reload');

  // Test progressive ChunkStreamingManager does NOT load entire world & respects altitude + frustum
  const scene = new THREE.Scene();
  const streamer = new ChunkStreamingManager(world, scene);
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 1, 10000);
  cam.position.set(c0.centerX, 3200, c0.centerZ + 1200);
  cam.lookAt(c0.centerX, 0, c0.centerZ);
  cam.updateMatrixWorld();

  const frustum = new THREE.Frustum();
  const projMat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projMat);

  // High altitude -> zero voxel chunks loaded
  streamer.update(c0.centerX, c0.centerZ, 3200, frustum, false);
  assert.equal(streamer.getVoxelChunksLoadedCount(), 0);

  // Low altitude -> progressive loading (bounded, non-blocking increments)
  cam.position.set(c0.centerX, Math.max(40, world.getElevationAt(c0.centerX, c0.centerZ) + 45), c0.centerZ + 50);
  cam.lookAt(c0.centerX, world.getElevationAt(c0.centerX, c0.centerZ), c0.centerZ - 40);
  cam.updateMatrixWorld();
  projMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projMat);

  streamer.update(c0.centerX, c0.centerZ, VOXEL_STREAM_ALTITUDE_THRESHOLD - 80, frustum, false);
  const afterTick1 = streamer.getVoxelChunksLoadedCount();
  assert.ok(afterTick1 > 0 && afterTick1 <= 6, `Expected progressive load on tick 1, got ${afterTick1}`);

  for (let step = 0; step < 30; step++) {
    streamer.update(c0.centerX, c0.centerZ, VOXEL_STREAM_ALTITUDE_THRESHOLD - 80, frustum, false);
  }
  const settledCount = streamer.getVoxelChunksLoadedCount();
  assert.ok(settledCount > afterTick1 && settledCount <= 121, `Expected bounded neighborhood chunks <= 121, got ${settledCount}`);
  assert.ok(streamer.stats.frustumCulledSections > 0, 'Expected off-frustum sections behind camera to be culled');

  // Return to orbital altitude -> chunks cleanly unload
  streamer.update(c0.centerX, c0.centerZ, 1800, frustum, false);
  assert.equal(streamer.getVoxelChunksLoadedCount(), 0);

  streamer.dispose();
});

test('FreeWorldCameraController: altitude-scaled flight, rotation, progressive zoom, and submarine diving', () => {
  const camCtrl = new FreeWorldCameraController(16 / 9);

  // High altitude translation moves much faster than low altitude translation
  camCtrl.snapToPose({ x: 0, y: 3500, z: 0, yawDeg: 0, pitchDeg: -45 });
  camCtrl.updateFreeFlight(0.25, { forward: 1, right: 0, vertical: 0, boost: false }, 0);
  const highDeltaZ = Math.abs(camCtrl.getPosition().z);

  camCtrl.snapToPose({ x: 0, y: 35, z: 0, yawDeg: 0, pitchDeg: -20 });
  camCtrl.updateFreeFlight(0.25, { forward: 1, right: 0, vertical: 0, boost: false }, 10);
  const lowDeltaZ = Math.abs(camCtrl.getPosition().z);

  assert.ok(highDeltaZ > lowDeltaZ * 5, `High altitude speed (${highDeltaZ}) should greatly exceed low altitude (${lowDeltaZ})`);

  // Rotation & zoom clamping
  camCtrl.rotateByPixels(100, -1000);
  camCtrl.zoomByWheel(-120);
  camCtrl.updateFreeFlight(0.1, { forward: 0, right: 0, vertical: 0, boost: false }, -120);
  assert.ok(camCtrl.getPitchDeg() <= 48 && camCtrl.getPitchDeg() >= -86);

  // Submarine dive below SEA_LEVEL allowed over deep trench
  camCtrl.snapToPose({ x: 0, y: -40, z: 0, yawDeg: 0, pitchDeg: -15 });
  camCtrl.updateFreeFlight(0.2, { forward: 0, right: 0, vertical: -1, boost: false }, -150);
  assert.ok(camCtrl.getPosition().y < SEA_LEVEL - 40, 'Camera should dive smoothly below sea level');
});

test('Stage-1 Cartographic Macro-Geography: ~45/55 ratio, cardinal quadrants, secondary landmasses, named archipelagos, and open straits', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const conts = world.getContinents();

  // 1. Cardinal quadrant checks (NW Valdris, Center-SE Kaelthar, SW Orodun, SE Ignis, NE Skarnhal)
  assert.equal(conts[0].name, 'Valdris Magna');
  assert.ok(conts[0].centerX < 0 && conts[0].centerZ < 0, 'Valdris Magna must sit in NW quadrant');
  assert.equal(conts[1].name, 'Kaelthar Arco');
  assert.ok(conts[1].centerX > 0 && conts[1].centerZ > 0, 'Kaelthar must sit in center-SE');
  assert.equal(conts[2].name, 'Orodun Platô');
  assert.ok(conts[2].centerX < 0 && conts[2].centerZ > 0, 'Orodun must sit in SW quadrant');
  assert.equal(conts[3].name, 'Ignis Bastion');
  assert.ok(conts[3].centerX > 2200 && conts[3].centerZ > 800, 'Ignis must sit in extreme SE');
  assert.equal(conts[4].name, 'Skarnhal Fiordes');
  assert.ok(conts[4].centerX > 0 && conts[4].centerZ < 0, 'Skarnhal must sit in NE quadrant');

  // 2. Secondary landmasses Eryndor & Veyr are independent (continentIndex === -1)
  assert.equal(world.tectonics.secondaryLandmasses.length, 2);
  const eryndor = world.tectonics.secondaryLandmasses[0];
  const veyr = world.tectonics.secondaryLandmasses[1];
  assert.equal(eryndor.name, 'Eryndor');
  assert.equal(veyr.name, 'Veyr');
  const eryMask = evaluateContinentalMask(eryndor.centerX, eryndor.centerZ, world.tectonics);
  const veyrMask = evaluateContinentalMask(veyr.centerX, veyr.centerZ, world.tectonics);
  assert.ok(eryMask.continentalness > 0.25 && eryMask.continentIndex === -1);
  assert.ok(veyrMask.continentalness > 0.25 && veyrMask.continentIndex === -1);

  // 3. Named archipelagos Coroa Partida & Arquipelago das Cinzas
  assert.equal(world.tectonics.archipelagos[0].name, 'Coroa Partida');
  assert.equal(world.tectonics.archipelagos[1].name, 'Arquipélago das Cinzas');

  // 4. ~44% land / ~56% ocean inside 1:1 square cartographic frame
  let frameTotal = 0;
  let frameLand = 0;
  for (let z = CARTOGRAPHIC_FRAME.minZ; z <= CARTOGRAPHIC_FRAME.maxZ; z += 64) {
    for (let x = CARTOGRAPHIC_FRAME.minX; x <= CARTOGRAPHIC_FRAME.maxX; x += 64) {
      frameTotal++;
      if (evaluateContinentalMask(x, z, world.tectonics).continentalness > 0) {
        frameLand++;
      }
    }
  }
  const landPct = (frameLand / frameTotal) * 100;
  assert.ok(landPct >= 38 && landPct <= 50, `Expected ~44% land in 1:1 cartographic frame, got ${landPct.toFixed(2)}%`);

  // 5. Key straits, enclosed seas, and gulfs remain open sea (< 0)
  const openWaterChecks = [
    uvToWorld(0.125, 0.482), // Valdris-Eryndor northern strait
    uvToWorld(0.125, 0.618), // Eryndor-Orodun southern strait
    uvToWorld(0.338, 0.616), // Orodun-Kaelthar western strait
    uvToWorld(0.720, 0.388), // Skarnhal-Kaelthar Fiordes Veyskar channel
    uvToWorld(0.808, 0.555), // Kaelthar-Veyr eastern channel
    uvToWorld(0.435, 0.720), // Vast Gulf
    uvToWorld(0.272, 0.236), // Mar de Valdris enclosed inland sea
    uvToWorld(0.765, 0.345), // Bacia Skarn
  ];
  for (const pt of openWaterChecks) {
    assert.ok(
      evaluateContinentalMask(pt.x, pt.z, world.tectonics).continentalness < 0,
      `Expected open water at (${pt.x.toFixed(0)}, ${pt.z.toFixed(0)})`,
    );
  }
});
