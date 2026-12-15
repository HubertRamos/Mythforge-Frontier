import { EquipmentKind, SpecialAttackKey, WeaponCategory, WeaponIconId } from '../core/types';

export type ItemCategory =
  | 'weapon'
  | 'armor'
  | 'accessory'
  | 'building_tool'
  | 'tool'
  | 'explosive'
  | 'material'
  | 'consumable'
  | 'ammo';

export type ItemRarity = 'comum' | 'incomum';

export type ArmorSlotType = 'head' | 'chest' | 'gloves' | 'legs' | 'boots';

export type EquipmentSlotKey =
  | 'head'
  | 'chest'
  | 'gloves'
  | 'legs'
  | 'boots'
  | 'mainHand'
  | 'offHand'
  | 'accessory1'
  | 'accessory2';

export const EQUIPMENT_SLOT_KEYS: readonly EquipmentSlotKey[] = [
  'head',
  'chest',
  'gloves',
  'legs',
  'boots',
  'mainHand',
  'offHand',
  'accessory1',
  'accessory2',
];

export const EQUIPMENT_SLOT_LABELS: Record<EquipmentSlotKey, string> = {
  head: 'Cabeça',
  chest: 'Peitoral',
  gloves: 'Luvas',
  legs: 'Calças',
  boots: 'Botas',
  mainHand: 'Arma Principal',
  offHand: 'Arma Secundária',
  accessory1: 'Acessório 1',
  accessory2: 'Acessório 2',
};

export const CATEGORY_DEFAULT_MAX_STACK: Record<ItemCategory, number> = {
  weapon: 1,
  armor: 1,
  accessory: 1,
  building_tool: 1,
  tool: 1,
  explosive: 16,
  consumable: 16,
  ammo: 64,
  material: 64,
};

export interface ItemStats {
  attackBonus?: number;
  defenseBonus?: number;
  maxHpBonus?: number;
  critChanceBonus?: number;
  moveSpeedBonus?: number;
  healAmount?: number;
}

export type ItemVisualIconId =
  | WeaponIconId
  | 'runesteel_sword'
  | 'ashwood_bow'
  | 'iron_helm'
  | 'vanguard_chestplate'
  | 'leather_gloves'
  | 'iron_greaves'
  | 'scout_boots'
  | 'vanguard_buckler'
  | 'hunter_quiver'
  | 'bronze_signet'
  | 'sky_amulet'
  | 'wood_timber'
  | 'forged_stone'
  | 'raw_iron'
  | 'coal'
  | 'arcane_shard'
  | 'earth_soil'
  | 'coastal_sand'
  | 'river_gravel'
  | 'camp_shovel'
  | 'reinforced_shovel'
  | 'iron_pickaxe'
  | 'runesteel_pickaxe'
  | 'woodcutter_axe'
  | 'terrain_leveler'
  | 'blasting_charge'
  | 'healing_draught'
  | 'hunting_arrows'
  // Category A: Vegetação e orgânicos
  | 'wood_twigs'
  | 'plant_fiber'
  | 'dry_thatch'
  | 'vine_rope'
  | 'tree_bark'
  | 'tree_resin'
  | 'wild_mushroom'
  | 'wild_berries'
  | 'wild_seeds'
  | 'medicinal_herb'
  // Category B: Minerais e geológicos
  | 'flint'
  | 'raw_copper'
  | 'raw_tin'
  | 'raw_silver'
  | 'raw_gold'
  | 'raw_quartz'
  | 'sulfur'
  // Category C: Recursos de criaturas
  | 'raw_meat'
  | 'raw_hide'
  | 'animal_bone'
  | 'bird_feather'
  | 'beast_fang'
  | 'horn_antler'
  | 'animal_tendon'
  | 'creature_scale'
  // Category D: Recursos aquáticos
  | 'raw_fish'
  | 'sea_kelp'
  | 'seashell'
  | 'river_pearl'
  | 'coral_fragment'
  | 'aquatic_lotus'
  // Category E: Recursos especiais
  | 'amber_fossil'
  | 'ember_core'
  | 'abyssal_crystal'
  | 'ancient_relic_fragment'
  // Refinados & Processados
  | 'plant_cordage'
  | 'tanned_leather'
  | 'copper_ingot'
  | 'bronze_ingot'
  | 'iron_ingot'
  | 'silver_ingot'
  | 'gold_ingot'
  | 'runesteel_ingot'
  | 'alchemical_reagent'
  // Ferramentas primitivas/coleta & consumíveis de sobrevivência
  | 'flint_hatchet'
  | 'stone_pickaxe'
  | 'foraging_knife'
  | 'berry_ration'
  | 'cooked_meat'
  | 'roasted_fish'
  | 'herbal_salve'
  | 'healing_potion_test';

export interface ConfigurableConsumableEffect {
  kind: 'configurable_heal' | 'heal';
  configurable: boolean;
  healAmount: number | null;
  note?: string;
}

export interface InventoryItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  subcategory?: string;
  rarity: ItemRarity;
  maxStack: number;
  iconId: ItemVisualIconId;
  externalAssetId?: string;
  description: string;
  compatibleSlots: readonly EquipmentSlotKey[];
  stats: ItemStats;
  consumableEffect?: ConfigurableConsumableEffect;
  /** Optional combat/terraforming metadata when item acts as hotbar weapon or tool */
  hotbarKind?: EquipmentKind;
  weaponCategory?: WeaponCategory;
  weaponRegistryId?: string;
  specialKeys?: readonly SpecialAttackKey[];
  maxDurability?: number;
}

export interface InventoryStack {
  itemId: string;
  quantity: number;
  durability?: number;
  maxDurability?: number;
}

export const ITEM_REGISTRY: Record<string, InventoryItemDefinition> = {
  ironbrand_sword: {
    id: 'ironbrand_sword',
    name: 'Ironbrand Sword',
    category: 'weapon',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.weapon,
    iconId: 'ironbrand_sword',
    description: 'Espada longa forjada em ferro temperado. Combo de 3 golpes, guarda frontal e 3 cortes especiais.',
    compatibleSlots: ['mainHand'],
    stats: { attackBonus: 0, critChanceBonus: 0 },
    hotbarKind: 'sword',
    weaponCategory: 'melee',
    weaponRegistryId: 'ironbrand_sword',
    specialKeys: ['z', 'x', 'c'],
  },
  runesteel_sword: {
    id: 'runesteel_sword',
    name: 'Lâmina Rúnica Temperada',
    category: 'weapon',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.weapon,
    iconId: 'runesteel_sword',
    description: 'Espada temperada com aço rúnico e fragmentos arcanos. Amplia o dano físico e a chance de acerto crítico.',
    compatibleSlots: ['mainHand'],
    stats: { attackBonus: 4, critChanceBonus: 0.05 },
    hotbarKind: 'sword',
    weaponCategory: 'melee',
    weaponRegistryId: 'runesteel_sword',
    specialKeys: ['z', 'x', 'c'],
  },
  oak_longbow: {
    id: 'oak_longbow',
    name: 'Arco de Caça',
    category: 'weapon',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.weapon,
    iconId: 'oak_longbow',
    description: 'Arco longo de carvalho com corda vegetal trançada, combo de 3 disparos e flechas especiais.',
    compatibleSlots: ['mainHand'],
    stats: { attackBonus: 0, critChanceBonus: 0 },
    hotbarKind: 'bow',
    weaponCategory: 'ranged',
    weaponRegistryId: 'oak_longbow',
    specialKeys: ['z', 'x', 'c'],
  },
  ashwood_bow: {
    id: 'ashwood_bow',
    name: 'Arco Composto de Freixo',
    category: 'weapon',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.weapon,
    iconId: 'ashwood_bow',
    description: 'Arco recurvo reforçado com bronze e tendão animal. Maior potência de tração e precisão crítica.',
    compatibleSlots: ['mainHand'],
    stats: { attackBonus: 5, critChanceBonus: 0.05 },
    hotbarKind: 'bow',
    weaponCategory: 'ranged',
    weaponRegistryId: 'ashwood_bow',
    specialKeys: ['z', 'x', 'c'],
  },
  building_bench: {
    id: 'building_bench',
    name: 'Mesa de Construção',
    category: 'building_tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.building_tool,
    iconId: 'building_bench',
    description: 'Ferramenta modular de engenharia para erguer fundações, muros, portas, escadas e telhados.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'building_tool',
  },
  iron_helm: {
    id: 'iron_helm',
    name: 'Elmo de Aço Forjado',
    category: 'armor',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'iron_helm',
    description: 'Viseira frontal em ferro forjado com crista de bronze e forro de couro curtido.',
    compatibleSlots: ['head'],
    stats: { defenseBonus: 0.06, maxHpBonus: 15 },
  },
  vanguard_chestplate: {
    id: 'vanguard_chestplate',
    name: 'Peitoral da Vanguarda',
    category: 'armor',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'vanguard_chestplate',
    description: 'Couraça articulada de aço e aço rúnico com forro em couro curtido e núcleo arcano.',
    compatibleSlots: ['chest'],
    stats: { defenseBonus: 0.12, maxHpBonus: 25 },
  },
  leather_gloves: {
    id: 'leather_gloves',
    name: 'Manoplas de Couro e Bronze',
    category: 'armor',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'leather_gloves',
    description: 'Luvas de couro curtido costuradas com corda vegetal e rebites de bronze.',
    compatibleSlots: ['gloves'],
    stats: { attackBonus: 2, critChanceBonus: 0.03, defenseBonus: 0.03 },
  },
  iron_greaves: {
    id: 'iron_greaves',
    name: 'Grevas de Aço',
    category: 'armor',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'iron_greaves',
    description: 'Proteção de pernas em placas de ferro com tiras de couro e fivelas de bronze.',
    compatibleSlots: ['legs'],
    stats: { defenseBonus: 0.07, maxHpBonus: 15 },
  },
  scout_boots: {
    id: 'scout_boots',
    name: 'Botas do Explorador',
    category: 'armor',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'scout_boots',
    description: 'Botas leves de couro curtido e biqueira metálica guarnecidas com penas.',
    compatibleSlots: ['boots'],
    stats: { defenseBonus: 0.03, moveSpeedBonus: 0.08 },
  },
  vanguard_buckler: {
    id: 'vanguard_buckler',
    name: 'Broquel Forjado',
    category: 'armor',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.armor,
    iconId: 'vanguard_buckler',
    description: 'Escudo compacto de madeira talhada com aro de ferro e umbo central em bronze.',
    compatibleSlots: ['offHand'],
    stats: { defenseBonus: 0.08, maxHpBonus: 15 },
  },
  hunter_quiver: {
    id: 'hunter_quiver',
    name: 'Aljava de Couro Rúnico',
    category: 'accessory',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.accessory,
    iconId: 'hunter_quiver',
    description: 'Aljava de couro curtido amarrada com tendão animal e cristal arcano para saques velozes.',
    compatibleSlots: ['offHand', 'accessory1', 'accessory2'],
    stats: { attackBonus: 2, critChanceBonus: 0.06 },
  },
  bronze_signet: {
    id: 'bronze_signet',
    name: 'Selo de Bronze Antigo',
    category: 'accessory',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.accessory,
    iconId: 'bronze_signet',
    description: 'Anel de bronze e prata energizado com núcleo ígneo que amplia a força dos golpes.',
    compatibleSlots: ['accessory1', 'accessory2'],
    stats: { attackBonus: 3 },
  },
  sky_amulet: {
    id: 'sky_amulet',
    name: 'Amuleto Celeste',
    category: 'accessory',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.accessory,
    iconId: 'sky_amulet',
    description: 'Talismã de ouro, quartzo, pérola fluvial e cristal abissal que eleva vitalidade e crítico.',
    compatibleSlots: ['accessory1', 'accessory2'],
    stats: { maxHpBonus: 20, critChanceBonus: 0.04 },
  },
  wood_timber: {
    id: 'wood_timber',
    name: 'Madeira Talhada',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'wood_timber',
    description: 'Toras e vigas obtidas ao derrubar árvores e troncos antigos. Base estrutural e de cabos.',
    compatibleSlots: [],
    stats: {},
  },
  forged_stone: {
    id: 'forged_stone',
    name: 'Pedra Forjada',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'forged_stone',
    description: 'Blocos de rocha lavrada minerados de calcário, granito, ardósia e afloramentos.',
    compatibleSlots: [],
    stats: {},
  },
  raw_iron: {
    id: 'raw_iron',
    name: 'Ferro Bruto',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_iron',
    description: 'Minério de ferro bruto extraído de veios metálicos e afloramentos rochosos. Funde em lingotes.',
    compatibleSlots: [],
    stats: {},
  },
  coal: {
    id: 'coal',
    name: 'Carvão Mineral',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'coal',
    description: 'Combustível mineral denso extraído de depósitos e camadas escuras para fundição e cargas.',
    compatibleSlots: [],
    stats: {},
  },
  arcane_shard: {
    id: 'arcane_shard',
    name: 'Fragmento Arcano',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'arcane_shard',
    description: 'Cristal condensado das drusas rúnicas, geodos profundos e sentinelas da fronteira.',
    compatibleSlots: [],
    stats: {},
  },
  healing_draught: {
    id: 'healing_draught',
    name: 'Poção de Vigor',
    category: 'consumable',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'healing_draught',
    description: 'Elixir alquímico preparado com ervas, frutas e essência natural. Restaura 35 pontos de vida.',
    compatibleSlots: [],
    stats: { healAmount: 35 },
    hotbarKind: 'consumable',
  },
  hunting_arrows: {
    id: 'hunting_arrows',
    name: 'Flechas de Caça',
    category: 'ammo',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.ammo,
    iconId: 'hunting_arrows',
    description: 'Flechas com ponta de sílex, haste de madeira leve e empenagem de penas.',
    compatibleSlots: [],
    stats: {},
  },
  earth_soil: {
    id: 'earth_soil',
    name: 'Terra Firme',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'earth_soil',
    description: 'Solo fértil e argila escavados do terreno. Pode ser usado no Compactador para aterrar depressões.',
    compatibleSlots: [],
    stats: {},
  },
  coastal_sand: {
    id: 'coastal_sand',
    name: 'Areia Costeira',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'coastal_sand',
    description: 'Areia fina extraída de praias, dunas e leitos rasos. Útil para aterros e nivelamento.',
    compatibleSlots: [],
    stats: {},
  },
  river_gravel: {
    id: 'river_gravel',
    name: 'Cascalho Aluvial',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'river_gravel',
    description: 'Seixos e cascalho solto de margens fluviais. Contém lascas ocasionais de sílex.',
    compatibleSlots: [],
    stats: {},
  },
  camp_shovel: {
    id: 'camp_shovel',
    name: 'Pá de Campanha',
    category: 'tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'camp_shovel',
    description: 'Pá de ferro e madeira para escavar terra, areia, cascalho e encontrar conchas costeiras.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'shovel',
    maxDurability: 140,
  },
  reinforced_shovel: {
    id: 'reinforced_shovel',
    name: 'Pá Reforçada',
    category: 'tool',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'reinforced_shovel',
    description: 'Pá larga de ferro e bronze com alta eficiência em solos, dunas e leitos de cascalho.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'shovel',
    maxDurability: 260,
  },
  iron_pickaxe: {
    id: 'iron_pickaxe',
    name: 'Picareta de Ferro',
    category: 'tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'iron_pickaxe',
    description: 'Picareta forjada para minerar rochas, cobre, estanho, ferro, carvão e cristais superficiais.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'pickaxe',
    maxDurability: 160,
  },
  runesteel_pickaxe: {
    id: 'runesteel_pickaxe',
    name: 'Picareta Rúnica',
    category: 'tool',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'runesteel_pickaxe',
    description: 'Picareta de aço rúnico capaz de romper obsidiana, ametista profunda e gerar rendimento bônus.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'pickaxe',
    maxDurability: 320,
  },
  woodcutter_axe: {
    id: 'woodcutter_axe',
    name: 'Machado de Lenhador',
    category: 'tool',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'woodcutter_axe',
    description: 'Machado forjado para derrubar árvores e troncos com rendimento extra de madeira, casca e resina.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'axe',
    maxDurability: 200,
  },
  terrain_leveler: {
    id: 'terrain_leveler',
    name: 'Compactador de Nivelamento',
    category: 'tool',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'terrain_leveler',
    description: 'LMB corta elevações ou aterra usando materiais carregados até a cota alvo. RMB define a cota do terreno.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'leveling_tool',
    maxDurability: 240,
  },
  blasting_charge: {
    id: 'blasting_charge',
    name: 'Carga Explosiva',
    category: 'explosive',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.explosive,
    iconId: 'blasting_charge',
    description: 'Mistura de enxofre e carvão encamisada em pedra com pavio vegetal para abrir galerias na rocha.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'explosive',
  },

  // === CATEGORIA A — VEGETAÇÃO E RECURSOS ORGÂNICOS ===
  wood_twigs: {
    id: 'wood_twigs',
    name: 'Galhos Secos',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'wood_twigs',
    description: 'Gravetos colhidos de arbustos, troncos caídos e copas. Essenciais para cabos primitivos e flechas.',
    compatibleSlots: [],
    stats: {},
  },
  plant_fiber: {
    id: 'plant_fiber',
    name: 'Fibra Vegetal',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'plant_fiber',
    description: 'Fibras resistentes extraídas de gramíneas, samambaias e juncos. Base para cordas vegetais.',
    compatibleSlots: [],
    stats: {},
  },
  dry_thatch: {
    id: 'dry_thatch',
    name: 'Palha Seca',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'dry_thatch',
    description: 'Hastes secas coletadas em estepes, savanas e juncais maduros.',
    compatibleSlots: [],
    stats: {},
  },
  vine_rope: {
    id: 'vine_rope',
    name: 'Cipó Flexível',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'vine_rope',
    description: 'Lianas lenhosas e resistentes obtidas de árvores tropicais e florestas densas.',
    compatibleSlots: [],
    stats: {},
  },
  tree_bark: {
    id: 'tree_bark',
    name: 'Casca de Árvore',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'tree_bark',
    description: 'Casca rica em taninos retirada de troncos e madeira caída. Fundamental no curtimento de couro.',
    compatibleSlots: [],
    stats: {},
  },
  tree_resin: {
    id: 'tree_resin',
    name: 'Resina Natural',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'tree_resin',
    description: 'Seiva viscosa extraída de pinheiros, abetos, acácias e cactos. Cola e impermeabilizante natural.',
    compatibleSlots: [],
    stats: {},
  },
  wild_mushroom: {
    id: 'wild_mushroom',
    name: 'Cogumelo Silvestre',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'wild_mushroom',
    description: 'Fungo úmido colhido junto a raízes expostas, troncos caídos e matas sombrias.',
    compatibleSlots: [],
    stats: {},
  },
  wild_berries: {
    id: 'wild_berries',
    name: 'Frutas Silvestres',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'wild_berries',
    description: 'Bagas frescas colhidas de arbustos frutíferos. Matéria-prima para rações e elixires.',
    compatibleSlots: [],
    stats: {},
  },
  wild_seeds: {
    id: 'wild_seeds',
    name: 'Sementes Silvestres',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'wild_seeds',
    description: 'Grãos e sementes nutritivas encontradas ao forragear flores, capins e arbustos.',
    compatibleSlots: [],
    stats: {},
  },
  medicinal_herb: {
    id: 'medicinal_herb',
    name: 'Erva Medicinal',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'medicinal_herb',
    description: 'Folhas aromáticas com propriedades curativas colhidas em campos floridos, samambaias e brejos.',
    compatibleSlots: [],
    stats: {},
  },

  // === CATEGORIA B — MINERAIS E MATERIAIS GEOLÓGICOS ===
  flint: {
    id: 'flint',
    name: 'Sílex Lascado',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'flint',
    description: 'Mineral vítreo e cortante encontrado em cascalho fluvial, calcário e nódulos superficiais.',
    compatibleSlots: [],
    stats: {},
  },
  raw_copper: {
    id: 'raw_copper',
    name: 'Cobre Bruto',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_copper',
    description: 'Minério esverdeado e alaranjado extraído de veios superficiais e colinas áridas.',
    compatibleSlots: [],
    stats: {},
  },
  raw_tin: {
    id: 'raw_tin',
    name: 'Estanho Bruto',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_tin',
    description: 'Minério pesado de bacias graníticas e veios intermediários. Ligado ao cobre, forma bronze.',
    compatibleSlots: [],
    stats: {},
  },
  raw_silver: {
    id: 'raw_silver',
    name: 'Prata Bruta',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_silver',
    description: 'Minério nobre e reluzente extraído de camadas profundas de ardósia e cordilheiras altas.',
    compatibleSlots: [],
    stats: {},
  },
  raw_gold: {
    id: 'raw_gold',
    name: 'Ouro Bruto',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_gold',
    description: 'Pepitas raras extraídas de veios profundos e raros depósitos aluviais.',
    compatibleSlots: [],
    stats: {},
  },
  raw_quartz: {
    id: 'raw_quartz',
    name: 'Quartzo Cristalino',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_quartz',
    description: 'Cristais translúcidos formados em fendas de granito, gnaisse e drusas montanhosas.',
    compatibleSlots: [],
    stats: {},
  },
  sulfur: {
    id: 'sulfur',
    name: 'Enxofre Vulcânico',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'sulfur',
    description: 'Mineral amarelado reativo encontrado em fumarolas, basaltos vulcânicos e golens ígneos.',
    compatibleSlots: [],
    stats: {},
  },

  // === CATEGORIA C — RECURSOS DE CRIATURAS ===
  raw_meat: {
    id: 'raw_meat',
    name: 'Carne Crua',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_meat',
    description: 'Corte fresco obtido da caça de fauna silvestre. Pode ser assado na bancada com carvão.',
    compatibleSlots: [],
    stats: {},
  },
  raw_hide: {
    id: 'raw_hide',
    name: 'Couro Cru',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_hide',
    description: 'Pele espessa de animais terrestres que precisa ser curtida com casca e resina.',
    compatibleSlots: [],
    stats: {},
  },
  animal_bone: {
    id: 'animal_bone',
    name: 'Osso Resistente',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'animal_bone',
    description: 'Estrutura óssea rígida usada em empunhaduras, ferramentas de esfola e talismãs.',
    compatibleSlots: [],
    stats: {},
  },
  bird_feather: {
    id: 'bird_feather',
    name: 'Pena Leve',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'bird_feather',
    description: 'Penas leves de aves costeiras, florestais e de rapina. Essenciais para estabilizar flechas.',
    compatibleSlots: [],
    stats: {},
  },
  beast_fang: {
    id: 'beast_fang',
    name: 'Presa Afiada',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'beast_fang',
    description: 'Dente afiado de predadores como lobos, predadores das dunas e tubarões.',
    compatibleSlots: [],
    stats: {},
  },
  horn_antler: {
    id: 'horn_antler',
    name: 'Chifre e Galhada',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'horn_antler',
    description: 'Galhadas de cervos e chifres maciços de auroques das terras altas.',
    compatibleSlots: [],
    stats: {},
  },
  animal_tendon: {
    id: 'animal_tendon',
    name: 'Tendão Fibroso',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'animal_tendon',
    description: 'Fibras elásticas de altíssima tensão ideais para cordas de arcos compostos e amarrações.',
    compatibleSlots: [],
    stats: {},
  },
  creature_scale: {
    id: 'creature_scale',
    name: 'Escama Espessa',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'creature_scale',
    description: 'Placas dérmicas de anfíbios, predadores áridos, peixes grandes e serpes.',
    compatibleSlots: [],
    stats: {},
  },

  // === CATEGORIA D — RECURSOS AQUÁTICOS ===
  raw_fish: {
    id: 'raw_fish',
    name: 'Peixe Fresco',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'raw_fish',
    description: 'Peixe capturado em rios e recifes. Grelhado com algas, restaura energia em expedições.',
    compatibleSlots: [],
    stats: {},
  },
  sea_kelp: {
    id: 'sea_kelp',
    name: 'Alga Marinha',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'sea_kelp',
    description: 'Lâminas vegetais colhidas em florestas de kelp, prados marinhos e recifes.',
    compatibleSlots: [],
    stats: {},
  },
  seashell: {
    id: 'seashell',
    name: 'Concha Costeira',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'seashell',
    description: 'Conchas calcárias encontradas em praias arenosas, mangues e aglomerados costeiros.',
    compatibleSlots: [],
    stats: {},
  },
  river_pearl: {
    id: 'river_pearl',
    name: 'Pérola Fluvial',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'river_pearl',
    description: 'Pérola iridescente rara encontrada em conchas, recifes e arraias abissais.',
    compatibleSlots: [],
    stats: {},
  },
  coral_fragment: {
    id: 'coral_fragment',
    name: 'Fragmento de Coral',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'coral_fragment',
    description: 'Estrutura calcária colorida retirada de algas de recife e fundos marinhos rasos.',
    compatibleSlots: [],
    stats: {},
  },
  aquatic_lotus: {
    id: 'aquatic_lotus',
    name: 'Lótus Aquático',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'aquatic_lotus',
    description: 'Flor aquática pura colhida em lagoas calmas e pântanos. Ingrediente-chave da alquimia.',
    compatibleSlots: [],
    stats: {},
  },

  // === CATEGORIA E — RECURSOS ESPECIAIS ===
  amber_fossil: {
    id: 'amber_fossil',
    name: 'Âmbar Antigo',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'amber_fossil',
    description: 'Resina fossilizada rara preservada em árvores seculares e camadas de turfa profunda.',
    compatibleSlots: [],
    stats: {},
  },
  ember_core: {
    id: 'ember_core',
    name: 'Núcleo Ígneo',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'ember_core',
    description: 'Braseiro mineral pulsante obtido de golens de brasa e rochas vulcânicas profundas.',
    compatibleSlots: [],
    stats: {},
  },
  abyssal_crystal: {
    id: 'abyssal_crystal',
    name: 'Cristal Abissal',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'abyssal_crystal',
    description: 'Gema de luz fria encontrada em fossas oceânicas, arraias abissais e geodes profundos.',
    compatibleSlots: [],
    stats: {},
  },
  ancient_relic_fragment: {
    id: 'ancient_relic_fragment',
    name: 'Fragmento de Relíquia',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'ancient_relic_fragment',
    description: 'Estilhaço rúnico preservado de sentinelas antigos e monólitos soterrados.',
    compatibleSlots: [],
    stats: {},
  },

  // === MATERIAIS PROCESSADOS & REFINADOS ===
  plant_cordage: {
    id: 'plant_cordage',
    name: 'Corda Vegetal',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'plant_cordage',
    description: 'Cabo trançado com fibras vegetais. Usado para amarrar ferramentas, arcos e pavios.',
    compatibleSlots: [],
    stats: {},
  },
  tanned_leather: {
    id: 'tanned_leather',
    name: 'Couro Curtido',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'tanned_leather',
    description: 'Couro tratado com casca de árvore e resina. Flexível e resistente para armaduras e aljavas.',
    compatibleSlots: [],
    stats: {},
  },
  copper_ingot: {
    id: 'copper_ingot',
    name: 'Lingote de Cobre',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'copper_ingot',
    description: 'Barra metálica fundida de cobre bruto e carvão mineral.',
    compatibleSlots: [],
    stats: {},
  },
  bronze_ingot: {
    id: 'bronze_ingot',
    name: 'Lingote de Bronze',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'bronze_ingot',
    description: 'Liga dourada obtida pela fundição de cobre e estanho. Usada em reforços, selos e elmos.',
    compatibleSlots: [],
    stats: {},
  },
  iron_ingot: {
    id: 'iron_ingot',
    name: 'Lingote de Ferro',
    category: 'material',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'iron_ingot',
    description: 'Barra de ferro refinado em brasa de carvão. Padrão estrutural para lâminas e ferramentas.',
    compatibleSlots: [],
    stats: {},
  },
  silver_ingot: {
    id: 'silver_ingot',
    name: 'Lingote de Prata',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'silver_ingot',
    description: 'Barra purificada de prata brilhante usada em ornamentos e selos arcanos.',
    compatibleSlots: [],
    stats: {},
  },
  gold_ingot: {
    id: 'gold_ingot',
    name: 'Lingote de Ouro',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'gold_ingot',
    description: 'Barra nobre de ouro fundido para engastes de amuletos celestes.',
    compatibleSlots: [],
    stats: {},
  },
  runesteel_ingot: {
    id: 'runesteel_ingot',
    name: 'Lingote de Aço Rúnico',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'runesteel_ingot',
    description: 'Aço temperado com fragmento arcano e carvão para equipamentos avançados de vanguarda.',
    compatibleSlots: [],
    stats: {},
  },
  alchemical_reagent: {
    id: 'alchemical_reagent',
    name: 'Essência Alquímica',
    category: 'material',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.material,
    iconId: 'alchemical_reagent',
    description: 'Extrato concentrado de erva medicinal, lótus aquático e cogumelos silvestres.',
    compatibleSlots: [],
    stats: {},
  },

  // === FERRAMENTAS PRIMITIVAS & DE COLETA ===
  flint_hatchet: {
    id: 'flint_hatchet',
    name: 'Machadinha de Sílex',
    category: 'tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'flint_hatchet',
    description: 'Ferramenta primitiva de sílex lascado, galhos e corda vegetal para cortar madeira e troncos.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'axe',
    maxDurability: 90,
  },
  stone_pickaxe: {
    id: 'stone_pickaxe',
    name: 'Picareta de Pedra',
    category: 'tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'stone_pickaxe',
    description: 'Picareta rústica para quebrar calcário, carvão e veios superficiais de cobre e ferro.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'pickaxe',
    maxDurability: 95,
  },
  foraging_knife: {
    id: 'foraging_knife',
    name: 'Faca de Coleta e Esfola',
    category: 'tool',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.tool,
    iconId: 'foraging_knife',
    description: 'Lâmina leve de sílex e osso que amplia a coleta de fibras, ervas, algas e couros de fauna.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'knife',
    maxDurability: 130,
  },

  // === CONSUMÍVEIS DE SOBREVIVÊNCIA ===
  berry_ration: {
    id: 'berry_ration',
    name: 'Ração de Frutas',
    category: 'consumable',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'berry_ration',
    description: 'Porção energética de frutas silvestres e sementes tostadas. Restaura 18 pontos de vida.',
    compatibleSlots: [],
    stats: { healAmount: 18 },
    hotbarKind: 'consumable',
  },
  cooked_meat: {
    id: 'cooked_meat',
    name: 'Carne Assada',
    category: 'consumable',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'cooked_meat',
    description: 'Corte assado na brasa que nutre e recupera 32 pontos de vida em campo.',
    compatibleSlots: [],
    stats: { healAmount: 32 },
    hotbarKind: 'consumable',
  },
  roasted_fish: {
    id: 'roasted_fish',
    name: 'Peixe Grelhado',
    category: 'consumable',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'roasted_fish',
    description: 'Filé grelhado envolvido em alga marinha. Restaura 26 pontos de vida.',
    compatibleSlots: [],
    stats: { healAmount: 26 },
    hotbarKind: 'consumable',
  },
  herbal_salve: {
    id: 'herbal_salve',
    name: 'Unguento Medicinal',
    category: 'consumable',
    rarity: 'incomum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'herbal_salve',
    description: 'Bálsamo concentrado de ervas, resina e cogumelos silvestres. Restaura 48 pontos de vida.',
    compatibleSlots: [],
    stats: { healAmount: 48 },
    hotbarKind: 'consumable',
  },
  healing_potion_test: {
    id: 'healing_potion_test',
    name: 'Poção de Cura',
    category: 'consumable',
    subcategory: 'potion',
    rarity: 'comum',
    maxStack: CATEGORY_DEFAULT_MAX_STACK.consumable,
    iconId: 'healing_potion_test',
    externalAssetId: 'healing_potion_test',
    description:
      'Frasco alquímico em voxel importado do MYTHFORGE VOXEL STUDIO contendo líquido curativo carmesim. Efeito de cura configurável para definição posterior.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'consumable',
    consumableEffect: {
      kind: 'configurable_heal',
      configurable: true,
      healAmount: null,
      note: 'Efeito de cura configurável — valor ainda não definido.',
    },
  },
};

export type ResourceCatalogCategory =
  | 'vegetation_organic'
  | 'minerals_geology'
  | 'creature_resources'
  | 'aquatic_resources'
  | 'special_resources';

export const COLLECTIBLE_RAW_RESOURCE_CATEGORIES: Record<ResourceCatalogCategory, readonly string[]> = {
  vegetation_organic: [
    'wood_timber',
    'wood_twigs',
    'plant_fiber',
    'dry_thatch',
    'vine_rope',
    'tree_bark',
    'tree_resin',
    'wild_mushroom',
    'wild_berries',
    'wild_seeds',
    'medicinal_herb',
  ],
  minerals_geology: [
    'forged_stone',
    'earth_soil',
    'coastal_sand',
    'river_gravel',
    'raw_iron',
    'coal',
    'flint',
    'raw_copper',
    'raw_tin',
    'raw_silver',
    'raw_gold',
    'raw_quartz',
    'sulfur',
  ],
  creature_resources: [
    'raw_meat',
    'raw_hide',
    'animal_bone',
    'bird_feather',
    'beast_fang',
    'horn_antler',
    'animal_tendon',
    'creature_scale',
  ],
  aquatic_resources: [
    'raw_fish',
    'sea_kelp',
    'seashell',
    'river_pearl',
    'coral_fragment',
    'aquatic_lotus',
  ],
  special_resources: [
    'arcane_shard',
    'amber_fossil',
    'ember_core',
    'abyssal_crystal',
    'ancient_relic_fragment',
  ],
};

export const COLLECTIBLE_RAW_RESOURCE_IDS: readonly string[] = Object.values(
  COLLECTIBLE_RAW_RESOURCE_CATEGORIES,
).flat();

export const REFINED_MATERIAL_IDS: readonly string[] = [
  'plant_cordage',
  'tanned_leather',
  'copper_ingot',
  'bronze_ingot',
  'iron_ingot',
  'silver_ingot',
  'gold_ingot',
  'runesteel_ingot',
  'alchemical_reagent',
];

export function getItemDefinition(itemId: string | null | undefined): InventoryItemDefinition | null {
  if (!itemId) return null;
  return ITEM_REGISTRY[itemId] ?? null;
}

export function getMaxStackForItem(itemId: string): number {
  const def = getItemDefinition(itemId);
  if (!def) return 1;
  return Math.max(1, def.maxStack);
}

export function isItemCompatibleWithEquipmentSlot(
  itemId: string,
  slotKey: EquipmentSlotKey,
): boolean {
  const def = getItemDefinition(itemId);
  if (!def) return false;
  return def.compatibleSlots.includes(slotKey);
}

export function resolveConsumableHealAmount(
  def: InventoryItemDefinition | null | undefined,
): number | null {
  if (!def || def.category !== 'consumable') return null;
  if (def.consumableEffect) {
    const amt = def.consumableEffect.healAmount;
    return typeof amt === 'number' && Number.isFinite(amt) && amt > 0 ? amt : null;
  }
  const statAmt = def.stats.healAmount;
  return typeof statAmt === 'number' && Number.isFinite(statAmt) && statAmt > 0 ? statAmt : null;
}

export function configureConsumableItemEffect(
  itemId: string,
  healAmount: number | null,
): boolean {
  const def = ITEM_REGISTRY[itemId];
  if (!def || def.category !== 'consumable') return false;
  const cleanAmount =
    typeof healAmount === 'number' && Number.isFinite(healAmount) && healAmount > 0
      ? Math.round(healAmount)
      : null;
  def.consumableEffect = {
    kind: 'configurable_heal',
    configurable: true,
    healAmount: cleanAmount,
    note:
      cleanAmount !== null
        ? `Restaura ${cleanAmount} pontos de vida.`
        : 'Efeito de cura configurável — valor ainda não definido.',
  };
  if (cleanAmount !== null) {
    def.stats.healAmount = cleanAmount;
  } else {
    delete def.stats.healAmount;
  }
  return true;
}
