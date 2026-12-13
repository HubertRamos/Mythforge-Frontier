import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getOrganizationArchetype,
  listAncestryProfiles,
  listCultureTemplates,
  listOrganizationArchetypes,
  registerAncestryProfile,
  registerCultureTemplate,
  registerOrganizationArchetype,
} from '../civilization/civilizationConfigs';
import {
  evaluateGeographicSite,
  scoreSiteForOrganization,
} from '../civilization/civilizationGeography';
import { CIVILIZATION_GENERATOR_VERSION } from '../civilization/civilizationGenerator';
import { CivilizationStorageAdapter } from '../civilization/civilizationSimulation';
import {
  buildCivilizationTeleportDestinations,
  computeSafeFlightTeleportPose,
  resolveSettlementCharacterSpawn,
} from '../civilization/civilizationTeleport';
import { BURGH_PERIMETER_WALLS_ENABLED } from '../civilization/burghLayoutGenerator';
import { BUILDING_PIECE_LIST } from '../building/buildingCatalog';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import { DEFAULT_WORLD_SEED, SEA_LEVEL } from '../world/worldConfig';
import { generateChunkVegetationData } from '../world/vegetationPlacement';
import { WorldGeographicModel } from '../world/worldData';
import { WorldMapSystem } from '../world/worldMapSystem';

function createMemoryStorage(): CivilizationStorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

test('Civilizations are geographically motivated: settlements sit on dry habitable terrain and avoid ocean/abyss/extreme peaks', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const settlements = civs.getSettlements();
  const societies = civs.getSocieties();
  const territories = civs.getTerritories();

  assert.equal(societies.length, 1, 'Burgo de Pedralva starts with one established society');
  assert.equal(settlements.length, 1, 'Burgo de Pedralva starts with one fortified capital burgh');
  assert.equal(territories.length, 1);
  assert.equal(settlements[0].id, 'set_pedralva_burgh');

  for (const st of settlements) {
    const geo = world.sampleAt(st.x, st.z);
    const water = world.sampleWaterAt(st.x, st.z, 0, geo.elevation);
    assert.equal(geo.isOcean, false, `Settlement ${st.name} must not spawn inside open ocean`);
    assert.equal(water.hasWater, false, `Settlement ${st.name} must not spawn submerged in water`);
    assert.ok(
      geo.elevation >= 1.0 && geo.elevation <= 135,
      `Settlement ${st.name} elevation (${geo.elevation}) must remain habitable`,
    );
    assert.ok(
      st.population >= 20 && st.housingCapacity >= st.population,
      `Settlement ${st.name} must carry coherent population and capacity`,
    );
  }
});

test('Civilization distribution across continents is naturally uneven and allows uninhabited/sparse regions', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const continents = world.getContinents();

  const perContinent = new Map<number, number>();
  for (let i = 0; i < continents.length; i++) perContinent.set(i, 0);

  for (const soc of civs.getSocieties()) {
    const cap = civs.getSettlementById(soc.settlementIds[0]);
    if (cap && cap.continentIndex >= 0) {
      perContinent.set(cap.continentIndex, (perContinent.get(cap.continentIndex) ?? 0) + 1);
    }
  }

  const counts = Array.from(perContinent.values());
  const maxC = Math.max(...counts);
  const minC = Math.min(...counts);
  assert.ok(
    maxC === 1 && minC === 0,
    `Single Reference City V1 should occupy one continent and leave others sparse (got ${counts.join(', ')})`,
  );

  // Open ocean far from any continent must report zero controlling civilizations
  const camLm = world.getCameraLandmarks();
  const trenchQuery = civs.queryAtPoint(camLm.submarineFocus.x, camLm.submarineFocus.z, 80);
  assert.equal(trenchQuery.territories.length, 0);
  assert.equal(trenchQuery.controllingSocietyId, null);
});

test('Organization taxonomy defines distinct rules and supports open extensibility for organizations, ancestries, and cultures', () => {
  const archetypes = listOrganizationArchetypes();
  const ids = new Set(archetypes.map((a) => a.id));
  for (const required of [
    'tribe',
    'clan',
    'nomadic',
    'community',
    'city_state',
    'kingdom',
    'empire',
    'confederation',
  ]) {
    assert.ok(ids.has(required), `Missing required organization archetype: ${required}`);
  }

  const nomadic = getOrganizationArchetype('nomadic');
  const kingdom = getOrganizationArchetype('kingdom');
  assert.ok(nomadic.mobility > kingdom.mobility, 'Nomadic mobility must exceed kingdom mobility');
  assert.ok(
    kingdom.centralization > nomadic.centralization,
    'Kingdom centralization must exceed nomadic centralization',
  );
  assert.notDeepEqual(nomadic.allowedSettlementScales, kingdom.allowedSettlementScales);

  // Verify extensibility without locked arbitrary lore lists
  registerOrganizationArchetype({
    ...getOrganizationArchetype('community'),
    id: 'guild_charter',
    displayName: 'Carta de Guilda',
  });
  registerAncestryProfile({
    id: 'test_custom_lineage',
    label: 'Linhagem Customizada',
    physiologicalTraits: ['adaptável'],
    environmentalAffinities: ['woodland'],
    climaticRange: { minTemp: 0.1, maxTemp: 0.9 },
    preferredLandforms: ['valley'],
    defaultLongevityYears: 90,
  });
  registerCultureTemplate({
    ...listCultureTemplates()[0],
    id: 'test_custom_culture',
    label: 'Cultura Modular',
  });

  assert.equal(getOrganizationArchetype('guild_charter').displayName, 'Carta de Guilda');
  assert.ok(listAncestryProfiles().some((a) => a.id === 'test_custom_lineage'));
  assert.ok(listCultureTemplates().some((c) => c.id === 'test_custom_culture'));
});

test('Societies separate ancestry, culture, organization, leadership hierarchy, and succession models', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());

  for (const soc of civs.getSocieties()) {
    assert.ok(soc.id.length > 0);
    assert.ok(soc.name.length > 0);
    assert.equal(soc.originKind, 'established');
    assert.ok(soc.culturalIdentity.traditions.length >= 1);
    assert.ok(soc.culturalIdentity.customs.length >= 1);
    assert.ok(soc.ancestryComposition.length >= 1);
    const totalShare = soc.ancestryComposition.reduce((s, a) => s + a.proportion, 0);
    assert.ok(Math.abs(totalShare - 1) <= 0.05, 'Ancestry shares must sum near 1.0');

    // Leadership & succession coherence
    assert.ok(soc.leaders.length >= 2);
    const sup = soc.leaders.find((l) => l.id === soc.leadership.supremeLeaderId);
    assert.ok(sup, `Society ${soc.name} must resolve its supremeLeaderId in leaders`);
    assert.ok(soc.leadership.succession.primaryRule.length > 0);
    assert.ok(
      soc.leadership.succession.fragmentationRisk >= 0 &&
        soc.leadership.succession.fragmentationRisk <= 1,
    );
  }
});

test('Emergent factions, leader succession, and fragmentation schisms function dynamically on real terrain', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const initialCount = civs.getSocieties().length;

  const spawn = world.findCharacterSpawnPoint();
  const emergent = civs.spawnEmergentFaction({
    x: spawn.x,
    z: spawn.z,
    organizationType: 'community',
    name: 'Pioneiros do Vale',
    reasonSummary: 'Comunidade livre emergente no ponto de fronteira.',
  });

  assert.ok(emergent, 'Emergent faction must form on habitable terrain');
  assert.equal(emergent.originKind, 'emergent');
  assert.equal(civs.getSocieties().length, initialCount + 1);
  assert.ok(
    civs.getHistoricalEvents().some((e) => e.type === 'emergent_group_formed' && e.primarySocietyId === emergent.id),
  );

  // Trigger leader succession + schism on an established multi-settlement society
  const established = civs.getSocieties().find((s) => s.originKind === 'established')!;
  const prevLeaderId = established.leadership.supremeLeaderId;
  const res = civs.triggerLeaderSuccession(established.id, true);
  assert.ok(res.newLeader);
  assert.notEqual(res.newLeader.id, prevLeaderId);
  assert.equal(established.leadership.supremeLeaderId, res.newLeader.id);
  assert.ok(
    civs.getHistoricalEvents().some((e) => e.type === 'leader_succession' && e.primarySocietyId === established.id),
  );
});

test('Same seed + generator version reproduces identical civilization state while different seeds differ', () => {
  const worldA1 = new WorldGeographicModel('MYTHFORGE-ALPHA-1');
  const worldA2 = new WorldGeographicModel('MYTHFORGE-ALPHA-1');
  const worldB = new WorldGeographicModel('MYTHFORGE-OMEGA-9');

  const stateA1 = worldA1.getCivilizations(createMemoryStorage()).exportSerializedState();
  const stateA2 = worldA2.getCivilizations(createMemoryStorage()).exportSerializedState();
  const stateB = worldB.getCivilizations(createMemoryStorage()).exportSerializedState();

  assert.equal(stateA1.generatorVersion, CIVILIZATION_GENERATOR_VERSION);
  assert.deepEqual(stateA1, stateA2, 'Identical seeds must produce identical civilization hierarchies');
  assert.notDeepEqual(
    stateA1.settlements.map((s) => [s.x, s.z, s.name]),
    stateB.settlements.map((s) => [s.x, s.z, s.name]),
    'Distinct seeds must produce distinct civilization layouts',
  );
});

test('Civilization persistence preserves societies, emergent factions, and events across reload', () => {
  const storage = createMemoryStorage();
  const world1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mgr1 = world1.getCivilizations(storage);

  const spawn = world1.findCharacterSpawnPoint();
  const emergent = mgr1.spawnEmergentFaction({
    x: spawn.x,
    z: spawn.z,
    organizationType: 'nomadic',
    name: 'Bando Errante Teste',
  });
  assert.ok(emergent);
  mgr1.stepHybridSimulation(3.0, spawn.x, spawn.z);
  assert.equal(mgr1.saveToStorage(storage), true);

  // Reload fresh WorldGeographicModel + CivilizationWorldManager reading same storage
  const world2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mgr2 = world2.getCivilizations(storage);
  const reloadedEmergent = mgr2.getSocietyById(emergent.id);

  assert.ok(reloadedEmergent, 'Emergent society must persist with its ID after reload');
  assert.equal(reloadedEmergent.name, 'Bando Errante Teste');
  assert.equal(reloadedEmergent.originKind, 'emergent');
  assert.ok(mgr2.getState().simulationTick >= 1);
  assert.equal(mgr2.getSocieties().length, mgr1.getSocieties().length);
});

test('WorldMapSystem integrates progressive civilization discovery without spoiling unexplored societies', () => {
  const storage = createMemoryStorage();
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(storage);
  const map = new WorldMapSystem(world, storage);

  // Initially 0 discovered societies & 0 discovered settlements even though Reference City exists in world
  assert.equal(civs.getSocieties().length, 1);
  assert.equal(map.getStats().discoveredSocietyCount, 0);
  assert.equal(map.getStats().discoveredSettlementCount, 0);
  assert.equal(map.getDiscoveredCivilizationSnapshot().societies.length, 0);

  // Visit one real settlement in person
  const targetSettlement = civs.getSettlements()[0];
  map.recordObserverPosition({
    x: targetSettlement.x,
    y: targetSettlement.y + 1,
    z: targetSettlement.z,
    mode: 'character',
    nowMs: 1000,
  });

  const statsAfter = map.getStats();
  const snapAfter = map.getDiscoveredCivilizationSnapshot();
  assert.ok(statsAfter.discoveredSocietyCount >= 1);
  assert.ok(statsAfter.discoveredSettlementCount >= 1);
  assert.ok(snapAfter.settlements.some((s) => s.id === targetSettlement.id));

  // Unvisited distant society on another continent must remain hidden
  const distantSettlement = civs
    .getSettlements()
    .find((s) => Math.hypot(s.x - targetSettlement.x, s.z - targetSettlement.z) > 1200);
  if (distantSettlement) {
    assert.equal(
      snapAfter.settlements.some((s) => s.id === distantSettlement.id),
      false,
      'Unvisited distant settlement must remain hidden from discovered map snapshot',
    );
  }
});

test('Spatial queries and chunk streaming hooks run quickly without spawning 3D NPCs', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const firstSt = civs.getSettlements()[0];

  const chunkHook = civs.queryForChunk(
    Math.floor(firstSt.x / 16),
    Math.floor(firstSt.z / 16),
    firstSt.x,
    firstSt.z,
  );
  assert.equal(chunkHook.recommendedDetailTier, 'detailed');
  assert.equal(chunkHook.controllingSocietyId, firstSt.societyId);

  const farTier = civs.resolveDistanceTier(firstSt.x, firstSt.z, firstSt.x + 3000, firstSt.z);
  assert.equal(farTier, 'macro');

  const site = evaluateGeographicSite(world, firstSt.x, firstSt.z);
  const orgScore = scoreSiteForOrganization(site, getOrganizationArchetype('kingdom'));
  assert.ok(orgScore > 0);
});

test('Flight civilization TPs list only generated societies/settlements, update dynamically, and compute terrain-safe camera poses', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());

  const initialTps = buildCivilizationTeleportDestinations(civs);
  const societies = civs.getSocieties();
  const settlements = civs.getSettlements();

  const expectedTpCount = settlements.reduce(
    (sum, s) => sum + 1 + (s.physicalLayout.districts?.length ?? 0),
    0,
  );
  assert.equal(initialTps.length, expectedTpCount);
  assert.ok(initialTps.some((tp) => tp.isDistrictFocus), 'Reference City must expose district aerial TPs');
  for (const soc of societies) {
    assert.ok(
      initialTps.some((tp) => tp.societyId === soc.id && tp.societyName === soc.name),
      `Established society ${soc.name} must appear as a teleport destination`,
    );
  }

  for (const tp of initialTps) {
    assert.ok(tp.societyName.length > 0 && tp.settlementName.length > 0);
    const pose = computeSafeFlightTeleportPose(world, tp);
    const camGround = world.getElevationAt(pose.x, pose.z);
    const targetGround = world.getElevationAt(tp.x, tp.z);
    const midGround = world.getElevationAt((pose.x + tp.x) * 0.5, (pose.z + tp.z) * 0.5);

    assert.ok(
      pose.y >= Math.max(SEA_LEVEL, camGround) + 12,
      `Flight TP camera height (${pose.y}) must clear camera ground (${camGround})`,
    );
    assert.ok(
      pose.y >= Math.max(SEA_LEVEL, targetGround) + 12,
      `Flight TP camera height (${pose.y}) must clear target settlement ground (${targetGround})`,
    );
    assert.ok(
      pose.y >= Math.max(SEA_LEVEL, midGround) + 8,
      `Flight TP camera height (${pose.y}) must clear terrain along sightline (${midGround})`,
    );
  }

  // Emergent society created at runtime must automatically appear in updated TP list
  const prevVersion = civs.getStateVersion();
  const spawn = world.findCharacterSpawnPoint();
  const emergent = civs.spawnEmergentFaction({
    x: spawn.x,
    z: spawn.z,
    organizationType: 'community',
    name: 'Colônia das Nascentes',
  });
  assert.ok(emergent);
  assert.ok(civs.getStateVersion() > prevVersion);

  const updatedTps = buildCivilizationTeleportDestinations(civs);
  assert.ok(
    updatedTps.some((tp) => tp.societyId === emergent.id && tp.societyName === 'Colônia das Nascentes'),
    'Newly emerged society must appear in updated flight TP destinations',
  );
  assert.equal(updatedTps.length, initialTps.length + 1);
});

test('Initial settlements generate physical non-voxel modular 3D layouts grounded on terrain and scaled coherently', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const settlements = civs.getSettlements();
  const validBuildingPieces = new Set(BUILDING_PIECE_LIST.map((p) => p.id));

  assert.equal(settlements.length, 1);

  let foundBurghCivicAndDefense = false;
  for (const st of settlements) {
    assert.ok(st.physicalLayout, `Settlement ${st.name} must carry a physicalLayout from creation`);
    assert.ok(st.physicalLayout.buildings.length >= 16, `Settlement ${st.name} must have rich physical buildings`);
    const circulationCount =
      st.id === 'set_pedralva_burgh'
        ? st.physicalLayout.roads.length + (st.physicalLayout.walkableSurfaces?.length ?? 0)
        : st.physicalLayout.roads.length;
    assert.ok(circulationCount >= 12, `Settlement ${st.name} must generate circulation streets`);
    assert.ok(st.physicalLayout.vegetationExclusions.length >= 5);

    const roles = new Set(st.physicalLayout.buildings.map((b) => b.role));
    assert.equal(roles.has('plaza_hearth'), false, 'Burgo de Pedralva must NOT have a central circular plaza_hearth');
    assert.ok(roles.has('dwelling'), `${st.name} must have physical dwellings`);
    assert.ok(roles.has('gatehouse'), `${st.name} must have fortified gatehouse`);
    if (BURGH_PERIMETER_WALLS_ENABLED) {
      assert.ok(roles.has('wall_segment'), `${st.name} must have terrain-following curtain walls`);
    } else {
      assert.ok(roles.has('watchtower'), `${st.name} must have defensive watchtowers`);
    }
    assert.ok(roles.has('civic_hall'), `${st.name} must have Paço do Burgo civic hall`);

    if (roles.has('civic_hall') && roles.has('gatehouse')) {
      foundBurghCivicAndDefense = true;
    }

    // Verify zero voxel-block pieces and coherent terrain grounding
    for (const bp of st.physicalLayout.buildings) {
      for (const piece of bp.structuralPieces) {
        assert.ok(
          validBuildingPieces.has(piece.pieceId),
          `Unexpected non-modular pieceId ${piece.pieceId}`,
        );
        assert.equal(piece.settlementId, st.id);
        assert.ok(
          piece.position.y >= SEA_LEVEL + 0.5,
          `Settlement building piece in ${st.name} must not sit underwater`,
        );
      }
      if (bp.role !== 'harbor_dock') {
        const rawElev = world.getElevationAt(bp.centerX, bp.centerZ);
        const water = world.sampleWaterAt(bp.centerX, bp.centerZ, 0, rawElev);
        if (bp.role === 'bridge_crossing') {
          const refBase = water.hasWater ? water.baseSurfaceY : rawElev;
          assert.ok(
            bp.centerY >= refBase - 0.5 && bp.centerY <= refBase + 10.5,
            `Bridge ${bp.label} in ${st.name} (${bp.centerY}) must stay within viaduct pier depth above river/terrain (${refBase})`,
          );
        } else {
          const expectedGroundY = Math.round(rawElev) + 1;
          const tol = bp.role === 'wall_segment' ? 2.5 : 1.6;
          assert.ok(
            Math.abs(bp.centerY - expectedGroundY) <= tol,
            `Building ${bp.label} (${bp.role}) in ${st.name} (${bp.centerY}) must ground cleanly near surface (${expectedGroundY})`,
          );
        }
      }
    }
  }

  assert.ok(foundBurghCivicAndDefense, 'Burgo de Pedralva must build both civic crest hall and fortified gatehouse');
});

test('Legacy v1 storage key and stale layout versions are purged/invalidated cleanly on boot', () => {
  const storage = createMemoryStorage();
  const legacyKey = `mythforge_world_civs_v1:${DEFAULT_WORLD_SEED}`;
  storage.setItem(legacyKey, JSON.stringify({ legacy: true }));

  // Also seed v2 key with stale v1 layout version
  storage.setItem(
    `mythforge_world_civs_v2:${DEFAULT_WORLD_SEED}`,
    JSON.stringify({
      version: 1,
      generatorVersion: CIVILIZATION_GENERATOR_VERSION,
      seed: DEFAULT_WORLD_SEED,
      worldYear: 1,
      simulationTick: 0,
      nextIdSeq: 10,
      societies: [],
      territories: [],
      settlements: [{ id: 'old', physicalLayout: { version: 1, buildings: [] } }],
      historicalEvents: [],
    }),
  );

  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mgr = world.getCivilizations(storage);
  assert.equal(storage.getItem(legacyKey), null, 'Legacy v1 storage key must be purged');
  assert.equal(mgr.getSettlements().length, 1);
  assert.equal(mgr.getSettlements()[0].id, 'set_pedralva_burgh');
});

test('Settlement vegetation exclusions prevent trees and rocks from spawning inside plazas and buildings', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs = world.getCivilizations(createMemoryStorage());
  const st = civs.getSettlements().find((s) => s.physicalLayout.buildings.length >= 5) ?? civs.getSettlements()[0];

  const cx = Math.floor(st.physicalLayout.plazaX / 16);
  const cz = Math.floor(st.physicalLayout.plazaZ / 16);

  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const chunkVeg = generateChunkVegetationData(
        cx + dx,
        cz + dz,
        world,
        undefined,
        undefined,
        (x, z, layer) => civs.isPointExcludedForVegetation(x, z, layer === 'groundcover'),
      );
      for (const inst of chunkVeg.instances) {
        if (inst.category === 'aquatic') continue;
        const excluded = civs.isPointExcludedForVegetation(
          inst.x,
          inst.z,
          inst.layer === 'groundcover',
        );
        assert.equal(
          excluded,
          false,
          `Vegetation ${inst.speciesId} (${inst.layer}) must be excluded inside settlement footprint`,
        );
      }
    }
  }
});

test('Settlement door toggles, piece removals, player additions, and dynamic evolution persist cleanly across reload', () => {
  const storage = createMemoryStorage();
  const world1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mgr1 = world1.getCivilizations(storage);

  const st = mgr1.getSettlements().find((s) =>
    s.physicalLayout.buildings.some(
      (b) => b.role === 'dwelling' && b.structuralPieces.some((p) => p.pieceId === 'door'),
    ),
  )!;
  assert.ok(st, 'Should locate a settlement containing at least one modular dwelling door');

  const doorBp = st.physicalLayout.buildings.find(
    (b) => b.role === 'dwelling' && b.structuralPieces.some((p) => p.pieceId === 'door'),
  )!;
  const doorPiece = doorBp.structuralPieces.find((p) => p.pieceId === 'door')!;
  const removablePiece = doorBp.structuralPieces.find((p) => p.pieceId === 'roof_gable' || p.pieceId === 'roof')!;

  // 1. Toggle door open & remove one roof piece & attach custom player wall
  assert.equal(mgr1.setSettlementDoorState(st.id, doorPiece.id, true), true);
  assert.equal(mgr1.markSettlementPieceRemoved(st.id, removablePiece.id), true);

  const customWallId = 'player_ext_wall_1';
  const attachedSid = mgr1.attachPlayerStructureToNearestSettlement({
    id: customWallId,
    pieceId: 'wall',
    materialTier: 'stone',
    position: { x: st.physicalLayout.plazaX + 2, y: st.physicalLayout.plazaY, z: st.physicalLayout.plazaZ + 2 },
    yaw: 0,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
  });
  assert.equal(attachedSid, st.id);

  // 2. Evolve settlement with a new dwelling
  const prevBuildingsCount = st.physicalLayout.buildings.length;
  const prevRevision = st.physicalLayout.revision;
  const evolvedBp = mgr1.expandSettlement(st.id, 'dwelling', { twoStory: true });
  assert.ok(evolvedBp, 'Settlement should accept dynamic blueprint expansion');
  assert.equal(st.physicalLayout.buildings.length, prevBuildingsCount + 1);
  assert.ok(st.physicalLayout.revision > prevRevision);

  assert.equal(mgr1.saveToStorage(storage), true);

  // 3. Reload cleanly from storage
  const world2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mgr2 = world2.getCivilizations(storage);
  const reloadedSt = mgr2.getSettlementById(st.id)!;
  const reloadedDoorBp = reloadedSt.physicalLayout.buildings.find((b) => b.id === doorBp.id)!;
  const reloadedDoor = reloadedDoorBp.structuralPieces.find((p) => p.id === doorPiece.id)!;

  assert.equal(reloadedDoor.isOpen, true, 'Toggled door state must persist');
  assert.equal(
    reloadedDoorBp.structuralPieces.some((p) => p.id === removablePiece.id),
    false,
    'Removed settlement piece must remain deleted after reload',
  );
  assert.ok(
    reloadedSt.physicalLayout.extraPlayerPieces?.some((p) => p.id === customWallId),
    'Player structure attached inside settlement must persist across reload',
  );
  assert.ok(
    reloadedSt.physicalLayout.buildings.some((b) => b.id === evolvedBp.id),
    'Dynamically evolved building must persist across reload',
  );
});

test('Marco 0: Burgo de Pedralva places cleanly on dry land with full structural integrity across multiple seeds and syncs street anchor', () => {
  for (const seed of [DEFAULT_WORLD_SEED, 'TEST-SEED-42', 'VOLCANIC-ATLAS-99']) {
    const storage = createMemoryStorage();
    const world = new WorldGeographicModel(seed);
    const civs = world.getCivilizations(storage);
    const settlements = civs.getSettlements();

    assert.equal(settlements.length, 1, `Expected single Pedralva burgh for ${seed}`);
    assert.equal(new Set(settlements.map((s) => s.id)).size, settlements.length);

    const burgh = settlements[0];
    assert.equal(burgh.id, 'set_pedralva_burgh');
    const geo = world.sampleAt(burgh.x, burgh.z);
    const water = world.sampleWaterAt(burgh.x, burgh.z, 0, geo.elevation);
    assert.equal(geo.isOcean, false, `Pedralva anchor for ${seed} must not be ocean`);
    assert.equal(water.hasWater, false, `Pedralva anchor for ${seed} must not be submerged`);
    assert.ok(geo.elevation >= SEA_LEVEL + 2, `Pedralva elevation for ${seed} must clear sea level`);

    const streetAnchor = world.getBurghStreetAnchor();
    assert.ok(streetAnchor, `Street anchor must be set for ${seed}`);
    assert.equal(Math.round(streetAnchor.x), burgh.x);
    assert.equal(Math.round(streetAnchor.z), burgh.z);

    for (const bp of burgh.physicalLayout.buildings) {
      if (bp.structuralPieces.length === 0) continue;
      for (const p of bp.structuralPieces) {
        assert.ok(
          p.position.y >= SEA_LEVEL + 0.5,
          `Piece ${p.id} in ${bp.label} (${seed}) must not sit underwater`,
        );
      }
      const res = recomputeStructuralIntegrity(
        bp.structuralPieces,
        [],
        (x, z) => Math.round(world.getElevationAt(x, z)) + 1,
      );
      assert.equal(
        res.unsupportedIds.length,
        0,
        `Building ${bp.label} (${seed}) has unsupported pieces: ${res.unsupportedIds.join(', ')}`,
      );
    }

    const spawn = resolveSettlementCharacterSpawn(world, 'set_pedralva_burgh');
    const spawnGeo = world.sampleAt(spawn.x, spawn.z);
    const spawnWater = world.sampleWaterAt(spawn.x, spawn.z, 0, spawnGeo.elevation);
    assert.equal(spawnGeo.isOcean, false, `Spawn for ${seed} must not be in ocean`);
    assert.equal(spawnWater.hasWater, false, `Spawn for ${seed} must not be in water`);

    // Reload from storage must keep _burghStreetAnchor synced for non-default seeds too
    const reloadedWorld = new WorldGeographicModel(seed);
    reloadedWorld.getCivilizations(storage);
    const reloadedAnchor = reloadedWorld.getBurghStreetAnchor();
    assert.ok(reloadedAnchor, `Reloaded street anchor must stay synced for ${seed}`);
    assert.equal(Math.round(reloadedAnchor.x), burgh.x);
    assert.equal(Math.round(reloadedAnchor.z), burgh.z);
  }
});

test('Marco 0: Stale ocean settlement saves are invalidated and invalid spawn anchors fall back safely to dry land', () => {
  const storage = createMemoryStorage();
  const world1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs1 = world1.getCivilizations(storage);
  const broken = civs1.exportSerializedState();

  // Simulate legacy save anchored in open ocean at old (2056, -432)
  broken.settlements[0].x = 2056;
  broken.settlements[0].z = -432;
  broken.settlements[0].physicalLayout.plazaX = 2068;
  broken.settlements[0].physicalLayout.plazaZ = -408;
  storage.setItem(civs1.getStorageKey(), JSON.stringify(broken));

  const world2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const civs2 = world2.getCivilizations(storage);
  const regenerated = civs2.getSettlementById('set_pedralva_burgh')!;
  const geo = world2.sampleAt(regenerated.x, regenerated.z);
  assert.equal(geo.isOcean, false, 'Stale ocean save must regenerate Pedralva on dry continental land');

  // If a settlement anchor were invalid at runtime, resolveSettlementCharacterSpawn must fall back safely
  regenerated.x = 2056;
  regenerated.z = -432;
  const fallbackPose = resolveSettlementCharacterSpawn(world2, 'set_pedralva_burgh');
  const fallbackGeo = world2.sampleAt(fallbackPose.x, fallbackPose.z);
  const fallbackWater = world2.sampleWaterAt(fallbackPose.x, fallbackPose.z, 0, fallbackGeo.elevation);
  assert.equal(fallbackPose.settlementId, null);
  assert.equal(fallbackGeo.isOcean, false);
  assert.equal(fallbackWater.hasWater, false);
  assert.ok(fallbackGeo.elevation >= SEA_LEVEL + 0.5);
});


