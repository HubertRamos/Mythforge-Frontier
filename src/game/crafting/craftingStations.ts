export type CraftingStationType =
  | 'workbench_3x3'
  | 'campfire'
  | 'forge_hearth'
  | 'alchemy_table'
  | 'carpentry_bench'
  | 'tailoring_loom'
  | 'engineering_bench';

export type StationWorkspaceLayoutKind =
  | 'grid_3x3'
  | 'campfire_hearth'
  | 'smelt_slots'
  | 'infusion_vessel'
  | 'sawhorse'
  | 'loom_frame'
  | 'blueprint_drafting';

export type StationBookEmblemKind =
  | 'anvil_grid'
  | 'campfire'
  | 'flame'
  | 'alembic'
  | 'saw'
  | 'needle'
  | 'gear';

export interface StationBookTheme {
  coverColorHex: number;
  spineColorHex: number;
  accentColorHex: number;
  ribbonColorHex: number;
  emblemKind: StationBookEmblemKind;
  subtitle: string;
}

export interface CraftingStationDefinition {
  type: CraftingStationType;
  name: string;
  shortName: string;
  layoutKind: StationWorkspaceLayoutKind;
  slotCount: number;
  gridCols: number;
  gridRows: number;
  description: string;
  defaultToolLabel: string;
  recipeBookTitle: string;
  bookTheme: StationBookTheme;
}

export const DEFAULT_WORKBENCH_STATION_TYPE: CraftingStationType = 'workbench_3x3';

export const ALL_CRAFTING_STATION_TYPES: readonly CraftingStationType[] = [
  'workbench_3x3',
  'campfire',
  'forge_hearth',
  'alchemy_table',
  'carpentry_bench',
  'tailoring_loom',
  'engineering_bench',
];

export const CRAFTING_STATION_REGISTRY: Record<CraftingStationType, CraftingStationDefinition> = {
  workbench_3x3: {
    type: 'workbench_3x3',
    name: 'Bancada de Artesão',
    shortName: 'Bancada 3×3',
    layoutKind: 'grid_3x3',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Bancada robusta de carvalho e ferro com grade 3×3 para ferramentas de campo, lâminas, escudos e armaduras.',
    defaultToolLabel: 'Martelo e Formão de Bancada',
    recipeBookTitle: 'Livro de Receitas — Bancada de Artesão',
    bookTheme: {
      coverColorHex: 0x5c1d18,
      spineColorHex: 0x3b120f,
      accentColorHex: 0xc79248,
      ribbonColorHex: 0x991b1b,
      emblemKind: 'anvil_grid',
      subtitle: 'Tratado do Artesão de Campo',
    },
  },
  campfire: {
    type: 'campfire',
    name: 'Fogueira de Acampamento',
    shortName: 'Fogueira',
    layoutKind: 'campfire_hearth',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Braseiro em anel de pedras com lenha, chamas e grelha 3×3 suspensa em tripé para assar carnes, peixes e preparar rações.',
    defaultToolLabel: 'Espeto e Grelha de Ferro',
    recipeBookTitle: 'Livro de Receitas — Fogueira de Acampamento',
    bookTheme: {
      coverColorHex: 0x5a2b12,
      spineColorHex: 0x381909,
      accentColorHex: 0xf59e0b,
      ribbonColorHex: 0xd97706,
      emblemKind: 'campfire',
      subtitle: 'Caderno de Cozinha & Brasa',
    },
  },
  forge_hearth: {
    type: 'forge_hearth',
    name: 'Forja de Fundição',
    shortName: 'Forja',
    layoutKind: 'smelt_slots',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Fornalha de alvenaria e ferro com câmara de combustão, fole e molde 3×3 para fundir minérios e temperar metais.',
    defaultToolLabel: 'Tenaz e Martelo Pesado',
    recipeBookTitle: 'Livro de Receitas — Forja de Fundição',
    bookTheme: {
      coverColorHex: 0x441c14,
      spineColorHex: 0x290e09,
      accentColorHex: 0xd97706,
      ribbonColorHex: 0xb45309,
      emblemKind: 'flame',
      subtitle: 'Códice de Ligas & Têmpera',
    },
  },
  alchemy_table: {
    type: 'alchemy_table',
    name: 'Mesa de Alquimia',
    shortName: 'Alquimia',
    layoutKind: 'infusion_vessel',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Mesa de experimentação com alambique de cobre, frascos graduados e grade 3×3 para extrações e infusões arcanas.',
    defaultToolLabel: 'Almofariz e Alambique',
    recipeBookTitle: 'Livro de Receitas — Mesa de Alquimia',
    bookTheme: {
      coverColorHex: 0x173547,
      spineColorHex: 0x0d212e,
      accentColorHex: 0x38bdf8,
      ribbonColorHex: 0x0284c7,
      emblemKind: 'alembic',
      subtitle: 'Compêndio de Infusões & Elixires',
    },
  },
  carpentry_bench: {
    type: 'carpentry_bench',
    name: 'Bancada de Carpintaria',
    shortName: 'Carpintaria',
    layoutKind: 'sawhorse',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Bancada sobre cavaletes com gabarito de arcos, serrote, plaina e grade 3×3 para flechas, arcos e madeira estrutural.',
    defaultToolLabel: 'Serrote e Plaina',
    recipeBookTitle: 'Livro de Receitas — Carpintaria',
    bookTheme: {
      coverColorHex: 0x4d331d,
      spineColorHex: 0x332011,
      accentColorHex: 0xd4a373,
      ribbonColorHex: 0x65a30d,
      emblemKind: 'saw',
      subtitle: 'Manual de Arcos & Entalhes',
    },
  },
  tailoring_loom: {
    type: 'tailoring_loom',
    name: 'Tear de Alfaiataria',
    shortName: 'Tear',
    layoutKind: 'loom_frame',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Estrutura vertical de tear com urdidura esticada, rolos de tecido e grade 3×3 para cordoaria, couros e vestimentas.',
    defaultToolLabel: 'Agulha e Sovelão',
    recipeBookTitle: 'Livro de Receitas — Alfaiataria',
    bookTheme: {
      coverColorHex: 0x3f2447,
      spineColorHex: 0x26142b,
      accentColorHex: 0xe2c07d,
      ribbonColorHex: 0xa21caf,
      emblemKind: 'needle',
      subtitle: 'Álbum de Tramas & Couros',
    },
  },
  engineering_bench: {
    type: 'engineering_bench',
    name: 'Mesa de Engenharia',
    shortName: 'Engenharia',
    layoutKind: 'blueprint_drafting',
    slotCount: 9,
    gridCols: 3,
    gridRows: 3,
    description:
      'Prancheta metálica de precisão com morsa mecânica, engrenagens de latão e grade 3×3 para dispositivos e ferramentas rúnicas.',
    defaultToolLabel: 'Compasso, Chave e Lima',
    recipeBookTitle: 'Livro de Receitas — Engenharia',
    bookTheme: {
      coverColorHex: 0x22332a,
      spineColorHex: 0x131f19,
      accentColorHex: 0xb8860b,
      ribbonColorHex: 0x0f766e,
      emblemKind: 'gear',
      subtitle: 'Caderno de Mecanismos & Engrenagens',
    },
  },
};

export function getCraftingStationDef(
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): CraftingStationDefinition {
  return CRAFTING_STATION_REGISTRY[stationType];
}
