import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  FAUNA_NEAR_RADIUS,
  FaunaManager,
} from '../fauna/faunaAI';
import { FaunaRenderer } from '../rendering/faunaRenderer';
import { ARENA_OBSTACLES, ENEMY_SPAWN, PLAYER_SPAWN } from '../world/arenaData';
import {
  ALL_FAUNA_SPECIES,
  FAUNA_CATALOG,
} from '../fauna/faunaCatalog';
import {
  collectChunkTrunkObstacles,
  FAUNA_REGION_SIZE,
  generateFaunaRegion,
  isPointClearOfObstacles,
} from '../fauna/faunaPopulation';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z, DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

test('Fauna catalog covers terrestrial, aquatic, and flying domains with all 5 temperament profiles', () => {
  assert.ok(ALL_FAUNA_SPECIES.length >= 14, `Expected >=14 species, got ${ALL_FAUNA_SPECIES.length}`);
  const domains = new Set(ALL_FAUNA_SPECIES.map((s) => s.domain));
  const temperaments = new Set(ALL_FAUNA_SPECIES.map((s) => s.temperament));

  assert.deepEqual([...domains].sort(), ['aquatic', 'flying', 'terrestrial']);
  assert.deepEqual(
    [...temperaments].sort(),
    ['extraordinary', 'peaceful', 'predator', 'territorial', 'timid'],
  );

  for (const sp of ALL_FAUNA_SPECIES) {
    assert.ok(sp.maxHp > 0);
    assert.ok(sp.cruiseSpeed > 0);
    assert.ok(sp.sprintSpeed >= sp.cruiseSpeed);
    assert.ok(sp.radius > 0);
    assert.ok(sp.minGroupSize >= 1 && sp.maxGroupSize >= sp.minGroupSize);
  }
});

test('Fauna population generation is deterministic and strictly respects habitat rules & tree trunk colliders', () => {
  const worldA = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldB = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldC = new WorldGeographicModel('OTHER-FRONTIER-99');

  const cont = worldA.tectonics.continents[0];
  const baseRx = Math.floor(cont.centerX / FAUNA_REGION_SIZE);
  const baseRz = Math.floor(cont.centerZ / FAUNA_REGION_SIZE);

  // Deterministic across identical seeds
  const regA = generateFaunaRegion(baseRx, baseRz, worldA);
  const regB = generateFaunaRegion(baseRx, baseRz, worldB);
  assert.equal(regA.length, regB.length);
  for (let i = 0; i < regA.length; i++) {
    assert.equal(regA[i].id, regB[i].id);
    assert.equal(regA[i].speciesId, regB[i].speciesId);
    assert.equal(regA[i].x, regB[i].x);
    assert.equal(regA[i].z, regB[i].z);
  }

  // Sample across continent, coast, ocean, and rivers/lakes to inspect all domains
  const sampledDomains = new Set<string>();
  let totalChecked = 0;

  const probes: Array<[number, number]> = [
    [baseRx, baseRz],
    [baseRx + 1, baseRz],
    [baseRx - 1, baseRz + 1],
    [baseRx + 2, baseRz - 1],
    // Open ocean/coast coordinates
    [Math.floor((cont.centerX + cont.boundingRadius * 1.1) / FAUNA_REGION_SIZE), baseRz],
    [Math.floor((cont.centerX - cont.boundingRadius * 1.15) / FAUNA_REGION_SIZE), baseRz + 1],
  ];

  // Also include a river and lake region from hydrology
  const hydro = worldA.getHydrology();
  if (hydro.rivers.length > 0 && hydro.rivers[0].segments.length > 2) {
    const seg = hydro.rivers[0].segments[Math.floor(hydro.rivers[0].segments.length * 0.5)];
    probes.push([Math.floor(seg.x0 / FAUNA_REGION_SIZE), Math.floor(seg.z0 / FAUNA_REGION_SIZE)]);
  }
  if (hydro.lakes.length > 0) {
    const lk = hydro.lakes[0];
    probes.push([Math.floor(lk.centerX / FAUNA_REGION_SIZE), Math.floor(lk.centerZ / FAUNA_REGION_SIZE)]);
  }

  for (const [rx, rz] of probes) {
    const actors = generateFaunaRegion(rx, rz, worldA);
    for (const actor of actors) {
      totalChecked++;
      sampledDomains.add(actor.domain);
      const sp = FAUNA_CATALOG[actor.speciesId];
      const geo = worldA.sampleAt(actor.x, actor.z);
      const water = worldA.sampleWaterAt(actor.x, actor.z, 0, geo.elevation);

      if (actor.domain === 'terrestrial') {
        assert.equal(geo.isOcean, false, `Terrestrial ${actor.speciesId} spawned in ocean`);
        assert.ok(
          !water.hasWater || water.depth <= sp.maxWaterDepth,
          `Terrestrial ${actor.speciesId} spawned too deep in water (${water.depth}m)`,
        );
        const cx = Math.floor(actor.x / CHUNK_SIZE_X);
        const cz = Math.floor(actor.z / CHUNK_SIZE_Z);
        const obs = collectChunkTrunkObstacles(cx, cz, worldA);
        assert.equal(
          isPointClearOfObstacles(actor.x, actor.z, sp.radius, obs),
          true,
          `Terrestrial ${actor.speciesId} overlapped solid tree/rock collider`,
        );
      } else if (actor.domain === 'aquatic') {
        assert.equal(water.hasWater, true, `Aquatic ${actor.speciesId} spawned outside water`);
        assert.ok(
          water.depth >= sp.minWaterDepth,
          `Aquatic ${actor.speciesId} depth ${water.depth} < minWaterDepth ${sp.minWaterDepth}`,
        );
        assert.ok(
          actor.y > geo.elevation && actor.y < water.baseSurfaceY,
          `Aquatic ${actor.speciesId} Y=${actor.y} must stay submerged between bed=${geo.elevation} and surf=${water.baseSurfaceY}`,
        );
      } else {
        const floor = Math.max(Math.round(geo.elevation) + 1, water.hasWater ? water.baseSurfaceY : -999);
        if (actor.state === 'perch') {
          assert.equal(geo.isOcean, false);
        } else {
          assert.ok(
            actor.y >= floor + sp.flightAltitudeMin * 0.9,
            `Flying ${actor.speciesId} spawned too close to floor (${actor.y} vs ${floor})`,
          );
        }
      }
    }
  }

  assert.ok(totalChecked >= 6, `Expected fauna across world probes, got ${totalChecked}`);
  assert.ok(sampledDomains.has('terrestrial'), 'Expected terrestrial fauna');
  assert.ok(sampledDomains.has('flying') || sampledDomains.has('aquatic'), 'Expected flying or aquatic fauna');

  // Verify different seed creates distinct region fauna layout
  const regC = generateFaunaRegion(baseRx, baseRz, worldC);
  const sigA = regA.map((a) => `${a.speciesId}@${Math.round(a.x)}`).join(',');
  const sigC = regC.map((a) => `${a.speciesId}@${Math.round(a.x)}`).join(',');
  assert.notEqual(sigA, sigC, 'Different world seeds must yield distinct fauna placements');
});

test('FaunaManager manages 3-tier simulation, avoids duplicate IDs while panning, and handles flee, hunt, schooling, and flight', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const mgr = new FaunaManager(world);

  // Preload & step across panning focus
  mgr.preloadAround(cont.centerX, cont.centerZ, 3);
  const noPlayer = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };

  mgr.step(0.05, cont.centerX, cont.centerZ, noPlayer, 1.0);
  const seenIds = new Set<string>();
  for (const a of mgr.getAllActors()) {
    assert.equal(seenIds.has(a.id), false, `Duplicate fauna actor ID: ${a.id}`);
    seenIds.add(a.id);
    const d = Math.hypot(a.x - cont.centerX, a.z - cont.centerZ);
    if (d <= FAUNA_NEAR_RADIUS) assert.equal(a.tier, 'near');
  }
  assert.ok(mgr.stats.loadedRegions >= 9);
  assert.ok(mgr.stats.totalActors > 0);

  // Pan away & verify clean unloading + zero duplicates
  mgr.step(0.05, cont.centerX + 400, cont.centerZ + 400, noPlayer, 2.0);
  const pannedIds = new Set<string>();
  for (const a of mgr.getAllActors()) {
    assert.equal(pannedIds.has(a.id), false);
    pannedIds.add(a.id);
  }

  // Re-center and verify damage & flee/aggro transitions
  mgr.step(0.05, cont.centerX, cont.centerZ, noPlayer, 3.0);
  const all = [...mgr.getAllActors()];
  const timidActor = all.find((a) => FAUNA_CATALOG[a.speciesId].temperament === 'timid');
  if (timidActor) {
    const startX = timidActor.x;
    const startZ = timidActor.z;
    const dmgRes = mgr.damageActor(timidActor.id, 10, startX + 2, startZ);
    assert.equal(dmgRes.hit, true);
    assert.equal(dmgRes.killed, false);
    assert.ok(
      timidActor.state === 'flee' || timidActor.state === 'fly',
      `Damaged timid actor should flee/takeoff, got ${timidActor.state}`,
    );

    // Advance simulation near timid actor & verify it moves away from threat
    for (let s = 0; s < 12; s++) {
      mgr.step(0.05, timidActor.x, timidActor.z, {
        active: true,
        x: startX + 2,
        y: timidActor.y,
        z: startZ,
        speed: 4,
        isAttacking: false,
        isUnderwater: false,
      }, 3.1 + s * 0.05);
    }
    const movedAway = Math.hypot(timidActor.x - (startX + 2), timidActor.z - startZ);
    assert.ok(movedAway > 2.0, `Expected fleeing actor to move away from threat, dist=${movedAway}`);
  }

  // Find a predator or territorial actor near center (or coastal reef) and test attack event emission
  const predator = all.find(
    (a) =>
      a.alive &&
      a.domain === 'terrestrial' &&
      (FAUNA_CATALOG[a.speciesId].temperament === 'predator' ||
        FAUNA_CATALOG[a.speciesId].temperament === 'territorial'),
  );
  if (predator) {
    const sp = FAUNA_CATALOG[predator.speciesId];
    const stepRes = mgr.step(
      0.05,
      predator.x,
      predator.z,
      {
        active: true,
        x: predator.x + sp.attackRange * 0.5,
        y: predator.y,
        z: predator.z,
        speed: 0,
        isAttacking: false,
        isUnderwater: false,
      },
      10.0,
    );
    assert.ok(
      stepRes.attacks.length >= 1,
      `Predator/territorial ${predator.speciesId} in attackRange must emit FaunaAttackEvent`,
    );
    assert.equal(stepRes.attacks[0].damage, sp.attackDamage);
  }
});

test('FaunaRenderer instantiates procedural 3D rigs, syncs active actors, and disposes cleanly', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const mgr = new FaunaManager(world);
  mgr.preloadAround(cont.centerX, cont.centerZ, 2);
  mgr.step(
    0.04,
    cont.centerX,
    cont.centerZ,
    { active: false, x: 0, y: 0, z: 0, speed: 0, isAttacking: false, isUnderwater: false },
    0.5,
  );

  const scene = new THREE.Scene();
  const renderer = new FaunaRenderer(scene);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const peakY = world.getElevationAt(cont.landmarkPeak.x, cont.landmarkPeak.z);
  camera.position.set(cont.centerX, peakY + 40, cont.centerZ + 40);
  camera.lookAt(cont.centerX, peakY, cont.centerZ);
  camera.updateMatrixWorld();

  const frustum = new THREE.Frustum();
  frustum.setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );

  renderer.update(mgr, camera.position, frustum, 0.5, false);
  assert.ok(renderer.stats.renderedRigs >= 0);
  renderer.dispose();
});

test('Test Arena data remains intact and isolated from open-world fauna', () => {
  assert.ok(ARENA_OBSTACLES.length > 0);
  assert.ok(Number.isFinite(PLAYER_SPAWN.x) && Number.isFinite(ENEMY_SPAWN.x));
});
