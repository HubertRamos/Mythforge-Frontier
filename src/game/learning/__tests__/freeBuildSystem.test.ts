import assert from 'node:assert/strict';
import test from 'node:test';
import { BuildingManager } from '../../building/buildingManager';
import { BuildingInstance } from '../../building/buildingTypes';
import { CivilizationStorageAdapter } from '../../civilization/civilizationSimulation';
import { CivilizationWorldState } from '../../civilization/civilizationTypes';
import { FREE_BUILD_CONFIG } from '../../core/environmentConfig';
import {
  extractArchitecturalBlueprint,
  instantiateArchitecturalBlueprint,
} from '../architecturalBlueprint';
import { ArchitecturalOperationRecorder } from '../architecturalRecorder';
import {
  loadFreeBuildWorldSave,
  PEDRALVA_VILLAGE_SETTLEMENT_ID,
  removeVillageFromWorldState,
  saveFreeBuildWorldSave,
} from '../freeBuildEnvironment';
import {
  evaluateFreeBuildPavingAt,
  isPointOnFreeBuildPaving,
} from '../freeBuildPaving';
import { CREATIVE_MAX_REACH } from '../freeBuildTypes';
import { CivilizationKnowledgeBase } from '../knowledgeBase';
import { CreativeUndoHistory } from '../undoHistory';
import { analyzeUrbanLayout, extractNeighborhoodPattern } from '../urbanAnalyzer';

function createMemoryStorage(): CivilizationStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makePiece(
  id: string,
  pieceId: BuildingInstance['pieceId'],
  x: number,
  y: number,
  z: number,
  yaw = 0,
  connections: string[] = [],
): BuildingInstance {
  return {
    id,
    pieceId,
    materialTier: 'wood',
    position: { x, y, z },
    yaw,
    pitch: 0,
    roll: 0,
    connections,
    supported: true,
    supportDepth: 0,
    stability: 1,
  };
}

test('removeVillageFromWorldState removes Pedralva, rescues extraPlayerPieces, and persists tombstone', () => {
  const rescuedPiece = makePiece('player_extra_1', 'foundation', 2060, 12, -430);
  const state = {
    version: 1,
    generatorVersion: 1,
    seed: 'test-seed',
    worldYear: 12,
    simulationTick: 120,
    societies: [
      {
        id: 'soc_pedralva',
        name: 'Comuna de Pedralva',
        settlementIds: [PEDRALVA_VILLAGE_SETTLEMENT_ID],
        territoryIds: ['terr_pedralva'],
        estimatedPopulation: 95,
      },
      {
        id: 'soc_remote',
        name: 'Posto de Outrem',
        settlementIds: ['set_remote_outpost'],
        territoryIds: ['terr_remote'],
        estimatedPopulation: 40,
      },
    ],
    territories: [
      {
        id: 'terr_pedralva',
        ownerSocietyId: 'soc_pedralva',
        continentIndex: 0,
        anchorX: 2056,
        anchorZ: -432,
        maxRadius: 180,
      },
      {
        id: 'terr_remote',
        ownerSocietyId: 'soc_remote',
        continentIndex: 1,
        anchorX: -900,
        anchorZ: 800,
        maxRadius: 140,
      },
    ],
    settlements: [
      {
        id: PEDRALVA_VILLAGE_SETTLEMENT_ID,
        name: 'Pedralva',
        societyId: 'soc_pedralva',
        territoryId: 'terr_pedralva',
        continentIndex: 0,
        x: 2056,
        y: 12,
        z: -432,
        scale: 'town',
        population: 95,
        physicalLayout: {
          buildings: [],
          extraPlayerPieces: [rescuedPiece],
        },
      },
      {
        id: 'set_remote_outpost',
        name: 'Outrem',
        societyId: 'soc_remote',
        territoryId: 'terr_remote',
        continentIndex: 1,
        x: -900,
        y: 22,
        z: 800,
        scale: 'village',
        population: 40,
      },
    ],
    historicalEvents: [
      {
        id: 'ev_1',
        tick: 1,
        year: 1,
        type: 'founding',
        primarySocietyId: 'soc_pedralva',
        x: 2056,
        z: -432,
        summary: 'Pedralva founded',
        settlementId: PEDRALVA_VILLAGE_SETTLEMENT_ID,
      },
      {
        id: 'ev_2',
        tick: 2,
        year: 1,
        type: 'founding',
        primarySocietyId: 'soc_remote',
        x: -900,
        z: 800,
        summary: 'Outrem founded',
        settlementId: 'set_remote_outpost',
      },
    ],
  } as unknown as CivilizationWorldState;

  const res = removeVillageFromWorldState(state);
  assert.deepEqual(res.removedSettlementIds, [PEDRALVA_VILLAGE_SETTLEMENT_ID]);
  assert.equal(res.clearedBurghStreetAnchor, true);
  assert.equal(res.preservedPlayerPieces.length, 1);
  assert.equal(res.preservedPlayerPieces[0].id, 'player_extra_1');
  assert.equal(res.preservedPlayerPieces[0].settlementId, undefined);
  assert.equal(state.settlements.length, 1);
  assert.equal(state.settlements[0].id, 'set_remote_outpost');
  assert.equal(state.societies.length, 1);
  assert.equal(state.territories.length, 1);
  assert.equal(state.historicalEvents.length, 1);

  const storage = createMemoryStorage();
  const initialSave = loadFreeBuildWorldSave('alpha-seed', storage);
  assert.ok(initialSave.removedVillageIds.includes(PEDRALVA_VILLAGE_SETTLEMENT_ID));
  initialSave.preservedPlayerPieces = res.preservedPlayerPieces;
  saveFreeBuildWorldSave(initialSave, storage);

  const reloaded = loadFreeBuildWorldSave('alpha-seed', storage);
  assert.ok(reloaded.removedVillageIds.includes(PEDRALVA_VILLAGE_SETTLEMENT_ID));
  assert.equal(reloaded.preservedPlayerPieces.length, 1);
});

test('BuildingManager creative extensions: 75m reach, pitch/roll, floating, cluster, duplicate, batch, undo/redo', () => {
  const manager = new BuildingManager(FREE_BUILD_CONFIG);
  manager.enterBuildMode();
  manager.setCreativeOptions({
    enabled: true,
    allowFloating: true,
    maxReach: CREATIVE_MAX_REACH,
  });

  assert.equal(manager.creativeMaxReach, 75);
  assert.equal(manager.creativeAllowFloating, true);

  manager.selectPieceFromCatalog('wall');
  manager.setRotationAxis('pitch');
  manager.rotatePreview(false);
  assert.ok(Math.abs(manager.pitchRad) > 0.1);
  manager.setRotationAxis('roll');
  manager.rotatePreview(false);
  assert.ok(Math.abs(manager.rollRad) > 0.1);

  const p1 = makePiece('b_1', 'foundation', 100, 10, 100, 0, ['b_2']);
  const p2 = makePiece('b_2', 'wall', 100, 11.4, 101.5, 0, ['b_1']);
  const p3 = makePiece('b_3', 'foundation', 150, 10, 150, 0, []);
  manager.mountExternalStructures([p1, p2, p3]);

  const cluster = manager.getConnectedClusterIds('b_1');
  assert.deepEqual(cluster.sort(), ['b_1', 'b_2']);

  const inspected = manager.inspectStructure('b_2');
  assert.ok(inspected);
  assert.equal(inspected.pieceId, 'wall');
  assert.equal(inspected.connectionsCount, 1);

  const copies = manager.duplicateIds(cluster, { x: 8, y: 0, z: 0 });
  assert.equal(copies.length, 2);
  assert.equal(manager.structures.length, 5);

  const undo = new CreativeUndoHistory();
  undo.push({ kind: 'add_pieces', label: 'Duplicar', pieces: copies });
  const undone = undo.popUndo();
  assert.ok(undone && undone.kind === 'add_pieces');
  manager.removeBatchByIds(undone.pieces.map((p) => p.id));
  assert.equal(manager.structures.length, 3);

  const redone = undo.popRedo();
  assert.ok(redone && redone.kind === 'add_pieces');
  manager.mountExternalStructures(redone.pieces);
  assert.equal(manager.structures.length, 5);
});

test('evaluateFreeBuildPavingAt returns terrain-conforming street and plaza surfaces', () => {
  const paving = {
    streets: [
      {
        id: 'st_main',
        name: 'Rua Principal',
        hierarchy: 'rua_principal' as const,
        surfaceKind: 'cobble' as const,
        width: 5,
        points: [
          { x: 0, z: 0 },
          { x: 30, z: 0 },
        ],
        createdAt: 1,
      },
      {
        id: 'st_timber',
        name: 'Passadiço',
        hierarchy: 'viela' as const,
        surfaceKind: 'timber' as const,
        width: 2.4,
        points: [
          { x: 0, z: 20 },
          { x: 20, z: 20 },
        ],
        createdAt: 2,
      },
    ],
    plazas: [
      {
        id: 'pl_1',
        name: 'Largo Central',
        surfaceKind: 'stone' as const,
        centerX: 50,
        centerZ: 0,
        radius: 10,
        createdAt: 3,
      },
    ],
  };

  const streetSample = evaluateFreeBuildPavingAt(15, 0.2, paving, 1337);
  assert.ok(streetSample);
  assert.equal(streetSample.tier, 'main');
  assert.equal(streetSample.isCorePaving, true);

  const timberSample = evaluateFreeBuildPavingAt(10, 20, paving, 1337);
  assert.ok(timberSample);
  assert.equal(timberSample.tier, 'alley');

  const plazaSample = evaluateFreeBuildPavingAt(52, 2, paving, 1337);
  assert.ok(plazaSample);
  assert.equal(plazaSample.tier, 'pocket');

  const outsideSample = evaluateFreeBuildPavingAt(100, 100, paving, 1337);
  assert.equal(outsideSample, null);
  assert.equal(isPointOnFreeBuildPaving(15, 0, paving), true);
  assert.equal(isPointOnFreeBuildPaving(100, 100, paving), false);
});

test('ArchitecturalOperationRecorder emits semantic events and reconstructs timeline summary', () => {
  const recorder = new ArchitecturalOperationRecorder();
  const f1 = makePiece('p1', 'foundation', 0, 10, 0, 0, []);
  const w1 = makePiece('p2', 'wall', -1.5, 11.4, 0, 0, ['p1']);
  const w2 = makePiece('p3', 'wall', 1.5, 11.4, 0, 0, ['p1']);
  const w3 = makePiece('p4', 'wall', 0, 11.4, -1.5, Math.PI * 0.5, ['p1']);
  const d1 = makePiece('p5', 'door', 0, 11.4, 1.5, Math.PI * 0.5, ['p1']);
  const fl2 = makePiece('p6', 'floor', 0, 14.0, 0, 0, ['p2']);
  const rf1 = makePiece('p7', 'roof_gable', 0, 15.2, 0, 0, ['p6']);

  const all: BuildingInstance[] = [];
  for (const piece of [f1, w1, w2, w3, d1, fl2, rf1]) {
    all.push(piece);
    recorder.recordPiecePlaced(piece, all);
  }

  const events = recorder.getEvents();
  const types = new Set(events.map((e) => e.type));
  assert.ok(types.has('place_piece'));
  assert.ok(types.has('connect_pieces'));
  assert.ok(types.has('structure_formed'));
  assert.ok(types.has('entrance_added'));
  assert.ok(types.has('story_added'));
  assert.ok(types.has('roof_added'));
  assert.ok(types.has('room_detected'));

  const summary = ArchitecturalOperationRecorder.reconstructTimelineSummary(events);
  assert.equal(summary.totalPlaced, 7);
  assert.ok(summary.roomsDetected >= 1);
});

test('Blueprint extraction/instantiation, urban analysis, and separated knowledge base round-trip', () => {
  const flatWorld = { getElevationAt: () => 10 };
  const houseA: BuildingInstance[] = [
    makePiece('a1', 'foundation', 10, 10, 10, 0, ['a2', 'a3', 'a4', 'a5']),
    makePiece('a2', 'wall', 8.5, 11.4, 10, 0, ['a1']),
    makePiece('a3', 'wall', 11.5, 11.4, 10, 0, ['a1']),
    makePiece('a4', 'wall', 10, 11.4, 8.5, Math.PI * 0.5, ['a1']),
    makePiece('a5', 'door', 10, 11.4, 11.5, 0, ['a1']),
    makePiece('a6', 'roof_gable', 10, 14.0, 10, 0, ['a2', 'a3']),
  ];
  const houseB: BuildingInstance[] = [
    makePiece('b1', 'foundation', 20, 10, 10, 0, ['b2']),
    makePiece('b2', 'market_stall', 20, 11.4, 10, 0, ['b1']),
  ];
  const paving = {
    streets: [
      {
        id: 'st_1',
        name: 'Rua do Mercado',
        hierarchy: 'rua_principal' as const,
        surfaceKind: 'cobble' as const,
        width: 4.8,
        points: [
          { x: 0, z: 18 },
          { x: 35, z: 18 },
        ],
        createdAt: 1,
      },
    ],
    plazas: [
      {
        id: 'pl_1',
        name: 'Praça da Fonte',
        surfaceKind: 'stone' as const,
        centerX: 15,
        centerZ: 24,
        radius: 6,
        createdAt: 2,
      },
    ],
  };

  const bp = extractArchitecturalBlueprint({
    id: 'bp_casa_1',
    name: 'Casa Térrea da Rua',
    category: 'residencia',
    functionLabel: 'Moradia familiar',
    pieces: houseA,
    allStructures: [...houseA, ...houseB],
    paving,
    world: flatWorld,
    sourceSeed: 'seed-x',
  });

  assert.equal(bp.structural.pieceCount, 6);
  assert.equal(bp.structural.entranceCount, 1);
  assert.equal(bp.structural.hasRoofCoverage, true);
  assert.equal(bp.urbanContext.nearestStreetId, 'st_1');

  let seq = 100;
  const spawned = instantiateArchitecturalBlueprint(
    bp,
    { x: 200, y: 15, z: -50, yaw: Math.PI * 0.5 },
    () => `inst_${++seq}`,
  );
  assert.equal(spawned.length, 6);
  assert.ok(spawned.every((s) => s.id.startsWith('inst_')));
  // Verify connections were remapped to new IDs rather than old bp_* IDs
  const spawnedIds = new Set(spawned.map((s) => s.id));
  for (const s of spawned) {
    for (const cid of s.connections) {
      assert.ok(spawnedIds.has(cid));
    }
  }

  const storage = createMemoryStorage();
  const kb = new CivilizationKnowledgeBase(storage);
  kb.registerArchitecturalBlueprint(bp);

  const urban = analyzeUrbanLayout([...houseA, ...houseB], paving, flatWorld, [bp]);
  assert.equal(urban.streets.length, 1);
  assert.equal(urban.plazas.length, 1);
  assert.equal(urban.lots.length, 2);
  kb.syncObservedUrbanLayout(urban);

  const neigh = extractNeighborhoodPattern({
    id: 'neigh_1',
    name: 'Setor Residencial Sul',
    districtRole: 'nucleo_residencial',
    blueprints: kb.getArchitecturalKnowledge().blueprints,
    lots: urban.lots,
    streets: urban.streets,
    plazas: urban.plazas,
  });
  kb.registerNeighborhoodPattern(neigh);

  // Verify separated storage reload preserves both architectural & urbanistic domains
  const kbReloaded = new CivilizationKnowledgeBase(storage);
  assert.equal(kbReloaded.getArchitecturalKnowledge().blueprints.length, 1);
  assert.equal(kbReloaded.getArchitecturalKnowledge().patterns.length, 1);
  assert.equal(kbReloaded.getUrbanisticKnowledge().neighborhoodPatterns.length, 1);
  assert.equal(kbReloaded.getUrbanisticKnowledge().lots.length, 2);
  assert.ok(
    kbReloaded
      .getUrbanisticKnowledge()
      .neighborhoodPatterns[0].compatibleCivilizationArchetypes.includes('burgh_craft_quarter'),
  );
});
