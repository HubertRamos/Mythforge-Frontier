import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BUILDING_PIECE_LIST } from '../building/buildingCatalog';
import { BuildingManager } from '../building/buildingManager';
import { BuildingModelLibrary } from '../building/buildingModels';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import { commandSetMoveDirection, createPlayerCharacter } from '../character/playerCharacter';
import { CivilizationStorageAdapter } from '../civilization/civilizationSimulation';
import { SETTLEMENT_LAYOUT_VERSION } from '../civilization/settlementLayoutGenerator';
import { stepCombatSimulation } from '../combat/combatSystem';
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

test('Burgo de Pedralva replaces legacy radial Auroria city with one fortified terrain-driven burgh', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());

  assert.equal(civs.getSocieties().length, 1);
  assert.equal(civs.getSettlements().length, 1);

  const soc = civs.getSocieties()[0];
  const burgh = civs.getSettlements()[0];
  assert.equal(soc.id, 'soc_pedralva_burgh');
  assert.equal(burgh.id, 'set_pedralva_burgh');
  assert.equal(burgh.name, 'Burgo de Pedralva');
  assert.equal(burgh.physicalLayout.version, SETTLEMENT_LAYOUT_VERSION);

  const geo = world.sampleAt(burgh.x, burgh.z);
  assert.equal(geo.isOcean, false);
  assert.ok(burgh.hasCoast, 'Burgh site must sit near northern coastal bluff');

  // Verify NO central circular fountain plaza exists
  for (const bp of burgh.physicalLayout.buildings) {
    assert.notEqual(bp.role, 'plaza_hearth');
    for (const prop of bp.architecturalProps) {
      assert.notEqual(prop.kind, 'fountain_plaza');
      assert.notEqual(prop.kind, 'castle_courtyard_fountain');
    }
  }
});

test('Burgo de Pedralva includes 6 urban zones, >=6 varied independent modular residences, and >=4 roof hues', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const burgh = civs.getSettlements()[0];
  const layout = burgh.physicalLayout;

  const districtIds = new Set((layout.districts ?? []).map((d) => d.id));
  for (const required of [
    'dist_defense',
    'dist_old_core',
    'dist_market',
    'dist_civic',
    'dist_craft',
    'dist_residential',
  ]) {
    assert.ok(districtIds.has(required), `Missing required burgh district ${required}`);
  }

  const dwellings = layout.buildings.filter((b) => b.role === 'dwelling');
  assert.ok(dwellings.length >= 6, `Expected >= 6 independent dwellings (got ${dwellings.length})`);

  const roofColors = new Set<string>();
  const housePieceSignatures = new Set<string>();
  for (const d of dwellings) {
    assert.ok(d.structuralPieces.length >= 6, `Dwelling ${d.label} must use modular BUILDING_PIECES`);
    const sig = d.structuralPieces.map((p) => p.pieceId).sort().join(',');
    housePieceSignatures.add(sig);
    for (const p of d.structuralPieces) {
      if (p.pieceId.startsWith('roof') && p.culturalAccentHex) {
        roofColors.add(p.culturalAccentHex);
      }
    }
  }
  assert.ok(roofColors.size >= 4, `Expected >= 4 distinct roof hues across dwellings (got ${roofColors.size})`);
  assert.ok(
    housePieceSignatures.size >= 5,
    `Expected varied dwelling forms instead of clones (got ${housePieceSignatures.size} signatures)`,
  );

  // At least one dwelling outside southern walls (Arrabalde) + open east exterior terrain for future growth
  const gateBp = layout.buildings.find((b) => b.role === 'gatehouse')!;
  const hasArrabalde = dwellings.some((d) => d.centerZ > gateBp.centerZ + 12);
  assert.ok(hasArrabalde, 'Burgo should feature exterior Arrabalde dwelling outside South Gate');

  const eastMeadowGeo = world.sampleAt(burgh.x + 65, burgh.z - 8);
  assert.equal(eastMeadowGeo.isOcean, false, 'Open eastern growth meadow outside Postigo Leste must remain dry land');
});

test('Every modular piece in Burgo de Pedralva is valid in BUILDING_PIECES and passes structural integrity', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const burgh = civs.getSettlements()[0];
  const validIds = new Set(BUILDING_PIECE_LIST.map((p) => p.id));

  let totalModularPieces = 0;
  for (const bp of burgh.physicalLayout.buildings) {
    if (bp.structuralPieces.length === 0) continue;
    for (const p of bp.structuralPieces) {
      assert.ok(validIds.has(p.pieceId), `Invalid building pieceId ${p.pieceId}`);
    }
    totalModularPieces += bp.structuralPieces.length;

    const evalRes = recomputeStructuralIntegrity(
      bp.structuralPieces,
      [],
      (x, z) => Math.round(world.getElevationAt(x, z)) + 1,
    );
    assert.equal(
      evalRes.unsupportedIds.length,
      0,
      `Building ${bp.label} (${bp.id}) has unsupported structural pieces: ${evalRes.unsupportedIds.join(', ')}`,
    );
  }

  assert.ok(totalModularPieces >= 180, `Expected rich modular burgh assembly (got ${totalModularPieces} pieces)`);
});

test('Southern arrival road climbs unimpeded through open Porta Sul gatehouse and walkable streets/stairs function under live character physics', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const burgh = civs.getSettlementById('set_pedralva_burgh')!;
  const layout = burgh.physicalLayout!;

  const scene = new THREE.Scene();
  const chunks = new ChunkStreamingManager(world, scene);
  const buildingMgr = new BuildingManager();
  const modelLib = createHeadlessModelLib();
  buildingMgr.attachScene(scene, modelLib);
  const streamer = new SettlementStreamingManager(world, scene, buildingMgr, modelLib);

  const gateBp = layout.buildings.find((b) => b.role === 'gatehouse')!;
  assert.ok(gateBp, 'Burgh must include southern barbican gatehouse');

  const portcullis = gateBp.structuralPieces.find((p) => p.pieceId === 'gate_portcullis_grand');
  assert.ok(portcullis, 'Gatehouse must mount gate_portcullis_grand');
  assert.equal(portcullis.isOpen, true, 'Main gate portcullis must start open so arrival road passes freely');

  const spawnX = gateBp.centerX;
  const spawnZ = gateBp.centerZ + 14.0;
  chunks.preloadPatchSync(spawnX, spawnZ, 2);
  streamer.preloadAroundSync(spawnX, spawnZ, 260);

  const collectObs = (y: number): ObstacleShape[] => {
    const out = [...buildingMgr.getObstaclesForActor(y, 1.8)];
    streamer.collectObstaclesNear(gateBp.centerX, gateBp.centerZ, 120, y, 1.8, out);
    return out;
  };
  const walkAt = (x: number, z: number, ay: number) => {
    const cy = streamer.getWalkableHeightAt(x, z, ay);
    const by = buildingMgr.getWalkableHeightAt(x, z, ay, [], (px, pz) =>
      Math.round(world.getElevationAt(px, pz)) + 1,
    );
    const vy = findVoxelGroundHeight(x, z, ay, 0.36, chunks, 0.65);
    return Math.max(vy, cy ?? -Infinity, by);
  };

  const player = createPlayerCharacter({ x: spawnX, z: spawnZ }, Math.PI, 0.45, [], undefined, chunks);
  // Move straight North (-Z) through Porta Sul into the inner burgh
  commandSetMoveDirection(player, 0, -1);

  let crossedGate = false;
  for (let f = 0; f < 240; f++) {
    const obs = collectObs(player.movement.y);
    stepCombatSimulation(player, [], 1 / 60, obs, { radius: 4088 }, [], walkAt, { voxelCollider: chunks });
    if (player.movement.z <= gateBp.centerZ - 4.0) {
      crossedGate = true;
    }
  }
  assert.ok(
    crossedGate,
    `Character must walk smoothly from external arrival road through open Porta Sul (ended at z=${player.movement.z.toFixed(2)}, gate z=${gateBp.centerZ})`,
  );

  // Verify warm lights exist along streets/pockets/forge/gatehouse
  const warmLights: LocalLightAnchor[] = [];
  streamer.collectWarmLightAnchors(warmLights);
  assert.ok(warmLights.length >= 6, `Expected warm light anchors across burgh (got ${warmLights.length})`);

  // Verify stairs/ramps walkable surfaces exist across stepped lanes
  assert.ok(
    (layout.walkableSurfaces ?? []).some((s) => s.surfaceKind === 'stair' || s.surfaceKind === 'ramp'),
    'Stepped burgh streets must register walkable stair/ramp surfaces',
  );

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
