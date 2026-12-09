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
