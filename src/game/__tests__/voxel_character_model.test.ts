import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPlayerCharacter } from '../character/playerCharacter';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { AnimationController } from '../rendering/animationController';
import {
  buildCharacterRig,
  setCharacterFirstPersonVisibility,
} from '../rendering/characterModel';
import { compileVoxelGridToGeometry, VoxelGrid } from '../rendering/voxelCharacterBuilder';

function isEffectivelyVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

test('compileVoxelGridToGeometry culls internal faces and emits strictly cardinal cubic normals', () => {
  const grid = new VoxelGrid();
  grid.set(0, 0, 0, 0xffffff, 0);
  grid.set(1, 0, 0, 0xffffff, 0);

  const compiled = compileVoxelGridToGeometry(grid, { voxelSize: 0.05 });
  assert.equal(compiled.stats.voxelCount, 2);
  // 2 adjacent cubes share 2 faces -> 12 - 2 = 10 exposed square faces = 20 triangles
  assert.equal(compiled.stats.exposedFaceCount, 10);
  assert.equal(compiled.stats.triangleCount, 20);

  const normalAttr = compiled.geometry.getAttribute('normal');
  for (let i = 0; i < normalAttr.count; i++) {
    const nx = normalAttr.getX(i);
    const ny = normalAttr.getY(i);
    const nz = normalAttr.getZ(i);
    const sumAbs = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
    assert.equal(sumAbs, 1, `Expected cardinal normal at vertex ${i}, got (${nx},${ny},${nz})`);
  }

  compiled.geometry.dispose();
});

test('buildCharacterRig constructs articulated real-3D voxel adventurer with empty hands and flush ground contact', () => {
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex);

  // Confirm genuine multi-voxel 3D geometry stats
  assert.ok(rig.voxelStats.totalVoxels >= 1200, `Expected >=1200 voxels, got ${rig.voxelStats.totalVoxels}`);
  assert.ok(rig.voxelStats.exposedFaces >= 1000, `Expected >=1000 exposed faces, got ${rig.voxelStats.exposedFaces}`);
  assert.equal(rig.voxelStats.baseMeshCount, 14);

  // Default unarmed silhouette: no weapons, tools, armor, or shield visible
  assert.equal(rig.swordPivot.visible, false);
  assert.equal(rig.bowPivot.visible, false);
  assert.equal(rig.shovelPivot.visible, false);
  assert.equal(rig.pickaxePivot.visible, false);
  assert.equal(rig.axePivot.visible, false);
  assert.equal(rig.levelerPivot.visible, false);
  assert.equal(rig.explosivePivot.visible, false);
  assert.equal(rig.headArmorGroup.visible, false);
  assert.equal(rig.chestArmorGroup.visible, false);
  assert.equal(rig.offHandShieldGroup.visible, false);
  assert.equal(rig.offHandQuiverGroup.visible, false);
  assert.ok(rig.pauldronMeshes.every((m) => m.visible === false));
  assert.ok(rig.glovesArmorGroups.every((g) => g.visible === false));
  assert.ok(rig.legsArmorGroups.every((g) => g.visible === false));
  assert.ok(rig.bootsArmorGroups.every((g) => g.visible === false));

  // Verify every visible body mesh uses strictly orthogonal cubic faces
  rig.root.updateMatrixWorld(true);
  const bodyBox = new THREE.Box3();
  let visibleMeshCount = 0;
  rig.bodyPivot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isEffectivelyVisible(mesh)) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos || pos.count === 0) return;
    visibleMeshCount++;
    bodyBox.expandByObject(mesh);

    const norm = mesh.geometry.getAttribute('normal');
    assert.ok(norm && norm.count === pos.count, 'Every visible voxel mesh must have normals');
    for (let i = 0; i < norm.count; i++) {
      const sumAbs = Math.abs(norm.getX(i)) + Math.abs(norm.getY(i)) + Math.abs(norm.getZ(i));
      assert.ok(Math.abs(sumAbs - 1) < 1e-4, `Non-cubic normal found in ${mesh.name || 'voxelMesh'}`);
    }
  });

  assert.equal(visibleMeshCount, 14, 'Expected exactly 14 visible articulated voxel body meshes');
  assert.ok(Math.abs(bodyBox.min.y) < 0.005, `Boots should sit flush at y=0, got minY=${bodyBox.min.y}`);
  const height = bodyBox.max.y - bodyBox.min.y;
  assert.ok(height >= 1.8 && height <= 2.05, `Adventurer height out of range: ${height.toFixed(3)}m`);

  // Verify 1P workbench/interior visibility keeps voxel arms/hands visible while hiding head/torso/legs
  setCharacterFirstPersonVisibility(rig, 'first_person_workbench', 1.0);
  assert.equal(rig.headGroup.visible, false);
  assert.equal(rig.torsoMesh.visible, false);
  assert.equal(rig.pelvisMesh.visible, false);
  assert.equal(rig.hipL.visible, false);
  assert.equal(rig.hipR.visible, false);
  assert.equal(rig.shoulderL.visible, true);
  assert.equal(rig.elbowL.visible, true);
  assert.equal(rig.shoulderR.visible, true);
  assert.equal(rig.elbowR.visible, true);
  setCharacterFirstPersonVisibility(rig, 'third_person', 0);
  assert.equal(rig.headGroup.visible, true);
  assert.equal(rig.torsoMesh.visible, true);

  rig.dispose();
  tex.dispose();
});

test('AnimationController drives rigid-voxel joints for idle, walk, run, jump, punches, kick, defend, and dodge', () => {
  const tex = new THREE.Texture();
  const scene = new THREE.Scene();
  const rig = buildCharacterRig(tex, tex);
  const anim = new AnimationController(scene);
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.36, [], WORLD_EXPLORATION_CONFIG);

  const stepPose = (state: typeof player.state, setup?: () => void) => {
    player.state = state;
    setup?.();
    for (let i = 0; i < 20; i++) {
      anim.updatePlayerRig(rig, player, 0.03);
    }
    assert.equal(rig.swordPivot.visible, false, `Hands must stay empty during ${state}`);
  };

  stepPose('idle');
  assert.ok(Math.abs(rig.shoulderL.rotation.x - rig.shoulderR.rotation.x) < 0.12);

  stepPose('walk', () => {
    player.movement.speed = 3.5;
    player.movement.distanceTraveled = 1.2;
  });
  assert.ok(Math.abs(rig.hipL.rotation.x) > 0.1 || Math.abs(rig.hipR.rotation.x) > 0.1);

  stepPose('run', () => {
    player.movement.speed = 6.2;
    player.movement.distanceTraveled = 2.5;
  });
  assert.ok(rig.spine.rotation.x > 0.12, 'Run should lean torso forward');

  stepPose('jump');
  assert.ok(rig.hipL.rotation.x < -0.35 && rig.kneeL.rotation.x > 0.6);

  // Unarmed punch 1 (right straight)
  stepPose('attack1', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 0;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.08;
  });
  assert.ok(rig.shoulderR.rotation.x < -0.9, `Right punch shoulderX=${rig.shoulderR.rotation.x}`);

  // Unarmed punch 2 (left cross)
  stepPose('attack2', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 1;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.08;
  });
  assert.ok(rig.shoulderL.rotation.x < -0.9, `Left punch shoulderX=${rig.shoulderL.rotation.x}`);

  // Unarmed combo step 3 (kick / "Chute")
  stepPose('attack3', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 2;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.09;
    player.movement.speed = 0;
  });
  assert.ok(rig.hipR.rotation.x < -0.75, `Kick leg should raise high forward, got hipR=${rig.hipR.rotation.x}`);

  // Unarmed guard stance ("Defesa")
  stepPose('defend', () => {
    player.sword.isAttacking = false;
    player.movement.speed = 0;
  });
  assert.ok(rig.shoulderL.rotation.x < -0.7 && rig.shoulderR.rotation.x < -0.7);
  assert.ok(rig.elbowL.rotation.x < -1.0 && rig.elbowR.rotation.x < -1.0);

  // Dodge dash
  stepPose('dodge', () => {
    player.movement.dodgeElapsed = 0.15;
  });
  assert.ok(rig.spine.rotation.x > 0.4);

  anim.dispose();
  rig.dispose();
  tex.dispose();
});
