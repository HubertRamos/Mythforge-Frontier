import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_CATEGORIES,
  BUILDING_PIECE_LIST,
  BUILDING_PIECES,
  DEFAULT_BUILD_BAR_SLOTS,
  isDoorPiece,
  normalizeLegacyPieceId,
} from '../building/buildingCatalog';
import { getWalkableGroundHeightAt } from '../building/buildingCollision';
import { BuildingManager, BuildingManagerSyncContext } from '../building/buildingManager';
import { BuildingRayHit } from '../building/buildingRaycast';
import {
  BUILDING_OCTAGON_OUTER_APOTHEM,
  BUILDING_WALL_HEIGHT,
  BuildingPieceId,
} from '../building/buildingTypes';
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

test('E1. Expanded Building Library defines 120 unique modular pieces, adds 11 key architectural pieces + 9 functional base pieces, and removes wall_tower_curved (with legacy migration)', () => {
  assert.equal(BUILDING_CATEGORIES.length, 11);
  assert.equal(BUILDING_PIECE_LIST.length, 120);

  const uniqueIds = new Set(BUILDING_PIECE_LIST.map((p) => p.id));
  assert.equal(uniqueIds.size, 120);
  assert.equal('wall_tower_curved' in BUILDING_PIECES, false);
  assert.equal(uniqueIds.has('wall_tower_curved' as BuildingPieceId), false);
  assert.equal(normalizeLegacyPieceId('wall_tower_curved'), 'wall_stone');

  const expectedNewPieces: BuildingPieceId[] = [
    'wall_timber_tudor',
    'wall_arch_window',
    'door_iron_fortified',
    'window_shuttered',
    'roof_hip_inner',
    'roof_octagonal',
    'floor_trapdoor',
    'stair_grand',
    'ladder_wood',
    'arch_pointed_gothic',
    'column_marble',
  ];
  for (const id of expectedNewPieces) {
    assert.ok(uniqueIds.has(id), `expected newly added piece ${id} in catalog`);
  }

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

test('E3. Showcase Houses (Área F) + Royal Castle & Commercial Center (Área G) are 100% modular, supported, unobstructed, and walkable at standard piece scale', () => {
  const result = buildArenaShowcaseHouses(TERRAIN_ZONES);
  assert.equal(result.summaries.length, 3);
  assert.ok(result.summaries[0].pieceCount >= 55, `Casa 1 pieceCount=${result.summaries[0].pieceCount}`);
  assert.ok(result.summaries[1].pieceCount >= 110, `Casa 2 pieceCount=${result.summaries[1].pieceCount}`);
  assert.ok(result.summaries[2].pieceCount >= 180, `Casa 3 pieceCount=${result.summaries[2].pieceCount}`);
  assert.ok(result.commercialSummary.pieceCount >= 220, `Commercial pieceCount=${result.commercialSummary.pieceCount}`);
  assert.ok(result.castleSummary.pieceCount >= 380, `Castle pieceCount=${result.castleSummary.pieceCount}`);
  assert.equal(
    result.unsupportedIds.length,
    0,
    `All showcase pieces must be structurally supported, unsupported: ${result.unsupportedIds.join(', ')}`,
  );

  // Verify existing modular piece baseline dimensions were strictly preserved (no global scaling)
  assert.equal(BUILDING_WALL_HEIGHT, 2.6);
  assert.equal(BUILDING_PIECES.wall.dimensions.width, 3.0);
  assert.equal(BUILDING_PIECES.wall.dimensions.height, 2.6);
  assert.equal(BUILDING_PIECES.doorframe.dimensions.width, 3.0);
  assert.equal(BUILDING_PIECES.foundation.dimensions.height, 0.65);

  // Verify Castle & Commercial Center live cleanly in AREA_G and Houses in AREA_F
  const castle = buildArenaCastle();
  const commercial = buildArenaCommercialCenter();
  for (const s of result.summaries) {
    assert.equal(resolveArenaZoneAt(s.centerX, s.centerZ).code, 'AREA_F');
  }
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

  // Verify octagonal bastion integration and complete removal of wall_tower_curved from castle
  assert.ok(castle.instances.some((s) => s.pieceId === 'foundation_octagonal'));
  assert.ok(castle.instances.some((s) => s.pieceId === 'floor_octagonal'));
  assert.ok(castle.instances.some((s) => s.pieceId === 'roof_octagonal'));
  assert.ok(castle.instances.some((s) => s.pieceId === 'door_iron_fortified'));
  assert.equal(
    result.structures.some((s) => (s.pieceId as string) === 'wall_tower_curved'),
    false,
    'wall_tower_curved must never appear in showcases',
  );

  // Across Houses + Castle + Commercial Center, nearly all expanded catalog pieces are demonstrated in-world
  assert.ok(
    placedIds.size >= 60,
    `expected showcase complexes to demonstrate >= 60 distinct piece types, used ${placedIds.size}`,
  );

  // Verify Casa 3 (Casa 3 · Sofisticada) walkable multi-level path (landing 0.65m, plinth 1.30m, 2nd floor 4.12m)
  const hLanding = getWalkableGroundHeightAt(31.0, 53.0, 0.7, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hLanding - 0.65) < 0.08, `Casa 3 mid-landing expected ~0.65m, got ${hLanding}`);
  const hPlinth = getWalkableGroundHeightAt(31.0, 56.0, 1.35, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hPlinth - 1.3) < 0.08, `Casa 3 elevated loggia expected ~1.30m, got ${hPlinth}`);
  const hFloor2 = getWalkableGroundHeightAt(31.0, 59.0, 4.15, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hFloor2 - 4.12) < 0.08, `Casa 3 2nd floor expected ~4.12m, got ${hFloor2}`);

  // Verify Commercial Center -> Tavern 2nd Floor -> Castle Courtyard -> Keep 2nd Floor walkable progression
  const hPlaza = getWalkableGroundHeightAt(44.0, -35.0, 0.35, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hPlaza - 0.28) < 0.08, `Commercial plaza expected ~0.28m, got ${hPlaza}`);
  const hTavern2 = getWalkableGroundHeightAt(32.0, -41.0, 3.5, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hTavern2 - 3.47) < 0.08, `Tavern 2nd floor expected ~3.47m, got ${hTavern2}`);
  const hYard = getWalkableGroundHeightAt(44.0, -74.0, 0.7, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hYard - 0.65) < 0.08, `Castle courtyard expected ~0.65m, got ${hYard}`);
  const hKeepFloor2 = getWalkableGroundHeightAt(44.0, -95.0, 4.2, TERRAIN_ZONES, result.structures);
  assert.ok(Math.abs(hKeepFloor2 - 4.12) < 0.08, `Castle Keep 2nd floor expected ~4.12m, got ${hKeepFloor2}`);
});

test('E4. Contextual interaction selects at most one valid door/gate/shrine and ignores static props', () => {
  const result = buildArenaShowcaseHouses(TERRAIN_ZONES);
  const gateInst = result.structures.find((s) => s.pieceId === 'gate_portcullis');
  assert.ok(gateInst, 'Castle gate_portcullis must exist');

  // Standing in front of gatehouse facing North (-Z): yaw = Math.PI -> (sin(PI)=0, cos(PI)=-1)
  const gateSel = selectContextualInteractable({
    playerPos: { x: 44.0, y: 0.65, z: -65.2 },
    playerYaw: Math.PI,
    aimRayOrigin: { x: 44.0, y: 4.5, z: -60.0 },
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
    playerPos: { x: 44.0, y: 0.28, z: -36.2 },
    playerYaw: Math.PI,
    aimRayOrigin: { x: 44.0, y: 4.5, z: -32.0 },
    aimRayDir: { x: 0, y: -0.45, z: -0.893 },
    structures: result.structures,
    waystone: ARENA_INTERACTABLES[0],
    terrainZones: TERRAIN_ZONES,
    blocked: false,
  });
  assert.equal(staticSel, null, 'Static decorative props (fountain/stalls) must never outline or select');

  // Blocked when in Building Mode or Inventory
  const blockedSel = selectContextualInteractable({
    playerPos: { x: 44.0, y: 0.65, z: -65.2 },
    playerYaw: Math.PI,
    structures: result.structures,
    waystone: ARENA_INTERACTABLES[0],
    terrainZones: TERRAIN_ZONES,
    blocked: true,
  });
  assert.equal(blockedSel, null);
});

test('E5. LMB interacts contextually without attacking, RMB strictly defends outside build mode, E opens inventory, and Build Mode orbits horizontally on RMB drag (or MMB/Alt) while keeping cursor free', () => {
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
      onBuildConfirmPressed: () => events.push('build_confirm'),
      onBuildCancelPressed: () => events.push('build_cancel'),
      onLeftClickContextual: () => {
        if (!contextualConsumed) return false;
        events.push('lmb_interact');
        return true;
      },
    });
    mgr.setPhaseState(false, true);
    mgr.requestPointerLock();
    assert.equal(mgr.isPointerLocked(), true);

    // 1. Contextual LMB consumes left click WITHOUT triggering attack
    contextualConsumed = true;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 0, buttons: 1, clientX: 500, clientY: 250, preventDefault() {} });
    }
    assert.ok(events.includes('lmb_interact'));
    assert.ok(!events.includes('attack'), 'Contextual LMB must not trigger attack simultaneously');
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 0, buttons: 0 });
    }

    // 2. RMB strictly triggers defend even while a contextual target is active
    events.length = 0;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 2, buttons: 2, clientX: 500, clientY: 250, preventDefault() {} });
    }
    assert.equal(defendHeld, true);
    assert.ok(events.includes('defend:true'));
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 2, buttons: 0 });
    }
    assert.equal(defendHeld, false);

    // 3. Without contextual target, LMB attacks normally
    events.length = 0;
    contextualConsumed = false;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 0, buttons: 1, clientX: 500, clientY: 250, preventDefault() {} });
    }
    assert.ok(events.includes('attack'));
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 0, buttons: 0 });
    }

    // 4. KeyE toggles inventory exclusively (never contextual interact)
    events.length = 0;
    for (const fn of winListeners.get('keydown') ?? []) {
      fn({ code: 'KeyE', altKey: false, ctrlKey: false, metaKey: false, repeat: false, target: null, preventDefault() {} });
    }
    assert.deepEqual(events, ['inventory']);

    // 5. Entering Build Mode exits pointer lock without pausing, keeps cursor visible,
    //    moves cursor freely without rotating camera unless RMB drag, MMB drag, or Alt+Mouse is used
    events.length = 0;
    mgr.setBuildingState(true, false, false);
    assert.ok(lockExitCount >= 1);
    assert.equal(mgr.isPointerLocked(), false);
    assert.equal(domStub.style.cursor, 'default');
    assert.ok(!events.includes('pause'), 'Entering Build Mode must NEVER trigger pause');

    for (const fn of winListeners.get('pointermove') ?? []) {
      fn({ clientX: 750, clientY: 125, movementX: 60, movementY: -20, buttons: 0, altKey: false });
    }
    const ndc = mgr.getCursorNdc();
    assert.ok(Math.abs(ndc.x - 0.5) < 0.01 && Math.abs(ndc.y - 0.5) < 0.01);
    assert.ok(
      !events.some((ev) => ev.startsWith('cam:')),
      'Plain mouse movement in Build Mode must NOT rotate camera',
    );

    // 5a. Right Mouse Button hold + horizontal drag rotates camera horizontally only,
    //     keeps cursor unlocked & visible, ignores vertical delta, stops on release,
    //     and NEVER fires build_confirm or build_cancel on drag
    events.length = 0;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 2, buttons: 2, clientX: 500, clientY: 250, pointerId: 1, preventDefault() {} });
    }
    assert.equal(mgr.isPointerLocked(), false);
    for (const fn of winListeners.get('pointermove') ?? []) {
      fn({ clientX: 545, clientY: 310, movementX: 45, movementY: 60, buttons: 2, altKey: false });
    }
    assert.equal(domStub.style.cursor, 'grabbing');
    assert.ok(events.includes('cam:45'), 'RMB drag in Build Mode must rotate camera horizontally');
    assert.ok(!events.includes('defend:true'), 'RMB drag in Build Mode must not trigger combat defend');
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 2, buttons: 0, clientX: 545, clientY: 310, pointerId: 1 });
    }
    assert.equal(domStub.style.cursor, 'default');
    assert.equal(mgr.isPointerLocked(), false);
    assert.ok(
      !events.includes('build_cancel') && !events.includes('build_confirm'),
      'RMB drag rotation must NOT trigger build cancel or build confirm',
    );

    // Moving after RMB release must NOT continue rotating camera
    events.length = 0;
    for (const fn of winListeners.get('pointermove') ?? []) {
      fn({ clientX: 580, clientY: 310, movementX: 35, movementY: 0, buttons: 0, altKey: false });
    }
    assert.ok(!events.some((ev) => ev.startsWith('cam:')), 'Rotation must stop immediately after RMB release');

    // 5b. Middle Mouse Button drag rotates camera horizontally while cursor stays unlocked
    events.length = 0;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 1, buttons: 4, clientX: 600, clientY: 250, preventDefault() {} });
    }
    assert.equal(domStub.style.cursor, 'grabbing');
    for (const fn of winListeners.get('pointermove') ?? []) {
      fn({ clientX: 642, clientY: 250, movementX: 42, movementY: 0, buttons: 4, altKey: false });
    }
    assert.ok(events.includes('cam:42'), 'MMB drag in Build Mode must rotate camera horizontally');
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 1, buttons: 0 });
    }
    assert.equal(domStub.style.cursor, 'default');
    assert.equal(mgr.isPointerLocked(), false);

    // 5c. Alt + mouse move also rotates camera horizontally
    events.length = 0;
    for (const fn of winListeners.get('pointermove') ?? []) {
      fn({ clientX: 670, clientY: 250, movementX: 28, movementY: -12, buttons: 0, altKey: true });
    }
    assert.ok(events.includes('cam:28'), 'Alt + Mouse Move in Build Mode must rotate camera horizontally');

    // 5d. LMB confirms on pointerdown and clean RMB click without drag cancels on pointerup
    events.length = 0;
    for (const fn of domListeners.get('pointerdown') ?? []) {
      fn({ button: 0, buttons: 1, clientX: 500, clientY: 250, preventDefault() {} });
      fn({ button: 2, buttons: 2, clientX: 500, clientY: 250, pointerId: 2, preventDefault() {} });
    }
    for (const fn of winListeners.get('pointerup') ?? []) {
      fn({ button: 2, buttons: 0, clientX: 500, clientY: 250, pointerId: 2 });
    }
    assert.deepEqual(events, ['build_confirm', 'build_cancel']);

    // 6. Exiting Build Mode restores gameplay pointer lock & hidden cursor
    mgr.setBuildingState(false, false, false);
    assert.equal(domStub.style.cursor, 'none');
    assert.equal(mgr.isPointerLocked(), true);
  } finally {
    mgr?.dispose();
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
  }
});

test('E6. Octagonal base snaps standard 3m walls on all 8 faces with floor/roof_octagonal and prevents floor-slab Z-fighting overlap', () => {
  const mgr = new BuildingManager();
  mgr.enterBuildMode();
  const baseY = 0.08;
  const ox = -36;
  const oz = 6;
  const ctx = makeBuildSyncContext({ x: ox, y: baseY, z: oz + 9 });

  // Place enlarged foundation_octagonal on Área C flat build pad (-36, 0.08, 6)
  mgr.selectPieceFromCatalog('foundation_octagonal');
  mgr.updateAimAndPreview(makeHit(ox, baseY, oz, 9, null), ctx);
  const octBase = mgr.confirmPlacement(ctx);
  assert.equal(octBase.placed, true, `foundation_octagonal must place: ${octBase.reason}`);
  const deckY = baseY + 0.65;

  // Snap 8 standard 3.0m wall pieces cleanly onto all 8 edges around the octagonal deck
  const wallTypes: BuildingPieceId[] = [
    'doorframe',
    'wall',
    'wall_arch_window',
    'wall_stone',
    'window_wall',
    'wall_timber_tudor',
    'wall',
    'wall_stone',
  ];
  const placedWalls = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const tx = ox + Math.sin(angle) * BUILDING_OCTAGON_OUTER_APOTHEM;
    const tz = oz + Math.cos(angle) * BUILDING_OCTAGON_OUTER_APOTHEM;
    mgr.selectPieceFromCatalog(wallTypes[i]);
    mgr.updateAimAndPreview(makeHit(tx, deckY, tz, 9, octBase.instance!.id), ctx);
    const placed = mgr.confirmPlacement(ctx);
    assert.equal(placed.placed, true, `octagonal face ${i} (${wallTypes[i]}) must snap: ${placed.reason}`);
    placedWalls.push(placed.instance!);
  }
  assert.equal(placedWalls.length, 8);

  // Snap door_iron_fortified inside doorframe (face 0) and window_shuttered inside window_wall (face 4)
  mgr.selectPieceFromCatalog('door_iron_fortified');
  mgr.updateAimAndPreview(
    makeHit(placedWalls[0].position.x, deckY + 1.0, placedWalls[0].position.z, 9, placedWalls[0].id),
    ctx,
  );
  const ironDoor = mgr.confirmPlacement(ctx);
  assert.equal(ironDoor.placed, true, `door_iron_fortified must snap into doorframe: ${ironDoor.reason}`);
  assert.equal(mgr.toggleDoorById(ironDoor.instance!.id)?.isOpen, true);

  mgr.selectPieceFromCatalog('window_shuttered');
  mgr.updateAimAndPreview(
    makeHit(placedWalls[4].position.x, deckY + 1.2, placedWalls[4].position.z, 9, placedWalls[4].id),
    ctx,
  );
  const shutteredWin = mgr.confirmPlacement(ctx);
  assert.equal(shutteredWin.placed, true, `window_shuttered must snap into window_wall: ${shutteredWin.reason}`);

  // Snap floor_octagonal onto wall top_octa_in socket (at y = deckY + BUILDING_WALL_HEIGHT)
  const roofLevelY = deckY + BUILDING_WALL_HEIGHT;
  mgr.selectPieceFromCatalog('floor_octagonal');
  mgr.updateAimAndPreview(makeHit(ox, roofLevelY, oz, 9, placedWalls[0].id), ctx);
  const octFloor = mgr.confirmPlacement(ctx);
  assert.equal(octFloor.placed, true, `floor_octagonal must snap cleanly to octagonal ring: ${octFloor.reason}`);
  assert.ok(Math.abs(octFloor.instance!.position.x - ox) < 0.05 && Math.abs(octFloor.instance!.position.z - oz) < 0.05);

  // Snap roof_octagonal atop floor_octagonal
  mgr.selectPieceFromCatalog('roof_octagonal');
  mgr.updateAimAndPreview(makeHit(ox, roofLevelY + 0.25, oz, 9, octFloor.instance!.id), ctx);
  const octRoof = mgr.confirmPlacement(ctx);
  assert.equal(octRoof.placed, true, `roof_octagonal must snap cleanly onto floor_octagonal: ${octRoof.reason}`);

  // Anti-overlap check: a square room with a floor slab at y = deckY + H must NOT allow wall_top to overlap the floor deck
  const sx = -26;
  const sz = 6;
  const sqCtx = makeBuildSyncContext({ x: sx, y: baseY, z: sz + 9 });
  mgr.selectPieceFromCatalog('foundation');
  mgr.updateAimAndPreview(makeHit(sx, baseY, sz, 9, null), sqCtx);
  const sqBase = mgr.confirmPlacement(sqCtx);
  assert.equal(sqBase.placed, true);

  mgr.selectPieceFromCatalog('wall');
  mgr.updateAimAndPreview(makeHit(sx, deckY, sz - 1.45, 9, sqBase.instance!.id), sqCtx);
  const sqWall = mgr.confirmPlacement(sqCtx);
  assert.equal(sqWall.placed, true);

  mgr.selectPieceFromCatalog('floor');
  mgr.updateAimAndPreview(makeHit(sx, roofLevelY - 0.05, sz, 9, sqWall.instance!.id), sqCtx);
  const sqFloor = mgr.confirmPlacement(sqCtx);
  assert.equal(sqFloor.placed, true);

  // Aiming near the top of sqWall while aiming at the floor junction should place on top of sqFloor (roofLevelY + 0.12), NEVER overlapping sqWall's raw y = roofLevelY
  mgr.selectPieceFromCatalog('wall');
  mgr.updateAimAndPreview(makeHit(sx, roofLevelY - 0.1, sz - 1.45, 9, sqWall.instance!.id), sqCtx);
  const upperWall = mgr.confirmPlacement(sqCtx);
  if (upperWall.placed && upperWall.instance) {
    assert.ok(
      upperWall.instance.position.y >= sqFloor.instance!.position.y + 0.05,
      `upper wall y=${upperWall.instance.position.y.toFixed(3)} must sit cleanly atop floor slab (${sqFloor.instance!.position.y.toFixed(3)}), never coplanar`,
    );
  }
});
