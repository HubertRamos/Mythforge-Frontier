import { hashSeed, mulberry32 } from '../world/prng';
import { SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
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

export const CIVILIZATION_GENERATOR_VERSION = 3;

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
 * Deterministically selects the strongest habitable continental site and establishes
 * the single Reference City V1 ("Auroria · Cidade de Referência") without legacy
 * ring-walled settlements or competing multi-civilization sprawl.
 */
export function generateWorldCivilizations(world: WorldGeographicModel): {
  state: CivilizationWorldState;
  nextIdSeq: number;
} {
  const seed = world.getSeed();
  const seedHash = hashSeed(`${seed}::civ_v${CIVILIZATION_GENERATOR_VERSION}`);
  const rng = mulberry32(seedHash);

  const continents = world.getContinents();
  const hydro = world.getHydrology();
  const candidates: Array<{ site: GeographicSiteEvaluation; score: number }> = [];

  for (let ci = 0; ci < continents.length; ci++) {
    const cont = continents[ci];
    const probePoints: Array<{ x: number; z: number }> = [];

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
    for (let r = 130; r <= cont.boundingRadius * 0.85; r += 220) {
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + ci * 0.43;
        probePoints.push({
          x: clampWorldCoord(cont.centerX + Math.cos(ang) * r),
          z: clampWorldCoord(cont.centerZ + Math.sin(ang) * r),
        });
      }
    }

    for (let p = 0; p < probePoints.length; p++) {
      const pt = probePoints[p];
      const site = evaluateGeographicSite(world, pt.x, pt.z);
      if (site.geo.isOcean || site.water.hasWater || site.livabilityScore < 0.34) continue;
      if (site.geo.elevation < SEA_LEVEL + 2.5 || site.geo.elevation > 76) continue;

      const scenicBonus =
        (site.freshWaterDistance <= 140 ? 0.18 : 0) +
        (site.coastDistance <= 180 ? 0.12 : 0) +
        (site.geo.landform === 'plateau' || site.geo.landform === 'valley' ? 0.08 : 0);
      candidates.push({
        site,
        score: site.livabilityScore * 0.85 + site.defensibilityScore * 0.15 + scenicBonus,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const spawnFallback = world.findCharacterSpawnPoint();
  const chosenSite =
    candidates[0]?.site ?? evaluateGeographicSite(world, spawnFallback.x, spawnFallback.z);

  const socId = 'soc_reference_city';
  const terId = 'ter_reference_city';
  const setId = 'set_reference_city';
  const culId = 'cul_reference_city';
  const socName = 'Conselho de Auroria';
  const cityName = 'Auroria · Cidade de Referência';

  const baseCulture = buildCulturalIdentity(chosenSite, culId, rng);
  const culture: CulturalIdentity = {
    ...baseCulture,
    name: 'Tradição Hidrônica de Auroria',
    architecturalStyle: 'Cantaria clara, enxaimel e engenharia hidrônica de bronze',
    environmentRelation: chosenSite.freshWaterDistance <= 160 ? 'stewardship' : baseCulture.environmentRelation,
    mapColorHex: '#c2593f',
  };

  const ancestryComposition = buildAncestryComposition(chosenSite, rng);
  const orgArch = getOrganizationArchetype('city_state');

  const coreRadius = 210;
  const coreSectors = buildOrganicSectorRadii(
    world,
    chosenSite.x,
    chosenSite.z,
    coreRadius,
    chosenSite.coastDistance <= 180,
  );
  const coreMaxR = Math.max(...coreSectors);

  const arcaneKnowledge = [
    ARCANE_KNOWLEDGE_POOL[0],
    'Hidráulica e Engrenagens de Bronze',
  ];

  const population = Math.max(1650, estimateSettlementPopulation('city', chosenSite.livabilityScore, rng));

  const societyContextForLayout = {
    id: socId,
    organizationType: orgArch.id,
    culturalIdentity: culture,
    arcaneKnowledge,
  };

  const citySettlement = createSettlementRecord({
    world,
    id: setId,
    societyId: socId,
    territoryId: terId,
    name: cityName,
    scale: 'city',
    isCapital: true,
    site: chosenSite,
    population,
    foundedTick: 0,
    society: societyContextForLayout,
  });

  const territory: TerritoryZone = {
    id: terId,
    ownerSocietyId: socId,
    name: 'Comarca de Auroria',
    occupationType: 'core',
    continentIndex: chosenSite.continentIndex,
    anchorX: Math.round(chosenSite.x),
    anchorZ: Math.round(chosenSite.z),
    sectorRadii: coreSectors,
    maxRadius: coreMaxR,
    minX: Math.round(chosenSite.x - coreMaxR),
    maxX: Math.round(chosenSite.x + coreMaxR),
    minZ: Math.round(chosenSite.z - coreMaxR),
    maxZ: Math.round(chosenSite.z + coreMaxR),
    settlementIds: [setId],
    knownResources: { ...chosenSite.resourceProfile },
    environment: buildTerritoryEnvironmentProfile(chosenSite),
    contestedWithSocietyIds: [],
    strategicValue: Number(clamp(chosenSite.livabilityScore * 0.8 + 0.15, 0.4, 0.99).toFixed(2)),
    stability: 0.86,
  };

  let ldrSeq = 1;
  const { leaders, hierarchy } = buildInitialLeaders(
    socId,
    orgArch,
    culture,
    ancestryComposition[0]?.ancestryId ?? 'hearth_folk',
    [setId],
    rng,
    () => `ldr_ref_${ldrSeq++}`,
  );

  const survivalResources: ResourceProfile = {
    food: Math.round(chosenSite.resourceProfile.food * 2.2),
    freshWater: chosenSite.resourceProfile.freshWater,
    timber: Math.round(chosenSite.resourceProfile.timber * 1.8),
    stone: Math.round(chosenSite.resourceProfile.stone * 2.1),
    metals: Math.round(chosenSite.resourceProfile.metals * 1.9),
    arcaneCrystals: Math.round(chosenSite.resourceProfile.arcaneCrystals * 1.5),
  };

  const foundedYear = 340;
  const society: CivilizationRecord = {
    id: socId,
    name: socName,
    originKind: 'established',
    status: 'active',
    foundedYear,
    originSummary:
      `Cidade-protótipo edificada em terraços orgânicos sobre ${chosenSite.continentName ?? 'terras continentais'}, ` +
      'combinando alvenaria medieval, canalizações hidrônicas em bronze e o Castelo do Conselho no alto da colina.',
    organizationType: orgArch.id,
    culturalIdentity: culture,
    ancestryComposition,
    estimatedPopulation: population,
    cohesion: 0.86,
    autonomyDemand: Number(orgArch.governanceRules.localAutonomy.toFixed(2)),
    expansionTendency: Number(orgArch.governanceRules.expansionDrive.toFixed(2)),
    survivalResources,
    technologies: [...TECHNOLOGY_POOL_BY_FOCUS.civic, ...TECHNOLOGY_POOL_BY_FOCUS.metallurgy.slice(0, 2)],
    arcaneKnowledge,
    leadership: hierarchy,
    leaders,
    territoryIds: [terId],
    settlementIds: [setId],
    relations: [],
    detailTier: 'detailed',
    lastSimulatedTick: 0,
  };

  const historicalEvents: WorldHistoricalEvent[] = [
    {
      id: 'evt_ref_founding',
      tick: 0,
      year: -foundedYear,
      type: 'founding',
      primarySocietyId: socId,
      territoryId: terId,
      settlementId: setId,
      x: citySettlement.x,
      z: citySettlement.z,
      summary: `${socName} erigiu ${cityName} sobre terraços naturais e aquedutos hidrônicos.`,
    },
  ];

  // Reference unused module helpers cleanly without triggering dead-code build issues
  void SUFFIXES_BY_STYLE;
  void chooseOrganizationForSite;
  void resolveSecondaryScale;
  void findSatelliteSettlementSite;
  void buildTerritoryContestedLinks;
  void buildInitialRelations;
  void synthesizeWord;

  return {
    state: {
      version: 1,
      generatorVersion: CIVILIZATION_GENERATOR_VERSION,
      seed,
      worldYear: 1,
      simulationTick: 0,
      societies: [society],
      territories: [territory],
      settlements: [citySettlement],
      historicalEvents,
    },
    nextIdSeq: 100,
  };
}
