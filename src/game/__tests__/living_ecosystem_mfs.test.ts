import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { getExternalAssetById } from '../assets/assetRegistry';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { parseMfsText } from '../assets/mfsParser';
import { FaunaManager } from '../fauna/faunaAI';
import { ALL_FAUNA_SPECIES, FAUNA_CATALOG } from '../fauna/faunaCatalog';
import {
  computeActivityWeight,
  computeTargetDetection,
  evaluateHabitatSuitability,
  evaluateSpeciesRelation,
  FAUNA_ECOLOGY_PROFILES,
  updateBiologicalNeeds,
} from '../fauna/faunaEcology';
import { FAUNA_REGION_SIZE, faunaRegionKey } from '../fauna/faunaPopulation';
import {
  buildFaunaRigFromMfs,
  createFaunaResourceCache,
  tryBuildFaunaRig,
  updateFaunaRigAnimation,
} from '../rendering/faunaModels';
import { FaunaRenderer } from '../rendering/faunaRenderer';
import { compileMfsCreatureTemplate } from '../rendering/mfsCreatureRigBuilder';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

const ROOT_DIR = process.cwd();

const NO_PLAYER = {
  active: false,
  x: 0,
  y: 0,
  z: 0,
  speed: 0,
  isAttacking: false,
  isUnderwater: false,
} as const;

function registerAllCreatureMfsAssets(): void {
  for (const sp of ALL_FAUNA_SPECIES) {
    const record = getExternalAssetById(sp.assetId);
    assert.ok(record, `Missing AssetRegistry record for creature ${sp.id} (${sp.assetId})`);
    const relPath = record.originalPath.replace(/^\/+/, '');
    const fullPath = path.join(ROOT_DIR, 'public', relPath);
    assert.ok(fs.existsSync(fullPath), `Missing MFS file on disk: ${fullPath}`);
    const parsed = parseMfsText(fs.readFileSync(fullPath, 'utf8'));
    externalAssetLoader.registerParsedMfs(record.id, parsed);
  }
}

test('All 17 fauna species map to valid MYTHFORGE_MFS v1.4.0 files with articulated joints and zero procedural fallbacks', () => {
  externalAssetLoader.clearParsedMfsCache();
  const emptyCache = createFaunaResourceCache();
  try {
    // Zero silent fallback: missing parsed MFS returns null instead of primitive shapes
    assert.equal(tryBuildFaunaRig('meadow_stag', emptyCache, 1), null);
    assert.equal(tryBuildFaunaRig('timber_wolf', emptyCache, 1), null);
  } finally {
    emptyCache.disposeAll();
  }

  registerAllCreatureMfsAssets();
  const loadedCache = createFaunaResourceCache();
  try {
    for (const sp of ALL_FAUNA_SPECIES) {
      const parsed = externalAssetLoader.getCachedParsedMfsSync(sp.assetId);
      assert.ok(parsed, `Expected parsed MFS for ${sp.id}`);
      assert.equal(parsed.format, 'MYTHFORGE_MFS');
      assert.equal(parsed.version, '1.4.0');
      assert.ok(parsed.expandedVoxels.length >= 16, `${sp.id} has too few voxels`);
      assert.ok(parsed.joints.length >= 2, `${sp.id} must have articulated joints`);

      const template = compileMfsCreatureTemplate(parsed, sp.id, sp.domain);
      assert.ok(template.totalTriangles > 0, `${sp.id} compiled 0 triangles`);
      assert.ok(template.materials.length >= 1, `${sp.id} missing materials`);
      template.dispose();

      const rig = buildFaunaRigFromMfs(sp.id, parsed, loadedCache, 1.0);
      assert.ok(rig, `Expected valid MFS rig for ${sp.id}`);
      assert.equal(rig.root.userData.mfsSource, true);
      assert.ok(rig.jointsById.size >= 2);

      const box = new THREE.Box3().setFromObject(rig.root);
      if (sp.domain === 'terrestrial' || sp.domain === 'flying') {
        assert.ok(
          Math.abs(box.min.y) < 0.05,
          `${sp.id} min.y=${box.min.y} must be grounded near 0`,
        );
      } else {
        // Aquatic creatures center vertically around body centerline
        assert.ok(box.min.y < 0 && box.max.y > 0, `${sp.id} should be vertically centered`);
      }

      // Exercise articulated joint animation across core states
      const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
      const mgr = new FaunaManager(world);
      const actor = mgr.spawnActorNear(sp.id, 0, 0);
      updateFaunaRigAnimation(rig, actor, 1.2);
      actor.state = sp.domain === 'flying' ? 'dive' : 'forage';
      updateFaunaRigAnimation(rig, actor, 2.4);
      actor.alive = false;
      updateFaunaRigAnimation(rig, actor, 3.0);
    }
  } finally {
    loadedCache.disposeAll();
  }
});

test('FaunaRenderer strictly refuses primitive fallbacks when MFS is absent and renders all rigs once loaded', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const mgr = new FaunaManager(world);
  const stag = mgr.spawnActorNear('meadow_stag', cont.centerX + 8, cont.centerZ + 8);
  mgr.step(0.05, stag.x, stag.z, NO_PLAYER, 0.2);

  const scene = new THREE.Scene();
  const renderer = new FaunaRenderer(scene);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 300);
  camera.position.set(stag.x, stag.y + 4, stag.z + 12);
  camera.lookAt(stag.x, stag.y, stag.z);
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );

  try {
    // 1. Without loaded MFS cache: 0 rigs built, counted as pendingMfsCount
    externalAssetLoader.clearParsedMfsCache();
    renderer.update(mgr, camera.position, frustum, 0.2, false);
    assert.equal(renderer.stats.renderedRigs, 0);
    assert.ok(renderer.stats.pendingMfsCount >= 1);
    assert.ok(renderer.stats.missingMfsSpecies.includes('meadow_stag'));

    // 2. Register MFS assets: stag & neighbors render with 0 missing species
    registerAllCreatureMfsAssets();
    renderer.setDebugOverlayEnabled(true);
    renderer.update(mgr, camera.position, frustum, 0.4, false);
    assert.ok(renderer.stats.renderedRigs >= 1);
    assert.equal(renderer.stats.missingMfsSpecies.length, 0);
    assert.equal(renderer.getTemplateStats('meadow_stag').loaded, true);
  } finally {
    renderer.dispose();
  }
});

test('Day/Night circadian schedule, biological needs, FOV+hearing perception, and species relations behave realistically', () => {
  const diurnalNoon = computeActivityWeight('diurnal', 0.5);
  const diurnalMidnight = computeActivityWeight('diurnal', 0.0);
  const nocturnalMidnight = computeActivityWeight('nocturnal', 0.0);
  const crepuscularDawn = computeActivityWeight('crepuscular', 0.27);
  const crepuscularMidnight = computeActivityWeight('crepuscular', 0.0);

  assert.ok(diurnalNoon > diurnalMidnight * 2);
  assert.ok(nocturnalMidnight > diurnalMidnight * 2);
  assert.ok(crepuscularDawn > crepuscularMidnight * 2);

  assert.equal(evaluateSpeciesRelation('timber_wolf', 'meadow_stag'), 'prey');
  assert.equal(evaluateSpeciesRelation('meadow_stag', 'timber_wolf'), 'predator');
  assert.equal(evaluateSpeciesRelation('timber_wolf', 'timber_wolf'), 'pack_ally');
  assert.equal(evaluateSpeciesRelation('meadow_stag', 'meadow_stag'), 'herd_ally');

  const suitDry = evaluateHabitatSuitability('river_trout', 'arid_scrub', 0.8, 0.2, false);
  const suitRiver = evaluateHabitatSuitability('river_trout', 'grassland', 0.45, 2.2, false);
  assert.equal(suitDry, 'unsuitable');
  assert.equal(suitRiver, 'preferred');

  // FOV vs behind-hearing check for wolf
  const wolfProfile = FAUNA_ECOLOGY_PROFILES.timber_wolf;
  const frontSense = computeTargetDetection(0, 0, 0, wolfProfile, 0, 20, 0, 0.5);
  const backFarSense = computeTargetDetection(0, 0, 0, wolfProfile, 0, -20, 0, 0.5);
  const backCloseNoiseSense = computeTargetDetection(0, 0, 0, wolfProfile, 0, -17, 4.5, 0.5);
  assert.equal(frontSense.bySight, true);
  assert.equal(backFarSense.detected, false);
  assert.equal(backCloseNoiseSense.byHearing, true);

  // Needs progression & relief
  const needs = { hunger: 75, thirst: 80, fatigue: 72, fear: 0, territorialStress: 0 };
  const personality = { boldness: 0.5, curiosity: 0.5, metabolism: 1.0 };
  updateBiologicalNeeds(needs, personality, 'forage', 2.0, 0.9, false);
  assert.ok(needs.hunger < 60, 'Foraging relieves hunger');
  updateBiologicalNeeds(needs, personality, 'drink', 2.0, 0.9, false);
  assert.ok(needs.thirst < 55, 'Drinking relieves thirst');
  updateBiologicalNeeds(needs, personality, 'rest', 2.0, 0.9, false);
  assert.ok(needs.fatigue < 50, 'Resting relieves fatigue');
});

test('Ecosystem scenarios: deer herd alarm propagation, wolf pack chase & abort, boar/bear territorial defense, and eagle dive stoop', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const baseX = cont.centerX;
  const baseZ = cont.centerZ;

  // 1. Deer herd alarm propagation
  {
    const mgr = new FaunaManager(world);
    const stagA = mgr.spawnActorNear('meadow_stag', baseX, baseZ, { groupId: 'herd_test' });
    const stagB = mgr.spawnActorNear('meadow_stag', baseX + 5, baseZ + 2, { groupId: 'herd_test' });
    const wolf = mgr.spawnActorNear('timber_wolf', baseX - 18, baseZ, { yaw: Math.PI * 0.5 });
    assert.ok(wolf);

    mgr.step(0.05, baseX, baseZ, NO_PLAYER, 1.0);
    mgr.damageActor(stagA.id, 10, baseX - 3, baseZ);
    assert.equal(stagA.state, 'flee');
    assert.equal(stagB.state, 'flee', 'Herd alarm should trigger fleeing in nearby herd mate');
  }

  // 2. Wolf chase abort when target pulls far outside chase/home range
  {
    const mgr = new FaunaManager(world);
    const wolf = mgr.spawnActorNear('timber_wolf', baseX, baseZ);
    for (let i = 0; i < 40; i++) {
      mgr.step(
        0.05,
        baseX,
        baseZ,
        {
          active: true,
          x: wolf.x + 8,
          y: wolf.y,
          z: wolf.z,
          speed: 6,
          isAttacking: false,
          isUnderwater: false,
        },
        2.0 + i * 0.05,
      );
    }
    assert.equal(wolf.state, 'hunt');
    // Force long chase distance/elapsed -> abort back toward home
    wolf.chaseElapsed = 18;
    mgr.step(
      0.05,
      baseX,
      baseZ,
      {
        active: true,
        x: wolf.x + 12,
        y: wolf.y,
        z: wolf.z,
        speed: 6,
        isAttacking: false,
        isUnderwater: false,
      },
      5.0,
    );
    assert.equal(wolf.state, 'wander', 'Wolf should abort exhausted long chase back to home territory');
  }

  // 3. Territorial warning -> defend charge (Brown Bear & Wild Boar)
  {
    const mgr = new FaunaManager(world);
    const bear = mgr.spawnActorNear('brown_bear', baseX, baseZ);
    const boar = mgr.spawnActorNear('wild_boar', baseX + 18, baseZ);
    mgr.step(
      0.05,
      baseX,
      baseZ,
      {
        active: true,
        x: bear.x + 5,
        y: bear.y,
        z: bear.z,
        speed: 0,
        isAttacking: false,
        isUnderwater: false,
      },
      1.0,
    );
    assert.equal(bear.state, 'defend');

    mgr.step(
      0.05,
      baseX + 18,
      baseZ,
      {
        active: true,
        x: boar.x + 4,
        y: boar.y,
        z: boar.z,
        speed: 0,
        isAttacking: false,
        isUnderwater: false,
      },
      1.5,
    );
    assert.equal(boar.state, 'defend');
  }

  // 4. Eagle 3D flight detects hare below and executes dive stoop
  {
    const mgr = new FaunaManager(world);
    const hare = mgr.spawnActorNear('meadow_hare', baseX, baseZ);
    const eagle = mgr.spawnActorNear('highland_eagle', baseX, baseZ + 6);
    eagle.needs.hunger = 60;
    const startEagleY = eagle.y;
    for (let i = 0; i < 15; i++) {
      mgr.step(0.05, hare.x, hare.z, NO_PLAYER, 1.0 + i * 0.05);
    }
    assert.ok(
      eagle.state === 'dive' || eagle.y < startEagleY,
      `Eagle should spot hare and initiate 3D dive stoop (state=${eagle.state}, y=${eagle.y} vs ${startEagleY})`,
    );
  }
});

test('4-tier region persistence saves surviving actors to cache and prevents duplicates or dead creature respawn', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const cont = world.tectonics.continents[0];
  const mgr = new FaunaManager(world);

  const rx = Math.floor(cont.centerX / FAUNA_REGION_SIZE);
  const rz = Math.floor(cont.centerZ / FAUNA_REGION_SIZE);
  const targetKey = faunaRegionKey(rx, rz);

  const customActor = mgr.spawnActorNear('meadow_stag', cont.centerX + 4, cont.centerZ + 4, {
    hunger: 66,
  });
  mgr.step(0.05, cont.centerX, cont.centerZ, NO_PLAYER, 1.0);

  // Damage but keep alive, and also spawn+kill another actor
  mgr.damageActor(customActor.id, 15, cont.centerX, cont.centerZ);
  const savedHp = customActor.hp;
  const killedActor = mgr.spawnActorNear('meadow_hare', cont.centerX + 6, cont.centerZ + 6);
  mgr.damageActor(killedActor.id, 999, cont.centerX, cont.centerZ);
  assert.equal(killedActor.alive, false);

  // Pan far away so targetKey unloads to ecologicalRegionCache
  mgr.step(0.05, cont.centerX + 600, cont.centerZ + 600, NO_PLAYER, 5.0);
  assert.ok(mgr.getPersistedRegionCacheSize() >= 1, `Expected cached unloaded regions`);
  assert.equal(mgr.getActorById(customActor.id), undefined, 'Unloaded actor should not stay active');

  // Pan back to original region: surviving actor returns with saved HP, killed actor stays dead, zero duplicates
  mgr.step(0.05, cont.centerX, cont.centerZ, NO_PLAYER, 10.0);
  const restored = mgr.getActorById(customActor.id);
  assert.ok(restored, `Expected ${customActor.id} to be restored from ${targetKey} cache`);
  assert.equal(restored.hp, savedHp);
  assert.equal(mgr.getActorById(killedActor.id), undefined, 'Killed creature must not resurrect on reload');

  const seen = new Set<string>();
  for (const a of mgr.getAllActors()) {
    assert.equal(seen.has(a.id), false, `Duplicate actor ID after region restore: ${a.id}`);
    seen.add(a.id);
  }
});
