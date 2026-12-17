import { clamp } from '../core/math';
import { EcosystemType } from '../world/ecosystemGenerator';
import { VEGETATION_CATALOG } from '../world/vegetationCatalog';
import { generateChunkVegetationData } from '../world/vegetationPlacement';
import { CHUNK_SIZE_X, CHUNK_SIZE_Z } from '../world/worldConfig';
import { WorldGeographicModel } from '../world/worldData';
import { FAUNA_CATALOG, FaunaSpeciesId } from './faunaCatalog';

export type FaunaDiet = 'herbivore' | 'omnivore' | 'carnivore' | 'piscivore' | 'elemental';
export type FaunaActivitySchedule = 'diurnal' | 'crepuscular' | 'nocturnal' | 'any';
export type FaunaSocialMode = 'herd' | 'sounder' | 'pack' | 'solitary' | 'school';
export type SpeciesRelation =
  | 'prey'
  | 'predator'
  | 'rival'
  | 'herd_ally'
  | 'pack_ally'
  | 'neutral';
export type HabitatSuitability = 'preferred' | 'tolerated' | 'unsuitable';

export interface FaunaBiologicalNeeds {
  hunger: number; // 0 (full) .. 100 (starving)
  thirst: number; // 0 (hydrated) .. 100 (parched)
  fatigue: number; // 0 (rested) .. 100 (exhausted)
  fear: number; // 0 (calm) .. 100 (panicked)
  territorialStress: number; // 0 (calm) .. 100 (enraged)
}

export interface FaunaPersonality {
  boldness: number; // 0..1
  curiosity: number; // 0..1
  metabolism: number; // 0.8..1.25
}

export interface FaunaPerceptionProfile {
  sightDistance: number;
  fovDeg: number;
  hearingRadius: number;
  alertMemorySeconds: number;
}

export interface FaunaEcologyProfile {
  speciesId: FaunaSpeciesId;
  diet: FaunaDiet;
  activitySchedule: FaunaActivitySchedule;
  socialMode: FaunaSocialMode;
  preferredEcosystems: readonly EcosystemType[];
  toleratedEcosystems: readonly EcosystemType[];
  unsuitableEcosystems: readonly EcosystemType[];
  waterAffinity: number; // 0..1 (1 = river/lake dependant or aquatic)
  temperatureRange: readonly [number, number]; // EcosystemSample.temperature (~ -0.25..1.15)
  regionDensityCap: number;
  homeRangeRadius: number;
  maxChaseDistance: number;
  perception: FaunaPerceptionProfile;
  preySpecies: readonly FaunaSpeciesId[];
  predatorSpecies: readonly FaunaSpeciesId[];
  rivalSpecies: readonly FaunaSpeciesId[];
}

export interface FaunaEcologicalResourceSpot {
  kind: 'food' | 'water' | 'cover';
  x: number;
  y: number;
  z: number;
}

export const FAUNA_ECOLOGY_PROFILES: Record<FaunaSpeciesId, FaunaEcologyProfile> = {
  meadow_stag: {
    speciesId: 'meadow_stag',
    diet: 'herbivore',
    activitySchedule: 'crepuscular',
    socialMode: 'herd',
    preferredEcosystems: ['grassland', 'woodland', 'temperate_forest'],
    toleratedEcosystems: ['dense_forest', 'tropical_forest', 'boreal_taiga', 'wetland'],
    unsuitableEcosystems: ['volcanic_barren', 'arid_scrub'],
    waterAffinity: 0.55,
    temperatureRange: [0.05, 0.82],
    regionDensityCap: 6,
    homeRangeRadius: 34,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 24,
      fovDeg: 210,
      hearingRadius: 12,
      alertMemorySeconds: 9,
    },
    preySpecies: [],
    predatorSpecies: ['timber_wolf', 'dune_stalker', 'brown_bear'],
    rivalSpecies: ['wild_boar'],
  },
  wild_boar: {
    speciesId: 'wild_boar',
    diet: 'omnivore',
    activitySchedule: 'crepuscular',
    socialMode: 'sounder',
    preferredEcosystems: ['woodland', 'dense_forest', 'temperate_forest'],
    toleratedEcosystems: ['grassland', 'wetland', 'savanna'],
    unsuitableEcosystems: ['volcanic_barren', 'alpine_tundra'],
    waterAffinity: 0.45,
    temperatureRange: [0.1, 0.88],
    regionDensityCap: 4,
    homeRangeRadius: 28,
    maxChaseDistance: 18,
    perception: {
      sightDistance: 16,
      fovDeg: 135,
      hearingRadius: 11,
      alertMemorySeconds: 8,
    },
    preySpecies: ['meadow_hare'],
    predatorSpecies: ['timber_wolf', 'brown_bear'],
    rivalSpecies: ['meadow_stag', 'highland_aurochs'],
  },
  meadow_hare: {
    speciesId: 'meadow_hare',
    diet: 'herbivore',
    activitySchedule: 'crepuscular',
    socialMode: 'solitary',
    preferredEcosystems: ['grassland', 'woodland', 'temperate_forest'],
    toleratedEcosystems: ['dense_forest', 'boreal_taiga', 'savanna', 'wetland'],
    unsuitableEcosystems: ['volcanic_barren'],
    waterAffinity: 0.25,
    temperatureRange: [0.0, 0.86],
    regionDensityCap: 6,
    homeRangeRadius: 20,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 21,
      fovDeg: 270,
      hearingRadius: 13.5,
      alertMemorySeconds: 7.5,
    },
    preySpecies: [],
    predatorSpecies: ['timber_wolf', 'highland_eagle', 'dune_stalker', 'wild_boar'],
    rivalSpecies: [],
  },
  highland_aurochs: {
    speciesId: 'highland_aurochs',
    diet: 'herbivore',
    activitySchedule: 'diurnal',
    socialMode: 'herd',
    preferredEcosystems: ['grassland', 'savanna', 'alpine_tundra'],
    toleratedEcosystems: ['woodland', 'montane_forest', 'boreal_taiga'],
    unsuitableEcosystems: ['volcanic_barren', 'wetland'],
    waterAffinity: 0.4,
    temperatureRange: [-0.08, 0.84],
    regionDensityCap: 4,
    homeRangeRadius: 32,
    maxChaseDistance: 20,
    perception: {
      sightDistance: 17,
      fovDeg: 155,
      hearingRadius: 10,
      alertMemorySeconds: 8,
    },
    preySpecies: [],
    predatorSpecies: ['timber_wolf', 'brown_bear'],
    rivalSpecies: ['wild_boar'],
  },
  timber_wolf: {
    speciesId: 'timber_wolf',
    diet: 'carnivore',
    activitySchedule: 'nocturnal',
    socialMode: 'pack',
    preferredEcosystems: ['dense_forest', 'temperate_forest', 'boreal_taiga'],
    toleratedEcosystems: ['montane_forest', 'woodland', 'alpine_tundra', 'grassland'],
    unsuitableEcosystems: ['volcanic_barren', 'arid_scrub'],
    waterAffinity: 0.35,
    temperatureRange: [-0.15, 0.72],
    regionDensityCap: 4,
    homeRangeRadius: 46,
    maxChaseDistance: 36,
    perception: {
      sightDistance: 26,
      fovDeg: 145,
      hearingRadius: 15,
      alertMemorySeconds: 11,
    },
    preySpecies: ['meadow_stag', 'meadow_hare', 'wild_boar'],
    predatorSpecies: [],
    rivalSpecies: ['brown_bear', 'dune_stalker'],
  },
  brown_bear: {
    speciesId: 'brown_bear',
    diet: 'omnivore',
    activitySchedule: 'diurnal',
    socialMode: 'solitary',
    preferredEcosystems: ['dense_forest', 'temperate_forest', 'boreal_taiga', 'montane_forest'],
    toleratedEcosystems: ['woodland', 'wetland'],
    unsuitableEcosystems: ['volcanic_barren', 'arid_scrub', 'coastal_dunes'],
    waterAffinity: 0.75,
    temperatureRange: [-0.12, 0.74],
    regionDensityCap: 2,
    homeRangeRadius: 48,
    maxChaseDistance: 22,
    perception: {
      sightDistance: 20,
      fovDeg: 130,
      hearingRadius: 14,
      alertMemorySeconds: 10,
    },
    preySpecies: ['river_trout', 'meadow_hare', 'wild_boar'],
    predatorSpecies: [],
    rivalSpecies: ['timber_wolf', 'highland_aurochs'],
  },
  dune_stalker: {
    speciesId: 'dune_stalker',
    diet: 'carnivore',
    activitySchedule: 'nocturnal',
    socialMode: 'solitary',
    preferredEcosystems: ['arid_scrub', 'coastal_dunes'],
    toleratedEcosystems: ['savanna'],
    unsuitableEcosystems: ['boreal_taiga', 'alpine_tundra', 'wetland'],
    waterAffinity: 0.12,
    temperatureRange: [0.42, 1.05],
    regionDensityCap: 3,
    homeRangeRadius: 44,
    maxChaseDistance: 34,
    perception: {
      sightDistance: 24,
      fovDeg: 140,
      hearingRadius: 13,
      alertMemorySeconds: 9,
    },
    preySpecies: ['meadow_hare', 'meadow_stag'],
    predatorSpecies: [],
    rivalSpecies: ['timber_wolf'],
  },
  marsh_toad: {
    speciesId: 'marsh_toad',
    diet: 'omnivore',
    activitySchedule: 'crepuscular',
    socialMode: 'solitary',
    preferredEcosystems: ['wetland'],
    toleratedEcosystems: ['coastal_dunes'],
    unsuitableEcosystems: ['arid_scrub', 'volcanic_barren', 'alpine_tundra'],
    waterAffinity: 0.9,
    temperatureRange: [0.22, 0.92],
    regionDensityCap: 4,
    homeRangeRadius: 16,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 12,
      fovDeg: 200,
      hearingRadius: 9,
      alertMemorySeconds: 5,
    },
    preySpecies: [],
    predatorSpecies: ['highland_eagle', 'coastal_gull'],
    rivalSpecies: [],
  },
  ember_golem: {
    speciesId: 'ember_golem',
    diet: 'elemental',
    activitySchedule: 'any',
    socialMode: 'solitary',
    preferredEcosystems: ['volcanic_barren'],
    toleratedEcosystems: ['alpine_tundra', 'montane_forest'],
    unsuitableEcosystems: ['wetland', 'tropical_forest'],
    waterAffinity: 0,
    temperatureRange: [0.35, 1.2],
    regionDensityCap: 1,
    homeRangeRadius: 30,
    maxChaseDistance: 24,
    perception: {
      sightDistance: 22,
      fovDeg: 160,
      hearingRadius: 12,
      alertMemorySeconds: 12,
    },
    preySpecies: [],
    predatorSpecies: [],
    rivalSpecies: [],
  },
  river_trout: {
    speciesId: 'river_trout',
    diet: 'omnivore',
    activitySchedule: 'diurnal',
    socialMode: 'school',
    preferredEcosystems: ['grassland', 'dense_forest', 'woodland', 'wetland'],
    toleratedEcosystems: ['alpine_tundra', 'savanna'],
    unsuitableEcosystems: ['volcanic_barren'],
    waterAffinity: 1,
    temperatureRange: [-0.05, 0.85],
    regionDensityCap: 7,
    homeRangeRadius: 24,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 12,
      fovDeg: 240,
      hearingRadius: 8,
      alertMemorySeconds: 6,
    },
    preySpecies: [],
    predatorSpecies: ['brown_bear', 'highland_eagle', 'coastal_gull'],
    rivalSpecies: [],
  },
  coral_reef_fish: {
    speciesId: 'coral_reef_fish',
    diet: 'herbivore',
    activitySchedule: 'diurnal',
    socialMode: 'school',
    preferredEcosystems: ['coastal_dunes', 'savanna'],
    toleratedEcosystems: ['grassland', 'arid_scrub'],
    unsuitableEcosystems: ['volcanic_barren'],
    waterAffinity: 1,
    temperatureRange: [0.25, 1.0],
    regionDensityCap: 8,
    homeRangeRadius: 22,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 11,
      fovDeg: 240,
      hearingRadius: 7,
      alertMemorySeconds: 5,
    },
    preySpecies: [],
    predatorSpecies: ['reef_shark'],
    rivalSpecies: [],
  },
  reef_shark: {
    speciesId: 'reef_shark',
    diet: 'carnivore',
    activitySchedule: 'any',
    socialMode: 'solitary',
    preferredEcosystems: ['coastal_dunes'],
    toleratedEcosystems: ['grassland', 'arid_scrub', 'savanna'],
    unsuitableEcosystems: ['alpine_tundra'],
    waterAffinity: 1,
    temperatureRange: [0.15, 1.0],
    regionDensityCap: 2,
    homeRangeRadius: 42,
    maxChaseDistance: 32,
    perception: {
      sightDistance: 26,
      fovDeg: 180,
      hearingRadius: 16,
      alertMemorySeconds: 10,
    },
    preySpecies: ['coral_reef_fish'],
    predatorSpecies: [],
    rivalSpecies: ['abyssal_leviathan_ray'],
  },
  abyssal_leviathan_ray: {
    speciesId: 'abyssal_leviathan_ray',
    diet: 'carnivore',
    activitySchedule: 'nocturnal',
    socialMode: 'solitary',
    preferredEcosystems: ['coastal_dunes', 'volcanic_barren'],
    toleratedEcosystems: ['alpine_tundra'],
    unsuitableEcosystems: [],
    waterAffinity: 1,
    temperatureRange: [-0.25, 0.9],
    regionDensityCap: 2,
    homeRangeRadius: 45,
    maxChaseDistance: 28,
    perception: {
      sightDistance: 24,
      fovDeg: 200,
      hearingRadius: 14,
      alertMemorySeconds: 10,
    },
    preySpecies: ['coral_reef_fish'],
    predatorSpecies: [],
    rivalSpecies: ['reef_shark'],
  },
  forest_songbird: {
    speciesId: 'forest_songbird',
    diet: 'herbivore',
    activitySchedule: 'diurnal',
    socialMode: 'herd',
    preferredEcosystems: ['dense_forest', 'temperate_forest', 'woodland'],
    toleratedEcosystems: ['tropical_forest', 'grassland', 'wetland'],
    unsuitableEcosystems: ['volcanic_barren'],
    waterAffinity: 0.3,
    temperatureRange: [0.05, 0.9],
    regionDensityCap: 5,
    homeRangeRadius: 28,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 16,
      fovDeg: 260,
      hearingRadius: 11,
      alertMemorySeconds: 6,
    },
    preySpecies: [],
    predatorSpecies: ['highland_eagle'],
    rivalSpecies: [],
  },
  coastal_gull: {
    speciesId: 'coastal_gull',
    diet: 'piscivore',
    activitySchedule: 'diurnal',
    socialMode: 'herd',
    preferredEcosystems: ['coastal_dunes', 'wetland'],
    toleratedEcosystems: ['grassland', 'arid_scrub'],
    unsuitableEcosystems: ['volcanic_barren', 'alpine_tundra'],
    waterAffinity: 0.85,
    temperatureRange: [0.0, 0.95],
    regionDensityCap: 5,
    homeRangeRadius: 36,
    maxChaseDistance: 0,
    perception: {
      sightDistance: 20,
      fovDeg: 230,
      hearingRadius: 10,
      alertMemorySeconds: 6,
    },
    preySpecies: ['river_trout', 'marsh_toad'],
    predatorSpecies: ['highland_eagle'],
    rivalSpecies: [],
  },
  highland_eagle: {
    speciesId: 'highland_eagle',
    diet: 'carnivore',
    activitySchedule: 'diurnal',
    socialMode: 'solitary',
    preferredEcosystems: ['alpine_tundra', 'montane_forest', 'boreal_taiga'],
    toleratedEcosystems: ['woodland', 'savanna', 'volcanic_barren', 'grassland'],
    unsuitableEcosystems: ['dense_forest'],
    waterAffinity: 0.35,
    temperatureRange: [-0.2, 0.82],
    regionDensityCap: 2,
    homeRangeRadius: 56,
    maxChaseDistance: 44,
    perception: {
      sightDistance: 38,
      fovDeg: 170,
      hearingRadius: 12,
      alertMemorySeconds: 10,
    },
    preySpecies: ['meadow_hare', 'river_trout', 'marsh_toad', 'forest_songbird'],
    predatorSpecies: [],
    rivalSpecies: ['aether_wyvern'],
  },
  aether_wyvern: {
    speciesId: 'aether_wyvern',
    diet: 'carnivore',
    activitySchedule: 'any',
    socialMode: 'solitary',
    preferredEcosystems: ['volcanic_barren', 'alpine_tundra'],
    toleratedEcosystems: ['montane_forest', 'coastal_dunes'],
    unsuitableEcosystems: [],
    waterAffinity: 0.15,
    temperatureRange: [-0.25, 1.2],
    regionDensityCap: 1,
    homeRangeRadius: 62,
    maxChaseDistance: 48,
    perception: {
      sightDistance: 36,
      fovDeg: 175,
      hearingRadius: 15,
      alertMemorySeconds: 12,
    },
    preySpecies: ['meadow_stag', 'wild_boar'],
    predatorSpecies: [],
    rivalSpecies: ['highland_eagle'],
  },
};

/**
 * Returns 0.15..1.0 ecological activity intensity for a given normalized world `timeOfDay` (0..1).
 * 0.25 = sunrise (~06:00), 0.5 = noon (12:00), 0.75 = sunset (~18:00), 0.0/1.0 = midnight.
 */
export function computeActivityWeight(
  schedule: FaunaActivitySchedule,
  timeOfDay: number,
): number {
  const tod = ((timeOfDay % 1) + 1) % 1;
  if (schedule === 'any') return 1.0;

  if (schedule === 'diurnal') {
    // Active 0.23..0.77, sleepy at midnight
    const sun = Math.sin(tod * Math.PI * 2 - Math.PI * 0.5); // +1 noon, -1 midnight
    return clamp(0.55 + sun * 0.45, 0.15, 1.0);
  }

  if (schedule === 'nocturnal') {
    // Active 0.74..1.0..0.26
    const moon = -Math.sin(tod * Math.PI * 2 - Math.PI * 0.5);
    return clamp(0.55 + moon * 0.45, 0.2, 1.0);
  }

  // Crepuscular: peaks at dawn (~0.27) and dusk (~0.73), rests more at noon/deep night
  const dawnDist = Math.min(Math.abs(tod - 0.27), 1 - Math.abs(tod - 0.27));
  const duskDist = Math.min(Math.abs(tod - 0.73), 1 - Math.abs(tod - 0.73));
  const peak = Math.exp(-Math.pow(Math.min(dawnDist, duskDist) / 0.12, 2));
  return clamp(0.32 + peak * 0.68, 0.25, 1.0);
}

export function evaluateHabitatSuitability(
  speciesId: FaunaSpeciesId,
  ecoPrimary: EcosystemType,
  temperature: number,
  waterDepth: number,
  isOcean: boolean,
): HabitatSuitability {
  const profile = FAUNA_ECOLOGY_PROFILES[speciesId];
  const sp = FAUNA_CATALOG[speciesId];
  if (sp.domain === 'terrestrial' && (isOcean || waterDepth > sp.maxWaterDepth)) {
    return 'unsuitable';
  }
  if (sp.domain === 'aquatic' && waterDepth < sp.minWaterDepth) {
    return 'unsuitable';
  }
  if (profile.unsuitableEcosystems.includes(ecoPrimary)) {
    return 'unsuitable';
  }
  if (
    temperature < profile.temperatureRange[0] - 0.15 ||
    temperature > profile.temperatureRange[1] + 0.15
  ) {
    return 'unsuitable';
  }
  if (
    profile.preferredEcosystems.includes(ecoPrimary) &&
    temperature >= profile.temperatureRange[0] &&
    temperature <= profile.temperatureRange[1]
  ) {
    return 'preferred';
  }
  if (profile.toleratedEcosystems.includes(ecoPrimary) || sp.ecosystems.includes(ecoPrimary)) {
    return 'tolerated';
  }
  return 'unsuitable';
}

export function evaluateSpeciesRelation(
  observerId: FaunaSpeciesId,
  targetId: FaunaSpeciesId,
): SpeciesRelation {
  const profile = FAUNA_ECOLOGY_PROFILES[observerId];
  if (observerId === targetId) {
    if (profile.socialMode === 'pack') return 'pack_ally';
    if (profile.socialMode === 'herd' || profile.socialMode === 'sounder' || profile.socialMode === 'school') {
      return 'herd_ally';
    }
    return 'neutral';
  }
  if (profile.preySpecies.includes(targetId)) return 'prey';
  if (profile.predatorSpecies.includes(targetId)) return 'predator';
  if (profile.rivalSpecies.includes(targetId)) return 'rival';
  return 'neutral';
}

export function computeTargetDetection(
  observerX: number,
  observerZ: number,
  observerYaw: number,
  profile: FaunaEcologyProfile,
  targetX: number,
  targetZ: number,
  targetNoiseBonus = 0,
  timeOfDay = 0.5,
): { detected: boolean; bySight: boolean; byHearing: boolean; distance: number } {
  const dx = targetX - observerX;
  const dz = targetZ - observerZ;
  const distSq = dx * dx + dz * dz;
  const distance = Math.sqrt(distSq);

  const hearRange = profile.perception.hearingRadius + targetNoiseBonus;
  const byHearing = distance <= hearRange;

  // Nocturnal predators keep sharp night vision; diurnal herbivores lose ~25% sight distance at midnight
  const tod = ((timeOfDay % 1) + 1) % 1;
  const isNight = tod < 0.22 || tod > 0.78;
  const sightMod = isNight && profile.activitySchedule === 'diurnal' ? 0.76 : 1.0;
  const maxSight = profile.perception.sightDistance * sightMod + targetNoiseBonus * 0.4;

  let bySight = false;
  if (distance <= maxSight) {
    if (distance < 0.001) {
      bySight = true;
    } else {
      const fwdX = Math.sin(observerYaw);
      const fwdZ = Math.cos(observerYaw);
      const dot = (dx * fwdX + dz * fwdZ) / distance;
      const cosHalfFov = Math.cos((profile.perception.fovDeg * 0.5 * Math.PI) / 180);
      bySight = dot >= cosHalfFov;
    }
  }

  return {
    detected: bySight || byHearing,
    bySight,
    byHearing,
    distance,
  };
}

export function updateBiologicalNeeds(
  needs: FaunaBiologicalNeeds,
  personality: FaunaPersonality,
  state: string,
  dt: number,
  activityWeight: number,
  hasThreat: boolean,
): void {
  const meta = personality.metabolism;

  // Hunger grows slowly, relieved during foraging or eating after hunt
  if (state === 'forage') {
    needs.hunger = clamp(needs.hunger - dt * 11.5, 0, 100);
  } else {
    const hungerRate = (state === 'flee' || state === 'hunt' ? 1.45 : 0.68) * meta;
    needs.hunger = clamp(needs.hunger + dt * hungerRate, 0, 100);
  }

  // Thirst grows steadily, relieved by drinking
  if (state === 'drink') {
    needs.thirst = clamp(needs.thirst - dt * 16.0, 0, 100);
  } else {
    const thirstRate = (state === 'flee' || state === 'hunt' ? 1.6 : 0.72) * meta;
    needs.thirst = clamp(needs.thirst + dt * thirstRate, 0, 100);
  }

  // Fatigue increases slower when active at natural time of day, faster off-schedule
  if (state === 'rest' || state === 'perch') {
    needs.fatigue = clamp(needs.fatigue - dt * 13.5, 0, 100);
  } else {
    const offSchedulePenalty = 1 + (1 - activityWeight) * 1.15;
    const effort = state === 'flee' || state === 'hunt' || state === 'defend' ? 2.4 : 0.78;
    needs.fatigue = clamp(needs.fatigue + dt * effort * offSchedulePenalty, 0, 100);
  }

  // Fear spikes on threat and cools down cleanly when safe
  if (hasThreat) {
    needs.fear = clamp(needs.fear + dt * 32, 0, 100);
  } else {
    needs.fear = clamp(needs.fear - dt * 8.5, 0, 100);
  }

  // Territorial stress
  if (state === 'defend') {
    needs.territorialStress = clamp(needs.territorialStress + dt * 14, 0, 100);
  } else {
    needs.territorialStress = clamp(needs.territorialStress - dt * 6.5, 0, 100);
  }
}

/**
 * Finds the best nearby ecological point (`water` bank, `food` berry/grass/mushroom patch,
 * or `cover` dense tree/bush shelter) without modifying chunks.
 */
export function findNearbyEcologicalResource(
  originX: number,
  originZ: number,
  kind: 'food' | 'water' | 'cover',
  world: WorldGeographicModel,
  searchRadius = 26,
): FaunaEcologicalResourceSpot | null {
  if (kind === 'water') {
    let bestDistSq = Infinity;
    let best: FaunaEcologicalResourceSpot | null = null;
    for (let ring = 6; ring <= searchRadius; ring += 6) {
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + ring * 0.37;
        const sx = originX + Math.cos(ang) * ring;
        const sz = originZ + Math.sin(ang) * ring;
        const geo = world.sampleAt(sx, sz);
        if (geo.isOcean) continue;
        const w = world.sampleWaterAt(sx, sz, 0, geo.elevation);
        if (w.hasWater && w.depth >= 0.08 && w.depth <= 0.45 && w.salinity < 0.3) {
          const dSq = (sx - originX) ** 2 + (sz - originZ) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = { kind: 'water', x: sx, y: Math.round(geo.elevation) + 1, z: sz };
          }
        }
      }
    }
    return best;
  }

  const cx = Math.floor(originX / CHUNK_SIZE_X);
  const cz = Math.floor(originZ / CHUNK_SIZE_Z);
  let bestDistSq = searchRadius * searchRadius;
  let best: FaunaEcologicalResourceSpot | null = null;

  for (let dcz = -1; dcz <= 1; dcz++) {
    for (let dcx = -1; dcx <= 1; dcx++) {
      const chunkVeg = generateChunkVegetationData(
        cx + dcx,
        cz + dcz,
        world,
        world.vegetationModifications,
      );
      for (let i = 0; i < chunkVeg.instances.length; i++) {
        const inst = chunkVeg.instances[i];
        const sp = VEGETATION_CATALOG[inst.speciesId];
        if (!sp) continue;

        const matchesFood =
          kind === 'food' &&
          inst.category === 'understory' &&
          inst.speciesId !== 'desert_cactus';
        const matchesCover =
          kind === 'cover' &&
          (inst.category === 'tree' ||
            inst.speciesId === 'shrub_berry' ||
            inst.speciesId === 'fern_broad');

        if (!matchesFood && !matchesCover) continue;

        // Slightly offset away from solid tree trunks when picking shelter under a canopy
        const offsetX = inst.category === 'tree' ? 1.8 : 0;
        const tx = inst.x + offsetX;
        const tz = inst.z;
        const dSq = (tx - originX) ** 2 + (tz - originZ) ** 2;
        if (dSq < 1.2 || dSq >= bestDistSq) continue;

        const geo = world.sampleAt(tx, tz);
        if (geo.isOcean) continue;
        bestDistSq = dSq;
        best = {
          kind,
          x: tx,
          y: Math.round(geo.elevation) + 1,
          z: tz,
        };
      }
    }
  }

  return best;
}
