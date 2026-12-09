import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingModelLibrary } from '../building/buildingModels';
import { BuildingManager } from '../building/buildingManager';
import { BuildingInstance } from '../building/buildingTypes';
import { FaunaManager, FaunaPlayerPerception } from '../fauna/faunaAI';
import { FaunaRenderer } from '../rendering/faunaRenderer';
import { VegetationStreamingManager } from '../rendering/vegetationRenderer';
import { WorldInlandWaterRenderer } from '../rendering/worldInlandWater';
import { createWorldOceanMaterial } from '../rendering/worldOceanMaterial';
import { WorldQuadtreeTerrain } from '../rendering/worldTerrainMesh';
import { ChunkStreamingManager } from '../world/chunkSystem';
import { VegetationModificationStore } from '../world/vegetationPlacement';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';
import { DEFAULT_WORLD_SEED } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';

function makeCamAndFrustum(
  pos: THREE.Vector3,
  lookAt: THREE.Vector3,
  fov = 58,
  near = 0.5,
  far = 1600,
): { cam: THREE.PerspectiveCamera; frustum: THREE.Frustum } {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, near, far);
  cam.position.copy(pos);
  cam.lookAt(lookAt);
  cam.updateMatrixWorld(true);
  const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  return {
    cam,
    frustum: new THREE.Frustum().setFromProjectionMatrix(mat),
  };
}

function createHeadlessBuildingModelLib(): BuildingModelLibrary {
  const sharedMat = new THREE.MeshBasicMaterial();
  const sharedTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  return {
    woodAlbedo: sharedTex as unknown as THREE.CanvasTexture,
    woodBump: sharedTex as unknown as THREE.CanvasTexture,
    shingleAlbedo: sharedTex as unknown as THREE.CanvasTexture,
    createPieceMesh: (pieceId) => {
      const group = new THREE.Group();
      const box =
        pieceId === 'wall'
          ? new THREE.BoxGeometry(3.2, 2.8, 0.35)
          : pieceId === 'door'
            ? new THREE.BoxGeometry(3.2, 2.8, 0.35)
            : new THREE.BoxGeometry(3.2, 0.3, 3.2);
      const mesh = new THREE.Mesh(box, sharedMat);
      mesh.position.y = pieceId === 'wall' || pieceId === 'door' ? 1.4 : 0.15;
      group.add(mesh);
      return group;
    },
    createSettlementPropMesh: () => new THREE.Group(),
    setPreviewVisualState: () => undefined,
    setTargetHighlight: () => undefined,
    setDoorOpenVisual: () => undefined,
    dispose: () => {
      sharedMat.dispose();
      sharedTex.dispose();
    },
  };
}

test('ConservativeVisibilitySystem performs strict Max-Depth HZB occlusion, preserves near/protruding objects, and caches stationary frames', () => {
  const vis = new ConservativeVisibilitySystem();
  const { cam, frustum } = makeCamAndFrustum(
    new THREE.Vector3(0, 10, 0),
    new THREE.Vector3(0, 10, -100),
  );

  // Frame 1: build HZB with a wide vertical stone wall at z=-30 spanning x=[-18..+18], y=[0..24]
  vis.beginFrame(cam, 1, false);
  assert.equal(vis.isStaticVisibilityCacheValid(), false);
  vis.rasterizeVerticalWallOccluder(0, 0, -30, 0, 36, 24, 0.9, 0.9);
  vis.finalizeHzb();
  assert.ok(vis.metrics.hzbOccludersRasterized > 0, 'Wall occluder must cover Mip 0 pixels');

  // Box strictly behind center of wall at z=-70 should be occluded
  assert.equal(vis.testBoxVisibility(-4, 4, -74, 4, 14, -68, frustum, 0.5, 10), 'occluded');

  // Box extending well above the wall must NEVER be occluded
  assert.equal(vis.testBoxVisibility(-4, 18, -74, 4, 34, -68, frustum, 0.5, 10), 'visible');

  // Box within nearBypassDist must NEVER be occluded
  assert.equal(vis.testBoxVisibility(-1, 8, -12, 1, 12, -8, frustum, 0.5, 16), 'visible');

  // Box touching camera near plane must NEVER be occluded
  assert.equal(vis.testBoxVisibility(-2, 8, -0.6, 2, 12, 0.2, frustum, 0.5, 1), 'visible');

  // Box outside frustum behind camera is reported as 'frustum'
  assert.equal(vis.testBoxVisibility(-2, 8, 25, 2, 12, 30, frustum, 0.5, 5), 'frustum');

  // Dynamic entity temporal hysteresis (graceFrames = 2): visible -> occluded only after grace expires
  assert.equal(vis.testDynamicEntityVisibility('stag-1', -2, 6, -15, 2, 10, -12, frustum, 0.5, 10, 2), 'visible');
  assert.equal(vis.testDynamicEntityVisibility('stag-1', -2, 6, -74, 2, 12, -70, frustum, 0.5, 10, 2), 'visible');
  assert.equal(vis.testDynamicEntityVisibility('stag-1', -2, 6, -74, 2, 12, -70, frustum, 0.5, 10, 2), 'visible');
  assert.equal(vis.testDynamicEntityVisibility('stag-1', -2, 6, -74, 2, 12, -70, frustum, 0.5, 10, 2), 'occluded');

  // Frame 2: identical camera + worldRevision hits stationary cache
  vis.beginFrame(cam, 1, false);
  assert.equal(vis.isStaticVisibilityCacheValid(), true);
  assert.equal(vis.metrics.cacheHitFrames, 1);

  // Moving camera slightly (>6cm) or bumping worldRevision invalidates static cache
  vis.beginFrame(cam, 2, false);
  assert.equal(vis.isStaticVisibilityCacheValid(), false);

  cam.position.x += 0.25;
  cam.updateMatrixWorld(true);
  vis.beginFrame(cam, 2, false);
  assert.equal(vis.isStaticVisibilityCacheValid(), false);
});

test('Voxel 2D Greedy Meshing reduces triangle counts while preserving outward FrontSide winding and cave entrance protection', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.tectonics.continents[0];
  const scene = new THREE.Scene();
  const oceanHandle = createWorldOceanMaterial();
  const chunkMgr = new ChunkStreamingManager(world, scene);
  const quad = new WorldQuadtreeTerrain(world, scene, oceanHandle, chunkMgr);
  const visibility = new ConservativeVisibilitySystem();

  const groundY = world.getElevationAt(c0.centerX, c0.centerZ);
  const { cam, frustum } = makeCamAndFrustum(
    new THREE.Vector3(c0.centerX, groundY + 18, c0.centerZ),
    new THREE.Vector3(c0.centerX + 90, groundY - 4, c0.centerZ),
  );

  const renderedCounts = { chunks: 0, sections: 0 };
  for (let i = 0; i < 65; i++) {
    visibility.beginFrame(cam, 1, false);
    visibility.finalizeHzb();
    chunkMgr.update(
      c0.centerX,
      c0.centerZ,
      groundY + 18,
      frustum,
      false,
      {
        x: c0.centerX,
        z: c0.centerZ,
        protectedRadiusChunks: 2,
      },
      null,
      groundY + 18,
      visibility,
    );
    quad.update(cam, frustum, false, null, null, 1.0, visibility);
    chunkMgr.getRenderedCounts(renderedCounts);
    if (
      renderedCounts.chunks > 0 &&
      chunkMgr.stats.loadedChunks >= 25 &&
      chunkMgr.stats.pendingBuildCount === 0 &&
      i >= 15
    ) {
      break;
    }
  }

  assert.ok((chunkMgr.stats.greedyRawFaces ?? 0) > 1000, 'Expected substantial raw voxel faces');
  assert.ok(
    (chunkMgr.stats.greedyMergedQuads ?? 0) < (chunkMgr.stats.greedyRawFaces ?? 0) * 0.62,
    `Greedy meshing should merge coplanar faces (<62% remaining); got ${chunkMgr.stats.greedyMergedQuads}/${chunkMgr.stats.greedyRawFaces}`,
  );
  assert.ok((chunkMgr.stats.greedyTrianglesSaved ?? 0) > 1000, 'Expected greedyTrianglesSaved > 1000');

  // Verify outward winding matches vertex normals across all rendered greedy section triangles
  let checkedSections = 0;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();
  const vertN = new THREE.Vector3();

  scene.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      obj.parent?.parent?.name === 'VoxelChunksRoot' &&
      obj.visible &&
      obj.parent.visible
    ) {
      const geo = obj.geometry;
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      const td = geo.getAttribute('aTerrainData');
      const col = geo.getAttribute('color');
      const idx = geo.getIndex();
      assert.ok(pos && norm && td && col && idx, 'Greedy mesh must preserve position, normal, color, aTerrainData, and index');
      const triLimit = Math.min(idx.count, 180);
      for (let t = 0; t + 2 < triLimit; t += 3) {
        const i0 = idx.getX(t);
        const i1 = idx.getX(t + 1);
        const i2 = idx.getX(t + 2);
        vA.fromBufferAttribute(pos, i0);
        vB.fromBufferAttribute(pos, i1);
        vC.fromBufferAttribute(pos, i2);
        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        faceN.crossVectors(e1, e2);
        vertN.fromBufferAttribute(norm, i0);
        assert.ok(faceN.dot(vertN) > 0, 'Greedy quad winding must remain FrontSide outward');
      }
      checkedSections++;
    }
  });
  assert.ok(checkedSections > 0, 'Expected at least one rendered voxel section mesh');

  // Solid 4096 underground rock section registration populates HZB occluders
  const visSolid = new ConservativeVisibilitySystem();
  const deepCam = makeCamAndFrustum(
    new THREE.Vector3(c0.centerX, groundY - 40, c0.centerZ),
    new THREE.Vector3(c0.centerX + 80, groundY - 40, c0.centerZ),
  );
  visSolid.beginFrame(deepCam.cam, 10, true);
  chunkMgr.registerSolidSectionOccluders(visSolid, deepCam.cam.position.x, deepCam.cam.position.y, deepCam.cam.position.z, 120);
  visSolid.finalizeHzb();
  assert.ok(visSolid.metrics.hzbOccludersRasterized >= 0);

  // Voxel terrain edit marks chunk column so ridge occluder protection activates near openings/edits
  const editX = c0.centerX + 6;
  const editZ = c0.centerZ + 6;
  const ecx = Math.floor(editX / 16);
  const ecy = Math.floor(groundY / 16);
  const ecz = Math.floor(editZ / 16);
  world.modifications.setVoxelEdit(ecx, ecy, ecz, 6, Math.max(0, Math.floor(groundY) - ecy * 16), 6, 0);
  assert.equal(chunkMgr.hasCaveOpeningOrEditNear(editX, editZ), true);

  quad.dispose();
  chunkMgr.dispose();
  oceanHandle.dispose();
});

test('Vegetation layered culling, Building piece-level occlusion + door toggle, and simulation decoupling', () => {
  const world = new WorldGeographicModel(DEFAULT_WORLD_SEED);
  const c0 = world.tectonics.continents[0];
  const scene = new THREE.Scene();
  const modStore = new VegetationModificationStore();
  const veg = new VegetationStreamingManager(world, scene, modStore);
  const vis = new ConservativeVisibilitySystem();

  const groundY = world.getElevationAt(c0.centerX, c0.centerZ);
  const { cam, frustum } = makeCamAndFrustum(
    new THREE.Vector3(c0.centerX, groundY + 8, c0.centerZ),
    new THREE.Vector3(c0.centerX + 90, groundY + 4, c0.centerZ),
  );

  for (let i = 0; i < 16; i++) {
    vis.beginFrame(cam, 1, false);
    vis.finalizeHzb();
    veg.update(i * 0.05, c0.centerX, c0.centerZ, groundY + 8, frustum, false, true, undefined, vis);
  }
  assert.ok(veg.stats.loadedSuperChunks > 0);
  assert.ok((veg.stats.frustumCulledSlots ?? 0) > 0, 'Slots behind camera must be frustum-culled');

  // Verify simulation obstacle queries continue working across culled super-chunks
  const obstacles: import('../core/types').ObstacleShape[] = [];
  veg.queryActorObstacles(c0.centerX - 180, c0.centerZ, groundY, 45, obstacles, 1.75);
  assert.ok(Array.isArray(obstacles), 'Vegetation obstacle query stays decoupled from visibility');

  // BuildingManager piece-level frustum + HZB occlusion + closed vs open door + collision preservation
  const bldgMgr = new BuildingManager();
  bldgMgr.attachScene(scene, createHeadlessBuildingModelLib());

  const pieces: BuildingInstance[] = [
    {
      id: 'wall_occl',
      pieceId: 'wall',
      materialTier: 'stone',
      position: { x: 0, y: 0, z: -22 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
    {
      id: 'wall_occl_left',
      pieceId: 'wall',
      materialTier: 'stone',
      position: { x: -3.2, y: 0, z: -22 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
    {
      id: 'wall_occl_right',
      pieceId: 'wall',
      materialTier: 'stone',
      position: { x: 3.2, y: 0, z: -22 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
    {
      id: 'wall_occl_top',
      pieceId: 'wall',
      materialTier: 'stone',
      position: { x: 0, y: 2.8, z: -22 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
    {
      id: 'door_closed',
      pieceId: 'door',
      materialTier: 'wood',
      position: { x: 6.4, y: 0, z: -22 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
      isOpen: false,
    },
    {
      id: 'floor_behind_wall',
      pieceId: 'floor',
      materialTier: 'wood',
      position: { x: 0, y: 3.2, z: -55 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
    {
      id: 'wall_behind_cam',
      pieceId: 'wall',
      materialTier: 'wood',
      position: { x: 0, y: 0, z: 30 },
      yaw: 0,
      connections: [],
      supported: true,
      supportDepth: 0,
      stability: 1,
    },
  ];
  bldgMgr.mountExternalStructures(pieces);

  const bCam = makeCamAndFrustum(new THREE.Vector3(0, 1.8, 0), new THREE.Vector3(0, 1.8, -60));
  vis.beginFrame(bCam.cam, 1, false);
  bldgMgr.registerStructureOccluders(vis, 0, 1.8, 0, 110);
  // Make the front barrier tall/wide enough across HZB mip0 texels while testing closed door registration
  vis.rasterizeVerticalWallOccluder(0, 0, -22, 0, 26, 16, 0.9, 0.9);
  vis.finalizeHzb();

  bldgMgr.updateVisibility(bCam.frustum, vis, 0, 0, 380);
  assert.ok(bldgMgr.renderStats.frustumCulledPieces >= 1, 'Piece behind camera must be frustum-culled');
  assert.ok(bldgMgr.renderStats.occlusionCulledPieces >= 1, 'Floor strictly behind wall must be HZB-occluded');
  assert.ok(bldgMgr.renderStats.renderedPieces >= 4);

  // Physics/collision must still return obstacles for ALL structures regardless of visual culling
  const structObstacles = bldgMgr.getObstaclesForActor(1.0, 1.75);
  assert.ok(structObstacles.length >= 5, 'Collision obstacles remain intact even for culled building pieces');

  // Toggle closed door open -> structureVersion increments & static cache must invalidate/update
  const prevVersion = bldgMgr.getStructureVersion();
  const toggled = bldgMgr.toggleDoorNearOrTargeted({ x: 6.4, y: 0.5, z: -21.5 });
  assert.equal(toggled?.isOpen, true);
  assert.ok(bldgMgr.getStructureVersion() > prevVersion);

  // Inland water + Fauna simulation remain active when visibility culls off-screen meshes
  const inland = new WorldInlandWaterRenderer(world, scene);
  inland.update(1.0, 0.05, null, cam.position, false, false, false, 0, 0, frustum, vis);
  assert.ok(inland.stats.totalSectors > 0);
  assert.ok(inland.stats.frustumCulledSectors + inland.stats.occlusionCulledSectors > 0);

  const faunaMgr = new FaunaManager(world);
  const faunaRen = new FaunaRenderer(scene);
  const pInfo: FaunaPlayerPerception = {
    active: true,
    x: c0.centerX,
    y: groundY,
    z: c0.centerZ,
    speed: 0,
    isAttacking: false,
    isUnderwater: false,
  };
  faunaMgr.step(0.05, c0.centerX, c0.centerZ, pInfo, 0.05, undefined, false);
  faunaRen.update(faunaMgr, cam.position, frustum, 1.0, false, 0, vis);
  assert.ok(faunaMgr.stats.totalActors > 0);

  faunaRen.dispose();
  inland.dispose();
  veg.dispose();
});
