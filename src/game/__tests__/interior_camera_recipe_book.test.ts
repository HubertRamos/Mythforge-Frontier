import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BUILDING_PIECES } from '../building/buildingCatalog';
import { BuildingInstance, BuildingPieceId } from '../building/buildingTypes';
import {
  createContextualCameraPriorityState,
  evaluateBuildingInteriorState,
  stepContextualCameraPriority,
} from '../building/interiorDetection';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { CRAFTING_OPERATIONS } from '../crafting/craftingOperations';
import {
  ALL_CRAFTING_STATION_TYPES,
  CraftingStationType,
  getCraftingStationDef,
} from '../crafting/craftingStations';
import {
  createInitialRecipeDiscoveryState,
  unlockRecipesTriggeredByItem,
} from '../crafting/recipeDiscovery';
import {
  buildStationRecipeBookSnapshot,
  getDefaultDiscoveredRecipeIds,
} from '../crafting/stationRecipeBook';
import {
  buildStarterWorkbenchStation,
  cancelAndExitWorkbenchSession,
  computeWorkbenchStandPose,
  createInitialWorkbenchSession,
  enterWorkbenchSession,
  jumpWorkbenchBookToPage,
  selectWorkbenchBookGuideRecipe,
  setWorkbenchRecipeBookOpen,
  stepWorkbenchSession,
  toggleWorkbenchRecipeBook,
  turnWorkbenchBookPage,
} from '../crafting/workbenchSession';
import {
  addItemToBackpack,
  countItemInInventory,
  createInitialInventory,
} from '../equipment/equipmentSystem';
import { buildCharacterRig } from '../rendering/characterModel';
import { BOOK_OPEN_LOCAL, BOOK_TABLETOP_Y } from '../rendering/physicalRecipeBook3d';
import {
  BookSurfaceHandle,
  paintBookLeftPageCanvas,
  paintBookRightPageCanvas,
} from '../rendering/recipeBookPagePainter';
import {
  applyWorkbenchArmIkToRig,
  computeWorkbenchCameraPose,
  WorkbenchRenderer,
} from '../rendering/workbenchRenderer';
import {
  ATMOSPHERE_QUALITY_PRESETS,
  createAtmosphereFrameOutput,
  evaluateAtmosphereFrame,
} from '../world/worldAtmosphere';

let _nextStructId = 1;
function makePiece(
  pieceId: BuildingPieceId,
  x: number,
  y: number,
  z: number,
  yaw = 0,
  isOpen = false,
): BuildingInstance {
  return {
    id: `struct_${_nextStructId++}`,
    pieceId,
    materialTier: BUILDING_PIECES[pieceId].materialTier,
    position: { x, y, z },
    yaw,
    isOpen,
    connections: [],
    supported: true,
    supportDepth: 0,
    stability: 1,
  };
}

function buildEnclosedRoom(
  cx: number,
  baseY: number,
  cz: number,
  doorOpen = false,
): BuildingInstance[] {
  // 4x4 room: 1 foundation + 3 solid walls + 1 doorframe + door + roof
  return [
    makePiece('foundation', cx, baseY, cz, 0),
    makePiece('wall', cx, baseY + 0.5, cz - 1.5, 0),
    makePiece('wall', cx - 1.5, baseY + 0.5, cz, Math.PI * 0.5),
    makePiece('wall', cx + 1.5, baseY + 0.5, cz, Math.PI * 0.5),
    makePiece('doorframe', cx, baseY + 0.5, cz + 1.5, 0),
    makePiece('door', cx, baseY + 0.5, cz + 1.5, 0, doorOpen),
    makePiece('roof', cx, baseY + 3.0, cz, 0),
  ];
}

test('Real structural interior detection triggers inside enclosed roofed buildings and stays 3P outside', () => {
  const room = buildEnclosedRoom(10, 0, 10, false);

  // Inside the enclosed roofed building -> true
  const insideCenter = evaluateBuildingInteriorState({ x: 10, y: 0.5, z: 10 }, room);
  assert.equal(insideCenter.insideBuilding, true);
  assert.equal(insideCenter.hasOverheadShelter, true);
  assert.ok(insideCenter.enclosedDirections >= 6);
  assert.ok(insideCenter.nearestCeilingY !== null && insideCenter.nearestCeilingY > 2.0);

  // Standing beside a single exterior wall outdoors -> false (must NOT trigger 1P!)
  const besideExteriorWall = evaluateBuildingInteriorState({ x: 10, y: 0.5, z: 6.2 }, room);
  assert.equal(besideExteriorWall.insideBuilding, false);

  // Open-air courtyard (walls around player, NO roof/ceiling) -> false
  const courtyardWalls = room.filter((p) => p.pieceId !== 'roof');
  const openCourtyard = evaluateBuildingInteriorState({ x: 10, y: 0.5, z: 10 }, courtyardWalls);
  assert.equal(openCourtyard.hasOverheadShelter, false);
  assert.equal(openCourtyard.insideBuilding, false);

  // Multi-story + stairwell opening tolerance inside enclosed building
  const twoStory = [
    ...buildEnclosedRoom(20, 0, 20, false).filter((p) => p.pieceId !== 'roof'),
    // Upper floor with adjacent stairwell ceiling nearby
    makePiece('floor', 23.0, 3.0, 20, 0),
    makePiece('wall', 23.0, 3.5, 18.5, 0),
    makePiece('wall', 24.5, 3.5, 20, Math.PI * 0.5),
    makePiece('wall', 23.0, 3.5, 21.5, 0),
    makePiece('roof', 23.0, 6.0, 20, 0),
  ];
  const stairwellCheck = evaluateBuildingInteriorState({ x: 20.6, y: 0.6, z: 20 }, twoStory);
  assert.equal(stairwellCheck.hasOverheadShelter, true);
  assert.equal(stairwellCheck.insideBuilding, true);
});

test('Contextual camera enforces strict priority: Workbench (1P) > Interior (1P) > Combat (3P) > Exploration (3P)', () => {
  const camState = createContextualCameraPriorityState();

  // 1. Outdoor exploration -> 3P
  stepContextualCameraPriority(camState, {
    workbenchActive: false,
    insideBuilding: false,
    caveConfined: false,
    inCombat: false,
    dt: 0.1,
  });
  assert.equal(camState.mode, 'outdoor_exploration_3p');
  assert.equal(camState.targetFirstPerson, false);

  // 2. Outdoor combat -> 3P combat
  stepContextualCameraPriority(camState, {
    workbenchActive: false,
    insideBuilding: false,
    caveConfined: false,
    inCombat: true,
    dt: 0.1,
  });
  assert.equal(camState.mode, 'outdoor_combat_3p');
  assert.equal(camState.targetFirstPerson, false);

  // 3. Enter building interior (even during combat!) -> smoothly settles in interior_1p
  for (let i = 0; i < 4; i++) {
    stepContextualCameraPriority(camState, {
      workbenchActive: false,
      insideBuilding: true,
      caveConfined: false,
      inCombat: true,
      dt: 0.05,
    });
  }
  assert.equal(camState.mode, 'interior_1p');
  assert.equal(camState.targetFirstPerson, true);

  // 4. Single-frame doorway dip (<0.22s exit dwell) does NOT flicker camera back to 3P
  stepContextualCameraPriority(camState, {
    workbenchActive: false,
    insideBuilding: false,
    caveConfined: false,
    inCombat: false,
    dt: 0.05,
  });
  assert.equal(camState.mode, 'interior_1p');
  assert.equal(camState.targetFirstPerson, true);

  // 5. Interact with workbench inside building -> workbench_1p takes highest priority
  stepContextualCameraPriority(camState, {
    workbenchActive: true,
    insideBuilding: true,
    caveConfined: false,
    inCombat: false,
    dt: 0.05,
  });
  assert.equal(camState.mode, 'workbench_1p');
  assert.equal(camState.targetFirstPerson, true);

  // 6. CRITICAL: Exit workbench WHILE STILL INSIDE BUILDING -> MUST REMAIN 1P (interior_1p), never flashing 3P!
  stepContextualCameraPriority(camState, {
    workbenchActive: false,
    insideBuilding: true,
    caveConfined: false,
    inCombat: false,
    dt: 0.05,
  });
  assert.equal(camState.mode, 'interior_1p');
  assert.equal(camState.targetFirstPerson, true);

  // 7. Step outside building beyond exit dwell -> smoothly returns to outdoor 3P
  for (let i = 0; i < 6; i++) {
    stepContextualCameraPriority(camState, {
      workbenchActive: false,
      insideBuilding: false,
      caveConfined: false,
      inCombat: false,
      dt: 0.06,
    });
  }
  assert.equal(camState.mode, 'outdoor_exploration_3p');
  assert.equal(camState.targetFirstPerson, false);
});

test('Station-specific Recipe Book is isolated per station, data-driven, strictly read-only, and unlocks via item discovery', () => {
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  for (let i = 0; i < inv.backpackSlots.length; i++) inv.backpackSlots[i] = null;
  addItemToBackpack(inv, 'wood_timber', 2);
  addItemToBackpack(inv, 'iron_ingot', 1);

  const woodBefore = countItemInInventory(inv, 'wood_timber');
  const ironBefore = countItemInInventory(inv, 'iron_ingot');
  const axesBefore = countItemInInventory(inv, 'woodcutter_axe');

  // All 7 station definitions exist with distinct physical book themes
  const stations: CraftingStationType[] = [...ALL_CRAFTING_STATION_TYPES];
  const emblems = new Set(stations.map((st) => getCraftingStationDef(st).bookTheme.emblemKind));
  assert.equal(emblems.size, 7);

  // Each station's 3D book contains strictly its own specialized recipes
  const workbenchBook = buildStationRecipeBookSnapshot('workbench_3x3', inv, false);
  const campfireBook = buildStationRecipeBookSnapshot('campfire', inv, false);
  const forgeBook = buildStationRecipeBookSnapshot('forge_hearth', inv, false);
  const loomBook = buildStationRecipeBookSnapshot('tailoring_loom', inv, false);
  const engBook = buildStationRecipeBookSnapshot('engineering_bench', inv, false);

  assert.equal(workbenchBook.station.type, 'workbench_3x3');
  assert.equal(workbenchBook.totalRecipes, 13);
  assert.equal(campfireBook.station.type, 'campfire');
  assert.equal(campfireBook.totalRecipes, 3);
  assert.equal(forgeBook.station.type, 'forge_hearth');
  assert.equal(forgeBook.totalRecipes, 7);
  assert.equal(engBook.station.type, 'engineering_bench');
  assert.equal(engBook.totalRecipes, 4);
  assert.equal(
    forgeBook.entries.some((e) => e.recipeId === 'craft_woodcutter_axe'),
    false,
    'Forge book must remain isolated from workbench recipes',
  );
  assert.equal(
    workbenchBook.entries.some((e) => e.recipeId === 'craft_iron_ingot'),
    false,
    'Workbench book must remain isolated from forge smelting recipes',
  );

  // Starter discovered subset leaves advanced engineering recipes gated until trigger material collected
  const discovery = createInitialRecipeDiscoveryState('initial');
  const lockedEngSnapshot = buildStationRecipeBookSnapshot(
    'engineering_bench',
    inv,
    false,
    discovery.discoveredIds,
  );
  const lockedPickaxe = lockedEngSnapshot.entries.find(
    (e) => e.recipeId === 'craft_runesteel_pickaxe',
  );
  assert.ok(lockedPickaxe);
  assert.equal(lockedPickaxe.discovered, false);
  assert.equal(lockedPickaxe.outputName, 'Receita Não Descoberta');
  assert.equal(lockedPickaxe.outputSilhouetteItemId, 'runesteel_pickaxe');
  assert.equal(lockedPickaxe.ingredients.length, 0);
  assert.ok(lockedPickaxe.pattern3x3.every((c) => c.itemId === null));

  // Collecting arcane_shard unlocks runesteel_pickaxe on engineering_bench
  const newlyUnlocked = unlockRecipesTriggeredByItem(discovery, 'arcane_shard');
  assert.ok(newlyUnlocked.includes('craft_runesteel_pickaxe'));
  const unlockedEngSnapshot = buildStationRecipeBookSnapshot(
    'engineering_bench',
    inv,
    false,
    discovery.discoveredIds,
  );
  const unlockedPickaxe = unlockedEngSnapshot.entries.find(
    (e) => e.recipeId === 'craft_runesteel_pickaxe',
  );
  assert.equal(unlockedPickaxe?.discovered, true);
  assert.ok((unlockedPickaxe?.ingredients.length ?? 0) > 0);

  // Live ingredient availability & missing count check on craft_woodcutter_axe (2 iron_ingot, 2 wood_timber)
  const axeEntry = workbenchBook.entries.find((e) => e.recipeId === 'craft_woodcutter_axe');
  assert.ok(axeEntry);
  assert.equal(axeEntry.discovered, true);
  assert.equal(axeEntry.allMaterialsAvailable, false);
  assert.equal(axeEntry.pattern3x3.length, 9);
  assert.ok(axeEntry.craftingSteps.length >= 2);
  assert.ok(axeEntry.requiredToolLabel.length > 0);

  const woodIng = axeEntry.ingredients.find((i) => i.itemId === 'wood_timber');
  const ironIng = axeEntry.ingredients.find((i) => i.itemId === 'iron_ingot');
  assert.equal(woodIng?.available, 2);
  assert.equal(woodIng?.missing, 0);
  assert.equal(woodIng?.satisfied, true);
  assert.equal(ironIng?.required, 2);
  assert.equal(ironIng?.available, 1);
  assert.equal(ironIng?.missing, 1);
  assert.equal(ironIng?.satisfied, false);

  // Sew operation ('Costurar') lives on tailoring_loom for leather gloves
  assert.equal(CRAFTING_OPERATIONS.sew.label, 'Costurar');
  const glovesEntry = loomBook.entries.find((e) => e.recipeId === 'craft_leather_gloves');
  assert.equal(glovesEntry?.operationVerb, 'sew');
  assert.equal(glovesEntry?.operationLabel, 'Costurar');

  // Undiscovered recipe gating hides pattern and ingredients on workbench_3x3
  const discoveredWbSubset = new Set(getDefaultDiscoveredRecipeIds('workbench_3x3'));
  discoveredWbSubset.delete('craft_runesteel_sword');
  const gatedWbBook = buildStationRecipeBookSnapshot(
    'workbench_3x3',
    inv,
    false,
    discoveredWbSubset,
  );
  const hiddenEntry = gatedWbBook.entries.find((e) => e.recipeId === 'craft_runesteel_sword');
  assert.ok(hiddenEntry);
  assert.equal(hiddenEntry.discovered, false);
  assert.equal(hiddenEntry.ingredients.length, 0);
  assert.ok(hiddenEntry.pattern3x3.every((c) => c.itemId === null));

  // Verify read-only invariant: inventory was NEVER modified or auto-crafted
  assert.equal(countItemInInventory(inv, 'wood_timber'), woodBefore);
  assert.equal(countItemInInventory(inv, 'iron_ingot'), ironBefore);
  assert.equal(countItemInInventory(inv, 'woodcutter_axe'), axesBefore);
});

test('Physical 3D Book animates open/close & page turns, swaps raycast targets when open, pins informational guide without auto-craft, and aligns 2-hand IK', () => {
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  const station = buildStarterWorkbenchStation(5, -4, () => 2);
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  computeWorkbenchCameraPose(station, camPos, camLook, 0);

  // Camera sits near human eye height (~1.58m above ground) looking down onto 0.905m tabletop
  assert.ok(camPos.y > station.y + 1.4 && camPos.y < station.y + 1.8);
  assert.ok(camLook.y > station.y + 0.85 && camLook.y < station.y + 1.0);

  // Verify 3D workbench renderer replaces supply tray with physical 3D Recipe Book hitbox
  const scene = new THREE.Scene();
  const renderer = new WorkbenchRenderer(scene);
  const targetsMeta = renderer.getInteractiveTargetsMeta();
  assert.equal(
    targetsMeta.some((t) => (t.kind as string) === 'supply'),
    false,
    'Bench tray supply hitboxes must be completely removed',
  );
  assert.equal(
    targetsMeta.filter((t) => t.kind === 'recipe_book').length,
    1,
    'Physical 3D Recipe Book hitbox must exist on tabletop',
  );
  assert.equal(targetsMeta.filter((t) => t.kind === 'slot').length, 9);

  // Verify raycast hits the closed physical 3D Recipe Book on left bench surface
  const session = createInitialWorkbenchSession();
  enterWorkbenchSession(session, station);
  const bookSnapshot = buildStationRecipeBookSnapshot('workbench_3x3', inv, false);
  renderer.sync(station, session, true, null, 0.5, bookSnapshot);
  const bookWorldPos = renderer.getRecipeBookWorldPos(station);
  const raycaster = new THREE.Raycaster();
  const rayDir = bookWorldPos.clone().sub(camPos).normalize();
  raycaster.set(camPos, rayDir);
  const bookHit = renderer.raycastTarget(raycaster);
  assert.equal(bookHit?.kind, 'recipe_book');

  // Opening the book triggers open_book hand motion and animates openBlend cleanly to 1
  toggleWorkbenchRecipeBook(session);
  assert.equal(session.recipeBookOpen, true);
  assert.equal(session.book.open, true);
  assert.equal(session.handMotion.mode, 'open_book');

  for (let i = 0; i < 12; i++) {
    stepWorkbenchSession(session, 0.04, inv, WORLD_EXPLORATION_CONFIG);
  }
  assert.equal(session.book.openBlend, 1);

  // Camera subtly adjusts framing when bookOpenBlend = 1
  const openCamPos = new THREE.Vector3();
  const openCamLook = new THREE.Vector3();
  computeWorkbenchCameraPose(station, openCamPos, openCamLook, session.book.openBlend);
  assert.ok(openCamLook.y > camLook.y + 0.05);

  // Turning page forward swaps page index cleanly halfway through curved flip and resets turnDirection at completion
  assert.equal(session.book.currentPageIndex, 0);
  const turned = turnWorkbenchBookPage(session, 1, bookSnapshot.entries.length);
  assert.equal(turned, true);
  assert.equal(session.book.turnDirection, 1);
  assert.equal(session.handMotion.mode, 'turn_page_next');
  for (let i = 0; i < 8; i++) {
    stepWorkbenchSession(session, 0.05, inv, WORLD_EXPLORATION_CONFIG);
  }
  assert.equal(session.book.currentPageIndex, 1);
  assert.equal(session.book.turnDirection, 0);

  // Turning back returns to page 0
  assert.equal(turnWorkbenchBookPage(session, -1, bookSnapshot.entries.length), true);
  assert.equal(session.handMotion.mode, 'turn_page_prev');
  for (let i = 0; i < 8; i++) {
    stepWorkbenchSession(session, 0.05, inv, WORLD_EXPLORATION_CONFIG);
  }
  assert.equal(session.book.currentPageIndex, 0);

  // Jumping via category bookmark tab
  const firstCat = bookSnapshot.entries[0]?.categoryLabel;
  const secondCatIdx = bookSnapshot.entries.findIndex((e) => e.categoryLabel !== firstCat);
  assert.ok(secondCatIdx > 0);
  assert.equal(jumpWorkbenchBookToPage(session, secondCatIdx, bookSnapshot.entries.length), true);
  for (let i = 0; i < 8; i++) {
    stepWorkbenchSession(session, 0.05, inv, WORLD_EXPLORATION_CONFIG);
  }
  assert.equal(session.book.currentPageIndex, secondCatIdx);

  // Pinning a guide requires discovered recipe and never auto-crafts or mutates inventory
  const woodBefore = countItemInInventory(inv, 'wood_timber');
  assert.equal(
    selectWorkbenchBookGuideRecipe(session, 'craft_runesteel_pickaxe', 'Picareta Rúnica', false),
    false,
  );
  assert.equal(session.book.selectedGuideRecipeId, null);
  assert.equal(
    selectWorkbenchBookGuideRecipe(session, 'craft_woodcutter_axe', 'Machado de Lenhador', true),
    true,
  );
  assert.equal(session.book.selectedGuideRecipeId, 'craft_woodcutter_axe');
  assert.equal(session.handMotion.mode, 'select_book_recipe');
  assert.equal(countItemInInventory(inv, 'wood_timber'), woodBefore);

  // When open, raycast against open spread hits open-book sub-targets (prev/next/select/close)
  renderer.sync(station, session, true, null, 1.2, bookSnapshot);
  const openRay = openCamLook.clone().sub(openCamPos).normalize();
  raycaster.set(openCamPos, openRay);
  const openHit = renderer.raycastTarget(raycaster);
  assert.ok(
    openHit &&
      (openHit.kind === 'book_select_recipe' ||
        openHit.kind === 'book_next_page' ||
        openHit.kind === 'book_prev_page' ||
        openHit.kind === 'book_close'),
    `Expected open book raycast hit, got ${openHit?.kind ?? 'none'}`,
  );

  // Verify Hero Rig two-handed reading, page turning, and tool poses stay above tabletop without arm crossing
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex);
  const stand = computeWorkbenchStandPose(station);
  rig.root.position.set(stand.x, stand.y, stand.z);
  rig.root.rotation.y = stand.yaw;

  // Reading / page-turn IK pose check
  session.phase = 'manipulating';
  session.grabbedItemId = null;
  session.handMotion = {
    mode: 'turn_page_next',
    targetSlotIndex: -1,
    targetItemId: null,
    timer: 0.14,
    duration: 0.28,
  };
  for (let frame = 0; frame < 40; frame++) {
    applyWorkbenchArmIkToRig(rig, station, session, stand, stand.yaw, 1.0 + frame * 0.016, 0.016);
  }
  rig.root.updateMatrixWorld(true);
  const supportLeftPos = rig.elbowR.localToWorld(new THREE.Vector3(0, -0.27, 0.035));
  const turnRightPos = rig.elbowL.localToWorld(new THREE.Vector3(0, -0.27, 0.035));
  assert.ok(
    supportLeftPos.y >= station.y + 0.91 && supportLeftPos.y <= station.y + 1.18,
    `Book support left hand height invalid: ${supportLeftPos.y - station.y}`,
  );
  assert.ok(
    turnRightPos.y >= station.y + 0.91 && turnRightPos.y <= station.y + 1.24,
    `Page turning right hand height invalid: ${turnRightPos.y - station.y}`,
  );

  // Settled open-book reading stance: closer camera distance, pages facing camera directly,
  // zero tabletop clipping, and reading hands stay outside printed page bounds in viewport projection
  session.handMotion.mode = 'rest';
  for (let frame = 0; frame < 45; frame++) {
    applyWorkbenchArmIkToRig(rig, station, session, stand, stand.yaw, 1.4 + frame * 0.016, 0.016);
  }
  renderer.sync(station, session, true, rig, 1.6, bookSnapshot);
  scene.updateMatrixWorld(true);
  rig.root.updateMatrixWorld(true);

  const bookGroup = renderer.getStationWorldMesh().getObjectByName('WorkbenchPhysicalRecipeBook');
  assert.ok(bookGroup, 'WorkbenchPhysicalRecipeBook group must exist in station mesh');
  const bookBox = new THREE.Box3().setFromObject(bookGroup);
  const bookCenter = bookBox.getCenter(new THREE.Vector3());
  assert.ok(
    bookBox.min.y >= station.y + BOOK_TABLETOP_Y + 0.06,
    `Open book must stay cleanly above tabletop: minY=${bookBox.min.y - station.y}`,
  );
  const camToBookDist = openCamPos.distanceTo(bookCenter);
  assert.ok(
    camToBookDist <= 0.36,
    `Open book should be framed very close for comfortable reading (<=0.36m), got ${camToBookDist.toFixed(3)}m`,
  );

  const bookUpWorld = new THREE.Vector3(0, 1, 0)
    .applyQuaternion(bookGroup.getWorldQuaternion(new THREE.Quaternion()))
    .normalize();
  const bookToCam = openCamPos.clone().sub(bookCenter).normalize();
  const facingDot = bookUpWorld.dot(bookToCam);
  assert.ok(
    facingDot >= 0.995,
    `Open book pages should face player camera directly (dot>=0.995), got ${facingDot.toFixed(4)}`,
  );

  const openCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.06, 100);
  openCam.position.copy(openCamPos);
  openCam.lookAt(openCamLook);
  openCam.updateMatrixWorld(true);
  const bookQuat = bookGroup.getWorldQuaternion(new THREE.Quaternion());
  const bookWorldOrigin = bookGroup.getWorldPosition(new THREE.Vector3());
  const pageCornersNdc = [
    new THREE.Vector3(-0.217, 0.0225, -0.1375),
    new THREE.Vector3(-0.217, 0.0225, 0.1375),
    new THREE.Vector3(0.217, 0.0225, -0.1375),
    new THREE.Vector3(0.217, 0.0225, 0.1375),
  ].map((p) => p.applyQuaternion(bookQuat).add(bookWorldOrigin).project(openCam));
  const pageMinX = Math.min(...pageCornersNdc.map((n) => n.x));
  const pageMaxX = Math.max(...pageCornersNdc.map((n) => n.x));
  const pageMinY = Math.min(...pageCornersNdc.map((n) => n.y));
  const pageMaxY = Math.max(...pageCornersNdc.map((n) => n.y));
  const pageHeightFrac = (pageMaxY - pageMinY) * 0.5;
  assert.ok(
    pageHeightFrac >= 0.70,
    `Open book pages should occupy >=70% of viewport height, got ${(pageHeightFrac * 100).toFixed(1)}%`,
  );
  assert.ok(
    pageMinY >= -0.68,
    `Bottom of open pages must stay above bottom HUD strip, got NDC y=${pageMinY.toFixed(3)}`,
  );

  const readLeftHand = rig.elbowR.localToWorld(new THREE.Vector3(0, -0.27, 0));
  const readRightHand = rig.elbowL.localToWorld(new THREE.Vector3(0, -0.27, 0));
  assert.ok(
    readLeftHand.y >= station.y + BOOK_TABLETOP_Y + 0.05 &&
      readRightHand.y >= station.y + BOOK_TABLETOP_Y + 0.05,
    `Reading hands must remain above tabletop around BOOK_OPEN_LOCAL (${BOOK_OPEN_LOCAL.y})`,
  );
  const handRadius = 0.068;
  const handOverlapsSpread = (handWorld: THREE.Vector3) => {
    for (let theta = 0; theta < 12; theta++) {
      for (let phi = 0; phi <= 6; phi++) {
        const t = (theta / 12) * Math.PI * 2;
        const p = (phi / 6) * Math.PI;
        const offset = new THREE.Vector3(
          handRadius * Math.sin(p) * Math.cos(t),
          handRadius * Math.cos(p),
          handRadius * Math.sin(p) * Math.sin(t),
        );
        const n = handWorld.clone().add(offset).project(openCam);
        if (n.x >= pageMinX && n.x <= pageMaxX && n.y >= pageMinY && n.y <= pageMaxY) {
          return true;
        }
      }
    }
    return false;
  };
  assert.equal(handOverlapsSpread(readLeftHand), false, 'Left reading hand must not cover open pages');
  assert.equal(handOverlapsSpread(readRightHand), false, 'Right reading hand must not cover open pages');

  // Closing book cleanly restores cover closed (openBlend -> 0) and exit resets state
  setWorkbenchRecipeBookOpen(session, false);
  assert.equal(session.book.open, false);
  assert.equal(session.handMotion.mode, 'close_book');
  for (let i = 0; i < 12; i++) {
    stepWorkbenchSession(session, 0.04, inv, WORLD_EXPLORATION_CONFIG);
  }
  assert.equal(session.book.openBlend, 0);

  // Held-object carry & tool poses remain compactly framed
  session.grabbedItemId = 'wood_timber';
  for (let frame = 0; frame < 45; frame++) {
    applyWorkbenchArmIkToRig(rig, station, session, stand, stand.yaw, 2.0 + frame * 0.016, 0.016);
  }
  rig.root.updateMatrixWorld(true);
  const carryRightPos = rig.elbowL.localToWorld(new THREE.Vector3(0, -0.27, 0.035));
  assert.ok(
    carryRightPos.y >= station.y + 0.92 && carryRightPos.y <= station.y + 1.05,
    `Carry hand should sit comfortably low above tabletop: ${carryRightPos.y - station.y}`,
  );

  session.grabbedItemId = null;
  session.phase = 'executing_operation';
  session.activeOperation = 'sew';
  session.operationProgress = 0.45;
  session.handMotion.mode = 'operate_tool';
  for (let frame = 0; frame < 45; frame++) {
    applyWorkbenchArmIkToRig(rig, station, session, stand, stand.yaw, 2.5 + frame * 0.016, 0.016);
  }
  rig.root.updateMatrixWorld(true);
  const rightHandPos = rig.elbowL.localToWorld(new THREE.Vector3(0, -0.27, 0.035));
  const leftHandPos = rig.elbowR.localToWorld(new THREE.Vector3(0, -0.27, 0.035));
  assert.ok(
    rightHandPos.y >= station.y + 0.90 && rightHandPos.y <= station.y + 1.12,
    `Right hand out of compact tool height: ${rightHandPos.y - station.y}`,
  );
  assert.ok(
    leftHandPos.y >= station.y + 0.90 && leftHandPos.y <= station.y + 1.12,
    `Left hand out of compact tool height: ${leftHandPos.y - station.y}`,
  );

  cancelAndExitWorkbenchSession(session, true, inv, false);
  assert.equal(session.active, false);
  assert.equal(session.book.open, false);
  assert.equal(session.book.selectedGuideRecipeId, null);
  renderer.dispose();
});

test('Normal World building piece tier maps to gatherable material stocks without affecting infinite modes', () => {
  assert.equal(WORLD_EXPLORATION_CONFIG.consumeBuildingMaterials, true);
  assert.equal(WORLD_EXPLORATION_CONFIG.infiniteBuildingResources, false);
  assert.equal(BUILDING_PIECES.foundation.materialTier, 'wood');
  assert.equal(BUILDING_PIECES.foundation_stone.materialTier, 'stone');
});

test('Workbench and Recipe Book materials expose controlled roughness/envMapIntensity and scoped workbench lighting preserves global atmosphere', () => {
  const scene = new THREE.Scene();
  const renderer = new WorkbenchRenderer(scene);
  const mats = renderer.getMaterials();
  assert.ok(mats.length >= 15, 'Expected workbench and 3D book MeshStandardMaterials to be exposed');
  for (const m of mats) {
    assert.ok(m instanceof THREE.MeshStandardMaterial);
    assert.ok(m.envMapIntensity <= 0.55, `Material ${m.uuid} envMapIntensity too high: ${m.envMapIntensity}`);
    if (m.map) {
      assert.ok(m.roughness >= 0.85, `Textured book surface roughness should be matte >= 0.85, got ${m.roughness}`);
    }
  }

  // Every one of the 7 crafting stations must have a distinct 3D structural silhouette & full 9 interactive slots
  const signatures = new Set<string>();
  const stationHeights = new Map<CraftingStationType, number>();
  const invCheck = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  const sessCheck = createInitialWorkbenchSession();

  for (const stType of ALL_CRAFTING_STATION_TYPES) {
    const structGroup = renderer.getStationStructureGroup(stType);
    assert.ok(structGroup, `Missing 3D structure group for ${stType}`);
    let meshCount = 0;
    structGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshCount++;
    });
    assert.ok(meshCount >= 12, `Station ${stType} should have rich structural geometry (>=12 meshes), got ${meshCount}`);
    const box = new THREE.Box3().setFromObject(structGroup);
    const size = box.getSize(new THREE.Vector3());
    stationHeights.set(stType, size.y);
    signatures.add(`${meshCount}:${size.x.toFixed(2)}x${size.y.toFixed(2)}x${size.z.toFixed(2)}`);

    const stRecord = buildStarterWorkbenchStation(0, 0, () => 0);
    stRecord.id = `check_${stType}`;
    stRecord.stationType = stType;
    enterWorkbenchSession(sessCheck, stRecord);
    const bookSnap = buildStationRecipeBookSnapshot(stType, invCheck, false);
    renderer.sync(stRecord, sessCheck, true, null, 1.0, bookSnap, [stRecord]);
    assert.equal(
      renderer.getInteractiveTargetsMeta().filter((t) => t.kind === 'slot').length,
      9,
      `${stType} must expose all 9 interactive 3x3 slots`,
    );
  }
  assert.equal(signatures.size, 7, 'All 7 crafting stations must have structurally distinct 3D silhouettes');
  assert.ok(
    (stationHeights.get('forge_hearth') ?? 0) > (stationHeights.get('workbench_3x3') ?? 0) + 0.35,
    'Forge chimney must tower noticeably taller than standard workbench',
  );
  assert.ok(
    (stationHeights.get('tailoring_loom') ?? 0) > (stationHeights.get('carpentry_bench') ?? 0) + 0.25,
    'Tailoring loom frame must rise noticeably taller than carpentry bench',
  );

  renderer.dispose();

  const neutralCelestial = { eclipseStrength: 0, tintHex: 0x000000, tintStrength: 0 };
  const baseInput = {
    elapsed: 10,
    timeOfDay: 0.5,
    camX: 0,
    camY: 20,
    camZ: 0,
    focusX: 0,
    focusY: 18,
    focusZ: 0,
    altitudeAboveTerrain: 2,
    terrainElevation: 18,
    ecosystem: 'woodland' as const,
    moisture: 0.5,
    temperature: 0.5,
    waterProximity: 0,
    underwater: false,
    submersionDepth: 0,
    waterSample: null,
    confinementScore: 0,
    fpBlend: 1,
    isRangedAim: false,
    isCharacterMode: true,
    effectiveVegetationRadius: 500,
    effectiveChunkRadius: 120,
  };

  const outdoorDay = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame({ ...baseInput, workbenchBlend: 0 }, ATMOSPHERE_QUALITY_PRESETS.high, neutralCelestial, outdoorDay);
  assert.equal(outdoorDay.workbenchBlend, 0);

  const wbDay = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame({ ...baseInput, workbenchBlend: 1 }, ATMOSPHERE_QUALITY_PRESETS.high, neutralCelestial, wbDay);
  assert.equal(wbDay.workbenchBlend, 1);
  assert.ok(wbDay.sunIntensity < outdoorDay.sunIntensity * 0.65);
  assert.ok(wbDay.environmentIntensity < outdoorDay.environmentIntensity * 0.6);
  assert.ok(wbDay.exposure < outdoorDay.exposure);
  assert.ok(wbDay.hemiIntensity >= 0.38, 'Hands & tools fill light must remain clearly readable');

  const wbNight = createAtmosphereFrameOutput();
  evaluateAtmosphereFrame({ ...baseInput, timeOfDay: 0.0, workbenchBlend: 1 }, ATMOSPHERE_QUALITY_PRESETS.high, neutralCelestial, wbNight);
  assert.ok(wbNight.moonIntensity > 0.3);
  assert.ok(wbNight.hemiIntensity >= 0.38);
});

test('Recipe book page painter renders dense recipes at 1536x2048 portrait resolution with large crisp typography and zero text truncation', () => {
  const drawCalls: Array<{ text: string; font: string; sizePx: number }> = [];
  const createRecordingSurface = (): BookSurfaceHandle => {
    const tex = new THREE.Texture();
    const grad = { addColorStop: () => undefined };
    const ctxState: Record<string, unknown> = {
      font: '700 32px sans-serif',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'middle',
      lineJoin: 'round',
      lineCap: 'round',
      createLinearGradient: () => grad,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      beginPath: () => undefined,
      closePath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      bezierCurveTo: () => undefined,
      arc: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      translate: () => undefined,
      rotate: () => undefined,
      setLineDash: () => undefined,
      measureText: (txt: string) => {
        const fontStr = String(ctxState.font ?? '32px');
        const m = /(\d+)px/.exec(fontStr);
        const px = m ? Number(m[1]) : 32;
        return { width: txt.length * px * 0.54 };
      },
      fillText: (txt: string) => {
        const fontStr = String(ctxState.font ?? '');
        const m = /(\d+)px/.exec(fontStr);
        drawCalls.push({
          text: txt,
          font: fontStr,
          sizePx: m ? Number(m[1]) : 0,
        });
      },
    };
    return {
      texture: tex,
      canvas: null,
      ctx: ctxState as unknown as CanvasRenderingContext2D,
      width: 1536,
      height: 2048,
      size: 2048,
      lastRenderKey: '',
      dispose: () => tex.dispose(),
    };
  };

  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  addItemToBackpack(inv, 'arcane_shard', 2);
  addItemToBackpack(inv, 'raw_iron', 4);
  addItemToBackpack(inv, 'wood_timber', 4);
  const discovery = createInitialRecipeDiscoveryState('initial');
  unlockRecipesTriggeredByItem(discovery, 'arcane_shard');
  const snapshot = buildStationRecipeBookSnapshot(
    'engineering_bench',
    inv,
    false,
    discovery.discoveredIds,
  );
  const denseEntry = snapshot.entries.find((e) => e.recipeId === 'craft_runesteel_pickaxe');
  assert.ok(denseEntry && denseEntry.discovered);
  assert.ok(denseEntry.ingredients.length >= 3);
  assert.equal(denseEntry.craftingSteps.length, 3);

  const leftSurface = createRecordingSurface();
  const rightSurface = createRecordingSurface();
  paintBookLeftPageCanvas(
    leftSurface,
    snapshot.station,
    denseEntry,
    3,
    snapshot.totalRecipes,
    true,
    false,
  );
  paintBookRightPageCanvas(
    rightSurface,
    snapshot.station,
    denseEntry,
    3,
    snapshot.totalRecipes,
  );

  assert.ok(drawCalls.length >= 16, 'Expected all page titles, materials, grid labels, and steps to render');
  for (const call of drawCalls) {
    assert.ok(
      call.sizePx >= 32,
      `Every text on 1536x2048 pages must be >=32px for crisp legibility, found ${call.sizePx}px for "${call.text}"`,
    );
    assert.equal(
      call.text.includes('…'),
      false,
      `Essential recipe text must not truncate with ellipsis: "${call.text}"`,
    );
  }
  const titleCall = drawCalls.find((c) => c.text.includes(denseEntry.outputName));
  assert.ok(titleCall && titleCall.sizePx >= 52, `Recipe title should be large (>=52px), got ${titleCall?.sizePx}`);

  leftSurface.dispose();
  rightSurface.dispose();
});
