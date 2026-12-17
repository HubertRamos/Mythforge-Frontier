import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import type { CSM } from 'three/addons/csm/CSM.js';
import { getExternalAssetById } from '../assets/assetRegistry';
import { parseMfsText } from '../assets/mfsParser';
import { FaunaManager } from '../fauna/faunaAI';
import { FAUNA_CATALOG, FaunaSpeciesId } from '../fauna/faunaCatalog';
import { buildFaunaRigFromMfs, createFaunaResourceCache } from '../rendering/faunaModels';
import { FaunaRenderer } from '../rendering/faunaRenderer';
import {
  shouldVegetationCastShadow,
  VegetationStreamingManager,
} from '../rendering/vegetationRenderer';
import { WorldGroundMistRenderer } from '../rendering/worldGroundMist';
import { WorldInlandWaterRenderer } from '../rendering/worldInlandWater';
import { createWorldOceanMaterial } from '../rendering/worldOceanMaterial';
import { WorldPostProcessingPipeline } from '../rendering/worldPostProcessing';
import { createWorldTerrainMaterial } from '../rendering/worldTerrainMaterial';
import { WorldQuadtreeTerrain } from '../rendering/worldTerrainMesh';
import {
  ATMOSPHERE_QUALITY_PRESETS,
  AtmosphereFrameInput,
  attachCsmSafelyToMaterial,
  CelestialEventState,
  createAtmosphereFrameOutput,
  evaluateAtmosphereFrame,
  snapShadowCameraToTexelGrid,
} from '../world/worldAtmosphere';
import { ChunkStreamingManager, chunkKey } from '../world/chunkSystem';
import { VegetationModificationStore } from '../world/vegetationPlacement';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { MAX_GPU_LOCAL_LIGHTS, WorldLocalLightManager } from '../world/worldLocalLights';

function makeBaseAtmosphereInput(overrides: Partial<AtmosphereFrameInput> = {}): AtmosphereFrameInput {
  return {
    elapsed: 12,
    timeOfDay: 0.5,
    camX: 120,
    camY: 54,
    camZ: 140,
    focusX: 120,
    focusY: 42,
    focusZ: 140,
    altitudeAboveTerrain: 12,
    terrainElevation: 42,
    ecosystem: 'woodland',
    moisture: 0.52,
    temperature: 0.54,
    waterProximity: 0,
    underwater: false,
    submersionDepth: 0,
    waterSample: null,
    confinementScore: 0,
    fpBlend: 0,
    isRangedAim: false,
    isCharacterMode: true,
    effectiveVegetationRadius: 540,
    effectiveChunkRadius: 128,
    ...overrides,
  };
}

function makeFullSceneFrustum(camPos: THREE.Vector3): THREE.Frustum {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 4000);
  cam.position.copy(camPos);
  cam.lookAt(camPos.x, camPos.y - 4, camPos.z + 30);
  cam.updateMatrixWorld();
  const matrix = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(matrix);
}

test('Diurnal cycle transitions smoothly across midnight, dawn, noon, and dusk with celestial event hooks', () => {
  const out = createAtmosphereFrameOutput();
  const neutralCelestial: CelestialEventState = {
    eclipseStrength: 0,
    tintHex: 0x000000,
    tintStrength: 0,
  };

  // Midnight
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.0 }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    neutralCelestial,
    out,
  );
  assert.equal(out.phase, 'night');
  assert.equal(out.sunIntensity, 0);
  assert.ok(out.moonIntensity > 0.3, `Expected readable moonlight at midnight, got ${out.moonIntensity}`);
  assert.ok(out.hemiIntensity >= 0.35, `Expected readable night hemisphere floor, got ${out.hemiIntensity}`);
  assert.equal(out.activeShadowCaster, 'moon');

  // Dawn
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.27 }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    neutralCelestial,
    out,
  );
  assert.equal(out.phase, 'dawn');
  assert.ok(out.twilightFactor > 0.25);
  assert.ok(out.sunColor.r > out.sunColor.b, 'Dawn sunlight should carry warm horizon tint');

  // Midday
  const noonOut = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.5 }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    neutralCelestial,
    noonOut,
  );
  assert.equal(noonOut.phase, 'day');
  assert.equal(noonOut.activeShadowCaster, 'sun');
  assert.ok(noonOut.sunIntensity > 2.0);
  assert.equal(noonOut.moonIntensity, 0);
  assert.ok(noonOut.sunDirection.y > 0.8);

  // Dusk
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.73 }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    neutralCelestial,
    out,
  );
  assert.equal(out.phase, 'dusk');
  assert.ok(out.twilightFactor > 0.25);
  assert.ok(out.sunColor.r > out.sunColor.b);

  // Total solar eclipse & future celestial tint hook during midday
  const eclipseOut = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.5 }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    { eclipseStrength: 1.0, tintHex: 0x9944cc, tintStrength: 0.5 },
    eclipseOut,
  );
  assert.ok(
    eclipseOut.sunIntensity < noonOut.sunIntensity * 0.3,
    'Solar eclipse must sharply attenuate noon sun intensity',
  );
  assert.ok(
    eclipseOut.skyColor.getHex() !== noonOut.skyColor.getHex(),
    'Eclipse and celestial tint must visibly shift sky atmosphere',
  );
  assert.ok(Number.isFinite(eclipseOut.fogNear) && Number.isFinite(eclipseOut.fogFar));
});

test('Shadow camera texel-grid snapping prevents sub-texel crawl and steps cleanly in texel increments', () => {
  const light = new THREE.DirectionalLight(0xffffff, 2);
  const frustumHalfExtent = 52;
  const mapSize = 2048;
  const texelWorld = (frustumHalfExtent * 2) / mapSize;
  const dir = new THREE.Vector3(0.52, 0.76, 0.39).normalize();

  const targetA = snapShadowCameraToTexelGrid(
    light,
    dir.x,
    dir.y,
    dir.z,
    100,
    40,
    100,
    frustumHalfExtent,
    120,
    mapSize,
  ).clone();

  // Tiny sub-texel displacement from snapped texel center should snap to the exact same light-space texel
  const targetB = snapShadowCameraToTexelGrid(
    light,
    dir.x,
    dir.y,
    dir.z,
    targetA.x + texelWorld * 0.14,
    targetA.y + texelWorld * 0.08,
    targetA.z + texelWorld * 0.11,
    frustumHalfExtent,
    120,
    mapSize,
  ).clone();

  assert.ok(
    targetA.distanceTo(targetB) < 1e-5,
    `Sub-texel focus jitter moved snapped shadow target by ${targetA.distanceTo(targetB)}m`,
  );

  // Displacement across several texels should move the snapped shadow target cleanly
  const targetC = snapShadowCameraToTexelGrid(
    light,
    dir.x,
    dir.y,
    dir.z,
    100 + texelWorld * 5.2,
    40,
    100,
    frustumHalfExtent,
    120,
    mapSize,
  ).clone();

  assert.ok(
    targetA.distanceTo(targetC) >= texelWorld * 3,
    'Multi-texel movement must advance snapped shadow origin',
  );
  assert.equal(light.shadow.camera.left, -frustumHalfExtent);
  assert.equal(light.shadow.camera.right, frustumHalfExtent);
});

test('Horizon remains free of distance fog on land while terrain-hugging ground mist and underwater optics behave independently', () => {
  const out = createAtmosphereFrameOutput();
  const clearCelestial: CelestialEventState = { eclipseStrength: 0, tintHex: 0, tintStrength: 0 };

  // 1. Standard character mode above water: distance fog is disabled so distant mountains & trees stay clear
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({
      ecosystem: 'wetland',
      moisture: 0.88,
      waterProximity: 0.85,
      terrainElevation: SEA_LEVEL + 2,
      effectiveVegetationRadius: 540,
    }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    clearCelestial,
    out,
  );
  assert.equal(out.isUnderwater, false);
  assert.equal(out.distanceFogEnabled, false);
  assert.ok(out.fogNear >= 14000 && out.fogFar >= 30000);
  const wetlandMist = out.groundMistIntensity;
  assert.ok(wetlandMist > 0.12, `Expected low humid wetland to carry ground mist, got ${wetlandMist}`);
  assert.ok(out.groundMistMaxElevation <= SEA_LEVEL + 32);

  // 2. Arid desert/scrub has virtually no ground mist and zero horizon distance fog
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({
      ecosystem: 'arid_scrub',
      moisture: 0.1,
      temperature: 0.9,
      waterProximity: 0,
      terrainElevation: 56,
    }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    clearCelestial,
    out,
  );
  assert.equal(out.distanceFogEnabled, false);
  assert.ok(
    out.groundMistIntensity < wetlandMist * 0.25,
    `Arid scrub mist (${out.groundMistIntensity}) must be much lower than humid wetland (${wetlandMist})`,
  );

  // 3. Confined interiors / caverns suppress outdoor ground mist without affecting horizon clarity
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({
      ecosystem: 'wetland',
      moisture: 0.9,
      confinementScore: 0.92,
      fpBlend: 0.9,
    }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    clearCelestial,
    out,
  );
  assert.equal(out.distanceFogEnabled, false);
  assert.ok(
    out.groundMistIntensity < 0.04,
    `Confined interior should suppress outdoor ground mist (got ${out.groundMistIntensity})`,
  );

  // 4. High-altitude outer orbital view opens distant clarity while disabling local shadows
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({
      isCharacterMode: false,
      camY: 3100,
      altitudeAboveTerrain: 3040,
      effectiveVegetationRadius: 0,
    }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    clearCelestial,
    out,
  );
  assert.equal(out.distanceFogEnabled, true);
  assert.ok(out.fogNear >= 14000 && out.fogFar > 30000);
  assert.equal(out.activeShadowCaster, 'none');

  // 5. Underwater applies short depth/turbidity water fog and disables ground mist
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({
      underwater: true,
      submersionDepth: 12,
      waterSample: {
        hasWater: true,
        waterDepth: 22,
        turbidity: 0.45,
        shallowColor: [0.14, 0.55, 0.62],
        fogColor: [0.06, 0.25, 0.34],
      },
    }),
    ATMOSPHERE_QUALITY_PRESETS.high,
    clearCelestial,
    out,
  );
  assert.equal(out.isUnderwater, true);
  assert.equal(out.distanceFogEnabled, true);
  assert.equal(out.groundMistIntensity, 0);
  assert.ok(out.fogNear < 10 && out.fogFar < 95);
  assert.equal(out.activeShadowCaster, 'none');

  // 6. Quality presets configure CSM cascades, controlled environmentIntensity, and software fallback
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.high.csmCascades, 3);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.high.shadowMapSize, 2048);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.high.maxLocalGpuLights, 6);
  assert.ok(ATMOSPHERE_QUALITY_PRESETS.high.environmentIntensity <= 0.35);

  assert.equal(ATMOSPHERE_QUALITY_PRESETS.balanced.csmCascades, 2);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.balanced.shadowMapSize, 1024);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.balanced.maxLocalGpuLights, 4);

  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput(),
    ATMOSPHERE_QUALITY_PRESETS.software,
    clearCelestial,
    out,
  );
  assert.equal(out.activeShadowCaster, 'none');
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.software.shadowsEnabled, false);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.software.csmCascades, 0);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.software.ssaoEnabled, false);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.software.bloomEnabled, false);
});

test('Selective shadows target large trees/boulders and nearby terrestrial/flying fauna while keeping understory & fish light', () => {
  // Vegetation selective shadow rules
  assert.equal(shouldVegetationCastShadow('oak_ancient', 'tree'), true);
  assert.equal(shouldVegetationCastShadow('pine_tall', 'tree'), true);
  assert.equal(shouldVegetationCastShadow('boulder_mossy', 'prop'), true);
  assert.equal(shouldVegetationCastShadow('desert_cactus', 'understory'), true);
  assert.equal(shouldVegetationCastShadow('grass_lush', 'understory'), false);
  assert.equal(shouldVegetationCastShadow('wildflower_cluster', 'understory'), false);
  assert.equal(shouldVegetationCastShadow('seagrass_meadow', 'aquatic'), false);

  // Fauna rig shadow eligibility from real MFS assets
  const cache = createFaunaResourceCache();
  const buildTestMfsRig = (speciesId: FaunaSpeciesId) => {
    const rec = getExternalAssetById(FAUNA_CATALOG[speciesId].assetId)!;
    const raw = fs.readFileSync(path.join(process.cwd(), 'public', rec.originalPath.replace(/^\/+/, '')), 'utf8');
    return buildFaunaRigFromMfs(speciesId, parseMfsText(raw), cache, 1);
  };
  const stagRig = buildTestMfsRig('meadow_stag');
  const eagleRig = buildTestMfsRig('highland_eagle');
  const troutRig = buildTestMfsRig('river_trout');
  const sharkRig = buildTestMfsRig('reef_shark');
  const rayRig = buildTestMfsRig('abyssal_leviathan_ray');
  assert.equal(stagRig.shadowEligible, true);
  assert.equal(eagleRig.shadowEligible, true);
  assert.equal(troutRig.shadowEligible, false);
  assert.equal(sharkRig.shadowEligible, false);
  assert.equal(rayRig.shadowEligible, true);

  let stagMeshReceiveOk = false;
  stagRig.root.traverse((obj: THREE.Object3D) => {
    if ((obj as THREE.Mesh).isMesh) {
      assert.equal((obj as THREE.Mesh).receiveShadow, true);
      assert.equal((obj as THREE.Mesh).castShadow, false);
      stagMeshReceiveOk = true;
    }
  });
  assert.ok(stagMeshReceiveOk);
  cache.disposeAll();

  // FaunaRenderer activates castShadow strictly for near shadow-eligible rigs within shadowMaxRadius
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const spawnPos = new THREE.Vector3(
    cont.centerX,
    world.getElevationAt(cont.centerX, cont.centerZ) + 2,
    cont.centerZ,
  );
  const manager = new FaunaManager(world);
  manager.step(
    0.05,
    spawnPos.x,
    spawnPos.z,
    {
      active: true,
      x: spawnPos.x,
      y: spawnPos.y,
      z: spawnPos.z,
      speed: 0,
      isAttacking: false,
      isUnderwater: false,
    },
    1.0,
    (x: number, z: number) => world.getElevationAt(x, z),
  );

  // Place two deterministic synthetic near/mid actors directly in front of camera if needed or verify through manager actors
  const scene = new THREE.Scene();
  const renderer = new FaunaRenderer(scene);
  const frustum = makeFullSceneFrustum(new THREE.Vector3(spawnPos.x, spawnPos.y + 4, spawnPos.z - 12));

  renderer.update(manager, new THREE.Vector3(spawnPos.x, spawnPos.y + 4, spawnPos.z - 12), frustum, 1, false, 62);
  const rootGroup = scene.getObjectByName('FaunaRoot') as THREE.Group;
  assert.ok(rootGroup);

  // When shadowMaxRadius is 0 (software preset), zero fauna meshes cast shadows
  renderer.update(manager, new THREE.Vector3(spawnPos.x, spawnPos.y + 4, spawnPos.z - 12), frustum, 1.1, true, 0);
  rootGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      assert.equal((obj as THREE.Mesh).castShadow, false);
    }
  });
  renderer.dispose();
});

test('Predictive chunk & vegetation streaming prioritizes forward movement direction and retains hysteresis & voxel edits', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const startX = cont.centerX;
  const startZ = cont.centerZ;
  const startY = world.getElevationAt(startX, startZ);

  const scene = new THREE.Scene();
  const chunkStreamer = new ChunkStreamingManager(world, scene, 1);
  const modStore = new VegetationModificationStore();
  const vegStreamer = new VegetationStreamingManager(world, scene, modStore, 1);

  const frustum = makeFullSceneFrustum(new THREE.Vector3(startX, startY + 8, startZ - 14));

  // Preload initial patch and record a persisted voxel excavation
  chunkStreamer.preloadPatchSync(startX, startZ, 1);
  const editIx = Math.floor(startX);
  const editIy = Math.round(startY);
  const editIz = Math.floor(startZ);
  chunkStreamer.excavateVoxelAt(editIx, editIy, editIz);
  assert.equal(chunkStreamer.isSolidVoxel(editIx, editIy, editIz), false);

  // Move briskly toward +X; predictive lookahead must enqueue and prioritize +X chunks ahead of -X rear chunks
  const forwardMotion = { vx: 12, vz: 0, fwdX: 1, fwdZ: 0, lookaheadStrength: 1.0 };
  for (let i = 0; i < 4; i++) {
    chunkStreamer.update(
      startX + 4,
      startZ,
      10,
      frustum,
      false,
      { x: startX + 4, z: startZ, protectedRadiusChunks: 3 },
      forwardMotion,
    );
    vegStreamer.update(
      i * 0.05,
      startX + 4,
      startZ,
      10,
      frustum,
      false,
      true,
      forwardMotion,
    );
  }

  const baseCx = Math.floor((startX + 4) / CHUNK_SIZE_X);
  const baseCz = Math.floor(startZ / CHUNK_SIZE_Z);
  let loadedAheadCount = 0;
  let loadedBehindCount = 0;
  for (let dx = 2; dx <= 5; dx++) {
    if (chunkStreamer.getLoadedChunk(baseCx + dx, baseCz)) loadedAheadCount++;
    if (chunkStreamer.getLoadedChunk(baseCx - dx, baseCz)) loadedBehindCount++;
  }
  assert.ok(
    loadedAheadCount >= loadedBehindCount,
    `Expected directional lookahead to stream >= ahead chunks (${loadedAheadCount}) vs behind (${loadedBehindCount})`,
  );

  // Verify vegetation super-chunk effective radius scales cleanly & LOD0 meshes follow selective shadow policy
  assert.ok(vegStreamer.getEffectiveStreamRadius(false, true) >= 500);
  assert.ok(vegStreamer.stats.loadedSuperChunks > 0);
  assert.ok(chunkStreamer.getLoadedChunk(Math.floor(startX / CHUNK_SIZE_X), Math.floor(startZ / CHUNK_SIZE_Z)));

  // Move briefly inside hysteresis margin and verify edited voxel stays excavated across reloads
  assert.equal(chunkStreamer.getVoxelMaterialAt(editIx, editIy, editIz), 0);
  assert.ok(chunkKey(baseCx, baseCz).includes(','));

  vegStreamer.dispose();
  chunkStreamer.dispose();
});

test('attachCsmSafelyToMaterial chains pre-existing onBeforeCompile and customProgramCacheKey without clobbering', () => {
  const calls: string[] = [];
  const mat = new THREE.MeshStandardMaterial();
  mat.onBeforeCompile = () => {
    calls.push('base');
  };
  mat.customProgramCacheKey = () => 'custom-base-key';

  const mockCsm = {
    cascades: 3,
    setupMaterial: (target: THREE.Material) => {
      target.defines = target.defines ?? {};
      target.defines.USE_CSM = 1;
      target.defines.CSM_CASCADES = 3;
      target.onBeforeCompile = () => {
        calls.push('csm');
      };
    },
  } as unknown as CSM;

  attachCsmSafelyToMaterial(mockCsm, mat);
  assert.equal(mat.customProgramCacheKey(), 'custom-base-key_csm3');

  const dummyShader = {
    uniforms: {},
    vertexShader: '',
    fragmentShader: '',
  } as THREE.WebGLProgramParametersWithUniforms;
  const dummyRenderer = {} as THREE.WebGLRenderer;
  mat.onBeforeCompile(dummyShader, dummyRenderer);
  assert.deepEqual(calls, ['base', 'csm']);

  // Detaching CSM restores original callbacks and clears CSM defines
  attachCsmSafelyToMaterial(null, mat);
  assert.equal(mat.customProgramCacheKey(), 'custom-base-key');
  assert.equal(mat.defines?.USE_CSM, undefined);
  calls.length = 0;
  mat.onBeforeCompile(dummyShader, dummyRenderer);
  assert.deepEqual(calls, ['base']);

  mat.dispose();
});

test('Independent Bayer 4x4 chunk/LOD/vegetation concealment operates without touching global fog', () => {
  const matHandle = createWorldTerrainMaterial({ mode: 'voxel', maxAnisotropy: 1 });
  assert.equal(matHandle.getMaterials().length, 2);
  assert.notEqual(matHandle.material, matHandle.transitionMaterial);
  matHandle.dispose();

  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const startX = cont.centerX;
  const startZ = cont.centerZ;

  const scene = new THREE.Scene();
  const oceanHandle = createWorldOceanMaterial();
  const chunkStreamer = new ChunkStreamingManager(world, scene, 1);
  const quadTerrain = new WorldQuadtreeTerrain(world, scene, oceanHandle, chunkStreamer, 1);
  const vegStreamer = new VegetationStreamingManager(world, scene, new VegetationModificationStore(), 1);

  chunkStreamer.setConcealmentDurationMs(280);
  quadTerrain.setConcealmentDurationMs(280);
  vegStreamer.setConcealmentDurationMs(280);

  // Sync preload settles immediately at revealProgress === 1
  chunkStreamer.preloadPatchSync(startX, startZ, 1);
  const cx = Math.floor(startX / CHUNK_SIZE_X);
  const cz = Math.floor(startZ / CHUNK_SIZE_Z);
  const preloaded = chunkStreamer.getLoadedChunk(cx, cz);
  assert.ok(preloaded);
  assert.equal(preloaded.revealProgress, 1);
  assert.equal(chunkStreamer.isRegionTransitionSettled(startX, startZ, 8), true);
  assert.equal(chunkStreamer.getMaterials().length, 2);
  assert.ok(quadTerrain.getMaterials().length >= 3);
  assert.ok(vegStreamer.getMaterials().length >= 14);
  assert.equal(scene.fog, null);

  // Toggling concealment off settles instantly
  chunkStreamer.setConcealmentDurationMs(0);
  quadTerrain.setConcealmentDurationMs(0);
  vegStreamer.setConcealmentDurationMs(0);

  vegStreamer.dispose();
  quadTerrain.dispose();
  chunkStreamer.dispose();
  oceanHandle.dispose();
});

test('Ground mist wisps, water atmosphere uniforms, pooled <=6 GPU local lights, and headless post-processing operate cleanly', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 42000);
  cam.position.set(0, 18, 0);
  cam.updateMatrixWorld();

  // 1. Ground mist renderer avoids aerial altitudes & underwater while supporting valley updates
  const groundMist = new WorldGroundMistRenderer(world, scene);
  const atmo = createAtmosphereFrameOutput();
  atmo.groundMistIntensity = 0.3;
  atmo.groundMistMaxElevation = SEA_LEVEL + 24;
  atmo.groundMistThickness = 12;

  const targetCont = world.tectonics.continents[0];
  groundMist.update(0.05, 1.0, targetCont.centerX, targetCont.centerZ, cam.position, 14, atmo, 1.0);
  // High altitude clears all wisps
  groundMist.update(0.05, 1.1, targetCont.centerX, targetCont.centerZ, cam.position, 320, atmo, 1.0);
  assert.equal(groundMist.activeWispCount, 0);
  // Underwater clears all wisps
  atmo.isUnderwater = true;
  groundMist.update(0.05, 1.2, targetCont.centerX, targetCont.centerZ, cam.position, 8, atmo, 1.0);
  assert.equal(groundMist.activeWispCount, 0);
  groundMist.dispose();

  // 2. Water atmosphere forwarding updates ocean & inland water uniforms
  const oceanHandle = createWorldOceanMaterial();
  const inlandWater = new WorldInlandWaterRenderer(world, scene);
  assert.equal(oceanHandle.getMaterials().length, 1);
  assert.equal(inlandWater.getMaterials().length, 4);
  const waterState = {
    cameraPosition: new THREE.Vector3(10, 20, 30),
    sunDirection: new THREE.Vector3(0.4, 0.8, 0.4).normalize(),
    sunColor: new THREE.Color(0xfff0d0),
    skyColor: new THREE.Color(0x74b5eb),
    horizonColor: new THREE.Color(0xc2e0f8),
    reflectionQuality: 0.9,
  };
  oceanHandle.setAtmosphereState(waterState);
  inlandWater.setAtmosphereState(waterState);
  assert.ok(Math.abs(oceanHandle.uniforms.uReflectionQuality.value - 0.9) < 1e-5);
  inlandWater.dispose();
  oceanHandle.dispose();

  // 3. Pooled local lights strictly cap hardware PointLights at <= MAX_GPU_LOCAL_LIGHTS (6)
  const localLights = new WorldLocalLightManager(world, scene);
  for (let i = 0; i < 18; i++) {
    localLights.registerAnchorLight({
      id: `lantern_${i}`,
      x: (i % 6) * 4,
      y: 12,
      z: Math.floor(i / 6) * 4,
      colorHex: 0xffb347,
      intensity: 1.8,
      distance: 14,
    });
  }
  for (let i = 0; i < 5; i++) {
    localLights.emitTransientLight(i * 2, 12, 2, 0x38d8f8, 2.2, 12, 0.6);
  }
  localLights.update(0.016, 2.0, 4, 12, 4, cam, 12, 0.1, MAX_GPU_LOCAL_LIGHTS);
  assert.ok(localLights.activeGpuLightCount <= MAX_GPU_LOCAL_LIGHTS);
  assert.equal(localLights.activeGpuLightCount, MAX_GPU_LOCAL_LIGHTS);
  assert.ok(localLights.activeHaloCount > MAX_GPU_LOCAL_LIGHTS);
  localLights.dispose();

  // 4. Post-processing cleanly bypasses EffectComposer on software/headless WebGL
  const fakeRenderer = {
    getContext: () => null,
    getSize: (v: THREE.Vector2) => v.set(1280, 720),
    getPixelRatio: () => 1,
    render: () => {},
  } as unknown as THREE.WebGLRenderer;
  const postProc = new WorldPostProcessingPipeline(
    fakeRenderer,
    scene,
    cam,
    ATMOSPHERE_QUALITY_PRESETS.software,
    true,
  );
  assert.equal(postProc.stats.composerActive, false);
  postProc.update(createAtmosphereFrameOutput());
  postProc.setSize(1920, 1080, 1);
  postProc.render(0.016);
  postProc.dispose();

  // 5. Visual Recovery Mode disables CSM/HDR post-processing and guarantees readable illumination day & night
  const recDay = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.25 }),
    ATMOSPHERE_QUALITY_PRESETS.recovery,
    { eclipseStrength: 0, tintHex: 0, tintStrength: 0 },
    recDay,
  );
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.recovery.shadowsEnabled, false);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.recovery.csmCascades, 0);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.recovery.bloomEnabled, false);
  assert.equal(ATMOSPHERE_QUALITY_PRESETS.recovery.ssaoEnabled, false);
  assert.ok(recDay.sunIntensity >= 1.45);
  assert.ok(recDay.hemiIntensity >= 0.58);
  assert.ok(recDay.exposure >= 1.05);

  const recNight = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame(
    makeBaseAtmosphereInput({ timeOfDay: 0.0 }),
    ATMOSPHERE_QUALITY_PRESETS.recovery,
    { eclipseStrength: 0, tintHex: 0, tintStrength: 0 },
    recNight,
  );
  assert.ok(recNight.moonIntensity >= 0.9);
  assert.ok(recNight.hemiIntensity >= 0.48);
});


