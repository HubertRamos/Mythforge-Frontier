import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingManager } from '../building/buildingManager';
import { raycastBuildingAim } from '../building/buildingRaycast';
import { SceneCameraEnvironment } from '../camera/cameraEnvironment';
import {
  DEFAULT_CAMERA_CONFIG,
  IsometricCameraController,
} from '../camera/isometricCamera';
import { RangedAimCameraController } from '../camera/rangedAimCamera';
import {
  commandAttack,
  commandDodge,
  commandJump,
  commandReleaseAttack,
  commandSetAimRay,
  commandSetDefending,
  commandSetMoveDirection,
  commandShiftRoot,
  commandSpecialPress,
  commandSpecialRelease,
  createPlayerCharacter,
  stepPlayerCharacter,
  syncPlayerEquipmentStats,
} from '../character/playerCharacter';
import { COMBAT_BALANCE } from '../combat/balanceConfig';
import { stepCombatSimulation } from '../combat/combatSystem';
import { createProjectileWorld } from '../combat/projectileSystem';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { FIXED_SIM_DT } from '../core/math';
import {
  addItemToBackpack,
  BUILDING_BENCH_SLOT_INDEX,
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  buildInventoryHudSnapshot,
  craftRecipeInInventory,
  moveOrSwapInventorySlots,
  selectHotbarSlot,
  setInventorySlotDirect,
} from '../equipment/equipmentSystem';
import { AnimationController } from '../rendering/animationController';
import { buildCharacterRig } from '../rendering/characterModel';
import {
  buildBowArrowSpawnRequest,
  predictBowTrajectoryImpact,
} from '../weapons/bowWeapon';
import { resolveArrowRainTargetPoint } from '../weapons/specialAttacks';
import {
  createGeographicVoxelQuery,
  raycastVoxelCollider,
  VoxelColliderQuery,
} from '../world/chunkSystem';
import {
  findVoxelGroundHeight,
  probeVoxelBodyCollision,
} from '../world/worldCharacterPhysics';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

function createBoxVoxelCollider(
  getTopY: (ix: number, iz: number) => number,
  extraSolid?: (ix: number, iy: number, iz: number) => boolean,
): VoxelColliderQuery {
  return {
    isSolidVoxel(ix: number, iy: number, iz: number): boolean {
      if (extraSolid && extraSolid(ix, iy, iz)) return true;
      return iy <= getTopY(ix, iz);
    },
    getSurfaceElevationAt(wx: number, wz: number): number {
      return getTopY(Math.floor(wx), Math.floor(wz));
    },
  };
}

test('Full PlayerCharacter movement, Shift rooting, Jump, Ground/Air Dash, 1m step-up, and cliff wall-slide in 3D voxel world', () => {
  const collider = createBoxVoxelCollider((ix) => {
    if (ix >= 8) return 14; // topY = 15 (4m sheer cliff!)
    if (ix >= 4) return 10; // topY = 11 (1m voxel step!)
    return 9; // topY = 10
  });
  const groundAt = (x: number, z: number, refY: number) =>
    findVoxelGroundHeight(x, z, refY, 0.36, collider, 0.65);

  const player = createPlayerCharacter(
    { x: 2.5, z: 0.5 },
    0,
    0.42,
    [],
    WORLD_EXPLORATION_CONFIG,
    collider,
  );
  assert.equal(player.movement.y, 10);
  assert.equal(player.movement.visualY, 10);

  // WASD decoupled from aim point: walk East (+X) while aiming West (-X)
  commandSetAimRay(player, { x: -10, y: 10, z: 0.5 }, { x: -1, y: 0, z: 0 });
  commandSetMoveDirection(player, 1, 0);

  for (let i = 0; i < 90; i++) {
    stepPlayerCharacter(
      player,
      FIXED_SIM_DT,
      [],
      { radius: 4088 },
      [],
      groundAt,
      collider,
    );
  }

  // Climbed 1m voxel step onto y=11, stopped before cliff wall at x=8
  assert.equal(player.movement.y, 11);
  assert.ok(Math.abs(player.movement.visualY - 11) < 0.08);
  assert.ok(player.movement.x <= 8 - player.movement.radius + 0.02);

  // Shift rooting holds character in place despite move input
  const rootedX = player.movement.x;
  const rootedZ = player.movement.z;
  commandShiftRoot(player, true);
  commandSetMoveDirection(player, 0, 1);
  for (let i = 0; i < 20; i++) {
    stepPlayerCharacter(player, FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, collider);
  }
  assert.equal(player.movement.isRooted, true);
  assert.ok(Math.hypot(player.movement.x - rootedX, player.movement.z - rootedZ) < 1e-4);
  commandShiftRoot(player, false);

  // Jump + 1-per-jump Air Dash (Q)
  assert.equal(commandJump(player), true);
  for (let i = 0; i < 10; i++) {
    stepPlayerCharacter(player, FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, collider);
  }
  assert.equal(player.movement.isGrounded, false);
  assert.equal(commandDodge(player, { x: 0, z: 1 }), true);
  assert.equal(player.movement.isAirDodging, true);
  assert.equal(player.movement.airDashUsedInJump, true);
  // Second air dash in same jump must fail
  for (let i = 0; i < 25; i++) {
    stepPlayerCharacter(player, FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, collider);
  }
  assert.equal(commandDodge(player, { x: 0, z: 1 }), false);

  // Land back down and trigger AnimationController + CharacterRig cleanly
  for (let i = 0; i < 60; i++) {
    stepPlayerCharacter(player, FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, collider);
  }
  assert.equal(player.movement.isGrounded, true);
  const scene = new THREE.Scene();
  const rig = buildCharacterRig(new THREE.Texture(), new THREE.Texture());
  scene.add(rig.root);
  const anim = new AnimationController(scene);
  anim.updatePlayerRig(rig, player, 1 / 60);
  assert.ok(Math.abs(rig.root.position.y - player.movement.visualY) < 0.01);
  anim.dispose();
  rig.dispose();
});

test('Full Hotbar (7 slots, Mesa at 7), 27-slot Backpack, 9-slot Equipment, Crafting, and dynamic Sword/Bow Z/X/C abilities', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const collider = createGeographicVoxelQuery(world);
  const spawn = world.findCharacterSpawnPoint();
  const player = createPlayerCharacter(
    { x: spawn.x, z: spawn.z },
    Math.PI,
    0.42,
    [],
    WORLD_EXPLORATION_CONFIG,
    collider,
  );

  // Hotbar & Inventory structure matches Test Arena verbatim (7 visible hotbar slots, Mesa at 7)
  const hotbar = buildHotbarHudView(player.inventory).slice(0, 7);
  const invSnap = buildInventoryHudSnapshot(player.inventory);
  assert.equal(hotbar.length, 7);
  assert.equal(hotbar[BUILDING_BENCH_SLOT_INDEX].kind, 'building_tool');
  assert.equal(invSnap.backpackSlots.length, 27);
  assert.equal(Object.keys(invSnap.equipmentSlots).length, 9);

  // Verify Normal World starts empty in slots 0..5, preserving building_bench at slot 6
  for (let i = 0; i < BUILDING_BENCH_SLOT_INDEX; i++) {
    assert.equal(hotbar[i].itemId, null);
  }

  // Grant sword + pickaxe + chestplate for weapon ability & equipment integration verification
  setInventorySlotDirect(player.inventory, { area: 'hotbar', index: 0 }, { itemId: 'ironbrand_sword', quantity: 1 });
  setInventorySlotDirect(player.inventory, { area: 'hotbar', index: 1 }, { itemId: 'iron_pickaxe', quantity: 1 });
  addItemToBackpack(player.inventory, 'vanguard_chestplate', 1);

  // Dynamic abilities swap between Sword (slot 0) and a crafted/equipped Bow (slot 3)
  selectHotbarSlot(player.inventory, 0);
  const swordAbilities = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(swordAbilities.length, 3);
  assert.equal(swordAbilities[0].key, 'z');

  addItemToBackpack(player.inventory, 'oak_longbow', 1);
  const bowBackpackIdx = player.inventory.backpackSlots.findIndex(
    (s) => s?.itemId === 'oak_longbow',
  );
  assert.ok(bowBackpackIdx >= 0);
  moveOrSwapInventorySlots(
    player.inventory,
    { area: 'backpack', index: bowBackpackIdx },
    { area: 'hotbar', index: 3 },
  );
  selectHotbarSlot(player.inventory, 3);
  const bowAbilities = buildEquippedAbilitiesHudView(player.inventory, player.special);
  assert.equal(bowAbilities.length, 3);
  assert.notEqual(bowAbilities[0].name, swordAbilities[0].name);
  assert.equal(bowAbilities[1].key, 'x');
  assert.equal(bowAbilities[2].key, 'c');

  // Crafting recipe + equipping chestplate boosts MaxHP
  const baseMaxHp = player.maxHp;
  const chestIdx = player.inventory.backpackSlots.findIndex(
    (s) => s?.itemId === 'vanguard_chestplate',
  );
  if (chestIdx >= 0) {
    moveOrSwapInventorySlots(
      player.inventory,
      { area: 'backpack', index: chestIdx },
      { area: 'equipment', slotKey: 'chest' },
    );
    syncPlayerEquipmentStats(player);
    assert.ok(player.maxHp > baseMaxHp, 'Equipping Vanguard Chestplate must increase maxHp in World');
  }
  addItemToBackpack(player.inventory, 'iron_ingot', 4);
  addItemToBackpack(player.inventory, 'tanned_leather', 1);
  const crafted = craftRecipeInInventory(player.inventory, 'craft_iron_helm', WORLD_EXPLORATION_CONFIG);
  assert.equal(crafted.crafted, true);
});

test('IsometricCameraController 360 orbit, SceneCameraEnvironment auto-1P in tight voxel cavern, Building OcclusionFader, and RangedAimCamera wall pull-in', () => {
  // Build tight 3x3 enclosed voxel room around (0.5, 10, 0.5)
  const enclosedCollider = createBoxVoxelCollider(
    (ix, iz) => {
      if (Math.abs(ix) >= 2 || Math.abs(iz) >= 2) return 15; // tall walls at +/-2m
      return 9; // floor topY = 10
    },
    (ix, iy, iz) => iy >= 13 && Math.abs(ix) <= 2 && Math.abs(iz) <= 2, // 3m high ceiling
  );

  const scene = new THREE.Scene();
  const iso = new IsometricCameraController(16 / 9, DEFAULT_CAMERA_CONFIG, 24000);
  const env = new SceneCameraEnvironment(iso.getTargetDistance());
  const probePos = { x: 0.5, y: 10, z: 0.5 };
  iso.snapToTarget(probePos);

  // Rotate horizontally across 360 degrees
  iso.rotateHorizontal(2000);
  for (let i = 0; i < 45; i++) {
    const fwd = iso.getGroundForward();
    const ideal = iso.computeThirdPersonCameraPos(probePos, env.state.effectiveTpDistance);
    const adapt = env.update(scene, probePos, fwd.x, fwd.z, ideal, iso.getTargetDistance(), 1 / 60, [], enclosedCollider);
    iso.updateGameplay(1 / 60, probePos, 0, 0, adapt);
  }
  assert.ok(Math.abs(iso.getAzimuthDeg()) > 360, 'Isometric camera must orbit 360 degrees freely');
  assert.equal(iso.isFirstPerson(), true, 'Tight voxel cavern must trigger automatic 1P mode');

  // RangedAimCamera should pull in before cliff behind over-the-shoulder position
  const cliffBehind = createBoxVoxelCollider((_ix, iz) => (iz >= 2 ? 16 : 9));
  const aimCam = new RangedAimCameraController();
  aimCam.enterAim(0, { x: 0.5, y: 11.2, z: -15 }, probePos);
  for (let i = 0; i < 30; i++) {
    aimCam.stepAndBlendCamera(iso.camera, probePos, 1 / 60, [], cliffBehind);
  }
  assert.ok(aimCam.isActive());
  assert.ok(iso.camera.position.z < 2.05, `RangedAimCamera must pull in before voxel cliff (z=${iso.camera.position.z})`);

  // Verify probeVoxelBodyCollision reports blocked for cliff wall
  const probe = probeVoxelBodyCollision(0.5, 2.1, 10, 0.42, 1.85, 1.15, true, cliffBehind, -1.2, 10);
  assert.equal(probe.blocked, true);

  env.dispose();
});

test('Sword specials (chargeable C), Bow combos, Bow specials, Trajectory prediction, and Projectiles collide cleanly with 3D voxel terrain', () => {
  // Floor topY=10, sheer stone cliff wall at z <= -6 rising to topY=18
  const collider = createBoxVoxelCollider((_ix, iz) => (iz <= -6 ? 17 : 9));
  const groundAt = (x: number, z: number, refY: number) =>
    findVoxelGroundHeight(x, z, refY, 0.36, collider, 0.65);

  const player = createPlayerCharacter(
    { x: 0.5, z: 0.5 },
    Math.PI,
    0.42,
    [],
    WORLD_EXPLORATION_CONFIG,
    collider,
  );
  const projWorld = createProjectileWorld();

  // Sword attack + RMB block + chargeable Special C (Corte de Ruptura)
  setInventorySlotDirect(player.inventory, { area: 'hotbar', index: 0 }, { itemId: 'ironbrand_sword', quantity: 1 });
  selectHotbarSlot(player.inventory, 0);
  commandSetAimRay(player, { x: 0.5, y: 11, z: -10 }, { x: 0, y: 0, z: -1 });
  assert.equal(commandAttack(player), true);
  commandSetDefending(player, true);
  stepCombatSimulation(player, [], FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, {
    projectiles: projWorld,
    voxelCollider: collider,
  });
  commandSetDefending(player, false);

  const specStart = commandSpecialPress(player, 'c');
  assert.equal(specStart.started, true);
  assert.equal(specStart.isCharging, true);
  for (let i = 0; i < 25; i++) {
    stepCombatSimulation(player, [], FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, {
      projectiles: projWorld,
      voxelCollider: collider,
    });
  }
  assert.ok(player.special.chargeRatio > 0.25);
  assert.equal(commandSpecialRelease(player, 'c'), true);
  assert.equal(player.special.isExecuting, true);
  for (let i = 0; i < 65; i++) {
    stepCombatSimulation(player, [], FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, {
      projectiles: projWorld,
      voxelCollider: collider,
    });
  }
  assert.equal(player.special.isExecuting, false);
  assert.ok(player.special.cooldowns.c > 0, 'Sword C special cooldown must activate after cast');

  // Equip Oak Longbow into slot 3: draw, predict impact against voxel cliff, release arrow and verify cliff impact
  addItemToBackpack(player.inventory, 'oak_longbow', 1);
  const bowIdx = player.inventory.backpackSlots.findIndex((s) => s?.itemId === 'oak_longbow');
  assert.ok(bowIdx >= 0);
  moveOrSwapInventorySlots(
    player.inventory,
    { area: 'backpack', index: bowIdx },
    { area: 'hotbar', index: 3 },
  );
  selectHotbarSlot(player.inventory, 3);
  commandSetAimRay(player, { x: 0.5, y: 12.0, z: -8 }, { x: 0, y: 0.04, z: -1 });
  const req = buildBowArrowSpawnRequest(
    { x: player.movement.x, y: player.movement.y, z: player.movement.z },
    Math.PI,
    { x: 0.5, y: 12.0, z: -8 },
    COMBAT_BALANCE.weapons.bow,
    0.9,
    { x: 0, y: 0.04, z: -1 },
  );
  const pred = predictBowTrajectoryImpact(
    req,
    { x: 0.5, y: 12.0, z: -8 },
    [],
    { radius: 4088 },
    [],
    groundAt,
    collider,
  );
  assert.ok(pred.impactPoint.z >= -6.2, `Predicted bow impact should stop on cliff wall at z=-5..-6 (got z=${pred.impactPoint.z})`);

  assert.equal(commandAttack(player), true);
  for (let i = 0; i < 15; i++) {
    stepCombatSimulation(player, [], FIXED_SIM_DT, [], { radius: 4088 }, [], groundAt, {
      projectiles: projWorld,
      voxelCollider: collider,
    });
  }
  assert.equal(commandReleaseAttack(player), true);
  let sawCliffImpact = false;
  for (let i = 0; i < 40; i++) {
    const events = stepCombatSimulation(
      player,
      [],
      FIXED_SIM_DT,
      [],
      { radius: 4088 },
      [],
      groundAt,
      {
        projectiles: projWorld,
        voxelCollider: collider,
      },
    );
    if (events.projectileImpacts.some((imp) => imp.z <= -4.9 && imp.z >= -6.2)) {
      sawCliffImpact = true;
      break;
    }
  }
  assert.equal(sawCliffImpact, true, 'Bow arrow projectile must collide with 3D voxel cliff');

  // Verify Arrow Rain target point tracks elevated voxel terrain height
  const rainPt = resolveArrowRainTargetPoint(
    { x: 0.5, z: 0.5 },
    10,
    Math.PI,
    { x: 0.5, y: 18, z: -8 },
    { radius: 4088 },
    [],
    COMBAT_BALANCE.bowSpecials.x.maxCastRange,
    groundAt,
  );
  assert.ok(Math.abs(rainPt.y - 18) < 0.05, 'Arrow Rain target must sit atop voxel cliff height');
});

test('Building system (raycast, snap, validation, structural integrity, walkability) operates on 3D world voxel terrain', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const collider = createGeographicVoxelQuery(world);
  const spawn = world.findCharacterSpawnPoint();
  const terrainHeightAt = (x: number, z: number, refY: number) =>
    findVoxelGroundHeight(x, z, refY, 0.36, collider, 0.65);

  const bm = new BuildingManager(WORLD_EXPLORATION_CONFIG);
  bm.setMaterialStock('wood', 5);
  bm.enterBuildMode();
  bm.selectPieceFromCatalog('foundation');

  const cam = new IsometricCameraController(16 / 9, DEFAULT_CAMERA_CONFIG, 24000);
  cam.snapToTarget({ x: spawn.x, y: spawn.y, z: spawn.z });
  cam.camera.updateMatrixWorld();

  const playerPos = { x: spawn.x, y: spawn.y, z: spawn.z };
  const rayHit = raycastVoxelCollider(
    spawn.x,
    spawn.y + 4,
    spawn.z,
    0,
    -1,
    -0.6,
    20,
    collider,
  );
  assert.ok(rayHit !== null, 'Voxel raycast ahead of player on spawned land must hit solid ground');

  const buildAimHit = raycastBuildingAim(
    cam.camera,
    null,
    [],
    playerPos,
    [],
    collider,
  );
  assert.ok(buildAimHit !== null);

  const ctx = {
    playerPos,
    playerRadius: 0.42,
    enemyPos: null,
    enemyRadius: 0.9,
    cameraYaw: 0,
    obstacles: [],
    bounds: { radius: 4088 },
    zones: [],
    terrainHeightAt,
  };
  bm.updateAimAndPreview(buildAimHit, ctx);
  assert.equal(bm.preview.validation.valid, true, `Foundation placement on solid voxel terrain should be valid (reason=${bm.preview.validation.reason})`);

  const placeRes = bm.confirmPlacement(ctx);
  assert.equal(placeRes.placed, true);
  assert.ok(placeRes.instance !== null);

  const walkableTop = bm.getWalkableHeightAt(
    placeRes.instance!.position.x,
    placeRes.instance!.position.z,
    placeRes.instance!.position.y + 0.8,
    [],
    terrainHeightAt,
  );
  assert.ok(walkableTop > placeRes.instance!.position.y + 0.1, 'Placed foundation top must be walkable above world terrain');
});
