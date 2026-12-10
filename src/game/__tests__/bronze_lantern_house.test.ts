import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_PIECES,
  isDoorPiece,
  isDoorframePiece,
  isTrimOrAttachmentPiece,
  isWindowPiece,
} from '../building/buildingCatalog';
import {
  buildObstaclesForStructures,
  getWalkableGroundHeightAt,
} from '../building/buildingCollision';
import { buildArenaBronzeLanternHouse } from '../building/showcaseBronzeLantern';
import { buildArenaShowcaseHouses } from '../building/showcaseHouses';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import { BuildingInstance } from '../building/buildingTypes';
import { ObstacleShape } from '../core/types';
import {
  ARENA_BOUNDS,
  ARENA_OBSTACLES,
  PRACTICE_TARGETS,
  TERRAIN_ZONES,
  resolveArenaZoneAt,
} from '../world/arenaData';

function pointBlockedByObstacles(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly ObstacleShape[],
): ObstacleShape | null {
  for (const obs of obstacles) {
    if (obs.kind !== 'box') continue;
    const yaw = obs.rotationY ?? 0;
    const dx = x - obs.x;
    const dz = z - obs.z;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) < obs.halfWidth + radius && Math.abs(lz) < obs.halfDepth + radius) {
      return obs;
    }
  }
  return null;
}

function boxesOverlapXZ(a: BuildingInstance, b: BuildingInstance): boolean {
  const aDef = BUILDING_PIECES[a.pieceId];
  const bDef = BUILDING_PIECES[b.pieceId];
  const aHalfW = Math.max(0.1, aDef.dimensions.width * 0.5 - 0.22);
  const aHalfD = Math.max(0.1, aDef.dimensions.depth * 0.5 - 0.22);
  const bHalfW = Math.max(0.1, bDef.dimensions.width * 0.5 - 0.22);
  const bHalfD = Math.max(0.1, bDef.dimensions.depth * 0.5 - 0.22);

  const aMinY = a.position.y + 0.12;
  const aMaxY = a.position.y + aDef.dimensions.height - 0.12;
  const bMinY = b.position.y + 0.12;
  const bMaxY = b.position.y + bDef.dimensions.height - 0.12;
  if (aMaxY <= bMinY || aMinY >= bMaxY) return false;

  const dx = b.position.x - a.position.x;
  const dz = b.position.z - a.position.z;
  const distXZ = Math.hypot(dx, dz);
  if (distXZ < 0.32 && Math.abs(a.position.y - b.position.y) < 0.32) return true;

  const cosA = Math.cos(a.yaw);
  const sinA = Math.sin(a.yaw);
  const localInA = { x: dx * cosA - dz * sinA, z: dx * sinA + dz * cosA };

  const cosB = Math.cos(b.yaw);
  const sinB = Math.sin(b.yaw);
  const localInB = { x: -dx * cosB + dz * sinB, z: -dx * sinB - dz * cosB };

  const cosDiff = Math.abs(Math.cos(b.yaw - a.yaw));
  const sinDiff = Math.abs(Math.sin(b.yaw - a.yaw));

  const overlapInA =
    Math.abs(localInA.x) < aHalfW + bHalfW * cosDiff + bHalfD * sinDiff &&
    Math.abs(localInA.z) < aHalfD + bHalfW * sinDiff + bHalfD * cosDiff;
  const overlapInB =
    Math.abs(localInB.x) < bHalfW + aHalfW * cosDiff + aHalfD * sinDiff &&
    Math.abs(localInB.z) < bHalfD + aHalfW * sinDiff + aHalfD * cosDiff;

  return overlapInA && overlapInB;
}

test('BL1. Casa da Lanterna de Bronze builds cleanly, integrates with Arena showcase, and preserves Casa 1/2/3', () => {
  const isolated = buildArenaBronzeLanternHouse();
  const isolatedIntegrity = recomputeStructuralIntegrity(isolated.instances, TERRAIN_ZONES);
  assert.equal(
    isolatedIntegrity.unsupportedIds.length,
    0,
    `Isolated Casa da Lanterna de Bronze has unsupported pieces: ${isolatedIntegrity.unsupportedIds.join(', ')}`,
  );

  const showcase = buildArenaShowcaseHouses(TERRAIN_ZONES);
  assert.equal(showcase.summaries.length, 3, 'Casa 1, 2 and 3 summaries must remain preserved');
  assert.equal(showcase.bronzeLanternSummary.pieceCount, isolated.instances.length);
  assert.ok(isolated.instances.length >= 100, `Expected >= 100 pieces, got ${isolated.instances.length}`);
  assert.equal(
    showcase.unsupportedIds.length,
    0,
    `Combined showcase has unsupported pieces: ${showcase.unsupportedIds.join(', ')}`,
  );

  // Lives inside AREA_F, clear of arena bounds, obstacles, targets, and separated from Casa 1/2/3
  assert.equal(
    resolveArenaZoneAt(showcase.bronzeLanternSummary.centerX, showcase.bronzeLanternSummary.centerZ).code,
    'AREA_F',
  );
  const casaMaxZ = showcase.structures
    .filter((s) => s.settlementId !== 'casa_lanterna_bronze' && s.position.z > 40)
    .reduce((max, s) => Math.max(max, s.position.z), -Infinity);
  const bronzeMinZ = isolated.instances.reduce((min, s) => Math.min(min, s.position.z), Infinity);
  assert.ok(
    bronzeMinZ - casaMaxZ >= 12.0,
    `Expected open plaza >= 12m between Casa 1/2/3 (maxZ=${casaMaxZ}) and Lanterna de Bronze (minZ=${bronzeMinZ})`,
  );

  for (const inst of isolated.instances) {
    assert.ok(BUILDING_PIECES[inst.pieceId], `Unknown pieceId ${inst.pieceId}`);
    const dist = Math.hypot(inst.position.x, inst.position.z);
    assert.ok(dist <= ARENA_BOUNDS.radius - 4, `Piece ${inst.id} near arena perimeter: r=${dist}`);

    for (const obs of ARENA_OBSTACLES) {
      const obsR = obs.kind === 'circle' ? obs.radius : Math.hypot(obs.halfWidth, obs.halfDepth);
      assert.ok(Math.hypot(inst.position.x - obs.x, inst.position.z - obs.z) > obsR + 1.0);
    }
    for (const pt of PRACTICE_TARGETS) {
      assert.ok(Math.hypot(inst.position.x - pt.x, inst.position.z - pt.z) > pt.radius + 1.5);
    }
  }
});

test('BL2. Mandatory architectural fixes, zero overlaps, and valid hosts are respected', () => {
  const { instances } = buildArenaBronzeLanternHouse();

  // D11 (vault_hammerbeam) excluded cleanly
  assert.equal(instances.filter((s) => s.pieceId === 'vault_hammerbeam').length, 0);

  // West 2nd-floor wall at (-1.5, 3.47, 84.0) is blind wall_timber_tudor, no windows in 4.25..4.42
  const west2ndFloor = instances.find(
    (s) =>
      Math.abs(s.position.x - -1.5) < 0.05 &&
      Math.abs(s.position.y - 3.47) < 0.05 &&
      Math.abs(s.position.z - 84.0) < 0.05,
  );
  assert.ok(west2ndFloor && west2ndFloor.pieceId === 'wall_timber_tudor');
  assert.equal(
    instances.some(
      (s) =>
        isWindowPiece(s.pieceId) &&
        Math.abs(s.position.x - -1.5) < 0.5 &&
        s.position.y >= 4.0 &&
        s.position.y <= 4.6,
    ),
    false,
    'No window may sit inside Workshop T08 roof height band (4.25..4.42m) on West 2nd-floor wall',
  );

  // East cornice at (+4.5, 3.25, 84.0) closes 3.25->3.47 seam without blocking S01
  assert.ok(
    instances.some(
      (s) =>
        s.pieceId === 'cornice' &&
        Math.abs(s.position.x - 4.5) < 0.05 &&
        Math.abs(s.position.y - 3.25) < 0.05 &&
        Math.abs(s.position.z - 84.0) < 0.05,
    ),
  );

  // Lowered South Portico T12 (z = 87.0) stays below 5.5m (clear of T02 & C01 at 6.07m)
  const t12Roof = instances.find(
    (s) =>
      s.pieceId === 'roof_gable' &&
      Math.abs(s.position.x - 0.0) < 0.05 &&
      Math.abs(s.position.z - 87.0) < 0.05,
  );
  assert.ok(t12Roof, 'T12 roof_gable over L02 must exist');
  assert.ok(t12Roof.position.y + BUILDING_PIECES.roof_gable.dimensions.height < 5.5);
  assert.equal(
    instances.filter(
      (s) =>
        Math.abs(s.position.x - 0.0) < 0.05 &&
        Math.abs(s.position.y - 3.47) < 0.05 &&
        Math.abs(s.position.z - 85.5) < 0.05,
    ).length,
    1,
    'Only single wall_timber_tudor may sit at (0, 3.47, 85.5) — no duplicate wall_gable',
  );

  // East balcony uses balcony + railing (6.0m), no balcony_stone
  assert.equal(instances.filter((s) => s.pieceId === 'balcony_stone').length, 0);
  assert.equal(instances.filter((s) => s.pieceId === 'balcony').length, 2);

  // Check pairwise collisions and host validity
  for (let i = 0; i < instances.length; i++) {
    const a = instances[i];

    // Doors must share pose with matching doorframe
    if (isDoorPiece(a.pieceId)) {
      const host = instances.find(
        (b) =>
          b.id !== a.id &&
          isDoorframePiece(b.pieceId) &&
          Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) < 0.1 &&
          Math.abs(b.position.y - a.position.y) < 0.1,
      );
      assert.ok(host, `Door ${a.id} (${a.pieceId}) lacks matching doorframe`);
    }

    for (let j = i + 1; j < instances.length; j++) {
      const b = instances[j];
      const samePose =
        Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) < 0.15 &&
        Math.abs(a.position.y - b.position.y) < 0.15;

      // Exact duplicate piece at same spot is never valid
      if (samePose) {
        assert.notEqual(a.pieceId, b.pieceId, `Duplicate piece ${a.pieceId} at same pose (${a.position.x}, ${a.position.y}, ${a.position.z})`);
      }

      // Allowed intentional pairings:
      const isDoorPairing =
        (isDoorPiece(a.pieceId) && isDoorframePiece(b.pieceId)) ||
        (isDoorPiece(b.pieceId) && isDoorframePiece(a.pieceId));
      const isWindowPairing = isWindowPiece(a.pieceId) || isWindowPiece(b.pieceId);
      const isTrimOrRailingHost =
        (isTrimOrAttachmentPiece(a.pieceId) && !isTrimOrAttachmentPiece(b.pieceId)) ||
        (isTrimOrAttachmentPiece(b.pieceId) && !isTrimOrAttachmentPiece(a.pieceId));
      const isChimneyOnRoof =
        (a.pieceId === 'chimney' && BUILDING_PIECES[b.pieceId].category === 'coberturas') ||
        (b.pieceId === 'chimney' && BUILDING_PIECES[a.pieceId].category === 'coberturas');

      if (isDoorPairing || isWindowPairing || isTrimOrRailingHost || isChimneyOnRoof) continue;

      assert.equal(
        boxesOverlapXZ(a, b),
        false,
        `Unexpected overlap between ${a.id} (${a.pieceId} @ ${a.position.x},${a.position.y},${a.position.z}) and ${b.id} (${b.pieceId} @ ${b.position.x},${b.position.y},${b.position.z})`,
      );
    }
  }
});

test('BL3. Walkable circulation, stair ascents, and open-door passages work end to end', () => {
  const { instances } = buildArenaBronzeLanternHouse();

  // Exterior stair_stone rises from ~0.0m to ~0.65m at F10, F11, F12
  const hF10Mid = getWalkableGroundHeightAt(-3.0, 89.25, 0.4, TERRAIN_ZONES, instances);
  const hF11Mid = getWalkableGroundHeightAt(0.0, 89.25, 0.4, TERRAIN_ZONES, instances);
  const hF12Mid = getWalkableGroundHeightAt(-5.25, 84.0, 0.4, TERRAIN_ZONES, instances);
  assert.ok(Math.abs(hF10Mid - 0.325) < 0.08, `F10 mid expected ~0.325m, got ${hF10Mid}`);
  assert.ok(Math.abs(hF11Mid - 0.325) < 0.08, `F11 mid expected ~0.325m, got ${hF11Mid}`);
  assert.ok(Math.abs(hF12Mid - 0.325) < 0.08, `F12 mid expected ~0.325m, got ${hF12Mid}`);

  // Ground floor rooms at 0.65m
  assert.ok(Math.abs(getWalkableGroundHeightAt(-3.0, 87.0, 0.7, TERRAIN_ZONES, instances) - 0.65) < 0.05);
  assert.ok(Math.abs(getWalkableGroundHeightAt(0.0, 81.0, 0.7, TERRAIN_ZONES, instances) - 0.65) < 0.05);

  // S01 stair_grand climbs continuously from y=0.65 (z=82.5) -> y=1.95 (z=84.0) -> L03 y=3.47 (z=87.0)
  const hS01Mid = getWalkableGroundHeightAt(3.0, 84.0, 2.0, TERRAIN_ZONES, instances);
  const hL03 = getWalkableGroundHeightAt(3.0, 87.0, 3.55, TERRAIN_ZONES, instances);
  const hL01 = getWalkableGroundHeightAt(0.0, 84.0, 3.55, TERRAIN_ZONES, instances);
  const hBalcony = getWalkableGroundHeightAt(5.25, 84.0, 3.55, TERRAIN_ZONES, instances);
  assert.ok(Math.abs(hS01Mid - 1.95) < 0.08, `S01 mid expected ~1.95m, got ${hS01Mid}`);
  assert.ok(Math.abs(hL03 - 3.47) < 0.06, `L03 expected ~3.47m, got ${hL03}`);
  assert.ok(Math.abs(hL01 - 3.47) < 0.06, `L01 expected ~3.47m, got ${hL01}`);
  assert.ok(Math.abs(hBalcony - 3.47) < 0.06, `East balcony expected ~3.47m, got ${hBalcony}`);

  // With doors opened, doorways & arches allow character radius 0.45m to pass cleanly
  const opened = instances.map((s) => (isDoorPiece(s.pieceId) ? { ...s, isOpen: true } : s));
  const groundObs = buildObstaclesForStructures(opened, 0.65);
  const upperObs = buildObstaclesForStructures(opened, 3.47);

  assert.equal(pointBlockedByObstacles(-4.5, 84.0, 0.4, groundObs), null, 'Workshop door_tall should be passable when open');
  assert.equal(pointBlockedByObstacles(0.0, 85.5, 0.4, groundObs), null, 'South portal door_double should be passable when open');
  assert.equal(pointBlockedByObstacles(3.0, 82.5, 0.4, groundObs), null, 'S01 North arch_pointed_gothic should be passable');
  assert.equal(pointBlockedByObstacles(3.0, 85.5, 0.4, upperObs), null, 'S01 South 2nd-floor arch to L03 should be passable');
  assert.equal(pointBlockedByObstacles(4.5, 87.0, 0.4, upperObs), null, 'East Balcony door_ornate should be passable when open');
});
