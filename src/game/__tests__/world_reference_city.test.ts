import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingManager } from '../building/buildingManager';
import { BuildingModelLibrary } from '../building/buildingModels';
import { commandSetMoveDirection, createPlayerCharacter } from '../character/playerCharacter';
import { CivilizationStorageAdapter } from '../civilization/civilizationSimulation';
import { SETTLEMENT_LAYOUT_VERSION } from '../civilization/settlementLayoutGenerator';
import { stepCombatSimulation } from '../combat/combatSystem';
import { resolveCircleObstacles } from '../core/math';
import { ObstacleShape } from '../core/types';
import { ChunkStreamingManager } from '../world/chunkSystem';
import { SettlementStreamingManager } from '../world/settlementStreamer';
import { findVoxelGroundHeight } from '../world/worldCharacterPhysics';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { LocalLightAnchor } from '../world/worldLocalLights';

function createMemoryStorage(): CivilizationStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function createHeadlessModelLib(): BuildingModelLibrary {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    woodAlbedo: tex as unknown as THREE.CanvasTexture,
    woodBump: tex as unknown as THREE.CanvasTexture,
    shingleAlbedo: tex as unknown as THREE.CanvasTexture,
    createPieceMesh: () => new THREE.Group(),
    createSettlementPropMesh: () => new THREE.Group(),
    setPreviewVisualState: () => {},
    setTargetHighlight: () => {},
    setDoorOpenVisual: () => {},
    dispose: () => {
      tex.dispose();
    },
  };
}

test('Reference City V1 replaces all legacy ring-walled settlements with a single developed city', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());

  assert.equal(civs.getSocieties().length, 1);
  assert.equal(civs.getSettlements().length, 1);

  const soc = civs.getSocieties()[0];
  const city = civs.getSettlements()[0];
  assert.equal(soc.id, 'soc_reference_city');
  assert.equal(city.id, 'set_reference_city');
  assert.equal(city.physicalLayout.version, SETTLEMENT_LAYOUT_VERSION);

  for (const bp of city.physicalLayout.buildings) {
    assert.notEqual(bp.role, 'wall_segment', 'Reference City V1 must have zero legacy perimeter walls');
    for (const prop of bp.architecturalProps) {
      assert.notEqual(prop.kind, 'palisade_wall');
      assert.notEqual(prop.kind, 'stone_curtain_wall');
    }
  }
});

test('Reference City V1 builds polycentric districts, varied architecture, and roof color diversity', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const city = civs.getSettlements()[0];
  const layout = city.physicalLayout;

  const districtIds = new Set((layout.districts ?? []).map((d) => d.id));
  for (const required of [
    'dist_castle',
    'dist_market',
    'dist_artisans',
    'dist_archive',
    'dist_residential_south',
  ]) {
    assert.ok(districtIds.has(required), `Missing required district ${required}`);
  }

  const propKinds = new Set<string>();
  const roofColors = new Set<string>();
  for (const bp of layout.buildings) {
    for (const prop of bp.architecturalProps) {
      propKinds.add(prop.kind);
      if (bp.role === 'dwelling') {
        roofColors.add(prop.accentHex);
      }
    }
  }

  // All 5 varied multi-volume housing styles (never masked by interactive cottage modulo!)
  for (const houseKind of [
    'house_l_wing',
    'townhouse_cantilever',
    'house_courtyard_villa',
    'house_timber_cottage',
    'artisan_loft_house',
  ]) {
    assert.ok(propKinds.has(houseKind), `Expected varied housing silhouette ${houseKind}`);
  }
  assert.ok(roofColors.size >= 4, `Expected varied roof hues (got ${roofColors.size})`);

  // Landmarks
  for (const landmarkKind of [
    'fountain_plaza',
    'guildhall_tavern',
    'market_stall_awning',
    'artisan_windmill_forge',
    'archive_observatory',
    'garden_pergola',
    'castle_keep_hall',
    'castle_gallery_wing',
    'castle_gate_portico',
    'castle_overlook_terrace',
    'castle_courtyard_fountain',
  ]) {
    assert.ok(propKinds.has(landmarkKind), `Expected city landmark ${landmarkKind}`);
  }
});

test('Castelo do Conselho has an unobstructed passable gate arch, solid piers/keep, and navigable stairs/mirante', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const city = civs.getSettlements()[0];
  const layout = city.physicalLayout;

  const scene = new THREE.Scene();
  const buildingMgr = new BuildingManager();
  const modelLib = createHeadlessModelLib();
  buildingMgr.attachScene(scene, modelLib);

  const streamer = new SettlementStreamingManager(world, scene, buildingMgr, modelLib);
  assert.equal(streamer.preloadSettlementSync(city.id), true);

  const gateBp = layout.buildings.find((b) => b.role === 'gatehouse')!;
  const keepBp = layout.buildings.find((b) => b.role === 'castle_keep')!;
  const mirBp = layout.buildings.find((b) => b.role === 'castle_overlook')!;
  assert.ok(gateBp && keepBp && mirBp);

  // Collect obstacles across whole city (actorY=null verifies piers, keep, wings, and mirante rails)
  const obstacles: ObstacleShape[] = [];
  streamer.collectObstaclesNear(layout.plazaX, layout.plazaZ, 200, null, 1.8, obstacles);
  assert.ok(
    obstacles.some((o) => o.id.includes(keepBp.id)),
    'Keep collider must be registered',
  );
  assert.ok(
    obstacles.some((o) => o.id.includes(gateBp.id) && o.kind === 'box'),
    'Castle gate portico must register OBB pier colliders',
  );

  // Verify walking straight through center of gate arch (local x=0, z=+2 -> z=-2) experiences zero deflection!
  const cos = Math.cos(gateBp.yaw);
  const sin = Math.sin(gateBp.yaw);
  const toWorld = (lx: number, lz: number) => ({
    x: gateBp.centerX + (lx * cos + lz * sin),
    z: gateBp.centerZ + (-lx * sin + lz * cos),
  });

  const bounds = { radius: 1e6 };
  for (const lz of [3.0, 1.0, 0.0, -1.0, -3.0]) {
    const pt = toWorld(0, lz);
    const resolved = resolveCircleObstacles(pt, 0.42, obstacles, bounds);
    assert.ok(
      Math.hypot(resolved.x - pt.x, resolved.z - pt.z) < 0.01,
      `Gate archway center (lz=${lz}) must remain unobstructed!`,
    );
  }

  // Verify left pier (local x=-3.05, z=0) DOES collide cleanly
  const leftPierPt = toWorld(-2.6, 0);
  const resolvedPier = resolveCircleObstacles(leftPierPt, 0.42, obstacles, bounds);
  assert.ok(
    Math.hypot(resolvedPier.x - leftPierPt.x, resolvedPier.z - leftPierPt.z) > 0.25,
    'Gate flanking piers must block passage cleanly',
  );

  // Walkable surface height over stairs/ramps/mirante
  const stairSurf = (layout.walkableSurfaces ?? []).find(
    (s) => s.surfaceKind === 'stair' || s.surfaceKind === 'ramp',
  );
  assert.ok(stairSurf, 'Avenue terrain transitions should generate walkable stair/ramp surfaces');
  if (stairSurf) {
    const sCos = Math.cos(stairSurf.yaw);
    const sSin = Math.sin(stairSurf.yaw);
    const lowX = stairSurf.x + stairSurf.halfDepth * 0.8 * sSin;
    const lowZ = stairSurf.z + stairSurf.halfDepth * 0.8 * sCos;
    const highX = stairSurf.x - stairSurf.halfDepth * 0.8 * sSin;
    const highZ = stairSurf.z - stairSurf.halfDepth * 0.8 * sCos;
    const yLow = streamer.getWalkableHeightAt(lowX, lowZ, stairSurf.yStart + 0.5);
    const yHigh = streamer.getWalkableHeightAt(highX, highZ, stairSurf.yEnd + 0.5);
    assert.ok(yLow !== null && yHigh !== null && yHigh > yLow);
  }

  const mirY = streamer.getWalkableHeightAt(mirBp.centerX, mirBp.centerZ, mirBp.centerY + 1.0);
  assert.ok(mirY !== null && mirY >= mirBp.centerY + 0.15, 'Mirante deck must be walkable');

  const warmLights: LocalLightAnchor[] = [];
  streamer.collectWarmLightAnchors(warmLights);
  assert.ok(warmLights.length >= 8, `Expected warm light anchors across Reference City (got ${warmLights.length})`);

  streamer.dispose();
  modelLib.dispose();
});

test('Emergent frontier outposts remain open/wall-free and support runtime building expansion', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const spawn = world.findCharacterSpawnPoint();
  const emergent = civs.spawnEmergentFaction({
    x: spawn.x,
    z: spawn.z,
    organizationType: 'community',
    name: 'Aldeia Aberta Teste',
  });
  assert.ok(emergent);
  const outpost = civs.getSettlementById(emergent.settlementIds[0])!;
  for (const bp of outpost.physicalLayout.buildings) {
    assert.notEqual(bp.role, 'wall_segment');
  }
  const expanded = civs.expandSettlement(outpost.id, 'dwelling', { twoStory: true });
  assert.ok(expanded);
});

test('Reference City V1 deduplicates river bridges and allows live character physics to climb Castelo stairs and stand flush on Mirante', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const city = civs.getSettlementById('set_reference_city')!;
  const layout = city.physicalLayout!;

  // Ensure river bridges are properly spaced without overlapping duplicates
  const bridges = layout.buildings.filter((b) => b.role === 'bridge_crossing');
  for (let i = 0; i < bridges.length; i++) {
    for (let j = i + 1; j < bridges.length; j++) {
      const dist = Math.hypot(bridges[i].centerX - bridges[j].centerX, bridges[i].centerZ - bridges[j].centerZ);
      assert.ok(dist >= 8.0, `Bridge crossings ${bridges[i].id} and ${bridges[j].id} overlap (${dist.toFixed(2)}m)`);
    }
  }

  const scene = new THREE.Scene();
  const chunks = new ChunkStreamingManager(world, scene);
  const buildingMgr = new BuildingManager();
  const modelLib = createHeadlessModelLib();
  buildingMgr.attachScene(scene, modelLib);
  const streamer = new SettlementStreamingManager(world, scene, buildingMgr, modelLib);

  const gateBp = layout.buildings.find((b) => b.role === 'gatehouse')!;
  const mirBp = layout.buildings.find((b) => b.role === 'castle_overlook')!;
  const keepBp = layout.buildings.find((b) => b.role === 'castle_keep')!;
  const cos = Math.cos(gateBp.yaw);
  const sin = Math.sin(gateBp.yaw);
  const spawnX = gateBp.centerX + 9.2 * sin;
  const spawnZ = gateBp.centerZ + 9.2 * cos;

  chunks.preloadPatchSync(spawnX, spawnZ, 2);
  streamer.preloadAroundSync(spawnX, spawnZ, 260);

  const obstacles: ObstacleShape[] = [];
  streamer.collectObstaclesNear(gateBp.centerX, gateBp.centerZ, 40, null, 1.8, obstacles);
  const walkAt = (x: number, z: number, ay: number) => {
    const cy = streamer.getWalkableHeightAt(x, z, ay);
    const vy = findVoxelGroundHeight(x, z, ay, 0.36, chunks, 0.65);
    return cy !== null && cy > vy ? cy : vy;
  };

  const yaw = Math.atan2(gateBp.centerX - spawnX, gateBp.centerZ - spawnZ);
  const player = createPlayerCharacter({ x: spawnX, z: spawnZ }, yaw, 0.45, [], undefined, chunks);
  commandSetMoveDirection(player, Math.sin(yaw), Math.cos(yaw));

  let passedThroughGate = false;
  for (let f = 0; f < 180; f++) {
    stepCombatSimulation(player, [], 1 / 60, obstacles, { radius: 4088 }, [], walkAt, { voxelCollider: chunks });
    if (Math.hypot(player.movement.x - gateBp.centerX, player.movement.z - gateBp.centerZ) < 1.2) {
      passedThroughGate = true;
    }
  }
  assert.ok(passedThroughGate, 'Character must climb ceremonial stairs and walk smoothly through open gate arch');
  assert.ok(
    Math.hypot(player.movement.x - keepBp.centerX, player.movement.z - keepBp.centerZ) <
      Math.hypot(spawnX - keepBp.centerX, spawnZ - keepBp.centerZ) - 10,
    'Character must advance deep into Castle Courtyard past the gate',
  );

  // Verify elevated Mirante spawn remains flush on the terrace deck (never drops to lower voxel terrain)
  const mirSpawnY = mirBp.centerY + 0.24;
  const mirPlayer = createPlayerCharacter(
    { x: mirBp.centerX, z: mirBp.centerZ },
    mirBp.yaw,
    0.45,
    [],
    undefined,
    chunks,
    mirSpawnY,
  );
  stepCombatSimulation(mirPlayer, [], 1 / 60, obstacles, { radius: 4088 }, [], walkAt, { voxelCollider: chunks });
  assert.ok(
    mirPlayer.movement.y >= mirBp.centerY + 0.15,
    `Mirante spawn must stay flush on terrace (${mirPlayer.movement.y} >= ${mirBp.centerY + 0.15})`,
  );

  streamer.dispose();
  modelLib.dispose();
});
