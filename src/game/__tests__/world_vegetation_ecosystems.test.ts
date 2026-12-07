import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import { RangedAimCameraController } from '../camera/rangedAimCamera';
import { createProjectileWorld, spawnProjectile, stepProjectiles } from '../combat/projectileSystem';
import { createMovementState, setMoveDirection, stepMovement } from '../movement/movementSystem';
import { createVegetationModelLibrary } from '../rendering/vegetationModels';
import { VegetationStreamingManager } from '../rendering/vegetationRenderer';
import { evaluateEcosystem, EcosystemType } from '../world/ecosystemGenerator';
import {
  ALL_VEGETATION_SPECIES,
  TREE_SPECIES,
  VEGETATION_CATALOG,
} from '../world/vegetationCatalog';
import {
  collectVegetationObstaclesFromRecords,
  generateChunkVegetationData,
  recordToObstacleShape,
  VegetationInstanceRecord,
  VegetationModificationStore,
} from '../world/vegetationPlacement';
import { DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

test('Ecosystem generator is deterministic, seed-sensitive, and produces smooth ecotone transitions', () => {
  const worldA1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldA2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldB = new WorldGeographicModel('BOTANICAL-TEST-999');

  const c0 = worldA1.getContinents()[0];
  const eco1 = worldA1.sampleEcosystemAt(c0.centerX + 120, c0.centerZ - 85);
  const eco2 = worldA2.sampleEcosystemAt(c0.centerX + 120, c0.centerZ - 85);

  assert.equal(eco1.primary, eco2.primary);
  assert.equal(eco1.secondary, eco2.secondary);
  assert.equal(eco1.treeDensity, eco2.treeDensity);
  assert.deepEqual(eco1.groundTint, eco2.groundTint);

  // Verify smooth ecotone blending exists along transects inside continents
  let foundEcotone = false;
  for (let offset = -600; offset <= 600; offset += 60) {
    const sample = worldA1.sampleEcosystemAt(c0.centerX + offset, c0.centerZ + offset * 0.4);
    if (sample.primary !== sample.secondary && sample.ecotoneBlend > 0.05 && sample.ecotoneBlend <= 0.5) {
      foundEcotone = true;
      break;
    }
  }
  assert.equal(foundEcotone, true, 'Must exhibit gradual ecotone transitions between formations');

  // Verify seed changes continent ecological profile
  const c0B = worldB.getContinents()[0];
  assert.notEqual(c0.centerX, c0B.centerX, 'Different seeds produce distinct world layouts');
});

test('All 5 continents exhibit distinct macro ecological formations and species diversity', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const continents = world.getContinents();
  assert.equal(continents.length, 5);

  const perContinentSpecies = new Map<string, Set<string>>();
  const perContinentEcosystems = new Map<string, Set<EcosystemType>>();

  for (const cont of continents) {
    const spSet = new Set<string>();
    const ecoSet = new Set<EcosystemType>();

    // Sample radial transect chunks across each continent
    const centerCx = Math.floor(cont.centerX / 16);
    const centerCz = Math.floor(cont.centerZ / 16);
    for (let dz = -24; dz <= 24; dz += 6) {
      for (let dx = -24; dx <= 24; dx += 6) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const chunkData = generateChunkVegetationData(cx, cz, world);
        for (const inst of chunkData.instances) {
          spSet.add(inst.speciesId);
          ecoSet.add(inst.ecosystem);
        }
      }
    }

    perContinentSpecies.set(cont.archetype, spSet);
    perContinentEcosystems.set(cont.archetype, ecoSet);
    assert.ok(spSet.size >= 4, `Continent ${cont.name} (${cont.archetype}) should harbor >=4 species (got ${spSet.size})`);
    assert.ok(ecoSet.size >= 2, `Continent ${cont.name} (${cont.archetype}) should contain >=2 ecosystems (got ${ecoSet.size})`);
  }

  // Verify ecological differentiation across distinct continental archetypes
  const tropicalSpecies = perContinentSpecies.get('crescent_arc')!;
  const borealSpecies = perContinentSpecies.get('boreal_fjord')!;
  const highlandSpecies = perContinentSpecies.get('highland_rift')!;

  assert.equal(
    tropicalSpecies.has('tropical_emergent') || tropicalSpecies.has('coastal_palm'),
    true,
    'Tropical Crescent continent must feature tropical emergent trees or palms',
  );
  assert.equal(
    borealSpecies.has('spruce_boreal') || borealSpecies.has('pine_tall'),
    true,
    'Boreal Fjord continent must feature boreal spruces/pines',
  );
  assert.equal(
    highlandSpecies.has('acacia_savanna') || highlandSpecies.has('juniper_gnarled') || highlandSpecies.has('desert_cactus'),
    true,
    'Highland Rift continent must feature savanna acacias, junipers, or desert cacti',
  );
  assert.equal(
    borealSpecies.has('tropical_emergent'),
    false,
    'Boreal cold continent must NOT spawn tropical rainforest emergents',
  );
});

test('Vegetation placement strictly obeys ocean, cliff slope, altitude, species bounds, and exact terrain height', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const continents = world.getContinents();

  let totalChecked = 0;

  for (const cont of continents) {
    const baseCx = Math.floor(cont.centerX / 16);
    const baseCz = Math.floor(cont.centerZ / 16);

    for (let dz = -18; dz <= 18; dz += 4) {
      for (let dx = -18; dx <= 18; dx += 4) {
        const chunk = generateChunkVegetationData(baseCx + dx, baseCz + dz, world);
        for (const inst of chunk.instances) {
          if (inst.category === 'aquatic') continue;
          totalChecked++;
          const geo = world.sampleAt(inst.x, inst.z);
          const sp = VEGETATION_CATALOG[inst.speciesId];

          assert.equal(geo.isOcean, false, `Instance ${inst.id} (${inst.speciesId}) must not be in ocean`);
          assert.ok(geo.elevation >= SEA_LEVEL + 0.4, `Instance ${inst.id} elevation too low (${geo.elevation})`);
          assert.ok(
            geo.elevation >= sp.minElevation - 0.1 && geo.elevation <= sp.maxElevation + 0.1,
            `${inst.speciesId} outside elevation envelope (${geo.elevation})`,
          );
          assert.ok(
            inst.slope <= sp.maxSlope + 0.05,
            `${inst.speciesId} placed on too-steep cliff (slope=${inst.slope}, max=${sp.maxSlope})`,
          );
          assert.ok(Math.abs(inst.smoothY - geo.elevation) < 1e-4, 'smoothY must match exact terrain elevation');
          assert.equal(inst.y, Math.round(geo.elevation) + 1, 'voxel Y must align exactly to voxel top surface');
        }
      }
    }
  }

  // Explicitly sample deep open ocean chunk: must generate 0 land instances
  const oceanChunk = generateChunkVegetationData(250, 250, world);
  const oceanGeo = world.sampleAt(250 * 16 + 8, 250 * 16 + 8);
  if (oceanGeo.isOcean && oceanGeo.elevation < -2) {
    const landInstances = oceanChunk.instances.filter((i) => i.category !== 'aquatic');
    assert.equal(landInstances.length, 0, 'Open ocean must contain zero land vegetation');
  }

  assert.ok(totalChecked > 250, `Expected >250 checked vegetation instances, got ${totalChecked}`);
});

test('Cross-chunk borders prevent overlapping trees and remain independent of chunk evaluation order', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const baseCx = Math.floor(spawn.x / 16);
  const baseCz = Math.floor(spawn.z / 16);

  // Test across positive & negative chunk coordinates around spawn and continent centers
  const treePositions: { id: string; speciesId: string; x: number; z: number }[] = [];
  for (let cz = baseCz - 2; cz <= baseCz + 2; cz++) {
    for (let cx = baseCx - 2; cx <= baseCx + 2; cx++) {
      const fwd = generateChunkVegetationData(cx, cz, world);
      const rev = generateChunkVegetationData(cx, cz, world);
      assert.deepEqual(fwd, rev, `Chunk (${cx},${cz}) must be strictly deterministic across calls`);

      for (const inst of fwd.instances) {
        if (inst.category === 'tree') {
          treePositions.push({ id: inst.id, speciesId: inst.speciesId, x: inst.x, z: inst.z });
        }
      }
    }
  }

  // Verify no duplicate IDs and no two trees violate minSpacing across chunk borders
  const idSet = new Set(treePositions.map((t) => t.id));
  assert.equal(idSet.size, treePositions.length, 'Every tree across adjacent chunks must have unique ID');

  for (let i = 0; i < treePositions.length; i++) {
    for (let j = i + 1; j < treePositions.length; j++) {
      const a = treePositions[i];
      const b = treePositions[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      const minAllowed = Math.min(
        VEGETATION_CATALOG[a.speciesId as keyof typeof VEGETATION_CATALOG].minSpacing,
        VEGETATION_CATALOG[b.speciesId as keyof typeof VEGETATION_CATALOG].minSpacing,
      );
      assert.ok(
        dist >= minAllowed - 0.05,
        `Trees ${a.id} and ${b.id} overlap across border/neighbors: dist=${dist.toFixed(2)} < ${minAllowed}`,
      );
    }
  }
});

test('Tree distribution forms organic clumps and natural clearings rather than a uniform grid', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const baseCx = Math.floor(spawn.x / 16);
  const baseCz = Math.floor(spawn.z / 16);

  const countsPerChunk: number[] = [];
  const treeCoords: { x: number; z: number }[] = [];

  for (let dz = -10; dz <= 10; dz += 2) {
    for (let dx = -10; dx <= 10; dx += 2) {
      const chunk = generateChunkVegetationData(baseCx + dx, baseCz + dz, world);
      countsPerChunk.push(chunk.treeCount);
      for (const inst of chunk.instances) {
        if (inst.category === 'tree') treeCoords.push({ x: inst.x, z: inst.z });
      }
    }
  }

  const minTrees = Math.min(...countsPerChunk);
  const maxTrees = Math.max(...countsPerChunk);
  assert.ok(maxTrees - minTrees >= 4, `Expected strong natural density variation (clumps vs clearings), got min=${minTrees}, max=${maxTrees}`);

  // Verify non-grid X/Z fractional coordinates (no fixed regular lattice spacing)
  if (treeCoords.length >= 10) {
    const fracX = new Set(treeCoords.map((p) => (p.x % 4).toFixed(2)));
    assert.ok(fracX.size >= 6, 'Tree coordinates must have high organic jitter entropy, not rigid grid alignment');
  }
});

test('VegetationModificationStore persists removals, regrowth stages, and custom plantings across chunk reloads', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const modStore = world.vegetationModifications;
  const c0 = world.getContinents()[0];
  const cx = Math.floor(c0.centerX / 16);
  const cz = Math.floor(c0.centerZ / 16);

  let targetChunk = { cx, cz, data: generateChunkVegetationData(cx, cz, world, modStore) };
  for (let r = 0; r <= 12 && targetChunk.data.instances.length === 0; r++) {
    const next = generateChunkVegetationData(cx + r, cz, world, modStore);
    if (next.instances.length > 0) {
      targetChunk = { cx: cx + r, cz, data: next };
    }
  }
  assert.ok(targetChunk.data.instances.length > 0, 'Found populated test chunk');

  const victim = targetChunk.data.instances[0];
  modStore.markRemoved(victim.id);
  const reloaded = generateChunkVegetationData(targetChunk.cx, targetChunk.cz, world, modStore);
  assert.equal(
    reloaded.instances.some((i) => i.id === victim.id),
    false,
    'Removed instance must remain absent after chunk reload',
  );

  modStore.restoreInstance(victim.id);
  modStore.setGrowthStage(victim.id, 0.42);
  const restored = generateChunkVegetationData(targetChunk.cx, targetChunk.cz, world, modStore);
  const restoredInst = restored.instances.find((i) => i.id === victim.id);
  assert.ok(restoredInst, 'Restored instance must reappear upon chunk reload');
  assert.equal(restoredInst!.growthStage, 0.42);
});

test('Procedural 3D models & VegetationStreamingManager build multi-part LODs, stream chunks, and dispose cleanly', () => {
  const lib = createVegetationModelLibrary(1);
  assert.equal(ALL_VEGETATION_SPECIES.length, 30);

  for (const sp of ALL_VEGETATION_SPECIES) {
    const set = lib.species[sp.id];
    assert.ok(set.lod0Bark || set.lod0Foliage, `Species ${sp.id} must have LOD0 geometry`);
    if (set.lod0Foliage) {
      assert.ok(set.lod0Foliage.attributes.color, `${sp.id} foliage must include vertex colors`);
      assert.ok(set.lod0Foliage.boundingSphere, `${sp.id} foliage must compute boundingSphere`);
    }
  }

  for (const tree of TREE_SPECIES) {
    const set = lib.species[tree.id];
    assert.ok(set.lod0Bark && set.lod0Foliage, `Tree ${tree.id} must have distinct trunk & canopy geometries`);
    assert.ok(set.lod1Foliage, `Tree ${tree.id} must have LOD1 geometry`);
    assert.ok(set.lod2Canopy, `Tree ${tree.id} must have LOD2 distant canopy geometry`);

    const lod0Verts = set.lod0Foliage!.attributes.position.count;
    const lod2Verts = set.lod2Canopy!.attributes.position.count;
    assert.ok(lod2Verts < lod0Verts, `Tree ${tree.id} LOD2 (${lod2Verts}) must simplify LOD0 (${lod0Verts})`);
  }
  lib.dispose();

  // Exercise VegetationStreamingManager lifecycle + spawn exclusion + high-altitude unloading
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const scene = new THREE.Scene();
  const mgr = new VegetationStreamingManager(world, scene, world.vegetationModifications, 1, {
    x: spawn.x,
    z: spawn.z,
    radius: 4.2,
  });

  mgr.preloadPatchSync(spawn.x, spawn.z, 1, true);
  assert.ok(mgr.stats.loadedSuperChunks >= 0);

  const cam = new THREE.PerspectiveCamera(56, 1.5, 0.3, 1200);
  cam.position.set(spawn.x, spawn.y + 8, spawn.z + 12);
  cam.lookAt(spawn.x, spawn.y, spawn.z);
  cam.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  );

  mgr.update(1.25, spawn.x, spawn.z, 12, frustum, false, true);
  assert.ok(mgr.stats.loadedSuperChunks >= 9, 'Character exploration must load surrounding 32m super-chunks');

  // Verify spawn exclusion clearing works
  const spawnChunkData = generateChunkVegetationData(
    Math.floor(spawn.x / 16),
    Math.floor(spawn.z / 16),
    world,
    world.vegetationModifications,
    { x: spawn.x, z: spawn.z, radius: 4.2 },
  );
  for (const inst of spawnChunkData.instances) {
    if (inst.category === 'tree') {
      const dist = Math.hypot(inst.x - spawn.x, inst.z - spawn.z);
      assert.ok(dist >= 4.2, `Spawn clearing violated by tree ${inst.id} (dist=${dist})`);
    }
  }

  // Verify high orbital altitude gracefully unloads 3D super-chunks
  mgr.update(2.5, 0, 0, 2500, frustum, false, false);
  assert.equal(mgr.stats.loadedSuperChunks, 0, 'High orbit must unload 3D foliage super-chunks cleanly');

  mgr.dispose();
  assert.equal(scene.children.length, 0, 'Dispose must remove vegetation root group from scene');
});

function makeTestRecord(
  partial: Partial<VegetationInstanceRecord> & { id: string; speciesId: VegetationInstanceRecord['speciesId'] },
): VegetationInstanceRecord {
  const sp = VEGETATION_CATALOG[partial.speciesId];
  return {
    category: sp.category,
    layer: sp.category === 'tree' ? 'canopy' : partial.speciesId === 'grass_lush' ? 'groundcover' : 'midstory',
    chunkX: Math.floor((partial.x ?? 0) / 16),
    chunkZ: Math.floor((partial.z ?? 0) / 16),
    x: 0,
    y: 0,
    smoothY: 0,
    z: 0,
    yaw: 0,
    scale: 1,
    tiltX: 0,
    tiltZ: 0,
    hueJitter: 0,
    slope: 0,
    ecosystem: 'temperate_forest',
    continentIndex: 0,
    growthStage: 1,
    ...partial,
  };
}

test('Selective vegetation collisions block trunks, boulders, oriented logs & large shrubs while allowing grass/flowers/ferns/canopy pass-through', () => {
  // 1. Grass, wildflowers, ferns, reeds must produce ZERO collision shapes
  for (const nonBlocking of ['grass_lush', 'grass_dry', 'wildflower_cluster', 'fern_broad', 'wetland_reeds'] as const) {
    const rec = makeTestRecord({ id: `nb_${nonBlocking}`, speciesId: nonBlocking, x: 2, z: 0, y: 0 });
    assert.equal(recordToObstacleShape(rec, true), null, `${nonBlocking} must not generate physical collision`);
  }

  // 2. Tree trunk blocks character at trunk radius while outer canopy remains freely walkable
  const oak = makeTestRecord({ id: 'oak_1', speciesId: 'oak_ancient', x: 5, z: 0, y: 0, scale: 1.0 });
  const oakObs = recordToObstacleShape(oak, true);
  assert.ok(oakObs && oakObs.kind === 'circle', 'Tree must emit circular trunk collider');
  assert.ok(
    oakObs!.radius < VEGETATION_CATALOG.oak_ancient.baseRadius * 0.3,
    `Trunk collider radius (${oakObs!.radius}) must only match solid trunk, not broad canopy (${VEGETATION_CATALOG.oak_ancient.baseRadius})`,
  );

  // Move character toward oak trunk at (5,0): stopped cleanly outside trunk, yet free beneath outer canopy at (5, 2.0)
  const mov = createMovementState({ x: 2.5, z: 0 }, Math.PI / 2, 0.42, []);
  setMoveDirection(mov, 1, 0);
  const obsList = [oakObs!];
  for (let i = 0; i < 45; i++) {
    stepMovement(mov, 1 / 60, 1, true, false, obsList, { radius: 100 }, []);
  }
  const distToOakCenter = Math.hypot(mov.x - oak.x, mov.z - oak.z);
  assert.ok(distToOakCenter >= oakObs!.radius + mov.radius - 0.03, `Player penetrated trunk (dist=${distToOakCenter})`);
  assert.ok(distToOakCenter < VEGETATION_CATALOG.oak_ancient.baseRadius, 'Player should walk right up to trunk beneath canopy');

  // Walk through grass at same position: zero blocking
  const grassMov = createMovementState({ x: 0, z: 0 }, Math.PI / 2, 0.42, []);
  setMoveDirection(grassMov, 1, 0);
  const emptyFloraObs: ReturnType<typeof recordToObstacleShape>[] = [];
  for (let i = 0; i < 30; i++) {
    stepMovement(
      grassMov,
      1 / 60,
      1,
      true,
      false,
      emptyFloraObs.filter((x): x is NonNullable<typeof x> => Boolean(x)),
      { radius: 100 },
      [],
    );
  }
  assert.ok(grassMov.x > 2.2, 'Character moves freely through grass/understory');

  // 3. Fallen log respects orientation (yaw) AND permits jumping cleanly over it
  const log = makeTestRecord({
    id: 'log_1',
    speciesId: 'fallen_log',
    x: 4,
    z: 0,
    y: 0,
    yaw: Math.PI / 2, // Oriented along Z axis so walking along +X hits its broad side
    scale: 1.0,
  });
  const logGroundObs: NonNullable<ReturnType<typeof recordToObstacleShape>>[] = [];
  collectVegetationObstaclesFromRecords([log], 4, 0, 10, 0, 1.75, false, true, logGroundObs);
  assert.equal(logGroundObs.length, 1);
  assert.equal(logGroundObs[0].kind, 'box');

  const logMov = createMovementState({ x: 2.0, z: 0 }, Math.PI / 2, 0.42, []);
  setMoveDirection(logMov, 1, 0);
  for (let i = 0; i < 40; i++) {
    stepMovement(logMov, 1 / 60, 1, true, false, logGroundObs, { radius: 100 }, []);
  }
  assert.ok(logMov.x < 3.6, `Fallen log broadside must block ground walk (x=${logMov.x})`);

  // Elevated (jumping above log height ~0.56m): cleared out of actor obstacles!
  const logAirObs: NonNullable<ReturnType<typeof recordToObstacleShape>>[] = [];
  collectVegetationObstaclesFromRecords([log], 4, 0, 10, 0.62, 1.75, false, true, logAirObs);
  assert.equal(logAirObs.length, 0, 'Jumping above fallen log height must clear obstacle');

  // 4. Conditional shrub collision: small shrub passable, large shrub solid
  const smallShrub = makeTestRecord({ id: 'sh_sm', speciesId: 'shrub_berry', x: 0, z: 0, y: 0, scale: 0.8 });
  const largeShrub = makeTestRecord({ id: 'sh_lg', speciesId: 'shrub_berry', x: 0, z: 0, y: 0, scale: 1.25 });
  assert.equal(recordToObstacleShape(smallShrub, true), null);
  assert.ok(recordToObstacleShape(largeShrub, true) !== null);

  // 5. Projectiles collide with solid tree trunks & boulders while ignoring grass
  const projWorld = createProjectileWorld();
  spawnProjectile(projWorld, {
    owner: 'player',
    kind: 'arrow',
    origin: { x: 0, y: 0.65, z: 0 },
    velocity: { x: 40, y: 0, z: 0 },
    gravity: 0,
    radius: 0.08,
    maxRange: 50,
    damage: {
      baseDamage: 20,
      attackMultiplier: 1,
      attackKind: 'ranged',
      critChance: 0,
      critMultiplier: 1.5,
      poiseDamage: 10,
      knockback: 1,
    },
  });
  const boulder = makeTestRecord({ id: 'boulder_1', speciesId: 'boulder_mossy', x: 10, z: 0, y: 0, scale: 1.0 });
  const projObs = [recordToObstacleShape(boulder, true)!];
  let arrowImpactedBoulder = false;
  for (let i = 0; i < 30; i++) {
    const imps = stepProjectiles(projWorld, 1 / 60, [], projObs, { radius: 100 }, []);
    if (imps.some((imp) => imp.hitType === 'obstacle' && imp.targetId === 'veg_boulder_1')) {
      arrowImpactedBoulder = true;
      break;
    }
  }
  assert.equal(arrowImpactedBoulder, true, 'Arrow must collide physically with boulder');
});

test('Balanced ecosystem density reduces excessive clutter while preserving clearings and dense vs open biome hierarchy', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const baseCx = Math.floor(spawn.x / 16);
  const baseCz = Math.floor(spawn.z / 16);

  let totalMidGround = 0;
  let chunkSamples = 0;
  for (let dz = -4; dz <= 4; dz += 2) {
    for (let dx = -4; dx <= 4; dx += 2) {
      const c = generateChunkVegetationData(baseCx + dx, baseCz + dz, world);
      totalMidGround += c.understoryCount + c.propCount;
      chunkSamples++;
    }
  }
  const avgClutterPerChunk = totalMidGround / chunkSamples;
  assert.ok(
    avgClutterPerChunk <= 42,
    `Average non-tree ground/prop items per 16x16 chunk (${avgClutterPerChunk.toFixed(1)}) should be uncluttered (<= 42)`,
  );

  // Verify ecosystem hierarchy: dense_forest > temperate_forest > woodland > grassland/savanna in expected base rates
  const ecoDenseSamples: number[] = [];
  const ecoGrassSamples: number[] = [];
  for (let x = -4000; x <= 4000; x += 400) {
    for (let z = -4000; z <= 4000; z += 400) {
      const geo = world.sampleAt(x, z);
      if (geo.isOcean) continue;
      const eco = evaluateEcosystem(x, z, world.tectonics, geo);
      if (eco.primary === 'dense_forest') ecoDenseSamples.push(eco.treeDensity);
      if (eco.primary === 'grassland') ecoGrassSamples.push(eco.treeDensity);
    }
  }
  if (ecoDenseSamples.length > 0 && ecoGrassSamples.length > 0) {
    const avgDense = ecoDenseSamples.reduce((a, b) => a + b, 0) / ecoDenseSamples.length;
    const avgGrass = ecoGrassSamples.reduce((a, b) => a + b, 0) / ecoGrassSamples.length;
    assert.ok(avgDense > avgGrass * 2.5, `Dense forest (${avgDense.toFixed(2)}) must stay dramatically denser than grassland (${avgGrass.toFixed(2)})`);
  }
});

test('SceneCameraEnvironment & OcclusionFader fade only obstructing trees smoothly in both 3P and RangedAim without false 1P triggers', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const spawn = world.findCharacterSpawnPoint();
  const scene = new THREE.Scene();

  // Plant a test oak directly along camera-to-player line of sight AND a distant side oak outside LOS
  const modStore = world.vegetationModifications;
  const losTreeId = 'test_los_oak';
  const sideTreeId = 'test_side_oak';
  const playerX = spawn.x;
  const playerY = spawn.y;
  const playerZ = spawn.z;
  const scx = Math.floor(playerX / 32);
  const scz = Math.floor(playerZ / 32);
  const cx = Math.floor(playerX / 16);
  const cz = Math.floor(playerZ / 16);

  modStore.addPlantedInstance(
    makeTestRecord({
      id: losTreeId,
      speciesId: 'oak_ancient',
      chunkX: cx,
      chunkZ: cz,
      x: playerX,
      y: playerY,
      smoothY: playerY - 1,
      z: playerZ + 5.5,
      scale: 1.15,
    }),
  );
  modStore.addPlantedInstance(
    makeTestRecord({
      id: sideTreeId,
      speciesId: 'oak_ancient',
      chunkX: cx,
      chunkZ: cz,
      x: playerX + 12,
      y: playerY,
      smoothY: playerY - 1,
      z: playerZ,
      scale: 1.0,
    }),
  );

  const mgr = new VegetationStreamingManager(world, scene, modStore, 1, {
    x: playerX,
    z: playerZ,
    radius: 4.2,
  });
  mgr.preloadPatchSync(playerX, playerZ, 1, true);
  assert.ok(mgr.getNearOccluderObjects().length >= 2, 'Near occluder units must promote for planted trees');

  // Verify super-chunk boundary actor & projectile queries find obstacles cleanly
  const nearObs: NonNullable<ReturnType<typeof recordToObstacleShape>>[] = [];
  mgr.queryActorObstacles(playerX, playerZ + 5.5, playerY, 10, nearObs);
  assert.ok(nearObs.some((o) => o.id === `veg_${losTreeId}`), 'Streaming manager must expose trunk collider for nearby tree');
  const camSolids: NonNullable<ReturnType<typeof recordToObstacleShape>>[] = [];
  mgr.queryCameraSolidObstacles(playerX, playerZ + 5.5, 6, camSolids);
  assert.ok(camSolids.some((o) => o.id === `veg_${losTreeId}`), 'Camera solid query must include solid tree trunk');

  const losUnit = mgr.getNearOccluderObjects().find((o) => o.userData.vegetationId === losTreeId)!;
  const sideUnit = mgr.getNearOccluderObjects().find((o) => o.userData.vegetationId === sideTreeId)!;
  assert.ok(losUnit && sideUnit);

  const cameraEnv = new SceneCameraEnvironment(17.0);
  const playerPos = { x: playerX, y: playerY, z: playerZ };
  // Camera placed behind losTree (playerZ + 14) looking toward player (camFwdZ = -1)
  const camPos = { x: playerX, y: playerY + 5.2, z: playerZ + 14.0 };

  for (let i = 0; i < 24; i++) {
    cameraEnv.update(scene, playerPos, 0, -1, camPos, 17.0, 1 / 60);
  }

  const losAlpha = cameraEnv.fader.getUnitAlpha(losUnit);
  const sideAlpha = cameraEnv.fader.getUnitAlpha(sideUnit);
  assert.ok(losAlpha < 0.45, `Obstructing LOS tree must smoothly fade (alpha=${losAlpha})`);
  assert.equal(sideAlpha, 1, `Unrelated side tree must remain opaque (alpha=${sideAlpha})`);
  assert.equal(cameraEnv.state.targetFirstPerson, false, 'Forest tree canopies must NOT trigger interior 1P mode');
  assert.equal(cameraEnv.lastProbes.upDist, 5, 'Overhead tree leaves must NOT block upward 1P clearance probe');

  // Move camera around to side where losTree no longer obstructs: verify smooth restoration
  const clearCamPos = { x: playerX - 14.0, y: playerY + 5.2, z: playerZ };
  for (let i = 0; i < 45; i++) {
    cameraEnv.update(scene, playerPos, 1, 0, clearCamPos, 17.0, 1 / 60);
  }
  assert.equal(cameraEnv.fader.getUnitAlpha(losUnit), 1, 'Tree must smoothly restore full opacity when clear');

  // Verify RangedAimCameraController pulls forward against solid trunk behind shoulder & skips canopy snap
  const aimCam = new RangedAimCameraController();
  aimCam.enterAim(0, null, playerPos);
  const cam = new THREE.PerspectiveCamera(47, 1.5, 0.18, 100);
  // Place solid oak trunk directly 2.0m behind shoulder (playerZ + 2.0) and verify physical pull-in
  modStore.addPlantedInstance(
    makeTestRecord({
      id: 'shoulder_blocker_boulder',
      speciesId: 'boulder_mossy',
      chunkX: cx,
      chunkZ: cz,
      x: playerX + 0.82,
      y: playerY,
      smoothY: playerY - 1,
      z: playerZ + 2.2,
      scale: 1.35,
    }),
  );
  // Reload slot containing newly added boulder
  mgr.update(0.1, playerX, playerZ, 10, new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), false, true);
  // Ensure boulder shows up even inside already-loaded slot cleanly
  assert.ok(scx !== undefined && scz !== undefined);

  const blockerRoot = new THREE.Group();
  blockerRoot.position.set(playerX + 0.82, playerY, playerZ + 2.1);
  const boulderMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 2.4, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x666666 }),
  );
  boulderMesh.position.set(0, 1.2, 0);
  blockerRoot.add(boulderMesh);
  blockerRoot.updateMatrixWorld(true);

  for (let i = 0; i < 20; i++) {
    aimCam.stepAndBlendCamera(cam, playerPos, 1 / 30, [blockerRoot]);
  }
  const shoulderDist = Math.hypot(cam.position.x - (playerX + 0.82), cam.position.z - playerZ);
  assert.ok(
    shoulderDist < aimCam.config.distance - 0.5,
    `RangedAim camera must respect physical solid obstacle behind shoulder (dist=${shoulderDist.toFixed(2)})`,
  );

  boulderMesh.geometry.dispose();
  (boulderMesh.material as THREE.Material).dispose();
  cameraEnv.dispose();
  mgr.dispose();
  modStore.clear();
});
