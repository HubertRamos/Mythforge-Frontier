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
  | 'hunting_arrows';

export interface InventoryItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  maxStack: number;
  iconId: ItemVisualIconId;
  description: string;
  compatibleSlots: readonly EquipmentSlotKey[];
  stats: ItemStats;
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
    description: 'Espada longa forjada em aço rúnico. Combo de 3 golpes, guarda frontal e 3 cortes especiais.',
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
    description: 'Espada temperada com incrustação arcana. Amplia o dano físico e a chance de acerto crítico.',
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
    description: 'Arco longo de carvalho e bronze com mira sobre o ombro, combo de 3 disparos e flechas especiais.',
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
    description: 'Arco recurvo reforçado com bronze. Maior potência de tração e precisão crítica.',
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
    description: 'Viseira frontal e crista de bronze que protegem contra impactos diretos.',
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
    description: 'Couraça articulada com ombreiras de aço escovado e núcleo rúnico.',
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
    description: 'Luvas reforçadas que melhoram a firmeza do golpe e a cadência dos ataques.',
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
    description: 'Proteção de pernas com joelheiras metálicas articuladas para combate próximo.',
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
    description: 'Botas leves com biqueira reforçada que ampliam a agilidade em campo aberto.',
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
    description: 'Escudo compacto de antebraço que amplia a mitigação defensiva e a vitalidade.',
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
    description: 'Aljava equilibrada para saques rápidos de flechas e precisão crítica.',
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
    description: 'Anel gravado com runas de impacto que fortalece ataques corpo a corpo e à distância.',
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
    description: 'Talismã de quartzo azul que eleva a vitalidade máxima e a taxa crítica.',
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
    description: 'Vigas e tábuas preparadas para arcos, cabos de armas e estruturas de campanha.',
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
    description: 'Blocos de cantaria utilizados em fundações, muralhas e fortificações.',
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
    description: 'Minério refinado indispensável para forjar lâminas, elmos e placas de armadura.',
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
    description: 'Combustível mineral denso extraído de rochas e veios superficiais para fundição e cargas.',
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
    description: 'Cristal condensado das pedras rúnicas da fronteira.',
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
    description: 'Elixir restaurador que recupera 35 pontos de vida ao ser consumido.',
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
    description: 'Munição balanceada para arcos de caça e arcos compostos.',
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
    description: 'Seixos e cascalho solto de margens fluviais. Ideal para bases drenadas e aterros.',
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
    description: 'Pá de aço temperado para escavar terra, areia, lama, cascalho, neve e abrir valas.',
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
    description: 'Pá larga de liga pesada com maior velocidade de corte e durabilidade estendida.',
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
    description: 'Picareta robusta para minerar calcário, granito, basalto, veios metálicos e cristais superficiais.',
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
    description: 'Picareta reforçada capaz de romper obsidiana, ametista profunda e rochas abissais densas.',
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
    description: 'Machado de aço forjado para derrubar árvores e troncos caídos, coletando madeira sem danificar a vegetação vizinha.',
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
    description: 'Carga com pavio curto para abrir crateras e galerias na rocha sem danificar construções modulares 3D.',
    compatibleSlots: [],
    stats: {},
    hotbarKind: 'explosive',
  },
};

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
