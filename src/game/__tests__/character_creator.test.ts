import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { parseMfsText } from '../assets/mfsParser';
import {
  CHARACTER_EYE_COLORS,
  CHARACTER_EYE_STYLES,
  CHARACTER_EYEBROW_STYLES,
  CHARACTER_FACE_SHAPES,
  CHARACTER_FACIAL_DETAILS,
  CHARACTER_HAIR_COLORS,
  CHARACTER_HAIR_STYLES,
  CHARACTER_MOUTH_STYLES,
  CHARACTER_NOSE_STYLES,
  CHARACTER_SKIN_TONES,
  CharacterAppearanceConfig,
  computeScaledPlayerMetrics,
  createDefaultCharacterAppearance,
  createNpcAppearancePreset,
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

const CANONICAL_MFS_PATH = path.join(
  process.cwd(),
  'public',
  ACTIVE_PLAYER_VISUAL_CONFIG.modelPath.replace(/^\/+/, ''),
);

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

test('Hair styles (all 6 including none) mount modularly to hairSocket, preserve cardinal normals, and hide under helmets', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex, { parsedMfs: parsed });

  for (const styleSpec of CHARACTER_HAIR_STYLES) {
    const cfg = createDefaultCharacterAppearance();
    cfg.hair = { styleId: styleSpec.id, colorHex: CHARACTER_HAIR_COLORS[2].hex };
    applyCharacterAppearance(rig, cfg);

    if (styleSpec.id === 'none') {
      assert.equal(rig.hairSocket.children.length, 0);
      assert.equal(rig.hairSocket.visible, false);
    } else {
      assert.ok(
        rig.hairSocket.children.length >= 1,
        `Hair style ${styleSpec.id} must attach geometry to hairSocket`,
      );
      assert.equal(rig.hairSocket.visible, true);
      assert.ok(assertCardinalNormals(rig.hairSocket) >= 1);
    }
  }

  // Helmet equips -> hides hairSocket to avoid clipping; unequipping restores it
  const styledCfg = createDefaultCharacterAppearance();
  styledCfg.hair.styleId = 'long_flowing';
  applyCharacterAppearance(rig, styledCfg);
  assert.equal(rig.hairSocket.visible, true);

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

  rig.dispose();
  tex.dispose();
});

test('All face shapes, eyes, eyebrows, noses, mouths, details, and skin tones apply cleanly without altering tunic colors', () => {
  const raw = fs.readFileSync(CANONICAL_MFS_PATH, 'utf8');
  const parsed = parseMfsText(raw);
  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex, { parsedMfs: parsed });

  const torsoColAttr = rig.torsoMesh.geometry.getAttribute('color');
  const torsoInitialSnapshot = Array.from(torsoColAttr.array as Float32Array);

  for (let i = 0; i < CHARACTER_FACE_SHAPES.length; i++) {
    const cfg = createDefaultCharacterAppearance();
    cfg.skinToneId = CHARACTER_SKIN_TONES[i % CHARACTER_SKIN_TONES.length].id;
    cfg.face = {
      faceShape: CHARACTER_FACE_SHAPES[i].id,
      eyeStyle: CHARACTER_EYE_STYLES[i % CHARACTER_EYE_STYLES.length].id,
      eyeColorHex: CHARACTER_EYE_COLORS[i % CHARACTER_EYE_COLORS.length].hex,
      eyebrowStyle: CHARACTER_EYEBROW_STYLES[i % CHARACTER_EYEBROW_STYLES.length].id,
      noseStyle: CHARACTER_NOSE_STYLES[i % CHARACTER_NOSE_STYLES.length].id,
      mouthStyle: CHARACTER_MOUTH_STYLES[i % CHARACTER_MOUTH_STYLES.length].id,
      facialDetail: CHARACTER_FACIAL_DETAILS[i % CHARACTER_FACIAL_DETAILS.length].id,
    };
    applyCharacterAppearance(rig, cfg);

    assert.ok(rig.faceSocket.children.length >= 1, 'Face mesh must be mounted in faceSocket');
    assert.ok(assertCardinalNormals(rig.faceSocket) >= 1);
  }

  // Verify non-skin starter outfit (torso tunic) colors remained completely untouched
  const torsoAfterSnapshot = Array.from(
    rig.torsoMesh.geometry.getAttribute('color').array as Float32Array,
  );
  assert.deepEqual(torsoAfterSnapshot, torsoInitialSnapshot);

  // Verify procedural fallback rig also supports appearance cleanly
  const fallbackRig = buildCharacterRig(tex, tex, {
    appearance: createDefaultCharacterAppearance(),
  });
  assert.equal(fallbackRig.modelSource, 'procedural_fallback');
  assert.ok(fallbackRig.faceSocket.children.length >= 1);
  assert.ok(fallbackRig.hairSocket.children.length >= 1);

  fallbackRig.dispose();
  rig.dispose();
  tex.dispose();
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

  // Ground contact test across animations on MFS rig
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

  // Also verify min heightScale (0.88) keeps feet flush at y=0 in idle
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

  // Verify 1P interior/workbench visibility hides headGroup + hairSocket + faceSocket cleanly
  setCharacterFirstPersonVisibility(rig, 'first_person_workbench', 1.0);
  assert.equal(rig.headGroup.visible, false);
  setCharacterFirstPersonVisibility(rig, 'third_person', 0);
  assert.equal(rig.headGroup.visible, true);
  assert.equal(rig.hairSocket.visible, true);
  assert.equal(rig.faceSocket.visible, true);

  // Verify ceiling clearance check prevents tall character entering low 2.00m doorway while allowing short character
  // Floor solid at y=-1 (top=0), low ceiling solid at y=2 (blocks y in [2..3))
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
  // standingHeight = 2.109 -> probeY = 2.069 hits voxel at vy=2!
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
  // standingHeight = 1.628 -> fits smoothly under y=2 ceiling!
  assert.ok(shortMove.z > 0.75, `Short character should fit under y=2 ceiling, got z=${shortMove.z}`);

  // Runtime player appearance update synchronizes metrics cleanly
  applyPlayerAppearance(player, shortAppearance, PLAYER_RADIUS);
  assert.equal(player.standingHeight, shortMetrics.standingHeight);
  assert.equal(player.movement.radius, shortMetrics.colliderRadius);

  anim.dispose();
  rig.dispose();
  tex.dispose();
});

test('Appearance persistence (per-seed + active + SavedWorldPlayerState) and NPC reuse work cleanly', () => {
  const storage = createMemoryStorage();
  const custom: CharacterAppearanceConfig = {
    version: 1,
    baseBodyId: 'player_teste_modelo',
    skinToneId: 'terracotta_bronze',
    hair: { styleId: 'braided_crown', colorHex: CHARACTER_HAIR_COLORS[3].hex },
    face: {
      faceShape: 'angular_warden',
      eyeStyle: 'sharp',
      eyeColorHex: CHARACTER_EYE_COLORS[4].hex,
      eyebrowStyle: 'stern',
      noseStyle: 'aquiline',
      mouthStyle: 'confident_smirk',
      facialDetail: 'war_paint',
    },
    bodyScale: { heightScale: 1.09, proportionScale: 1.06 },
    starterOutfitId: 'wanderer_starter',
  };

  assert.equal(hasCharacterAppearanceForSeed('seed-alpha', storage), false);
  assert.equal(saveCharacterAppearanceForSeed('seed-alpha', custom, storage), true);
  assert.equal(hasCharacterAppearanceForSeed('seed-alpha', storage), true);

  const loaded = loadCharacterAppearanceForSeed('seed-alpha', storage);
  assert.deepEqual(loaded, serializeCharacterAppearance(custom));
  assert.deepEqual(loadActiveCharacterAppearance(storage), serializeCharacterAppearance(custom));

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

  // NPC reuse via createNpcAppearancePreset + applyCharacterAppearance
  const tex = new THREE.Texture();
  const npcRig = buildCharacterRig(tex, tex);
  const npcPreset = createNpcAppearancePreset('guard', { skinToneId: 'deep_ebony' });
  applyCharacterAppearance(npcRig, npcPreset);
  assert.equal(npcRig.activeAppearance?.skinToneId, 'deep_ebony');
  assert.equal(npcRig.activeAppearance?.hair.styleId, 'cropped_crest');
  assert.ok(npcRig.hairSocket.children.length >= 1);
  assert.ok(npcRig.faceSocket.children.length >= 1);

  npcRig.dispose();
  tex.dispose();
});
