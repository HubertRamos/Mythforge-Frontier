import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import {
  getExternalAssetById,
  getExternalAssetByVisualId,
  listExternalAssetsByCategory,
} from '../assets/assetRegistry';
import { OFFICIAL_ASSET_DIRECTORIES } from '../assets/assetTypes';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { parseMfsText } from '../assets/mfsParser';
import { createPlayerCharacter } from '../character/playerCharacter';
import { ACTIVE_PLAYER_VISUAL_CONFIG } from '../character/playerVisualConfig';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import { AnimationController } from '../rendering/animationController';
import {
  buildCharacterRig,
  setCharacterFirstPersonVisibility,
} from '../rendering/characterModel';
import { compileMfsCharacterRigData } from '../rendering/mfsCharacterRigBuilder';
import { PLAYER_RADIUS } from '../world/arenaData';

const ROOT_DIR = process.cwd();
const CANONICAL_MFS_PATH = path.join(
  ROOT_DIR,
  'public',
  ACTIVE_PLAYER_VISUAL_CONFIG.modelPath.replace(/^\/+/, ''),
);
const CATALOG_JSON_PATH = path.join(ROOT_DIR, 'public/assets/models/asset-catalog.json');

function isEffectivelyVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

test('Canonical player player_modelo.mfs is organized under public/assets/models/characters/player/base/body and registered', () => {
  assert.ok(
    OFFICIAL_ASSET_DIRECTORIES.includes('characters/player'),
    'OFFICIAL_ASSET_DIRECTORIES must include characters/player',
  );
  assert.ok(
    fs.existsSync(CANONICAL_MFS_PATH),
    `Canonical player model must exist at ${CANONICAL_MFS_PATH}`,
  );

  const byId = getExternalAssetById(ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
  const byVisual = getExternalAssetByVisualId('player_modelo');
  assert.ok(byId, 'player_player_modelo must be registered in EXTERNAL_ASSET_REGISTRY');
  assert.equal(byId?.id, byVisual?.id);
  assert.equal(byId?.originalPath, ACTIVE_PLAYER_VISUAL_CONFIG.modelPath);
  assert.equal(byId?.category, 'characters');

  const charAssets = listExternalAssetsByCategory('characters');
  assert.ok(charAssets.some((entry) => entry.id === ACTIVE_PLAYER_VISUAL_CONFIG.assetId));

  const catalog = JSON.parse(fs.readFileSync(CATALOG_JSON_PATH, 'utf8')) as {
    assets: Array<{ id: string; originalPath: string }>;
  };
  const catalogEntry = catalog.assets.find((a) => a.id === ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
  assert.ok(catalogEntry, 'asset-catalog.json must include player_player_modelo');
  assert.equal(catalogEntry?.originalPath, ACTIVE_PLAYER_VISUAL_CONFIG.modelPath);
});

test('parseMfsText decodes MFS v1.4.0 geometry, groups, skeleton, joints, anchors, colliders, and materials of player_modelo.mfs', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);

  assert.equal(parsed.format, 'MYTHFORGE_MFS');
  assert.equal(parsed.version, '1.4.0');
  assert.equal(parsed.assetType, 'character');
  assert.equal(parsed.sourceBoxCount, 79);
  assert.equal(parsed.expandedVoxels.length, 1068);
  assert.equal(parsed.boundsVoxels.width, 28);
  assert.equal(parsed.boundsVoxels.height, 28);
  assert.equal(parsed.boundsVoxels.depth, 8);
  assert.equal(parsed.boundsVoxels.minY, 0);
  assert.equal(parsed.groups.length, 26);
  assert.equal(parsed.joints.length, 26);
  assert.equal(parsed.skeleton?.rootJointId, 'jnt_hum_root');
  assert.equal(parsed.skeleton?.joints.length, 26);
  assert.equal(parsed.anchors.length, 3);
  assert.equal(parsed.colliders.length, 1);
  assert.equal(parsed.animations.length, 0);
  assert.equal(parsed.categoryData?.rigProfile, 'biped');
  assert.equal(parsed.categoryData?.baseHeightVoxels, 28);
  assert.ok(
    parsed.expandedVoxels.every((v) => typeof v.jointComponentId === 'string' && v.jointComponentId.length > 0),
    'Every expanded voxel in player_modelo.mfs must preserve jointComponentId',
  );
});

test('ACTIVE_PLAYER_VISUAL_CONFIG centralizes model path, scale, orientation, skeleton, and collider alignment', () => {
  assert.equal(ACTIVE_PLAYER_VISUAL_CONFIG.assetId, 'player_player_modelo');
  assert.equal(
    ACTIVE_PLAYER_VISUAL_CONFIG.modelPath,
    '/assets/models/characters/player/base/body/player_modelo.mfs',
  );
  assert.equal(ACTIVE_PLAYER_VISUAL_CONFIG.loaderKind, 'mfs_character');
  assert.equal(ACTIVE_PLAYER_VISUAL_CONFIG.originMode, 'bottom-center');
  assert.equal(ACTIVE_PLAYER_VISUAL_CONFIG.collider.collisionMode, 'player_collider_only');
  assert.equal(ACTIVE_PLAYER_VISUAL_CONFIG.collider.arenaRadiusMeters, PLAYER_RADIUS);
  for (const requiredAnim of [
    'idle',
    'walk',
    'run',
    'jump',
    'fall',
    'land',
    'attack1',
    'defend',
    'dodge',
    'toolWork',
  ] as const) {
    assert.ok(
      ACTIVE_PLAYER_VISUAL_CONFIG.supportedAnimations.includes(requiredAnim),
      `Missing required animation state in config: ${requiredAnim}`,
    );
  }
});

test('Compiled MFS player rig mounts flush at y=0, scales to ~1.89m, converts T-pose arms to hanging rest pose, and preserves 1P visibility', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const compiled = compileMfsCharacterRigData(parsed, ACTIVE_PLAYER_VISUAL_CONFIG);

  assert.equal(compiled.stats.totalVoxels, 1068);
  assert.equal(compiled.stats.baseMeshCount, 13);
  assert.ok(Math.abs(compiled.targetHeightMeters - 1.89) < 1e-4);
  assert.ok(Math.abs(compiled.baseHipsY - 0.675) < 1e-4);
  compiled.dispose();

  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex, { parsedMfs: parsed });

  assert.equal(rig.modelSource, 'mfs');
  assert.equal(rig.modelAssetId, ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
  assert.equal(rig.root.userData.characterModelSource, 'mfs');
  assert.equal(rig.voxelStats.totalVoxels, 1068);
  assert.equal(rig.voxelStats.baseMeshCount, 13);
  assert.equal(rig.buckleMesh.visible, false, 'Procedural buckle must stay hidden on MFS rig');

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
    assert.ok(norm && norm.count === pos.count);
    for (let i = 0; i < norm.count; i++) {
      const sumAbs = Math.abs(norm.getX(i)) + Math.abs(norm.getY(i)) + Math.abs(norm.getZ(i));
      assert.ok(Math.abs(sumAbs - 1) < 1e-4, `Expected cardinal cubic normal in ${mesh.name}`);
    }
  });

  assert.equal(visibleMeshCount, 13, 'Expected exactly 13 articulated visible MFS body meshes');
  assert.ok(
    Math.abs(bodyBox.min.y) < 0.005,
    `MFS feet soles must sit flush at y=0.000m, got min.y=${bodyBox.min.y.toFixed(4)}`,
  );
  const height = bodyBox.max.y - bodyBox.min.y;
  const width = bodyBox.max.x - bodyBox.min.x;
  assert.ok(
    Math.abs(height - 1.89) < 0.02,
    `Expected standing height ~1.89m, got ${height.toFixed(3)}m`,
  );
  assert.ok(
    width > 0.5 && width < 0.85,
    `T-pose arms must convert cleanly to hanging bind pose (width ~0.70m, not 2.10m T-pose), got width=${width.toFixed(3)}m`,
  );

  // Verify 1P visibility hides head/torso/pelvis/legs while keeping MFS arms & hands visible
  setCharacterFirstPersonVisibility(rig, 'first_person_workbench', 1.0);
  assert.equal(rig.headGroup.visible, false);
  assert.equal(rig.torsoMesh.visible, false);
  assert.equal(rig.pelvisMesh.visible, false);
  assert.equal(rig.buckleMesh.visible, false);
  assert.equal(rig.hipL.visible, false);
  assert.equal(rig.hipR.visible, false);
  assert.equal(rig.shoulderL.visible, true);
  assert.equal(rig.elbowL.visible, true);
  assert.equal(rig.shoulderR.visible, true);
  assert.equal(rig.elbowR.visible, true);

  setCharacterFirstPersonVisibility(rig, 'third_person', 0);
  assert.equal(rig.headGroup.visible, true);
  assert.equal(rig.torsoMesh.visible, true);
  assert.equal(rig.buckleMesh.visible, false, 'Returning to 3P must not resurrect procedural buckle');

  rig.dispose();
  tex.dispose();
});

test('buildCharacterRig automatically mounts cached MFS player model via externalAssetLoader without breaking fallback', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const tex = new THREE.Texture();

  try {
    externalAssetLoader.registerParsedMfs(ACTIVE_PLAYER_VISUAL_CONFIG.assetId, parsed);
    const rig = buildCharacterRig(tex, tex);
    assert.equal(rig.modelSource, 'mfs');
    assert.equal(rig.modelAssetId, ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
    assert.equal(rig.voxelStats.totalVoxels, 1068);
    rig.dispose();
  } finally {
    externalAssetLoader.clearParsedMfsCache(ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
    tex.dispose();
  }
});

test('AnimationController drives all playable states smoothly on the MFS character rig with outward arm clearance and grounded idle', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const tex = new THREE.Texture();
  const scene = new THREE.Scene();
  const rig = buildCharacterRig(tex, tex, { parsedMfs: parsed });
  const anim = new AnimationController(scene);
  const player = createPlayerCharacter(
    { x: 0, z: 0 },
    0,
    PLAYER_RADIUS,
    [],
    WORLD_EXPLORATION_CONFIG,
  );

  const runState = (state: typeof player.state, setup?: () => void) => {
    player.state = state;
    setup?.();
    for (let i = 0; i < 24; i++) {
      anim.updatePlayerRig(rig, player, 0.025);
    }
    rig.root.updateMatrixWorld(true);
    // All joint matrices must stay strictly finite
    for (const joint of [
      rig.hips,
      rig.spine,
      rig.headGroup,
      rig.shoulderL,
      rig.elbowL,
      rig.shoulderR,
      rig.elbowR,
      rig.hipL,
      rig.kneeL,
      rig.ankleL,
      rig.hipR,
      rig.kneeR,
      rig.ankleR,
    ]) {
      for (const el of joint.matrixWorld.elements) {
        assert.ok(Number.isFinite(el), `Non-finite matrix element during ${state}`);
      }
    }
  };

  // 1. Idle — grounded and arms flared slightly outward (no torso clipping)
  runState('idle');
  assert.ok(
    rig.shoulderL.rotation.z < -0.05 && rig.shoulderR.rotation.z > 0.05,
    `Idle MFS arms must abduct outward (L<0, R>0), got L=${rig.shoulderL.rotation.z.toFixed(3)}, R=${rig.shoulderR.rotation.z.toFixed(3)}`,
  );
  const idleBox = new THREE.Box3().setFromObject(rig.bodyPivot);
  assert.ok(
    Math.abs(idleBox.min.y) < 0.04,
    `Idle MFS rig should remain grounded near y=0, got minY=${idleBox.min.y.toFixed(3)}`,
  );

  // 2. Walk (peak stride phase: 0.7 * 2.35 ~= PI/2)
  runState('walk', () => {
    player.movement.speed = 3.5;
    player.movement.distanceTraveled = 0.7;
  });
  assert.ok(Math.abs(rig.hipL.rotation.x) > 0.25 && Math.abs(rig.hipR.rotation.x) > 0.25);

  // 3. Run
  runState('run', () => {
    player.movement.speed = 6.5;
    player.movement.distanceTraveled = 2.8;
  });
  assert.ok(rig.spine.rotation.x > 0.12);

  // 4. Jump
  runState('jump');
  assert.ok(rig.hipL.rotation.x < -0.35 && rig.kneeL.rotation.x > 0.6);
  assert.ok(rig.shoulderL.rotation.z < -0.25 && rig.shoulderR.rotation.z > 0.25);

  // 5. Fall
  runState('fall');
  assert.ok(rig.shoulderL.rotation.x < -0.5 && rig.shoulderR.rotation.x < -0.5);

  // 6. Land
  runState('land');
  assert.ok(rig.hips.position.y < rig.baseHipsY);

  // 7. Attack (unarmed punch + kick)
  runState('attack1', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 0;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.08;
  });
  assert.ok(rig.shoulderR.rotation.x < -0.9);

  runState('attack3', () => {
    player.sword.isAttacking = true;
    player.sword.currentStepIndex = 2;
    player.sword.phase = 'active';
    player.sword.phaseElapsed = 0.09;
    player.movement.speed = 0;
  });
  assert.ok(rig.hipR.rotation.x < -0.75);

  // 8. Defend (arms adducted inward in guard)
  runState('defend', () => {
    player.sword.isAttacking = false;
    player.movement.speed = 0;
  });
  assert.ok(rig.shoulderL.rotation.x < -0.7 && rig.shoulderR.rotation.x < -0.7);
  assert.ok(rig.elbowL.rotation.x < -1.0 && rig.elbowR.rotation.x < -1.0);

  // 9. Dodge
  runState('dodge', () => {
    player.movement.dodgeElapsed = 0.15;
  });
  assert.ok(rig.spine.rotation.x > 0.4);

  // 10. Tool / Interaction work
  const arenaPlayer = createPlayerCharacter(
    { x: 0, z: 0 },
    0,
    PLAYER_RADIUS,
    [],
    DEFAULT_TEST_ARENA_CONFIG,
  );
  arenaPlayer.state = 'toolWork';
  arenaPlayer.toolWorkDuration = 0.34;
  arenaPlayer.toolWorkTimer = 0.2;
  arenaPlayer.toolWorkKind = 'swing';
  for (let i = 0; i < 12; i++) {
    anim.updatePlayerRig(rig, arenaPlayer, 0.025);
  }
  assert.ok(Number.isFinite(rig.shoulderR.rotation.x));

  anim.dispose();
  rig.dispose();
  tex.dispose();
});

test('externalAssetLoader.loadParsedMfs bypasses stale HTTP cache and recovers after transient failure', async () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const origFetch = globalThis.fetch;
  let calls = 0;
  let capturedCache: RequestCache | undefined;

  try {
    externalAssetLoader.clearParsedMfsCache(ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      capturedCache = init?.cache;
      if (calls === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(raw, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const first = await externalAssetLoader.loadParsedMfs(
      ACTIVE_PLAYER_VISUAL_CONFIG.assetId,
      ACTIVE_PLAYER_VISUAL_CONFIG.modelPath,
    );
    assert.equal(first, null);
    assert.equal(capturedCache, 'no-store');
    assert.equal(externalAssetLoader.getParsedMfsStatus(ACTIVE_PLAYER_VISUAL_CONFIG.assetId), 'missing');

    const second = await externalAssetLoader.loadParsedMfs(
      ACTIVE_PLAYER_VISUAL_CONFIG.assetId,
      ACTIVE_PLAYER_VISUAL_CONFIG.modelPath,
    );
    assert.ok(second, 'Second fetch must retry and load MFS model rather than returning cached failure');
    assert.equal(calls, 2);
    assert.equal(externalAssetLoader.getParsedMfsStatus(ACTIVE_PLAYER_VISUAL_CONFIG.assetId), 'loaded');
  } finally {
    globalThis.fetch = origFetch;
    externalAssetLoader.clearParsedMfsCache(ACTIVE_PLAYER_VISUAL_CONFIG.assetId);
  }
});
