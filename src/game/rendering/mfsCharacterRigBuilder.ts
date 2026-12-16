import * as THREE from 'three';
import {
  MfsExpandedVoxel,
  MfsMaterialDef,
  MfsVec3,
  ParsedMfsAsset,
} from '../assets/assetTypes';
import { parseCssHexColor } from '../assets/mfsParser';
import {
  ACTIVE_PLAYER_VISUAL_CONFIG,
  PlayerVisualModelConfig,
} from '../character/playerVisualConfig';
import { CharacterVoxelStats } from './characterModel';

export type MfsCharacterPartSlot =
  | 'pelvis'
  | 'torso'
  | 'head'
  | 'upperArmL'
  | 'forearmL'
  | 'upperArmR'
  | 'forearmR'
  | 'upperLegL'
  | 'lowerLegL'
  | 'footL'
  | 'upperLegR'
  | 'lowerLegR'
  | 'footR';

export interface CompiledMfsPart {
  slot: MfsCharacterPartSlot;
  geometry: THREE.BufferGeometry;
  voxelCount: number;
  exposedFaces: number;
  triangleCount: number;
}

export interface CompiledMfsCharacterRigData {
  voxelSizeMeters: number;
  targetHeightMeters: number;
  baseHipsY: number;
  jointOffsets: {
    hips: MfsVec3;
    spine: MfsVec3;
    head: MfsVec3;
    shoulderL: MfsVec3;
    elbowL: MfsVec3;
    shoulderR: MfsVec3;
    elbowR: MfsVec3;
    hipL: MfsVec3;
    kneeL: MfsVec3;
    ankleL: MfsVec3;
    hipR: MfsVec3;
    kneeR: MfsVec3;
    ankleR: MfsVec3;
  };
  armBindRotationZ: {
    left: number;
    right: number;
  };
  handAttachmentOffset: {
    rightHand: MfsVec3;
    leftHand: MfsVec3;
    backMount: MfsVec3;
  };
  materials: THREE.MeshStandardMaterial[];
  parts: Record<MfsCharacterPartSlot, CompiledMfsPart>;
  headBoundsLocal: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    centerX: number;
    centerY: number;
    centerZ: number;
  };
  stats: CharacterVoxelStats;
  dispose: () => void;
}

interface FaceDef {
  dir: [number, number, number];
  normal: [number, number, number];
  corners: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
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
  // +Z (Front)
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

function buildMfsMaterialList(
  parsed: ParsedMfsAsset,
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
      name: `MfsCharMat_${id}`,
      color: 0xffffff,
      vertexColors: true,
      roughness: def?.roughness ?? 0.72,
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
      name: 'MfsCharMat_default',
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.5,
    });
    materialIndexMap.set('mat_default', 0);
    materials.push(fallback);
  }

  return { materials, materialIndexMap };
}

const SKIN_COMPONENT_IDS = new Set([
  'hum_head',
  'hum_neck',
  'hum_left_hand',
  'hum_right_hand',
  'hum_left_forearm',
  'hum_right_forearm',
]);

function classifySkinVoxelKind(v: MfsExpandedVoxel): 0 | 1 | 2 {
  if (!v.jointComponentId || !SKIN_COMPONENT_IDS.has(v.jointComponentId)) {
    return 0;
  }
  if (v.colorHex === 0xd6b394) return 1;
  if (v.colorHex === 0xc49d7d) return 2;
  return 0;
}

function compilePartVoxels(
  slot: MfsCharacterPartSlot,
  voxels: MfsExpandedVoxel[],
  pivotVoxel: MfsVec3,
  voxelSizeMeters: number,
  materialIndexMap: Map<string, number>,
): CompiledMfsPart {
  const localSet = new Set<string>();
  for (let i = 0; i < voxels.length; i++) {
    const v = voxels[i];
    localSet.add(voxelKey(v.x, v.y, v.z));
  }

  const buckets = new Map<
    number,
    {
      positions: number[];
      normals: number[];
      colors: number[];
      skinKinds: number[];
      shades: number[];
    }
  >();
  const color = new THREE.Color();
  let exposedFaces = 0;

  for (let i = 0; i < voxels.length; i++) {
    const v = voxels[i];
    const matIdx = materialIndexMap.get(v.materialId) ?? 0;
    let bucket = buckets.get(matIdx);
    if (!bucket) {
      bucket = { positions: [], normals: [], colors: [], skinKinds: [], shades: [] };
      buckets.set(matIdx, bucket);
    }

    color.setHex(v.colorHex);
    const skinKind = classifySkinVoxelKind(v);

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
        bucket.skinKinds.push(skinKind);
        bucket.shades.push(face.shade);
      }
    }
  }

  const allPositions: number[] = [];
  const allNormals: number[] = [];
  const allColors: number[] = [];
  const allSkinKinds: number[] = [];
  const allShades: number[] = [];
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
    for (let k = 0; k < bucket.skinKinds.length; k++) {
      allSkinKinds.push(bucket.skinKinds[k]);
      allShades.push(bucket.shades[k]);
    }
    geometry.addGroup(vertexOffset, vertCount, matIdx);
    vertexOffset += vertCount;
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(allNormals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(allColors, 3));
  geometry.userData.skinMask = new Uint8Array(allSkinKinds);
  geometry.userData.faceShade = new Float32Array(allShades);
  geometry.userData.baseColors = new Float32Array(allColors);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    slot,
    geometry,
    voxelCount: voxels.length,
    exposedFaces,
    triangleCount: exposedFaces * 2,
  };
}

function getBoundsOfVoxels(voxels: MfsExpandedVoxel[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
} | null {
  if (voxels.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < voxels.length; i++) {
    const v = voxels[i];
    if (v.x < minX) minX = v.x;
    if (v.x + 1 > maxX) maxX = v.x + 1;
    if (v.y < minY) minY = v.y;
    if (v.y + 1 > maxY) maxY = v.y + 1;
    if (v.z < minZ) minZ = v.z;
    if (v.z + 1 > maxZ) maxZ = v.z + 1;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

/**
 * Compiles a parsed MFS v1.4.0 humanoid character into articulated rigid voxel parts
 * aligned to CharacterRig's skeletal hierarchy, with feet flush at y = 0.000m,
 * target real-world height, and non-destructive T-pose -> hanging-arm bind-pose conversion.
 */
export function compileMfsCharacterRigData(
  parsed: ParsedMfsAsset,
  config: PlayerVisualModelConfig = ACTIVE_PLAYER_VISUAL_CONFIG,
): CompiledMfsCharacterRigData {
  const heightVoxels = Math.max(1, parsed.boundsVoxels.height);
  const voxelSizeMeters = config.targetHeightMeters / heightVoxels;

  const slotBuckets: Record<MfsCharacterPartSlot, MfsExpandedVoxel[]> = {
    pelvis: [],
    torso: [],
    head: [],
    upperArmL: [],
    forearmL: [],
    upperArmR: [],
    forearmR: [],
    upperLegL: [],
    lowerLegL: [],
    footL: [],
    upperLegR: [],
    lowerLegR: [],
    footR: [],
  };

  const componentToSlot = new Map<string, MfsCharacterPartSlot>();
  const registerSlotComponents = (slot: MfsCharacterPartSlot, ids: readonly string[]) => {
    for (let i = 0; i < ids.length; i++) {
      componentToSlot.set(ids[i], slot);
    }
  };
  registerSlotComponents('pelvis', config.componentMapping.pelvis);
  registerSlotComponents('torso', config.componentMapping.torso);
  registerSlotComponents('head', config.componentMapping.head);
  registerSlotComponents('upperArmL', config.componentMapping.upperArmLeft);
  registerSlotComponents('forearmL', config.componentMapping.forearmLeft);
  registerSlotComponents('upperArmR', config.componentMapping.upperArmRight);
  registerSlotComponents('forearmR', config.componentMapping.forearmRight);
  registerSlotComponents('upperLegL', config.componentMapping.upperLegLeft);
  registerSlotComponents('lowerLegL', config.componentMapping.lowerLegLeft);
  registerSlotComponents('footL', config.componentMapping.footLeft);
  registerSlotComponents('upperLegR', config.componentMapping.upperLegRight);
  registerSlotComponents('lowerLegR', config.componentMapping.lowerLegRight);
  registerSlotComponents('footR', config.componentMapping.footRight);

  for (let i = 0; i < parsed.expandedVoxels.length; i++) {
    const v = parsed.expandedVoxels[i];
    const mappedSlot = v.jointComponentId ? componentToSlot.get(v.jointComponentId) : undefined;
    if (mappedSlot) {
      slotBuckets[mappedSlot].push(v);
    } else {
      // Fallback spatial assignment if a custom .mfs omits jointComponentId
      slotBuckets.torso.push(v);
    }
  }

  // Derive exact voxel pivots from component bounds (keeps seams 100% flush with zero gaps)
  const minY = parsed.boundsVoxels.minY;
  const pelvisB = getBoundsOfVoxels(slotBuckets.pelvis);
  const torsoB = getBoundsOfVoxels(slotBuckets.torso);
  const headB = getBoundsOfVoxels(slotBuckets.head);
  const upLegLB = getBoundsOfVoxels(slotBuckets.upperLegL);
  const loLegLB = getBoundsOfVoxels(slotBuckets.lowerLegL);
  const footLB = getBoundsOfVoxels(slotBuckets.footL);
  const upLegRB = getBoundsOfVoxels(slotBuckets.upperLegR);
  const loLegRB = getBoundsOfVoxels(slotBuckets.lowerLegR);
  const footRB = getBoundsOfVoxels(slotBuckets.footR);
  const upArmLB = getBoundsOfVoxels(slotBuckets.upperArmL);
  const foreArmLB = getBoundsOfVoxels(slotBuckets.forearmL);
  const upArmRB = getBoundsOfVoxels(slotBuckets.upperArmR);
  const foreArmRB = getBoundsOfVoxels(slotBuckets.forearmR);

  const centerX = pelvisB ? pelvisB.centerX : 0;
  const centerZ = pelvisB ? pelvisB.centerZ : 0;

  const hipsVoxelY = pelvisB ? pelvisB.minY : minY + Math.round(heightVoxels * 0.44);
  const spineVoxelY = torsoB ? torsoB.minY : hipsVoxelY + 2;
  const headVoxelY = headB ? headB.minY : torsoB ? torsoB.maxY : spineVoxelY + 7;

  const hipLVoxel: MfsVec3 = {
    x: upLegLB ? upLegLB.centerX : centerX - 2,
    y: hipsVoxelY,
    z: upLegLB ? upLegLB.centerZ : centerZ,
  };
  const kneeLVoxel: MfsVec3 = {
    x: hipLVoxel.x,
    y: loLegLB ? loLegLB.maxY : hipsVoxelY - 5,
    z: hipLVoxel.z,
  };
  const ankleLVoxel: MfsVec3 = {
    x: hipLVoxel.x,
    y: footLB ? footLB.maxY : minY + 2,
    z: hipLVoxel.z,
  };

  const hipRVoxel: MfsVec3 = {
    x: upLegRB ? upLegRB.centerX : centerX + 2,
    y: hipsVoxelY,
    z: upLegRB ? upLegRB.centerZ : centerZ,
  };
  const kneeRVoxel: MfsVec3 = {
    x: hipRVoxel.x,
    y: loLegRB ? loLegRB.maxY : hipsVoxelY - 5,
    z: hipRVoxel.z,
  };
  const ankleRVoxel: MfsVec3 = {
    x: hipRVoxel.x,
    y: footRB ? footRB.maxY : minY + 2,
    z: hipRVoxel.z,
  };

  const isTPoseArms = config.armBindPoseMode === 't_pose_to_down';

  // Left arm (-X side in CharacterRig)
  const shoulderLVoxel: MfsVec3 = isTPoseArms && upArmLB
    ? {
        x: upArmLB.maxX - 1,
        y: upArmLB.centerY,
        z: upArmLB.centerZ,
      }
    : {
        x: upArmLB ? upArmLB.centerX : centerX - 4,
        y: upArmLB ? upArmLB.maxY - 1 : headVoxelY - 1,
        z: upArmLB ? upArmLB.centerZ : centerZ,
      };

  const elbowLVoxelSource: MfsVec3 = isTPoseArms && foreArmLB
    ? {
        x: foreArmLB.maxX,
        y: foreArmLB.centerY,
        z: foreArmLB.centerZ,
      }
    : {
        x: shoulderLVoxel.x,
        y: foreArmLB ? foreArmLB.maxY : shoulderLVoxel.y - 5,
        z: shoulderLVoxel.z,
      };

  const upperArmLenLVoxels = isTPoseArms
    ? Math.max(2, Math.abs(shoulderLVoxel.x - elbowLVoxelSource.x))
    : Math.max(2, Math.abs(shoulderLVoxel.y - elbowLVoxelSource.y));

  // Right arm (+X side in CharacterRig)
  const shoulderRVoxel: MfsVec3 = isTPoseArms && upArmRB
    ? {
        x: upArmRB.minX + 1,
        y: upArmRB.centerY,
        z: upArmRB.centerZ,
      }
    : {
        x: upArmRB ? upArmRB.centerX : centerX + 4,
        y: upArmRB ? upArmRB.maxY - 1 : headVoxelY - 1,
        z: upArmRB ? upArmRB.centerZ : centerZ,
      };

  const elbowRVoxelSource: MfsVec3 = isTPoseArms && foreArmRB
    ? {
        x: foreArmRB.minX,
        y: foreArmRB.centerY,
        z: foreArmRB.centerZ,
      }
    : {
        x: shoulderRVoxel.x,
        y: foreArmRB ? foreArmRB.maxY : shoulderRVoxel.y - 5,
        z: shoulderRVoxel.z,
      };

  const upperArmLenRVoxels = isTPoseArms
    ? Math.max(2, Math.abs(elbowRVoxelSource.x - shoulderRVoxel.x))
    : Math.max(2, Math.abs(shoulderRVoxel.y - elbowRVoxelSource.y));

  const forearmLenLVoxels = isTPoseArms && foreArmLB
    ? Math.max(2, foreArmLB.maxX - foreArmLB.minX)
    : 6;
  const forearmLenRVoxels = isTPoseArms && foreArmRB
    ? Math.max(2, foreArmRB.maxX - foreArmRB.minX)
    : 6;

  const { materials, materialIndexMap } = buildMfsMaterialList(parsed);

  const pelvisPivot: MfsVec3 = { x: centerX, y: hipsVoxelY, z: centerZ };
  const spinePivot: MfsVec3 = { x: centerX, y: spineVoxelY, z: centerZ };
  const headPivot: MfsVec3 = { x: centerX, y: headVoxelY, z: centerZ };

  const parts: Record<MfsCharacterPartSlot, CompiledMfsPart> = {
    pelvis: compilePartVoxels('pelvis', slotBuckets.pelvis, pelvisPivot, voxelSizeMeters, materialIndexMap),
    torso: compilePartVoxels('torso', slotBuckets.torso, spinePivot, voxelSizeMeters, materialIndexMap),
    head: compilePartVoxels('head', slotBuckets.head, headPivot, voxelSizeMeters, materialIndexMap),
    upperArmL: compilePartVoxels('upperArmL', slotBuckets.upperArmL, shoulderLVoxel, voxelSizeMeters, materialIndexMap),
    forearmL: compilePartVoxels('forearmL', slotBuckets.forearmL, elbowLVoxelSource, voxelSizeMeters, materialIndexMap),
    upperArmR: compilePartVoxels('upperArmR', slotBuckets.upperArmR, shoulderRVoxel, voxelSizeMeters, materialIndexMap),
    forearmR: compilePartVoxels('forearmR', slotBuckets.forearmR, elbowRVoxelSource, voxelSizeMeters, materialIndexMap),
    upperLegL: compilePartVoxels('upperLegL', slotBuckets.upperLegL, hipLVoxel, voxelSizeMeters, materialIndexMap),
    lowerLegL: compilePartVoxels('lowerLegL', slotBuckets.lowerLegL, kneeLVoxel, voxelSizeMeters, materialIndexMap),
    footL: compilePartVoxels('footL', slotBuckets.footL, ankleLVoxel, voxelSizeMeters, materialIndexMap),
    upperLegR: compilePartVoxels('upperLegR', slotBuckets.upperLegR, hipRVoxel, voxelSizeMeters, materialIndexMap),
    lowerLegR: compilePartVoxels('lowerLegR', slotBuckets.lowerLegR, kneeRVoxel, voxelSizeMeters, materialIndexMap),
    footR: compilePartVoxels('footR', slotBuckets.footR, ankleRVoxel, voxelSizeMeters, materialIndexMap),
  };

  const allParts = Object.values(parts);
  const stats: CharacterVoxelStats = {
    totalVoxels: allParts.reduce((acc, p) => acc + p.voxelCount, 0),
    exposedFaces: allParts.reduce((acc, p) => acc + p.exposedFaces, 0),
    triangleCount: allParts.reduce((acc, p) => acc + p.triangleCount, 0),
    baseMeshCount: allParts.filter((p) => p.voxelCount > 0).length,
  };

  const baseHipsY = (hipsVoxelY - minY) * voxelSizeMeters;

  // Map back mount anchor from MFS metadata if present
  const backAnchor = parsed.anchors.find((a) => a.id === config.anchorMapping.backMount);
  const backMountOffset: MfsVec3 = backAnchor
    ? {
        x: (backAnchor.position.x - spinePivot.x) * voxelSizeMeters,
        y: (backAnchor.position.y - spinePivot.y) * voxelSizeMeters,
        z: (backAnchor.position.z - spinePivot.z) * voxelSizeMeters,
      }
    : {
        x: -0.16,
        y: 3 * voxelSizeMeters,
        z: -2.2 * voxelSizeMeters,
      };

  const rightHandGripY = -(forearmLenRVoxels - 1) * voxelSizeMeters;
  const leftHandGripY = -(forearmLenLVoxels - 1) * voxelSizeMeters;

  const headOnlyVoxels = slotBuckets.head.filter((v) => v.jointComponentId !== 'hum_neck');
  const headOnlyB = getBoundsOfVoxels(
    headOnlyVoxels.length > 0 ? headOnlyVoxels : slotBuckets.head,
  );
  const headBoundsLocal = headOnlyB
    ? {
        minX: (headOnlyB.minX - headPivot.x) * voxelSizeMeters,
        maxX: (headOnlyB.maxX - headPivot.x) * voxelSizeMeters,
        minY: (headOnlyB.minY - headPivot.y) * voxelSizeMeters,
        maxY: (headOnlyB.maxY - headPivot.y) * voxelSizeMeters,
        minZ: (headOnlyB.minZ - headPivot.z) * voxelSizeMeters,
        maxZ: (headOnlyB.maxZ - headPivot.z) * voxelSizeMeters,
        centerX: (headOnlyB.centerX - headPivot.x) * voxelSizeMeters,
        centerY: (headOnlyB.centerY - headPivot.y) * voxelSizeMeters,
        centerZ: (headOnlyB.centerZ - headPivot.z) * voxelSizeMeters,
      }
    : {
        minX: -0.21,
        maxX: 0.21,
        minY: 0,
        maxY: 0.42,
        minZ: -0.175,
        maxZ: 0.105,
        centerX: 0,
        centerY: 0.21,
        centerZ: -0.035,
      };

  return {
    voxelSizeMeters,
    targetHeightMeters: heightVoxels * voxelSizeMeters,
    baseHipsY,
    headBoundsLocal,
    jointOffsets: {
      hips: { x: 0, y: baseHipsY, z: 0 },
      spine: {
        x: (spinePivot.x - pelvisPivot.x) * voxelSizeMeters,
        y: (spinePivot.y - pelvisPivot.y) * voxelSizeMeters,
        z: (spinePivot.z - pelvisPivot.z) * voxelSizeMeters,
      },
      head: {
        x: (headPivot.x - spinePivot.x) * voxelSizeMeters,
        y: (headPivot.y - spinePivot.y) * voxelSizeMeters,
        z: (headPivot.z - spinePivot.z) * voxelSizeMeters,
      },
      shoulderL: {
        x: (shoulderLVoxel.x - spinePivot.x) * voxelSizeMeters,
        y: (shoulderLVoxel.y - spinePivot.y) * voxelSizeMeters,
        z: (shoulderLVoxel.z - spinePivot.z) * voxelSizeMeters,
      },
      elbowL: {
        x: 0,
        y: -upperArmLenLVoxels * voxelSizeMeters,
        z: 0,
      },
      shoulderR: {
        x: (shoulderRVoxel.x - spinePivot.x) * voxelSizeMeters,
        y: (shoulderRVoxel.y - spinePivot.y) * voxelSizeMeters,
        z: (shoulderRVoxel.z - spinePivot.z) * voxelSizeMeters,
      },
      elbowR: {
        x: 0,
        y: -upperArmLenRVoxels * voxelSizeMeters,
        z: 0,
      },
      hipL: {
        x: (hipLVoxel.x - pelvisPivot.x) * voxelSizeMeters,
        y: (hipLVoxel.y - pelvisPivot.y) * voxelSizeMeters,
        z: (hipLVoxel.z - pelvisPivot.z) * voxelSizeMeters,
      },
      kneeL: {
        x: 0,
        y: (kneeLVoxel.y - hipLVoxel.y) * voxelSizeMeters,
        z: 0,
      },
      ankleL: {
        x: 0,
        y: (ankleLVoxel.y - kneeLVoxel.y) * voxelSizeMeters,
        z: 0,
      },
      hipR: {
        x: (hipRVoxel.x - pelvisPivot.x) * voxelSizeMeters,
        y: (hipRVoxel.y - pelvisPivot.y) * voxelSizeMeters,
        z: (hipRVoxel.z - pelvisPivot.z) * voxelSizeMeters,
      },
      kneeR: {
        x: 0,
        y: (kneeRVoxel.y - hipRVoxel.y) * voxelSizeMeters,
        z: 0,
      },
      ankleR: {
        x: 0,
        y: (ankleRVoxel.y - kneeRVoxel.y) * voxelSizeMeters,
        z: 0,
      },
    },
    armBindRotationZ: {
      left: isTPoseArms ? Math.PI / 2 : 0,
      right: isTPoseArms ? -Math.PI / 2 : 0,
    },
    handAttachmentOffset: {
      rightHand: { x: 0, y: rightHandGripY, z: 0.03 },
      leftHand: { x: 0, y: leftHandGripY, z: 0.04 },
      backMount: backMountOffset,
    },
    materials,
    parts,
    stats,
    dispose: () => {
      for (let i = 0; i < allParts.length; i++) {
        allParts[i].geometry.dispose();
      }
      for (let i = 0; i < materials.length; i++) {
        materials[i].dispose();
      }
    },
  };
}
