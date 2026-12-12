import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_PIECES,
  BUILDING_PIECE_LIST,
  DEFAULT_BUILD_BAR_SLOTS,
  getCatalogPieceList,
  normalizeLegacyPieceId,
} from '../building/buildingCatalog';
import {
  buildObstaclesForProjectiles,
  buildObstaclesForStructures,
  getWalkableGroundHeightAt,
} from '../building/buildingCollision';
import { BuildingManager, BuildingManagerSyncContext } from '../building/buildingManager';
import { findBestSnapCandidate } from '../building/buildingSnap';
import {
  BUILDING_CELL_SIZE,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_PLAZA_HEIGHT,
  BuildingInstance,
  BuildingPieceId,
} from '../building/buildingTypes';
import { validatePlacement, ValidationContext } from '../building/buildingValidation';
import {
  computeConnectableWallPreviewState,
  computeConnectableWallState,
  CONNECTABLE_WALL_BASE_HEIGHT,
  CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN,
  CONNECTABLE_WALL_MAX_VERTICAL_STEP,
  CONNECTABLE_WALL_MIN_SPACING,
  detectFortifiedSquarePerimeters,
  evaluateConnectableWallLink,
  FORTIFIED_2X2_WALL_THICKNESS,
  FORTIFIED_3X3_WALL_THICKNESS,
  getConnectableWallColliderSpecs,
  getUniformSideMerlonLayout,
  isConnectableWallVerticalStack,
  migrateLegacyWallInstances,
  shouldBuildPierSectorMerlon,
} from '../building/connectableWall';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import {
  CAMPAIGN_STANDARD_CONFIG,
  DEFAULT_TEST_ARENA_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import { ArenaBounds, ObstacleShape, TerrainZone } from '../core/types';

const FLAT_ZONES: readonly TerrainZone[] = [];
const FLAT_TERRAIN = () => 0;
const BOUNDS: ArenaBounds = { radius: 80 };
const PLAYER_RADIUS = 0.45;

function makePiece(
  id: string,
  pieceId: BuildingPieceId,
  x: number,
  y: number,
  z: number,
  yaw = 0,
): BuildingInstance {
  return {
    id,
    pieceId,
    materialTier: BUILDING_PIECES[pieceId].materialTier,
    position: { x, y, z },
    yaw,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
  };
}

function makeNode(id: string, x: number, y: number, z: number, yaw = 0): BuildingInstance {
  return makePiece(id, 'wall_connectable', x, y, z, yaw);
}

/** Builds a hollow square ring of `wall_connectable` nodes spaced by `BUILDING_CELL_SIZE` (3.0m). */
function makeSquareRing(
  prefix: string,
  gridSize: number,
  originX = 0,
  originZ = 0,
  y = 0,
  rotationRad = 0,
): BuildingInstance[] {
  const step = BUILDING_CELL_SIZE;
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  const coords: Array<[number, number]> = [];
  for (let k = 0; k < gridSize; k++) coords.push([k, 0]);
  for (let k = 0; k < gridSize; k++) coords.push([gridSize, k]);
  for (let k = gridSize; k > 0; k--) coords.push([k, gridSize]);
  for (let k = gridSize; k > 0; k--) coords.push([0, k]);
  return coords.map(([gx, gz], idx) => {
    const lx = gx * step;
    const lz = gz * step;
    return makeNode(
      `${prefix}_${idx}`,
      originX + lx * c + lz * s,
      y,
      originZ - lx * s + lz * c,
      0,
    );
  });
}

function makeSyncCtx(
  playerX = 0,
  playerZ = 12,
  structures?: readonly BuildingInstance[],
): BuildingManagerSyncContext & ValidationContext {
  return {
    playerPos: { x: playerX, y: 0, z: playerZ },
    playerRadius: PLAYER_RADIUS,
    enemyPos: null,
    enemyRadius: 0.55,
    cameraYaw: 0,
    obstacles: [],
    bounds: BOUNDS,
    zones: FLAT_ZONES,
    structures: structures ?? [],
    terrainHeightAt: FLAT_TERRAIN,
  };
}

function circleHitsBoxObstacle(x: number, z: number, radius: number, obs: ObstacleShape): boolean {
  if (obs.kind !== 'box') return false;
  const yaw = obs.rotationY ?? 0;
  const dx = x - obs.x;
  const dz = z - obs.z;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const cx = Math.max(-obs.halfWidth, Math.min(obs.halfWidth, lx));
  const cz = Math.max(-obs.halfDepth, Math.min(obs.halfDepth, lz));
  return Math.hypot(lx - cx, lz - cz) < radius - 1e-4;
}

// --- Refinement Tests A through H ---

test('Teste A — Catálogo unificado expõe somente Muralha Medieval (wall_connectable) no mundo principal, campanha e Arena preservando peças legadas registradas', () => {
  const unifiedList = getCatalogPieceList(true);
  const wallEntry = unifiedList.find((p) => p.id === 'wall_connectable');
  assert.ok(wallEntry);
  assert.equal(wallEntry.name, 'Muralha Medieval');
  assert.equal(unifiedList.some((p) => p.id === 'wall_battlement'), false);
  assert.equal(unifiedList.some((p) => p.id === 'wall_fortress_tall'), false);

  // Legacy definitions remain registered internally for showcaseCastle and persisted saves
  assert.equal(BUILDING_PIECE_LIST.length, 111);
  assert.equal(getCatalogPieceList(false).some((p) => p.id === 'wall_connectable'), false);
  assert.equal(getCatalogPieceList(false).some((p) => p.id === 'wall_battlement'), true);
  assert.equal(getCatalogPieceList(false).some((p) => p.id === 'wall_fortress_tall'), true);
  assert.ok(BUILDING_PIECES.wall_battlement);
  assert.ok(BUILDING_PIECES.wall_fortress_tall);
  assert.equal(DEFAULT_BUILD_BAR_SLOTS.includes('wall_connectable'), false);

  // All standard runtime configs default slot 9 to wall_connectable and block picking legacy walls
  for (const env of [WORLD_EXPLORATION_CONFIG, CAMPAIGN_STANDARD_CONFIG, DEFAULT_TEST_ARENA_CONFIG]) {
    assert.equal(env.experimentalConnectableWalls, true);
    const mgr = new BuildingManager(env);
    mgr.enterBuildMode();
    assert.equal(mgr.barSlots[8], 'wall_connectable');
    mgr.selectBarSlot(8);
    assert.equal(mgr.getSelectedPieceId(), 'wall_connectable');

    mgr.selectPieceFromCatalog('wall_battlement');
    assert.equal(mgr.getSelectedPieceId(), 'wall_connectable');
    mgr.selectPieceFromCatalog('wall_fortress_tall');
    assert.equal(mgr.getSelectedPieceId(), 'wall_connectable');
  }
});

test('Teste B — Snap e sustentação com diferentes fundações existentes', () => {
  const foundations: Array<{ id: BuildingPieceId; topY: number }> = [
    { id: 'foundation', topY: BUILDING_FOUNDATION_HEIGHT },
    { id: 'foundation_stone', topY: BUILDING_FOUNDATION_HEIGHT },
    { id: 'foundation_elevated', topY: BUILDING_ELEVATED_FOUNDATION_HEIGHT },
    { id: 'foundation_bastion', topY: BUILDING_ELEVATED_FOUNDATION_HEIGHT },
    { id: 'foundation_plaza', topY: BUILDING_PLAZA_HEIGHT },
    { id: 'foundation_octagonal', topY: BUILDING_FOUNDATION_HEIGHT },
  ];

  for (const f of foundations) {
    const host = makePiece(`f_${f.id}`, f.id, 0, 0, 0);
    // Center snap (foundation_top_center)
    const centerSnap = findBestSnapCandidate(
      { x: 0.05, y: f.topY, z: 0.05 },
      host.id,
      BUILDING_PIECES.wall_connectable,
      0,
      [host],
      FLAT_TERRAIN,
    );
    assert.ok(centerSnap, `Expected top_center snap on ${f.id}`);
    assert.equal(centerSnap.socketType, 'foundation_top_center');
    assert.ok(Math.abs(centerSnap.position.y - f.topY) < 1e-4);

    const validation = validatePlacement(
      BUILDING_PIECES.wall_connectable,
      centerSnap.position,
      centerSnap.yaw,
      'snap',
      centerSnap,
      makeSyncCtx(0, 8, [host]),
    );
    assert.equal(validation.valid, true, `Validation failed on ${f.id}: ${validation.reason}`);

    // Rectangular foundations also snap cleanly at corner_ne and edge_n
    if (f.id !== 'foundation_octagonal') {
      const cornerSnap = findBestSnapCandidate(
        { x: 1.48, y: f.topY, z: -1.48 },
        host.id,
        BUILDING_PIECES.wall_connectable,
        0,
        [host],
        FLAT_TERRAIN,
      );
      assert.ok(cornerSnap, `Expected corner snap on ${f.id}`);
      assert.equal(cornerSnap.socketType, 'foundation_corner');
      const cornerVal = validatePlacement(
        BUILDING_PIECES.wall_connectable,
        cornerSnap.position,
        cornerSnap.yaw,
        'snap',
        cornerSnap,
        makeSyncCtx(0, 8, [host]),
      );
      assert.equal(cornerVal.valid, true, `Corner validation failed on ${f.id}: ${cornerVal.reason}`);
    }
  }
});

test('Teste C — Snap e transição visual coerente com paredes convencionais', () => {
  const stoneWall = makePiece('w1', 'wall_stone', 0, 0, 0, 0);

  // 1. Direct pier snap onto conventional wall vertical endpoint (wall_corner: x = +1.5m)
  const cornerSnap = findBestSnapCandidate(
    { x: 1.52, y: 0, z: 0.02 },
    stoneWall.id,
    BUILDING_PIECES.wall_connectable,
    0,
    [stoneWall],
    FLAT_TERRAIN,
  );
  assert.ok(cornerSnap);
  assert.equal(cornerSnap.socketType, 'wall_corner');
  assert.ok(Math.abs(cornerSnap.position.x - 1.5) < 1e-4);
  const cornerVal = validatePlacement(
    BUILDING_PIECES.wall_connectable,
    cornerSnap.position,
    cornerSnap.yaw,
    'snap',
    cornerSnap,
    makeSyncCtx(0, 8, [stoneWall]),
  );
  assert.equal(cornerVal.valid, true, `wall_corner snap failed: ${cornerVal.reason}`);

  const pierAtCorner = makeNode('c_corner', cornerSnap.position.x, 0, cornerSnap.position.z);
  const cornerState = computeConnectableWallState(pierAtCorner, [stoneWall, pierAtCorner]);
  assert.equal(cornerState.embeddedWallAngles.length, 1);

  // 2. Side abutment snap (wall_side: x = +3.0m) auto-generates flush masonry transition arm to x = +1.5m
  const sideSnap = findBestSnapCandidate(
    { x: 3.02, y: 0, z: 0.01 },
    stoneWall.id,
    BUILDING_PIECES.wall_connectable,
    0,
    [stoneWall],
    FLAT_TERRAIN,
  );
  assert.ok(sideSnap);
  assert.equal(sideSnap.socketType, 'wall_side');
  assert.ok(Math.abs(sideSnap.position.x - 3.0) < 1e-4);

  const pierAtSide = makeNode('c_side', sideSnap.position.x, 0, sideSnap.position.z);
  const sideState = computeConnectableWallState(pierAtSide, [stoneWall, pierAtSide]);
  assert.equal(sideState.arms.length, 1);
  assert.equal(sideState.arms[0].kind, 'conventional_wall');
  assert.ok(sideState.arms[0].halfSpan >= 1.5); // overlaps 4cm cleanly into wall end-face, zero gap

  // 3. Conventional wall can also snap to a placed wall_connectable node
  const convSnap = findBestSnapCandidate(
    { x: 3.0, y: 0, z: 0.05 },
    pierAtSide.id,
    BUILDING_PIECES.wall_stone,
    0,
    [makeNode('origin', 0, 0, 0)],
    FLAT_TERRAIN,
  );
  assert.ok(convSnap);
  assert.ok(Math.abs(convSnap.position.x - 3.0) < 1e-4);
});

test('Teste D — Perímetro quadrado fechado 2×2 (8 nós, 6×6m) amplia automaticamente toda a muralha (incluindo rotação livre)', () => {
  const ring = makeSquareRing('sq2', 2);
  assert.equal(ring.length, 8);
  const map = detectFortifiedSquarePerimeters(ring);
  assert.equal(map.size, 8);

  let cornerCount = 0;
  let straightCount = 0;
  for (const node of ring) {
    const state = computeConnectableWallState(node, ring, map);
    assert.equal(state.profile, 'fortified_2x2');
    assert.equal(state.profileSpec.wallThickness, FORTIFIED_2X2_WALL_THICKNESS);
    assert.ok(state.profileSpec.clearWalkwayWidth > PLAYER_RADIUS * 2);
    if (state.isFortifiedCorner) cornerCount++;
    else straightCount++;
  }
  assert.equal(cornerCount, 4);
  assert.equal(straightCount, 4);

  // Preview of the closing 8th piece immediately resolves as fortified_2x2
  const previewClose = computeConnectableWallPreviewState(ring[7].position, 0, ring.slice(0, 7));
  assert.equal(previewClose.profile, 'fortified_2x2');

  // Rotated 45° closed 2×2 perimeter is also detected identically
  const rotated = makeSquareRing('rot2', 2, 15, -10, 0, Math.PI / 4);
  const rotMap = detectFortifiedSquarePerimeters(rotated);
  assert.equal(rotMap.size, 8);
  assert.equal(rotMap.get('rot2_0')?.profile, 'fortified_2x2');

  // 1×1 (4 nodes, 3×3m) and rectangle 2×3 are NOT treated as valid fortified 2×2 squares
  const tiny1x1 = makeSquareRing('sq1', 1);
  assert.equal(detectFortifiedSquarePerimeters(tiny1x1).size, 0);

  const rect2x3: BuildingInstance[] = [
    makeNode('r0', 0, 0, 0),
    makeNode('r1', 3, 0, 0),
    makeNode('r2', 6, 0, 0),
    makeNode('r3', 9, 0, 0),
    makeNode('r4', 9, 0, 3),
    makeNode('r5', 9, 0, 6),
    makeNode('r6', 6, 0, 6),
    makeNode('r7', 3, 0, 6),
    makeNode('r8', 0, 0, 6),
    makeNode('r9', 0, 0, 3),
  ];
  assert.equal(detectFortifiedSquarePerimeters(rect2x3).size, 0);
});

test('Teste E — Perímetro quadrado fechado 3×3 (12 nós, 9×9m) amplia acima do 2×2; 4×4 excede o limite e fica normal', () => {
  const ring3 = makeSquareRing('sq3', 3);
  assert.equal(ring3.length, 12);
  const map3 = detectFortifiedSquarePerimeters(ring3);
  assert.equal(map3.size, 12);

  for (const node of ring3) {
    const state = computeConnectableWallState(node, ring3, map3);
    assert.equal(state.profile, 'fortified_3x3');
    assert.equal(state.profileSpec.wallThickness, FORTIFIED_3X3_WALL_THICKNESS);
    assert.ok(state.profileSpec.wallThickness > FORTIFIED_2X2_WALL_THICKNESS);
    assert.ok(state.profileSpec.clearWalkwayWidth >= 1.9);
  }

  // 4×4 (16 nodes, 12×12m) exceeds the maximum supported perimeter size and stays normal
  const ring4 = makeSquareRing('sq4', 4);
  assert.equal(ring4.length, 16);
  assert.equal(detectFortifiedSquarePerimeters(ring4).size, 0);

  // Filled interior divider node prevents false hollow-perimeter match
  const filled2x2 = [...makeSquareRing('fill2', 2), makeNode('center_div', 3, 0, 3)];
  assert.equal(detectFortifiedSquarePerimeters(filled2x2).size, 0);
});

test('Teste F — Circulação contínua na plataforma superior dos perímetros 2×2 e 3×3 sem colisões internas bloqueando o personagem', () => {
  for (const gridSize of [2, 3] as const) {
    const ring = makeSquareRing(`walk${gridSize}`, gridSize);
    const maxCoord = gridSize * BUILDING_CELL_SIZE;
    const deckY = CONNECTABLE_WALL_BASE_HEIGHT;

    const topObstacles = buildObstaclesForStructures(ring, deckY, 1.75);
    const groundObstacles = buildObstaclesForStructures(ring, 0.2, 1.75);
    assert.ok(groundObstacles.length > 0);
    // Ground-level solid wall blocks walking right through the midpoint of an edge
    assert.equal(
      groundObstacles.some((obs) => circleHitsBoxObstacle(maxCoord * 0.5, 0, PLAYER_RADIUS, obs)),
      true,
    );

    // Sample all 4 edges including midpoints and all 4 corner bastion centers along the rampart centerline
    const samplePoints: Array<[number, number]> = [];
    for (let t = 0; t <= maxCoord; t += 0.75) {
      samplePoints.push([t, 0], [maxCoord, t], [maxCoord - t, maxCoord], [0, maxCoord - t]);
    }
    for (const [px, pz] of samplePoints) {
      const h = getWalkableGroundHeightAt(px, pz, deckY + 0.08, FLAT_ZONES, ring, FLAT_TERRAIN);
      assert.equal(h, deckY, `Missing walkable deck on ${gridSize}x${gridSize} at (${px}, ${pz})`);
      const blocked = topObstacles.some((obs) => circleHitsBoxObstacle(px, pz, PLAYER_RADIUS, obs));
      assert.equal(blocked, false, `Unexpected top walkway collision on ${gridSize}x${gridSize} at (${px}, ${pz})`);
    }

    // Projectiles still collide with the solid masonry and parapets
    const projObs = buildObstaclesForProjectiles(ring);
    assert.ok(projObs.length > topObstacles.length);
  }
});

test('Teste G — Desconstrução de um segmento desfaz a ampliação de todo o perímetro sem assinaturas ou colisores residuais', () => {
  const mgr = new BuildingManager(DEFAULT_TEST_ARENA_CONFIG);
  mgr.enterBuildMode();
  mgr.snapEnabled = false;
  mgr.selectPieceFromCatalog('wall_connectable');

  const coords: Array<[number, number]> = [
    [0, 0],
    [3, 0],
    [6, 0],
    [6, 3],
    [6, 6],
    [3, 6],
    [0, 6],
    [0, 3],
  ];
  const placed: BuildingInstance[] = [];
  for (const [x, z] of coords) {
    const ctx = makeSyncCtx(x, z + 8);
    mgr.updateAimAndPreview(
      { point: { x, y: 0, z }, normal: { x: 0, y: 1, z: 0 }, distanceToPlayer: 8, hitBuildingId: null, hitTerrain: true },
      ctx,
    );
    const res = mgr.confirmPlacement(ctx);
    assert.equal(res.placed, true, `Failed placing (${x}, ${z}): ${res.reason}`);
    placed.push(res.instance!);
  }

  // All 8 nodes upgraded to fortified_2x2
  for (const inst of mgr.structures) {
    assert.ok(inst.connectableWallSignature?.startsWith('fortified_2x2:'));
  }

  // Remove 1 segment -> all 7 surviving nodes revert immediately to normal profile with zero ghost connection IDs
  const removedId = placed[1].id;
  mgr.removeBuildingById(removedId, FLAT_ZONES, FLAT_TERRAIN);
  assert.equal(mgr.structures.length, 7);
  for (const inst of mgr.structures) {
    assert.ok(!inst.connections.includes(removedId));
    assert.ok(inst.connectableWallSignature?.startsWith('normal:'));
  }
  const isolatedTest = getConnectableWallColliderSpecs(placed[0], mgr.structures);
  assert.equal(isolatedTest.every((c) => c.offsetY + c.halfHeight <= CONNECTABLE_WALL_BASE_HEIGHT + 1e-4), true);
});

test('Teste H — Isolamento entre perímetro ampliado, muralhas independentes próximas, conexões automáticas e integridade', () => {
  const ring2 = makeSquareRing('keep', 2, 0, 0);
  // Independent nearby wall outside link radius (x = 12, 6m away from ring edge x = 6)
  const independentA = makeNode('ind_a', 12, 0, 0);
  const independentB = makeNode('ind_b', 15, 0, 0);
  // Normal spur wall branched off the outside of the 2x2 ring (T-junction)
  const spur = makeNode('spur', 3, 0, -3);
  // Unsupported conventional wall floating atop a connectable node must NOT gain support
  const floatingConv = makePiece('conv_float', 'wall_stone', 12, 3.2, 0);

  const all = [...ring2, independentA, independentB, spur, floatingConv];
  const map = detectFortifiedSquarePerimeters(all);

  assert.equal(computeConnectableWallState(ring2[0], all, map).profile, 'fortified_2x2');
  assert.equal(computeConnectableWallState(independentA, all, map).profile, 'normal');
  assert.equal(computeConnectableWallState(independentB, all, map).profile, 'normal');
  assert.equal(computeConnectableWallState(spur, all, map).profile, 'normal');

  // T-junction on the north midpoint connects 2 perimeter arms + 1 normal spur arm
  const northMid = computeConnectableWallState(ring2[1], all, map);
  assert.equal(northMid.topology, 't_junction');
  assert.equal(northMid.arms.filter((a) => a.isPerimeterArm).length, 2);
  assert.equal(northMid.arms.filter((a) => !a.isPerimeterArm).length, 1);

  // Horizontal/vertical link limits remain unchanged
  assert.equal(CONNECTABLE_WALL_MAX_HORIZONTAL_SPAN, BUILDING_CELL_SIZE);
  assert.equal(CONNECTABLE_WALL_MAX_VERTICAL_STEP, BUILDING_FOUNDATION_HEIGHT);
  assert.equal(
    evaluateConnectableWallLink(independentA, makeNode('far', 12 + 3.15, 0, 0)).reason,
    'horizontal_limit_exceeded',
  );
  assert.equal(
    evaluateConnectableWallLink(independentA, makeNode('high', 15, 0.75, 0)).reason,
    'vertical_limit_exceeded',
  );
  assert.equal(
    evaluateConnectableWallLink(independentA, makeNode('close', 12 + CONNECTABLE_WALL_MIN_SPACING - 0.15, 0, 0)).reason,
    'too_close_overlap',
  );

  // Structural integrity stays isolated from conventional walls and collapses unanchored elevated loops
  const integrity = recomputeStructuralIntegrity(all, FLAT_ZONES, FLAT_TERRAIN);
  assert.equal(integrity.unsupportedIds.includes('conv_float'), true);

  const elevatedLoop = makeSquareRing('elev', 1, 0, 0, 0.65);
  const collapsed = recomputeStructuralIntegrity(elevatedLoop, FLAT_ZONES, FLAT_TERRAIN);
  assert.equal(collapsed.unsupportedIds.length, 4);

  // Cross junction merlon clearance preserved
  const center = makeNode('cx', 0, 0, 0);
  const cross = [
    center,
    makeNode('cn', 0, 0, -3),
    makeNode('cs', 0, 0, 3),
    makeNode('ce', 3, 0, 0),
    makeNode('cw', -3, 0, 0),
  ];
  const crossState = computeConnectableWallState(center, cross);
  assert.equal(crossState.topology, 'cross');
  for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    assert.equal(shouldBuildPierSectorMerlon(ang, crossState.arms), false);
  }
});

test('Teste I — Espessura uniforme 2×2/3×3, merlões determinísticos sem duplicatas, abertura em junção T e empilhamento vertical de 2 níveis', () => {
  for (const gridSize of [2, 3] as const) {
    const ring = makeSquareRing(`uni${gridSize}`, gridSize);
    const map = detectFortifiedSquarePerimeters(ring);
    const layout = getUniformSideMerlonLayout(gridSize);
    const northWorldXs: number[] = [];

    for (const node of ring) {
      const state = computeConnectableWallState(node, ring, map);
      assert.equal(state.profileSpec.bastionHalf, state.profileSpec.wallThickness * 0.5);
      // Collect interior merlons owned along the north edge (z === 0)
      if (Math.abs(node.position.z) < 1e-4) {
        for (const arm of state.arms) {
          if (!arm.isPerimeterArm) continue;
          const dirX = Math.cos(arm.worldAngle);
          const dirZ = -Math.sin(arm.worldAngle);
          if (Math.abs(dirZ) > 0.1) continue;
          for (const lx of arm.merlonLocalXs) {
            northWorldXs.push(Number((node.position.x + dirX * lx).toFixed(3)));
          }
        }
      }
    }

    northWorldXs.sort((a, b) => a - b);
    assert.equal(
      northWorldXs.length,
      layout.interiorOffsets.length,
      `Expected ${layout.interiorOffsets.length} unique interior merlons on ${gridSize}x${gridSize} north face, got ${northWorldXs.length}`,
    );
    for (let i = 1; i < northWorldXs.length; i++) {
      assert.ok(northWorldXs[i] - northWorldXs[i - 1] > layout.merlonWidth, 'Overlapping duplicate merlon detected');
    }
  }

  // T-junction spur on north midpoint opens the outer parapet at origin
  const ring2 = makeSquareRing('tj', 2);
  const spur = makeNode('tj_spur', 3, 0, -3);
  const tjAll = [...ring2, spur];
  const tjMap = detectFortifiedSquarePerimeters(tjAll);
  const northMidState = computeConnectableWallState(ring2[1], tjAll, tjMap);
  assert.equal(
    northMidState.arms.filter((a) => a.isPerimeterArm).every((a) => a.openOuterAtOrigin),
    true,
  );

  // Vertical 2-tier stack (used in monumental 5.2m burgh walls) detects upper/lower tier and supports crowning parapet
  const found = makePiece('f0', 'foundation_bastion', 0, 0, 0);
  const lower = makeNode('tier_low', 0, BUILDING_ELEVATED_FOUNDATION_HEIGHT, 0);
  const upper = makeNode('tier_high', 0, BUILDING_ELEVATED_FOUNDATION_HEIGHT + CONNECTABLE_WALL_BASE_HEIGHT, 0);
  const crown = makePiece(
    'crown_p',
    'parapet_crenellated',
    0,
    BUILDING_ELEVATED_FOUNDATION_HEIGHT + CONNECTABLE_WALL_BASE_HEIGHT * 2,
    -0.25,
  );
  const stack = [found, lower, upper, crown];
  assert.equal(isConnectableWallVerticalStack(lower, upper), true);

  const lowState = computeConnectableWallState(lower, stack);
  const highState = computeConnectableWallState(upper, stack);
  assert.equal(lowState.hasUpperWallTier, true);
  assert.equal(lowState.hasLowerWallTier, false);
  assert.equal(highState.hasUpperWallTier, false);
  assert.equal(highState.hasLowerWallTier, true);

  // Lower tier omits top parapet colliders overhead
  const lowColliders = getConnectableWallColliderSpecs(lower, stack);
  assert.equal(lowColliders.every((c) => c.offsetY + c.halfHeight <= CONNECTABLE_WALL_BASE_HEIGHT + 1e-4), true);

  const stackIntegrity = recomputeStructuralIntegrity(stack, FLAT_ZONES, FLAT_TERRAIN);
  assert.deepEqual(stackIntegrity.unsupportedIds, []);
});

test('Teste J — Migração idempotente sem perda de muralhas legadas, catálogo unificado por padrão e refresh ao desmontar assentamento', () => {
  assert.equal(normalizeLegacyPieceId('wall_battlement'), 'wall_connectable');
  assert.equal(normalizeLegacyPieceId('wall_fortress_tall'), 'wall_connectable');
  assert.equal(normalizeLegacyPieceId('wall_stone'), 'wall_stone');
  assert.equal(getCatalogPieceList().some((p) => p.id === 'wall_connectable'), true);
  assert.equal(getCatalogPieceList().some((p) => p.id === 'wall_battlement'), false);
  assert.equal(getCatalogPieceList().some((p) => p.id === 'wall_fortress_tall'), false);

  const legacyBattlement: BuildingInstance = {
    ...makePiece('leg_b1', 'wall_battlement', 10, 0.65, -4, 0.5),
    settlementId: 'set_test',
    culturalAccentHex: '#336699',
    connections: ['leg_t1', 'deleted_orphan'],
  };
  const legacyTall: BuildingInstance = {
    ...makePiece('leg_t1', 'wall_fortress_tall', 13, 0.65, -4, 0.5),
    settlementId: 'set_test',
    connections: ['leg_b1'],
  };
  const houseWall = makePiece('house_w', 'wall_stone', 0, 0.65, 0, 0);

  const migrated = migrateLegacyWallInstances([legacyBattlement, legacyBattlement, legacyTall, houseWall]);
  assert.equal(migrated.length, 4); // 1 battlement -> 1, 1 tall -> 2, 1 houseWall -> 1 (duplicate dropped)
  const b1 = migrated.find((p) => p.id === 'leg_b1')!;
  const t1Low = migrated.find((p) => p.id === 'leg_t1')!;
  const t1High = migrated.find((p) => p.id === 'leg_t1_upper')!;
  assert.equal(b1.pieceId, 'wall_connectable');
  assert.deepEqual(b1.position, { x: 10, y: 0.65, z: -4 });
  assert.equal(b1.culturalAccentHex, '#336699');
  assert.equal(b1.connections.includes('deleted_orphan'), false);
  assert.equal(t1Low.pieceId, 'wall_connectable');
  assert.equal(t1High.pieceId, 'wall_connectable');
  assert.equal(t1High.position.y, Number((0.65 + CONNECTABLE_WALL_BASE_HEIGHT).toFixed(3)));
  assert.equal(migrated.find((p) => p.id === 'house_w')?.pieceId, 'wall_stone');

  // Re-running migration is strictly idempotent (zero duplicate upper tiers)
  const remigrated = migrateLegacyWallInstances(migrated);
  assert.deepEqual(remigrated.map((p) => p.id), migrated.map((p) => p.id));

  // Unmounting a settlement refreshes surviving adjacent player-built wall signatures
  const mgr = new BuildingManager({
    ...WORLD_EXPLORATION_CONFIG,
    experimentalConnectableWalls: undefined,
  });
  mgr.enterBuildMode();
  assert.equal(mgr.barSlots[8], 'wall_connectable');
  mgr.mountExternalStructures([
    { ...makeNode('set_w1', 0, 0, 0), settlementId: 'set_temp' },
    makeNode('player_w1', 3, 0, 0),
  ]);
  const playerWall = mgr.structures.find((s) => s.id === 'player_w1')!;
  assert.ok(playerWall.connectableWallSignature?.includes('end'));
  mgr.unmountStructuresBySettlementId('set_temp');
  assert.ok(playerWall.connectableWallSignature?.includes('isolated'));
});


