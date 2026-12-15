import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  clampCameraOutsideSolidStructures,
  detectPlayerInsideStructure,
  resolveContextualCameraMode,
} from '../camera/contextualCamera';
import {
  createCameraAdaptationState,
  DEFAULT_CAMERA_ADAPTATION_CONFIG,
  stepCameraAdaptation,
} from '../camera/cameraEnvironment';
import { IsometricCameraController } from '../camera/isometricCamera';
import { buildArenaShowcaseHouses } from '../building/showcaseHouses';
import { buildArenaBronzeLanternHouse } from '../building/showcaseBronzeLantern';
import { BUILDING_CELL_SIZE, BUILDING_FOUNDATION_HEIGHT, BuildingInstance } from '../building/buildingTypes';
import { createInitialWorkbenchSession, enterWorkbenchSession, WorkbenchStationRecord } from '../crafting/workbenchSession';
import { buildCharacterArmorVisualState, createInitialInventory } from '../equipment/equipmentSystem';
import {
  applyArmorVisualState,
  buildCharacterRig,
  setCharacterFirstPersonVisibility,
} from '../rendering/characterModel';
import {
  applyWorkbenchArmIkToRig,
  computeWorkbenchCameraPose,
  WORKBENCH_FIRST_PERSON_FOV_DEG,
} from '../rendering/workbenchRenderer';

const OPEN_PROBES = {
  upDist: 5,
  leftDist: 5,
  rightDist: 5,
  frontDist: 5,
  backDist: 5,
  backUpDist: 17,
  backTerrainDist: 17,
  occluderCount: 0,
};

function makePiece(
  id: string,
  pieceId: BuildingInstance['pieceId'],
  x: number,
  y: number,
  z: number,
  yaw = 0,
  isOpen?: boolean,
): BuildingInstance {
  return {
    id,
    pieceId,
    materialTier: 'stone',
    position: { x, y, z },
    yaw,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
    culturalAccentHex: '#b4533c',
    ...(isOpen !== undefined ? { isOpen } : {}),
  };
}

test('Contextual camera precedence preserves interior 1P when exiting an indoor workbench', () => {
  // 1. Outdoor 3P
  const outdoor = resolveContextualCameraMode({
    workbenchActive: false,
    workbenchBlend: 0,
    insideStructure: false,
    adaptationFirstPerson: false,
  });
  assert.equal(outdoor.mode, 'third_person_outdoor');
  assert.equal(outdoor.preserveInteriorFirstPerson, false);

  // 2. Outdoor workbench 1P -> exits back to 3P
  const outdoorWb = resolveContextualCameraMode({
    workbenchActive: true,
    workbenchBlend: 1,
    insideStructure: false,
    adaptationFirstPerson: false,
  });
  assert.equal(outdoorWb.mode, 'first_person_workbench');
  assert.equal(outdoorWb.preserveInteriorFirstPerson, false);

  // 3. Inside structure -> 1P interior
  const indoor = resolveContextualCameraMode({
    workbenchActive: false,
    workbenchBlend: 0,
    insideStructure: true,
    adaptationFirstPerson: true,
  });
  assert.equal(indoor.mode, 'first_person_interior');
  assert.equal(indoor.preserveInteriorFirstPerson, true);

  // 4. Indoor workbench -> 1P workbench while keeping preserveInteriorFirstPerson = true
  const indoorWb = resolveContextualCameraMode({
    workbenchActive: true,
    workbenchBlend: 1,
    insideStructure: true,
    adaptationFirstPerson: true,
  });
  assert.equal(indoorWb.mode, 'first_person_workbench');
  assert.equal(indoorWb.preserveInteriorFirstPerson, true);

  // 5. Exiting indoor workbench restores 1P interior directly (never flashes 3P)
  const adaptation = createCameraAdaptationState(17);
  for (let i = 0; i < 20; i++) {
    stepCameraAdaptation(adaptation, OPEN_PROBES, 17, 0.05, DEFAULT_CAMERA_ADAPTATION_CONFIG, true);
  }
  assert.equal(adaptation.targetFirstPerson, true);
  assert.ok(adaptation.fpBlend > 0.99);
});

test('Structure interior detection triggers reliably indoors & tall halls while rejecting exterior walls/eaves', () => {
  const { structures: showcase } = buildArenaShowcaseHouses([]);
  const bronze = buildArenaBronzeLanternHouse(0, 84);
  const allStructures = [...showcase, ...bronze.instances];

  // Showcase House 1 interior (-12, 0.65, 62) -> INSIDE
  const insideH1 = detectPlayerInsideStructure({ x: -12, y: 0.65, z: 62 }, allStructures, false);
  assert.equal(insideH1.inside, true, `Expected inside House 1, got ${JSON.stringify(insideH1)}`);

  // Standing right next to West exterior wall of House 1 -> OUTSIDE
  const nextToExtWall = detectPlayerInsideStructure({ x: -15.8, y: 0.65, z: 62 }, allStructures, false);
  assert.equal(nextToExtWall.inside, false, 'Standing beside exterior wall must stay 3P');

  // Standing outside South exterior wall of House 1 -> OUTSIDE
  const outsideSouthWall = detectPlayerInsideStructure({ x: -12, y: 0.65, z: 64.4 }, allStructures, false);
  assert.equal(outsideSouthWall.inside, false, 'Standing behind exterior wall must stay 3P');

  // Bronze Lantern House double-height Great Hall (5.20m walls + wide gable roof) -> INSIDE
  const greatHall = detectPlayerInsideStructure({ x: 0, y: 0.65, z: 81.2 }, allStructures, false);
  assert.equal(greatHall.inside, true, `Tall double-height hall must enter 1P: ${JSON.stringify(greatHall)}`);

  // Bronze Lantern House 2nd floor upper gallery L01 (0, 3.47, 84) and turret chamber L03 (3, 3.47, 87) -> INSIDE
  const upperFloor = detectPlayerInsideStructure({ x: 0.0, y: 3.47, z: 84.0 }, allStructures, false);
  assert.equal(upperFloor.inside, true, `Upper gallery L01 must stay 1P: ${JSON.stringify(upperFloor)}`);
  const turretChamber = detectPlayerInsideStructure({ x: 3.0, y: 3.47, z: 87.0 }, allStructures, false);
  assert.equal(turretChamber.inside, true, `Turret chamber L03 must stay 1P: ${JSON.stringify(turretChamber)}`);

  // Open exterior eave / awning with single wall behind player -> OUTSIDE
  const awningStand: BuildingInstance[] = [
    makePiece('ext_w', 'wall', 0, 0, -1.5, 0),
    makePiece('ext_awn', 'shop_awning', 0, 2.5, -1.2, 0),
    makePiece('ext_eave', 'roof_eave', 0, 2.7, -1.2, 0),
  ];
  const underAwning = detectPlayerInsideStructure({ x: 0, y: 0, z: -0.6 }, awningStand, false);
  assert.equal(underAwning.inside, false, 'Standing under exterior awning/eave must stay 3P');

  // Exterior L-corner walls with no enclosing room -> OUTSIDE
  const lCorner: BuildingInstance[] = [
    makePiece('l_n', 'wall', 0, 0, -1.5, 0),
    makePiece('l_w', 'wall', -1.5, 0, 0, Math.PI * 0.5),
  ];
  const inLCorner = detectPlayerInsideStructure({ x: -0.3, y: 0, z: -0.3 }, lCorner, false);
  assert.equal(inLCorner.inside, false, 'Exterior L-corner without roof/enclosure must stay 3P');

  // Multi-story stairwell opening ascending toward higher roof -> stays INSIDE across stair elevations
  const stairwell: BuildingInstance[] = [
    makePiece('sw_f0', 'foundation_stone', 0, 0, 0),
    makePiece('sw_w1', 'wall_tall_stone', 0, BUILDING_FOUNDATION_HEIGHT, -1.5, 0),
    makePiece('sw_w2', 'wall_tall_stone', 0, BUILDING_FOUNDATION_HEIGHT, 1.5, Math.PI),
    makePiece('sw_w3', 'wall_tall_stone', -1.5, BUILDING_FOUNDATION_HEIGHT, 0, Math.PI * 0.5),
    makePiece('sw_w4', 'wall_tall_stone', 1.5, BUILDING_FOUNDATION_HEIGHT, 0, -Math.PI * 0.5),
    makePiece('sw_roof', 'roof_pyramid', 0, BUILDING_FOUNDATION_HEIGHT + 3.6, 0),
  ];
  const midStair = detectPlayerInsideStructure({ x: 0, y: 2.1, z: 0 }, stairwell, true);
  assert.equal(midStair.inside, true, 'Mid-stairwell interior must remain in 1P');
});

test('First-person pitch look responds vertically only in 1P and clamps safely', () => {
  const camCtrl = new IsometricCameraController(16 / 9);
  const pos = { x: 0, y: 0, z: 0 };

  // In 3P (fpBlend = 0), vertical mouse delta must NOT tilt 3P elevation or pitch
  camCtrl.updateGameplay(0.016, pos, 0, 0, { fpBlend: 0, effectiveTpDistance: 17 });
  camCtrl.rotateFirstPerson(0, -120);
  camCtrl.updateGameplay(0.2, pos, 0, 0, { fpBlend: 0, effectiveTpDistance: 17 });
  assert.ok(Math.abs(camCtrl.getFirstPersonPitchDeg() - 4) < 0.2);

  // In 1P (fpBlend = 1), mouse Y up looks upward (negative pitch) and clamps at -68..+68
  camCtrl.updateGameplay(0.016, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  camCtrl.rotateFirstPerson(0, -600);
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  }
  assert.ok(camCtrl.getFirstPersonPitchDeg() <= -60 && camCtrl.getFirstPersonPitchDeg() >= -68.1);

  camCtrl.rotateFirstPerson(0, 1400);
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplay(0.05, pos, 0, 0, { fpBlend: 1, effectiveTpDistance: 17 });
  }
  assert.ok(camCtrl.getFirstPersonPitchDeg() >= 60 && camCtrl.getFirstPersonPitchDeg() <= 68.1);
});

test('Structural camera safety clamp prevents wall, closed-door, and ceiling clipping', () => {
  const structures: BuildingInstance[] = [
    makePiece('wall_n', 'wall', 0, 0, -1.5, 0),
    makePiece('ceil_1', 'floor', 0, 2.6, 0),
  ];
  const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.08, 200);

  // 1. Transition ray crossing solid wall must be pulled safely in front of wall
  cam.position.set(0, 1.56, -2.6);
  clampCameraOutsideSolidStructures(cam, { x: 0, y: 0, z: 0 }, structures, 0.55);
  assert.ok(cam.position.z > -1.45, `Camera clipped behind wall z=-1.5: got z=${cam.position.z}`);

  // 2. Camera above ceiling underside must be lowered cleanly beneath ceiling
  cam.position.set(0, 2.65, 0);
  clampCameraOutsideSolidStructures(cam, { x: 0, y: 0, z: 0 }, structures, 1.0);
  assert.ok(cam.position.y <= 2.48, `Camera clipped into ceiling y=2.6: got y=${cam.position.y}`);

  // 3. 1P eye brushing against wall thickness must be pushed outside wall pad
  cam.position.set(0, 1.56, -1.42);
  clampCameraOutsideSolidStructures(cam, { x: 0, y: 0, z: -0.9 }, structures, 1.0);
  assert.ok(cam.position.z >= -1.2, `1P eye penetrated wall pad: got z=${cam.position.z}`);
});

test('Workbench 1P pose frames full bench tabletop cleanly and IK hands never penetrate tabletop or anvil', () => {
  const station: WorkbenchStationRecord = {
    id: 'wb_test',
    name: 'Bancada de Artesão',
    x: 10,
    y: 2.0,
    z: -4,
    yaw: 0.75,
    chunkX: 0,
    chunkZ: -1,
  };

  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  computeWorkbenchCameraPose(station, camPos, camLook);

  const cam = new THREE.PerspectiveCamera(WORKBENCH_FIRST_PERSON_FOV_DEG, 16 / 9, 0.08, 100);
  cam.position.copy(camPos);
  cam.lookAt(camLook);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const benchLocalToWorld = (lx: number, ly: number, lz: number) => {
    const c = Math.cos(station.yaw);
    const s = Math.sin(station.yaw);
    return new THREE.Vector3(station.x + lx * c + lz * s, station.y + ly, station.z - lx * s + lz * c);
  };

  // All key bench zones (left supply tray, 3 slots, anvil, output pedestal) must sit inside viewport NDC
  const keyTargets = [
    benchLocalToWorld(-0.61, 0.94, 0.24), // front-left tray item
    benchLocalToWorld(-0.53, 0.94, -0.05), // back tray item
    benchLocalToWorld(-0.22, 0.94, 0.11), // slot 0
    benchLocalToWorld(0.0, 0.94, 0.12), // slot 1
    benchLocalToWorld(0.22, 0.94, 0.11), // slot 2
    benchLocalToWorld(0.0, 0.98, -0.14), // forging anvil
    benchLocalToWorld(0.54, 1.02, 0.06), // output pedestal
  ];

  for (const pt of keyTargets) {
    const proj = pt.clone().project(cam);
    assert.ok(proj.z < 1 && proj.z > -1, `Point behind/beyond frustum: ${proj.z}`);
    assert.ok(Math.abs(proj.x) <= 0.88, `Bench item clipped horizontally NDC x=${proj.x}`);
    assert.ok(Math.abs(proj.y) <= 0.85, `Bench item clipped vertically NDC y=${proj.y}`);
  }

  // Verify IK hands & tool wrist stay above tabletop / anvil in hammering & manipulating states
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex);
  const session = createInitialWorkbenchSession();
  enterWorkbenchSession(session, station);
  session.phase = 'executing_operation';
  session.activeOperation = 'hammer';
  session.operationProgress = 0.25;

  const charPos = {
    x: station.x + Math.sin(station.yaw) * 0.78,
    y: station.y,
    z: station.z + Math.cos(station.yaw) * 0.78,
  };
  const charYaw = Math.atan2(-Math.sin(station.yaw), -Math.cos(station.yaw));
  rig.root.position.set(charPos.x, charPos.y, charPos.z);
  rig.root.rotation.y = charYaw;

  for (let p = 0; p <= 1; p += 0.1) {
    session.operationProgress = p;
    for (let step = 0; step < 12; step++) {
      applyWorkbenchArmIkToRig(rig, station, session, charPos, charYaw, 1.0, 0.05);
    }
    rig.root.updateMatrixWorld(true);
    const rightWrist = new THREE.Vector3(0, -0.27, 0).applyMatrix4(rig.elbowR.matrixWorld);
    const leftWrist = new THREE.Vector3(0, -0.27, 0).applyMatrix4(rig.elbowL.matrixWorld);
    assert.ok(
      rightWrist.y >= station.y + 0.905,
      `Right hand dipped below tabletop at p=${p}: y=${rightWrist.y}`,
    );
    assert.ok(
      leftWrist.y >= station.y + 0.905,
      `Left hand dipped below tabletop at p=${p}: y=${leftWrist.y}`,
    );
  }
  rig.dispose();
  tex.dispose();
});

test('CharacterRig hides head/torso/cloak/legs in workbench & interior 1P while keeping arms/tools visible', () => {
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex);
  const inv = createInitialInventory();
  const armorVis = buildCharacterArmorVisualState(inv);
  armorVis.hasHeadArmor = true;
  armorVis.hasChestArmor = true;
  armorVis.hasOffHandShield = true;
  armorVis.hasOffHandQuiver = true;
  applyArmorVisualState(rig, armorVis, false, 'iron_sword');

  // Workbench 1P
  setCharacterFirstPersonVisibility(rig, 'first_person_workbench', 1.0);
  assert.equal(rig.bodyPivot.visible, true);
  assert.equal(rig.shoulderL.visible, true);
  assert.equal(rig.elbowL.visible, true);
  assert.equal(rig.shoulderR.visible, true);
  assert.equal(rig.elbowR.visible, true);
  assert.equal(rig.headGroup.visible, false);
  assert.equal(rig.cloak.visible, false);
  assert.equal(rig.torsoMesh.visible, false);
  assert.equal(rig.chestArmorGroup.visible, false);
  assert.equal(rig.pelvisMesh.visible, false);
  assert.equal(rig.hipL.visible, false);
  assert.equal(rig.hipR.visible, false);
  assert.equal(rig.offHandShieldGroup.visible, false);
  assert.equal(rig.offHandQuiverGroup.visible, false);
  assert.ok(rig.pauldronMeshes.every((p) => p.visible === false));

  // Interior 1P
  setCharacterFirstPersonVisibility(rig, 'first_person_interior', 1.0);
  assert.equal(rig.headGroup.visible, false);
  assert.equal(rig.torsoMesh.visible, false);
  assert.equal(rig.chestArmorGroup.visible, false);
  assert.equal(rig.shoulderR.visible, true);
  assert.equal(rig.elbowR.visible, true);

  // Return to 3P restores body & armor cleanly
  setCharacterFirstPersonVisibility(rig, 'third_person', 0);
  assert.equal(rig.headGroup.visible, true);
  assert.equal(rig.cloak.visible, true);
  assert.equal(rig.torsoMesh.visible, true);
  assert.equal(rig.chestArmorGroup.visible, true);
  assert.equal(rig.pelvisMesh.visible, true);
  assert.equal(rig.hipL.visible, true);
  assert.equal(rig.hipR.visible, true);
  assert.equal(rig.offHandShieldGroup.visible, true);
  assert.equal(rig.offHandQuiverGroup.visible, true);
  assert.ok(rig.pauldronMeshes.every((p) => p.visible === true));

  rig.dispose();
  tex.dispose();
});
