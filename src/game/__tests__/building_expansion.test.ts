import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_CATEGORIES,
  BUILDING_PIECE_LIST,
  BUILDING_PIECES,
  DEFAULT_BUILD_BAR_SLOTS,
  isDoorPiece,
} from '../building/buildingCatalog';
import { getWalkableGroundHeightAt } from '../building/buildingCollision';
import { BuildingManager, BuildingManagerSyncContext } from '../building/buildingManager';
import { BuildingRayHit } from '../building/buildingRaycast';
import { BuildingPieceId } from '../building/buildingTypes';
import { buildArenaCastle } from '../building/showcaseCastle';
import { buildArenaCommercialCenter } from '../building/showcaseCommercial';
import { buildArenaShowcaseHouses } from '../building/showcaseHouses';
import { selectContextualInteractable } from '../core/contextualInteraction';
import { InputManager } from '../input/inputManager';
import {
  ARENA_BOUNDS,
  ARENA_INTERACTABLES,
  ARENA_OBSTACLES,
  PRACTICE_TARGETS,
  resolveArenaZoneAt,
  TERRAIN_ZONES,
} from '../world/arenaData';

function makeHit(
  x: number,
  y: number,
  z: number,
  distanceToPlayer: number,
  hitBuildingId: string | null = null,
): BuildingRayHit {
  return {
    point: { x, y, z },
    normal: { x: 0, y: 1, z: 0 },
    distanceToPlayer,
    hitBuildingId,
    hitTerrain: hitBuildingId === null,
  };
}

function makeBuildSyncContext(playerPos = { x: 0, y: 0, z: 12 }): BuildingManagerSyncContext {
  return {
    playerPos,
    playerRadius: 0.55,
    enemyPos: { x: 0, y: 0, z: -3.5 },
    enemyRadius: 0.72,
    cameraYaw: 0,
    obstacles: ARENA_OBSTACLES,
    bounds: ARENA_BOUNDS,
    zones: TERRAIN_ZONES,
  };
}

test('E1. Building Library V1 defines 72 unique modular pieces across 10 categories (39 original + 33 new)', () => {
  assert.equal(BUILDING_CATEGORIES.length, 10);
  assert.equal(BUILDING_PIECE_LIST.length, 72);

  const uniqueIds = new Set(BUILDING_PIECE_LIST.map((p) => p.id));
  assert.equal(uniqueIds.size, 72);

  for (const cat of BUILDING_CATEGORIES) {
    const count = BUILDING_PIECE_LIST.filter((p) => p.category === cat.id).length;
    assert.ok(count >= 5, `category ${cat.id} should contain at least 5 pieces, got ${count}`);
  }

  for (const piece of BUILDING_PIECE_LIST) {
    assert.ok(piece.name.length > 2);
    assert.ok(piece.shortName.length > 1);
    assert.ok(piece.dimensions.width > 0 && piece.dimensions.height > 0 && piece.dimensions.depth > 0);
  }

  // Backward-compatible hotbar slots 0..7 + window_wall in slot 8
  assert.deepEqual(DEFAULT_BUILD_BAR_SLOTS, [
    'foundation',
    'pillar',
    'wall',
    'doorframe',
    'door',
    'floor',
    'stair',
    'roof',
    'window_wall',
  ]);
});

test('E2. V1 modular openings (gate_portcullis, window_rose), stairs, and foundations snap, validate & walk cleanly', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const ctx = makeBuildSyncContext({ x: 0, y: 0, z: 16 });

  // Place elevated foundation_bastion at (0, 0, 5.5) in free mode
  mgr.selectPieceFromCatalog('foundation_bastion');
  mgr.updateAimAndPreview(makeHit(0, 0, 5.5, 10.5, null), ctx);
  const f1 = mgr.confirmPlacement(ctx);
  assert.equal(f1.placed, true, `foundation_bastion should place: ${f1.reason}`);

  // Snap window_wall onto North edge of bastion (y = 1.30)
  mgr.selectPieceFromCatalog('window_wall');
  mgr.updateAimAndPreview(makeHit(0, 1.3, 4.05, 12.0, f1.instance!.id), ctx);
  const ww = mgr.confirmPlacement(ctx);
  assert.equal(ww.placed, true, `window_wall should snap: ${ww.reason}`);
  assert.ok(Math.abs(ww.instance!.position.y - 1.3) < 0.05);

  // Snap window_arched & window_rose into window_wall
  mgr.selectPieceFromCatalog('window_arched');
  mgr.updateAimAndPreview(makeHit(0, 2.2, 4.0, 12.0, ww.instance!.id), ctx);
  const win = mgr.confirmPlacement(ctx);
  assert.equal(win.placed, true, `window_arched should snap into window_wall: ${win.reason}`);

  // Window cannot be placed floating without matching window wall host
  mgr.toggleSnap(); // free mode
  mgr.updateAimAndPreview(makeHit(6, 0, 6, 10, null), ctx);
  const floatingWin = mgr.confirmPlacement(ctx);
  assert.equal(floatingWin.placed, false, 'window_arched must reject placement without window_wall host');
  mgr.toggleSnap(); // back to snap mode

  // Snap doorframe_double on South edge and gate_portcullis inside it
  mgr.selectPieceFromCatalog('doorframe_double');
  mgr.updateAimAndPreview(makeHit(0, 1.3, 6.95, 9.1, f1.instance!.id), ctx);
  const df2 = mgr.confirmPlacement(ctx);
  assert.equal(df2.placed, true, `doorframe_double should snap: ${df2.reason}`);

  mgr.selectPieceFromCatalog('gate_portcullis');
  mgr.updateAimAndPreview(makeHit(0, 2.1, 7.0, 9.0, df2.instance!.id), ctx);
  const gate = mgr.confirmPlacement(ctx);
  assert.equal(gate.placed, true, `gate_portcullis should snap into doorframe_double: ${gate.reason}`);
  assert.equal(isDoorPiece(gate.instance!.pieceId), true);

  // Toggle gate open/close directly by ID
  const toggled = mgr.toggleDoorById(gate.instance!.id);
  assert.ok(toggled);
  assert.equal(toggled.isOpen, true);

  // Walkable surface height on foundation_bastion matches 1.30m
  const walkY = getWalkableGroundHeightAt(0, 5.5, 1.3, TERRAIN_ZONES, mgr.structures);
  assert.ok(Math.abs(walkY - 1.3) < 0.05, `expected bastion foundation height 1.3m, got ${walkY}`);
});

test('E3. Showcase Houses (Área F) + Royal Castle & Commercial Center (Área G) are 100% modular, supported, unobstructed, and walkable', () => {
  const result = buildArenaShowcaseHouses(TERRAIN_ZONES);
  assert.equal(result.summaries.length, 3);
  assert.ok(result.castleSummary.pieceCount >= 70);
  assert.ok(result.commercialSummary.pieceCount >= 55);
  assert.equal(
    result.unsupportedIds.length,
    0,
    `All showcase pieces must be structurally supported, unsupported: ${result.unsupportedIds.join(', ')}`,
  );

  // Verify Castle & Commercial Center live cleanly in AREA_G and use only V1 catalog pieces
  const castle = buildArenaCastle();
  const commercial = buildArenaCommercialCenter();
  assert.equal(resolveArenaZoneAt(castle.summary.centerX, castle.summary.centerZ).code, 'AREA_G');
  assert.equal(resolveArenaZoneAt(commercial.summary.centerX, commercial.summary.centerZ).code, 'AREA_G');

  const placedIds = new Set<BuildingPieceId>();
  for (const inst of result.structures) {
    assert.ok(BUILDING_PIECES[inst.pieceId], `invalid pieceId: ${inst.pieceId}`);
    placedIds.add(inst.pieceId);
    const dist = Math.hypot(inst.position.x, inst.position.z);
    assert.ok(
      dist <= ARENA_BOUNDS.radius - 4,
      `showcase piece ${inst.id} (${inst.pieceId}) too close to arena perimeter: r=${dist.toFixed(2)}`,
    );

    // Clear of all existing arena obstacles & practice dummies
    for (const obs of ARENA_OBSTACLES) {
      const obsR = obs.kind === 'circle' ? obs.radius : Math.hypot(obs.halfWidth, obs.halfDepth);
      const d = Math.hypot(inst.position.x - obs.x, inst.position.z - obs.z);
      assert.ok(d > obsR + 1.0, `piece ${inst.id} overlaps obstacle ${obs.id}`);
    }
    for (const pt of PRACTICE_TARGETS) {
      const d = Math.hypot(inst.position.x - pt.x, inst.position.z - pt.z);
      assert.ok(d > pt.radius + 1.5, `piece ${inst.id} overlaps practice target ${pt.id}`);
    }
  }

  // Across Houses + Castle + Commercial Center, nearly all 72 catalog pieces are demonstrated in-world
  assert.ok(
    placedIds.size >= 60,
    `expected showcase complexes to demonstrate >= 60 distinct piece types, used ${placedIds.size}`,
  );

  // Verify House 3 (Casa 3 · Sofisticada) walkable multi-level path
  const hLanding = getWalkableGroundHeightAt(14.0, 35.0, 0.7, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hLanding - 0.65) < 0.08, `Casa 3 mid-landing expected ~0.65m, got ${hLanding}`);
  const hFloor2 = getWalkableGroundHeightAt(14.0, 41.0, 4.15, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hFloor2 - 4.12) < 0.08, `Casa 3 2nd floor expected ~4.12m, got ${hFloor2}`);

  // Verify Commercial Center -> Castle Gatehouse -> Courtyard -> Keep walkable progression
  const hPlaza = getWalkableGroundHeightAt(29.0, -21.0, 0.35, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hPlaza - 0.28) < 0.08, `Commercial plaza expected ~0.28m, got ${hPlaza}`);
  const hYard = getWalkableGroundHeightAt(29.0, -37.5, 0.7, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hYard - 0.65) < 0.08, `Castle courtyard expected ~0.65m, got ${hYard}`);
  const hKeepFloor2 = getWalkableGroundHeightAt(29.0, -42.0, 4.2, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hKeepFloor2 - 4.12) < 0.08, `Castle Keep 2nd floor expected ~4.12m, got ${hKeepFloor2}`);
});

test('E4. Contextual interaction selects at most one valid door/gate/shrine, ignores static props, and prioritizes RMB over defend', () => {
  const result = buildArenaShowcaseHouses(TERRAIN_ZONES);
  const gateInst = result.structures.find((s) => s.pieceId === 'gate_portcullis');
  assert.ok(gateInst, 'Castle gate_portcullis must exist');

  // Standing in front of gatehouse facing North (-Z): yaw = Math.PI -> (sin(PI)=0, cos(PI)=-1)
  const gateSel = selectContextualInteractable({
    playerPos: { x: 29.0, y: 0.65, z: -29.8 },
    playerYaw: Math.PI,
    aimRayOrigin: { x: 29.0, y: 4.5, z: -24.5 },
    aimRayDir: { x: 0, y: -0.42, z: -0.907 },
    structures: result.structures,
    waystone: ARENA_INTERACTABLES[0],
    terrainZones: TERRAIN_ZONES,
    blocked: false,
  });
  assert.ok(gateSel);
  assert.equal(gateSel.kind, 'door');
  assert.equal(gateSel.id, gateInst.id);

  // Standing in front of static decorative fountain/stalls in Commercial Plaza -> MUST return null
  const staticSel = selectContextualInteractable({
    playerPos: { x: 29.0, y: 0.28, z: -22.2 },
    playerYaw: Math.PI,
    aimRayOrigin: { x: 29.0, y: 4.5, z: -18.0 },
    aimRayDir: { x: 0, y: -0.45, z: -0.893 },
    structures: result.structures,
    waystone: ARENA_INTERACTABLES[0],
    terrainZones: TERRAIN_ZONES,
    blocked: false,
  });
  assert.equal(staticSel, null, 'Static decorative props (fountain/stalls) must never outline or select');

  // Blocked when in Building Mode or Inventory
  const blockedSel = selectContextualInteractable({
    playerPos: { x: 29.0, y: 0.65, z: -29.8 },
    playerYaw: Math.PI,
    structures: result.structures,
    waystone: ARENA_INTERACTABLES[0],
    terrainZones: TERRAIN_ZONES,
    blocked: true,
  });
  assert.equal(blockedSel, null);
});

test('E5. Build mode releases pointer lock without pausing, tracks free cursor without rotating camera, and prioritizes RMB interaction', () => {
  const events: string[] = [];
  let defendHeld = false;
  let contextualConsumed = false;
  let lockExitCount = 0;

  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const docListeners = new Map<string, Array<(e: unknown) => void>>();
  const domListeners = new Map<string, Array<(e: unknown) => void>>();

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;

  const domStub = {
    style: { cursor: 'default' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 500 }),
    requestPointerLock: () => {
      (globalThis as { document: { pointerLockElement: unknown } }).document.pointerLockElement = domStub;
      for (const fn of docListeners.get('pointerlockchange') ?? []) fn({});
    },
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = domListeners.get(type) ?? [];
      list.push(fn);
      domListeners.set(type, list);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      const list = domListeners.get(type) ?? [];
      domListeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
  } as unknown as HTMLElement;

  (globalThis as Record<string, unknown>).window = {
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      const list = winListeners.get(type) ?? [];
      winListeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
  };
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    pointerLockElement: null as unknown,
    visibilityState: 'visible',
    body: { dataset: { state: 'playing' } },
    hasFocus: () => true,
    exitPointerLock: () => {
      lockExitCount++;
      (globalThis as { document: { pointerLockElement: unknown } }).document.pointerLockElement = null;
      for (const fn of docListeners.get('pointerlockchange') ?? []) fn({});
    },
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      const list = docListeners.get(type) ?? [];
      docListeners.set(
        type,
        list.filter((f) => f !== fn),
      );
    },
  };

  let mgr: InputManager | null = null;
  try {
    mgr = new InputManager(domStub, {
      onCameraRotate: (dx) => events.push(`cam:${dx}`),
      onAttackPressed: () => events.push('attack'),
      onSpecialPressed: () => {},
      onDefendChanged: (held) => {
        defendHeld = held;
        events.push(`defend:${held}`);
      },
      onDashPressed: () => {},
      onJumpPressed: () => {},
      onShiftChanged: () => {},
      onInteractPressed: () => events.push('interact'),
      onPauseToggle: () => events.push('pause'),
      onMuteToggle: () => {},
      onZoom: () => {},
      onTitleStartKey: () => {},
      onInventoryToggle: () => events.push('inventory'),
      onRightClickContextual: () => {
        if (!contextualConsumed) return false;
        events.push('rmb_interact');
        return true;
      },
    });
    mgr.setPhaseState(false, true);
    mgr.requestPointerLock();
    assert.equal(mgr.isPointerLocked(), true);

    // 1. Contextual RMB consumes right click without triggering defend
    contextualConsumed = true;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 2, clientX: 500, clientY: 250, preventDefault() {} });
    }
    assert.equal(defendHeld, false);
    assert.ok(events.includes('rmb_interact'));
    assert.ok(!events.includes('defend:true'));

    // 2. Without contextual target, RMB defends normally
    events.length = 0;
    contextualConsumed = false;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 2, clientX: 500, clientY: 250, preventDefault() {} });
    }
    assert.equal(defendHeld, true);
    assert.ok(events.includes('defend:true'));

    // 3. Entering Build Mode exits pointer lock without pausing, shows visible cursor, and suppresses camera rotation
    events.length = 0;
    mgr.setBuildingState(true, false, false);
    assert.ok(lockExitCount >= 1);
    assert.equal(mgr.isPointerLocked(), false);
    assert.equal(domStub.style.cursor, 'default');
    assert.ok(!events.includes('pause'), 'Entering Build Mode must NEVER trigger pause');

    for (const fn of domListeners.get('pointermove') ?? []) {
      fn({ clientX: 750, clientY: 125, movementX: 60, movementY: -20 });
    }
    const ndc = mgr.getCursorNdc();
    assert.ok(Math.abs(ndc.x - 0.5) < 0.01 && Math.abs(ndc.y - 0.5) < 0.01);
    assert.ok(
      !events.some((ev) => ev.startsWith('cam:')),
      'Mouse movement in Build Mode must NEVER rotate camera',
    );

    // 4. Exiting Build Mode restores gameplay pointer lock & hidden cursor
    mgr.setBuildingState(false, false, false);
    assert.equal(domStub.style.cursor, 'none');
    assert.equal(mgr.isPointerLocked(), true);
  } finally {
    mgr?.dispose();
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
  }
});
