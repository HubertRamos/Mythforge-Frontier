import * as THREE from 'three';
import { ParsedMfsAsset } from '../assets/assetTypes';
import {
  disposeExternalAssetInstance,
  externalAssetLoader,
  MfsAssetLoadStatus,
} from '../assets/externalAssetLoader';
import { compileMfsToObject3D } from '../assets/mfsGeometryCompiler';
import { CharacterAppearanceConfig } from '../character/characterAppearance';
import {
  CharacterAttachmentPivotMode,
  CharacterAttachmentSpec,
  CharacterModularAssetEntry,
  DEFAULT_FACE_ATTACHMENT,
  DEFAULT_HAIR_ATTACHMENT,
  getCharacterAssetById,
  getCharacterAssetCacheKey,
} from '../character/characterAssetRegistry';

export interface HeadBoundsLocal {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
}

export const MFS_DEFAULT_HEAD_BOUNDS_LOCAL: HeadBoundsLocal = {
  minX: -0.2025,
  maxX: 0.2025,
  minY: 0,
  maxY: 0.405,
  minZ: -0.135,
  maxZ: 0.135,
  centerX: 0,
  centerY: 0.2025,
  centerZ: 0,
};

const STUDIO_BASE_VOXEL_METERS = 0.008;

export function resolvePivotVoxel(
  parsed: ParsedMfsAsset,
  pivotMode: CharacterAttachmentPivotMode,
): { x: number; y: number; z: number } {
  const b = parsed.boundsVoxels;
  const centerVx = (b.minX + b.maxX + 1) * 0.5;
  const centerVy = (b.minY + b.maxY + 1) * 0.5;
  const centerVz = (b.minZ + b.maxZ + 1) * 0.5;

  switch (pivotMode) {
    case 'bottom-center':
      return { x: centerVx, y: b.minY, z: centerVz };
    case 'bottom-back':
      return { x: centerVx, y: b.minY, z: b.minZ };
    case 'top-center':
      return { x: centerVx, y: b.maxY + 1, z: centerVz };
    case 'center':
      return { x: centerVx, y: centerVy, z: centerVz };
    case 'mfs-pivot':
      return {
        x: parsed.transform.pivot.x,
        y: parsed.transform.pivot.y,
        z: parsed.transform.pivot.z,
      };
    case 'origin':
    default:
      return { x: 0, y: 0, z: 0 };
  }
}

export function resolveAttachmentVoxelSizeMeters(
  parsed: ParsedMfsAsset,
  attachment: CharacterAttachmentSpec,
  characterVoxelSizeMeters: number,
): number {
  if (attachment.scaleMode === 'native') {
    return parsed.voxelSizeMeters;
  }
  if (attachment.scaleMode === 'explicit') {
    return parsed.voxelSizeMeters * attachment.scale;
  }
  const studioMultiplier = characterVoxelSizeMeters / STUDIO_BASE_VOXEL_METERS;
  return parsed.voxelSizeMeters * studioMultiplier * attachment.scale;
}

export function compileMfsAttachmentGroup(
  parsed: ParsedMfsAsset,
  attachment: CharacterAttachmentSpec,
  characterVoxelSizeMeters: number,
  groupName: string,
): THREE.Group {
  const voxelSizeMeters = resolveAttachmentVoxelSizeMeters(
    parsed,
    attachment,
    characterVoxelSizeMeters,
  );
  const customPivotVoxel = resolvePivotVoxel(parsed, attachment.pivotMode);

  const compiled = compileMfsToObject3D(parsed, {
    voxelSizeMeters,
    customPivotVoxel,
    aoStrength: 0.16,
    castShadow: true,
    receiveShadow: true,
  });

  const holder = new THREE.Group();
  holder.name = groupName;
  holder.userData.isMfsCharacterAttachment = true;
  holder.userData.mfsStats = compiled.stats;
  holder.position.set(attachment.offset.x, attachment.offset.y, attachment.offset.z);
  holder.rotation.set(
    THREE.MathUtils.degToRad(attachment.rotationDeg.x),
    THREE.MathUtils.degToRad(attachment.rotationDeg.y),
    THREE.MathUtils.degToRad(attachment.rotationDeg.z),
  );
  holder.add(compiled.group);
  return holder;
}

export function disposeGroupChildren(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeExternalAssetInstance(child);
  }
}

function mountEntryToSocket(
  socket: THREE.Group,
  entry: CharacterModularAssetEntry | null,
  fallbackAttachment: CharacterAttachmentSpec,
  characterVoxelSizeMeters: number,
  label: string,
  onAsyncUpdate?: (status: MfsAssetLoadStatus) => void,
): MfsAssetLoadStatus {
  disposeGroupChildren(socket);
  socket.userData.pendingAttachmentKey = null;

  if (!entry) {
    socket.visible = false;
    return 'missing';
  }

  const attachment = entry.attachment ?? fallbackAttachment;
  const cacheKey = getCharacterAssetCacheKey(entry.category, entry.id);

  const attachParsed = (parsed: ParsedMfsAsset) => {
    const group = compileMfsAttachmentGroup(
      parsed,
      attachment,
      characterVoxelSizeMeters,
      `Hero_${label}_${entry.id}`,
    );
    socket.add(group);
  };

  const syncParsed = externalAssetLoader.getCachedParsedMfsSync(cacheKey);
  if (syncParsed) {
    attachParsed(syncParsed);
    socket.visible = true;
    return 'loaded';
  }

  const currentStatus = externalAssetLoader.getParsedMfsStatus(cacheKey);
  if (currentStatus === 'missing') {
    socket.visible = false;
    return 'missing';
  }

  socket.userData.pendingAttachmentKey = cacheKey;
  socket.visible = false;

  void externalAssetLoader.loadParsedMfs(cacheKey, entry.path).then((parsed) => {
    if (socket.userData.pendingAttachmentKey !== cacheKey) return;
    socket.userData.pendingAttachmentKey = null;
    if (parsed) {
      disposeGroupChildren(socket);
      attachParsed(parsed);
      socket.visible = socket.userData.hiddenByArmor !== true;
      onAsyncUpdate?.('loaded');
    } else {
      socket.visible = false;
      onAsyncUpdate?.('missing');
    }
  });

  return 'loading';
}

export interface HeadAttachmentStatuses {
  hair: MfsAssetLoadStatus;
  face: MfsAssetLoadStatus;
}

export function rebuildAppearanceHeadAttachments(
  rigParts: {
    hairSocket: THREE.Group;
    faceSocket: THREE.Group;
    headBoundsLocal: HeadBoundsLocal;
    characterVoxelSizeMeters: number;
    hasHeadArmor: boolean;
  },
  appearance: CharacterAppearanceConfig,
  onAsyncUpdated?: () => void,
): HeadAttachmentStatuses {
  const {
    hairSocket,
    faceSocket,
    headBoundsLocal,
    characterVoxelSizeMeters,
    hasHeadArmor,
  } = rigParts;

  hairSocket.position.set(
    headBoundsLocal.centerX,
    headBoundsLocal.maxY,
    headBoundsLocal.centerZ,
  );
  faceSocket.position.set(
    headBoundsLocal.centerX,
    headBoundsLocal.minY,
    headBoundsLocal.maxZ,
  );

  hairSocket.userData.hiddenByArmor = hasHeadArmor;

  const faceEntry = getCharacterAssetById('face', appearance.face.styleId);
  const hairEntry = getCharacterAssetById('hair', appearance.hair.styleId);

  const faceStatus = mountEntryToSocket(
    faceSocket,
    faceEntry,
    DEFAULT_FACE_ATTACHMENT,
    characterVoxelSizeMeters,
    'Face',
    () => onAsyncUpdated?.(),
  );

  const hairStatus = mountEntryToSocket(
    hairSocket,
    hairEntry,
    DEFAULT_HAIR_ATTACHMENT,
    characterVoxelSizeMeters,
    'Hair',
    () => {
      hairSocket.visible = !hairSocket.userData.hiddenByArmor && hairSocket.children.length > 0;
      onAsyncUpdated?.();
    },
  );

  if (hasHeadArmor) {
    hairSocket.visible = false;
  }

  return {
    hair: hairStatus,
    face: faceStatus,
  };
}
