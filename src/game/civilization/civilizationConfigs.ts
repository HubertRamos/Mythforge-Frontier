import {
  AncestryProfile,
  CultureTemplate,
  SocialOrganizationArchetype,
  SocialOrganizationType,
} from './civilizationTypes';

/**
 * Configurable registry for social organization archetypes.
 * Kept extensible via runtime registration so future polity variants can be plugged in cleanly.
 */
const ORGANIZATION_ARCHETYPES = new Map<SocialOrganizationType, SocialOrganizationArchetype>();

const DEFAULT_ARCHETYPES: SocialOrganizationArchetype[] = [
  {
    id: 'tribe',
    displayName: 'Tribo',
    leadershipModel: 'chieftain_council',
    territorialMode: 'hearth_band',
    allowedSettlementScales: ['camp', 'village'],
    primaryCapitalScale: 'village',
    mobility: 0.42,
    stabilityBaseline: 0.62,
    centralization: 0.34,
    preferredMinSettlements: 1,
    preferredMaxSettlements: 3,
    baseTerritoryRadius: 230,
    successionModes: ['charismatic_claim', 'council_selection', 'hereditary'],
    governanceRules: {
      taxationCapacity: 0.2,
      localAutonomy: 0.8,
      expansionDrive: 0.38,
      defensiveCohesion: 0.68,
    },
    habitatPreferences: {
      freshWaterWeight: 0.85,
      fertilityWeight: 0.65,
      coastWeight: 0.35,
      mineralWeight: 0.35,
      defensibilityWeight: 0.45,
      openSteppeBonus: 0.2,
      highlandBonus: 0.15,
    },
  },
  {
    id: 'clan',
    displayName: 'Clã',
    leadershipModel: 'elder_patriarch_matriarch',
    territorialMode: 'kin_domain',
    allowedSettlementScales: ['camp', 'village', 'fortress', 'specialized'],
    primaryCapitalScale: 'fortress',
    mobility: 0.25,
    stabilityBaseline: 0.72,
    centralization: 0.46,
    preferredMinSettlements: 1,
    preferredMaxSettlements: 3,
    baseTerritoryRadius: 215,
    successionModes: ['hereditary', 'council_selection', 'merit'],
    governanceRules: {
      taxationCapacity: 0.34,
      localAutonomy: 0.72,
      expansionDrive: 0.34,
      defensiveCohesion: 0.84,
    },
    habitatPreferences: {
      freshWaterWeight: 0.65,
      fertilityWeight: 0.45,
      coastWeight: 0.25,
      mineralWeight: 0.9,
      defensibilityWeight: 0.88,
      openSteppeBonus: 0.05,
      highlandBonus: 0.75,
    },
  },
  {
    id: 'nomadic',
    displayName: 'Nômade',
    leadershipModel: 'khan_or_caravan_master',
    territorialMode: 'seasonal_corridor',
    allowedSettlementScales: ['camp', 'specialized'],
    primaryCapitalScale: 'camp',
    mobility: 0.92,
    stabilityBaseline: 0.54,
    centralization: 0.28,
    preferredMinSettlements: 1,
    preferredMaxSettlements: 3,
    baseTerritoryRadius: 290,
    successionModes: ['charismatic_claim', 'merit', 'elective'],
    governanceRules: {
      taxationCapacity: 0.15,
      localAutonomy: 0.88,
      expansionDrive: 0.56,
      defensiveCohesion: 0.58,
    },
    habitatPreferences: {
      freshWaterWeight: 0.6,
      fertilityWeight: 0.42,
      coastWeight: 0.2,
      mineralWeight: 0.25,
      defensibilityWeight: 0.22,
      openSteppeBonus: 0.95,
      highlandBonus: 0.1,
    },
  },
  {
    id: 'community',
    displayName: 'Comunidade Livre',
    leadershipModel: 'elected_assembly',
    territorialMode: 'local_commons',
    allowedSettlementScales: ['village', 'town', 'specialized'],
    primaryCapitalScale: 'village',
    mobility: 0.08,
    stabilityBaseline: 0.74,
    centralization: 0.32,
    preferredMinSettlements: 1,
    preferredMaxSettlements: 2,
    baseTerritoryRadius: 185,
    successionModes: ['elective', 'council_selection', 'merit'],
    governanceRules: {
      taxationCapacity: 0.38,
      localAutonomy: 0.85,
      expansionDrive: 0.2,
      defensiveCohesion: 0.62,
    },
    habitatPreferences: {
      freshWaterWeight: 0.95,
      fertilityWeight: 0.9,
      coastWeight: 0.55,
      mineralWeight: 0.4,
      defensibilityWeight: 0.35,
      openSteppeBonus: 0.15,
      highlandBonus: 0.05,
    },
  },
  {
    id: 'city_state',
    displayName: 'Cidade-Estado',
    leadershipModel: 'magistrate_oligarchy',
    territorialMode: 'urban_hinterland',
    allowedSettlementScales: ['city', 'town', 'fortress', 'specialized'],
    primaryCapitalScale: 'city',
    mobility: 0.04,
    stabilityBaseline: 0.78,
    centralization: 0.76,
    preferredMinSettlements: 1,
    preferredMaxSettlements: 3,
    baseTerritoryRadius: 245,
    successionModes: ['elective', 'council_selection', 'merit'],
    governanceRules: {
      taxationCapacity: 0.74,
      localAutonomy: 0.48,
      expansionDrive: 0.48,
      defensiveCohesion: 0.82,
    },
    habitatPreferences: {
      freshWaterWeight: 0.95,
      fertilityWeight: 0.8,
      coastWeight: 0.9,
      mineralWeight: 0.55,
      defensibilityWeight: 0.65,
      openSteppeBonus: 0.05,
      highlandBonus: 0.1,
    },
  },
  {
    id: 'kingdom',
    displayName: 'Reino',
    leadershipModel: 'monarchy',
    territorialMode: 'feudal_realm',
    allowedSettlementScales: ['administrative_center', 'city', 'town', 'village', 'fortress'],
    primaryCapitalScale: 'administrative_center',
    mobility: 0.05,
    stabilityBaseline: 0.75,
    centralization: 0.68,
    preferredMinSettlements: 3,
    preferredMaxSettlements: 5,
    baseTerritoryRadius: 360,
    successionModes: ['hereditary', 'council_selection', 'charismatic_claim'],
    governanceRules: {
      taxationCapacity: 0.7,
      localAutonomy: 0.42,
      expansionDrive: 0.64,
      defensiveCohesion: 0.78,
    },
    habitatPreferences: {
      freshWaterWeight: 0.9,
      fertilityWeight: 0.92,
      coastWeight: 0.6,
      mineralWeight: 0.65,
      defensibilityWeight: 0.62,
      openSteppeBonus: 0.15,
      highlandBonus: 0.15,
    },
  },
  {
    id: 'empire',
    displayName: 'Império',
    leadershipModel: 'imperial_court',
    territorialMode: 'imperial_provinces',
    allowedSettlementScales: ['administrative_center', 'city', 'town', 'fortress', 'village'],
    primaryCapitalScale: 'administrative_center',
    mobility: 0.06,
    stabilityBaseline: 0.66,
    centralization: 0.86,
    preferredMinSettlements: 4,
    preferredMaxSettlements: 6,
    baseTerritoryRadius: 430,
    successionModes: ['hereditary', 'merit', 'charismatic_claim'],
    governanceRules: {
      taxationCapacity: 0.85,
      localAutonomy: 0.24,
      expansionDrive: 0.82,
      defensiveCohesion: 0.74,
    },
    habitatPreferences: {
      freshWaterWeight: 0.88,
      fertilityWeight: 0.88,
      coastWeight: 0.72,
      mineralWeight: 0.82,
      defensibilityWeight: 0.58,
      openSteppeBonus: 0.25,
      highlandBonus: 0.2,
    },
  },
  {
    id: 'confederation',
    displayName: 'Confederação',
    leadershipModel: 'federal_diet',
    territorialMode: 'league_cantons',
    allowedSettlementScales: ['town', 'village', 'city', 'fortress', 'specialized'],
    primaryCapitalScale: 'town',
    mobility: 0.14,
    stabilityBaseline: 0.69,
    centralization: 0.4,
    preferredMinSettlements: 3,
    preferredMaxSettlements: 5,
    baseTerritoryRadius: 340,
    successionModes: ['federated_rotation', 'elective', 'council_selection'],
    governanceRules: {
      taxationCapacity: 0.48,
      localAutonomy: 0.78,
      expansionDrive: 0.44,
      defensiveCohesion: 0.76,
    },
    habitatPreferences: {
      freshWaterWeight: 0.8,
      fertilityWeight: 0.72,
      coastWeight: 0.7,
      mineralWeight: 0.62,
      defensibilityWeight: 0.6,
      openSteppeBonus: 0.3,
      highlandBonus: 0.35,
    },
  },
];

for (const arch of DEFAULT_ARCHETYPES) {
  ORGANIZATION_ARCHETYPES.set(arch.id, arch);
}

export function registerOrganizationArchetype(archetype: SocialOrganizationArchetype): void {
  ORGANIZATION_ARCHETYPES.set(archetype.id, archetype);
}

export function getOrganizationArchetype(
  type: SocialOrganizationType,
): SocialOrganizationArchetype {
  return ORGANIZATION_ARCHETYPES.get(type) ?? ORGANIZATION_ARCHETYPES.get('community')!;
}

export function listOrganizationArchetypes(): SocialOrganizationArchetype[] {
  return Array.from(ORGANIZATION_ARCHETYPES.values());
}

/**
 * Modular, extensible ancestry/lineage registry.
 * Represents baseline configurable physiological/ecological heritage profiles without locking
 * future worlds or custom race definitions.
 */
const ANCESTRY_REGISTRY = new Map<string, AncestryProfile>();

const DEFAULT_ANCESTRIES: AncestryProfile[] = [
  {
    id: 'hearth_folk',
    label: 'Linhagem dos Vales',
    physiologicalTraits: ['adaptável', 'agrícola', 'generalista'],
    environmentalAffinities: ['grassland', 'temperate_forest', 'woodland', 'coastal_dunes'],
    climaticRange: { minTemp: 0.15, maxTemp: 0.85 },
    preferredLandforms: ['plains', 'valley', 'coastline', 'plateau'],
    defaultLongevityYears: 75,
  },
  {
    id: 'crag_kin',
    label: 'Linhagem das Cordilheiras',
    physiologicalTraits: ['resistente_ao_frio', 'orientação_subterrânea', 'força_de_pedra'],
    environmentalAffinities: ['montane_forest', 'alpine_tundra', 'boreal_taiga'],
    climaticRange: { minTemp: -0.25, maxTemp: 0.65 },
    preferredLandforms: ['mountain_range', 'isolated_peak', 'plateau'],
    defaultLongevityYears: 115,
  },
  {
    id: 'tide_born',
    label: 'Linhagem das Correntes',
    physiologicalTraits: ['navegação_inata', 'tolerância_salina', 'anfíbio_costeiro'],
    environmentalAffinities: ['coastal_dunes', 'wetland', 'tropical_forest'],
    climaticRange: { minTemp: 0.25, maxTemp: 1.0 },
    preferredLandforms: ['coastline', 'depression', 'plains'],
    defaultLongevityYears: 85,
  },
  {
    id: 'cinder_stride',
    label: 'Linhagem dos Basaltos',
    physiologicalTraits: ['resistência_térmica', 'forja_mineral', 'passo_árido'],
    environmentalAffinities: ['volcanic_barren', 'arid_scrub', 'savanna'],
    climaticRange: { minTemp: 0.4, maxTemp: 1.2 },
    preferredLandforms: ['volcanic_region', 'plateau', 'mountain_range'],
    defaultLongevityYears: 95,
  },
  {
    id: 'sylvan_watch',
    label: 'Linhagem das Copas',
    physiologicalTraits: ['rastreamento_florestal', 'equilíbrio_arbóreo', 'longevidade_estendida'],
    environmentalAffinities: ['dense_forest', 'temperate_forest', 'tropical_forest', 'boreal_taiga'],
    climaticRange: { minTemp: 0.05, maxTemp: 0.88 },
    preferredLandforms: ['valley', 'plains', 'depression'],
    defaultLongevityYears: 145,
  },
];

for (const anc of DEFAULT_ANCESTRIES) {
  ANCESTRY_REGISTRY.set(anc.id, anc);
}

export function registerAncestryProfile(profile: AncestryProfile): void {
  ANCESTRY_REGISTRY.set(profile.id, profile);
}

export function getAncestryProfile(id: string): AncestryProfile | undefined {
  return ANCESTRY_REGISTRY.get(id);
}

export function listAncestryProfiles(): AncestryProfile[] {
  return Array.from(ANCESTRY_REGISTRY.values());
}

/**
 * Modular, extensible cultural pattern templates.
 * Generated societies blend phonetic roots, traditions, architecture, and environment ethos
 * independently of ancestry and political organization.
 */
const CULTURE_TEMPLATES = new Map<string, CultureTemplate>();

const DEFAULT_CULTURE_TEMPLATES: CultureTemplate[] = [
  {
    id: 'river_hearth',
    label: 'Cultura de Várzea e Celeiro',
    languageFamily: 'Váldrico Fluente',
    phoneticRoots: ['Val', 'Mor', 'Sel', 'Cor', 'Lan', 'Ver', 'Taren', 'Brel'],
    traditionsPool: ['feiras_sazonais', 'culto_às_nascentes', 'crônicas_em_pedra', 'rotas_fluviais'],
    customsPool: ['hospitalidade_de_soleira', 'assembléia_da_colheita', 'marco_de_fronteira'],
    architecturalStyles: ['alvenaria_fluvial_e_madeira', 'terraços_de_argila_e_madeira'],
    environmentRelation: 'stewardship',
    valorizedTraits: ['prudência', 'fertilidade', 'construção_civil'],
    colorPalette: ['#eab308', '#38bdf8', '#84cc16', '#f59e0b'],
    biomeAffinity: ['grassland', 'temperate_forest', 'woodland'],
  },
  {
    id: 'deep_quarry',
    label: 'Cultura de Pedra e Forja',
    languageFamily: 'Kárnico Gutural',
    phoneticRoots: ['Krag', 'Dor', 'Thun', 'Brak', 'Orod', 'Zarn', 'Grim', 'Khaz'],
    traditionsPool: ['cânticos_de_forja', 'linhagem_gravada', 'vigília_das_galerias', 'leis_do_martelo'],
    customsPool: ['pacto_de_bigorna', 'tributo_mineral', 'provação_da_caverna'],
    architecturalStyles: ['cantaria_ciclópica', 'bastiões_esculpidos_em_rocha'],
    environmentRelation: 'extractive',
    valorizedTraits: ['resiliência', 'metalurgia', 'defesa_territorial'],
    colorPalette: ['#fb923c', '#94a3b8', '#f97316', '#cbd5e1'],
    biomeAffinity: ['montane_forest', 'alpine_tundra', 'volcanic_barren'],
  },
  {
    id: 'horizon_wind',
    label: 'Cultura de Estepe e Horizonte',
    languageFamily: 'Sávico Nômade',
    phoneticRoots: ['Khar', 'Zul', 'Tash', 'Syr', 'Vek', 'Orun', 'Nai', 'Qar'],
    traditionsPool: ['migração_estrelada', 'corridas_de_solstício', 'cânticos_de_bivac', 'mapas_orais'],
    customsPool: ['direito_de_passagem', 'conselho_da_fogueira', 'troca_de_estepes'],
    architecturalStyles: ['tendas_articuladas_e_paliçadas', 'acampamentos_de_couro_e_cedro'],
    environmentRelation: 'harmonious',
    valorizedTraits: ['mobilidade', 'exploração', 'adaptação_climática'],
    colorPalette: ['#facc15', '#fb7185', '#f59e0b', '#a3e635'],
    biomeAffinity: ['savanna', 'grassland', 'arid_scrub'],
  },
  {
    id: 'maritime_guild',
    label: 'Cultura de Estreitos e Velas',
    languageFamily: 'Thalássico Harmônico',
    phoneticRoots: ['Pel', 'Cael', 'Nere', 'Mar', 'Thal', 'Vyr', 'Soren', 'Aure'],
    traditionsPool: ['cartografia_de_marés', 'faróis_vivos', 'cartas_náuticas', 'regatas_de_equinócio'],
    customsPool: ['salvo_conduto_portuário', 'arbitragem_mercantil', 'farol_comunitário'],
    architecturalStyles: ['cais_em_basalto_e_pinho', 'cidadelas_brancas_costeiras'],
    environmentRelation: 'maritime',
    valorizedTraits: ['navegação', 'comércio_costeiro', 'diplomacia'],
    colorPalette: ['#22d3ee', '#38bdf8', '#2dd4bf', '#60a5fa'],
    biomeAffinity: ['coastal_dunes', 'tropical_forest', 'wetland'],
  },
  {
    id: 'canopy_lore',
    label: 'Cultura de Copa e Raiz',
    languageFamily: 'Silvano Melódico',
    phoneticRoots: ['Syl', 'Elar', 'Lyr', 'Faen', 'Ael', 'Vire', 'Nym', 'Oren'],
    traditionsPool: ['pacto_das_raízes', 'observação_botânica', 'vigília_do_crepúsculo', 'herbolária_arcana'],
    customsPool: ['colheita_não_destrutiva', 'juramento_sob_copa', 'guarda_das_clareiras'],
    architecturalStyles: ['pavilhão_entrelaçado_em_madeira', 'torres_vivas_e_pedra_musgosa'],
    environmentRelation: 'harmonious',
    valorizedTraits: ['sabedoria_natural', 'discernimento', 'longevidade_cultural'],
    colorPalette: ['#4ade80', '#34d399', '#a78bfa', '#10b981'],
    biomeAffinity: ['dense_forest', 'temperate_forest', 'boreal_taiga'],
  },
];

for (const tmpl of DEFAULT_CULTURE_TEMPLATES) {
  CULTURE_TEMPLATES.set(tmpl.id, tmpl);
}

export function registerCultureTemplate(template: CultureTemplate): void {
  CULTURE_TEMPLATES.set(template.id, template);
}

export function getCultureTemplate(id: string): CultureTemplate | undefined {
  return CULTURE_TEMPLATES.get(id);
}

export function listCultureTemplates(): CultureTemplate[] {
  return Array.from(CULTURE_TEMPLATES.values());
}

export const TECHNOLOGY_POOL_BY_FOCUS = {
  agrarian: ['irrigação_por_canais', 'rotação_de_cultivo', 'celeiros_ventilados'],
  metallurgy: ['fundição_em_fole', 'escoramento_subterrâneo', 'cantaria_reforçada'],
  maritime: ['carpintaria_naval', 'cartografia_de_maré', 'molhes_de_pedra'],
  frontier: ['curtume_térmico', 'caravanas_modulares', 'sinais_de_vigília'],
  civic: ['agrimensura_sistemática', 'arquivos_administrativos', 'muralhas_compostas'],
} as const;

export const ARCANE_KNOWLEDGE_POOL = [
  'leitura_geomântica',
  'ressonância_de_cristal',
  'leis_das_marés_etéricas',
  'herbologia_alquímica',
  'astrologia_de_eclipses',
  'runas_de_preservação',
] as const;
