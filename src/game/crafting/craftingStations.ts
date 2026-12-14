export type CraftingStationType =
  | 'workbench_3x3'
  | 'forge_hearth'
  | 'alchemy_table'
  | 'carpentry_bench'
  | 'tailoring_loom'
  | 'engineering_bench';

export type StationWorkspaceLayoutKind =
  | 'grid_3x3'
  | 'smelt_slots'
  | 'infusion_vessel'
  | 'sawhorse'
  | 'loom_frame'
  | 'blueprint_drafting';

export type StationBookEmblemKind =
  | 'anvil_grid'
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
      'Bancada física com grade 3×3 sobre o tampo para montar ferramentas, armas, armaduras e suprimentos.',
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
  forge_hearth: {
    type: 'forge_hearth',
    name: 'Forja de Fundição',
    shortName: 'Forja',
    layoutKind: 'smelt_slots',
    slotCount: 4,
    gridCols: 2,
    gridRows: 2,
    description:
      'Estação térmica especializada para fundição e têmpera de ligas metálicas (arquitetura própria sem grade 3×3).',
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
    slotCount: 4,
    gridCols: 2,
    gridRows: 2,
    description:
      'Estação de extração e infusão arcana com recipientes graduados.',
    defaultToolLabel: 'Almofariz e Cadinho',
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
    name: 'Mesa de Carpintaria',
    shortName: 'Carpintaria',
    layoutKind: 'sawhorse',
    slotCount: 6,
    gridCols: 3,
    gridRows: 2,
    description:
      'Estação dedicada ao corte e entalhe estrutural de madeira.',
    defaultToolLabel: 'Serrote e Plaina',
    recipeBookTitle: 'Livro de Receitas — Carpintaria',
    bookTheme: {
      coverColorHex: 0x4d331d,
      spineColorHex: 0x332011,
      accentColorHex: 0xd4a373,
      ribbonColorHex: 0x65a30d,
      emblemKind: 'saw',
      subtitle: 'Manual de Encaixes & Vigas',
    },
  },
  tailoring_loom: {
    type: 'tailoring_loom',
    name: 'Tear de Alfaiataria',
    shortName: 'Tear',
    layoutKind: 'loom_frame',
    slotCount: 6,
    gridCols: 3,
    gridRows: 2,
    description:
      'Estação têxtil com bastidor para costura de couros, tecidos e vestimentas.',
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
    slotCount: 6,
    gridCols: 3,
    gridRows: 2,
    description:
      'Prancheta técnica dedicada a mecanismos, polias, alavancas e dispositivos de precisão.',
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
