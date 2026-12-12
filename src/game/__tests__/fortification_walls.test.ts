import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILDING_CATEGORIES,
  BUILDING_PIECE_LIST,
  BUILDING_PIECES,
  DEFAULT_BUILD_BAR_SLOTS,
  FORTIFICATION_WALL_PIECE_IDS,
  isFortificationWallPiece,
} from '../building/buildingCatalog';
import { BuildingManager } from '../building/buildingManager';
import { findBestSnapCandidate } from '../building/buildingSnap';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BuildingInstance,
  BuildingPieceId,
} from '../building/buildingTypes';
import { validatePlacement, ValidationContext } from '../building/buildingValidation';
import {
  evaluateCandidateSupport,
  evaluateFortificationWallConnection,
  FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN,
  FORTIFICATION_WALL_MAX_VERTICAL_STEP,
  recomputeStructuralIntegrity,
} from '../building/structuralIntegrity';
import { buildArenaCastle } from '../building/showcaseCastle';
import { DEFAULT_TEST_ARENA_CONFIG, WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { ArenaBounds, Vec3 } from '../core/types';

const FLAT_TERRAIN = (_x: number, _z: number, _refY: number): number => 0;

const TEST_BOUNDS: ArenaBounds = {
  radius: 200,
};

function makeInst(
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
    materialTier: 'stone',
    position: { x, y, z },
    yaw,
    connections: [],
    supported: false,
    supportDepth: 99,
    stability: 0,
  };
}

function makeValidationCtx(
  structures: BuildingInstance[],
  playerPos: Vec3 = { x: 0, y: 0, z: 6 },
): ValidationContext {
  return {
    playerPos,
    playerRadius: 0.45,
    enemyPos: null,
    enemyRadius: 0.5,
    obstacles: [],
    bounds: TEST_BOUNDS,
    zones: [],
    structures,
    terrainHeightAt: FLAT_TERRAIN,
  };
}

test('Classificação, categoria Muralhas no catálogo, atalho na barra (slot 9) e Arena de Testes', () => {
  assert.deepEqual([...FORTIFICATION_WALL_PIECE_IDS], ['wall_battlement', 'wall_fortress_tall']);
  assert.equal(BUILDING_CATEGORIES.some((c) => c.id === 'muralhas'), true);
  assert.equal(BUILDING_PIECES.wall_battlement.category, 'muralhas');
  assert.equal(BUILDING_PIECES.wall_fortress_tall.category, 'muralhas');
  assert.equal(BUILDING_PIECE_LIST.some((p) => p.id === 'wall_battlement'), true);
  assert.equal(BUILDING_PIECE_LIST.some((p) => p.id === 'wall_fortress_tall'), true);
  assert.equal(BUILDING_PIECE_LIST.some((p) => p.id === 'foundation_octagonal'), true);
  assert.equal(DEFAULT_BUILD_BAR_SLOTS[8], 'wall_battlement');

  // Selecionável em modo de compatibilidade legado (os ambientes padrão usam a Muralha Medieval unificada wall_connectable)
  const mgr = new BuildingManager({ ...WORLD_EXPLORATION_CONFIG, experimentalConnectableWalls: false });
  mgr.enterBuildMode();
  mgr.selectBarSlot(8);
  let snap = mgr.buildHudSnapshot();
  assert.equal(snap.selectedPieceId, 'wall_battlement');
  assert.equal(snap.infiniteResources, true);

  mgr.selectPieceFromCatalog('wall_fortress_tall');
  snap = mgr.buildHudSnapshot();
  assert.equal(snap.selectedPieceId, 'wall_fortress_tall');

  mgr.selectPieceFromCatalog('foundation_octagonal');
  snap = mgr.buildHudSnapshot();
  assert.equal(snap.selectedPieceId, 'foundation_octagonal');

  // Paredes convencionais, salões, fundações e parapeitos não são muralhas
  for (const nonFort of [
    'wall',
    'wall_stone',
    'wall_tall_stone',
    'wall_hall_lancet',
    'foundation',
    'foundation_stone',
    'foundation_bastion',
    'foundation_octagonal',
    'pillar',
    'pillar_stone',
    'buttress',
    'parapet_crenellated',
    'machicolation_parapet',
    'gatehouse_arch_wide',
  ] as const) {
    assert.equal(isFortificationWallPiece(nonFort), false, `${nonFort} não deve ser classificada como muralha`);
  }

  assert.equal(FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN, BUILDING_CELL_SIZE);
  assert.equal(FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN, BUILDING_PIECES.foundation_stone.dimensions.width);
  assert.equal(FORTIFICATION_WALL_MAX_VERTICAL_STEP, BUILDING_FOUNDATION_HEIGHT);
  assert.equal(FORTIFICATION_WALL_MAX_VERTICAL_STEP, BUILDING_PIECES.foundation_stone.dimensions.height);
});

test('Teste 1 (A) — Conexão horizontal: duas muralhas lado a lado ficam alinhadas, conectadas e contínuas', () => {
  for (const pieceId of FORTIFICATION_WALL_PIECE_IDS) {
    const def = BUILDING_PIECES[pieceId];
    const wallA = makeInst('m1', pieceId, 0, 0, 0, 0);
    recomputeStructuralIntegrity([wallA], [], FLAT_TERRAIN);
    assert.equal(wallA.supported, true);
    assert.equal(wallA.stability, 1.0);

    const snap = findBestSnapCandidate(
      { x: BUILDING_CELL_SIZE, y: 0, z: 0 },
      wallA.id,
      def,
      0,
      [wallA],
      FLAT_TERRAIN,
    );
    assert.ok(snap, `snap lateral deve existir para ${pieceId}`);
    assert.equal(snap.hostId, wallA.id);
    assert.ok(Math.abs(snap.position.x - BUILDING_CELL_SIZE) < 1e-4);
    assert.ok(Math.abs(snap.position.y) < 1e-4);
    assert.ok(Math.abs(snap.position.z) < 1e-4);

    const validation = validatePlacement(def, snap.position, snap.yaw, 'snap', snap, makeValidationCtx([wallA]));
    assert.equal(validation.valid, true, `posicionamento lateral de ${pieceId} falhou: ${validation.reason}`);
    assert.deepEqual(validation.connectedIds, [wallA.id]);

    const wallB = makeInst('m2', pieceId, snap.position.x, snap.position.y, snap.position.z, snap.yaw);
    const conn = evaluateFortificationWallConnection(wallA, wallB);
    assert.equal(conn.connected, true);
    assert.equal(conn.jointType, 'colinear');
    assert.ok(conn.endpointDistance < 1e-4);

    const integrity = recomputeStructuralIntegrity([wallA, wallB], [], FLAT_TERRAIN);
    assert.equal(integrity.unsupportedIds.length, 0);
    assert.deepEqual(wallA.connections, [wallB.id]);
    assert.deepEqual(wallB.connections, [wallA.id]);
    assert.equal(wallA.stability, 1.0);
    assert.equal(wallB.stability, 1.0);
  }
});

test('Teste B — Limite horizontal: distância maior que 1 fundação ou desalinhamento lateral são rejeitados', () => {
  const wallA = makeInst('m1', 'wall_fortress_tall', 0, 0, 0, 0);
  const wallTooFar = makeInst('m2', 'wall_fortress_tall', FORTIFICATION_WALL_MAX_HORIZONTAL_SPAN + 0.1, 0, 0, 0);

  const farCheck = evaluateFortificationWallConnection(wallA, wallTooFar);
  assert.equal(farCheck.connected, false);
  assert.equal(farCheck.reason, 'horizontal_limit_exceeded');

  const wallParallelOffset = makeInst('m3', 'wall_fortress_tall', 0, 0, 2.0, 0);
  const parallelCheck = evaluateFortificationWallConnection(wallA, wallParallelOffset);
  assert.equal(parallelCheck.connected, false);
  assert.equal(parallelCheck.reason, 'overlapping_segments');

  const wallSheared = makeInst('m4', 'wall_fortress_tall', 2.95, 0, 0.5, 0);
  const shearCheck = evaluateFortificationWallConnection(wallA, wallSheared);
  assert.equal(shearCheck.connected, false);
  assert.equal(shearCheck.reason, 'endpoints_misaligned');

  recomputeStructuralIntegrity([wallA, wallTooFar, wallParallelOffset, wallSheared], [], FLAT_TERRAIN);
  assert.deepEqual(wallA.connections, []);
  assert.deepEqual(wallTooFar.connections, []);
});

test('Testes 2, 3 e 4 — Curva de 90° e múltiplas direções (45°, 90°, 135°, esquerda/direita) usando foundation_octagonal sem brechas', () => {
  const octDef = BUILDING_PIECES.foundation_octagonal;
  const ap = BUILDING_OCTAGON_WALL_APOTHEM;

  for (const pieceId of FORTIFICATION_WALL_PIECE_IDS) {
    const wallDef = BUILDING_PIECES[pieceId];
    // Muralha reta inicial no solo (y = 0)
    const straightIn = makeInst('m_in', pieceId, 0, 0, 0, 0);
    recomputeStructuralIntegrity([straightIn], [], FLAT_TERRAIN);

    // Snap da fundação octogonal à direita (+X, +Z) sem enterrar abaixo do solo
    const octSnap = findBestSnapCandidate(
      { x: BUILDING_CELL_SIZE, y: 0, z: ap },
      straightIn.id,
      octDef,
      0,
      [straightIn],
      FLAT_TERRAIN,
    );
    assert.ok(octSnap, `snap de foundation_octagonal deve existir para ${pieceId}`);
    assert.equal(octSnap.socketId, 'fort_oct_right_in');
    assert.ok(Math.abs(octSnap.position.x - BUILDING_CELL_SIZE) < 1e-3);
    assert.ok(Math.abs(octSnap.position.y - 0) < 1e-3, 'octógono deve assentar no terreno sem enterrar');
    assert.ok(Math.abs(octSnap.position.z - ap) < 1e-3);

    const octVal = validatePlacement(
      octDef,
      octSnap.position,
      octSnap.yaw,
      'snap',
      octSnap,
      makeValidationCtx([straightIn], { x: 3, y: 0, z: 12 }),
    );
    assert.equal(octVal.valid, true, `foundation_octagonal tangente a ${pieceId} foi rejeitada: ${octVal.reason}`);

    const oct = makeInst('oct_corner', 'foundation_octagonal', octSnap.position.x, octSnap.position.y, octSnap.position.z, octSnap.yaw);
    const placed: BuildingInstance[] = [straightIn, oct];
    recomputeStructuralIntegrity(placed, [], FLAT_TERRAIN);

    // Coloca segmentos nas faces 0 (0°), 1 (45°), 2 (90°) e 3 (135°) do octógono via snap real
    const octWalls: BuildingInstance[] = [];
    for (const k of [0, 1, 2, 3]) {
      const theta = k * (Math.PI / 4);
      const target = {
        x: oct.position.x + ap * Math.sin(theta),
        y: oct.position.y + BUILDING_FOUNDATION_HEIGHT,
        z: oct.position.z - ap * Math.cos(theta),
      };
      const wSnap = findBestSnapCandidate(target, oct.id, wallDef, 0, placed, FLAT_TERRAIN);
      assert.ok(wSnap, `face edge_oct_${k} deve aceitar ${pieceId}`);
      assert.equal(wSnap.socketId, `edge_oct_${k}`);
      const wVal = validatePlacement(
        wallDef,
        wSnap.position,
        wSnap.yaw,
        'snap',
        wSnap,
        makeValidationCtx(placed, { x: target.x, y: 0, z: target.z + 6 }),
      );
      assert.equal(wVal.valid, true, `face edge_oct_${k} de ${pieceId} falhou: ${wVal.reason}`);
      const inst = makeInst(`oct_w_${k}`, pieceId, wSnap.position.x, wSnap.position.y, wSnap.position.z, wSnap.yaw);
      placed.push(inst);
      octWalls.push(inst);
      recomputeStructuralIntegrity(placed, [], FLAT_TERRAIN);
    }

    // Continuidade da saída reta a 90° a partir da face edge_oct_2 (seguindo para +Z)
    const exitTarget = {
      x: octWalls[2].position.x,
      y: octWalls[2].position.y,
      z: octWalls[2].position.z + BUILDING_CELL_SIZE,
    };
    const exitSnap = findBestSnapCandidate(exitTarget, octWalls[2].id, wallDef, 0, placed, FLAT_TERRAIN);
    assert.ok(exitSnap, `saída reta após curva 90° deve encaixar para ${pieceId}`);
    const exitWall = makeInst('m_out', pieceId, exitSnap.position.x, exitSnap.position.y, exitSnap.position.z, exitSnap.yaw);
    placed.push(exitWall);

    const integrity = recomputeStructuralIntegrity(placed, [], FLAT_TERRAIN);
    assert.equal(integrity.unsupportedIds.length, 0);

    // Continuidade de vértices com brecha zero (< 1mm) ao longo de toda a curva
    const cIn = evaluateFortificationWallConnection(straightIn, octWalls[0]);
    assert.equal(cIn.connected, true);
    assert.equal(cIn.jointType, 'colinear');
    assert.ok(cIn.endpointDistance < 1e-3);

    for (let k = 0; k < 3; k++) {
      const cArc = evaluateFortificationWallConnection(octWalls[k], octWalls[k + 1]);
      assert.equal(cArc.connected, true);
      assert.equal(cArc.jointType, 'angled_45');
      assert.ok(cArc.endpointDistance < 1e-3, `brecha detectada entre faces ${k} e ${k + 1}: ${cArc.endpointDistance}`);
    }

    const cOut = evaluateFortificationWallConnection(octWalls[2], exitWall);
    assert.equal(cOut.connected, true);
    assert.equal(cOut.jointType, 'colinear');
    assert.ok(cOut.endpointDistance < 1e-3);

    // Muralha atravessando o interior da fundação octogonal continua bloqueada
    const intrudingVal = validatePlacement(
      wallDef,
      { x: oct.position.x, y: 0, z: oct.position.z },
      0,
      'free',
      null,
      makeValidationCtx([oct], { x: oct.position.x, y: 0, z: oct.position.z + 8 }),
    );
    assert.equal(intrudingVal.valid, false, 'muralha invadindo interior do octógono deve ser rejeitada');
  }

  // Também confirma snap à esquerda e para fora (fort_oct_left_out) e nivelamento flush quando a muralha está em y = F_H
  const raisedWall = makeInst('m_raised', 'wall_battlement', 0, BUILDING_FOUNDATION_HEIGHT, 0, 0);
  const leftOutSnap = findBestSnapCandidate(
    { x: -BUILDING_CELL_SIZE, y: 0, z: -ap },
    raisedWall.id,
    octDef,
    0,
    [raisedWall],
    FLAT_TERRAIN,
  );
  assert.ok(leftOutSnap);
  assert.equal(leftOutSnap.socketId, 'fort_oct_left_out');
  assert.ok(Math.abs(leftOutSnap.position.y - 0) < 1e-3, 'topo do octógono deve ficar nivelado com muralha em y = F_H');
});

test('Teste 5 (C/D) — Diferentes alturas: desnível dentro de 0,65m conecta e acima de 0,65m é rejeitado', () => {
  const wallA = makeInst('m1', 'wall_fortress_tall', 0, 0, 0, 0);
  const stepUpY = FORTIFICATION_WALL_MAX_VERTICAL_STEP; // 0.65m exato
  const wallB = makeInst('m2', 'wall_fortress_tall', BUILDING_CELL_SIZE, stepUpY, 0, 0);
  const wallC = makeInst('m3', 'wall_fortress_tall', BUILDING_CELL_SIZE * 2, 0, 0, 0);

  const connAB = evaluateFortificationWallConnection(wallA, wallB);
  assert.equal(connAB.connected, true);
  assert.equal(connAB.jointType, 'colinear');
  assert.ok(Math.abs(connAB.verticalDistance - BUILDING_FOUNDATION_HEIGHT) < 1e-4);

  const def = BUILDING_PIECES.wall_fortress_tall;
  recomputeStructuralIntegrity([wallA], [], FLAT_TERRAIN);
  const snap = findBestSnapCandidate({ x: BUILDING_CELL_SIZE, y: 0, z: 0 }, wallA.id, def, 0, [wallA], FLAT_TERRAIN);
  assert.ok(snap);
  const validStep = validatePlacement(
    def,
    { ...snap.position, y: snap.position.y + stepUpY },
    snap.yaw,
    'snap',
    snap,
    makeValidationCtx([wallA]),
  );
  assert.equal(validStep.valid, true, `degrau vertical válido foi rejeitado: ${validStep.reason}`);

  const invalidStep = validatePlacement(
    def,
    { ...snap.position, y: snap.position.y + stepUpY + 0.1 },
    snap.yaw,
    'snap',
    snap,
    makeValidationCtx([wallA]),
  );
  assert.equal(invalidStep.valid, false);
  assert.match(invalidStep.reason ?? '', /Desnível vertical/);

  // Propagação ascendente e descendente dentro do limite
  const highDropTerrain = (x: number) => (x < 1.5 ? 0 : -5);
  const integrity = recomputeStructuralIntegrity([wallA, wallB, wallC], [], highDropTerrain);
  assert.equal(integrity.unsupportedIds.length, 0);
  assert.deepEqual(wallA.connections, ['m2']);
  assert.deepEqual(wallB.connections.sort(), ['m1', 'm3']);
  assert.deepEqual(wallC.connections, ['m2']);

  // Empilhamento direto acima do limite é rejeitado
  const wallStacked = makeInst('m_stack', 'wall_fortress_tall', 0, def.dimensions.height, 0, 0);
  assert.equal(evaluateFortificationWallConnection(wallA, wallStacked).reason, 'vertical_limit_exceeded');
});

test('Teste 6 (F) — Remoção e segurança contra ciclos / conexões fantasmas', () => {
  const a = makeInst('a', 'wall_battlement', 0, 0, 0, 0);
  const b = makeInst('b', 'wall_battlement', BUILDING_CELL_SIZE, 0, 0, 0);
  const c = makeInst('c', 'wall_battlement', BUILDING_CELL_SIZE * 2, 0, 0, 0);
  recomputeStructuralIntegrity([a, b, c], [], FLAT_TERRAIN);
  assert.deepEqual(a.connections, ['b']);
  assert.deepEqual(b.connections.sort(), ['a', 'c']);
  assert.deepEqual(c.connections, ['b']);

  recomputeStructuralIntegrity([a, c], [], FLAT_TERRAIN);
  assert.deepEqual(a.connections, []);
  assert.deepEqual(c.connections, []);
  assert.equal(a.supported, true);
  assert.equal(c.supported, true);

  // Anel elevado de 4 muralhas conectado a 1 âncora; ao remover a âncora, colapsa sem ciclo
  const anchor = makeInst('anchor', 'wall_fortress_tall', 0, 0, 0, 0);
  const r1 = makeInst('r1', 'wall_fortress_tall', 3.0, 0.65, 0, 0);
  const r2 = makeInst('r2', 'wall_fortress_tall', 4.5, 0.65, 1.5, -Math.PI * 0.5);
  const r3 = makeInst('r3', 'wall_fortress_tall', 3.0, 0.65, 3.0, Math.PI);
  const r4 = makeInst('r4', 'wall_fortress_tall', 1.5, 0.65, 1.5, Math.PI * 0.5);

  const onlyAnchorGround = (x: number, z: number) => (Math.abs(x) < 1 && Math.abs(z) < 1 ? 0 : -4);
  const withAnchor = recomputeStructuralIntegrity([anchor, r1, r2, r3, r4], [], onlyAnchorGround);
  assert.equal(withAnchor.unsupportedIds.length, 0);

  const withoutAnchor = recomputeStructuralIntegrity([r1, r2, r3, r4], [], onlyAnchorGround);
  assert.equal(withoutAnchor.supportedIds.size, 0);
  assert.equal(withoutAnchor.unsupportedIds.length, 4);
  for (const seg of [r1, r2, r3, r4]) {
    assert.equal(seg.connections.includes('anchor'), false);
  }
});

test('Perímetro longo de muralhas mantém estabilidade sem decair após poucos segmentos', () => {
  const chain: BuildingInstance[] = [];
  for (let i = 0; i < 16; i++) {
    chain.push(makeInst(`seg_${i}`, 'wall_fortress_tall', i * BUILDING_CELL_SIZE, 0, 0, 0));
  }
  const singleEndGround = (x: number) => (x === 0 ? 0 : -3);
  const res = recomputeStructuralIntegrity(chain, [], singleEndGround);
  assert.equal(res.unsupportedIds.length, 0);
  assert.ok(chain[chain.length - 1].stability > 0.9);
});

test('Teste 7 (G) — Isolamento estrutural: paredes convencionais e muralhas não se estabilizam nem se alteram', () => {
  const fort = makeInst('fort', 'wall_battlement', 0, 0, 0, 0);
  const convFloating = makeInst('conv', 'wall_stone', BUILDING_CELL_SIZE, 0, 0, 0);
  const floorFloating = makeInst('floor', 'floor_stone', 0, 2.6, 1.5, 0);
  const onlyFortGround = (x: number, z: number) => (x === 0 && z === 0 ? 0 : -4);

  recomputeStructuralIntegrity([fort, convFloating, floorFloating], [], onlyFortGround);
  assert.equal(fort.supported, true);
  assert.equal(convFloating.supported, false);
  assert.equal(floorFloating.supported, false);
  assert.deepEqual(fort.connections, []);

  const convGrounded = makeInst('conv_g', 'wall_stone', 0, 0, 0, 0);
  const fortFloating = makeInst('fort_f', 'wall_battlement', BUILDING_CELL_SIZE, 0, 0, 0);
  recomputeStructuralIntegrity([convGrounded, fortFloating], [], onlyFortGround);
  assert.equal(convGrounded.supported, true);
  assert.equal(fortFloating.supported, false);
  assert.deepEqual(convGrounded.connections, []);
  assert.deepEqual(fortFloating.connections, []);

  const crossSnap = findBestSnapCandidate(
    { x: BUILDING_CELL_SIZE, y: 0, z: 0 },
    fort.id,
    BUILDING_PIECES.wall_stone,
    0,
    [fort],
    FLAT_TERRAIN,
  );
  assert.equal(crossSnap, null);

  const w0 = makeInst('w0', 'wall', 0, 0, 0, 0);
  const wStepped = makeInst('w_step', 'wall', BUILDING_CELL_SIZE, BUILDING_FOUNDATION_HEIGHT, 0, 0);
  const w1 = makeInst('w1', 'wall', BUILDING_CELL_SIZE, 0, 0, 0);
  const w2 = makeInst('w2', 'wall', BUILDING_CELL_SIZE * 2, 0, 0, 0);
  const w3 = makeInst('w3', 'wall', BUILDING_CELL_SIZE * 3, 0, 0, 0);
  const w4 = makeInst('w4', 'wall', BUILDING_CELL_SIZE * 4, 0, 0, 0);
  const stepEval = evaluateCandidateSupport('wall', wStepped.position, 0, [w0], [], onlyFortGround);
  assert.equal(stepEval.hasSupport, false);
  assert.deepEqual(stepEval.connectedIds, []);

  recomputeStructuralIntegrity([w0, w1, w2, w3, w4], [], onlyFortGround);
  assert.equal(w0.stability, 1.0);
  assert.equal(w1.stability, 0.72);
  assert.equal(w2.stability, 0.44);
  assert.equal(w3.stability, 0.16);
  assert.equal(w4.supported, false);
});

test('Regressão — Castelo demonstrativo preserva integridade estrutural com a nova regra de muralhas', () => {
  const castle = buildArenaCastle();
  const res = recomputeStructuralIntegrity(castle.instances, [], FLAT_TERRAIN);
  assert.equal(
    res.unsupportedIds.length,
    0,
    `Peças sem suporte no showcaseCastle: ${res.unsupportedIds.slice(0, 10).join(', ')}`,
  );
});
