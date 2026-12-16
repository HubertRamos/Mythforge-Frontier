import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { parseMfsText } from '../assets/mfsParser';
import {
  areCharacterAppearancesEqual,
  CHARACTER_APPEARANCE_VERSION,
  CharacterAppearanceConfig,
  computeScaledPlayerMetrics,
  createDefaultCharacterAppearance,
  createNpcAppearancePreset,
  DEFAULT_BASE_BODY_ID,
  DEFAULT_BASE_FACE_ID,
  DEFAULT_BASE_HAIR_ID,
  MAX_HEIGHT_SCALE,
  MAX_PROPORTION_SCALE,
  MIN_HEIGHT_SCALE,
  MIN_PROPORTION_SCALE,
  sanitizeCharacterAppearance,
  serializeCharacterAppearance,
} from '../character/characterAppearance';
import {
  CharacterAppearanceStorageAdapter,
  clearCharacterAppearanceForSeed,
  hasCharacterAppearanceForSeed,
  loadActiveCharacterAppearance,
  loadCharacterAppearanceForSeed,
  saveCharacterAppearanceForSeed,
} from '../character/characterAppearancePersistence';
import {
  createDefaultCharacterAssetManifest,
  getCharacterAssetCacheKey,
  listCharacterAssets,
  parseCharacterAssetManifest,
  resetCharacterAssetManifestCache,
  setCharacterAssetManifestForTesting,
} from '../character/characterAssetRegistry';
import { applyPlayerAppearance, createPlayerCharacter } from '../character/playerCharacter';
import { ACTIVE_PLAYER_VISUAL_CONFIG } from '../character/playerVisualConfig';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import { resolveHorizontalWorldStep } from '../movement/movementSystem';
import { AnimationController } from '../rendering/animationController';
import {
  applyArmorVisualState,
  applyCharacterAppearance,
  buildCharacterRig,
  setCharacterFirstPersonVisibility,
} from '../rendering/characterModel';
import { PLAYER_RADIUS } from '../world/arenaData';
import { VoxelColliderQuery } from '../world/chunkSystem';
import { loadWorldPlayerState, saveWorldPlayerStateWithResult } from '../world/worldPlayerPersistence';

const PLAYER_MODELS_DIR = path.join(
  process.cwd(),
  'public/assets/models/characters/player',
);
const CANONICAL_MFS_PATH = path.join(
  process.cwd(),
  'public',
  ACTIVE_PLAYER_VISUAL_CONFIG.modelPath.replace(/^\/+/, ''),
);
const CHARACTER_MANIFEST_PATH = path.join(PLAYER_MODELS_DIR, 'character-assets.json');

function createMemoryStorage(): CharacterAppearanceStorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createSyntheticMfsText(options: {
  id: string;
  voxels: Array<{ x: number; y: number; z: number; w?: number; h?: number; d?: number; color: string }>;
}): string {
  return JSON.stringify({
    format: 'MYTHFORGE_MFS',
    version: '1.4.0',
    assetType: 'prop',
    voxelUnit: 1,
    spatialUnit: { baseUnitCm: 0.8 },
    transform: { scale: 1, pivot: { x: 0, y: 0, z: 0 } },
    metadata: {
      id: options.id,
      materials: {
        mat_default: {
          id: 'mat_default',
          name: 'Default',
          roughness: 0.72,
          metalness: 0.04,
        },
      },
    },
    voxels: options.voxels.map((v) => ({
      x: v.x,
      y: v.y,
      z: v.z,
      w: v.w ?? 1,
      h: v.h ?? 1,
      d: v.d ?? 1,
      color: v.color,
      materialId: 'mat_default',
    })),
  });
}

function assertCardinalNormals(obj: THREE.Object3D): number {
  let meshCount = 0;
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;
    const norm = mesh.geometry.getAttribute('normal');
    assert.ok(norm && norm.count > 0, `Expected non-empty normals on ${mesh.name}`);
    for (let i = 0; i < norm.count; i++) {
      const sumAbs = Math.abs(norm.getX(i)) + Math.abs(norm.getY(i)) + Math.abs(norm.getZ(i));
      assert.ok(
        Math.abs(sumAbs - 1) < 1e-4,
        `Non-cardinal normal in ${mesh.name} vertex ${i}`,
      );
    }
  });
  return meshCount;
}

test('Character asset folder hierarchy and manifest keep exactly 1 base body, 1 base hair, 1 base face, and reserved equipment folder', () => {
  assert.ok(fs.existsSync(CANONICAL_MFS_PATH), 'Base body player_modelo.mfs must exist in base/body/');
  assert.ok(fs.existsSync(path.join(PLAYER_MODELS_DIR, 'face/.gitkeep')), 'face/ directory must exist');
  assert.ok(fs.existsSync(path.join(PLAYER_MODELS_DIR, 'hair/.gitkeep')), 'hair/ directory must exist');
  assert.ok(
    fs.existsSync(path.join(PLAYER_MODELS_DIR, 'equipment/.gitkeep')),
    'equipment/ directory must exist',
  );
  assert.ok(fs.existsSync(CHARACTER_MANIFEST_PATH), 'character-assets.json manifest must exist');

  const rawManifest = JSON.parse(fs.readFileSync(CHARACTER_MANIFEST_PATH, 'utf8'));
  const manifest = parseCharacterAssetManifest(rawManifest);

  assert.equal(manifest.bodies.length, 1);
  assert.equal(manifest.bodies[0].id, DEFAULT_BASE_BODY_ID);
  assert.equal(manifest.bodies[0].path, '/assets/models/characters/player/base/body/player_modelo.mfs');

  assert.equal(manifest.hair.length, 1);
  assert.equal(manifest.hair[0].id, DEFAULT_BASE_HAIR_ID);
  assert.equal(manifest.hair[0].path, '/assets/models/characters/player/hair/base_hair.mfs');

  assert.equal(manifest.face.length, 1);
  assert.equal(manifest.face[0].id, DEFAULT_BASE_FACE_ID);
  assert.equal(manifest.face[0].path, '/assets/models/characters/player/face/base_face.mfs');

  assert.equal(manifest.equipment.length, 0);

  resetCharacterAssetManifestCache();
  assert.equal(listCharacterAssets('bodies').length, 1);
  assert.equal(listCharacterAssets('hair').length, 1);
  assert.equal(listCharacterAssets('face').length, 1);
});

test('Unified MFS attachment pipeline mounts base hair and base face onto head sockets, supports helmets/1P/animations, and handles missing files cleanly', () => {
  const rawBody = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsedBody = parseMfsText(rawBody);
  const tex = new THREE.Texture();

  try {
    externalAssetLoader.clearParsedMfsCache();
    resetCharacterAssetManifestCache();

    // 1. Missing hair/face .mfs assets must not crash and must leave sockets empty & hidden
    const rigMissing = buildCharacterRig(tex, tex, {
      parsedMfs: parsedBody,
      appearance: createDefaultCharacterAppearance(),
    });
    assert.equal(rigMissing.modelSource, 'mfs');
    assert.equal(rigMissing.hairSocket.children.length, 0);
    assert.equal(rigMissing.faceSocket.children.length, 0);
    assert.equal(rigMissing.hairSocket.visible, false);
    assert.equal(rigMissing.faceSocket.visible, false);
    assert.ok(rigMissing.attachmentStatuses.hair === 'loading' || rigMissing.attachmentStatuses.hair === 'missing');
    assert.ok(rigMissing.attachmentStatuses.face === 'loading' || rigMissing.attachmentStatuses.face === 'missing');
    rigMissing.dispose();

    // 2. Register real parsed MFS assets (representing user-exported base_hair.mfs & base_face.mfs)
    const hairMfs = parseMfsText(
      createSyntheticMfsText({
        id: 'base_hair',
        voxels: [
          { x: -3, y: 0, z: -2, w: 6, h: 2, d: 4, color: '#4b3322' },
          { x: -3, y: -1, z: 1, w: 6, h: 1, d: 1, color: '#3b2618' },
        ],
      }),
    );
    const faceMfs = parseMfsText(
      createSyntheticMfsText({
        id: 'base_face',
        voxels: [
          { x: -2, y: 2, z: 0, w: 1, h: 1, d: 1, color: '#1e293b' },
          { x: 1, y: 2, z: 0, w: 1, h: 1, d: 1, color: '#1e293b' },
          { x: -1, y: 1, z: 0, w: 2, h: 1, d: 1, color: '#b46b5c' },
        ],
      }),
    );

    externalAssetLoader.registerParsedMfs(
      getCharacterAssetCacheKey('hair', DEFAULT_BASE_HAIR_ID),
      hairMfs,
    );
    externalAssetLoader.registerParsedMfs(
      getCharacterAssetCacheKey('face', DEFAULT_BASE_FACE_ID),
      faceMfs,
    );

    const rig = buildCharacterRig(tex, tex, {
      parsedMfs: parsedBody,
      appearance: createDefaultCharacterAppearance(),
    });

    assert.equal(rig.attachmentStatuses.hair, 'loaded');
    assert.equal(rig.attachmentStatuses.face, 'loaded');
    assert.equal(rig.hairSocket.parent, rig.headGroup);
    assert.equal(rig.faceSocket.parent, rig.headGroup);
    assert.ok(rig.hairSocket.children.length >= 1, 'base_hair MFS must mount to hairSocket');
    assert.ok(rig.faceSocket.children.length >= 1, 'base_face MFS must mount to faceSocket');
    assert.equal(rig.hairSocket.visible, true);
    assert.equal(rig.faceSocket.visible, true);
    assert.ok(assertCardinalNormals(rig.hairSocket) >= 1);
    assert.ok(assertCardinalNormals(rig.faceSocket) >= 1);

    // Verify face sits flush on front of head (+Z) without sinking behind faceSocket origin
    rig.root.updateMatrixWorld(true);
    const faceBox = new THREE.Box3().setFromObject(rig.faceSocket);
    assert.ok(
      faceBox.min.z >= rig.headBoundsLocal.maxZ - 0.005,
      `bottom-back face pivot should sit flush on front head plane z=${rig.headBoundsLocal.maxZ}, got minZ=${faceBox.min.z}`,
    );

    // Verify helmet equips -> hides hairSocket cleanly, unequipping restores it
    applyArmorVisualState(
      rig,
      {
        hasHeadArmor: true,
        hasChestArmor: false,
        hasGlovesArmor: false,
        hasLegsArmor: false,
        hasBootsArmor: false,
        hasOffHandShield: false,
        hasOffHandQuiver: false,
        equippedWeaponId: null,
      },
      false,
    );
    assert.equal(rig.hairSocket.visible, false, 'Helmet must hide hairSocket');

    applyArmorVisualState(
      rig,
      {
        hasHeadArmor: false,
        hasChestArmor: false,
        hasGlovesArmor: false,
        hasLegsArmor: false,
        hasBootsArmor: false,
        hasOffHandShield: false,
        hasOffHandQuiver: false,
        equippedWeaponId: null,
      },
      false,
    );
    assert.equal(rig.hairSocket.visible, true, 'Removing helmet must restore hairSocket');

    // Verify 1P workbench mode hides headGroup & attachments cleanly
    setCharacterFirstPersonVisibility(rig, 'first_person_workbench', 1.0);
    assert.equal(rig.headGroup.visible, false);
    setCharacterFirstPersonVisibility(rig, 'third_person', 0);
    assert.equal(rig.headGroup.visible, true);
    assert.equal(rig.hairSocket.visible, true);
    assert.equal(rig.faceSocket.visible, true);

    // Verify adding a future hair/face MFS via manifest loads codelessly via the exact same path
    const customManifest = createDefaultCharacterAssetManifest();
    customManifest.hair.push({
      id: 'ranger_hood_hair',
      name: 'Cabelo Teste Futuro',
      description: 'Teste modular via manifesto.',
      category: 'hair',
      path: '/assets/models/characters/player/hair/ranger_hood_hair.mfs',
      format: 'MYTHFORGE_MFS',
    });
    setCharacterAssetManifestForTesting(customManifest);
    externalAssetLoader.registerParsedMfs(
      getCharacterAssetCacheKey('hair', 'ranger_hood_hair'),
      parseMfsText(
        createSyntheticMfsText({
          id: 'ranger_hood_hair',
          voxels: [{ x: -2, y: 0, z: -1, w: 4, h: 3, d: 2, color: '#8a5a36' }],
        }),
      ),
    );
    const futureCfg = createDefaultCharacterAppearance();
    futureCfg.hair.styleId = 'ranger_hood_hair';
    applyCharacterAppearance(rig, futureCfg);
    assert.equal(rig.activeAppearance?.hair.styleId, 'ranger_hood_hair');
    assert.equal(rig.hairSocket.children[0].name, 'Hero_Hair_ranger_hood_hair');

    rig.dispose();
  } finally {
    externalAssetLoader.clearParsedMfsCache();
    resetCharacterAssetManifestCache();
    tex.dispose();
  }
});

test('Body scale clamps safely, preserves ground contact (y=0) across animations, and syncs collider + ceiling clearance + cameras', () => {
  const sanitized = sanitizeCharacterAppearance({
    bodyScale: { heightScale: 99, proportionScale: -5 },
  });
  assert.equal(sanitized.bodyScale.heightScale, MAX_HEIGHT_SCALE);
  assert.equal(sanitized.bodyScale.proportionScale, MIN_PROPORTION_SCALE);

  const lowClamp = sanitizeCharacterAppearance({
    bodyScale: { heightScale: 0.1, proportionScale: 4.5 },
  });
  assert.equal(lowClamp.bodyScale.heightScale, MIN_HEIGHT_SCALE);
  assert.equal(lowClamp.bodyScale.proportionScale, MAX_PROPORTION_SCALE);

  const tallAppearance = createDefaultCharacterAppearance();
  tallAppearance.bodyScale = { heightScale: 1.14, proportionScale: 1.12 };
  const shortAppearance = createDefaultCharacterAppearance();
  shortAppearance.bodyScale = { heightScale: 0.88, proportionScale: 0.9 };

  const tallMetrics = computeScaledPlayerMetrics(tallAppearance.bodyScale, PLAYER_RADIUS);
  const shortMetrics = computeScaledPlayerMetrics(shortAppearance.bodyScale, PLAYER_RADIUS);
  assert.ok(tallMetrics.standingHeight > shortMetrics.standingHeight);
  assert.ok(tallMetrics.eyeHeight > shortMetrics.eyeHeight);
  assert.ok(tallMetrics.focusHeight > shortMetrics.focusHeight);
  assert.ok(tallMetrics.colliderRadius > shortMetrics.colliderRadius);

  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const tex = new THREE.Texture();
  const scene = new THREE.Scene();
  const rig = buildCharacterRig(tex, tex, { parsedMfs: parsed, appearance: tallAppearance });
  const anim = new AnimationController(scene);
  const player = createPlayerCharacter(
    { x: 0, z: 0 },
    0,
    PLAYER_RADIUS,
    [],
    WORLD_EXPLORATION_CONFIG,
    undefined,
    undefined,
    tallAppearance,
  );

  assert.equal(player.standingHeight, tallMetrics.standingHeight);
  assert.equal(player.eyeHeight, tallMetrics.eyeHeight);
  assert.equal(player.focusHeight, tallMetrics.focusHeight);

  for (const state of ['idle', 'walk', 'run', 'defend', 'dodge', 'attack1'] as const) {
    player.state = state;
    if (state === 'walk') {
      player.movement.speed = 3.5;
      player.movement.distanceTraveled = 0.7;
    } else if (state === 'run') {
      player.movement.speed = 6.2;
      player.movement.distanceTraveled = 2.4;
    } else if (state === 'dodge') {
      player.movement.dodgeElapsed = 0.14;
    } else if (state === 'attack1') {
      player.sword.isAttacking = true;
      player.sword.phase = 'active';
      player.sword.phaseElapsed = 0.08;
    } else {
      player.movement.speed = 0;
      player.sword.isAttacking = false;
    }
    for (let i = 0; i < 12; i++) {
      anim.updatePlayerRig(rig, player, 0.025);
    }
    rig.root.updateMatrixWorld(true);
    assert.equal(rig.bodyPivot.position.y, 0, `bodyPivot must remain anchored at y=0 in ${state}`);
    const box = new THREE.Box3().setFromObject(rig.bodyPivot);
    assert.ok(
      Number.isFinite(box.min.y) && Number.isFinite(box.max.y),
      `Bounds must remain finite in ${state}`,
    );
    if (state === 'idle') {
      assert.ok(
        Math.abs(box.min.y) < 0.04,
        `Scaled character feet must remain flush at ground y=0 in idle, got minY=${box.min.y.toFixed(3)}`,
      );
    }
  }

  applyCharacterAppearance(rig, shortAppearance);
  applyPlayerAppearance(player, shortAppearance, PLAYER_RADIUS);
  player.state = 'idle';
  player.movement.speed = 0;
  for (let i = 0; i < 12; i++) anim.updatePlayerRig(rig, player, 0.025);
  rig.root.updateMatrixWorld(true);
  const shortIdleBox = new THREE.Box3().setFromObject(rig.bodyPivot);
  assert.ok(
    Math.abs(shortIdleBox.min.y) < 0.04,
    `Short scaled character feet must remain flush at y=0, got minY=${shortIdleBox.min.y.toFixed(3)}`,
  );

  // Verify ceiling clearance check prevents tall character entering low doorway while allowing short character
  const lowDoorwayCollider: VoxelColliderQuery = {
    isSolidVoxel: (_vx: number, vy: number, vz: number) => {
      if (vy < 0) return true;
      if (vz >= 1 && vy === 2) return true;
      return false;
    },
    getSurfaceElevationAt: () => 0,
  };

  const tallMove = resolveHorizontalWorldStep(
    0,
    0,
    0,
    0.8,
    0,
    tallMetrics.colliderRadius,
    [],
    { radius: 100 },
    lowDoorwayCollider,
    true,
    undefined,
    tallMetrics.standingHeight,
  );
  assert.ok(tallMove.z < 0.65, `Tall character should be blocked by y=2 ceiling, got z=${tallMove.z}`);

  const shortMove = resolveHorizontalWorldStep(
    0,
    0,
    0,
    0.8,
    0,
    shortMetrics.colliderRadius,
    [],
    { radius: 100 },
    lowDoorwayCollider,
    true,
    undefined,
    shortMetrics.standingHeight,
  );
  assert.ok(shortMove.z > 0.75, `Short character should fit under y=2 ceiling, got z=${shortMove.z}`);

  applyPlayerAppearance(player, shortAppearance, PLAYER_RADIUS);
  assert.equal(player.standingHeight, shortMetrics.standingHeight);
  assert.equal(player.movement.radius, shortMetrics.colliderRadius);

  anim.dispose();
  rig.dispose();
  tex.dispose();
});

test('Appearance persistence, legacy v1 migration, SavedWorldPlayerState roundtrip, and NPC preset reuse work cleanly', () => {
  const storage = createMemoryStorage();
  const custom: CharacterAppearanceConfig = {
    version: CHARACTER_APPEARANCE_VERSION,
    baseBodyId: DEFAULT_BASE_BODY_ID,
    hair: { styleId: DEFAULT_BASE_HAIR_ID },
    face: { styleId: DEFAULT_BASE_FACE_ID },
    bodyScale: { heightScale: 1.09, proportionScale: 1.06 },
    starterOutfitId: 'wanderer_starter',
  };

  assert.equal(hasCharacterAppearanceForSeed('seed-alpha', storage), false);
  assert.equal(saveCharacterAppearanceForSeed('seed-alpha', custom, storage), true);
  assert.equal(hasCharacterAppearanceForSeed('seed-alpha', storage), true);

  const loaded = loadCharacterAppearanceForSeed('seed-alpha', storage);
  assert.ok(loaded && areCharacterAppearancesEqual(loaded, serializeCharacterAppearance(custom)));
  const active = loadActiveCharacterAppearance(storage);
  assert.ok(active && areCharacterAppearancesEqual(active, serializeCharacterAppearance(custom)));

  // Legacy v1 save (from deleted provisional options) migrates safely onto base_hair/base_face preserving bodyScale
  const migrated = sanitizeCharacterAppearance({
    version: 1,
    baseBodyId: 'player_teste_modelo',
    skinToneId: 'terracotta_bronze',
    hair: { styleId: 'braided_crown', colorHex: '#2f1f14' },
    face: { faceShape: 'angular_warden', eyeStyle: 'sharp' },
    bodyScale: { heightScale: 1.11, proportionScale: 0.94 },
  });
  assert.equal(migrated.version, CHARACTER_APPEARANCE_VERSION);
  assert.equal(migrated.baseBodyId, DEFAULT_BASE_BODY_ID);
  assert.equal(migrated.hair.styleId, DEFAULT_BASE_HAIR_ID);
  assert.equal(migrated.face.styleId, DEFAULT_BASE_FACE_ID);
  assert.deepEqual(migrated.bodyScale, { heightScale: 1.11, proportionScale: 0.94 });

  // World player save roundtrip includes appearance
  const saveRes = saveWorldPlayerStateWithResult(
    'seed-alpha',
    {
      x: 10,
      y: 20,
      z: 30,
      yaw: 0.5,
      cameraAzimuthDeg: 15,
      hp: 95,
      maxHp: 100,
      alive: true,
      hotbarIndex: 0,
      appearance: custom,
    },
    storage as unknown as Storage,
  );
  assert.equal(saveRes.ok, true);
  const loadedSave = loadWorldPlayerState('seed-alpha', storage as unknown as Storage);
  assert.deepEqual(loadedSave?.appearance, serializeCharacterAppearance(custom));

  clearCharacterAppearanceForSeed('seed-alpha', storage);
  assert.equal(hasCharacterAppearanceForSeed('seed-alpha', storage), false);

  // NPC preset reuse produces valid modular appearance referencing registered base assets
  const tex = new THREE.Texture();
  const npcRig = buildCharacterRig(tex, tex);
  const npcPreset = createNpcAppearancePreset('guard');
  applyCharacterAppearance(npcRig, npcPreset);
  assert.equal(npcRig.activeAppearance?.hair.styleId, DEFAULT_BASE_HAIR_ID);
  assert.equal(npcRig.activeAppearance?.face.styleId, DEFAULT_BASE_FACE_ID);
  assert.deepEqual(npcRig.activeAppearance?.bodyScale, { heightScale: 1.06, proportionScale: 1.08 });

  npcRig.dispose();
  tex.dispose();
});
