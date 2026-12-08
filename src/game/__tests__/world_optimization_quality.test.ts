import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FaunaManager, FaunaPlayerPerception } from '../fauna/faunaAI';
import { FaunaRenderer } from '../rendering/faunaRenderer';
import { VegetationStreamingManager } from '../rendering/vegetationRenderer';
import { WorldInlandWaterRenderer } from '../rendering/worldInlandWater';
import { createWorldOceanMaterial } from '../rendering/worldOceanMaterial';
import { createWorldTerrainMaterial } from '../rendering/worldTerrainMaterial';
import { WorldQuadtreeTerrain } from '../rendering/worldTerrainMesh';
import { ChunkStreamingManager } from '../world/chunkSystem';
import { VegetationModificationStore } from '../world/vegetationPlacement';
import { ATMOSPHERE_QUALITY_PRESETS } from '../world/worldAtmosphere';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { AdaptiveQualityController } from '../world/worldQualityController';

function makePerspectiveFrustum(camPos: THREE.Vector3, lookTarget: THREE.Vector3): THREE.Frustum {
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.5, 1600);
  cam.position.copy(camPos);
  cam.lookAt(lookTarget);
  cam.updateMatrixWorld(true);
  const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(mat);
}

test('Atmosphere quality presets expose low/balanced/high/ultra hierarchy and preserve core invariants', () => {
  const { low, balanced, high, ultra, software, recovery } = ATMOSPHERE_QUALITY_PRESETS;

  // Monotonic scaling across the 4 user quality tiers
  assert.ok(low.shadowMapSize <= balanced.shadowMapSize);
  assert.ok(balanced.shadowMapSize < high.shadowMapSize);
  assert.ok(high.shadowMapSize <= ultra.shadowMapSize);

  assert.ok(low.csmCascades <= balanced.csmCascades);
  assert.ok(balanced.csmCascades < high.csmCascades);
  assert.ok(high.csmCascades <= ultra.csmCascades);

  assert.ok(low.maxLocalGpuLights < balanced.maxLocalGpuLights);
  assert.ok(balanced.maxLocalGpuLights < high.maxLocalGpuLights);
  assert.ok(high.maxLocalGpuLights <= ultra.maxLocalGpuLights);

  assert.ok(low.postProcessScale < balanced.postProcessScale);
  assert.ok(balanced.postProcessScale < high.postProcessScale);
  assert.equal(high.postProcessScale, 1.0);
  assert.equal(ultra.postProcessScale, 1.0);

  assert.ok(low.ssaoTaps <= balanced.ssaoTaps);
  assert.ok(balanced.ssaoTaps <= high.ssaoTaps);
  assert.ok(high.ssaoTaps <= ultra.ssaoTaps);

  assert.ok(low.chunkRadius < balanced.chunkRadius);
  assert.ok(balanced.chunkRadius < high.chunkRadius);
  assert.ok(high.chunkRadius <= ultra.chunkRadius);

  assert.ok(low.vegetationRadiusScale < balanced.vegetationRadiusScale);
  assert.ok(balanced.vegetationRadiusScale < high.vegetationRadiusScale);
  assert.equal(high.vegetationRadiusScale, 1.0);
  assert.ok(ultra.vegetationRadiusScale > 1.0);

  // Critical invariants checked by existing lighting/atmosphere suite
  assert.equal(high.csmCascades, 3);
  assert.equal(high.shadowMapSize, 2048);
  assert.equal(high.maxLocalGpuLights, 6);
  assert.ok(high.environmentIntensity <= 0.35);

  assert.equal(balanced.csmCascades, 2);
  assert.equal(balanced.shadowMapSize, 1024);
  assert.equal(balanced.maxLocalGpuLights, 4);

  // Safety presets disable heavy post-processing/shadows
  assert.equal(software.shadowsEnabled, false);
  assert.equal(software.ssaoEnabled, false);
  assert.equal(software.bloomEnabled, false);
  assert.equal(recovery.shadowsEnabled, false);
  assert.equal(recovery.ssaoEnabled, false);
  assert.equal(recovery.sunRaysEnabled, false);
  assert.equal(recovery.bloomEnabled, false);
});

test('AdaptiveQualityController uses hysteresis, deadband, and cooldown to prevent preset oscillation', () => {
  const ctrl = new AdaptiveQualityController({
    initialPreset: 'high',
    autoEnabled: true,
    targetFps: 50,
    downgradeDurationSec: 2.0,
    upgradeDurationSec: 6.0,
    cooldownSec: 5.0,
  });

  // 1) Transient 1.0s dip to 28 FPS (frameMs=35.7ms) must NOT trigger downgrade
  for (let i = 0; i < 20; i++) {
    const res = ctrl.update(35.7, 0.05);
    assert.equal(res.changed, false);
  }
  assert.equal(ctrl.getActivePreset(), 'high');

  // 2) Sustained ~25 FPS for 2.5s must step down exactly 1 tier ('high' -> 'balanced')
  let steppedDown = false;
  for (let i = 0; i < 50; i++) {
    const res = ctrl.update(40, 0.05);
    if (res.changed) {
      assert.equal(res.direction, 'down');
      assert.equal(res.previousPreset, 'high');
      assert.equal(res.activePreset, 'balanced');
      steppedDown = true;
      break;
    }
  }
  assert.equal(steppedDown, true);

  // 3) Cooldown blocks immediate second transition even under 15 FPS for 3.0s
  for (let i = 0; i < 60; i++) {
    const res = ctrl.update(66, 0.05);
    assert.equal(res.changed, false);
  }
  assert.equal(ctrl.getActivePreset(), 'balanced');

  // 4) Wait out remaining cooldown in deadband (~48 FPS = 20.8ms) -> stays on 'balanced'
  for (let i = 0; i < 80; i++) {
    const res = ctrl.update(20.8, 0.05);
    assert.equal(res.changed, false);
  }
  assert.equal(ctrl.getActivePreset(), 'balanced');

  // 5) Sustained 75 FPS (13.3ms) for >6.5s must upgrade 1 tier ('balanced' -> 'high')
  let steppedUp = false;
  for (let i = 0; i < 160; i++) {
    const res = ctrl.update(13.3, 0.05);
    if (res.changed) {
      assert.equal(res.direction, 'up');
      assert.equal(res.previousPreset, 'balanced');
      assert.equal(res.activePreset, 'high');
      steppedUp = true;
      break;
    }
  }
  assert.equal(steppedUp, true);

  // 6) Manual selection disables auto mode and resets timers
  ctrl.setManualPreset('ultra');
  assert.equal(ctrl.isAutoEnabled(), false);
  assert.equal(ctrl.getActivePreset(), 'ultra');
  const snap = ctrl.getSnapshot();
  assert.equal(snap.cooldownSecRemaining, 0);
  assert.equal(snap.belowTargetSec, 0);
});

test('Shared terrain atlas DataTextures reuse GPU instances via ref-counting across materials', () => {
  const quadHandle = createWorldTerrainMaterial({ mode: 'quadtree' });
  const voxelHandle = createWorldTerrainMaterial({ mode: 'voxel' });

  // Same underlying GPU DataTextures are shared across quadtree and voxel terrain
  assert.equal(quadHandle.albedoAtlas, voxelHandle.albedoAtlas);
  assert.equal(quadHandle.dataAtlas, voxelHandle.dataAtlas);

  let disposedCount = 0;
  const origDispose = quadHandle.albedoAtlas.dispose.bind(quadHandle.albedoAtlas);
  quadHandle.albedoAtlas.dispose = () => {
    disposedCount++;
    origDispose();
  };

  // Disposing first handle must NOT prematurely dispose shared atlas
  quadHandle.dispose();
  assert.equal(disposedCount, 0);

  // Disposing last handle must release shared atlas cleanly
  voxelHandle.dispose();
  assert.equal(disposedCount, 1);
});

test('ChunkStreamingManager applies column-level frustum culling, neighbor meshing, and preset radius override', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.tectonics.continents[0];
  const scene = new THREE.Scene();
  const oceanHandle = createWorldOceanMaterial();
  const mgr = new ChunkStreamingManager(world, scene);
  const quad = new WorldQuadtreeTerrain(world, scene, oceanHandle, mgr);

  const groundY = world.getElevationAt(c0.centerX, c0.centerZ);
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.5, 1600);
  cam.position.set(c0.centerX, groundY + 14, c0.centerZ);
  cam.lookAt(c0.centerX + 80, cam.position.y - 6, c0.centerZ);
  cam.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  );

  // Pump streaming + quadtree LOD handoff around continent center down to 16m leaves
  const renderedCounts = { chunks: 0, sections: 0 };
  for (let i = 0; i < 60; i++) {
    mgr.update(c0.centerX, c0.centerZ, 14, frustum, false, {
      x: c0.centerX,
      z: c0.centerZ,
      protectedRadiusChunks: 2,
    });
    quad.update(cam, frustum, false, null, null, 1.0);
    mgr.getRenderedCounts(renderedCounts);
    if (renderedCounts.chunks > 0 && i >= 12) break;
  }

  assert.ok(mgr.stats.loadedChunks > 10);
  assert.ok(renderedCounts.chunks > 0);
  assert.ok(renderedCounts.sections > 0);
  // Some chunks behind the camera must be culled at the columnBox level
  assert.ok(renderedCounts.chunks < mgr.stats.loadedChunks);
  assert.ok(mgr.stats.frustumCulledSections > 0);

  // Neighbor-matched chunk lookup succeeds cleanly
  const cx = Math.floor(c0.centerX / CHUNK_SIZE_X);
  const cz = Math.floor(c0.centerZ / CHUNK_SIZE_Z);
  assert.ok(mgr.getLoadedChunk(cx, cz));

  // Preset stream radius override updates effective stream radius immediately (meters = chunks * 16)
  mgr.setStreamRadiusOverride(3);
  assert.equal(mgr.getEffectiveStreamRadius(false), 3 * CHUNK_SIZE_X);
  mgr.setStreamRadiusOverride(null);
  assert.ok(mgr.getEffectiveStreamRadius(false) >= 5 * CHUNK_SIZE_X);

  quad.dispose();
  mgr.dispose();
  oceanHandle.dispose();
});

test('VegetationStreamingManager reuses NearOccluderUnit pool and respects preset stream/LOD scaling', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.tectonics.continents[0];
  const scene = new THREE.Scene();
  const modStore = new VegetationModificationStore();
  const veg = new VegetationStreamingManager(world, scene, modStore);

  const baseRadius = veg.getEffectiveStreamRadius(false, true);
  assert.ok(baseRadius >= 500);

  veg.setQualityScale(0.75, 0.8);
  assert.ok(veg.getEffectiveStreamRadius(false, true) < baseRadius);

  veg.setQualityScale(1.0, 1.0);

  const groundY = world.getElevationAt(c0.centerX, c0.centerZ);
  const camPos = new THREE.Vector3(c0.centerX, groundY + 8, c0.centerZ);
  const frustum = makePerspectiveFrustum(camPos, new THREE.Vector3(c0.centerX + 50, camPos.y, c0.centerZ));

  for (let i = 0; i < 8; i++) {
    veg.update(i * 0.05, c0.centerX, c0.centerZ, 8, frustum, false, true);
  }
  assert.ok(veg.stats.loadedSuperChunks > 0);

  veg.dispose();
});

test('FaunaRenderer pools species rigs across eviction and re-entry instead of rebuilding', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.tectonics.continents[0];
  const scene = new THREE.Scene();
  const faunaMgr = new FaunaManager(world);
  const faunaRen = new FaunaRenderer(scene);

  const groundA = world.getElevationAt(c0.centerX, c0.centerZ);
  const posA = new THREE.Vector3(c0.centerX, groundA + 12, c0.centerZ);
  const frustumA = makePerspectiveFrustum(posA, new THREE.Vector3(posA.x + 120, posA.y - 6, posA.z));
  const playerA: FaunaPlayerPerception = {
    active: true,
    x: c0.centerX,
    y: groundA,
    z: c0.centerZ,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };

  for (let i = 0; i < 6; i++) {
    faunaMgr.step(0.05, posA.x, posA.z, playerA, i * 0.05, undefined, false);
  }
  faunaRen.update(faunaMgr, posA, frustumA, 1.0, false);
  const initialActive = faunaRen.stats.renderedRigs + faunaRen.stats.frustumCulledRigs;
  assert.ok(initialActive > 0, 'Expected fauna rigs near continent center');

  // Move camera far away inside another continent so active rigs are released into pool
  const c1 = world.tectonics.continents[1] ?? c0;
  const posB = new THREE.Vector3(c1.centerX + 350, 200, c1.centerZ + 350);
  const frustumB = makePerspectiveFrustum(posB, new THREE.Vector3(posB.x + 50, 190, posB.z));
  const playerB: FaunaPlayerPerception = {
    active: true,
    x: posB.x,
    y: 200,
    z: posB.z,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };
  for (let i = 0; i < 4; i++) {
    faunaMgr.step(0.05, posB.x, posB.z, playerB, 2.0 + i * 0.05, undefined, false);
  }
  faunaRen.update(faunaMgr, posB, frustumB, 2.2, false);
  assert.ok((faunaRen.stats.pooledRigs ?? 0) > 0, 'Released rigs should populate species rigPool');

  faunaRen.dispose();
});

test('WorldInlandWaterRenderer partitions inland water into frustum-culled spatial sectors sharing 4 materials', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = new THREE.Scene();
  const inland = new WorldInlandWaterRenderer(world, scene);

  assert.equal(inland.getMaterials().length, 4);
  assert.ok(inland.getSectorMeshCount() > 4, 'Inland water should be partitioned into multiple spatial sectors');

  let waterMeshCount = 0;
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.parent?.name === 'world-inland-water') {
      waterMeshCount++;
      assert.equal(obj.frustumCulled, true);
      assert.ok(obj.geometry.boundingSphere !== null);
    }
  });
  assert.equal(waterMeshCount, inland.getSectorMeshCount());

  inland.dispose();
});
