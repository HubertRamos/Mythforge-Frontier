import { resolveSettlementCharacterSpawn } from '../civilization/civilizationTeleport';
import { SEA_LEVEL } from './worldConfig';
import type { WorldGeographicModel } from './worldData';
import { SavedRespawnAnchor } from './worldPlayerPersistence';

export interface OpenWorldRespawnPose {
  kind: 'starter_camp' | 'bed';
  x: number;
  y: number;
  z: number;
  yaw: number;
  cameraAzimuthDeg: number;
  settlementId: string | null;
}

export interface ResolveOpenWorldRespawnOptions {
  savedAnchor?: SavedRespawnAnchor | null;
  validateBedAnchor?: (anchor: SavedRespawnAnchor) => boolean;
}

/**
 * Resolves the safe Open-World respawn location for a defeated character.
 * Defaults to the starter camp (Burgo de Pedralva or dry continent fallback), while
 * keeping an explicit anchor hook ready for buildable beds in Phase 2.
 */
export function resolveOpenWorldRespawnPose(
  world: WorldGeographicModel,
  options?: ResolveOpenWorldRespawnOptions,
): OpenWorldRespawnPose {
  const anchor = options?.savedAnchor ?? null;
  if (
    anchor &&
    anchor.kind === 'bed' &&
    (!options?.validateBedAnchor || options.validateBedAnchor(anchor))
  ) {
    const geo = world.sampleAt(anchor.x, anchor.z);
    const water = world.sampleWaterAt(anchor.x, anchor.z, 0, geo.elevation);
    const dryEnough =
      !geo.isOcean &&
      (anchor.y >= SEA_LEVEL + 0.25 || (!water.hasWater && geo.elevation >= SEA_LEVEL + 0.25));
    if (dryEnough) {
      return {
        kind: 'bed',
        x: anchor.x,
        y: anchor.y,
        z: anchor.z,
        yaw: anchor.yaw ?? 0,
        cameraAzimuthDeg: ((anchor.yaw ?? 0) * 180) / Math.PI,
        settlementId: null,
      };
    }
  }

  const burghPose = resolveSettlementCharacterSpawn(world, 'set_pedralva_burgh');
  const spawnGeo = world.sampleAt(burghPose.x, burghPose.z);
  const spawnWater = world.sampleWaterAt(
    burghPose.x,
    burghPose.z,
    0,
    spawnGeo.elevation,
  );
  if (spawnGeo.isOcean || spawnWater.hasWater || spawnGeo.elevation < SEA_LEVEL + 0.5) {
    const safeSpawn = world.findCharacterSpawnPoint();
    return {
      kind: 'starter_camp',
      x: safeSpawn.x,
      y: safeSpawn.y,
      z: safeSpawn.z,
      yaw: 0,
      cameraAzimuthDeg: 0,
      settlementId: null,
    };
  }

  const burghY =
    typeof burghPose.y === 'number' && Number.isFinite(burghPose.y)
      ? burghPose.y
      : world.getElevationAt(burghPose.x, burghPose.z);

  return {
    kind: 'starter_camp',
    x: burghPose.x,
    y: burghY,
    z: burghPose.z,
    yaw: burghPose.yaw,
    cameraAzimuthDeg: burghPose.cameraAzimuthDeg,
    settlementId: burghPose.settlementId,
  };
}
