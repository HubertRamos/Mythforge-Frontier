import { FreeCameraPose } from '../camera/freeWorldCamera';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { getOrganizationArchetype } from './civilizationConfigs';
import { CivilizationWorldManager } from './civilizationSimulation';
import {
  CivilizationRecord,
  FactionOriginKind,
  SettlementRecord,
  SettlementScale,
} from './civilizationTypes';

export interface CivilizationTeleportDestination {
  id: string;
  societyId: string;
  societyName: string;
  societyOriginKind: FactionOriginKind;
  organizationType: string;
  organizationLabel: string;
  settlementId: string;
  settlementName: string;
  settlementScale: SettlementScale;
  settlementScaleLabel: string;
  isCapital: boolean;
  isDistrictFocus?: boolean;
  continentIndex: number;
  continentName: string | null;
  x: number;
  y: number;
  z: number;
  population: number;
  accentColorHex: string;
}

const SETTLEMENT_SCALE_LABELS: Record<SettlementScale, string> = {
  administrative_center: 'Centro Administrativo',
  city: 'Cidade',
  fortress: 'Fortaleza',
  town: 'Vila',
  village: 'Aldeia',
  specialized: 'Posto Especializado',
  camp: 'Acampamento',
};

const SETTLEMENT_SCALE_PRIORITY: Record<SettlementScale, number> = {
  administrative_center: 7,
  city: 6,
  fortress: 5,
  town: 4,
  village: 3,
  specialized: 2,
  camp: 1,
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Builds the live list of teleport destinations exclusively from civilizations and settlements
 * actually generated/active in `CivilizationWorldManager`. Never invents ungenerated destinations.
 */
export function buildCivilizationTeleportDestinations(
  civManager: CivilizationWorldManager,
): CivilizationTeleportDestination[] {
  const world = civManager.world;
  const continents = world.getContinents();
  const societies = civManager.getSocieties();
  const settlements = civManager.getSettlements();

  const societyMap = new Map<string, CivilizationRecord>();
  for (let i = 0; i < societies.length; i++) {
    const s = societies[i];
    if (s.status === 'dissolved') continue;
    societyMap.set(s.id, s);
  }

  const bySociety = new Map<string, SettlementRecord[]>();
  for (let i = 0; i < settlements.length; i++) {
    const st = settlements[i];
    if (st.lifecycleState === 'destroyed' || st.lifecycleState === 'abandoned') continue;
    if (!societyMap.has(st.societyId)) continue;
    let list = bySociety.get(st.societyId);
    if (!list) {
      list = [];
      bySociety.set(st.societyId, list);
    }
    list.push(st);
  }

  // Order established societies before emergent ones, preserving deterministic creation order within each
  const orderedSocieties = societies
    .filter((s) => s.status !== 'dissolved' && (bySociety.get(s.id)?.length ?? 0) > 0)
    .sort((a, b) => {
      if (a.originKind !== b.originKind) {
        return a.originKind === 'established' ? -1 : 1;
      }
      return 0;
    });

  const destinations: CivilizationTeleportDestination[] = [];
  for (let i = 0; i < orderedSocieties.length; i++) {
    const soc = orderedSocieties[i];
    const orgArch = getOrganizationArchetype(soc.organizationType);
    const socSettlements = [...(bySociety.get(soc.id) ?? [])].sort((a, b) => {
      if (a.isCapital !== b.isCapital) return a.isCapital ? -1 : 1;
      const pa = SETTLEMENT_SCALE_PRIORITY[a.scale] ?? 0;
      const pb = SETTLEMENT_SCALE_PRIORITY[b.scale] ?? 0;
      if (pa !== pb) return pb - pa;
      return b.population - a.population;
    });

    for (let j = 0; j < socSettlements.length; j++) {
      const st = socSettlements[j];
      const continentName =
        st.continentIndex >= 0 ? continents[st.continentIndex]?.name ?? null : null;
      const baseScaleLabel = SETTLEMENT_SCALE_LABELS[st.scale] ?? 'Assentamento';
      const settlementScaleLabel =
        st.isCapital && st.scale !== 'administrative_center'
          ? `Capital · ${baseScaleLabel}`
          : baseScaleLabel;

      destinations.push({
        id: `civtp:${soc.id}:${st.id}`,
        societyId: soc.id,
        societyName: soc.name,
        societyOriginKind: soc.originKind,
        organizationType: String(soc.organizationType),
        organizationLabel: orgArch.displayName,
        settlementId: st.id,
        settlementName: st.name,
        settlementScale: st.scale,
        settlementScaleLabel,
        isCapital: st.isCapital,
        continentIndex: st.continentIndex,
        continentName,
        x: st.x,
        y: st.y,
        z: st.z,
        population: st.population,
        accentColorHex: soc.culturalIdentity.mapColorHex,
      });

      const districts = st.physicalLayout?.districts;
      if (districts && districts.length > 0) {
        for (let d = 0; d < districts.length; d++) {
          const dist = districts[d];
          destinations.push({
            id: `civtp:${soc.id}:${st.id}:${dist.id}`,
            societyId: soc.id,
            societyName: soc.name,
            societyOriginKind: soc.originKind,
            organizationType: String(soc.organizationType),
            organizationLabel: orgArch.displayName,
            settlementId: st.id,
            settlementName: `${st.name} · ${dist.name}`,
            settlementScale: st.scale,
            settlementScaleLabel: dist.name,
            isCapital: st.isCapital,
            isDistrictFocus: true,
            continentIndex: st.continentIndex,
            continentName,
            x: dist.x,
            y: dist.y,
            z: dist.z,
            population: st.population,
            accentColorHex: soc.culturalIdentity.mapColorHex,
          });
        }
      }
    }
  }

  return destinations;
}

/**
 * Computes a collision-free aerial camera pose overlooking a civilization settlement.
 * Evaluates terrain elevation at the target, camera vantage point, and sightline midpoint
 * so teleporting never places the camera underground or clips inside hills/cliffs.
 */
export function computeSafeFlightTeleportPose(
  world: WorldGeographicModel,
  dest: Pick<
    CivilizationTeleportDestination,
    'x' | 'y' | 'z' | 'settlementScale' | 'isCapital' | 'isDistrictFocus'
  >,
): FreeCameraPose {
  const targetX = clamp(dest.x, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32);
  const targetZ = clamp(dest.z, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32);
  const targetGroundY = Math.max(SEA_LEVEL, world.getElevationAt(targetX, targetZ), dest.y);

  const isMajor =
    !dest.isDistrictFocus &&
    (dest.isCapital ||
      dest.settlementScale === 'administrative_center' ||
      dest.settlementScale === 'city');
  const isMid =
    Boolean(dest.isDistrictFocus) ||
    dest.settlementScale === 'town' ||
    dest.settlementScale === 'fortress';

  const offsetDist = isMajor ? 112 : isMid ? 68 : 54;
  const clearanceAboveTarget = isMajor ? 56 : isMid ? 34 : 28;

  // Test 4 candidate vantage bearings around the settlement and choose the clearest open slope
  const candidateAngles = [
    Math.PI * 0.35, // SSE
    Math.PI * 0.65, // SSW
    -Math.PI * 0.35, // NNE
    -Math.PI * 0.65, // NNW
  ];

  let bestCamX = targetX;
  let bestCamZ = targetZ + offsetDist;
  let bestCamGroundY = Infinity;
  let bestMidGroundY = targetGroundY;

  for (let i = 0; i < candidateAngles.length; i++) {
    const ang = candidateAngles[i];
    const cx = clamp(targetX + Math.cos(ang) * offsetDist, -WORLD_HALF_SIZE + 16, WORLD_HALF_SIZE - 16);
    const cz = clamp(targetZ + Math.sin(ang) * offsetDist, -WORLD_HALF_SIZE + 16, WORLD_HALF_SIZE - 16);
    const camElev = Math.max(SEA_LEVEL, world.getElevationAt(cx, cz));
    const midElev = Math.max(
      SEA_LEVEL,
      world.getElevationAt((targetX + cx) * 0.5, (targetZ + cz) * 0.5),
    );
    const obstacleCost = Math.max(camElev, midElev * 0.95);
    if (obstacleCost < bestCamGroundY) {
      bestCamGroundY = obstacleCost;
      bestCamX = cx;
      bestCamZ = cz;
      bestMidGroundY = midElev;
    }
  }

  const camGroundExact = Math.max(SEA_LEVEL, world.getElevationAt(bestCamX, bestCamZ));
  const safeCamY = Math.max(
    targetGroundY + clearanceAboveTarget,
    camGroundExact + 20,
    bestMidGroundY + 14,
    SEA_LEVEL + 18,
  );

  const dx = targetX - bestCamX;
  const dy = targetGroundY + 2 - safeCamY;
  const dz = targetZ - bestCamZ;
  const horiz = Math.max(1, Math.hypot(dx, dz));

  const yawDeg = Number(((Math.atan2(-dx, -dz) * 180) / Math.PI).toFixed(1));
  const rawPitchDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  const pitchDeg = Number(clamp(rawPitchDeg, -76, -12).toFixed(1));

  return {
    x: Number(bestCamX.toFixed(2)),
    y: Number(safeCamY.toFixed(2)),
    z: Number(bestCamZ.toFixed(2)),
    yawDeg,
    pitchDeg,
  };
}

export interface SettlementCharacterSpawnPose {
  x: number;
  y?: number;
  z: number;
  yaw: number;
  cameraAzimuthDeg: number;
  settlementId: string | null;
}

function isWalkableDryGround(world: WorldGeographicModel, x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const geo = world.sampleAt(x, z);
  const water = world.sampleWaterAt(x, z, 0, geo.elevation);
  if (geo.isOcean || water.hasWater || geo.elevation < SEA_LEVEL + 0.5) return false;
  if (world.isNearCaveOpening(x, z, 4)) return false;
  return true;
}

function finalizeSettlementSpawnPose(
  world: WorldGeographicModel,
  pose: SettlementCharacterSpawnPose,
  fallbackX?: number,
  fallbackZ?: number,
): SettlementCharacterSpawnPose {
  if (isWalkableDryGround(world, pose.x, pose.z)) {
    return pose;
  }
  if (
    fallbackX !== undefined &&
    fallbackZ !== undefined &&
    isWalkableDryGround(world, fallbackX, fallbackZ)
  ) {
    return {
      ...pose,
      x: Number(fallbackX.toFixed(2)),
      z: Number(fallbackZ.toFixed(2)),
    };
  }
  const safe = world.findCharacterSpawnPoint();
  return {
    x: safe.x,
    y: safe.y,
    z: safe.z,
    yaw: 0,
    cameraAzimuthDeg: 0,
    settlementId: null,
  };
}

/**
 * Resolves a collision-free character spawn pose inside a settlement (defaulting to
 * Burgo de Pedralva's cobblestone Largo da Balança when available), falling back safely
 * to `world.findCharacterSpawnPoint()` if the settlement or spawn tile is not dry land.
 */
export function resolveSettlementCharacterSpawn(
  world: WorldGeographicModel,
  settlementId = 'set_pedralva_burgh',
  focusTarget?: string | null,
): SettlementCharacterSpawnPose {
  const civs = world.getCivilizations();
  const targetSettlement =
    civs.getSettlementById(settlementId) ??
    civs.getSettlementById('set_pedralva_burgh') ??
    civs.getSettlementById('set_reference_city') ??
    civs.getSettlements()[0];
  const layout = targetSettlement?.physicalLayout;

  if (!targetSettlement || !layout || !isWalkableDryGround(world, targetSettlement.x, targetSettlement.z)) {
    const fallback = world.findCharacterSpawnPoint();
    return {
      x: fallback.x,
      y: fallback.y,
      z: fallback.z,
      yaw: 0,
      cameraAzimuthDeg: 0,
      settlementId: null,
    };
  }

  const target = focusTarget ?? '';

  if (targetSettlement.id === 'set_pedralva_burgh') {
    const gateBp = layout.buildings.find((b) => b.role === 'gatehouse');
    const civicBp = layout.buildings.find((b) => b.role === 'civic_hall');

    if ((target === 'gate' || target === 'castle') && gateBp) {
      const cos = Math.cos(gateBp.yaw);
      const sin = Math.sin(gateBp.yaw);
      const lx = 0;
      const lz = 11.5;
      const spawnX = gateBp.centerX + (lx * cos + lz * sin);
      const spawnZ = gateBp.centerZ + (-lx * sin + lz * cos);
      const dx = gateBp.centerX - spawnX;
      const dz = gateBp.centerZ - spawnZ;
      return finalizeSettlementSpawnPose(
        world,
        {
          x: Number(spawnX.toFixed(2)),
          z: Number(spawnZ.toFixed(2)),
          yaw: Math.atan2(dx, dz),
          cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    if (target === 'civic' && civicBp) {
      const spawnX = civicBp.centerX + 14.5;
      const spawnZ = civicBp.centerZ + 4.4;
      const lx = civicBp.centerX - spawnX;
      const lz = civicBp.centerZ - spawnZ;
      return finalizeSettlementSpawnPose(
        world,
        {
          x: Number(spawnX.toFixed(2)),
          z: Number(spawnZ.toFixed(2)),
          yaw: Math.atan2(lx, lz),
          cameraAzimuthDeg: (Math.atan2(-lx, -lz) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    if (
      target === 'oldcore' ||
      target === 'craft' ||
      target === 'residential' ||
      target === 'market'
    ) {
      const distMap: Record<string, string> = {
        oldcore: 'dist_old_core',
        craft: 'dist_craft',
        residential: 'dist_residential',
        market: 'dist_market',
      };
      const dist = layout.districts?.find((d) => d.id === distMap[target]);
      const anchorX = dist?.x ?? layout.plazaX;
      const anchorZ = dist?.z ?? layout.plazaZ;
      const offX = target === 'oldcore' ? 8.5 : target === 'craft' ? -9.5 : -7.5;
      const offZ = target === 'market' ? 9.5 : 8.5;
      const spawnX = anchorX + offX;
      const spawnZ = anchorZ + offZ;
      const dx = anchorX - spawnX;
      const dz = anchorZ - spawnZ;
      return finalizeSettlementSpawnPose(
        world,
        {
          x: Number(spawnX.toFixed(2)),
          z: Number(spawnZ.toFixed(2)),
          yaw: Math.atan2(dx, dz),
          cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    // Default Burgo de Pedralva spawn: open cobblestone Largo da Balança entrance looking NNW down Eixo Mercantil
    const focusX = layout.plazaX + 6.5;
    const focusZ = layout.plazaZ - 16.0;
    const spawnX = layout.plazaX + 8.5;
    const spawnZ = layout.plazaZ + 25.8;
    const dx = focusX - spawnX;
    const dz = focusZ - spawnZ;
    return finalizeSettlementSpawnPose(
      world,
      {
        x: Number(spawnX.toFixed(2)),
        z: Number(spawnZ.toFixed(2)),
        yaw: Math.atan2(dx, dz),
        cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
        settlementId: targetSettlement.id,
      },
      targetSettlement.x,
      targetSettlement.z,
    );
  }

  if (targetSettlement.id === 'set_reference_city') {
    const gateBp = layout.buildings.find((b) => b.role === 'gatehouse');
    const mirBp = layout.buildings.find((b) => b.role === 'castle_overlook');
    const keepBp = layout.buildings.find((b) => b.role === 'castle_keep');

    if (target === 'castle' && gateBp) {
      const cos = Math.cos(gateBp.yaw);
      const sin = Math.sin(gateBp.yaw);
      const lx = 0;
      const lz = 9.2;
      const spawnX = gateBp.centerX + (lx * cos + lz * sin);
      const spawnZ = gateBp.centerZ + (-lx * sin + lz * cos);
      const dx = gateBp.centerX - spawnX;
      const dz = gateBp.centerZ - spawnZ;
      return finalizeSettlementSpawnPose(
        world,
        {
          x: spawnX,
          z: spawnZ,
          yaw: Math.atan2(dx, dz),
          cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    if (target === 'mirante' && mirBp) {
      const sin = Math.sin(mirBp.yaw);
      const cos = Math.cos(mirBp.yaw);
      const spawnX = mirBp.centerX + 0.8 * sin;
      const spawnZ = mirBp.centerZ + 0.8 * cos;
      const outX = -sin;
      const outZ = -cos;
      return finalizeSettlementSpawnPose(
        world,
        {
          x: spawnX,
          y: mirBp.centerY + 0.24,
          z: spawnZ,
          yaw: Math.atan2(outX, outZ),
          cameraAzimuthDeg: (Math.atan2(-outX, -outZ) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    if (target === 'artisans' || target === 'archive') {
      const distId = target === 'artisans' ? 'dist_artisans' : 'dist_archive';
      const dist = layout.districts?.find((d) => d.id === distId);
      const anchorX = dist?.x ?? layout.plazaX;
      const anchorZ = dist?.z ?? layout.plazaZ;
      const dx = layout.plazaX - anchorX;
      const dz = layout.plazaZ - anchorZ;
      const len = Math.max(1, Math.hypot(dx, dz));
      return finalizeSettlementSpawnPose(
        world,
        {
          x: anchorX + (dx / len) * 6.0,
          z: anchorZ + (dz / len) * 6.0,
          yaw: Math.atan2(-dx, -dz),
          cameraAzimuthDeg: (Math.atan2(dx, dz) * 180) / Math.PI,
          settlementId: targetSettlement.id,
        },
        targetSettlement.x,
        targetSettlement.z,
      );
    }

    // Default Reference City spawn: Market Plaza cobblestone edge facing fountain & Castelo beyond
    const focusX = keepBp?.centerX ?? layout.plazaX;
    const focusZ = keepBp?.centerZ ?? layout.plazaZ - 40;
    const dx = focusX - layout.plazaX;
    const dz = focusZ - layout.plazaZ;
    const len = Math.max(1, Math.hypot(dx, dz));
    return finalizeSettlementSpawnPose(
      world,
      {
        x: layout.plazaX - (dx / len) * 4.8,
        z: layout.plazaZ - (dz / len) * 4.8,
        yaw: Math.atan2(dx, dz),
        cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
        settlementId: targetSettlement.id,
      },
      targetSettlement.x,
      targetSettlement.z,
    );
  }

  // Rural village or general settlement spawn: open plaza ring / arrival path looking toward well & tavern/inn
  const innBp =
    layout.buildings.find((b) => b.role === 'tavern_guild') ??
    layout.buildings.find((b) => b.role === 'civic_hall') ??
    layout.buildings.find((b) => b.role === 'dwelling');
  const arrivalAnchor = layout.districts?.find((d) => d.id === 'dist_village_arrival');
  if (arrivalAnchor) {
    const dx = layout.plazaX - arrivalAnchor.x;
    const dz = layout.plazaZ - arrivalAnchor.z;
    const len = Math.max(1, Math.hypot(dx, dz));
    const isArrivalFocus = target === 'arrival';
    const spawnX = isArrivalFocus ? arrivalAnchor.x : layout.plazaX - (dx / len) * 4.2;
    const spawnZ = isArrivalFocus ? arrivalAnchor.z : layout.plazaZ - (dz / len) * 4.2;
    return finalizeSettlementSpawnPose(
      world,
      {
        x: Number(spawnX.toFixed(2)),
        z: Number(spawnZ.toFixed(2)),
        yaw: Math.atan2(dx, dz),
        cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
        settlementId: targetSettlement.id,
      },
      targetSettlement.x,
      targetSettlement.z,
    );
  }

  const targetX = innBp?.centerX ?? layout.plazaX;
  const targetZ = innBp?.centerZ ?? layout.plazaZ - 14;
  const dx = targetX - layout.plazaX;
  const dz = targetZ - layout.plazaZ;
  const len = Math.max(1, Math.hypot(dx, dz));
  return finalizeSettlementSpawnPose(
    world,
    {
      x: Number((layout.plazaX - (dx / len) * 3.8).toFixed(2)),
      z: Number((layout.plazaZ - (dz / len) * 3.8).toFixed(2)),
      yaw: Math.atan2(dx, dz),
      cameraAzimuthDeg: (Math.atan2(-dx, -dz) * 180) / Math.PI,
      settlementId: targetSettlement.id,
    },
    targetSettlement.x,
    targetSettlement.z,
  );
}

