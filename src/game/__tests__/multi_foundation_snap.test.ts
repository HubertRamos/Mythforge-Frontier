import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_PIECES,
  makeMultiBayFootprint,
} from '../building/buildingCatalog';
import { BuildingManager, BuildingManagerSyncContext } from '../building/buildingManager';
import { findBestSnapCandidate } from '../building/buildingSnap';
import {
  BUILDING_CELL_SIZE,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_PLAZA_HEIGHT,
  BuildingInstance,
  BuildingPieceDef,
  BuildingPieceId,
} from '../building/buildingTypes';
import { validatePlacement, ValidationContext } from '../building/buildingValidation';
import {
  evaluateMultiAnchorFreeSupport,
  evaluateMultiAnchorSockets,
  getPieceWorldAnchors,
} from '../building/multiAnchorSnap';
import { recomputeStructuralIntegrity } from '../building/structuralIntegrity';
import { DEFAULT_TEST_ARENA_CONFIG } from '../core/environmentConfig';
import { ArenaBounds, TerrainZone, Vec3 } from '../core/types';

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

function makeCtx(
  structures: readonly BuildingInstance[],
  opts?: {
    playerPos?: Vec3;
    terrainHeightAt?: (x: number, z: number, refY: number) => number;
    allowFloating?: boolean;
  },
): BuildingManagerSyncContext & ValidationContext {
  return {
    playerPos: opts?.playerPos ?? { x: 0, y: 0, z: 7 },
    playerRadius: PLAYER_RADIUS,
    enemyPos: null,
    enemyRadius: 0.55,
    cameraYaw: 0,
    obstacles: [],
    bounds: BOUNDS,
    zones: FLAT_ZONES,
    structures,
    terrainHeightAt: opts?.terrainHeightAt ?? FLAT_TERRAIN,
    creativeOptions: opts?.allowFloating
      ? { allowFloating: true, maxReach: 40, ignoreActorCollision: true }
      : undefined,
  };
}

const WIDE_6M_IDS: readonly BuildingPieceId[] = [
  'wall_storefront_wide',
  'gatehouse_arch_wide',
  'wall_gable_wide',
  'roof_gable_wide',
  'roof_steep_wide',
  'stair_ceremonial_wide',
  'vault_hammerbeam',
  'awning_wide',
];

test('Catálogo preserva dimensões exatas das peças 6m e define multiAnchorFootprint de 2 apoios', () => {
  const expectedWidths: Record<BuildingPieceId, [number, number, number]> = {
    wall_storefront_wide: [6.0, 3.6, 0.38],
    gatehouse_arch_wide: [6.0, 5.2, 1.1],
    wall_gable_wide: [6.0, 2.4, 0.28],
    roof_gable_wide: [6.0, 2.4, 3.0],
    roof_steep_wide: [6.0, 3.2, 3.0],
    stair_ceremonial_wide: [6.0, 1.3, 2.4],
    vault_hammerbeam: [6.0, 2.35, 0.42],
    awning_wide: [6.0, 1.05, 1.85],
  } as Record<BuildingPieceId, [number, number, number]>;

  for (const id of WIDE_6M_IDS) {
    const def = BUILDING_PIECES[id];
    const [w, h, d] = expectedWidths[id];
    assert.equal(def.dimensions.width, w, `${id} width`);
    assert.equal(def.dimensions.height, h, `${id} height`);
    assert.equal(def.dimensions.depth, d, `${id} depth`);
    assert.ok(def.multiAnchorFootprint, `${id} deve possuir multiAnchorFootprint`);
    assert.equal(def.multiAnchorFootprint!.cols, 2);
    assert.equal(def.multiAnchorFootprint!.rows, 1);
    assert.equal(def.multiAnchorFootprint!.anchors.length, 2);
    assert.equal(def.multiAnchorFootprint!.anchors[0].x, -BUILDING_CELL_SIZE * 0.5);
    assert.equal(def.multiAnchorFootprint!.anchors[1].x, BUILDING_CELL_SIZE * 0.5);
  }
});

test('1 fundação isolada (1/2) é rejeitada em Snap e em Modo Livre para todas as peças de 6m', () => {
  const singleFoundation = [makePiece('f1', 'foundation_stone', 0, 0, 0)];
  const singleWall = [makePiece('w1', 'wall_tall_stone', 0, BUILDING_FOUNDATION_HEIGHT, 1.5)];
  const singleFloor = [makePiece('fl1', 'floor_stone', 0, BUILDING_FOUNDATION_HEIGHT + 3.6, 0)];

  for (const id of WIDE_6M_IDS) {
    const def = BUILDING_PIECES[id];
    let hosts = singleFoundation;
    let cursor: Vec3 = { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 };
    let freePos: Vec3 = { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 };

    if (id === 'awning_wide') {
      hosts = singleWall;
      cursor = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 2.2, z: 1.62 };
      freePos = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 2.2, z: 1.62 };
    } else if (id === 'roof_gable_wide' || id === 'roof_steep_wide' || id === 'vault_hammerbeam') {
      hosts = singleFloor;
      cursor = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 3.6, z: 0 };
      freePos = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 3.6, z: 0 };
    } else if (id === 'wall_gable_wide') {
      hosts = singleWall;
      cursor = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 3.6, z: 1.5 };
      freePos = { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 3.6, z: 1.5 };
    } else if (id === 'stair_ceremonial_wide') {
      cursor = { x: 0, y: 0, z: 2.6 };
      freePos = { x: 0, y: 0, z: 2.7 };
    }

    const snap = findBestSnapCandidate(cursor, hosts[0].id, def, 0, hosts, FLAT_TERRAIN);
    if (snap) {
      assert.equal(snap.anchorEvaluation?.matchedCount, 1, `${id} deve detectar apenas 1/2 no snap`);
      assert.equal(snap.anchorEvaluation?.allMatched, false);
    }

    const snapVal = validatePlacement(
      def,
      snap ? snap.position : freePos,
      snap ? snap.yaw : 0,
      'snap',
      snap,
      makeCtx(hosts),
    );
    assert.equal(snapVal.valid, false, `${id} não pode ser válido com 1 apoio em snap`);
    assert.match(snapVal.reason ?? '', /Requer 2 apoios alinhados \(1\/2\)|Sem sustentação/i);

    const freeVal = validatePlacement(def, freePos, 0, 'free', null, makeCtx(hosts));
    assert.equal(freeVal.valid, false, `${id} não pode ser válido com apenas 1 apoio em modo livre`);
  }
});

test('Duas fundações alinhadas (eixo X e eixo Z) encaixam corretamente todas as peças 6m com 2/2 apoios', () => {
  for (const axis of ['X', 'Z'] as const) {
    const f1 =
      axis === 'X'
        ? makePiece('f1', 'foundation_stone', -1.5, 0, 0)
        : makePiece('f1', 'foundation_stone', 0, 0, -1.5);
    const f2 =
      axis === 'X'
        ? makePiece('f2', 'foundation_stone', 1.5, 0, 0)
        : makePiece('f2', 'foundation_stone', 0, 0, 1.5);
    const foundations = [f1, f2];
    const quarterSteps = axis === 'X' ? 0 : 1;

    // 1. wall_storefront_wide + gatehouse_arch_wide nas duas fundações
    for (const wallId of ['wall_storefront_wide', 'gatehouse_arch_wide'] as const) {
      const def = BUILDING_PIECES[wallId];
      const cursor: Vec3 =
        axis === 'X'
          ? { x: 0.2, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 }
          : { x: 1.5, y: BUILDING_FOUNDATION_HEIGHT, z: 0.2 };
      const snap = findBestSnapCandidate(cursor, 'f1', def, quarterSteps, foundations, FLAT_TERRAIN);
      assert.ok(snap, `${wallId} (${axis}) deve encontrar snap`);
      assert.equal(snap.anchorEvaluation?.requiredCount, 2);
      assert.equal(snap.anchorEvaluation?.matchedCount, 2);
      assert.equal(snap.anchorEvaluation?.allMatched, true);

      if (axis === 'X') {
        assert.ok(Math.abs(snap.position.x - 0) < 1e-4);
        assert.ok(Math.abs(snap.position.z - 1.5) < 1e-4);
      } else {
        assert.ok(Math.abs(snap.position.x - 1.5) < 1e-4);
        assert.ok(Math.abs(snap.position.z - 0) < 1e-4);
      }

      const val = validatePlacement(def, snap.position, snap.yaw, 'snap', snap, makeCtx(foundations));
      assert.equal(val.valid, true, `${wallId} (${axis}) inválido: ${val.reason}`);
      assert.ok(val.stability > 0);
    }

    // 2. stair_ceremonial_wide nas bordas externas de duas fundações elevadas (sem colisão)
    const e1 =
      axis === 'X'
        ? makePiece('e1', 'foundation_elevated', -1.5, 0, 0)
        : makePiece('e1', 'foundation_elevated', 0, 0, -1.5);
    const e2 =
      axis === 'X'
        ? makePiece('e2', 'foundation_elevated', 1.5, 0, 0)
        : makePiece('e2', 'foundation_elevated', 0, 0, 1.5);
    const elev = [e1, e2];
    const stairDef = BUILDING_PIECES.stair_ceremonial_wide;
    const stairCursor: Vec3 =
      axis === 'X' ? { x: 0.1, y: 0, z: 2.65 } : { x: 2.65, y: 0, z: 0.1 };
    const stairSnap = findBestSnapCandidate(stairCursor, 'e1', stairDef, 0, elev, FLAT_TERRAIN);
    assert.ok(stairSnap, `stair_ceremonial_wide (${axis}) deve encontrar snap`);
    assert.equal(stairSnap.anchorEvaluation?.matchedCount, 2);
    assert.equal(stairSnap.anchorEvaluation?.allMatched, true);
    if (axis === 'X') {
      assert.ok(Math.abs(stairSnap.position.x) < 1e-4);
      assert.ok(Math.abs(stairSnap.position.z - 2.7) < 1e-4);
    } else {
      assert.ok(Math.abs(stairSnap.position.x - 2.7) < 1e-4);
      assert.ok(Math.abs(stairSnap.position.z) < 1e-4);
    }
    const stairVal = validatePlacement(
      stairDef,
      stairSnap.position,
      stairSnap.yaw,
      'snap',
      stairSnap,
      makeCtx(elev),
    );
    assert.equal(stairVal.valid, true, `stair_ceremonial_wide (${axis}): ${stairVal.reason}`);

    // 3. roof_gable_wide, roof_steep_wide, vault_hammerbeam em dois pisos
    const fl1 =
      axis === 'X'
        ? makePiece('fl1', 'floor_stone', -1.5, BUILDING_ELEVATED_FOUNDATION_HEIGHT, 0)
        : makePiece('fl1', 'floor_stone', 0, BUILDING_ELEVATED_FOUNDATION_HEIGHT, -1.5);
    const fl2 =
      axis === 'X'
        ? makePiece('fl2', 'floor_stone', 1.5, BUILDING_ELEVATED_FOUNDATION_HEIGHT, 0)
        : makePiece('fl2', 'floor_stone', 0, BUILDING_ELEVATED_FOUNDATION_HEIGHT, 1.5);
    const floors = [...elev, fl1, fl2];
    for (const spanId of ['roof_gable_wide', 'roof_steep_wide', 'vault_hammerbeam'] as const) {
      const def = BUILDING_PIECES[spanId];
      const cursor: Vec3 = { x: 0.1, y: BUILDING_ELEVATED_FOUNDATION_HEIGHT, z: 0.1 };
      const snap = findBestSnapCandidate(cursor, 'fl1', def, quarterSteps, floors, FLAT_TERRAIN);
      assert.ok(snap, `${spanId} (${axis}) deve encontrar snap`);
      assert.equal(snap.anchorEvaluation?.matchedCount, 2);
      assert.equal(snap.anchorEvaluation?.allMatched, true);
      assert.ok(Math.abs(snap.position.x) < 1e-4);
      assert.ok(Math.abs(snap.position.z) < 1e-4);
      const val = validatePlacement(def, snap.position, snap.yaw, 'snap', snap, makeCtx(floors));
      assert.equal(val.valid, true, `${spanId} (${axis}): ${val.reason}`);
    }

    // 4. awning_wide em duas paredes adjacentes de 3m
    const w1 =
      axis === 'X'
        ? makePiece('w1', 'wall_tall_stone', -1.5, BUILDING_FOUNDATION_HEIGHT, 1.5, 0)
        : makePiece('w1', 'wall_tall_stone', 1.5, BUILDING_FOUNDATION_HEIGHT, -1.5, -Math.PI * 0.5);
    const w2 =
      axis === 'X'
        ? makePiece('w2', 'wall_tall_stone', 1.5, BUILDING_FOUNDATION_HEIGHT, 1.5, 0)
        : makePiece('w2', 'wall_tall_stone', 1.5, BUILDING_FOUNDATION_HEIGHT, 1.5, -Math.PI * 0.5);
    const walls = [...foundations, w1, w2];
    const awningDef = BUILDING_PIECES.awning_wide;
    const awningCursor: Vec3 =
      axis === 'X'
        ? { x: 0.1, y: BUILDING_FOUNDATION_HEIGHT + 2.2, z: 1.62 }
        : { x: 1.62, y: BUILDING_FOUNDATION_HEIGHT + 2.2, z: 0.1 };
    const awningSnap = findBestSnapCandidate(awningCursor, 'w1', awningDef, 0, walls, FLAT_TERRAIN);
    assert.ok(awningSnap, `awning_wide (${axis}) deve encontrar snap em 2 paredes 3m`);
    assert.equal(awningSnap.anchorEvaluation?.matchedCount, 2);
    assert.equal(awningSnap.anchorEvaluation?.allMatched, true);
    const awningVal = validatePlacement(
      awningDef,
      awningSnap.position,
      awningSnap.yaw,
      'snap',
      awningSnap,
      makeCtx(walls),
    );
    assert.equal(awningVal.valid, true, `awning_wide (${axis}): ${awningVal.reason}`);
  }
});

test('Duas fundações rotacionadas individualmente (90°, 180°, 270°) e em ângulo arbitrário (45°) mantêm alinhamento perfeito 2/2', () => {
  // Caso A: fundações com rotações individuais mistas (90° e 270°, depois 180° e 90°)
  const mixedFoundations = [
    makePiece('f1', 'foundation_stone', -1.5, 0, 0, Math.PI * 0.5),
    makePiece('f2', 'foundation_stone', 1.5, 0, 0, -Math.PI * 0.5),
    makePiece('f3', 'foundation_stone', -1.5, 0, 3.0, Math.PI),
    makePiece('f4', 'foundation_stone', 1.5, 0, 3.0, Math.PI * 0.5),
  ];

  const wallDef = BUILDING_PIECES.wall_storefront_wide;
  const snapMixed = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 4.5 },
    'f3',
    wallDef,
    0,
    mixedFoundations,
    FLAT_TERRAIN,
  );
  assert.ok(snapMixed);
  assert.equal(snapMixed.anchorEvaluation?.matchedCount, 2);
  assert.ok(Math.abs(snapMixed.position.x) < 1e-4);
  assert.ok(Math.abs(snapMixed.position.z - 4.5) < 1e-4);
  assert.equal(
    validatePlacement(wallDef, snapMixed.position, snapMixed.yaw, 'snap', snapMixed, makeCtx(mixedFoundations)).valid,
    true,
  );

  // Caso B: par rotacionado em 45° (yaw = Math.PI / 4)
  const yaw45 = Math.PI / 4;
  const c = Math.cos(yaw45);
  const s = Math.sin(yaw45);
  const rot45Foundations = [
    makePiece('r1', 'foundation_plaza', -1.5 * c, 0, 1.5 * s, yaw45),
    makePiece('r2', 'foundation_plaza', 1.5 * c, 0, -1.5 * s, yaw45),
  ];
  const expectedFrontCenter = {
    x: 1.5 * s,
    y: BUILDING_PLAZA_HEIGHT,
    z: 1.5 * c,
  };
  const snap45 = findBestSnapCandidate(
    expectedFrontCenter,
    'r1',
    wallDef,
    0,
    rot45Foundations,
    FLAT_TERRAIN,
  );
  assert.ok(snap45, 'wall_storefront_wide deve encaixar em par a 45°');
  assert.equal(snap45.anchorEvaluation?.matchedCount, 2);
  assert.ok(Math.hypot(snap45.position.x - expectedFrontCenter.x, snap45.position.z - expectedFrontCenter.z) < 0.05);
  assert.equal(
    validatePlacement(wallDef, snap45.position, snap45.yaw, 'snap', snap45, makeCtx(rot45Foundations)).valid,
    true,
  );

  // Também roof_gable_wide sobre par a 45° com 2 pisos
  const rot45Floors = [
    ...rot45Foundations,
    makePiece('rf1', 'floor_stone', -1.5 * c, BUILDING_PLAZA_HEIGHT, 1.5 * s, yaw45),
    makePiece('rf2', 'floor_stone', 1.5 * c, BUILDING_PLAZA_HEIGHT, -1.5 * s, yaw45),
  ];
  const roofDef = BUILDING_PIECES.roof_gable_wide;
  const snapRoof45 = findBestSnapCandidate(
    { x: 0, y: BUILDING_PLAZA_HEIGHT, z: 0 },
    'rf1',
    roofDef,
    0,
    rot45Floors,
    FLAT_TERRAIN,
  );
  assert.ok(snapRoof45);
  assert.equal(snapRoof45.anchorEvaluation?.matchedCount, 2);
  assert.equal(
    validatePlacement(roofDef, snapRoof45.position, snapRoof45.yaw, 'snap', snapRoof45, makeCtx(rot45Floors)).valid,
    true,
  );
});

test('Junções completas com paredes, portas, pisos superiores, empena e telhados adjacentes preservam integridade estrutural', () => {
  const f1 = makePiece('f1', 'foundation_stone', -1.5, 0, 0);
  const f2 = makePiece('f2', 'foundation_stone', 1.5, 0, 0);
  const storefront = makePiece('sf', 'wall_storefront_wide', 0, BUILDING_FOUNDATION_HEIGHT, 1.5, 0);
  const gatehouse = makePiece('gh', 'gatehouse_arch_wide', 0, BUILDING_FOUNDATION_HEIGHT, -1.5, Math.PI);
  const structures: BuildingInstance[] = [f1, f2, storefront, gatehouse];

  // Porta central da fachada (door_slot) + Grade do pórtico (gate_portcullis_grand)
  const doorSnap = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    'sf',
    BUILDING_PIECES.door_tall,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(doorSnap);
  assert.equal(doorSnap.hostId, 'sf');
  assert.equal(doorSnap.socketId, 'door_slot');
  assert.equal(
    validatePlacement(BUILDING_PIECES.door_tall, doorSnap.position, doorSnap.yaw, 'snap', doorSnap, makeCtx(structures)).valid,
    true,
  );

  const portSnap = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: -1.5 },
    'gh',
    BUILDING_PIECES.gate_portcullis_grand,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(portSnap);
  assert.equal(portSnap.hostId, 'gh');
  assert.equal(portSnap.socketId, 'door_slot');

  // Toldo Largo no socket full-span facade_awning da wall_storefront_wide
  const awningSnap = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 2.25, z: 1.62 },
    'sf',
    BUILDING_PIECES.awning_wide,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(awningSnap);
  assert.equal(awningSnap.hostId, 'sf');
  assert.equal(awningSnap.socketId, 'facade_awning');
  assert.equal(awningSnap.anchorEvaluation?.allMatched, true);
  const awningInst = makePiece('awn', 'awning_wide', awningSnap.position.x, awningSnap.position.y, awningSnap.position.z, awningSnap.yaw);
  structures.push(awningInst);

  // Paredes laterais encaixadas em side_right / side_left (±4.5m da wall_storefront_wide) e wall_gable_wide no topo (2/2)
  const sideWallSnap = findBestSnapCandidate(
    { x: 4.5, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    'sf',
    BUILDING_PIECES.wall_tall_stone,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(sideWallSnap, 'side_right em ±4.5m deve encaixar parede lateral');
  assert.equal(sideWallSnap.hostId, 'sf');
  assert.equal(sideWallSnap.socketId, 'side_right');
  assert.ok(Math.abs(sideWallSnap.position.x - 4.5) < 1e-4);

  const gableSnap = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT + 3.6, z: 1.5 },
    'sf',
    BUILDING_PIECES.wall_gable_wide,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(gableSnap, 'wall_gable_wide deve encaixar sobre top_wall_left/right da wall_storefront_wide');
  assert.equal(gableSnap.anchorEvaluation?.matchedCount, 2);
  assert.equal(
    validatePlacement(BUILDING_PIECES.wall_gable_wide, gableSnap.position, gableSnap.yaw, 'snap', gableSnap, makeCtx(structures)).valid,
    true,
  );
  structures.push(
    makePiece('gb', 'wall_gable_wide', gableSnap.position.x, gableSnap.position.y, gableSnap.position.z, gableSnap.yaw),
  );

  // Pisos superiores (3.6m acima das fundações, alinhados ao topo da wall_storefront_wide) e dois roof_gable_wide conectados lateralmente via roof_side
  const topY = BUILDING_FOUNDATION_HEIGHT + 3.6;
  const fl1 = makePiece('fl1', 'floor_stone', -1.5, topY, 0);
  const fl2 = makePiece('fl2', 'floor_stone', 1.5, topY, 0);
  const roof1 = makePiece('rf1', 'roof_gable_wide', 0, topY, 0, 0);
  structures.push(fl1, fl2, roof1);

  const roof2Snap = findBestSnapCandidate(
    { x: 0, y: topY, z: 3.0 },
    'rf1',
    BUILDING_PIECES.roof_gable_wide,
    0,
    structures,
    FLAT_TERRAIN,
  );
  assert.ok(roof2Snap, 'roof_gable_wide deve encaixar lateralmente via roof_side full-span');
  assert.equal(roof2Snap.hostId, 'rf1');
  assert.equal(roof2Snap.anchorEvaluation?.allMatched, true);
  assert.equal(
    validatePlacement(BUILDING_PIECES.roof_gable_wide, roof2Snap.position, roof2Snap.yaw, 'snap', roof2Snap, makeCtx(structures)).valid,
    true,
  );

  // Integridade estrutural completa
  recomputeStructuralIntegrity(structures, FLAT_ZONES, FLAT_TERRAIN);
  for (const s of structures) {
    assert.equal(s.supported, true, `${s.id} (${s.pieceId}) deve permanecer sustentada`);
    assert.ok(s.stability > 0.1, `${s.id} (${s.pieceId}) deve possuir estabilidade > 0.1`);
  }
});

test('Proximidade e sobreposição: bloqueia ocupação parcial de vão ocupado e permite extensão lado a lado', () => {
  const f1 = makePiece('f1', 'foundation_stone', -1.5, 0, 0);
  const f2 = makePiece('f2', 'foundation_stone', 1.5, 0, 0);
  const f3 = makePiece('f3', 'foundation_stone', 4.5, 0, 0);
  const f4 = makePiece('f4', 'foundation_stone', 7.5, 0, 0);

  // 1) Se um dos vãos já tem parede 3m, não pode colocar wall_storefront_wide cobrindo esse vão
  const singleWall = makePiece('w1', 'wall_stone', -1.5, BUILDING_FOUNDATION_HEIGHT, 1.5, 0);
  const occupiedStructures = [f1, f2, singleWall];
  const wallWideDef = BUILDING_PIECES.wall_storefront_wide;
  const blockedSnap = findBestSnapCandidate(
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    'f2',
    wallWideDef,
    0,
    occupiedStructures,
    FLAT_TERRAIN,
  );
  // Ou o snap rejeita pela duplicidade de vão, ou a validação rejeita sobreposição
  if (blockedSnap) {
    const val = validatePlacement(
      wallWideDef,
      blockedSnap.position,
      blockedSnap.yaw,
      'snap',
      blockedSnap,
      makeCtx(occupiedStructures),
    );
    assert.equal(val.valid, false);
  }

  // 2) Se uma wall_storefront_wide já ocupa f1+f2, uma parede 3m não pode ocupar f1 ou f2 na mesma borda,
  //    mas uma segunda wall_storefront_wide pode encaixar perfeitamente em f3+f4 lado a lado!
  const sf1 = makePiece('sf1', 'wall_storefront_wide', 0, BUILDING_FOUNDATION_HEIGHT, 1.5, 0);
  const rowStructures = [f1, f2, f3, f4, sf1];

  const smallWallOnOccupiedBay = findBestSnapCandidate(
    { x: -1.5, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    'f1',
    BUILDING_PIECES.wall_stone,
    0,
    rowStructures,
    FLAT_TERRAIN,
  );
  if (smallWallOnOccupiedBay) {
    const hitsOccupied = Math.abs(smallWallOnOccupiedBay.position.x - -1.5) < 0.25 &&
      Math.abs(smallWallOnOccupiedBay.position.z - 1.5) < 0.25;
    assert.equal(hitsOccupied, false, 'Não deve encaixar parede 3m dentro do vão já ocupado por peça 6m');
  }

  const sf2Snap = findBestSnapCandidate(
    { x: 6.0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    'f3',
    wallWideDef,
    0,
    rowStructures,
    FLAT_TERRAIN,
  );
  assert.ok(sf2Snap, 'Segunda peça 6m adjacente em f3+f4 deve encaixar');
  assert.equal(sf2Snap.anchorEvaluation?.allMatched, true);
  assert.ok(Math.abs(sf2Snap.position.x - 6.0) < 1e-4);
  assert.equal(
    validatePlacement(wallWideDef, sf2Snap.position, sf2Snap.yaw, 'snap', sf2Snap, makeCtx(rowStructures)).valid,
    true,
  );
});

test('Modo Livre (snapEnabled=false): valida apoios em duas fundações ou terreno plano e bloqueia balanço parcial', () => {
  const f1 = makePiece('f1', 'foundation_stone', -1.5, 0, 0);
  const f2 = makePiece('f2', 'foundation_stone', 1.5, 0, 0);
  const twoFoundations = [f1, f2];
  const wallDef = BUILDING_PIECES.wall_storefront_wide;
  const roofDef = BUILDING_PIECES.roof_gable_wide;

  // Válido sobre 2 fundações em modo livre
  const freeOnTwo = validatePlacement(
    wallDef,
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    0,
    'free',
    null,
    makeCtx(twoFoundations),
  );
  assert.equal(freeOnTwo.valid, true, `Modo livre em 2 fundações falhou: ${freeOnTwo.reason}`);
  assert.equal(freeOnTwo.anchorEvaluation?.matchedCount, 2);

  // Deslocado para o lado (1 apoio na fundação, 1 apoio no ar) -> bloqueado!
  const freeOverhang = validatePlacement(
    wallDef,
    { x: 3.0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    0,
    'free',
    null,
    makeCtx(twoFoundations),
  );
  assert.equal(freeOverhang.valid, false);
  assert.equal(freeOverhang.anchorEvaluation?.matchedCount, 1);

  // Terreno plano para canPlaceOnTerrain=true (wall_storefront_wide, gatehouse_arch_wide, stair_ceremonial_wide)
  const freeTerrainOk = validatePlacement(
    wallDef,
    { x: 0, y: 0, z: 0 },
    0,
    'free',
    null,
    makeCtx([]),
  );
  assert.equal(freeTerrainOk.valid, true);
  assert.equal(freeTerrainOk.anchorEvaluation?.allMatched, true);

  // Terreno com degrau/abismo em metade da peça (y=0 à esquerda, y=-1.5 à direita) -> bloqueado!
  const cliffTerrain = (x: number) => (x > 0.2 ? -1.5 : 0);
  const freeTerrainCliff = validatePlacement(
    wallDef,
    { x: 0, y: 0, z: 0 },
    0,
    'free',
    null,
    makeCtx([], { terrainHeightAt: cliffTerrain }),
  );
  assert.equal(freeTerrainCliff.valid, false);
  assert.equal(freeTerrainCliff.anchorEvaluation?.matchedCount, 1);

  // Telhado (canPlaceOnTerrain=false) no terreno vazio em modo livre -> bloqueado
  const roofOnTerrain = validatePlacement(
    roofDef,
    { x: 0, y: 0, z: 0 },
    0,
    'free',
    null,
    makeCtx([]),
  );
  assert.equal(roofOnTerrain.valid, false);

  // Mas evaluateMultiAnchorFreeSupport direto também confirma comportamento consistente
  const evalCliff = evaluateMultiAnchorFreeSupport(wallDef, { x: 0, y: 0, z: 0 }, 0, [], FLAT_ZONES, cliffTerrain);
  assert.equal(evalCliff.allMatched, false);
});

test('Arquitetura genérica N-vãos suporta peças de 3 apoios (9m) e matriz 2x2 (4 apoios) sem lógica específica por peça', () => {
  const threeBayFootprint = makeMultiBayFootprint(3, 1, 'edge_linear');
  const syntheticThreeBayPiece: BuildingPieceDef = {
    ...BUILDING_PIECES.wall_storefront_wide,
    dimensions: { width: 9.0, height: 3.0, depth: 0.24 },
    multiAnchorFootprint: threeBayFootprint,
  };
  assert.deepEqual(
    getPieceWorldAnchors(syntheticThreeBayPiece, { x: 0, y: 0, z: 0 }, 0).map((a) => a.x),
    [-3, 0, 3],
  );

  const twoFoundations = [
    makePiece('f1', 'foundation_stone', -3.0, 0, 0),
    makePiece('f2', 'foundation_stone', 0, 0, 0),
  ];
  const threeFoundations = [
    ...twoFoundations,
    makePiece('f3', 'foundation_stone', 3.0, 0, 0),
  ];

  const evalTwo = evaluateMultiAnchorSockets(
    syntheticThreeBayPiece,
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    0,
    twoFoundations,
  );
  assert.equal(evalTwo.requiredCount, 3);
  assert.equal(evalTwo.matchedCount, 2);
  assert.equal(evalTwo.allMatched, false);

  const evalThree = evaluateMultiAnchorSockets(
    syntheticThreeBayPiece,
    { x: 0, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
    0,
    threeFoundations,
  );
  assert.equal(evalThree.requiredCount, 3);
  assert.equal(evalThree.matchedCount, 3);
  assert.equal(evalThree.allMatched, true);

  // Grade 2x2 (4 pisos)
  const gridFootprint = makeMultiBayFootprint(2, 2, 'bay_grid');
  const syntheticGridPiece: BuildingPieceDef = {
    ...BUILDING_PIECES.roof_gable_wide,
    dimensions: { width: 6.0, height: 1.8, depth: 6.0 },
    multiAnchorFootprint: gridFootprint,
  };
  const threeFloors = [
    makePiece('fl1', 'floor_stone', -1.5, 3.0, -1.5),
    makePiece('fl2', 'floor_stone', 1.5, 3.0, -1.5),
    makePiece('fl3', 'floor_stone', -1.5, 3.0, 1.5),
  ];
  const fourFloors = [
    ...threeFloors,
    makePiece('fl4', 'floor_stone', 1.5, 3.0, 1.5),
  ];
  assert.equal(
    evaluateMultiAnchorSockets(syntheticGridPiece, { x: 0, y: 3.0, z: 0 }, 0, threeFloors).allMatched,
    false,
  );
  const evalFour = evaluateMultiAnchorSockets(syntheticGridPiece, { x: 0, y: 3.0, z: 0 }, 0, fourFloors);
  assert.equal(evalFour.requiredCount, 4);
  assert.equal(evalFour.matchedCount, 4);
  assert.equal(evalFour.allMatched, true);
});

test('BuildingManager integra preview HUD (1/2 vs 2/2 apoios), bloqueia colocação incompleta e confirma colocação alinhada', () => {
  const manager = new BuildingManager(DEFAULT_TEST_ARENA_CONFIG);
  manager.enterBuildMode();

  const f1 = makePiece('f1', 'foundation_stone', -1.5, 0, 0);
  manager.mountExternalStructures([f1]);
  manager.selectPieceFromCatalog('wall_storefront_wide');

  const ctxSingle = makeCtx(manager.structures);
  manager.updateAimAndPreview(
    {
      point: { x: -1.5, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
      normal: { x: 0, y: 1, z: 0 },
      hitBuildingId: 'f1',
      hitTerrain: false,
      distanceToPlayer: 8,
    },
    ctxSingle,
  );

  const hudIncomplete = manager.buildHudSnapshot();
  assert.equal(hudIncomplete.isValidPlacement, false);
  assert.equal(hudIncomplete.snapAnchorsRequired, 2);
  assert.equal(hudIncomplete.snapAnchorsMatched, 1);
  assert.match(hudIncomplete.invalidReason ?? '', /1\/2/);

  const rejectRes = manager.confirmPlacement(ctxSingle);
  assert.equal(rejectRes.placed, false);
  assert.equal(manager.structures.length, 1);

  // Adiciona a segunda fundação alinhada
  const f2 = makePiece('f2', 'foundation_stone', 1.5, 0, 0);
  manager.mountExternalStructures([f1, f2]);
  const ctxPair = makeCtx(manager.structures);
  manager.updateAimAndPreview(
    {
      point: { x: 0.1, y: BUILDING_FOUNDATION_HEIGHT, z: 1.5 },
      normal: { x: 0, y: 1, z: 0 },
      hitBuildingId: 'f1',
      hitTerrain: false,
      distanceToPlayer: 8,
    },
    ctxPair,
  );

  const hudValid = manager.buildHudSnapshot();
  assert.equal(hudValid.isValidPlacement, true);
  assert.equal(hudValid.snapAnchorsRequired, 2);
  assert.equal(hudValid.snapAnchorsMatched, 2);
  assert.equal(hudValid.invalidReason, null);

  const placeRes = manager.confirmPlacement(ctxPair);
  assert.equal(placeRes.placed, true);
  assert.ok(placeRes.instance);
  assert.ok(Math.abs(placeRes.instance!.position.x) < 1e-4);
  assert.ok(Math.abs(placeRes.instance!.position.z - 1.5) < 1e-4);
  assert.equal(manager.structures.length, 3);
  assert.equal(placeRes.instance!.supported, true);
});
