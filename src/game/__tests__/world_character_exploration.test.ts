import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ThirdPersonWorldCamera } from '../camera/thirdPersonWorldCamera';
import { ChunkStreamingManager, createGeographicVoxelQuery, VoxelColliderQuery } from '../world/chunkSystem';
import {
  createWorldCharacterState,
  findVoxelGroundHeight,
  stepWorldCharacterFixed,
  stepWorldCharacterSubstep,
} from '../world/worldCharacterPhysics';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

function createFlatBoxCollider(
  getTopY: (ix: number, iz: number) => number,
  extraSolid?: (ix: number, iy: number, iz: number) => boolean,
): VoxelColliderQuery {
  return {
    isSolidVoxel(ix: number, iy: number, iz: number): boolean {
      if (extraSolid && extraSolid(ix, iy, iz)) return true;
      return iy <= getTopY(ix, iz);
    },
    getSurfaceElevationAt(wx: number, wz: number): number {
      return getTopY(Math.floor(wx), Math.floor(wz));
    },
  };
}

test('Valid dry walkable spawn finder places character on solid land with clear headroom across seeds', () => {
  for (const seed of [DEFAULT_WORLD_SEED, 'TEST-SEED-42', 'VOLCANIC-ATLAS-99']) {
    const world = new WorldGeographicModel(seed);
    const spawn = world.findCharacterSpawnPoint();
    const sample = world.sampleAt(spawn.x, spawn.z);

    assert.equal(sample.isOcean, false, `Spawn for ${seed} must not be ocean`);
    assert.ok(sample.elevation >= 5, `Spawn elevation for ${seed} should be dry inland (got ${sample.elevation})`);

    const query = createGeographicVoxelQuery(world);
    const ix = Math.floor(spawn.x);
    const iz = Math.floor(spawn.z);
    // Solid voxel sits at iy = spawn.y - 1; feet at spawn.y and head at spawn.y + 1 must be air
    assert.equal(query.isSolidVoxel(ix, spawn.y - 1, iz), true, 'Voxel under feet must be solid');
    assert.equal(query.isSolidVoxel(ix, spawn.y, iz), false, 'Voxel at shin level must be air');
    assert.equal(query.isSolidVoxel(ix, spawn.y + 1, iz), false, 'Voxel at head level must be air');
  }
});

test('Gravity, jumping, airborne fall, and landing transition deterministically across frame rates', () => {
  // Flat floor at iy <= 9 -> walkable topY = 10
  const collider = createFlatBoxCollider(() => 9);

  const runSim = (frameDt: number) => {
    const char = createWorldCharacterState(0.5, 0.5, collider, 0);
    assert.equal(char.y, 10);
    assert.equal(char.isGrounded, true);
    assert.equal(char.animState, 'idle');

    let acc = 0;
    let peakY = char.y;
    const seenStates = new Set<string>();

    // Trigger jump on frame 0
    const res0 = stepWorldCharacterFixed(
      char,
      { forward: 0, right: 0, sprint: false, jumpPressed: true, camForwardX: 0, camForwardZ: -1 },
      frameDt,
      acc,
      collider,
    );
    acc = res0.accumulator;
    seenStates.add(char.animState);

    const totalTime = 1.2;
    const frames = Math.round(totalTime / frameDt);
    for (let f = 0; f < frames; f++) {
      const res = stepWorldCharacterFixed(
        char,
        { forward: 0, right: 0, sprint: false, jumpPressed: false, camForwardX: 0, camForwardZ: -1 },
        frameDt,
        acc,
        collider,
      );
      acc = res.accumulator;
      if (char.y > peakY) peakY = char.y;
      seenStates.add(char.animState);
    }

    return {
      char,
      peakY,
      sawJump: seenStates.has('jump'),
      sawFall: seenStates.has('fall'),
      sawLand: seenStates.has('land'),
    };
  };

  const fast60 = runSim(1 / 60);
  const slowSoftware = runSim(0.12); // ~8 FPS software WebGL pacing

  assert.ok(fast60.peakY >= 11.7 && fast60.peakY <= 12.1, `Expected realistic jump height (~1.88m), got ${fast60.peakY - 10}`);
  assert.ok(Math.abs(fast60.peakY - slowSoftware.peakY) < 0.08, 'Fixed substeps must preserve jump apex at low FPS');
  assert.equal(fast60.sawJump, true);
  assert.equal(fast60.sawFall, true);
  assert.equal(fast60.sawLand, true);
  assert.equal(fast60.char.isGrounded, true);
  assert.equal(fast60.char.y, 10);
  assert.equal(slowSoftware.char.isGrounded, true);
  assert.equal(slowSoftware.char.y, 10);
});

test('Character climbs 1m voxel steps smoothly but is blocked and slides along >=2m sheer cliff walls', () => {
  // Region: x < 4 -> topY = 10; x in [4..7] -> topY = 11 (1m step); x >= 8 -> topY = 14 (4m sheer cliff!)
  const collider = createFlatBoxCollider((ix) => {
    if (ix >= 8) return 13; // topY = 14
    if (ix >= 4) return 10; // topY = 11
    return 9; // topY = 10
  });

  const char = createWorldCharacterState(2.5, 0.5, collider, 0);
  assert.equal(char.y, 10);

  // Walk East (+X) up the 1m voxel step toward the 4m cliff using camForward=(1,0) and forward=1
  for (let i = 0; i < 120; i++) {
    stepWorldCharacterSubstep(
      char,
      { forward: 1, right: 0, sprint: false, jumpPressed: false, camForwardX: 1, camForwardZ: 0 },
      1 / 60,
      collider,
    );
  }

  // Must have climbed onto y=11, and stopped outside cliff wall at x <= 8 - radius + epsilon
  assert.equal(char.y, 11, 'Character should step up 1m voxel ledge cleanly');
  assert.ok(char.x > 4.5 && char.x <= 8 - char.radius + 0.02, `Cliff at x=8 should block penetration, x=${char.x}`);

  // Diagonal NE movement against cliff should slide freely along Z while blocked in X
  const zBeforeSlide = char.z;
  for (let i = 0; i < 45; i++) {
    stepWorldCharacterSubstep(
      char,
      { forward: 1, right: 1, sprint: true, jumpPressed: false, camForwardX: 1, camForwardZ: 0 },
      1 / 60,
      collider,
    );
  }
  assert.ok(char.z > zBeforeSlide + 2.5, 'Character should slide smoothly along cliff wall in Z');
  assert.ok(char.x <= 8 - char.radius + 0.02, 'Character must remain outside cliff wall after sliding');
});

test('Character walks seamlessly across real world 16x16 chunk borders and respects camera-relative WASD + sprint', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const collider = createGeographicVoxelQuery(world);
  const spawn = world.findCharacterSpawnPoint();

  // Position character near chunk border x = 16*k - 1.5
  const nearBorderX = Math.floor(spawn.x / 16) * 16 + 14.5;
  const char = createWorldCharacterState(nearBorderX, spawn.z, collider, 0);
  const startX = char.x;

  // Move East (+X) across chunk boundary x = +16 while sprinting
  for (let i = 0; i < 60; i++) {
    stepWorldCharacterSubstep(
      char,
      { forward: 1, right: 0, sprint: true, jumpPressed: false, camForwardX: 1, camForwardZ: 0 },
      1 / 60,
      collider,
    );
  }

  assert.ok(char.x > startX + 4.0, 'Sprinting should cross 16m chunk boundary cleanly');
  assert.equal(char.animState, 'run');
  const expectedGround = findVoxelGroundHeight(char.x, char.z, char.y, char.radius, collider);
  assert.ok(Math.abs(char.y - expectedGround) < 0.05, 'Character feet must track real world voxel ground across chunk edge');
});

test('ThirdPersonWorldCamera orbits 360 degrees, clamps pitch/zoom, and pulls forward when blocked by voxel cliff', () => {
  // Flat floor at topY = 10, plus a tall wall at z >= 3.0 (blocking camera behind player when facing North -Z)
  const collider = createFlatBoxCollider((_ix, iz) => (iz >= 3 ? 18 : 9));
  const tpCam = new ThirdPersonWorldCamera();
  tpCam.snapToCharacter(0.5, 10, 0.5, 0); // Looking North (-Z), so camera sits South (+Z at z ~ 6.7)

  // Step camera so obstruction avoidance detects wall at z = 3.0
  let pose = tpCam.getLastPose();
  for (let i = 0; i < 45; i++) {
    pose = tpCam.update(1 / 60, 0.5, 10, 0.5, collider);
  }

  assert.ok(
    pose.effectiveDistance < 3.2,
    `Camera should pull inward before wall at z=3 (effectiveDistance=${pose.effectiveDistance})`,
  );
  assert.ok(pose.z < 3.05, `Camera must not clip inside mountain/wall at z>=3 (z=${pose.z})`);

  // Test unbounded 360-degree horizontal rotation and clamped vertical pitch
  tpCam.rotateByPixels(2000, -1000);
  for (let i = 0; i < 45; i++) {
    pose = tpCam.update(1 / 60, 0.5, 10, 0.5, collider);
  }
  assert.ok(Math.abs(tpCam.getYawDeg()) > 360, 'Horizontal orbit must rotate freely beyond 360 degrees');
  assert.ok(tpCam.getPitchDeg() <= 22.1 && tpCam.getPitchDeg() >= -62.1, 'Vertical pitch must stay within natural limits');

  // Zoom clamp check
  for (let i = 0; i < 30; i++) tpCam.zoomByWheel(120);
  assert.equal(tpCam.getTargetDistance(), 14.0);
  for (let i = 0; i < 30; i++) tpCam.zoomByWheel(-120);
  assert.equal(tpCam.getTargetDistance(), 3.0);
});

test('ThirdPersonWorldCamera preserves distance over gentle 1m slope behind character without ground clipping', () => {
  // Character stands at y=10 (top of iy=9); 2m behind (+Z) ground rises gently by 1m to iy=10 (topY=11)
  const gentleSlopeCollider = createFlatBoxCollider((_ix, iz) => (iz >= 3 ? 10 : 9));
  const tpCam = new ThirdPersonWorldCamera();
  tpCam.snapToCharacter(0.5, 10, 0.5, 0);

  // Orbit slightly upward toward horizontal (+4 deg pitch) while looking over gentle 1m rise
  tpCam.rotateByPixels(150, -105);
  let pose = tpCam.getLastPose();
  for (let i = 0; i < 50; i++) {
    pose = tpCam.update(1 / 60, 0.5, 10, 0.5, gentleSlopeCollider);
  }

  assert.ok(
    pose.effectiveDistance >= 5.5,
    `Gentle 1m slope should not collapse 3P camera distance (got ${pose.effectiveDistance})`,
  );
  assert.equal(
    gentleSlopeCollider.isSolidVoxel(Math.floor(pose.x), Math.floor(pose.y), Math.floor(pose.z)),
    false,
    'Camera position must stay in clear air above ground voxels',
  );
});

test('ChunkStreamingManager preloads patch synchronously and prevents unloading pinned chunks around character', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const scene = new THREE.Scene();
  const streamer = new ChunkStreamingManager(world, scene);
  const frustum = new THREE.Frustum();
  const proj = new THREE.PerspectiveCamera(56, 1.6, 0.25, 1000);
  proj.position.set(spawn.x, spawn.y + 4, spawn.z + 6);
  proj.lookAt(spawn.x, spawn.y + 1.5, spawn.z);
  proj.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(proj.projectionMatrix, proj.matrixWorldInverse));

  streamer.preloadPatchSync(spawn.x, spawn.z, 2);
  assert.ok(streamer.getVoxelChunksLoadedCount() >= 25, '5x5 spawn patch must load synchronously');

  // Even when high camera altitude would normally unload chunks, active pin keeps character chunks loaded
  streamer.update(spawn.x + 500, spawn.z + 500, 900, frustum, false, {
    x: spawn.x,
    z: spawn.z,
    protectedRadiusChunks: 3,
  });

  const cx = Math.floor(spawn.x / 16);
  const cz = Math.floor(spawn.z / 16);
  assert.equal(
    streamer.isRegionFullyLoaded(cx * 16, cz * 16, 16),
    true,
    'Chunk directly under pinned character must stay loaded and never unload prematurely',
  );

  streamer.dispose();
});
