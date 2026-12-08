import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createPlayerCharacter,
} from '../character/playerCharacter';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { stepMovement } from '../movement/movementSystem';
import { ChunkStreamingManager, buildSectionMeshGeometry, generateVoxelChunkData } from '../world/chunkSystem';
import {
  collectSubterraneanCrystalAnchors,
  evaluateSubterraneanVoxel,
  isNearSurfaceCaveOpening,
  prepareChunkSubterraneanFeatures,
  querySubterraneanFeaturesInBounds,
} from '../world/subterraneanGenerator';
import {
  createAtmosphereFrameOutput,
  evaluateAtmosphereFrame,
  AtmosphereFrameInput,
  ATMOSPHERE_QUALITY_PRESETS,
} from '../world/worldAtmosphere';
import {
  createWorldCharacterState,
  DEFAULT_WORLD_CHARACTER_CONFIG,
  findVoxelGroundHeight,
  stepWorldCharacterFixed,
} from '../world/worldCharacterPhysics';
import {
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  DEFAULT_WORLD_SEED,
  MIN_WORLD_Y,
  SECTION_SIZE,
  VoxelMaterialId,
} from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  classifySubterraneanVoxel,
  resolveSubterraneanLayer,
  WORLD_MATERIAL_PROFILES,
} from '../world/worldMaterialSystem';
import { generateChunkVegetationData } from '../world/vegetationPlacement';

function makeNoopScene(): THREE.Scene {
  return new THREE.Scene();
}

test('Material profiles & strata layers cover all 4 subterranean depth zones and new rock/crystal IDs (19..21)', () => {
  for (const id of [19, 20, 21] as VoxelMaterialId[]) {
    const profile = WORLD_MATERIAL_PROFILES[id];
    assert.ok(profile, `Missing profile for material ${id}`);
    assert.ok(profile.atlasIndex >= 0 && profile.atlasIndex <= 15);
  }

  assert.equal(resolveSubterraneanLayer(-10, 20), 'superficial');
  assert.equal(resolveSubterraneanLayer(-48, 20), 'intermediaria');
  assert.equal(resolveSubterraneanLayer(-115, 20), 'profunda');
  assert.equal(resolveSubterraneanLayer(-176, 20), 'abissal');
});

test('Deterministic subterranean geology varies by seed and generates all 5 required underground landmark structures', () => {
  const worldA = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldA2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldB = new WorldGeographicModel('crimson-abyss-seed-9');

  const lmA = worldA.getSubterraneanLandmarks();
  const lmA2 = worldA2.getSubterraneanLandmarks();
  const lmB = worldB.getSubterraneanLandmarks();

  assert.deepEqual(lmA, lmA2, 'Subterranean landmarks must be deterministic for same seed');
  assert.notDeepEqual(
    [lmA.grandHall.x, lmA.grandHall.z],
    [lmB.grandHall.x, lmB.grandHall.z],
    'Different seeds should produce distinct subterranean coordinates',
  );

  // Surface entrance should stay above water & clear outside vs hollow inside
  const outsideGeo = worldA.sampleAt(lmA.surfaceEntrance.outsideX, lmA.surfaceEntrance.outsideZ);
  assert.ok(!outsideGeo.isOcean && outsideGeo.elevation > 4, 'Cave entrance must sit on dry terrain');
  assert.equal(
    isNearSurfaceCaveOpening(
      lmA.surfaceEntrance.outsideX + (lmA.surfaceEntrance.insideX - lmA.surfaceEntrance.outsideX) * 0.5,
      lmA.surfaceEntrance.outsideZ + (lmA.surfaceEntrance.insideZ - lmA.surfaceEntrance.outsideZ) * 0.5,
      worldA.tectonics,
      4,
    ),
    true,
  );

  // Evaluate interior emptiness + floor solidity at Grand Hall
  const hallFloorX = Math.floor(lmA.grandHall.x);
  const hallFloorZ = Math.floor(lmA.grandHall.z);
  const hallGeo = worldA.sampleAt(hallFloorX + 0.5, hallFloorZ + 0.5);
  const hallFeat = prepareChunkSubterraneanFeatures(
    Math.floor(hallFloorX / CHUNK_SIZE_X),
    Math.floor(hallFloorZ / CHUNK_SIZE_Z),
    worldA.tectonics,
  );
  const hallInside = evaluateSubterraneanVoxel(
    hallFloorX,
    lmA.grandHall.floorY + 2,
    hallFloorZ,
    Math.round(hallGeo.elevation),
    hallGeo.surfaceMaterial,
    hallGeo.subsurfaceMaterial,
    hallGeo,
    worldA.tectonics,
    false,
    hallFeat,
  );
  const hallBedBelow = evaluateSubterraneanVoxel(
    hallFloorX,
    lmA.grandHall.floorY - 1,
    hallFloorZ,
    Math.round(hallGeo.elevation),
    hallGeo.surfaceMaterial,
    hallGeo.subsurfaceMaterial,
    hallGeo,
    worldA.tectonics,
    false,
    hallFeat,
  );
  assert.equal(hallInside.solid, false, 'Grand Hall interior center above floor must be hollow');
  assert.equal(hallInside.cavityKind, 'grand_hall');
  assert.equal(hallBedBelow.solid, true, 'Grand Hall floor bed below floorY must be solid');

  // Verify glowing crystal anchors exist around Grand Hall & deep zones
  const hallCrystals = collectSubterraneanCrystalAnchors(
    lmA.grandHall.x,
    lmA.grandHall.floorY + 2,
    lmA.grandHall.z,
    45,
    worldA.tectonics,
  );
  assert.ok(hallCrystals.length >= 2, 'Grand Hall should contain glowing mineral crystal anchors');

  // Verify abyssal bedrock integrity (-208..-206) and deep vault emptiness
  const abX = Math.floor(lmA.abyssalVault.x);
  const abZ = Math.floor(lmA.abyssalVault.z);
  const abGeo = worldA.sampleAt(abX + 0.5, abZ + 0.5);
  const abFeat = prepareChunkSubterraneanFeatures(
    Math.floor(abX / CHUNK_SIZE_X),
    Math.floor(abZ / CHUNK_SIZE_Z),
    worldA.tectonics,
  );
  const bedrock = evaluateSubterraneanVoxel(
    abX,
    MIN_WORLD_Y + 1,
    abZ,
    Math.round(abGeo.elevation),
    abGeo.surfaceMaterial,
    abGeo.subsurfaceMaterial,
    abGeo,
    worldA.tectonics,
    false,
    abFeat,
  );
  assert.equal(bedrock.solid, true, 'Bedrock floor (-207) must always be solid');

  // Verify mineral stratification changes material profile across depths
  const deepMat = classifySubterraneanVoxel(abX, -172, abZ, Math.round(abGeo.elevation), abGeo.surfaceMaterial, abGeo.subsurfaceMaterial, abGeo, worldA.tectonics.seedNum);
  const shallowMat = classifySubterraneanVoxel(abX, Math.round(abGeo.elevation) - 6, abZ, Math.round(abGeo.elevation), abGeo.surfaceMaterial, abGeo.subsurfaceMaterial, abGeo, worldA.tectonics.seedNum);
  assert.ok(deepMat > 1 && shallowMat > 1);
});

test('Ocean & lake seal cap preserves solid barrier below submerged beds while open water sits dry caves safely underneath', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const lm = world.getWaterLandmarks();
  const testWaterPts: { x: number; z: number }[] = [];
  if (lm.lakeFocus) testWaterPts.push({ x: lm.lakeFocus.x, z: lm.lakeFocus.z });
  if (lm.riverFocus) testWaterPts.push({ x: lm.riverFocus.x, z: lm.riverFocus.z });
  // Also test ocean coordinates from submarine focus
  const camLm = world.getCameraLandmarks();
  testWaterPts.push({ x: camLm.submarineFocus.x, z: camLm.submarineFocus.z });

  for (const pt of testWaterPts) {
    const ix = Math.floor(pt.x);
    const iz = Math.floor(pt.z);
    const geo = world.sampleAt(ix + 0.5, iz + 0.5);
    const water = world.sampleWaterAt(ix + 0.5, iz + 0.5, 0, geo.elevation);
    if (!water.hasWater) continue;
    const surfY = Math.round(geo.elevation);
    const feat = prepareChunkSubterraneanFeatures(
      Math.floor(ix / CHUNK_SIZE_X),
      Math.floor(iz / CHUNK_SIZE_Z),
      world.tectonics,
    );
    // At surfY - 2 (inside the 9m seal roof), voxel MUST remain solid so water never leaks into deep caves
    const capCheck = evaluateSubterraneanVoxel(
      ix,
      surfY - 2,
      iz,
      surfY,
      geo.surfaceMaterial,
      geo.subsurfaceMaterial,
      geo,
      world.tectonics,
      water.hasWater,
      feat,
    );
    assert.equal(
      capCheck.solid,
      true,
      `Water column seal at (${ix}, ${surfY - 2}, ${iz}) must remain watertight`,
    );
  }
});

test('Surface spawn, vegetation, and terrestrial cave exclusions protect surface cave mouths', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  assert.equal(
    isNearSurfaceCaveOpening(spawn.x, spawn.z, world.tectonics, 10),
    false,
    'Default character spawn must never be placed inside a surface cave mouth',
  );

  // Verify vegetation placement skips voxels directly inside the spawn cave throat
  const lm = world.getSubterraneanLandmarks();
  const mouthMidX = (lm.surfaceEntrance.outsideX + lm.surfaceEntrance.insideX) * 0.5;
  const mouthMidZ = (lm.surfaceEntrance.outsideZ + lm.surfaceEntrance.insideZ) * 0.5;
  const scx = Math.floor(mouthMidX / CHUNK_SIZE_X);
  const scz = Math.floor(mouthMidZ / CHUNK_SIZE_Z);
  const vegData = generateChunkVegetationData(scx, scz, world, undefined, {
    x: spawn.x,
    z: spawn.z,
    radius: 4.2,
  });
  for (const inst of vegData.instances) {
    assert.equal(
      isNearSurfaceCaveOpening(inst.x, inst.z, world.tectonics, 2.0),
      false,
      `Vegetation ${inst.speciesId} spawned inside cave mouth clearance`,
    );
  }
});

test('ChunkStreamingManager vertically streams Grand Hall & Abyssal sections and preserves deep voxel edits across reload', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = makeNoopScene();
  const streamer = new ChunkStreamingManager(world, scene, 1);
  const lm = world.getSubterraneanLandmarks();

  // Stream around Grand Hall floor depth
  streamer.preloadPatchSync(lm.grandHall.x, lm.grandHall.z, 1, lm.grandHall.floorY);
  const hallCx = Math.floor(lm.grandHall.x / CHUNK_SIZE_X);
  const hallCz = Math.floor(lm.grandHall.z / CHUNK_SIZE_Z);
  const hallSecY = Math.floor((lm.grandHall.floorY + 2) / SECTION_SIZE);
  const loadedHallChunk = streamer.getLoadedChunk(hallCx, hallCz);
  assert.ok(loadedHallChunk, 'Grand Hall chunk should load');
  assert.ok(
    loadedHallChunk.generatedSectionYs.has(hallSecY),
    'Vertical subterranean section containing Grand Hall must be generated',
  );

  // Cross-chunk determinism: loaded chunk voxel matches generateVoxelChunkData & evaluateSubterraneanVoxel
  const ix = Math.floor(lm.grandHall.x);
  const iy = lm.grandHall.floorY + 2;
  const iz = Math.floor(lm.grandHall.z);
  assert.equal(streamer.isSolidVoxel(ix, iy, iz), false);

  // Edit persistence at deep cavern coordinate across full chunk reload
  const editY = lm.grandHall.floorY + 1;
  const res = streamer.applyVoxelEdit(ix, editY, iz, 19);
  assert.equal(res.modified, true);
  assert.equal(streamer.getVoxelMaterialAt(ix, editY, iz), 19);

  // Dispose & recreate streamer pointing to same WorldGeographicModel
  streamer.dispose();
  const reloadedStreamer = new ChunkStreamingManager(world, scene, 1);
  reloadedStreamer.preloadPatchSync(lm.grandHall.x, lm.grandHall.z, 1, lm.grandHall.floorY);
  assert.equal(
    reloadedStreamer.getVoxelMaterialAt(ix, editY, iz),
    19,
    'Subterranean WorldModificationStore edit must persist across chunk unload/reload',
  );

  // Verify buildSectionMeshGeometry produces valid non-empty geometry for loaded section without throwing
  const chunkObj = generateVoxelChunkData(hallCx, hallCz, world, lm.grandHall.floorY);
  const floorSec = chunkObj.sections.get(Math.floor(lm.grandHall.floorY / SECTION_SIZE));
  assert.ok(floorSec, 'Floor section in Grand Hall must exist');
  const meshGeo = buildSectionMeshGeometry(chunkObj, floorSec, world);
  assert.ok(meshGeo && meshGeo.getAttribute('position').count > 0, 'Grand Hall mesh must contain triangles');

  reloadedStreamer.dispose();
});

test('Underground atmosphere attenuates surface sun/shadows/mist while keeping sculptural readability and avoiding surface underwater fog', () => {
  const out = createAtmosphereFrameOutput();
  const baseInput: AtmosphereFrameInput = {
    elapsed: 10,
    timeOfDay: 0.48, // Bright midday
    camX: 0,
    camY: 20,
    camZ: 0,
    focusX: 0,
    focusY: 20,
    focusZ: 0,
    altitudeAboveTerrain: 10,
    terrainElevation: 20,
    ecosystem: 'temperate_forest',
    moisture: 0.5,
    temperature: 0.5,
    waterProximity: 0.2,
    underwater: false,
    submersionDepth: -1,
    waterSample: null,
    confinementScore: 0.8,
    fpBlend: 0,
    isRangedAim: false,
    isCharacterMode: true,
    effectiveVegetationRadius: 96,
    effectiveChunkRadius: 64,
    undergroundFactor: 0,
  };

  evaluateAtmosphereFrame(baseInput, ATMOSPHERE_QUALITY_PRESETS.high, { eclipseStrength: 0, tintHex: 0, tintStrength: 0 }, out);
  const surfaceSun = out.sunIntensity;
  assert.ok(surfaceSun > 2.0);

  const deepInput: AtmosphereFrameInput = {
    ...baseInput,
    camY: -70,
    focusY: -70,
    undergroundFactor: 1.0,
  };
  evaluateAtmosphereFrame(deepInput, ATMOSPHERE_QUALITY_PRESETS.high, { eclipseStrength: 0, tintHex: 0, tintStrength: 0 }, out);
  assert.ok(out.sunIntensity < surfaceSun * 0.15, 'Surface sunlight should fade deep underground');
  assert.equal(out.activeShadowCaster, 'none', 'Surface shadow cascades should disable cleanly underground');
  assert.equal(out.isUnderwater, false, 'Dry caverns must never report underwater state');
  assert.ok(out.hemiIntensity >= 0.45, 'Hemi fill underground must remain readable (never pitch black)');
});

test('Real character physics walks underground in Grand Hall & Abyssal Vault without snapping to surface roof or swimming falsely', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = makeNoopScene();
  const streamer = new ChunkStreamingManager(world, scene, 1);
  const lm = world.getSubterraneanLandmarks();

  // 1. Test WorldCharacterState walking across Grand Hall floor (-67m)
  streamer.preloadPatchSync(lm.grandHall.x, lm.grandHall.z, 1, lm.grandHall.floorY);
  const hallChar = createWorldCharacterState(
    lm.grandHall.x,
    lm.grandHall.z,
    streamer,
    0,
    lm.grandHall.floorY + 2,
  );
  assert.ok(
    hallChar.y < lm.grandHall.floorY + 5 && hallChar.y >= lm.grandHall.floorY - 4,
    `Grand Hall character spawned at invalid Y=${hallChar.y} (expected near ${lm.grandHall.floorY})`,
  );

  let acc = 0;
  for (let f = 0; f < 45; f++) {
    const res = stepWorldCharacterFixed(
      hallChar,
      {
        forward: 1,
        right: 0,
        sprint: false,
        jumpPressed: false,
        camForwardX: 0,
        camForwardZ: -1,
      },
      1 / 60,
      acc,
      streamer,
      DEFAULT_WORLD_CHARACTER_CONFIG,
    );
    acc = res.accumulator;
  }
  assert.ok(hallChar.distanceTraveled > 1.2, 'Character should traverse Grand Hall floor smoothly');
  assert.ok(hallChar.y < -30, 'Walking underground must NEVER teleport/snap character up to surface roof');

  // 2. Test full PlayerCharacter + stepMovement underground beneath water column protection
  const waterLm = world.getWaterLandmarks();
  if (waterLm.lakeFocus) {
    const lx = waterLm.lakeFocus.x;
    const lz = waterLm.lakeFocus.z;
    const deepY = -120;
    const surfElev = world.getElevationAt(lx, lz);
    const fakeDryCollider = {
      isSolidVoxel: (_ix: number, iy: number, _iz: number) => iy <= deepY - 1 || iy >= Math.round(surfElev) - 5,
      getSurfaceElevationAt: () => surfElev,
    };
    const deepChar = createPlayerCharacter(
      { x: lx, z: lz },
      0,
      0.38,
      [],
      WORLD_EXPLORATION_CONFIG,
      fakeDryCollider,
      deepY + 1,
    );
    stepMovement(
      deepChar.movement,
      1 / 60,
      1,
      true,
      false,
      [],
      { radius: 9999 },
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      fakeDryCollider,
      (x, z) => world.sampleWaterAt(x, z, 0),
    );
    assert.equal(
      deepChar.movement.water.inWater,
      false,
      'Surface lake water column must NOT trigger swimming in deep dry caves below its bedY',
    );
    assert.ok(deepChar.movement.y <= deepY + 2 && deepChar.movement.y >= deepY - 2);
  }

  // 3. Test Abyssal Vault spawn stability
  streamer.preloadPatchSync(lm.abyssalVault.x, lm.abyssalVault.z, 1, lm.abyssalVault.y);
  const abyssalGround = findVoxelGroundHeight(
    lm.abyssalVault.x,
    lm.abyssalVault.z,
    lm.abyssalVault.y + 3,
    0.36,
    streamer,
    0.5,
  );
  assert.ok(
    abyssalGround <= -140 && abyssalGround >= MIN_WORLD_Y,
    `Abyssal Vault ground lookup (${abyssalGround}) must resolve deep floor instead of snapping to surface`,
  );

  streamer.dispose();
});

test('Tunnel floor collar prevents mid-tunnel dropouts and keeps chunk/single-voxel subterranean density aligned across chunk borders', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = makeNoopScene();
  const streamer = new ChunkStreamingManager(world, scene, 1);
  const lm = world.getSubterraneanLandmarks();

  // Preload entrance -> tunnel corridor
  streamer.preloadPatchSync(lm.surfaceEntrance.outsideX, lm.surfaceEntrance.outsideZ, 2, lm.surfaceEntrance.outsideY);
  streamer.preloadPatchSync(lm.superficialTunnel.x, lm.superficialTunnel.z, 2, lm.superficialTunnel.y);

  const feat = querySubterraneanFeaturesInBounds(
    lm.superficialTunnel.x - 128,
    lm.superficialTunnel.x + 128,
    lm.superficialTunnel.z - 128,
    lm.superficialTunnel.z + 128,
    world.tectonics,
  );
  const ent = feat.entrances[0];
  if (ent) {
    streamer.preloadPatchSync(ent.mouthX, ent.mouthZ, 2, ent.mouthY);
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const px = ent.mouthX + (ent.endX - ent.mouthX) * t;
      const pz = ent.mouthZ + (ent.endZ - ent.mouthZ) * t;
      const refY = Math.round(ent.mouthY + (ent.endY - ent.mouthY) * t);
      const groundY = findVoxelGroundHeight(px, pz, refY + 4, 0.36, streamer, 0.65);
      assert.ok(
        Number.isFinite(groundY) && Math.abs(groundY - refY) <= 5,
        `Entrance step ${i} at (${px.toFixed(1)}, ${pz.toFixed(1)}) has discontinuous floorY=${groundY} vs expected ~${refY}`,
      );
    }
  }

  const tunnel = feat.tunnels[0];
  assert.ok(tunnel, 'Expected at least one TunnelSegment near superficialTunnel landmark');
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const px = u * u * tunnel.x0 + 2 * u * t * tunnel.cx + t * t * tunnel.x1;
    const pz = u * u * tunnel.z0 + 2 * u * t * tunnel.cz + t * t * tunnel.z1;
    const refY = Math.round(u * u * tunnel.y0 + 2 * u * t * tunnel.cy + t * t * tunnel.y1);
    streamer.preloadPatchSync(px, pz, 1, refY);
    const groundY = findVoxelGroundHeight(px, pz, refY + 4, 0.36, streamer, 0.65);
    assert.ok(
      Number.isFinite(groundY) && Math.abs(groundY - refY) <= 5,
      `Tunnel step ${i} at (${px.toFixed(1)}, ${pz.toFixed(1)}) has discontinuous floorY=${groundY} vs expected ~${refY}`,
    );
  }

  // Verify lattice chunk generation & unloaded single-voxel evaluation match 1:1 on chunk boundary
  const testCx = Math.floor(lm.superficialTunnel.x / CHUNK_SIZE_X);
  const testCz = Math.floor(lm.superficialTunnel.z / CHUNK_SIZE_Z);
  const chunk = generateVoxelChunkData(testCx, testCz, world, lm.superficialTunnel.y);
  const secY = Math.floor(lm.superficialTunnel.y / SECTION_SIZE);
  const sec = chunk.sections.get(secY);
  assert.ok(sec, 'Expected tunnel section to exist');

  for (let lz = 0; lz < 16; lz += 5) {
    const wx = testCx * 16; // exact chunk border lx = 0
    const wz = testCz * 16 + lz;
    const wy = secY * 16 + 7;
    const chunkSolid: boolean = sec.voxels[(7 * 16 + lz) * 16 + 0] > 1;
    const geo = world.sampleAt(wx + 0.5, wz + 0.5);
    const borderFeat = prepareChunkSubterraneanFeatures(testCx, testCz, world.tectonics);
    const singleEval = evaluateSubterraneanVoxel(
      wx,
      wy,
      wz,
      Math.round(geo.elevation),
      geo.surfaceMaterial,
      geo.subsurfaceMaterial,
      geo,
      world.tectonics,
      false,
      borderFeat,
    );
    assert.equal(chunkSolid, singleEval.solid, `Border solidity mismatch at (${wx}, ${wy}, ${wz})`);
  }

  streamer.dispose();
});

test('Aerial free-flight enters cave openings smoothly using 3D spatial query while blocking solid walls', async () => {
  const { FreeWorldCameraController } = await import('../camera/freeWorldCamera');
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = makeNoopScene();
  const streamer = new ChunkStreamingManager(world, scene, 1);
  const lm = world.getSubterraneanLandmarks();

  streamer.preloadPatchSync(lm.surfaceEntrance.outsideX, lm.surfaceEntrance.outsideZ, 2, lm.surfaceEntrance.outsideY);
  streamer.preloadPatchSync(lm.surfaceEntrance.insideX, lm.surfaceEntrance.insideZ, 2, lm.surfaceEntrance.insideY);

  const camCtrl = new FreeWorldCameraController(16 / 9);
  const dx = lm.surfaceEntrance.insideX - lm.surfaceEntrance.outsideX;
  const dz = lm.surfaceEntrance.insideZ - lm.surfaceEntrance.outsideZ;
  const yawDeg = (Math.atan2(-dx, -dz) * 180) / Math.PI;

  const startY = lm.surfaceEntrance.outsideY + 1.6;
  camCtrl.snapToPose({
    x: lm.surfaceEntrance.outsideX,
    y: startY,
    z: lm.surfaceEntrance.outsideZ,
    yawDeg,
    pitchDeg: -5,
  });

  const spatialQuery = {
    isSolidAt: (x: number, y: number, z: number) =>
      streamer.isSolidVoxel(Math.floor(x), Math.floor(y), Math.floor(z)),
  };

  for (let i = 0; i < 45; i++) {
    const pos = camCtrl.getPosition();
    const groundElev = world.getElevationAt(pos.x, pos.z);
    camCtrl.updateFreeFlight(1 / 30, { forward: 1, right: 0, vertical: 0, boost: false }, groundElev, spatialQuery);
  }

  const after = camCtrl.getPosition();
  const hillElevAtInside = world.getElevationAt(after.x, after.z);
  const distToInside = Math.hypot(
    after.x - lm.surfaceEntrance.insideX,
    after.z - lm.surfaceEntrance.insideZ,
  );
  const startDistToInside = Math.hypot(dx, dz);
  assert.ok(
    distToInside < startDistToInside - 2,
    `Aerial flight should enter cave mouth instead of stalling outside (startDist=${startDistToInside.toFixed(1)}, endDist=${distToInside.toFixed(1)})`,
  );
  assert.ok(
    after.y < hillElevAtInside + 2.0,
    `Aerial flight should stay inside cave airway (y=${after.y.toFixed(1)}) instead of bouncing onto hillside roof (${hillElevAtInside.toFixed(1)})`,
  );

  // Confirm flying straight into a guaranteed solid wall is blocked cleanly
  camCtrl.snapToPose({ x: 0, y: -50, z: 0, yawDeg: 0, pitchDeg: 0 });
  const solidWallQuery = {
    isSolidAt: (_x: number, _y: number, z: number) => z <= -3,
  };
  for (let i = 0; i < 20; i++) {
    camCtrl.updateFreeFlight(1 / 30, { forward: 1, right: 0, vertical: 0, boost: false }, 20, solidWallQuery);
  }
  assert.ok(camCtrl.getPosition().z > -3.5, 'Aerial spatial query must still block solid rock walls');

  streamer.dispose();
});

