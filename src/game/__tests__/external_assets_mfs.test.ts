import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  EXTERNAL_ASSET_REGISTRY,
  getExternalAssetById,
  getExternalAssetByVisualId,
  listExternalAssetsByCategory,
  upsertExternalAssetRecord,
} from '../assets/assetRegistry';
import { OFFICIAL_ASSET_DIRECTORIES } from '../assets/assetTypes';
import { externalAssetLoader } from '../assets/externalAssetLoader';
import { compileMfsToObject3D } from '../assets/mfsGeometryCompiler';
import { parseMfsText } from '../assets/mfsParser';
import {
  commandUseEquippedConsumable,
  createPlayerCharacter,
} from '../character/playerCharacter';
import {
  DEFAULT_TEST_ARENA_CONFIG,
  WORLD_EXPLORATION_CONFIG,
} from '../core/environmentConfig';
import {
  addItemToBackpack,
  countItemInInventory,
  createInitialInventory,
  moveOrSwapInventorySlots,
  selectHotbarSlot,
} from '../equipment/equipmentSystem';
import {
  configureConsumableItemEffect,
  getItemDefinition,
  resolveConsumableHealAmount,
} from '../inventory/itemRegistry';
import {
  buildCharacterRig,
  syncRigHeldExternalItem,
} from '../rendering/characterModel';
import { WorldTerraformingRenderer } from '../rendering/worldTerraformingRenderer';

const ROOT_DIR = process.cwd();
const ORIGINAL_MFS = path.join(ROOT_DIR, 'pocao_teste.mfs');
const ARCHIVED_MFS = path.join(
  ROOT_DIR,
  'public/assets/models/items/consumables/healing-potion/pocao_teste.mfs',
);
const CONVERTED_GLB = path.join(
  ROOT_DIR,
  'public/assets/models/items/consumables/healing-potion/pocao_teste.glb',
);
const CATALOG_JSON = path.join(ROOT_DIR, 'public/assets/models/asset-catalog.json');

test('Official asset directory hierarchy and untouched pocao_teste files exist', () => {
  for (const rel of OFFICIAL_ASSET_DIRECTORIES) {
    const dirPath = path.join(ROOT_DIR, 'public/assets/models', rel);
    assert.ok(fs.existsSync(dirPath), `Missing official asset directory: ${dirPath}`);
  }
  assert.ok(fs.existsSync(ORIGINAL_MFS), 'Root pocao_teste.mfs must exist');
  assert.ok(fs.existsSync(ARCHIVED_MFS), 'Archived pocao_teste.mfs must exist');
  assert.ok(fs.existsSync(CONVERTED_GLB), 'Converted pocao_teste.glb must exist');
  assert.ok(fs.existsSync(CATALOG_JSON), 'asset-catalog.json must exist');

  const origBuf = fs.readFileSync(ORIGINAL_MFS);
  const archBuf = fs.readFileSync(ARCHIVED_MFS);
  assert.equal(
    Buffer.compare(origBuf, archBuf),
    0,
    'Archived .mfs must be an exact untouched copy of pocao_teste.mfs',
  );
});

test('parseMfsText expands w/h/d boxes and extracts exact pocao_teste dimensions, palette, and material', () => {
  const raw = fs.readFileSync(ARCHIVED_MFS, 'utf8');
  const parsed = parseMfsText(raw);

  assert.equal(parsed.format, 'MYTHFORGE_MFS');
  assert.equal(parsed.version, '1.2.0');
  assert.equal(parsed.sourceBoxCount, 144);
  assert.equal(parsed.expandedVoxels.length, 184);
  assert.equal(parsed.baseUnitCm, 0.8);
  assert.equal(parsed.voxelSizeMeters, 0.008);
  assert.deepEqual(
    {
      width: parsed.boundsVoxels.width,
      height: parsed.boundsVoxels.height,
      depth: parsed.boundsVoxels.depth,
    },
    { width: 10, height: 6, depth: 10 },
  );
  assert.deepEqual(parsed.dimensionsMeters, { width: 0.08, height: 0.048, depth: 0.08 });
  assert.deepEqual(parsed.paletteHex.sort(), ['#b91c1c', '#f1f5f9']);
  assert.equal(parsed.materials.mat_matte_clay?.opacity, 0.8);
  assert.equal(parsed.materials.mat_matte_clay?.roughness, 0.72);
  assert.equal(parsed.materials.mat_matte_clay?.metalness, 0.04);
});

test('compileMfsToObject3D preserves bottom-center pivot, translucent material, liquid layer ordering, and GLB roundtrip', async () => {
  const raw = fs.readFileSync(ARCHIVED_MFS, 'utf8');
  const parsed = parseMfsText(raw);
  const compiled = compileMfsToObject3D(parsed);

  assert.equal(compiled.stats.voxelCount, 184);
  assert.equal(compiled.stats.meshCount, 2, 'Expected inner crimson liquid mesh + translucent outer chalice mesh');

  const box = new THREE.Box3().setFromObject(compiled.group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  assert.ok(Math.abs(box.min.y) < 1e-6, `Expected bottom-center min.y === 0, got ${box.min.y}`);
  assert.ok(Math.abs(center.x) < 1e-6, `Expected centered X, got ${center.x}`);
  assert.ok(Math.abs(center.z) < 1e-6, `Expected centered Z, got ${center.z}`);
  assert.ok(Math.abs(size.x - 0.08) < 1e-5);
  assert.ok(Math.abs(size.y - 0.048) < 1e-5);
  assert.ok(Math.abs(size.z - 0.08) < 1e-5);

  const renderOrders = compiled.group.children.map((c) => c.renderOrder);
  assert.deepEqual(renderOrders, [1, 2]);

  // Verify GLB file parses back via GLTFLoader with preserved opacity & dimensions
  const glbBuf = fs.readFileSync(CONVERTED_GLB);
  const ab = glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength);
  const gltf = await new GLTFLoader().parseAsync(ab, '');
  let glbMeshCount = 0;
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    glbMeshCount++;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    assert.equal(mat.transparent, true);
    assert.ok(Math.abs(mat.opacity - 0.8) < 1e-3);
  });
  assert.equal(glbMeshCount, 2);

  compiled.dispose();
});

test('Asset Registry lookups and deduplication keep single authoritative entries', () => {
  const byId = getExternalAssetById('healing_potion_test');
  const byVisual = getExternalAssetByVisualId('pocao_teste');
  assert.ok(byId);
  assert.equal(byId?.id, byVisual?.id);
  assert.equal(byId?.category, 'items');
  assert.equal(byId?.subcategory, 'consumables');

  const itemsList = listExternalAssetsByCategory('items', 'consumables');
  assert.ok(itemsList.some((r) => r.id === 'healing_potion_test'));

  const clonedRegistry = { ...EXTERNAL_ASSET_REGISTRY };
  const updateRes = upsertExternalAssetRecord(
    { ...byId!, version: '1.0.1' },
    clonedRegistry,
  );
  assert.equal(updateRes.action, 'updated');
  assert.equal(Object.keys(clonedRegistry).length, Object.keys(EXTERNAL_ASSET_REGISTRY).length);
});

test('ITEM_REGISTRY registers healing_potion_test with configurable effect and preserves empty-handed campaign start', () => {
  const def = getItemDefinition('healing_potion_test');
  assert.ok(def);
  assert.equal(def?.category, 'consumable');
  assert.equal(def?.subcategory, 'potion');
  assert.equal(def?.externalAssetId, 'healing_potion_test');
  assert.equal(def?.consumableEffect?.configurable, true);
  assert.equal(resolveConsumableHealAmount(def), null);

  // Campaign world starts empty-handed
  const campaignInv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  assert.equal(countItemInInventory(campaignInv, 'healing_potion_test'), 0);

  // Sandbox Arena starts with healing_potion_test ready for inspection/testing
  const arenaInv = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
  assert.equal(countItemInInventory(arenaInv, 'healing_potion_test'), 2);

  // Unconfigured consumable must NOT invent HP numbers or waste stack
  const player = createPlayerCharacter({ x: 0, z: 0 }, 0, 0.36, [], WORLD_EXPLORATION_CONFIG);
  player.hp = 60;
  addItemToBackpack(player.inventory, 'healing_potion_test', 2);
  moveOrSwapInventorySlots(
    player.inventory,
    { area: 'backpack', index: 0 },
    { area: 'hotbar', index: 0 },
  );
  selectHotbarSlot(player.inventory, 0);

  const unconfUse = commandUseEquippedConsumable(player);
  assert.equal(unconfUse.used, false);
  assert.equal(unconfUse.unconfiguredEffect, true);
  assert.equal(player.hp, 60);
  assert.equal(countItemInInventory(player.inventory, 'healing_potion_test'), 2);

  // Once configured explicitly, it consumes cleanly and restores the configured amount
  try {
    configureConsumableItemEffect('healing_potion_test', 25);
    const confUse = commandUseEquippedConsumable(player);
    assert.equal(confUse.used, true);
    assert.equal(confUse.healedAmount, 25);
    assert.equal(player.hp, 85);
    assert.equal(countItemInInventory(player.inventory, 'healing_potion_test'), 1);
  } finally {
    configureConsumableItemEffect('healing_potion_test', null);
  }
});

test('CharacterRig and WorldTerraformingRenderer render real 3D pocao_teste asset when loaded', () => {
  const raw = fs.readFileSync(ARCHIVED_MFS, 'utf8');
  const compiled = compileMfsToObject3D(parseMfsText(raw));
  externalAssetLoader.registerTemplate('healing_potion_test', compiled.group);

  const tex = new THREE.Texture();
  const rig = buildCharacterRig(tex, tex);
  assert.equal(rig.heldExternalItemPivot.visible, false);

  const attached = syncRigHeldExternalItem(rig, 'healing_potion_test');
  assert.equal(attached, true);
  assert.equal(rig.heldExternalItemPivot.visible, true);
  assert.ok(rig.heldExternalItemPivot.children.length > 0);

  const scene = new THREE.Scene();
  const renderer = new WorldTerraformingRenderer(scene);
  renderer.sync(
    1.0,
    null,
    [
      {
        id: 1,
        itemId: 'healing_potion_test',
        quantity: 1,
        x: 2,
        y: 1,
        z: 3,
        vx: 0,
        vy: 0,
        vz: 0,
        bobPhase: 0,
        age: 0,
        maxAge: 300,
        grounded: true,
      },
    ],
    [],
  );

  let foundExternalDropMesh = false;
  scene.traverse((obj) => {
    if (obj.userData?.externalAssetId === 'healing_potion_test' && obj.visible) {
      foundExternalDropMesh = true;
    }
  });
  assert.equal(foundExternalDropMesh, true, 'WorldTerraformingRenderer must render 3D external asset for dropped pocao_teste');

  renderer.dispose();
  rig.dispose();
  tex.dispose();
  compiled.dispose();
});
