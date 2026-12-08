import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  MAP_MARKER_CATEGORIES,
  MapStorageAdapter,
  SURFACE_CARTOGRAPHY_RES,
  WorldMapSystem,
} from '../world/worldMapSystem';

function createMemoryStorage(): MapStorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

test('WorldMapSystem enforces progressive fog-of-war on surface and subterranean layers without revealing unexplored caves', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const storage = createMemoryStorage();
  const map = new WorldMapSystem(world, storage);

  // Initially 0% explored and 0 caves discovered
  const initialStats = map.getStats();
  assert.equal(initialStats.surfaceExploredCells, 0);
  assert.equal(initialStats.subterraneanExploredCells, 0);
  assert.equal(initialStats.discoveredEntranceCount, 0);
  assert.equal(map.getDiscoveredSubterraneanSnapshot().halls.length, 0);

  // High-altitude orbital camera (> 220m above terrain) MUST NOT reveal fog-of-war
  const spawn = world.findCharacterSpawnPoint();
  const orbitalChanged = map.recordObserverPosition({
    x: spawn.x,
    y: 4200,
    z: spawn.z,
    mode: 'aerial',
    nowMs: 100,
  });
  assert.equal(orbitalChanged, false, 'High orbital camera must not uncover map fog-of-war');
  assert.equal(map.getStats().surfaceExploredCells, 0);

  // Character exploration on surface reveals local area around spawn, while distant continent stays fogged
  const surfChanged = map.recordObserverPosition({
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    mode: 'character',
    nowMs: 200,
  });
  assert.equal(surfChanged, true);
  assert.equal(map.isSurfacePointExplored(spawn.x, spawn.z), true);

  const farContinent = world.getContinents()[world.getContinents().length - 1];
  const farDist = Math.hypot(farContinent.centerX - spawn.x, farContinent.centerZ - spawn.z);
  if (farDist > 400) {
    assert.equal(
      map.isSurfacePointExplored(farContinent.centerX, farContinent.centerZ),
      false,
      'Unvisited distant regions must remain concealed by fog-of-war',
    );
  }

  // Visiting Grand Hall underground uncovers subterranean topology and that Grand Hall, without revealing unrelated abyssal vaults far away
  const lm = world.getSubterraneanLandmarks();
  const ugChanged = map.recordObserverPosition({
    x: lm.grandHall.x,
    y: lm.grandHall.floorY + 1,
    z: lm.grandHall.z,
    mode: 'character',
    nowMs: 2000,
  });
  assert.equal(ugChanged, true);
  assert.equal(map.isSubterraneanPointExplored(lm.grandHall.x, lm.grandHall.z), true);
  const subSnap = map.getDiscoveredSubterraneanSnapshot();
  assert.ok(subSnap.halls.length >= 1, 'Visited Grand Hall must appear in discovered subterranean snapshot');
  assert.ok(subSnap.tunnels.length >= 1, 'Connected tunnels near explored hall should be charted');
});

test('WorldMapSystem generates real geographic surface cartography RGBA raster and accurate live telemetry', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const map = new WorldMapSystem(world, createMemoryStorage());

  const buf = map.getSurfaceCartographyBuffer();
  assert.equal(buf.length, SURFACE_CARTOGRAPHY_RES * SURFACE_CARTOGRAPHY_RES * 4);

  // Ensure both ocean blues and terrestrial greens/earth tones exist in raster
  let oceanPixels = 0;
  let landPixels = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const r = buf[i];
    const g = buf[i + 1];
    const b = buf[i + 2];
    if (b > r + 25 && b > 85) oceanPixels++;
    else if (g >= r - 20 && r > 60) landPixels++;
  }
  assert.ok(oceanPixels > 1000, 'Cartography buffer must contain ocean/water pixels');
  assert.ok(landPixels > 500, 'Cartography buffer must contain emergent landmass pixels');

  const lm = world.getSubterraneanLandmarks();
  const ugTelemetry = map.sampleTelemetryAt(lm.grandHall.x, lm.grandHall.floorY, lm.grandHall.z, 45);
  assert.equal(ugTelemetry.isUnderground, true);
  assert.ok(ugTelemetry.depthBelowSurface > 15);
  assert.ok(ugTelemetry.subterraneanLayerLabel !== null);
  assert.ok(ugTelemetry.biomeLabel.length > 0 && ugTelemetry.landformLabel.length > 0);
});

test('WorldMapSystem supports all 7 marker categories, CRUD, and full reload persistence per seed', () => {
  const storage = createMemoryStorage();
  const worldA = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mapA = new WorldMapSystem(worldA, storage);

  assert.equal(MAP_MARKER_CATEGORIES.length, 7);
  const expectedLabels = [
    'Base',
    'Entrada de caverna',
    'Recursos',
    'Ruínas',
    'Perigo',
    'Exploração',
    'Caminho importante',
  ];
  assert.deepEqual(
    MAP_MARKER_CATEGORIES.map((c) => c.label),
    expectedLabels,
  );

  // Explore surface & underground entrance, then create markers
  const lm = worldA.getSubterraneanLandmarks();
  mapA.recordObserverPosition({
    x: lm.surfaceEntrance.outsideX,
    y: lm.surfaceEntrance.outsideY,
    z: lm.surfaceEntrance.outsideZ,
    mode: 'character',
    nowMs: 100,
  });
  mapA.recordObserverPosition({
    x: lm.grandHall.x,
    y: lm.grandHall.floorY + 1,
    z: lm.grandHall.z,
    mode: 'character',
    nowMs: 2500,
  });

  const m1 = mapA.createMarker({
    name: 'Acampamento Inicial',
    category: 'base',
    layer: 'surface',
    x: lm.surfaceEntrance.outsideX,
    y: lm.surfaceEntrance.outsideY,
    z: lm.surfaceEntrance.outsideZ,
  });
  const m2 = mapA.createMarker({
    name: 'Cristais Profundos',
    category: 'resources',
    layer: 'subterranean',
    x: lm.grandHall.x,
    y: lm.grandHall.floorY,
    z: lm.grandHall.z,
  });
  assert.equal(mapA.getMarkers().length, 2);

  // Rename & update category
  const renamed = mapA.renameMarker(m1.id, 'Fortaleza Norte');
  assert.equal(renamed?.name, 'Fortaleza Norte');
  mapA.updateMarkerCategory(m1.id, 'danger');
  assert.equal(mapA.getMarkers().find((m) => m.id === m1.id)?.category, 'danger');

  // Delete m2 and confirm count
  assert.equal(mapA.deleteMarker(m2.id), true);
  assert.equal(mapA.getMarkers().length, 1);

  mapA.flushPersistence();

  // Simulate full page reload with fresh WorldGeographicModel + WorldMapSystem reading same storage
  const worldReloaded = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const mapReloaded = new WorldMapSystem(worldReloaded, storage);

  assert.equal(
    mapReloaded.isSurfacePointExplored(lm.surfaceEntrance.outsideX, lm.surfaceEntrance.outsideZ),
    true,
    'Surface exploration must persist across reload',
  );
  assert.equal(
    mapReloaded.isSubterraneanPointExplored(lm.grandHall.x, lm.grandHall.z),
    true,
    'Subterranean exploration must persist across reload',
  );
  assert.ok(
    mapReloaded.getDiscoveredSubterraneanSnapshot().halls.length >= 1,
    'Discovered subterranean features must persist across reload',
  );
  assert.equal(mapReloaded.getMarkers().length, 1);
  assert.equal(mapReloaded.getMarkers()[0].name, 'Fortaleza Norte');
  assert.equal(mapReloaded.getMarkers()[0].category, 'danger');

  // Different seed must stay isolated
  const worldOtherSeed = new WorldGeographicModel('MYTHFORGE-OTHER-99');
  const mapOther = new WorldMapSystem(worldOtherSeed, storage);
  assert.equal(mapOther.getStats().surfaceExploredCells, 0);
  assert.equal(mapOther.getMarkers().length, 0);
});
