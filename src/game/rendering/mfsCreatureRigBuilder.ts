import * as THREE from 'three';
import {
  MfsExpandedVoxel,
  MfsJointDef,
  MfsMaterialDef,
  MfsVec3,
  ParsedMfsAsset,
} from '../assets/assetTypes';
import { parseCssHexColor } from '../assets/mfsParser';
import { FaunaDomain, FaunaSpeciesId } from '../fauna/faunaCatalog';

export interface CompiledMfsCreaturePart {
  jointId: string;
  role: string;
  parentJointId: string | null;
  localOffsetMeters: MfsVec3;
  geometry: THREE.BufferGeometry;
  voxelCount: number;
  exposedFaces: number;
  triangleCount: number;
  jointDef: MfsJointDef;
}

export interface CompiledMfsCreatureTemplate {
  speciesId: FaunaSpeciesId;
  domain: FaunaDomain;
  voxelSizeMeters: number;
  boundsMeters: {
    width: number;
    height: number;
    depth: number;
  };
  rootJointId: string;
  materials: THREE.MeshStandardMaterial[];
  parts: CompiledMfsCreaturePart[];
  partsById: Map<string, CompiledMfsCreaturePart>;
  totalVoxels: number;
  totalExposedFaces: number;
  totalTriangles: number;
  dispose: () => void;
}

export interface MfsCreatureRig {
  speciesId: FaunaSpeciesId;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  jointsById: Map<string, THREE.Group>;
  jointsByRole: Record<string, THREE.Group | undefined>;
  baseOffsetsById: Map<string, MfsVec3>;
  baseScale: number;
  baseBodyY: number;
  shadowEligible: boolean;
  castsShadowActive: boolean;
  totalVoxels: number;
  totalTriangles: number;
}

interface FaceDef {
  dir: [number, number, number];
  normal: [number, number, number];
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  shade: number;
}

const FACES: readonly FaceDef[] = [
  // +X
  {
    dir: [1, 0, 0],
    normal: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    shade: 0.94,
  },
  // -X
  {
    dir: [-1, 0, 0],
    normal: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    shade: 0.9,
  },
  // +Y
  {
    dir: [0, 1, 0],
    normal: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    shade: 1.0,
  },
  // -Y
  {
    dir: [0, -1, 0],
    normal: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    shade: 0.74,
  },
  // +Z (Forward)
  {
    dir: [0, 0, 1],
    normal: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    shade: 0.98,
  },
  // -Z (Back)
  {
    dir: [0, 0, -1],
    normal: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    shade: 0.86,
  },
];

function voxelKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function buildCreatureMaterialList(
  parsed: ParsedMfsAsset,
  speciesId: FaunaSpeciesId,
): { materials: THREE.MeshStandardMaterial[]; materialIndexMap: Map<string, number> } {
  const usedIds =
    parsed.materialIds.length > 0 ? parsed.materialIds : Object.keys(parsed.materials);
  const materials: THREE.MeshStandardMaterial[] = [];
  const materialIndexMap = new Map<string, number>();

  for (let i = 0; i < usedIds.length; i++) {
    const id = usedIds[i];
    const def: MfsMaterialDef | undefined = parsed.materials[id];
    const opacity = def?.opacity ?? 1;
    const emissiveHex = parseCssHexColor(def?.emissive, 0x000000);
    const mat = new THREE.MeshStandardMaterial({
      name: `MfsCreatureMat_${speciesId}_${id}`,
      color: 0xffffff,
      vertexColors: true,
      roughness: def?.roughness ?? 0.78,
      metalness: def?.metalness ?? 0.04,
      transparent: opacity < 0.999,
      opacity,
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: def?.emissiveIntensity ?? 0,
      envMapIntensity: 0.5,
    });
    materialIndexMap.set(id, materials.length);
    materials.push(mat);
  }

  if (materials.length === 0) {
    const fallback = new THREE.MeshStandardMaterial({
      name: `MfsCreatureMat_${speciesId}_default`,
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.5,
    });
    materialIndexMap.set('mat_default', 0);
    materials.push(fallback);
  }

  return { materials, materialIndexMap };
}

function compileVoxelsRelativeToPivot(
  voxels: readonly MfsExpandedVoxel[],
  pivotVoxel: MfsVec3,
  voxelSizeMeters: number,
  materialIndexMap: Map<string, number>,
): { geometry: THREE.BufferGeometry; exposedFaces: number; triangleCount: number } {
  const localSet = new Set<string>();
  for (let i = 0; i < voxels.length; i++) {
    const v = voxels[i];
    localSet.add(voxelKey(v.x, v.y, v.z));
  }

  const buckets = new Map<
    number,
    { positions: number[]; normals: number[]; colors: number[] }
  >();
  const color = new THREE.Color();
  let exposedFaces = 0;

  for (let i = 0; i < voxels.length; i++) {
    const v = voxels[i];
    const matIdx = materialIndexMap.get(v.materialId) ?? 0;
    let bucket = buckets.get(matIdx);
    if (!bucket) {
      bucket = { positions: [], normals: [], colors: [] };
      buckets.set(matIdx, bucket);
    }
    color.setHex(v.colorHex);

    for (let f = 0; f < FACES.length; f++) {
      const face = FACES[f];
      const nx = v.x + face.dir[0];
      const ny = v.y + face.dir[1];
      const nz = v.z + face.dir[2];
      if (localSet.has(voxelKey(nx, ny, nz))) continue;

      exposedFaces++;
      const r = Math.min(1, color.r * face.shade);
      const g = Math.min(1, color.g * face.shade);
      const b = Math.min(1, color.b * face.shade);

      const verts: [number, number, number][] = [];
      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        verts.push([
          (v.x + corner[0] - pivotVoxel.x) * voxelSizeMeters,
          (v.y + corner[1] - pivotVoxel.y) * voxelSizeMeters,
          (v.z + corner[2] - pivotVoxel.z) * voxelSizeMeters,
        ]);
      }

      const triOrder = [0, 1, 2, 0, 2, 3];
      for (let t = 0; t < 6; t++) {
        const vp = verts[triOrder[t]];
        bucket.positions.push(vp[0], vp[1], vp[2]);
        bucket.normals.push(face.normal[0], face.normal[1], face.normal[2]);
        bucket.colors.push(r, g, b);
      }
    }
  }

  const allPositions: number[] = [];
  const allNormals: number[] = [];
  const allColors: number[] = [];
  const geometry = new THREE.BufferGeometry();

  const sortedMatIndices = Array.from(buckets.keys()).sort((a, b) => a - b);
  let vertexOffset = 0;
  for (let i = 0; i < sortedMatIndices.length; i++) {
    const matIdx = sortedMatIndices[i];
    const bucket = buckets.get(matIdx)!;
    const vertCount = bucket.positions.length / 3;
    if (vertCount === 0) continue;
    for (let j = 0; j < bucket.positions.length; j++) {
      allPositions.push(bucket.positions[j]);
      allNormals.push(bucket.normals[j]);
      allColors.push(bucket.colors[j]);
    }
    geometry.addGroup(vertexOffset, vertCount, matIdx);
    vertexOffset += vertCount;
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(allNormals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(allColors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    geometry,
    exposedFaces,
    triangleCount: exposedFaces * 2,
  };
}

/**
 * Compiles any parsed MYTHFORGE_MFS v1.4.0 creature model into a shared articulated template
 * preserving the original MFS skeleton hierarchy, pivots, PBR materials, and voxel dimensions.
 */
export function compileMfsCreatureTemplate(
  parsed: ParsedMfsAsset,
  speciesId: FaunaSpeciesId,
  domain: FaunaDomain,
): CompiledMfsCreatureTemplate {
  const joints: MfsJointDef[] =
    parsed.skeleton && parsed.skeleton.joints.length > 0
      ? parsed.skeleton.joints
      : parsed.joints.length > 0
        ? parsed.joints
        : [
            {
              id: 'torso',
              name: 'Torso',
              parentJointId: null,
              componentId: 'torso',
              pivot: {
                x: (parsed.boundsVoxels.minX + parsed.boundsVoxels.maxX + 1) * 0.5,
                y: parsed.boundsVoxels.minY,
                z: (parsed.boundsVoxels.minZ + parsed.boundsVoxels.maxZ + 1) * 0.5,
              },
              orientation: { x: 0, y: 0, z: 0 },
            },
          ];

  const rootJointId =
    parsed.skeleton?.rootJointId ??
    joints.find((j) => !j.parentJointId)?.id ??
    joints[0].id;

  const groupRoleByComponent = new Map<string, string>();
  const groupRoleById = new Map<string, string>();
  for (let i = 0; i < parsed.groups.length; i++) {
    const grp = parsed.groups[i];
    if (grp.role) {
      groupRoleById.set(grp.id, grp.role);
      if (grp.jointComponentId) {
        groupRoleByComponent.set(grp.jointComponentId, grp.role);
      }
    }
  }

  const jointById = new Map<string, MfsJointDef>();
  const jointByComponent = new Map<string, MfsJointDef>();
  const voxelBuckets = new Map<string, MfsExpandedVoxel[]>();

  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    jointById.set(j.id, j);
    voxelBuckets.set(j.id, []);
    if (j.componentId) {
      jointByComponent.set(j.componentId, j);
    }
    jointByComponent.set(j.id, j);
  }

  for (let i = 0; i < parsed.expandedVoxels.length; i++) {
    const v = parsed.expandedVoxels[i];
    const targetJoint =
      (v.jointComponentId ? jointByComponent.get(v.jointComponentId) : undefined) ??
      jointById.get(rootJointId) ??
      joints[0];
    voxelBuckets.get(targetJoint.id)!.push(v);
  }

  const { materials, materialIndexMap } = buildCreatureMaterialList(parsed, speciesId);
  const voxelSizeMeters = parsed.voxelSizeMeters;

  // Ground terrestrial and flying creatures so their lowest voxel sits flush at y = 0.000m,
  // and center aquatic creatures vertically around their body centerline.
  const centerVoxelX = (parsed.boundsVoxels.minX + parsed.boundsVoxels.maxX + 1) * 0.5;
  const centerVoxelZ = (parsed.boundsVoxels.minZ + parsed.boundsVoxels.maxZ + 1) * 0.5;
  const originVoxelY =
    domain === 'aquatic'
      ? (parsed.boundsVoxels.minY + parsed.boundsVoxels.maxY + 1) * 0.5
      : parsed.boundsVoxels.minY;

  const parts: CompiledMfsCreaturePart[] = [];
  const partsById = new Map<string, CompiledMfsCreaturePart>();
  let totalVoxels = 0;
  let totalExposedFaces = 0;
  let totalTriangles = 0;

  for (let i = 0; i < joints.length; i++) {
    const j = joints[i];
    const parent = j.parentJointId ? jointById.get(j.parentJointId) : undefined;
    const localOffsetMeters: MfsVec3 = parent
      ? {
          x: (j.pivot.x - parent.pivot.x) * voxelSizeMeters,
          y: (j.pivot.y - parent.pivot.y) * voxelSizeMeters,
          z: (j.pivot.z - parent.pivot.z) * voxelSizeMeters,
        }
      : {
          x: (j.pivot.x - centerVoxelX) * voxelSizeMeters,
          y: (j.pivot.y - originVoxelY) * voxelSizeMeters,
          z: (j.pivot.z - centerVoxelZ) * voxelSizeMeters,
        };

    const voxels = voxelBuckets.get(j.id) ?? [];
    const compiled = compileVoxelsRelativeToPivot(
      voxels,
      j.pivot,
      voxelSizeMeters,
      materialIndexMap,
    );

    const role =
      (j.componentId ? groupRoleByComponent.get(j.componentId) : undefined) ??
      groupRoleById.get(`grp_${j.id}`) ??
      j.id;

    const part: CompiledMfsCreaturePart = {
      jointId: j.id,
      role,
      parentJointId: parent ? parent.id : null,
      localOffsetMeters,
      geometry: compiled.geometry,
      voxelCount: voxels.length,
      exposedFaces: compiled.exposedFaces,
      triangleCount: compiled.triangleCount,
      jointDef: j,
    };
    parts.push(part);
    partsById.set(j.id, part);
    totalVoxels += part.voxelCount;
    totalExposedFaces += part.exposedFaces;
    totalTriangles += part.triangleCount;
  }

  return {
    speciesId,
    domain,
    voxelSizeMeters,
    boundsMeters: {
      width: parsed.boundsVoxels.width * voxelSizeMeters,
      height: parsed.boundsVoxels.height * voxelSizeMeters,
      depth: parsed.boundsVoxels.depth * voxelSizeMeters,
    },
    rootJointId,
    materials,
    parts,
    partsById,
    totalVoxels,
    totalExposedFaces,
    totalTriangles,
    dispose: () => {
      for (let i = 0; i < parts.length; i++) {
        parts[i].geometry.dispose();
      }
      for (let i = 0; i < materials.length; i++) {
        materials[i].dispose();
      }
    },
  };
}

/**
 * Instantiates a lightweight articulated Three.js bone hierarchy referencing shared MFS template
 * geometries and PBR materials (zero duplicate geometry allocations per spawned individual).
 */
export function instantiateMfsCreatureRig(
  template: CompiledMfsCreatureTemplate,
  scale = 1,
  shadowEligible = true,
): MfsCreatureRig {
  const root = new THREE.Group();
  root.name = `FaunaMfs_${template.speciesId}`;
  root.userData.cameraFadeIgnore = true;
  root.userData.cameraNoFade = true;
  root.userData.mfsSource = true;
  root.userData.speciesId = template.speciesId;

  const bodyPivot = new THREE.Group();
  bodyPivot.name = `FaunaBodyPivot_${template.speciesId}`;
  root.add(bodyPivot);

  const jointsById = new Map<string, THREE.Group>();
  const jointsByRole: Record<string, THREE.Group | undefined> = {};
  const baseOffsetsById = new Map<string, MfsVec3>();

  for (let i = 0; i < template.parts.length; i++) {
    const part = template.parts[i];
    const jointGroup = new THREE.Group();
    jointGroup.name = `Joint_${part.jointId}`;
    jointGroup.position.set(
      part.localOffsetMeters.x,
      part.localOffsetMeters.y,
      part.localOffsetMeters.z,
    );
    baseOffsetsById.set(part.jointId, part.localOffsetMeters);

    if (part.voxelCount > 0 && part.exposedFaces > 0) {
      const mesh = new THREE.Mesh(part.geometry, template.materials);
      mesh.name = `VoxelMesh_${part.jointId}`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      jointGroup.add(mesh);
    }

    jointsById.set(part.jointId, jointGroup);
    jointsByRole[part.role] = jointGroup;
    jointsByRole[part.jointId] = jointGroup;
  }

  for (let i = 0; i < template.parts.length; i++) {
    const part = template.parts[i];
    const jointGroup = jointsById.get(part.jointId)!;
    const parentGroup = part.parentJointId
      ? jointsById.get(part.parentJointId)
      : undefined;
    if (parentGroup) {
      parentGroup.add(jointGroup);
    } else {
      bodyPivot.add(jointGroup);
    }
  }

  root.scale.setScalar(scale);

  return {
    speciesId: template.speciesId,
    root,
    bodyPivot,
    jointsById,
    jointsByRole,
    baseOffsetsById,
    baseScale: scale,
    baseBodyY: 0,
    shadowEligible,
    castsShadowActive: false,
    totalVoxels: template.totalVoxels,
    totalTriangles: template.totalTriangles,
  };
}
