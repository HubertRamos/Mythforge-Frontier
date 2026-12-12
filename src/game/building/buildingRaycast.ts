import * as THREE from 'three';
import { BUILDING_MAX_REACH } from './buildingTypes';
import { intersectRayHorizontalPlane, raycastTerrainHeight } from '../core/math';
import { TerrainZone, Vec3 } from '../core/types';
import { raycastVoxelCollider, VoxelColliderQuery } from '../world/chunkSystem';

export interface BuildingRayHit {
  point: Vec3;
  normal: Vec3;
  hitBuildingId: string | null;
  hitTerrain: boolean;
  distanceToPlayer: number;
}

const _raycaster = new THREE.Raycaster();
const _cursorNdcVec = new THREE.Vector2(0, 0);
const _worldNormal = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _targets: THREE.Object3D[] = [];

function findBuildingIdFromObject(obj: THREE.Object3D | null): string | null {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (typeof curr.userData?.buildingId === 'string') {
      return curr.userData.buildingId;
    }
    curr = curr.parent;
  }
  return null;
}

function isOccludedBetweenCameraAndPlayer(
  obj: THREE.Object3D | null,
  hitDist: number,
  camToPlayerDist: number,
): boolean {
  if (hitDist >= camToPlayerDist - 0.15) return false;
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (typeof curr.userData?._cameraOccludedAlpha === 'number' && curr.userData._cameraOccludedAlpha < 0.65) {
      return true;
    }
    curr = curr.parent;
  }
  return false;
}

/**
 * Raycasts from the active aiming cursor (center-screen by default, or free screen NDC in Build Mode)
 * against placed structures and arena terrain.
 */
export function raycastBuildingAim(
  camera: THREE.Camera,
  terrainMesh: THREE.Mesh | null,
  placedMeshes: readonly THREE.Object3D[],
  playerPos: Vec3,
  zones?: readonly TerrainZone[],
  voxelCollider?: VoxelColliderQuery,
  cursorNdc?: { x: number; y: number } | null,
  maxReach = BUILDING_MAX_REACH,
): BuildingRayHit | null {
  camera.updateMatrixWorld();
  _cursorNdcVec.set(cursorNdc?.x ?? 0, cursorNdc?.y ?? 0);
  _raycaster.setFromCamera(_cursorNdcVec, camera);
  _raycaster.far = 90;

  const camToPlayerDist = camera.position.distanceTo(
    _worldNormal.set(playerPos.x, playerPos.y + 1.0, playerPos.z),
  );

  _targets.length = 0;
  for (let i = 0; i < placedMeshes.length; i++) {
    _targets.push(placedMeshes[i]);
  }
  if (!zones && !voxelCollider && terrainMesh) {
    _targets.push(terrainMesh);
  }

  let first: THREE.Intersection | null = null;
  if (_targets.length > 0) {
    const hits = _raycaster.intersectObjects(_targets, true);
    for (let i = 0; i < hits.length; i++) {
      const candidate = hits[i];
      if (!candidate.object.visible) continue;
      if (isOccludedBetweenCameraAndPlayer(candidate.object, candidate.distance, camToPlayerDist)) {
        continue;
      }
      first = candidate;
      break;
    }
  }

  const ray = _raycaster.ray;
  const analyticalTerrain =
    zones && zones.length > 0
      ? raycastTerrainHeight(
          ray.origin.x,
          ray.origin.y,
          ray.origin.z,
          ray.direction.x,
          ray.direction.y,
          ray.direction.z,
          90,
          zones,
        )
      : voxelCollider
        ? raycastVoxelCollider(
            ray.origin.x,
            ray.origin.y,
            ray.origin.z,
            ray.direction.x,
            ray.direction.y,
            ray.direction.z,
            90,
            voxelCollider,
          )
        : null;

  if (analyticalTerrain && (!first || analyticalTerrain.distance < first.distance)) {
    const dist = Math.hypot(
      analyticalTerrain.x - playerPos.x,
      analyticalTerrain.y - playerPos.y,
      analyticalTerrain.z - playerPos.z,
    );
    return {
      point: {
        x: analyticalTerrain.x,
        y: analyticalTerrain.y,
        z: analyticalTerrain.z,
      },
      normal: {
        x: analyticalTerrain.normalX,
        y: analyticalTerrain.normalY,
        z: analyticalTerrain.normalZ,
      },
      hitBuildingId: null,
      hitTerrain: true,
      distanceToPlayer: dist,
    };
  }

  if (first) {
    const hitBuildingId = findBuildingIdFromObject(first.object);
    _worldNormal.set(0, 1, 0);
    if (first.face) {
      _normalMat.getNormalMatrix(first.object.matrixWorld);
      _worldNormal.copy(first.face.normal).applyMatrix3(_normalMat).normalize();
    }

    const dist = Math.hypot(
      first.point.x - playerPos.x,
      first.point.y - playerPos.y,
      first.point.z - playerPos.z,
    );

    return {
      point: {
        x: first.point.x,
        y: first.point.y,
        z: first.point.z,
      },
      normal: {
        x: _worldNormal.x,
        y: _worldNormal.y,
        z: _worldNormal.z,
      },
      hitBuildingId,
      hitTerrain: terrainMesh !== null && first.object === terrainMesh,
      distanceToPlayer: dist,
    };
  }

  // Fallback to horizontal plane at player ground elevation
  const planeHit = intersectRayHorizontalPlane(
    ray.origin.x,
    ray.origin.y,
    ray.origin.z,
    ray.direction.x,
    ray.direction.y,
    ray.direction.z,
    playerPos.y,
  );
  if (!planeHit) {
    return null;
  }

  // Clamp far horizon fallback within build reach + margin
  const dx = planeHit.x - playerPos.x;
  const dz = planeHit.z - playerPos.z;
  const dist = Math.hypot(dx, dz);
  const clampedScale = dist > maxReach ? maxReach / dist : 1;

  return {
    point: {
      x: playerPos.x + dx * clampedScale,
      y: playerPos.y,
      z: playerPos.z + dz * clampedScale,
    },
    normal: { x: 0, y: 1, z: 0 },
    hitBuildingId: null,
    hitTerrain: true,
    distanceToPlayer: Math.min(dist, maxReach),
  };
}

