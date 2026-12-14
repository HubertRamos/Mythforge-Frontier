import test from 'node:test';
import assert from 'node:assert/strict';

import { FreeWorldCameraController } from '../camera/freeWorldCamera';
import { PEDRALVA_DEFAULT_ANCHOR } from '../civilization/burghRoadNetwork';
import { generateWorldCivilizations } from '../civilization/civilizationGenerator';
import { CivilizationWorldManager } from '../civilization/civilizationSimulation';
import {
  ATMOSPHERE_QUALITY_PRESETS,
  createAtmosphereFrameOutput,
  evaluateAtmosphereFrame,
} from '../world/worldAtmosphere';
import {
  CARTOGRAPHIC_FRAME,
  MAP_SPAN,
  evaluateContinentalMask,
  uvToWorld,
} from '../world/continentGenerator';
import {
  CHUNK_SIZE_X,
  DEFAULT_WORLD_SEED,
  SEA_LEVEL,
  SECTION_SIZE,
  WORLD_HALF_SIZE,
  WORLD_SIZE,
} from '../world/worldConfig';
import { WorldGeographicModel, WorldModificationStore } from '../world/worldData';
import {
  PEDRALVA_LEGACY_V1_ANCHOR,
  WORLD_GEO_LAYOUT_VERSION,
  migrateLegacy16x9Coord,
  migrateLegacy16x9WorldMods,
  migrateLegacyFreeBuildSave,
} from '../world/worldGeoMigration';
import { WORLD_MATERIAL_PROFILES } from '../world/worldMaterialSystem';
import { WorldMapSystem } from '../world/worldMapSystem';
import {
  getWorldPlayerStorageKey,
  loadWorldPlayerState,
  saveWorldPlayerState,
} from '../world/worldPlayerPersistence';

test('1:1 square cartography: zero continent/secondary overlaps, Mar de Valdris enclosed, Pedralva coastal', () => {
  assert.equal(WORLD_SIZE, 8192);
  assert.equal(MAP_SPAN, 8192);
  assert.equal(CARTOGRAPHIC_FRAME.width, CARTOGRAPHIC_FRAME.height);

  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const conts = world.getContinents();
  const eryndor = world.tectonics.secondaryLandmasses[0];
  const veyr = world.tectonics.secondaryLandmasses[1];

  const allBodies = [
    ...conts.map((c) => ({ name: c.name, polygon: c.polygon })),
    { name: eryndor.name, polygon: eryndor.polygon },
    { name: veyr.name, polygon: veyr.polygon },
  ];

  let overlapCount = 0;
  for (let z = -3900; z <= 3900; z += 128) {
    for (let x = -3900; x <= 3900; x += 128) {
      let hitCount = 0;
      for (const b of allBodies) {
        if (
          x >= b.polygon.minX &&
          x <= b.polygon.maxX &&
          z >= b.polygon.minZ &&
          z <= b.polygon.maxZ
        ) {
          const m = evaluateContinentalMask(x, z, world.tectonics);
          if (m.continentalness > 0.08) {
            hitCount++;
            break;
          }
        }
      }
      if (hitCount > 1) overlapCount++;
    }
  }
  assert.equal(overlapCount, 0, 'Continents and secondary landmasses must never overlap');

  const marCenter = uvToWorld(0.272, 0.236);
  const marGeo = world.sampleAt(marCenter.x, marCenter.z);
  assert.equal(marGeo.isOcean, true, 'Mar de Valdris center must be open inland sea');
  const northShore = world.sampleAt(uvToWorld(0.272, 0.160).x, uvToWorld(0.272, 0.160).z);
  const southShore = world.sampleAt(PEDRALVA_DEFAULT_ANCHOR.x, PEDRALVA_DEFAULT_ANCHOR.z);
  assert.equal(northShore.isOcean, false, 'North rim of Mar de Valdris must be Valdris land');
  assert.equal(southShore.isOcean, false, 'Pedralva on south shore of Mar de Valdris must be dry land');

  const camCtrl = new FreeWorldCameraController(1);
  const pos = camCtrl.getPosition();
  assert.equal(pos.x, 0);
  assert.ok(pos.y >= 6200 && pos.z >= 4000, 'Orbital camera must frame the 8192x8192 square world');
});

test('Skarnhal Fiordes snow & granite calibration: natural non-blown-out snow albedo + cooler daylight fill', () => {
  const snowProfile = WORLD_MATERIAL_PROFILES[7];
  const graniteProfile = WORLD_MATERIAL_PROFILES[6];
  assert.ok(snowProfile, 'Snow material profile 7 must exist');
  assert.ok(graniteProfile, 'Granite material profile 6 must exist');

  assert.ok(snowProfile.baseRgb[0] <= 0.80, `Snow baseRgb[0] must avoid pure-white blowout, got ${snowProfile.baseRgb[0]}`);
  assert.ok(snowProfile.baseRgb[2] >= snowProfile.baseRgb[0], 'Snow shadows should lean slightly cool');
  assert.ok(snowProfile.roughness >= 0.72, `Snow roughness must stay matte-crystalline (>=0.72), got ${snowProfile.roughness}`);
  assert.ok(
    snowProfile.baseRgb[0] - graniteProfile.baseRgb[0] >= 0.40,
    'Snow vs granite albedo contrast must remain strong and readable',
  );

  const evalMidday = (ecosystem: 'alpine_tundra' | 'temperate_forest', temp: number) => {
    const out = createAtmosphereFrameOutput();
    return evaluateAtmosphereFrame(
      {
        elapsed: 10,
        timeOfDay: 0.48,
        camX: 1600,
        camY: 160,
        camZ: -2100,
        focusX: 1600,
        focusY: 120,
        focusZ: -2100,
        altitudeAboveTerrain: 40,
        terrainElevation: 120,
        ecosystem,
        moisture: 0.55,
        temperature: temp,
        waterProximity: 0,
        underwater: false,
        submersionDepth: 0,
        waterSample: null,
        confinementScore: 0,
        fpBlend: 0,
        isRangedAim: false,
        isCharacterMode: true,
        effectiveVegetationRadius: 96,
        effectiveChunkRadius: 5,
      },
      ATMOSPHERE_QUALITY_PRESETS.high,
      { eclipseStrength: 0, tintHex: 0xffffff, tintStrength: 0 },
      out,
    );
  };

  const coldMidday = evalMidday('alpine_tundra', 0.10);
  const tempMidday = evalMidday('temperate_forest', 0.52);
  assert.ok(
    coldMidday.hemiIntensity < tempMidday.hemiIntensity,
    `Cold snow hemiIntensity (${coldMidday.hemiIntensity.toFixed(3)}) must be restrained below temperate (${tempMidday.hemiIntensity.toFixed(3)})`,
  );
  assert.ok(
    coldMidday.exposure < tempMidday.exposure,
    `Cold snow exposure (${coldMidday.exposure.toFixed(3)}) must be lower than temperate (${tempMidday.exposure.toFixed(3)})`,
  );
});

test('v1 (16:9) -> v2 (1:1) backward-compatible save migration preserves player, edits, fog, free-build, and Pedralva custom builds', () => {
  // 1. Coordinate & player persistence migration
  const migratedCoord = migrateLegacy16x9Coord(PEDRALVA_LEGACY_V1_ANCHOR.x + 12, PEDRALVA_LEGACY_V1_ANCHOR.z - 8);
  assert.equal(migratedCoord.x, PEDRALVA_DEFAULT_ANCHOR.x + 12);
  assert.equal(migratedCoord.z, PEDRALVA_DEFAULT_ANCHOR.z - 8);

  const memStore = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStore.set(k, v);
    },
    removeItem: (k: string) => {
      memStore.delete(k);
    },
  };

  // Inject a legacy v1 player save (no geoLayoutVersion)
  mockStorage.setItem(
    getWorldPlayerStorageKey(DEFAULT_WORLD_SEED),
    JSON.stringify({
      version: 1,
      seed: DEFAULT_WORLD_SEED,
      x: PEDRALVA_LEGACY_V1_ANCHOR.x,
      y: 20,
      z: PEDRALVA_LEGACY_V1_ANCHOR.z,
      yaw: 0.4,
      cameraAzimuthDeg: 22,
      hp: 100,
      maxHp: 100,
      hotbarIndex: 0,
      savedAt: 1000,
    }),
  );
  const loadedPlayer = loadWorldPlayerState(DEFAULT_WORLD_SEED, mockStorage);
  assert.ok(loadedPlayer);
  assert.equal(loadedPlayer.geoLayoutVersion, WORLD_GEO_LAYOUT_VERSION);
  assert.equal(loadedPlayer.x, PEDRALVA_DEFAULT_ANCHOR.x);
  assert.equal(loadedPlayer.z, PEDRALVA_DEFAULT_ANCHOR.z);

  saveWorldPlayerState(
    DEFAULT_WORLD_SEED,
    { x: -1755, y: 21, z: -1675, yaw: 0.2, cameraAzimuthDeg: 10, hp: 100, maxHp: 100, hotbarIndex: 1 },
    mockStorage,
  );
  const savedAgain = loadWorldPlayerState(DEFAULT_WORLD_SEED, mockStorage);
  assert.equal(savedAgain?.geoLayoutVersion, WORLD_GEO_LAYOUT_VERSION);

  // 2. World voxel modifications & vegetation removal migration
  const oldCx = Math.floor(PEDRALVA_LEGACY_V1_ANCHOR.x / CHUNK_SIZE_X);
  const oldCz = Math.floor(PEDRALVA_LEGACY_V1_ANCHOR.z / CHUNK_SIZE_X);
  const oldLx = PEDRALVA_LEGACY_V1_ANCHOR.x - oldCx * CHUNK_SIZE_X;
  const oldLz = PEDRALVA_LEGACY_V1_ANCHOR.z - oldCz * CHUNK_SIZE_X;
  const oldIdx = (3 * SECTION_SIZE + oldLz) * CHUNK_SIZE_X + oldLx;

  const modsMigrated = migrateLegacy16x9WorldMods({
    version: 1,
    seed: DEFAULT_WORLD_SEED,
    sections: [{ key: `${oldCx},1,${oldCz}`, entries: [[oldIdx, 9]] }],
    removedVegetationIds: [`${oldCx},${oldCz}:tree_01`],
  });
  assert.equal(modsMigrated.migrated, true);
  assert.equal(modsMigrated.state.geoLayoutVersion, WORLD_GEO_LAYOUT_VERSION);

  const modStore = new WorldModificationStore();
  modStore.importSerializedState(modsMigrated.state);
  const shiftedVegCenter = migrateLegacy16x9Coord(
    oldCx * CHUNK_SIZE_X + CHUNK_SIZE_X * 0.5,
    oldCz * CHUNK_SIZE_X + CHUNK_SIZE_X * 0.5,
  );
  const expectedVegCx = Math.floor(shiftedVegCenter.x / CHUNK_SIZE_X);
  const expectedVegCz = Math.floor(shiftedVegCenter.z / CHUNK_SIZE_X);
  assert.equal(
    modsMigrated.state.removedVegetationIds?.includes(`${expectedVegCx},${expectedVegCz}:tree_01`),
    true,
    'Removed vegetation ID must remap cleanly to v2 Pedralva chunk',
  );
  const expectedNewCx = Math.floor(PEDRALVA_DEFAULT_ANCHOR.x / CHUNK_SIZE_X);
  const expectedNewCz = Math.floor(PEDRALVA_DEFAULT_ANCHOR.z / CHUNK_SIZE_X);
  const expectedNewLx = PEDRALVA_DEFAULT_ANCHOR.x - expectedNewCx * CHUNK_SIZE_X;
  const expectedNewLz = PEDRALVA_DEFAULT_ANCHOR.z - expectedNewCz * CHUNK_SIZE_X;
  const secEdits = modStore.getSectionEdits(expectedNewCx, 1, expectedNewCz);
  assert.equal(
    secEdits?.get((3 * SECTION_SIZE + expectedNewLz) * CHUNK_SIZE_X + expectedNewLx),
    9,
    'Voxel edit must remap cleanly to v2 Pedralva voxel coordinate',
  );

  // 3. WorldMapSystem fog & marker migration
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mapStorage = {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memStore.set(k, v);
    },
  };
  const mapSysV1 = new WorldMapSystem(world, mapStorage);
  mapSysV1.recordObserverPosition({
    x: PEDRALVA_LEGACY_V1_ANCHOR.x,
    y: 20,
    z: PEDRALVA_LEGACY_V1_ANCHOR.z,
    mode: 'character',
    surfaceElevation: 18,
  });
  mapSysV1.createMarker({
    name: 'Acampamento Antigo',
    category: 'base',
    layer: 'surface',
    x: PEDRALVA_LEGACY_V1_ANCHOR.x + 15,
    y: 22,
    z: PEDRALVA_LEGACY_V1_ANCHOR.z - 10,
  });
  mapSysV1.saveToStorage();
  // Strip geoLayoutVersion to simulate a legacy v1 saved map payload
  const storedMapKey = mapSysV1.getStorageKey();
  const parsedMap = JSON.parse(memStore.get(storedMapKey)!) as Record<string, unknown>;
  delete parsedMap.geoLayoutVersion;
  memStore.set(storedMapKey, JSON.stringify(parsedMap));

  const mapSysV2 = new WorldMapSystem(world, mapStorage);
  assert.equal(
    mapSysV2.isSurfacePointExplored(PEDRALVA_DEFAULT_ANCHOR.x, PEDRALVA_DEFAULT_ANCHOR.z),
    true,
    'Revealed fog around legacy Pedralva must migrate to v2 Pedralva anchor',
  );
  const migratedPin = mapSysV2.getMarkers().find((m) => m.name === 'Acampamento Antigo');
  assert.ok(migratedPin);
  assert.equal(migratedPin.x, PEDRALVA_DEFAULT_ANCHOR.x + 15);
  assert.equal(migratedPin.z, PEDRALVA_DEFAULT_ANCHOR.z - 10);

  // 4. Civilization & Pedralva custom buildings / extraPlayerPieces migration
  const gen = generateWorldCivilizations(world);
  const legacyExport = {
    ...gen.state,
    geoLayoutVersion: undefined,
    worldYear: 14,
  };
  const legacyPed = legacyExport.settlements.find((s) => s.id === 'set_pedralva_burgh')!;
  legacyPed.x = PEDRALVA_LEGACY_V1_ANCHOR.x;
  legacyPed.z = PEDRALVA_LEGACY_V1_ANCHOR.z;
  legacyPed.physicalLayout.extraPlayerPieces = [
    {
      id: 'player_wall_test_1',
      pieceId: 'wall_stone',
      position: { x: PEDRALVA_LEGACY_V1_ANCHOR.x + 8, y: 18, z: PEDRALVA_LEGACY_V1_ANCHOR.z - 6 },
      rotationY: 0,
      connections: [],
    },
  ];

  const mgr = new CivilizationWorldManager(world);
  assert.equal(mgr.importSerializedState(legacyExport as never), true);
  const migratedState = mgr.getState();
  assert.equal(migratedState.worldYear, 14, 'World year must survive v1->v2 migration');
  const migratedPed = migratedState.settlements.find((s) => s.id === 'set_pedralva_burgh')!;
  assert.equal(migratedPed.x, PEDRALVA_DEFAULT_ANCHOR.x);
  assert.equal(migratedPed.z, PEDRALVA_DEFAULT_ANCHOR.z);
  assert.equal(migratedPed.physicalLayout.buildings.length, 34, 'All 34 Pedralva buildings must be preserved on dry v2 land');
  assert.equal(migratedPed.physicalLayout.extraPlayerPieces.length, 1);
  assert.equal(migratedPed.physicalLayout.extraPlayerPieces[0].position.x, PEDRALVA_DEFAULT_ANCHOR.x + 8);
  assert.equal(migratedPed.physicalLayout.extraPlayerPieces[0].position.z, PEDRALVA_DEFAULT_ANCHOR.z - 6);

  // 5. FreeBuildWorldSave migration
  const fbMigrated = migrateLegacyFreeBuildSave({
    version: 1,
    anchor: 'main_settlement',
    spawnPoint: { x: 0, y: 0, z: 0 },
    preservedPlayerPieces: [
      {
        id: 'fb_p1',
        pieceId: 'beam_horizontal',
        position: { x: PEDRALVA_LEGACY_V1_ANCHOR.x + 20, y: 15, z: PEDRALVA_LEGACY_V1_ANCHOR.z - 15 },
        rotationY: 0,
        connections: [],
      },
    ],
    structures: [],
    paving: { streets: [], plazas: [] },
    updatedAt: 123,
  });
  assert.equal(fbMigrated.migrated, true);
  assert.equal(fbMigrated.state.geoLayoutVersion, WORLD_GEO_LAYOUT_VERSION);
  assert.equal(fbMigrated.state.preservedPlayerPieces[0].position.x, PEDRALVA_DEFAULT_ANCHOR.x + 20);
  assert.equal(fbMigrated.state.preservedPlayerPieces[0].position.z, PEDRALVA_DEFAULT_ANCHOR.z - 15);
  assert.ok(WORLD_HALF_SIZE === 4096 && SEA_LEVEL === 0);
});
