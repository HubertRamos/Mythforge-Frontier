import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createTerrainAtlasTexturePair,
  TERRAIN_ATLAS_RES,
  TERRAIN_TILE_RES,
} from '../rendering/worldTerrainMaterial';
import {
  ChunkStreamingManager,
  generateVoxelChunkData,
  buildSectionMeshGeometry,
} from '../world/chunkSystem';
import { EcosystemSample } from '../world/ecosystemGenerator';
import { GeoSample } from '../world/geologyGenerator';
import { WaterVolumeSample } from '../world/hydrologyGenerator';
import { DEFAULT_WORLD_SEED, VoxelMaterialId } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import {
  classifySubterraneanVoxel,
  evaluateSurfaceMaterialBlend,
  getAtlasIndexForMaterial,
  WORLD_MATERIAL_PROFILES,
} from '../world/worldMaterialSystem';

function makeGeo(overrides: Partial<GeoSample>): GeoSample {
  return {
    worldX: 120,
    worldZ: 80,
    elevation: 24,
    continentalness: 0.45,
    tectonicStress: 0.12,
    volcanicActivity: 0.05,
    hydrologyPotential: 0.3,
    isHydrothermal: false,
    isOcean: false,
    oceanDepth: 0,
    continentId: 'cont_0',
    continentIndex: 0,
    landform: 'plains',
    surfaceMaterial: 2,
    subsurfaceMaterial: 4,
    ...overrides,
  };
}

function makeEco(overrides: Partial<EcosystemSample>): EcosystemSample {
  return {
    worldX: 120,
    worldZ: 80,
    continentIndex: 0,
    continentArchetype: 'heartland',
    primary: 'temperate_forest',
    secondary: 'grassland',
    ecotoneBlend: 0.2,
    temperature: 0.55,
    moisture: 0.58,
    fertility: 0.65,
    slope: 0.1,
    treeDensity: 0.45,
    understoryDensity: 0.6,
    clearingFactor: 0.3,
    riparianFactor: 0.1,
    groundTint: [0.27, 0.46, 0.22],
    ...overrides,
  };
}

function makeWater(overrides: Partial<WaterVolumeSample>): WaterVolumeSample {
  return {
    hasWater: true,
    waterType: 'ocean',
    surfaceY: 0,
    baseSurfaceY: 0,
    bedY: -8,
    depth: 8,
    salinity: 1.0,
    turbidity: 0.18,
    clarity: 0.82,
    currentX: 0,
    currentY: 0,
    currentZ: 0,
    currentSpeed: 0.15,
    turbulence: 0.08,
    tideOffset: 0,
    isWaterfall: false,
    waterfallDropHeight: 0,
    shoreDistance: 4,
    shallowColor: [0.14, 0.52, 0.58],
    deepColor: [0.04, 0.2, 0.34],
    fogColor: [0.06, 0.24, 0.38],
    ...overrides,
  };
}

test('Material profiles cover all terrestrial, subterranean, and subaquatic VoxelMaterialIds (2..18)', () => {
  for (let mat = 2; mat <= 18; mat++) {
    const profile = WORLD_MATERIAL_PROFILES[mat];
    assert.ok(profile, `Missing material profile for VoxelMaterialId ${mat}`);
    assert.ok(
      profile.atlasIndex >= 0 && profile.atlasIndex <= 15,
      `Atlas index out of bounds for material ${mat}: ${profile.atlasIndex}`,
    );
    assert.equal(getAtlasIndexForMaterial(mat), profile.atlasIndex);
  }
});

test('Procedural 512x512 terrain atlas synthesizes distinct relief and RGB variation across tiles', () => {
  const { albedoAtlas, dataAtlas } = createTerrainAtlasTexturePair(4);
  assert.equal(albedoAtlas.image.width, TERRAIN_ATLAS_RES);
  assert.equal(albedoAtlas.image.height, TERRAIN_ATLAS_RES);
  assert.equal(dataAtlas.image.width, TERRAIN_ATLAS_RES);

  const albedoBytes = albedoAtlas.image.data as Uint8Array;
  const dataBytes = dataAtlas.image.data as Uint8Array;

  const meanTileColor = (tileIdx: number) => {
    const col = tileIdx % 4;
    const row = Math.floor(tileIdx / 4);
    const ox = col * TERRAIN_TILE_RES;
    const oy = row * TERRAIN_TILE_RES;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let minN = 255;
    let maxN = 0;
    let count = 0;
    for (let y = 0; y < TERRAIN_TILE_RES; y += 2) {
      for (let x = 0; x < TERRAIN_TILE_RES; x += 2) {
        const px = ((oy + y) * TERRAIN_ATLAS_RES + (ox + x)) * 4;
        sr += albedoBytes[px];
        sg += albedoBytes[px + 1];
        sb += albedoBytes[px + 2];
        const nx = dataBytes[px];
        if (nx < minN) minN = nx;
        if (nx > maxN) maxN = nx;
        count++;
      }
    }
    return {
      r: sr / count,
      g: sg / count,
      b: sb / count,
      normalSpan: maxN - minN,
    };
  };

  const grass = meanTileColor(getAtlasIndexForMaterial(2));
  const sand = meanTileColor(getAtlasIndexForMaterial(3));
  const cobble = meanTileColor(getAtlasIndexForMaterial(13));
  const crystal = meanTileColor(getAtlasIndexForMaterial(17));

  assert.ok(grass.normalSpan > 25, `Grass tile needs normal relief, span=${grass.normalSpan}`);
  assert.ok(cobble.normalSpan > 45, `Cobble tile needs strong normal relief, span=${cobble.normalSpan}`);
  assert.ok(sand.r > grass.r, 'Sand tile should be warmer/brighter than grass');
  assert.ok(
    crystal.b > crystal.r && crystal.g > crystal.r && crystal.normalSpan > 25,
    'Crystal tile should carry blue-cyan crystal accents and surface relief',
  );

  albedoAtlas.dispose();
  dataAtlas.dispose();
});

test('Environmental & geological blending transitions naturally across turf, cliff rock, snow, wetlands, and subaquatic zones', () => {
  const flatGrass = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: 22 }),
    makeEco({ primary: 'grassland', moisture: 0.45, groundTint: [0.42, 0.57, 0.26] }),
    0.05,
    null,
    42,
  );
  assert.equal(flatGrass.primary, 2);

  const cliffFace = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: 48 }),
    makeEco({ primary: 'temperate_forest' }),
    0.72,
    null,
    42,
  );
  assert.ok(cliffFace.primary === 5 || cliffFace.primary === 6, 'Steep cliffs must expose rock strata');

  const alpineSummit = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: 184 }),
    makeEco({ primary: 'alpine_tundra' }),
    0.12,
    null,
    42,
  );
  assert.equal(alpineSummit.primary, 7, 'Gentle high alpine peak should blend into snow');

  const marsh = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: 2.0, surfaceMaterial: 12 }),
    makeEco({ primary: 'wetland', moisture: 0.92 }),
    0.04,
    makeWater({ waterType: 'marsh', depth: 0.6, salinity: 0.05 }),
    42,
  );
  assert.equal(marsh.primary, 12, 'Wetland/marsh must select mud/peat material');
  assert.equal(marsh.wetness, 1.0);

  const shallowReef = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: -6, isOcean: true }),
    makeEco({ primary: 'coastal_dunes' }),
    0.38,
    makeWater({ waterType: 'ocean', depth: 6, salinity: 1.0 }),
    42,
  );
  assert.ok(
    shallowReef.primary === 18 || shallowReef.secondary === 18,
    'Shallow rocky coastal seabed must expose reef/algae rock material',
  );

  const riverBed = evaluateSurfaceMaterialBlend(
    makeGeo({ elevation: 12 }),
    makeEco({ primary: 'temperate_forest' }),
    0.2,
    makeWater({ waterType: 'river', depth: 2.2, salinity: 0, currentSpeed: 1.8 }),
    42,
  );
  assert.ok(
    riverBed.primary === 13 || riverBed.secondary === 13,
    'Fast river bed must expose fluvial cobble/gravel',
  );
});

test('Subterranean voxel classification reveals layered limestone, granite, deep slate, mineral ore veins, and cavern crystals', () => {
  const geo = {
    volcanicActivity: 0.08,
    isOcean: false,
    landform: 'mountain_range' as const,
    tectonicStress: 0.45,
  };
  const found = new Set<VoxelMaterialId>();
  for (let x = 0; x < 32; x++) {
    for (let z = 0; z < 32; z++) {
      for (let d = 1; d <= 20; d++) {
        const mat = classifySubterraneanVoxel(x, 90 - d, z, 90, 2, 4, geo, 1337);
        found.add(mat);
      }
    }
  }
  assert.ok(found.has(4), 'Subsoil should appear immediately below turf');
  assert.ok(found.has(6) || found.has(5), 'Sedimentary/granite rock strata expected underground');
  assert.ok(found.has(15), 'Deep slate bedrock expected at depth');
  assert.ok(found.has(16), 'Subterranean mineral ore veins expected at depth >= 6m');
  assert.ok(found.has(17), 'Bioluminescent cavern crystal crusts expected at depth >= 12m');
});

test('Chunk mesh generation emits aTerrainData and ChunkStreamingManager excavation persists & rebuilds exposed interior faces cleanly', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const continent = world.tectonics.continents[0];
  const wx = Math.round(continent.centerX);
  const wz = Math.round(continent.centerZ);
  const cx = Math.floor(wx / 16);
  const cz = Math.floor(wz / 16);

  const chunk = generateVoxelChunkData(cx, cz, world);
  let checkedGeo = false;
  for (const sec of chunk.sections.values()) {
    const geo = buildSectionMeshGeometry(chunk, sec, world);
    if (geo) {
      assert.ok(geo.getAttribute('position'), 'Missing position attribute');
      assert.ok(geo.getAttribute('normal'), 'Missing normal attribute');
      assert.ok(geo.getAttribute('color'), 'Missing color attribute');
      const td = geo.getAttribute('aTerrainData');
      assert.ok(td, 'Missing packed aTerrainData attribute');
      assert.equal(td.itemSize, 4);
      geo.dispose();
      checkedGeo = true;
      break;
    }
  }
  assert.ok(checkedGeo, 'Expected at least one meshed section on continent center');

  // Test real-time voxel excavation on border (lx === 0) and cross-chunk neighbor mesh refresh
  const scene = new THREE.Scene();
  const mgr = new ChunkStreamingManager(world, scene);
  const borderIx = cx * 16;
  const borderIz = cz * 16 + 4;
  mgr.preloadPatchSync(borderIx, borderIz, 1);

  const sy = Math.round(world.getElevationAt(borderIx + 0.5, borderIz + 0.5));
  assert.equal(mgr.isSolidVoxel(borderIx, sy, borderIz), true);

  const res = mgr.excavateVoxelAt(borderIx, sy, borderIz);
  assert.equal(res.modified, true, 'Excavating solid surface voxel should succeed');
  assert.equal(mgr.isSolidVoxel(borderIx, sy, borderIz), false, 'Excavated voxel must immediately become non-solid');
  assert.ok(res.exposedMaterials.length >= 1, 'Excavating must expose subsurface materials beneath/beside');

  // Verify edit is persisted in WorldModificationStore even after unload/reload
  mgr.dispose();
  const mgr2 = new ChunkStreamingManager(world, new THREE.Scene());
  mgr2.preloadPatchSync(borderIx, borderIz, 1);
  assert.equal(mgr2.isSolidVoxel(borderIx, sy, borderIz), false, 'Persisted excavation must survive chunk reload');
  mgr2.dispose();
});

test('Terrain shader prevents mipmap wrap seams with textureGrad and preserves ±X/±Z triplanar normal axes', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const matSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/game/rendering/worldTerrainMaterial.ts'),
    'utf8',
  );
  assert.ok(
    matSource.includes('textureGrad(uAlbedoAtlas, uvP, dUvDx, dUvDy)'),
    'Albedo atlas must sample via textureGrad with continuous dFdx/dFdy derivatives to eliminate 6.25m wrap seam lines',
  );
  assert.ok(
    matSource.includes('textureGrad(uDataAtlas, uvP, dUvDx, dUvDy)'),
    'Data atlas must sample via textureGrad to eliminate wrap seam normal/AO artifacts',
  );
  assert.ok(
    matSource.includes('useXFace') &&
      matSource.includes('vec3(0.0, tNorm.y, tNorm.x)') &&
      matSource.includes('vec3(tNorm.x, tNorm.y, 0.0)'),
    'Triplanar normal perturbation must map tangent XY onto ±X (ZY) and ±Z (XY) vertical wall axes',
  );
});

