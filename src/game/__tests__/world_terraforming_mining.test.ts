import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingManager } from '../building/buildingManager';
import { WORLD_EXPLORATION_CONFIG } from '../core/environmentConfig';
import {
  addItemToBackpack,
  consumeItemFromInventory,
  countItemInInventory,
  createInitialInventory,
  damageEquippedTool,
  moveOrSwapInventorySlots,
  selectHotbarSlot,
} from '../equipment/equipmentSystem';
import {
  analyzeTerrainIntegrityAt,
  cleanupIsolatedTerrainSlivers,
} from '../terrain/terrainIntegrity';
import {
  countAvailableFillMaterials,
  detonateExplosiveAt,
  evaluateToolCompatibility,
  getMaterialMiningProfile,
  performExcavationHit,
  performProgressiveLevelStep,
  TERRAFORMING_TOOL_SPECS,
  TerrainVoxelWorldAccess,
  VoxelDamageTracker,
} from '../terrain/terraformingSystem';
import { WorldDropManager } from '../terrain/worldDropSystem';
import { ChunkStreamingManager, generateVoxelChunkData } from '../world/chunkSystem';
import { evaluateSubterraneanVoxel, prepareChunkSubterraneanFeatures } from '../world/subterraneanGenerator';
import { findVoxelGroundHeight } from '../world/worldCharacterPhysics';
import { CHUNK_SIZE_X, DEFAULT_WORLD_SEED, MIN_WORLD_Y, SECTION_SIZE, VoxelMaterialId } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

class MemoryVoxelWorld implements TerrainVoxelWorldAccess {
  private readonly voxels = new Map<string, VoxelMaterialId>();

  private key(ix: number, iy: number, iz: number): string {
    return `${ix},${iy},${iz}`;
  }

  public fillBox(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    mat: VoxelMaterialId,
  ): void {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          this.voxels.set(this.key(x, y, z), mat);
        }
      }
    }
  }

  public setVoxel(ix: number, iy: number, iz: number, mat: VoxelMaterialId): void {
    if (mat === 0) {
      this.voxels.delete(this.key(ix, iy, iz));
    } else {
      this.voxels.set(this.key(ix, iy, iz), mat);
    }
  }

  public isSolidVoxel(ix: number, iy: number, iz: number): boolean {
    return this.getVoxelMaterialAt(ix, iy, iz) > 1;
  }

  public getVoxelMaterialAt(ix: number, iy: number, iz: number): VoxelMaterialId {
    return this.voxels.get(this.key(ix, iy, iz)) ?? 0;
  }

  public applyVoxelEdit(
    ix: number,
    iy: number,
    iz: number,
    material: VoxelMaterialId,
  ): { modified: boolean; previousMaterial: VoxelMaterialId } {
    const prev = this.getVoxelMaterialAt(ix, iy, iz);
    if (prev === material) return { modified: false, previousMaterial: prev };
    this.setVoxel(ix, iy, iz, material);
    return { modified: true, previousMaterial: prev };
  }

  public excavateVoxelAt(
    ix: number,
    iy: number,
    iz: number,
  ): { modified: boolean; previousMaterial: VoxelMaterialId; flooded?: boolean } {
    const prev = this.getVoxelMaterialAt(ix, iy, iz);
    if (prev <= 1) return { modified: false, previousMaterial: prev, flooded: false };
    const neighbors = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
    ] as const;
    const flooded = neighbors.some(([dx, dy, dz]) => this.getVoxelMaterialAt(ix + dx, iy + dy, iz + dz) === 1);
    this.setVoxel(ix, iy, iz, flooded ? 1 : 0);
    return { modified: true, previousMaterial: prev, flooded };
  }
}

test('1. Shovel vs Pickaxe hardness, efficiency, and tier gating enforce authentic physical mining', () => {
  const shovel = TERRAFORMING_TOOL_SPECS.camp_shovel;
  const reinforcedShovel = TERRAFORMING_TOOL_SPECS.reinforced_shovel;
  const ironPick = TERRAFORMING_TOOL_SPECS.iron_pickaxe;
  const runicPick = TERRAFORMING_TOOL_SPECS.runesteel_pickaxe;

  const soilProf = getMaterialMiningProfile(2); // grass soil
  const rockProf = getMaterialMiningProfile(6); // granite
  const obsidianProf = getMaterialMiningProfile(9); // obsidian (tier 2)
  const amethystProf = getMaterialMiningProfile(21); // amethyst (tier 2)

  assert.ok(
    evaluateToolCompatibility(shovel, soilProf).efficiencyMultiplier >
      evaluateToolCompatibility(ironPick, soilProf).efficiencyMultiplier,
    'Shovel should dig soil faster than pickaxe',
  );
  assert.ok(
    evaluateToolCompatibility(reinforcedShovel, soilProf).efficiencyMultiplier >
      evaluateToolCompatibility(shovel, soilProf).efficiencyMultiplier,
    'Tier 2 shovel should outperform tier 1 shovel',
  );

  // Shovel cannot mine obsidian or crystal
  assert.equal(evaluateToolCompatibility(shovel, obsidianProf).allowed, false);
  assert.equal(evaluateToolCompatibility(shovel, amethystProf).allowed, false);
  assert.ok(evaluateToolCompatibility(shovel, rockProf).efficiencyMultiplier < 0.25);

  // Tier-1 pickaxe blocked on Tier-2 obsidian & amethyst; Tier-2 runic pickaxe succeeds
  assert.equal(evaluateToolCompatibility(ironPick, obsidianProf).allowed, false);
  assert.equal(evaluateToolCompatibility(ironPick, amethystProf).allowed, false);
  assert.equal(evaluateToolCompatibility(runicPick, obsidianProf).allowed, true);
  assert.equal(evaluateToolCompatibility(runicPick, amethystProf).allowed, true);

  const terrain = new MemoryVoxelWorld();
  const tracker = new VoxelDamageTracker();
  terrain.fillBox(0, 8, 0, 2, 12, 2, 2);
  terrain.setVoxel(1, 10, 1, 9);

  // Blocked attempt on obsidian with iron_pickaxe
  const blocked = performExcavationHit(1, 10, 1, ironPick, terrain, tracker);
  assert.equal(blocked.broken, false);
  assert.equal(terrain.getVoxelMaterialAt(1, 10, 1), 9);

  // Progressive breaking of obsidian with runesteel_pickaxe
  let brokenRes = performExcavationHit(1, 10, 1, runicPick, terrain, tracker);
  let strikes = 1;
  while (!brokenRes.broken && strikes < 10) {
    brokenRes = performExcavationHit(1, 10, 1, runicPick, terrain, tracker);
    strikes++;
  }
  assert.equal(brokenRes.broken, true);
  assert.ok(strikes >= 2, 'Obsidian should require multiple strikes to break');
  assert.equal(terrain.getVoxelMaterialAt(1, 10, 1), 0);
  assert.ok(brokenRes.drops.some((d) => d.itemId === 'arcane_shard'));
});

test('2. Deterministic mineral veins (16, 17, 21) scale across depth and seed without breaking determinism', () => {
  const worldA = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const worldB = new WorldGeographicModel('obsidian-ridge-seed-77');
  const lmA = worldA.getSubterraneanLandmarks();
  const lmB = worldB.getSubterraneanLandmarks();

  const sampleRegionCounts = (world: WorldGeographicModel, cxBase: number, czBase: number) => {
    const counts = { ore16: 0, crystal17: 0, amethyst21: 0 };
    const subFeat = prepareChunkSubterraneanFeatures(cxBase, czBase, world.tectonics);
    const x0 = cxBase * CHUNK_SIZE_X;
    const z0 = czBase * CHUNK_SIZE_X;
    for (let z = z0; z < z0 + 16; z += 2) {
      for (let x = x0; x < x0 + 16; x += 2) {
        const geo = world.sampleAt(x + 0.5, z + 0.5);
        const surfY = Math.round(geo.elevation);
        for (let y = -180; y <= -20; y += 4) {
          const ev = evaluateSubterraneanVoxel(
            x,
            y,
            z,
            surfY,
            geo.surfaceMaterial,
            geo.subsurfaceMaterial,
            geo,
            world.tectonics,
            false,
            subFeat,
          );
          if (ev.material === 16) counts.ore16++;
          if (ev.material === 17) counts.crystal17++;
          if (ev.material === 21) counts.amethyst21++;
        }
      }
    }
    return counts;
  };

  const cA1 = sampleRegionCounts(worldA, Math.floor(lmA.grandHall.x / 16), Math.floor(lmA.grandHall.z / 16));
  const cA2 = sampleRegionCounts(worldA, Math.floor(lmA.grandHall.x / 16), Math.floor(lmA.grandHall.z / 16));
  const cB = sampleRegionCounts(worldB, Math.floor(lmB.grandHall.x / 16), Math.floor(lmB.grandHall.z / 16));

  assert.deepEqual(cA1, cA2, 'Subterranean mineral sampling must be 100% deterministic');
  assert.ok(cA1.ore16 + cA1.crystal17 + cA1.amethyst21 > 0, 'Deep strata should contain mineral/crystal veins');
  assert.ok(cB.ore16 + cB.crystal17 + cB.amethyst21 > 0, 'Alternate seed should also generate subterranean veins');
});

test('3. Tool durability depletes with physical strikes and breaks cleanly at zero', () => {
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);
  assert.equal(inv.hotbarStacks[2], null);
  addItemToBackpack(inv, 'camp_shovel', 1);
  assert.equal(
    moveOrSwapInventorySlots(inv, { area: 'backpack', index: 0 }, { area: 'hotbar', index: 2 }).moved,
    true,
  );
  const movedShovel = inv.hotbarStacks[2] as { itemId: string; durability?: number } | null;
  assert.equal(movedShovel?.itemId, 'camp_shovel');
  selectHotbarSlot(inv, 2);

  const initialDur = movedShovel!.durability!;
  const step1 = damageEquippedTool(inv, 5);
  assert.equal(step1.damaged, true);
  assert.equal(step1.broken, false);
  assert.equal(step1.remaining, initialDur - 5);

  const stepBreak = damageEquippedTool(inv, initialDur);
  assert.equal(stepBreak.broken, true);
  assert.equal(stepBreak.remaining, 0);
  assert.equal(inv.hotbarStacks[2], null);
  assert.equal(inv.slots[2], null);
});

test('4. Underground tunnel/cavern excavation protects bedrock, preserves real arches, and cleans tiny slivers', () => {
  const terrain = new MemoryVoxelWorld();
  const tracker = new VoxelDamageTracker();
  const pick = TERRAFORMING_TOOL_SPECS.iron_pickaxe;

  // Solid rock volume with cavern roof above Y=14..16 and floor at Y=10
  terrain.fillBox(-3, 9, -3, 3, 17, 3, 6);

  // Bedrock floor refusal
  const bedrock = performExcavationHit(0, MIN_WORLD_Y + 1, 0, pick, terrain, tracker);
  assert.equal(bedrock.broken, false);
  assert.ok(bedrock.reason?.includes('Rocha-mãe'));

  // Carve a genuine 3x3-wide tunnel opening (x=-1..1, y=11..13) leaving thick 3-voxel roof y=14..16
  for (let z = -2; z <= 2; z++) {
    for (let y = 11; y <= 13; y++) {
      for (let x = -1; x <= 1; x++) {
        terrain.setVoxel(x, y, z, 0);
      }
    }
  }
  const archReport = analyzeTerrainIntegrityAt(0, 12, 0, terrain);
  assert.ok(
    archReport.supportClass === 'cavern_ceiling' || archReport.supportClass === 'tunnel_arch',
    `Expected roof/arch integrity class, got ${archReport.supportClass}`,
  );
  assert.ok(archReport.roofThickness >= 3);

  // Place a detached 1-voxel floating sliver inside the cavity & confirm cleanup removes ONLY sliver, not roof
  terrain.setVoxel(0, 12, 0, 6);
  const cleaned = cleanupIsolatedTerrainSlivers(0, 12, 0, 2, terrain, 2);
  assert.equal(cleaned.length, 1);
  assert.equal(terrain.isSolidVoxel(0, 12, 0), false);
  assert.equal(terrain.isSolidVoxel(0, 14, 0), true, 'Connected cavern roof must remain intact');
});

test('5. Coastal / shoreline excavation automatically floods trench with water (material 1)', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = new THREE.Scene();
  const streamer = new ChunkStreamingManager(world, scene, 1);

  // Build local chunk patch and inject water next to solid bank voxel to verify real ChunkStreamingManager flooding
  const centerCx = 0;
  const centerCz = 0;
  streamer.preloadPatchSync(centerCx * CHUNK_SIZE_X + 8, centerCz * CHUNK_SIZE_X + 8, 1, 12);

  streamer.applyVoxelEdit(8, 12, 8, 1); // Adjacent river/ocean water
  streamer.applyVoxelEdit(9, 12, 8, 3); // Coastal sand bank
  const res = streamer.excavateVoxelAt(9, 12, 8);

  assert.equal(res.modified, true);
  assert.equal(res.flooded, true);
  assert.equal(streamer.getVoxelMaterialAt(9, 12, 8), 1);

  streamer.dispose();
});

test('6. Progressive terrain leveling cuts high voxels and refuses fill without carried materials', () => {
  const terrain = new MemoryVoxelWorld();
  terrain.fillBox(-2, 0, -2, 2, 10, 2, 4);
  // High bump at (0, 11, 0) and depression at (1, 10, 0)
  terrain.setVoxel(0, 11, 0, 4);
  terrain.setVoxel(1, 10, 0, 0);

  const inv = createInitialInventory(); // minimal campaign backpack, NO earth_soil/sand/gravel initially
  // Ensure forged_stone & fill materials are zero
  inv.backpackSlots.fill(null);

  const fillBridge = {
    countAvailable: (id: string) => countItemInInventory(inv, id),
    consume: (id: string, qty: number) => consumeItemFromInventory(inv, id, qty),
    addOrDrop: (id: string, qty: number) => {
      addItemToBackpack(inv, id, qty);
    },
  };

  assert.equal(countAvailableFillMaterials(fillBridge), 0);

  // Step 1: cuts high bump (0, 11, 0) first -> harvests 1 earth_soil
  const stepCut = performProgressiveLevelStep(0, 0, 11, terrain, fillBridge);
  assert.equal(stepCut.worked, true);
  assert.equal(stepCut.action, 'cut');
  assert.equal(terrain.isSolidVoxel(0, 11, 0), false);
  assert.equal(countAvailableFillMaterials(fillBridge), 1);

  // Step 2: uses that 1 harvested earth_soil to fill the hole at (1, 10, 0)
  const stepFill = performProgressiveLevelStep(0, 0, 11, terrain, fillBridge);
  assert.equal(stepFill.worked, true);
  assert.equal(stepFill.action, 'fill');
  assert.equal(terrain.isSolidVoxel(1, 10, 0), true);
  assert.equal(countAvailableFillMaterials(fillBridge), 0);

  // Step 3: create another hole when inventory fill count is 0 -> must refuse filling cleanly
  terrain.setVoxel(-1, 10, 0, 0);
  const stepEmpty = performProgressiveLevelStep(0, 0, 11, terrain, fillBridge);
  assert.equal(stepEmpty.worked, false);
  assert.equal(stepEmpty.action, 'none');
  assert.equal(terrain.isSolidVoxel(-1, 10, 0), false);
});

test('7. WorldDropManager handles drop physics, backpack pickup, and overflow retention when full', () => {
  const drops = new WorldDropManager();
  const inv = createInitialInventory(WORLD_EXPLORATION_CONFIG);

  const d1 = drops.spawnDrop('raw_iron', 3, 5.5, 10.2, 5.5);
  assert.ok(d1);
  assert.equal(drops.drops.length, 1);

  // Step forward past grace period (0.45s) while player stands beside drop
  const collectedEvents = [];
  for (let i = 0; i < 6; i++) {
    collectedEvents.push(
      ...drops.step(
        0.15,
        { x: 5.5, y: 10.0, z: 5.5 },
        undefined,
        (itemId, qty) => addItemToBackpack(inv, itemId, qty),
      ),
    );
  }
  assert.ok(collectedEvents.some((e) => e.itemId === 'raw_iron' && e.quantity === 3));
  assert.equal(drops.drops.length, 0);

  // Fill every backpack slot to capacity so overflow drops must remain on the ground
  for (let i = 0; i < inv.backpackSlots.length; i++) {
    inv.backpackSlots[i] = { itemId: 'forged_stone', quantity: 64 };
  }
  const dOverflow = drops.spawnDrop('arcane_shard', 2, 5.5, 10.2, 5.5);
  assert.ok(dOverflow);
  const fullEvents = drops.step(
    0.6,
    { x: 5.5, y: 10.0, z: 5.5 },
    undefined,
    (itemId, qty) => addItemToBackpack(inv, itemId, qty),
  );
  assert.equal(fullEvents.length, 0);
  assert.equal(drops.drops.length, 1, 'Uncollected overflow drop should stay in world');
});

test('8. Explosives obey blast resistance falloff and 100% protect voxels under modular 3D buildings', () => {
  const terrain = new MemoryVoxelWorld();
  const tracker = new VoxelDamageTracker();

  terrain.fillBox(-4, 6, -4, 4, 12, 4, 4); // soil
  terrain.setVoxel(0, 11, 2, 9); // high blast resistance obsidian near blast edge
  terrain.setVoxel(2, 12, 0, 4); // protected voxel supporting building foundation

  const res = detonateExplosiveAt(
    0.5,
    12.0,
    0.5,
    3.2,
    56,
    terrain,
    tracker,
    (ix, iy, iz) => ix === 2 && iy === 12 && iz === 0,
  );

  assert.ok(res.destroyedCount > 8, 'Blast should excavate nearby soil crater');
  assert.equal(terrain.getVoxelMaterialAt(0, 12, 0), 0, 'Center soil must be destroyed');
  assert.equal(terrain.getVoxelMaterialAt(0, 11, 2), 9, 'Obsidian with high blastResistance resists standard charge');
  assert.equal(terrain.getVoxelMaterialAt(2, 12, 0), 4, 'Building-protected voxel must remain intact');
});

test('9. WorldModificationStore persists voxel edits across sections, vegetation IDs, and localStorage reloads', () => {
  const storage = createMemoryStorage();
  const world1 = new WorldGeographicModel(DEFAULT_WORLD_SEED);

  // Edit high surface section (iy=28 -> cy=1) and deep underground section (iy=-60 -> cy=-4)
  const cx = 1;
  const cz = -2;
  world1.modifications.setVoxelEdit(cx, 1, cz, 4, 12, 6, 0);
  world1.modifications.setVoxelEdit(cx, -4, cz, 4, 4, 6, 17);
  world1.vegetationModifications.markRemoved('veg-tree-991');

  const saved = world1.modifications.saveToStorage(
    world1.getSeed(),
    world1.vegetationModifications.exportRemovedIds(),
    24,
    storage,
  );
  assert.equal(saved, true);
  assert.deepEqual(world1.modifications.getEditedSectionsForChunk(cx, cz), [-4, 1]);

  // Reload into a brand new WorldGeographicModel using same storage
  const world2 = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const loaded = world2.modifications.loadFromStorage(world2.getSeed(), storage);
  assert.ok(loaded);
  assert.equal(loaded.levelTargetY, 24);
  world2.vegetationModifications.importRemovedIds(loaded.removedVegetationIds ?? []);
  assert.equal(world2.vegetationModifications.isRemoved('veg-tree-991'), true);
  assert.deepEqual(world2.modifications.getEditedSectionsForChunk(cx, cz), [-4, 1]);

  // Verify generateVoxelChunkData restores BOTH the surface cut and the deep section edit
  const chunk = generateVoxelChunkData(cx, cz, world2, 24);
  const secSurface = chunk.sections.get(1);
  const secDeep = chunk.sections.get(-4);
  assert.ok(secSurface && secDeep, 'Both edited sections must materialize cleanly on chunk generation');
  const idxSurf = (12 * SECTION_SIZE + 6) * CHUNK_SIZE_X + 4;
  const idxDeep = (4 * SECTION_SIZE + 6) * CHUNK_SIZE_X + 4;
  assert.equal(secSurface.voxels[idxSurf], 0);
  assert.equal(secDeep.voxels[idxDeep], 17);
});

test('10. Modular 3D building system places foundations seamlessly on modified/leveled voxel terrain', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const scene = new THREE.Scene();
  const streamer = new ChunkStreamingManager(world, scene, 1);

  const spawn = world.findCharacterSpawnPoint();
  streamer.preloadPatchSync(spawn.x, spawn.z, 1, spawn.y);

  const targetIx = Math.floor(spawn.x) + 3;
  const targetIz = Math.floor(spawn.z);
  const baseTop = Math.round(findVoxelGroundHeight(targetIx + 0.5, targetIz + 0.5, spawn.y + 4, 0.3, streamer, 0.5));

  // Level a 3x3 pad cleanly at baseTop + 1 by adding compacted earth voxels
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      streamer.applyVoxelEdit(targetIx + dx, baseTop, targetIz + dz, 4);
    }
  }

  const terrainHeightAt = (x: number, z: number, refY: number) =>
    findVoxelGroundHeight(x, z, refY + 4, 0.35, streamer, 0.5);

  const groundY = terrainHeightAt(targetIx + 0.5, targetIz + 0.5, baseTop + 1);
  assert.equal(Math.round(groundY), baseTop + 1);

  const manager = new BuildingManager(WORLD_EXPLORATION_CONFIG);
  manager.enterBuildMode();
  manager.setMaterialStock('wood', 10);
  manager.selectBarSlot(0); // wood_foundation
  const ctx = {
    playerPos: { x: spawn.x, y: spawn.y, z: spawn.z },
    playerRadius: 0.42,
    enemyPos: null,
    enemyRadius: 0,
    cameraYaw: 0,
    obstacles: [],
    bounds: { halfWidth: 5000, halfDepth: 5000, radius: 5000 },
    zones: [],
    terrainHeightAt,
  };
  manager.updateAimAndPreview(
    {
      point: { x: targetIx + 0.5, y: groundY, z: targetIz + 0.5 },
      normal: { x: 0, y: 1, z: 0 },
      distanceToPlayer: 3,
      hitBuildingId: null,
      hitTerrain: true,
    },
    ctx,
  );
  const placeRes = manager.confirmPlacement(ctx);
  assert.equal(placeRes.placed, true);
  assert.ok(placeRes.instance);
  assert.equal(Math.round(placeRes.instance!.position.y), baseTop + 1);

  streamer.dispose();
});
