import { hashSeed, mulberry32 } from '../world/prng';
import { WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import {
  ARCANE_KNOWLEDGE_POOL,
  getOrganizationArchetype,
  listAncestryProfiles,
  listCultureTemplates,
  listOrganizationArchetypes,
  TECHNOLOGY_POOL_BY_FOCUS,
} from './civilizationConfigs';
import {
  buildOrganicSectorRadii,
  buildTerritoryEnvironmentProfile,
  evaluateGeographicSite,
  GeographicSiteEvaluation,
  sampleOrganicSectorRadius,
  scoreSiteForOrganization,
} from './civilizationGeography';
import {
  AncestryProfile,
  AncestryShare,
  CivilizationRecord,
  CivilizationWorldState,
  CulturalIdentity,
  CultureTemplate,
  FactionOriginKind,
  InterFactionRelation,
  InterFactionStance,
  LeaderProfile,
  LeaderRole,
  ResourceProfile,
  SettlementRecord,
  SettlementScale,
  SettlementStructuresSummary,
  SocialOrganizationArchetype,
  SocialOrganizationType,
  TerritoryOccupationType,
  TerritoryZone,
  WorldHistoricalEvent,
} from './civilizationTypes';
import { generateSettlementPhysicalLayout } from './settlementLayoutGenerator';

export const CIVILIZATION_GENERATOR_VERSION = 2;

const SUFFIXES_BY_STYLE = {
  stewardship: ['vale', 'hearth', 'brook', 'mere', 'stead', 'haven'],
  extractive: ['hold', 'crag', 'deep', 'forge', 'guard', 'spire'],
  harmonious: ['shade', 'glade', 'wind', 'steppe', 'watch', 'song'],
  maritime: ['port', 'tide', 'cove', 'quay', 'crest', 'reef'],
  frontier_adaptable: ['camp', 'reach', 'mark', 'crossing', 'trail', 'ford'],
} as const;

const LEADER_TITLES: Record<SocialOrganizationType, readonly string[]> = {
  tribe: ['Chefe de Clã', 'Portador do Fogo', 'Voz da Tribo'],
  clan: ['Matriarca da Forja', 'Patriarca da Rocha', 'Guardião da Linhagem'],
  nomadic: ['Cã das Estepes', 'Mestre da Caravana', 'Batedor-Mor'],
  community: ['Síndico da Assembléia', 'Anciã Eleita', 'Custódio Comum'],
  city_state: ['Arconte Regente', 'Primeiro Magistrado', 'Cônsul da Liga'],
  kingdom: ['Monarca Soberano', 'Grão-Regente', 'Coroa do Reino'],
  empire: ['Imperador Regente', 'Autocrata Supremo', 'Grão-Chanceler'],
  confederation: ['Grão-Delegado', 'Orador da Dieta', 'Comissário Federal'],
};

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampWorldCoord(v: number): number {
  return clamp(v, -WORLD_HALF_SIZE + 32, WORLD_HALF_SIZE - 32);
}

function synthesizeWord(roots: readonly string[], suffix: string, rng: () => number): string {
  const r1 = pick(roots, rng);
  const r2 = rng() > 0.55 ? pick(roots, rng).toLowerCase() : '';
  const cleanSuffix = suffix.charAt(0).toLowerCase() + suffix.slice(1);
  return r2 && r2 !== r1.toLowerCase() ? `${r1}${r2}-${cleanSuffix}` : `${r1}${cleanSuffix}`;
}

export function buildCulturalIdentity(
  site: GeographicSiteEvaluation,
  id: string,
  rng: () => number,
): CulturalIdentity {
  const templates = listCultureTemplates();
  let bestTemplate: CultureTemplate = templates[0];
  let bestScore = -1;

  for (let i = 0; i < templates.length; i++) {
    const t = templates[i];
    let score = 0.2 + rng() * 0.25;
    if (t.biomeAffinity.includes(site.eco.primary)) score += 0.65;
    if (t.biomeAffinity.includes(site.eco.secondary)) score += 0.3;
    if (t.environmentRelation === 'maritime' && site.coastalScore > 0.55) score += 0.55;
    if (t.environmentRelation === 'extractive' && site.mineralScore > 0.52) score += 0.48;
    if (t.environmentRelation === 'stewardship' && site.fertilityScore > 0.55) score += 0.45;
    if (t.environmentRelation === 'harmonious' && (site.openSteppeScore > 0.5 || site.eco.treeDensity > 0.45)) {
      score += 0.42;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTemplate = t;
    }
  }

  const traditions = [
    bestTemplate.traditionsPool[Math.floor(rng() * bestTemplate.traditionsPool.length)],
    bestTemplate.traditionsPool[(Math.floor(rng() * bestTemplate.traditionsPool.length) + 1) % bestTemplate.traditionsPool.length],
  ];
  const customs = [
    bestTemplate.customsPool[Math.floor(rng() * bestTemplate.customsPool.length)],
    bestTemplate.customsPool[(Math.floor(rng() * bestTemplate.customsPool.length) + 1) % bestTemplate.customsPool.length],
  ];
  const nameRoot = pick(bestTemplate.phoneticRoots, rng);
  const nameEnd = pick(bestTemplate.phoneticRoots, rng).toLowerCase();

  return {
    id,
    name: `Tradição ${nameRoot}${nameEnd}`,
    languageFamily: bestTemplate.languageFamily,
    phoneticRoots: bestTemplate.phoneticRoots,
    traditions: Array.from(new Set(traditions)),
    customs: Array.from(new Set(customs)),
    architecturalStyle: pick(bestTemplate.architecturalStyles, rng),
    environmentRelation: bestTemplate.environmentRelation,
    valorizedTraits: [...bestTemplate.valorizedTraits],
    mapColorHex: pick(bestTemplate.colorPalette, rng),
  };
}

export function buildAncestryComposition(
  site: GeographicSiteEvaluation,
  rng: () => number,
): AncestryShare[] {
  const profiles = listAncestryProfiles();
  const scored: Array<{ profile: AncestryProfile; weight: number }> = [];

  for (let i = 0; i < profiles.length; i++) {
    const p = profiles[i];
    let w = 0.08;
    if (p.environmentalAffinities.includes(site.eco.primary)) w += 0.55;
    if (p.environmentalAffinities.includes(site.eco.secondary)) w += 0.22;
    if (p.preferredLandforms.includes(site.geo.landform)) w += 0.35;
    if (
      site.eco.temperature >= p.climaticRange.minTemp &&
      site.eco.temperature <= p.climaticRange.maxTemp
    ) {
      w += 0.25;
    }
    w += rng() * 0.15;
    scored.push({ profile: p, weight: w });
  }

  scored.sort((a, b) => b.weight - a.weight);
  const picked = scored.slice(0, site.coastalScore > 0.55 || site.fertilityScore > 0.6 ? 3 : 2);
  const sum = picked.reduce((acc, item) => acc + item.weight, 0) || 1;

  return picked.map((item, idx) => {
    const raw = item.weight / sum;
    return {
      ancestryId: item.profile.id,
      proportion: idx === picked.length - 1 ? Number((1 - picked.slice(0, -1).reduce((s, p) => s + Math.round((p.weight / sum) * 100) / 100, 0)).toFixed(2)) : Number(raw.toFixed(2)),
    };
  });
}

function chooseOrganizationForSite(
  site: GeographicSiteEvaluation,
  preferredPool: readonly SocialOrganizationArchetype[],
  rng: () => number,
): SocialOrganizationArchetype {
  const candidates = preferredPool
    .map((arch) => ({
      arch,
      score: scoreSiteForOrganization(site, arch) * (0.82 + rng() * 0.36),
    }))
    .filter((entry) => entry.score > 0.18)
    .sort((a, b) => b.score - a.score);

  if (candidates.length === 0) {
    return getOrganizationArchetype(site.openSteppeScore > 0.45 ? 'nomadic' : 'tribe');
  }

  // Pick stochastically among top 2 suitable organizations so worlds remain varied yet geographically rational
  const topSlice = candidates.slice(0, Math.min(2, candidates.length));
  return topSlice[Math.floor(rng() * topSlice.length)].arch;
}

export function buildSettlementStructures(
  scale: SettlementScale,
  site: GeographicSiteEvaluation,
  pop: number,
): SettlementStructuresSummary {
  const factor = Math.max(1, Math.round(pop / 120));
  return {
    hearthCamps: scale === 'camp' ? Math.max(4, factor * 3) : Math.max(2, factor),
    granaries: scale === 'camp' ? 0 : scale === 'village' ? 1 : Math.min(8, factor + 1),
    workshops: scale === 'camp' ? 1 : Math.min(10, Math.max(1, factor)),
    watchtowers:
      scale === 'fortress' ? 4 : scale === 'city' || scale === 'administrative_center' ? 3 : scale === 'town' ? 2 : 1,
    palisadeOrWallLevel:
      scale === 'fortress' || scale === 'administrative_center' ? 3 : scale === 'city' ? 2 : scale === 'town' || scale === 'village' ? 1 : 0,
    harborDocks: site.coastDistance <= 140 && scale !== 'camp' ? (scale === 'city' ? 3 : 1) : 0,
    minesOrQuarries: site.mineralScore > 0.45 && scale !== 'camp' ? Math.max(1, Math.round(site.mineralScore * 3)) : 0,
    civicHalls: scale === 'administrative_center' || scale === 'city' ? 2 : scale === 'town' ? 1 : 0,
    shrinesOrObservatories: scale === 'camp' ? 0 : scale === 'specialized' ? 2 : 1,
  };
}

export function createSettlementRecord(params: {
  world: WorldGeographicModel;
  id: string;
  societyId: string;
  territoryId: string;
  name: string;
  scale: SettlementScale;
  isCapital: boolean;
  site: GeographicSiteEvaluation;
  population: number;
  foundedTick: number;
  society: Pick<CivilizationRecord, 'id' | 'organizationType' | 'culturalIdentity' | 'arcaneKnowledge'>;
}): SettlementRecord {
  const { world, id, societyId, territoryId, name, scale, isCapital, site, population, foundedTick, society } = params;
  const housingMult = scale === 'camp' ? 1.15 : scale === 'fortress' ? 1.2 : 1.35;
  const defenseBase =
    scale === 'fortress'
      ? 72
      : scale === 'administrative_center'
        ? 64
        : scale === 'city'
          ? 56
          : scale === 'town'
            ? 38
            : scale === 'village'
              ? 22
              : 10;

  const structuresSummary = buildSettlementStructures(scale, site, population);
  const roundedX = Math.round(site.x);
  const roundedY = Math.round(site.y);
  const roundedZ = Math.round(site.z);

  const physicalLayout = generateSettlementPhysicalLayout(
    world,
    {
      id,
      societyId,
      name,
      scale,
      isCapital,
      x: roundedX,
      y: roundedY,
      z: roundedZ,
      biome: site.eco.primary,
      hasCoast: site.coastDistance <= 160,
      hasRiverOrLake: site.freshWaterDistance <= 200,
      population,
      structures: structuresSummary,
    },
    society,
    1,
  );

  return {
    id,
    societyId,
    territoryId,
    name,
    scale,
    isCapital,
    lifecycleState: isCapital && site.livabilityScore > 0.58 ? 'growing' : 'active',
    x: roundedX,
    y: roundedY,
    z: roundedZ,
    continentIndex: site.continentIndex,
    biome: site.eco.primary,
    landform: site.geo.landform,
    hasRiverOrLake: site.freshWaterDistance <= 200,
    hasCoast: site.coastDistance <= 160,
    hasSubterraneanAccess: site.subterraneanFeatureCount > 0,
    population,
    housingCapacity: Math.round(population * housingMult),
    defenseRating: clamp(Math.round(defenseBase + site.defensibilityScore * 24), 5, 100),
    prosperity: Number(clamp(site.livabilityScore * 0.85 + 0.12, 0.15, 0.96).toFixed(2)),
    localResources: { ...site.resourceProfile },
    structures: structuresSummary,
    physicalLayout,
    foundedTick,
  };
}

function estimateSettlementPopulation(scale: SettlementScale, livability: number, rng: () => number): number {
  const variance = 0.82 + rng() * 0.36;
  const base =
    scale === 'camp'
      ? 55
      : scale === 'village'
        ? 185
        : scale === 'specialized'
          ? 240
          : scale === 'fortress'
            ? 320
            : scale === 'town'
              ? 580
              : scale === 'city'
                ? 1450
                : 1950;
  return Math.max(25, Math.round(base * (0.65 + livability * 0.65) * variance));
}

function buildInitialLeaders(
  societyId: string,
  arch: SocialOrganizationArchetype,
  culture: CulturalIdentity,
  primaryAncestryId: string,
  settlementIds: readonly string[],
  rng: () => number,
  idAlloc: () => string,
): { leaders: LeaderProfile[]; hierarchy: CivilizationRecord['leadership'] } {
  const titles = LEADER_TITLES[arch.id] ?? ['Líder Regente', 'Ancião do Conselho'];
  const traitsPool = ['pragmático', 'visionário', 'cauteloso', 'expansionista', 'erudito', 'resiliente', 'diplomático'];

  const createLeader = (role: LeaderRole, title: string, ageBase: number, authBase: number): LeaderProfile => ({
    id: idAlloc(),
    name: `${pick(culture.phoneticRoots, rng)}${pick(culture.phoneticRoots, rng).toLowerCase()}`,
    title,
    role,
    age: Math.round(ageBase + rng() * 22),
    tenureYears: Math.round(2 + rng() * 14),
    ancestryId: primaryAncestryId,
    traits: [pick(traitsPool, rng), pick(traitsPool, rng)],
    legitimacy: Number(clamp(0.58 + rng() * 0.35, 0.2, 0.98).toFixed(2)),
    competence: Number(clamp(0.45 + rng() * 0.48, 0.2, 0.98).toFixed(2)),
    authorityScore: Number(clamp(authBase + rng() * 0.16, 0.2, 0.98).toFixed(2)),
  });

  const supreme = createLeader('supreme_leader', titles[0], 32, 0.78);
  const elder = createLeader('council_elder', titles[1] ?? 'Conselheiro', 45, 0.62);
  const steward = createLeader('steward', 'Intendente de Recursos', 29, 0.56);
  const marshal = createLeader('marshal', 'Guardião de Fronteira', 28, 0.58);

  const leaders: LeaderProfile[] = [supreme, elder, steward, marshal];
  const governorAssignments: Array<{ leaderId: string; settlementId: string }> = [];

  for (let i = 1; i < settlementIds.length && i <= 3; i++) {
    const gov = createLeader('governor', 'Governador Local', 30, 0.52);
    leaders.push(gov);
    governorAssignments.push({ leaderId: gov.id, settlementId: settlementIds[i] });
  }

  const primaryRule = arch.successionModes[0] ?? 'council_selection';
  const fallbackRule = arch.successionModes[1] ?? 'merit';
  const fragmentationRisk = Number(
    clamp(
      (1 - arch.stabilityBaseline) * 0.55 +
        (1 - arch.centralization) * 0.22 +
        (arch.id === 'empire' ? 0.18 : 0),
      0.06,
      0.68,
    ).toFixed(2),
  );

  void societyId;

  return {
    leaders,
    hierarchy: {
      organizationType: arch.id,
      supremeLeaderId: supreme.id,
      councilMemberIds: [elder.id, steward.id, marshal.id],
      governorAssignments,
      succession: {
        primaryRule,
        fallbackRule,
        designatedHeirIds: [elder.id, marshal.id],
        councilInfluence: Number((1 - arch.centralization * 0.5).toFixed(2)),
        fragmentationRisk,
      },
    },
  };
}

function resolveSecondaryScale(arch: SocialOrganizationArchetype, site: GeographicSiteEvaluation, rng: () => number): SettlementScale {
  if (arch.id === 'nomadic') return site.subterraneanFeatureCount > 0 && rng() > 0.6 ? 'specialized' : 'camp';
  if (site.defensibilityScore > 0.68 && arch.allowedSettlementScales.includes('fortress')) return 'fortress';
  if (site.mineralScore > 0.62 && arch.allowedSettlementScales.includes('specialized')) return 'specialized';
  if (site.fertilityScore > 0.6 && arch.allowedSettlementScales.includes('town')) return 'town';
  if (arch.allowedSettlementScales.includes('village')) return 'village';
  return arch.allowedSettlementScales[0] ?? 'camp';
}

function findSatelliteSettlementSite(
  world: WorldGeographicModel,
  centerSite: GeographicSiteEvaluation,
  sectorRadii: readonly number[],
  existingPoints: readonly { x: number; z: number }[],
  rng: () => number,
): GeographicSiteEvaluation | null {
  let best: GeographicSiteEvaluation | null = null;
  let bestScore = -1;

  for (let attempt = 0; attempt < 16; attempt++) {
    const ang = rng() * Math.PI * 2;
    const boundR = sampleOrganicSectorRadius(sectorRadii, Math.cos(ang), Math.sin(ang));
    const dist = Math.max(85, Math.min(boundR * 0.85, 110 + rng() * (boundR * 0.7)));
    const sx = clampWorldCoord(centerSite.x + Math.cos(ang) * dist);
    const sz = clampWorldCoord(centerSite.z + Math.sin(ang) * dist);

    let tooClose = false;
    for (let i = 0; i < existingPoints.length; i++) {
      if (Math.hypot(sx - existingPoints[i].x, sz - existingPoints[i].z) < 92) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const cand = evaluateGeographicSite(world, sx, sz);
    if (cand.livabilityScore < 0.24) continue;
    const score =
      cand.livabilityScore * 0.6 +
      cand.freshWaterScore * 0.2 +
      cand.mineralScore * 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

function buildTerritoryContestedLinks(territories: TerritoryZone[]): void {
  for (let i = 0; i < territories.length; i++) {
    const a = territories[i];
    for (let j = i + 1; j < territories.length; j++) {
      const b = territories[j];
      if (a.ownerSocietyId === b.ownerSocietyId) continue;
      if (a.maxX < b.minX || a.minX > b.maxX || a.maxZ < b.minZ || a.minZ > b.maxZ) continue;
      const dist = Math.hypot(a.anchorX - b.anchorX, a.anchorZ - b.anchorZ);
      if (dist <= (a.maxRadius + b.maxRadius) * 0.96) {
        if (!a.contestedWithSocietyIds.includes(b.ownerSocietyId)) {
          a.contestedWithSocietyIds.push(b.ownerSocietyId);
        }
        if (!b.contestedWithSocietyIds.includes(a.ownerSocietyId)) {
          b.contestedWithSocietyIds.push(a.ownerSocietyId);
        }
        // Secondary influence zones overlapping another society become explicitly 'contested'
        if (a.occupationType === 'influence') a.occupationType = 'contested';
        if (b.occupationType === 'influence') b.occupationType = 'contested';
      }
    }
  }
}

function buildInitialRelations(
  societies: CivilizationRecord[],
  territories: TerritoryZone[],
  rng: () => number,
): InterFactionRelation[] | void {
  const capitalOf = new Map<string, { x: number; z: number; cont: number }>();
  const territoryContestedMap = new Map<string, Set<string>>();

  for (let i = 0; i < territories.length; i++) {
    const t = territories[i];
    if (!territoryContestedMap.has(t.ownerSocietyId)) {
      territoryContestedMap.set(t.ownerSocietyId, new Set());
    }
    for (const otherId of t.contestedWithSocietyIds) {
      territoryContestedMap.get(t.ownerSocietyId)!.add(otherId);
    }
  }

  for (let i = 0; i < societies.length; i++) {
    const soc = societies[i];
    const t0 = territories.find((t) => t.id === soc.territoryIds[0]);
    capitalOf.set(soc.id, {
      x: t0?.anchorX ?? 0,
      z: t0?.anchorZ ?? 0,
      cont: t0?.continentIndex ?? -1,
    });
  }

  for (let i = 0; i < societies.length; i++) {
    const a = societies[i];
    const capA = capitalOf.get(a.id)!;
    const rels: InterFactionRelation[] = [];

    for (let j = 0; j < societies.length; j++) {
      if (i === j) continue;
      const b = societies[j];
      const capB = capitalOf.get(b.id)!;
      const dist = Math.hypot(capA.x - capB.x, capA.z - capB.z);
      const contested = territoryContestedMap.get(a.id)?.has(b.id) ?? false;

      let stance: InterFactionStance = 'unknown';
      let trust = 0;
      let friction = 0;
      let reason = 'Distância continental separa ambos os povos.';

      if (contested) {
        stance = rng() > 0.35 ? 'tense' : 'rivalry';
        trust = Number((-0.25 - rng() * 0.4).toFixed(2));
        friction = Number((0.58 + rng() * 0.35).toFixed(2));
        reason = 'Zonas de influência fronteiriça sobrepostas geram atrito territorial.';
      } else if (capA.cont === capB.cont && dist < 1350) {
        if (
          a.culturalIdentity.environmentRelation === b.culturalIdentity.environmentRelation ||
          (a.organizationType === 'city_state' && b.organizationType !== 'empire')
        ) {
          stance = 'cooperative';
          trust = Number((0.22 + rng() * 0.35).toFixed(2));
          friction = Number((0.08 + rng() * 0.14).toFixed(2));
          reason = 'Proximidade regional favorece trocas de subsistência e reconhecimento mútuo.';
        } else {
          stance = 'cautious';
          trust = Number((-0.05 + rng() * 0.22).toFixed(2));
          friction = Number((0.22 + rng() * 0.25).toFixed(2));
          reason = 'Compartilham o mesmo continente e observam os movimentos de fronteira.';
        }
      } else if (dist < 2200) {
        stance = 'neutral';
        trust = Number((rng() * 0.15).toFixed(2));
        friction = 0.08;
        reason = 'Conhecimento indireto por rotas costeiras ou batedores.';
      }

      rels.push({
        targetSocietyId: b.id,
        stance,
        trustScore: trust,
        borderFriction: friction,
        reasonSummary: reason,
      });
    }

    a.relations = rels;
  }
}

/**
 * Deterministically populates the procedural world with geography-driven civilizations,
 * organic territories, coherent settlements, leadership hierarchies, and historical chronicles.
 */
export function generateWorldCivilizations(world: WorldGeographicModel): {
  state: CivilizationWorldState;
  nextIdSeq: number;
} {
  const seed = world.getSeed();
  const seedHash = hashSeed(`${seed}::civ_v${CIVILIZATION_GENERATOR_VERSION}`);
  const rng = mulberry32(seedHash);

  let idCounter = 1;
  const allocId = (prefix: string): string => `${prefix}_${(idCounter++).toString(36)}`;

  const continents = world.getContinents();
  const archipelagos = world.getArchipelagos();
  const hydro = world.getHydrology();
  const allOrganizations = listOrganizationArchetypes();

  // 1. Gather candidate geographic sites per continent (rivers, lakes, coasts, valleys, plateaus)
  //    so societies concentrate around habitable terrain while naturally leaving harsh lands sparse/empty.
  const selectedCapitals: Array<{
    site: GeographicSiteEvaluation;
    targetMaxScore: number;
  }> = [];

  const isFarEnoughFromSelected = (x: number, z: number, minGap: number): boolean => {
    for (let i = 0; i < selectedCapitals.length; i++) {
      if (Math.hypot(x - selectedCapitals[i].site.x, z - selectedCapitals[i].site.z) < minGap) {
        return false;
      }
    }
    return true;
  };

  for (let ci = 0; ci < continents.length; ci++) {
    const cont = continents[ci];
    const probePoints: Array<{ x: number; z: number }> = [];

    // Probes near continent rivers & lakes first (high geographic motivation)
    for (const river of hydro.rivers) {
      if (river.continentIndex !== ci || river.segments.length === 0) continue;
      const mid = river.segments[Math.floor(river.segments.length * 0.55)];
      const end = river.segments[river.segments.length - 1];
      probePoints.push({ x: mid.x0 + 36, z: mid.z0 + 36 });
      probePoints.push({ x: end.x1 - 44, z: end.z1 + 38 });
    }
    for (const lake of hydro.lakes) {
      if (lake.continentIndex !== ci) continue;
      probePoints.push({
        x: lake.centerX + lake.radiusX + 48,
        z: lake.centerZ + 22,
      });
    }

    // Systematic continental radial scan covering coasts, valleys, and interior plateaus
    for (let r = 140; r <= cont.boundingRadius * 0.88; r += 260) {
      for (let k = 0; k < 10; k++) {
        const ang = (k / 10) * Math.PI * 2 + ci * 0.43;
        probePoints.push({
          x: cont.centerX + Math.cos(ang) * r,
          z: cont.centerZ + Math.sin(ang) * r,
        });
      }
    }

    const evaluated: GeographicSiteEvaluation[] = [];
    for (let p = 0; p < probePoints.length; p++) {
      const pt = probePoints[p];
      const site = evaluateGeographicSite(world, pt.x, pt.z);
      if (site.livabilityScore >= 0.24 && !site.water.hasWater && !site.geo.isOcean) {
        evaluated.push(site);
      }
    }

    evaluated.sort((a, b) => b.livabilityScore - a.livabilityScore);

    // Uneven continental density driven by geography & archetype:
    // rich heartlands/crescent arcs can carry 2 societies; volcanic/boreal/rugged regions carry 0..1
    const avgTopHabitability =
      evaluated.length > 0
        ? evaluated.slice(0, Math.min(4, evaluated.length)).reduce((s, e) => s + e.livabilityScore, 0) /
          Math.min(4, evaluated.length)
        : 0;

    let continentTargetCount = 0;
    if (avgTopHabitability >= 0.62 && evaluated.length >= 6) {
      continentTargetCount = 2;
    } else if (avgTopHabitability >= 0.34 && evaluated.length >= 2) {
      continentTargetCount = cont.archetype === 'volcanic_bastion' && rng() < 0.35 ? 0 : 1;
    }

    let placedHere = 0;
    for (let idx = 0; idx < evaluated.length && placedHere < continentTargetCount; idx++) {
      const cand = evaluated[idx];
      // Allow closer spacing on fertile continents (640m) so neighboring borders can contest a frontier!
      const minGap = placedHere === 1 && rng() > 0.35 ? 620 : 780;
      if (!isFarEnoughFromSelected(cand.x, cand.z, minGap)) continue;
      selectedCapitals.push({ site: cand, targetMaxScore: cand.livabilityScore });
      placedHere++;
    }
  }

  // Optional maritime archipelago society if any island cluster offers strong coastal habitability
  for (let ai = 0; ai < Math.min(2, archipelagos.length); ai++) {
    const arch = archipelagos[ai];
    for (const isl of arch.islands) {
      if (isl.isVolcanic || isl.rx < 80) continue;
      const site = evaluateGeographicSite(world, isl.x, isl.z);
      if (site.livabilityScore >= 0.36 && isFarEnoughFromSelected(site.x, site.z, 760) && rng() > 0.35) {
        selectedCapitals.push({ site, targetMaxScore: site.livabilityScore });
        break;
      }
    }
  }

  const societies: CivilizationRecord[] = [];
  const territories: TerritoryZone[] = [];
  const settlements: SettlementRecord[] = [];
  const historicalEvents: WorldHistoricalEvent[] = [];

  for (let sIdx = 0; sIdx < selectedCapitals.length; sIdx++) {
    const { site } = selectedCapitals[sIdx];
    const socId = allocId('soc');
    const culture = buildCulturalIdentity(site, allocId('cul'), rng);
    const ancestryComposition = buildAncestryComposition(site, rng);
    const orgArch = chooseOrganizationForSite(site, allOrganizations, rng);

    const suffixGroup = SUFFIXES_BY_STYLE[culture.environmentRelation];
    const socName = synthesizeWord(culture.phoneticRoots, pick(suffixGroup, rng), rng);
    const foundedYear = 80 + Math.round(rng() * 420);

    // Build primary organic territory around capital
    const coreRadius = Math.round(orgArch.baseTerritoryRadius * (0.88 + site.livabilityScore * 0.28));
    const coreSectors = buildOrganicSectorRadii(
      world,
      site.x,
      site.z,
      coreRadius,
      culture.environmentRelation === 'maritime',
    );
    const coreMaxR = Math.max(...coreSectors);
    const coreTerritoryId = allocId('ter');
    const coreOccupation: TerritoryOccupationType =
      orgArch.id === 'nomadic' ? 'temporary_presence' : 'core';

    const techFocus =
      site.coastalScore > 0.58
        ? 'maritime'
        : site.mineralScore > 0.55
          ? 'metallurgy'
          : orgArch.centralization > 0.65
            ? 'civic'
            : orgArch.mobility > 0.5
              ? 'frontier'
              : 'agrarian';

    const technologies = [...TECHNOLOGY_POOL_BY_FOCUS[techFocus]];
    const arcaneKnowledge = [
      ARCANE_KNOWLEDGE_POOL[Math.floor(rng() * ARCANE_KNOWLEDGE_POOL.length)],
      ...(site.subterraneanFeatureCount > 0 || orgArch.centralization > 0.7
        ? [ARCANE_KNOWLEDGE_POOL[(Math.floor(rng() * ARCANE_KNOWLEDGE_POOL.length) + 2) % ARCANE_KNOWLEDGE_POOL.length]]
        : []),
    ];

    const societyContextForLayout = {
      id: socId,
      organizationType: orgArch.id,
      culturalIdentity: culture,
      arcaneKnowledge: Array.from(new Set(arcaneKnowledge)),
    };

    const capSettlementId = allocId('set');
    const capName = synthesizeWord(culture.phoneticRoots, pick(suffixGroup, rng), rng);
    const capPop = estimateSettlementPopulation(orgArch.primaryCapitalScale, site.livabilityScore, rng);
    const capSettlement = createSettlementRecord({
      world,
      id: capSettlementId,
      societyId: socId,
      territoryId: coreTerritoryId,
      name: capName,
      scale: orgArch.primaryCapitalScale,
      isCapital: true,
      site,
      population: capPop,
      foundedTick: 0,
      society: societyContextForLayout,
    });
    settlements.push(capSettlement);

    const coreTerritory: TerritoryZone = {
      id: coreTerritoryId,
      ownerSocietyId: socId,
      name: `Domínio de ${capName}`,
      occupationType: coreOccupation,
      continentIndex: site.continentIndex,
      anchorX: Math.round(site.x),
      anchorZ: Math.round(site.z),
      sectorRadii: coreSectors,
      maxRadius: coreMaxR,
      minX: Math.round(site.x - coreMaxR),
      maxX: Math.round(site.x + coreMaxR),
      minZ: Math.round(site.z - coreMaxR),
      maxZ: Math.round(site.z + coreMaxR),
      settlementIds: [capSettlementId],
      knownResources: { ...site.resourceProfile },
      environment: buildTerritoryEnvironmentProfile(site),
      contestedWithSocietyIds: [],
      strategicValue: Number(clamp(site.livabilityScore * 0.7 + site.mineralScore * 0.3, 0.2, 0.99).toFixed(2)),
      stability: Number(clamp(orgArch.stabilityBaseline + (rng() - 0.5) * 0.14, 0.35, 0.95).toFixed(2)),
    };
    territories.push(coreTerritory);

    const socTerritoryIds: string[] = [coreTerritoryId];
    const socSettlementIds: string[] = [capSettlementId];
    const existingPts: Array<{ x: number; z: number }> = [{ x: site.x, z: site.z }];

    // Build satellite settlements & optional secondary influence zone proportional to organization capacity
    const desiredTotalSettlements = Math.min(
      orgArch.preferredMaxSettlements,
      Math.max(
        orgArch.preferredMinSettlements,
        Math.round(
          orgArch.preferredMinSettlements +
            site.livabilityScore * (orgArch.preferredMaxSettlements - orgArch.preferredMinSettlements),
        ),
      ),
    );

    for (let k = 1; k < desiredTotalSettlements; k++) {
      const satSite = findSatelliteSettlementSite(world, site, coreSectors, existingPts, rng);
      if (!satSite) break;
      existingPts.push({ x: satSite.x, z: satSite.z });

      const satScale = resolveSecondaryScale(orgArch, satSite, rng);
      const satPop = estimateSettlementPopulation(satScale, satSite.livabilityScore, rng);
      const satId = allocId('set');
      const satName = synthesizeWord(culture.phoneticRoots, pick(suffixGroup, rng), rng);

      // First satellite stays inside core or creates an outer influence frontier zone
      let assignedTerritoryId = coreTerritoryId;
      if (k >= 2 || (orgArch.id !== 'community' && rng() > 0.45)) {
        const infRadius = Math.round(coreRadius * 0.62);
        const infSectors = buildOrganicSectorRadii(
          world,
          satSite.x,
          satSite.z,
          infRadius,
          culture.environmentRelation === 'maritime',
        );
        const infMaxR = Math.max(...infSectors);
        const infTerId = allocId('ter');
        const infOccupation: TerritoryOccupationType =
          orgArch.id === 'nomadic' ? 'temporary_presence' : 'influence';

        territories.push({
          id: infTerId,
          ownerSocietyId: socId,
          name: `Marca de ${satName}`,
          occupationType: infOccupation,
          continentIndex: satSite.continentIndex,
          anchorX: Math.round(satSite.x),
          anchorZ: Math.round(satSite.z),
          sectorRadii: infSectors,
          maxRadius: infMaxR,
          minX: Math.round(satSite.x - infMaxR),
          maxX: Math.round(satSite.x + infMaxR),
          minZ: Math.round(satSite.z - infMaxR),
          maxZ: Math.round(satSite.z + infMaxR),
          settlementIds: [satId],
          knownResources: { ...satSite.resourceProfile },
          environment: buildTerritoryEnvironmentProfile(satSite),
          contestedWithSocietyIds: [],
          strategicValue: Number(clamp(satSite.livabilityScore * 0.6 + satSite.mineralScore * 0.4, 0.15, 0.95).toFixed(2)),
          stability: Number(clamp(orgArch.stabilityBaseline - 0.1, 0.25, 0.9).toFixed(2)),
        });
        socTerritoryIds.push(infTerId);
        assignedTerritoryId = infTerId;
      } else {
        coreTerritory.settlementIds.push(satId);
      }

      const satRecord = createSettlementRecord({
        world,
        id: satId,
        societyId: socId,
        territoryId: assignedTerritoryId,
        name: satName,
        scale: satScale,
        isCapital: false,
        site: satSite,
        population: satPop,
        foundedTick: 0,
        society: societyContextForLayout,
      });
      settlements.push(satRecord);
      socSettlementIds.push(satId);
    }

    const totalPop = settlements
      .filter((st) => st.societyId === socId)
      .reduce((sum, st) => sum + st.population, 0);

    const { leaders, hierarchy } = buildInitialLeaders(
      socId,
      orgArch,
      culture,
      ancestryComposition[0]?.ancestryId ?? 'hearth_folk',
      socSettlementIds,
      rng,
      () => allocId('ldr'),
    );

    const survivalResources: ResourceProfile = {
      food: Math.round(site.resourceProfile.food * (1.2 + socSettlementIds.length * 0.35)),
      freshWater: site.resourceProfile.freshWater,
      timber: Math.round(site.resourceProfile.timber * (1 + socSettlementIds.length * 0.25)),
      stone: Math.round(site.resourceProfile.stone * (1 + socSettlementIds.length * 0.25)),
      metals: Math.round(site.resourceProfile.metals * (1 + socSettlementIds.length * 0.3)),
      arcaneCrystals: Math.round(site.resourceProfile.arcaneCrystals * (1 + socSettlementIds.length * 0.2)),
    };

    const originSummary =
      `Fundada há cerca de ${foundedYear} anos em ${site.continentName ?? 'terras oceânicas'} ` +
      `sob organização do tipo ${orgArch.displayName.toLowerCase()}, sustentada por ` +
      `${site.freshWaterDistance <= 220 ? 'bacias fluviais e solos férteis' : site.mineralScore > 0.5 ? 'encostas minerais e defesas naturais' : 'rotas abertas de subsistência'}.`;

    const originKind: FactionOriginKind = 'established';

    const society: CivilizationRecord = {
      id: socId,
      name: socName,
      originKind,
      status: orgArch.id === 'nomadic' ? 'migrating' : 'active',
      foundedYear,
      originSummary,
      organizationType: orgArch.id,
      culturalIdentity: culture,
      ancestryComposition,
      estimatedPopulation: totalPop,
      cohesion: Number(clamp(orgArch.stabilityBaseline + (rng() - 0.5) * 0.1, 0.3, 0.96).toFixed(2)),
      autonomyDemand: Number(orgArch.governanceRules.localAutonomy.toFixed(2)),
      expansionTendency: Number(orgArch.governanceRules.expansionDrive.toFixed(2)),
      survivalResources,
      technologies: Array.from(new Set(technologies)),
      arcaneKnowledge: Array.from(new Set(arcaneKnowledge)),
      leadership: hierarchy,
      leaders,
      territoryIds: socTerritoryIds,
      settlementIds: socSettlementIds,
      relations: [],
      detailTier: 'macro',
      lastSimulatedTick: 0,
    };

    societies.push(society);
    historicalEvents.push({
      id: allocId('evt'),
      tick: 0,
      year: -foundedYear,
      type: 'founding',
      primarySocietyId: socId,
      territoryId: coreTerritoryId,
      settlementId: capSettlementId,
      x: capSettlement.x,
      z: capSettlement.z,
      summary: `${socName} consolidou seu centro inicial em ${capName} (${orgArch.displayName}).`,
    });
  }

  // Detect overlapping border territories & record initial frontier disputes
  buildTerritoryContestedLinks(territories);
  buildInitialRelations(societies, territories, rng);

  for (let i = 0; i < territories.length; i++) {
    const t = territories[i];
    if (t.occupationType === 'contested' && t.contestedWithSocietyIds.length > 0) {
      historicalEvents.push({
        id: allocId('evt'),
        tick: 0,
        year: -15,
        type: 'frontier_dispute',
        primarySocietyId: t.ownerSocietyId,
        secondarySocietyId: t.contestedWithSocietyIds[0],
        territoryId: t.id,
        x: t.anchorX,
        z: t.anchorZ,
        summary: `A região de ${t.name} tornou-se zona fronteiriça disputada.`,
      });
    }
  }

  return {
    state: {
      version: 1,
      generatorVersion: CIVILIZATION_GENERATOR_VERSION,
      seed,
      worldYear: 1,
      simulationTick: 0,
      societies,
      territories,
      settlements,
      historicalEvents,
    },
    nextIdSeq: idCounter,
  };
}
