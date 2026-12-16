import * as THREE from 'three';
import { MfsExpandedVoxel, MfsMaterialDef, ParsedMfsAsset } from './assetTypes';
import { parseCssHexColor } from './mfsParser';

export interface MfsCompileOptions {
  /** Override physical voxel size in meters (defaults to parsed.voxelSizeMeters). */
  voxelSizeMeters?: number;
  /** Ambient occlusion darkening factor on concave voxel edges (0..0.35). */
  aoStrength?: number;
  /** Cap envMapIntensity so PBR surfaces stay crisp under RoomEnvironment. */
  maxEnvMapIntensity?: number;
  /** Enable shadow casting on compiled meshes (default true). */
  castShadow?: boolean;
  /** Enable shadow receiving on compiled meshes (default true). */
  receiveShadow?: boolean;
  /** Force bottom-center grounding at y = 0 even if source minY != 0 (default false preserves source pivot). */
  forceBottomCenterPivot?: boolean;
  /** Optional explicit voxel-space pivot subtracted from voxel corners (takes precedence over forceBottomCenterPivot). */
  customPivotVoxel?: { x: number; y: number; z: number };
}

interface FaceSpec {
  dir: [number, number, number];
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  uAxis: [number, number, number];
  vAxis: [number, number, number];
  shade: number;
}

const FACES: readonly FaceSpec[] = [
  // +X
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    uAxis: [0, 0, -1],
    vAxis: [0, 1, 0],
    shade: 0.94,
  },
  // -X
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    shade: 0.9,
  },
  // +Y (top)
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, -1],
    shade: 1.0,
  },
  // -Y (bottom)
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    shade: 0.82,
  },
  // +Z (front)
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    shade: 0.97,
  },
  // -Z (back)
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    uAxis: [-1, 0, 0],
    vAxis: [0, 1, 0],
    shade: 0.88,
  },
];

function keyOf(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function vertexAoLevel(
  occupied: ReadonlyMap<string, MfsExpandedVoxel>,
  x: number,
  y: number,
  z: number,
  face: FaceSpec,
  corner: [number, number, number],
): number {
  const [nx, ny, nz] = face.dir;
  const su = corner[0] * face.uAxis[0] + corner[1] * face.uAxis[1] + corner[2] * face.uAxis[2] > 0 ? 1 : -1;
  const sv = corner[0] * face.vAxis[0] + corner[1] * face.vAxis[1] + corner[2] * face.vAxis[2] > 0 ? 1 : -1;

  // Approximate corner step along face tangent plane
  const ux = nx === 0 ? (face.uAxis[0] !== 0 ? (corner[0] > 0 ? 1 : -1) : 0) : 0;
  const uy = ny === 0 ? (face.uAxis[1] !== 0 ? (corner[1] > 0 ? 1 : -1) : 0) : 0;
  const uz = nz === 0 ? (face.uAxis[2] !== 0 ? (corner[2] > 0 ? 1 : -1) : 0) : 0;

  const vx = nx === 0 ? (face.vAxis[0] !== 0 ? (corner[0] > 0 ? 1 : -1) : 0) : 0;
  const vy = ny === 0 ? (face.vAxis[1] !== 0 ? (corner[1] > 0 ? 1 : -1) : 0) : 0;
  const vz = nz === 0 ? (face.vAxis[2] !== 0 ? (corner[2] > 0 ? 1 : -1) : 0) : 0;

  void su;
  void sv;

  const side1 = occupied.has(keyOf(x + nx + ux, y + ny + uy, z + nz + uz)) ? 1 : 0;
  const side2 = occupied.has(keyOf(x + nx + vx, y + ny + vy, z + nz + vz)) ? 1 : 0;
  const diag = occupied.has(
    keyOf(x + nx + ux + vx, y + ny + uy + vy, z + nz + uz + vz),
  )
    ? 1
    : 0;

  if (side1 && side2) return 0;
  return 3 - (side1 + side2 + diag);
}

/**
 * Luminance heuristic used to order interior liquid pools vs outer translucent shell walls
 * without altering any material properties or colors.
 */
function hexLuminance(colorHex: number): number {
  const r = (colorHex >> 16) & 0xff;
  const g = (colorHex >> 8) & 0xff;
  const b = colorHex & 0xff;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface CompiledMfsResult {
  group: THREE.Group;
  stats: {
    voxelCount: number;
    exposedFaces: number;
    triangleCount: number;
    meshCount: number;
  };
  dispose: () => void;
}

/**
 * Compiles a parsed MYTHFORGE_MFS voxel asset into face-culled, vertex-colored Three.js meshes
 * grouped cleanly under a single bottom-center pivoted Group, preserving material PBR properties
 * and zero-Z-fighting interior visibility for translucent vessels (e.g. healing potion liquid).
 */
export function compileMfsToObject3D(
  parsed: ParsedMfsAsset,
  opts: MfsCompileOptions = {},
): CompiledMfsResult {
  const voxelSize = opts.voxelSizeMeters ?? parsed.voxelSizeMeters;
  const aoStrength = opts.aoStrength ?? 0.14;
  const maxEnv = opts.maxEnvMapIntensity ?? 0.55;
  const castShadow = opts.castShadow ?? true;
  const receiveShadow = opts.receiveShadow ?? true;

  const grid = new Map<string, MfsExpandedVoxel>();
  for (let i = 0; i < parsed.expandedVoxels.length; i++) {
    const v = parsed.expandedVoxels[i];
    grid.set(keyOf(v.x, v.y, v.z), v);
  }

  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  if (opts.customPivotVoxel) {
    offsetX = -opts.customPivotVoxel.x;
    offsetY = -opts.customPivotVoxel.y;
    offsetZ = -opts.customPivotVoxel.z;
  } else if (opts.forceBottomCenterPivot) {
    const centerVx = (parsed.boundsVoxels.minX + parsed.boundsVoxels.maxX + 1) * 0.5;
    const centerVz = (parsed.boundsVoxels.minZ + parsed.boundsVoxels.maxZ + 1) * 0.5;
    offsetX = -centerVx;
    offsetY = -parsed.boundsVoxels.minY;
    offsetZ = -centerVz;
  }

  // Partition voxels into render buckets by (materialId, isInteriorContent) so translucent outer
  // shells render cleanly over inner liquid volumes without Z-fighting.
  interface BucketBuffer {
    materialId: string;
    renderOrder: number;
    positions: number[];
    normals: number[];
    colors: number[];
    indices: number[];
  }

  const buckets = new Map<string, BucketBuffer>();
  const getBucket = (materialId: string, colorHex: number): BucketBuffer => {
    const matDef = parsed.materials[materialId];
    const isTranslucent = (matDef?.opacity ?? 1) < 0.999;
    // Darker saturated content (like crimson potion liquid #b91c1c) renders before outer light wall (#f1f5f9)
    const isInnerTint = isTranslucent && parsed.paletteHex.length > 1 && hexLuminance(colorHex) < 160;
    const renderOrder = isInnerTint ? 1 : isTranslucent ? 2 : 0;
    const bucketKey = `${materialId}::${renderOrder}`;
    let b = buckets.get(bucketKey);
    if (!b) {
      b = {
        materialId,
        renderOrder,
        positions: [],
        normals: [],
        colors: [],
        indices: [],
      };
      buckets.set(bucketKey, b);
    }
    return b;
  };

  const tmpColor = new THREE.Color();
  let exposedFaces = 0;

  for (const v of parsed.expandedVoxels) {
    const matDef: MfsMaterialDef | undefined = parsed.materials[v.materialId];
    const isTranslucent = (matDef?.opacity ?? 1) < 0.999;
    const bucket = getBucket(v.materialId, v.colorHex);

    for (let f = 0; f < FACES.length; f++) {
      const face = FACES[f];
      const nx = v.x + face.dir[0];
      const ny = v.y + face.dir[1];
      const nz = v.z + face.dir[2];
      const neighbor = grid.get(keyOf(nx, ny, nz));

      if (neighbor) {
        // Same color & material: internal seam -> always cull
        if (neighbor.colorHex === v.colorHex && neighbor.materialId === v.materialId) {
          continue;
        }
        // Opaque neighbor completely occludes face
        const neighborMat = parsed.materials[neighbor.materialId];
        const neighborTranslucent = (neighborMat?.opacity ?? 1) < 0.999;
        if (!neighborTranslucent) {
          continue;
        }
        // Both voxels are translucent but different colors (e.g. crimson liquid touching white glass wall):
        // keep the darker inner liquid face so it stays clearly visible through the shell,
        // and omit the lighter outer shell's interior face to eliminate Z-fighting!
        if (isTranslucent && hexLuminance(v.colorHex) >= hexLuminance(neighbor.colorHex)) {
          continue;
        }
      }

      exposedFaces++;
      const baseIndex = bucket.positions.length / 3;
      tmpColor.setHex(v.colorHex);

      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        bucket.positions.push(
          (v.x + corner[0] + offsetX) * voxelSize,
          (v.y + corner[1] + offsetY) * voxelSize,
          (v.z + corner[2] + offsetZ) * voxelSize,
        );
        bucket.normals.push(face.dir[0], face.dir[1], face.dir[2]);

        const aoLvl = vertexAoLevel(grid, v.x, v.y, v.z, face, corner);
        const aoFactor = 1 - (3 - aoLvl) * (aoStrength / 3);
        const shade = face.shade * aoFactor;
        bucket.colors.push(
          tmpColor.r * shade,
          tmpColor.g * shade,
          tmpColor.b * shade,
        );
      }

      bucket.indices.push(
        baseIndex,
        baseIndex + 1,
        baseIndex + 2,
        baseIndex,
        baseIndex + 2,
        baseIndex + 3,
      );
    }
  }

  const group = new THREE.Group();
  group.name = parsed.projectName || 'ExternalMfsAsset';
  group.rotation.set(
    THREE.MathUtils.degToRad(parsed.transform.orientation.x),
    THREE.MathUtils.degToRad(parsed.transform.orientation.y),
    THREE.MathUtils.degToRad(parsed.transform.orientation.z),
  );

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let totalTriangles = 0;
  let meshCount = 0;

  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.renderOrder - b.renderOrder);

  for (const b of sortedBuckets) {
    if (b.indices.length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
    geo.setIndex(b.indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mDef = parsed.materials[b.materialId];
    const opacity = mDef?.opacity ?? 1;
    const isTransparent = opacity < 0.999;
    const emissiveHex = parseCssHexColor(mDef?.emissive, 0x000000);

    const mat = new THREE.MeshStandardMaterial({
      name: mDef?.name || b.materialId,
      color: 0xffffff,
      vertexColors: true,
      roughness: mDef?.roughness ?? 0.72,
      metalness: mDef?.metalness ?? 0.04,
      opacity,
      transparent: isTransparent,
      depthWrite: true,
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: mDef?.emissiveIntensity ?? 0,
      envMapIntensity: Math.min(maxEnv, 0.52),
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${group.name}_${b.materialId}_${b.renderOrder}`;
    mesh.renderOrder = b.renderOrder;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;

    geometries.push(geo);
    materials.push(mat);
    group.add(mesh);

    totalTriangles += b.indices.length / 3;
    meshCount++;
  }

  const stats = {
    voxelCount: parsed.expandedVoxels.length,
    exposedFaces,
    triangleCount: totalTriangles,
    meshCount,
  };
  group.userData.mfsStats = stats;

  return {
    group,
    stats,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
