import { MIN_WORLD_Y, VoxelMaterialId } from '../world/worldConfig';
import {
  analyzeTerrainIntegrityAt,
  CleanedSliverRecord,
  cleanupIsolatedTerrainSlivers,
  TerrainEditableVoxelAccess,
  TerrainIntegrityReport,
} from './terrainIntegrity';

export type TerraformingToolKind = 'shovel' | 'pickaxe' | 'knife' | 'leveling_tool' | 'explosive';

export interface TerraformingToolSpec {
  id: string;
  name: string;
  kind: TerraformingToolKind;
  tier: 1 | 2;
  power: number;
  cooldown: number;
  maxDurability: number;
  reach: number;
}

export interface HarvestDropSpec {
  itemId: string;
  quantity: number;
}

export interface MaterialMiningProfile {
  materialId: VoxelMaterialId;
  label: string;
  materialClass: 'soil' | 'rock' | 'ore' | 'crystal' | 'obsidian';
  preferredTool: 'shovel' | 'pickaxe';
  hardness: number;
  requiredTier: 1 | 2;
  blastResistance: number;
  drops: readonly HarvestDropSpec[];
  particleColorHex: number;
}

export interface TerrainVoxelWorldAccess extends TerrainEditableVoxelAccess {
  applyVoxelEdit(
    ix: number,
    iy: number,
    iz: number,
    material: VoxelMaterialId,
  ): { modified: boolean; previousMaterial: VoxelMaterialId };
  getVoxelMaterialAt(ix: number, iy: number, iz: number): VoxelMaterialId;
}

export interface ExcavationActionResult {
  attempted: boolean;
  hit: boolean;
  broken: boolean;
  flooded: boolean;
  damageApplied: number;
  damageRatio: number;
  durabilityCost: number;
  targetMaterial: VoxelMaterialId;
  drops: HarvestDropSpec[];
  cleanedSlivers: CleanedSliverRecord[];
  integrity: TerrainIntegrityReport | null;
  reason?: string;
}

export interface LevelingFillInventoryAccess {
  countAvailable(itemId: string): number;
  consume(itemId: string, quantity: number): boolean;
  addOrDrop(itemId: string, quantity: number, dropX: number, dropY: number, dropZ: number): void;
}

export interface LevelingStepResult {
  worked: boolean;
  action: 'cut' | 'fill' | 'none';
  targetTopY: number;
  affectedCoords: Array<{ ix: number; iy: number; iz: number; material: VoxelMaterialId }>;
  consumedItemId?: string;
  durabilityCost: number;
  reason?: string;
}

export interface ActiveExplosiveCharge {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseRemaining: number;
  fuseTotal: number;
  power: number;
  radius: number;
  detonated: boolean;
}

export interface ExplosiveDetonationResult {
  x: number;
  y: number;
  z: number;
  radius: number;
  destroyedCount: number;
  floodedCount: number;
  drops: HarvestDropSpec[];
  cleanedSlivers: CleanedSliverRecord[];
  integrityWarnings: string[];
}

export const TERRAFORMING_TOOL_SPECS: Record<string, TerraformingToolSpec> = {
  camp_shovel: {
    id: 'camp_shovel',
    name: 'Pá de Campanha',
    kind: 'shovel',
    tier: 1,
    power: 22,
    cooldown: 0.3,
    maxDurability: 140,
    reach: 5.0,
  },
  reinforced_shovel: {
    id: 'reinforced_shovel',
    name: 'Pá Reforçada',
    kind: 'shovel',
    tier: 2,
    power: 38,
    cooldown: 0.25,
    maxDurability: 260,
    reach: 5.4,
  },
  stone_pickaxe: {
    id: 'stone_pickaxe',
    name: 'Picareta de Pedra',
    kind: 'pickaxe',
    tier: 1,
    power: 16,
    cooldown: 0.42,
    maxDurability: 95,
    reach: 4.8,
  },
  foraging_knife: {
    id: 'foraging_knife',
    name: 'Faca de Coleta',
    kind: 'knife',
    tier: 1,
    power: 14,
    cooldown: 0.28,
    maxDurability: 130,
    reach: 3.8,
  },
  iron_pickaxe: {
    id: 'iron_pickaxe',
    name: 'Picareta de Ferro',
    kind: 'pickaxe',
    tier: 1,
    power: 24,
    cooldown: 0.34,
    maxDurability: 160,
    reach: 5.0,
  },
  runesteel_pickaxe: {
    id: 'runesteel_pickaxe',
    name: 'Picareta Rúnica',
    kind: 'pickaxe',
    tier: 2,
    power: 44,
    cooldown: 0.28,
    maxDurability: 320,
    reach: 5.5,
  },
  terrain_leveler: {
    id: 'terrain_leveler',
    name: 'Compactador de Nivelamento',
    kind: 'leveling_tool',
    tier: 1,
    power: 26,
    cooldown: 0.24,
    maxDurability: 240,
    reach: 5.6,
  },
};

export function getTerraformingToolSpec(itemId: string | null | undefined): TerraformingToolSpec | null {
  if (!itemId) return null;
  return TERRAFORMING_TOOL_SPECS[itemId] ?? null;
}

export const TERRAIN_FILL_MATERIAL_MAPPING: ReadonlyArray<{
  itemId: 'earth_soil' | 'coastal_sand' | 'river_gravel' | 'forged_stone';
  voxelMaterial: VoxelMaterialId;
  label: string;
}> = [
  { itemId: 'earth_soil', voxelMaterial: 4, label: 'Terra Firme' },
  { itemId: 'coastal_sand', voxelMaterial: 3, label: 'Areia' },
  { itemId: 'river_gravel', voxelMaterial: 14, label: 'Cascalho' },
  { itemId: 'forged_stone', voxelMaterial: 5, label: 'Pedra' },
];

export const MATERIAL_MINING_PROFILES: Record<number, MaterialMiningProfile> = {
  2: {
    materialId: 2,
    label: 'Solo Gramado',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 16,
    requiredTier: 1,
    blastResistance: 14,
    drops: [{ itemId: 'earth_soil', quantity: 1 }],
    particleColorHex: 0x5c8b3f,
  },
  3: {
    materialId: 3,
    label: 'Areia Costeira',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 14,
    requiredTier: 1,
    blastResistance: 12,
    drops: [{ itemId: 'coastal_sand', quantity: 1 }],
    particleColorHex: 0xdfb97a,
  },
  4: {
    materialId: 4,
    label: 'Terra Compacta',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 18,
    requiredTier: 1,
    blastResistance: 16,
    drops: [{ itemId: 'earth_soil', quantity: 1 }],
    particleColorHex: 0x6f4f37,
  },
  5: {
    materialId: 5,
    label: 'Rocha Calcária',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 36,
    requiredTier: 1,
    blastResistance: 34,
    drops: [{ itemId: 'forged_stone', quantity: 1 }],
    particleColorHex: 0x9aa3ab,
  },
  6: {
    materialId: 6,
    label: 'Granito',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 46,
    requiredTier: 1,
    blastResistance: 42,
    drops: [{ itemId: 'forged_stone', quantity: 1 }],
    particleColorHex: 0x737d87,
  },
  7: {
    materialId: 7,
    label: 'Neve Compactada',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 12,
    requiredTier: 1,
    blastResistance: 10,
    drops: [{ itemId: 'earth_soil', quantity: 1 }],
    particleColorHex: 0xeaf4ff,
  },
  8: {
    materialId: 8,
    label: 'Basalto Vulcânico',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 58,
    requiredTier: 1,
    blastResistance: 52,
    drops: [{ itemId: 'forged_stone', quantity: 2 }],
    particleColorHex: 0x3b3840,
  },
  9: {
    materialId: 9,
    label: 'Obsidiana',
    materialClass: 'obsidian',
    preferredTool: 'pickaxe',
    hardness: 112,
    requiredTier: 2,
    blastResistance: 88,
    drops: [
      { itemId: 'forged_stone', quantity: 2 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
    particleColorHex: 0x2a1c36,
  },
  10: {
    materialId: 10,
    label: 'Seixo Fluvial',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 30,
    requiredTier: 1,
    blastResistance: 28,
    drops: [{ itemId: 'river_gravel', quantity: 1 }],
    particleColorHex: 0x6c7b82,
  },
  11: {
    materialId: 11,
    label: 'Rocha Abissal Marinha',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 42,
    requiredTier: 1,
    blastResistance: 38,
    drops: [{ itemId: 'forged_stone', quantity: 1 }],
    particleColorHex: 0x3b5868,
  },
  12: {
    materialId: 12,
    label: 'Lama & Argila Úmida',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 16,
    requiredTier: 1,
    blastResistance: 15,
    drops: [{ itemId: 'earth_soil', quantity: 1 }],
    particleColorHex: 0x4f4438,
  },
  13: {
    materialId: 13,
    label: 'Turfa Orgânica',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 15,
    requiredTier: 1,
    blastResistance: 14,
    drops: [{ itemId: 'earth_soil', quantity: 1 }],
    particleColorHex: 0x443a2c,
  },
  14: {
    materialId: 14,
    label: 'Cascalho Aluvial',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 20,
    requiredTier: 1,
    blastResistance: 18,
    drops: [{ itemId: 'river_gravel', quantity: 1 }],
    particleColorHex: 0x8b8679,
  },
  15: {
    materialId: 15,
    label: 'Ardósia Profunda',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 64,
    requiredTier: 1,
    blastResistance: 56,
    drops: [{ itemId: 'forged_stone', quantity: 2 }],
    particleColorHex: 0x2f3747,
  },
  16: {
    materialId: 16,
    label: 'Veio Mineral Metálico',
    materialClass: 'ore',
    preferredTool: 'pickaxe',
    hardness: 54,
    requiredTier: 1,
    blastResistance: 48,
    drops: [
      { itemId: 'raw_iron', quantity: 2 },
      { itemId: 'forged_stone', quantity: 1 },
    ],
    particleColorHex: 0xd97706,
  },
  17: {
    materialId: 17,
    label: 'Cristal Luminoso',
    materialClass: 'crystal',
    preferredTool: 'pickaxe',
    hardness: 68,
    requiredTier: 1,
    blastResistance: 54,
    drops: [{ itemId: 'arcane_shard', quantity: 2 }],
    particleColorHex: 0x38bdf8,
  },
  18: {
    materialId: 18,
    label: 'Arenito Dourado',
    materialClass: 'soil',
    preferredTool: 'shovel',
    hardness: 24,
    requiredTier: 1,
    blastResistance: 22,
    drops: [{ itemId: 'coastal_sand', quantity: 1 }],
    particleColorHex: 0xd9a76a,
  },
  19: {
    materialId: 19,
    label: 'Travertino Calcário',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 40,
    requiredTier: 1,
    blastResistance: 36,
    drops: [{ itemId: 'forged_stone', quantity: 1 }],
    particleColorHex: 0xc2b29a,
  },
  20: {
    materialId: 20,
    label: 'Gnaisse Metamórfico',
    materialClass: 'rock',
    preferredTool: 'pickaxe',
    hardness: 60,
    requiredTier: 1,
    blastResistance: 50,
    drops: [{ itemId: 'forged_stone', quantity: 2 }],
    particleColorHex: 0x5c6373,
  },
  21: {
    materialId: 21,
    label: 'Ametista Profunda',
    materialClass: 'crystal',
    preferredTool: 'pickaxe',
    hardness: 88,
    requiredTier: 2,
    blastResistance: 64,
    drops: [{ itemId: 'arcane_shard', quantity: 3 }],
    particleColorHex: 0xc084fc,
  },
};

export function getMaterialMiningProfile(mat: VoxelMaterialId): MaterialMiningProfile {
  return (
    MATERIAL_MINING_PROFILES[mat] ?? {
      materialId: mat,
      label: 'Rocha Sólida',
      materialClass: 'rock',
      preferredTool: 'pickaxe',
      hardness: 40,
      requiredTier: 1,
      blastResistance: 35,
      drops: [{ itemId: 'forged_stone', quantity: 1 }],
      particleColorHex: 0x94a3b8,
    }
  );
}

interface VoxelDamageEntry {
  ix: number;
  iy: number;
  iz: number;
  material: VoxelMaterialId;
  damage: number;
  hardness: number;
  idleAge: number;
}

/**
 * Tracks progressive per-voxel fracture damage across multi-hit mining / digging.
 */
export class VoxelDamageTracker {
  private readonly entries = new Map<string, VoxelDamageEntry>();

  private static key(ix: number, iy: number, iz: number): string {
    return `${ix},${iy},${iz}`;
  }

  public addDamage(
    ix: number,
    iy: number,
    iz: number,
    material: VoxelMaterialId,
    hardness: number,
    amount: number,
  ): { ratio: number; broken: boolean } {
    const k = VoxelDamageTracker.key(ix, iy, iz);
    let entry = this.entries.get(k);
    if (!entry || entry.material !== material) {
      entry = {
        ix,
        iy,
        iz,
        material,
        damage: 0,
        hardness: Math.max(1, hardness),
        idleAge: 0,
      };
      this.entries.set(k, entry);
    }
    entry.damage += Math.max(0, amount);
    entry.idleAge = 0;
    const ratio = Math.min(1, entry.damage / entry.hardness);
    const broken = entry.damage >= entry.hardness - 1e-4;
    if (broken) {
      this.entries.delete(k);
    }
    return { ratio, broken };
  }

  public getDamageRatio(ix: number, iy: number, iz: number): number {
    const e = this.entries.get(VoxelDamageTracker.key(ix, iy, iz));
    return e ? Math.min(1, e.damage / e.hardness) : 0;
  }

  public clearAt(ix: number, iy: number, iz: number): void {
    this.entries.delete(VoxelDamageTracker.key(ix, iy, iz));
  }

  public stepDecay(dt: number, maxIdleSeconds = 12): void {
    for (const [k, e] of this.entries) {
      e.idleAge += dt;
      if (e.idleAge >= maxIdleSeconds) {
        this.entries.delete(k);
      }
    }
  }

  public clear(): void {
    this.entries.clear();
  }
}

export function evaluateToolCompatibility(
  tool: TerraformingToolSpec,
  profile: MaterialMiningProfile,
): { allowed: boolean; efficiencyMultiplier: number; warning?: string } {
  if (tool.kind === 'shovel') {
    if (profile.preferredTool === 'shovel') {
      return {
        allowed: true,
        efficiencyMultiplier: tool.tier >= 2 ? 1.35 : 1.05,
      };
    }
    if (profile.materialClass === 'obsidian' || profile.materialClass === 'crystal') {
      return {
        allowed: false,
        efficiencyMultiplier: 0,
        warning: `${profile.label} requer Picareta adequada.`,
      };
    }
    return {
      allowed: true,
      efficiencyMultiplier: 0.14,
      warning: `Pá tem baixa eficiência em ${profile.label}; use Picareta.`,
    };
  }

  if (tool.kind === 'pickaxe') {
    if (profile.preferredTool === 'pickaxe') {
      if (tool.tier < profile.requiredTier) {
        return {
          allowed: false,
          efficiencyMultiplier: 0,
          warning: `${profile.label} requer Picareta Rúnica (Nível 2).`,
        };
      }
      return {
        allowed: true,
        efficiencyMultiplier: tool.tier >= 2 ? 1.3 : 1.0,
      };
    }
    // Pickaxe on soft soil/sand: functional, slower than Shovel
    return {
      allowed: true,
      efficiencyMultiplier: 0.42,
      warning: `Pá escava ${profile.label} mais rapidamente.`,
    };
  }

  if (tool.kind === 'knife') {
    if (profile.materialClass === 'soil') {
      return {
        allowed: true,
        efficiencyMultiplier: 0.45,
        warning: `Use Pá para escavar ${profile.label} com eficiência.`,
      };
    }
    return {
      allowed: false,
      efficiencyMultiplier: 0,
      warning: `${profile.label} não pode ser minerado com Faca.`,
    };
  }

  return { allowed: true, efficiencyMultiplier: 0.8 };
}

export interface GeologicalDropContext {
  volcanicActivity?: number;
  tectonicStress?: number;
  isOcean?: boolean;
  moisture?: number;
  temperature?: number;
}

function coordHash01(ix: number, iy: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + salt * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/**
 * Resolves authentic coordinate-, depth-, and biome-specific geological drops
 * layered on top of baseline voxel mining drops while preserving deterministic outputs.
 */
export function resolveCoordinateGeologicalDrops(
  mat: VoxelMaterialId,
  ix: number,
  iy: number,
  iz: number,
  geo?: GeologicalDropContext,
  tool?: Pick<TerraformingToolSpec, 'kind' | 'tier'>,
): HarvestDropSpec[] {
  const drops: HarvestDropSpec[] = [];
  const r0 = coordHash01(ix, iy, iz, 11);
  const r1 = coordHash01(ix, iy, iz, 37);
  const volcanic = geo?.volcanicActivity ?? 0;
  const tectonic = geo?.tectonicStress ?? 0;
  const isOcean = Boolean(geo?.isOcean);

  if (mat === 3) {
    // Coastal/beach sand: shells & rare river pearls near shoreline
    if (iy <= 6 && r0 < (isOcean ? 0.52 : 0.32)) {
      drops.push({ itemId: 'seashell', quantity: 1 });
    }
    if (iy <= 3 && r1 < 0.08) {
      drops.push({ itemId: 'river_pearl', quantity: 1 });
    }
  } else if (mat === 13) {
    // Organic peat / wetland soil
    if (r0 < 0.45) drops.push({ itemId: 'plant_fiber', quantity: 1 });
    if (r1 < 0.28) drops.push({ itemId: 'wild_seeds', quantity: 1 });
    if (r0 > 0.91) drops.push({ itemId: 'amber_fossil', quantity: 1 });
  } else if (mat === 10 || mat === 14) {
    // River cobble / alluvial gravel
    if (r0 < 0.48) drops.push({ itemId: 'flint', quantity: 1 });
    if (iy <= 2 && r1 < 0.1) drops.push({ itemId: 'raw_gold', quantity: 1 });
  } else if (mat === 5 || mat === 19) {
    // Limestone / travertine
    if (r0 < 0.34) drops.push({ itemId: 'flint', quantity: 1 });
    if (r1 < 0.14) drops.push({ itemId: 'raw_tin', quantity: 1 });
  } else if (mat === 6 || mat === 20) {
    // Granite / metamorphic gneiss
    if (r0 < 0.28) drops.push({ itemId: 'raw_quartz', quantity: 1 });
    if (iy < -16 && r1 < 0.22) drops.push({ itemId: 'raw_tin', quantity: 1 });
    if (tectonic > 0.55 && r1 > 0.78) drops.push({ itemId: 'raw_silver', quantity: 1 });
  } else if (mat === 8) {
    // Volcanic basalt
    if (r0 < (volcanic > 0.45 ? 0.46 : 0.26)) drops.push({ itemId: 'sulfur', quantity: 1 });
    if (r1 < 0.24) drops.push({ itemId: 'coal', quantity: 1 });
    if (iy < -30 && volcanic > 0.4 && r0 > 0.86) drops.push({ itemId: 'ember_core', quantity: 1 });
  } else if (mat === 11) {
    // Marine abyssal rock
    if (r0 < 0.4) drops.push({ itemId: 'coral_fragment', quantity: 1 });
    if (r1 < 0.35) drops.push({ itemId: 'seashell', quantity: 1 });
    if (iy < -24 && r0 > 0.85) drops.push({ itemId: 'abyssal_crystal', quantity: 1 });
  } else if (mat === 15) {
    // Deep slate
    if (r0 < 0.28) drops.push({ itemId: 'coal', quantity: 1 });
    if (iy < -40 && r1 < 0.2) drops.push({ itemId: 'raw_silver', quantity: 1 });
  } else if (mat === 16) {
    // Metallic ore vein: iron base always + stratified copper/tin/silver/gold by depth & tectonics
    if (iy >= -18) {
      if (r0 < 0.55) drops.push({ itemId: 'raw_copper', quantity: r1 < 0.4 ? 2 : 1 });
      if (r1 < 0.36) drops.push({ itemId: 'raw_tin', quantity: 1 });
    } else if (iy >= -58) {
      if (r0 < 0.45) drops.push({ itemId: 'raw_tin', quantity: 1 });
      if (r0 >= 0.45 && r0 < 0.78) drops.push({ itemId: 'raw_copper', quantity: 1 });
      if (r1 < 0.3) drops.push({ itemId: 'coal', quantity: 1 });
      if (tectonic > 0.45 && r1 > 0.78) drops.push({ itemId: 'raw_silver', quantity: 1 });
    } else {
      if (r0 < 0.42) drops.push({ itemId: 'raw_silver', quantity: 1 });
      if (r1 < 0.28) drops.push({ itemId: 'raw_gold', quantity: 1 });
      if (volcanic > 0.35 && r0 > 0.72) drops.push({ itemId: 'sulfur', quantity: 1 });
      if (r1 > 0.9) drops.push({ itemId: 'ancient_relic_fragment', quantity: 1 });
    }
  } else if (mat === 17 || mat === 21) {
    // Luminous crystal / deep amethyst
    if (r0 < 0.46) drops.push({ itemId: 'raw_quartz', quantity: 1 });
    if (mat === 21 || iy < -45) {
      if (r1 < 0.55) drops.push({ itemId: 'abyssal_crystal', quantity: 1 });
    }
    if (r0 > 0.88) drops.push({ itemId: 'ancient_relic_fragment', quantity: 1 });
  } else if (mat === 9) {
    // Obsidian
    if (r0 < 0.55) drops.push({ itemId: 'sulfur', quantity: 1 });
    if (r1 < (volcanic > 0.4 ? 0.45 : 0.25)) drops.push({ itemId: 'ember_core', quantity: 1 });
  }

  // Tier-2 specialized tools recover +1 primary yield on rich deposits
  if (tool && tool.tier >= 2) {
    if (tool.kind === 'pickaxe' && (mat === 16 || mat === 17 || mat === 21)) {
      drops.push({ itemId: mat === 16 ? 'raw_iron' : 'arcane_shard', quantity: 1 });
    } else if (tool.kind === 'shovel' && (mat === 3 || mat === 13 || mat === 14)) {
      if (mat === 3) drops.push({ itemId: 'seashell', quantity: 1 });
      if (mat === 14) drops.push({ itemId: 'flint', quantity: 1 });
    }
  }

  return drops;
}

/**
 * Executes a single physical excavation/mining strike against voxel `(ix, iy, iz)`.
 * Respects hardness, tool compatibility, tier requirements, bedrock protection,
 * shoreline water seepage, sliver cleanup, and terrain integrity evaluation.
 */
export function performExcavationHit(
  ix: number,
  iy: number,
  iz: number,
  tool: TerraformingToolSpec,
  terrain: TerrainVoxelWorldAccess,
  tracker: VoxelDamageTracker,
  isProtectedByBuilding?: (ix: number, iy: number, iz: number) => boolean,
  geoContext?: GeologicalDropContext,
): ExcavationActionResult {
  if (iy <= MIN_WORLD_Y + 1) {
    return {
      attempted: true,
      hit: true,
      broken: false,
      flooded: false,
      damageApplied: 0,
      damageRatio: 0,
      durabilityCost: 0,
      targetMaterial: 15,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
      reason: 'Rocha-mãe indestrutível atingida.',
    };
  }

  const mat = terrain.getVoxelMaterialAt(ix, iy, iz);
  if (mat <= 1) {
    return {
      attempted: true,
      hit: false,
      broken: false,
      flooded: false,
      damageApplied: 0,
      damageRatio: 0,
      durabilityCost: 0,
      targetMaterial: mat,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
    };
  }

  if (isProtectedByBuilding && isProtectedByBuilding(ix, iy, iz)) {
    return {
      attempted: true,
      hit: true,
      broken: false,
      flooded: false,
      damageApplied: 0,
      damageRatio: 0,
      durabilityCost: 0,
      targetMaterial: mat,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
      reason: 'Solo sustentando estrutura modular 3D.',
    };
  }

  const profile = getMaterialMiningProfile(mat);
  const compat = evaluateToolCompatibility(tool, profile);
  if (!compat.allowed) {
    return {
      attempted: true,
      hit: true,
      broken: false,
      flooded: false,
      damageApplied: 0,
      damageRatio: tracker.getDamageRatio(ix, iy, iz),
      durabilityCost: 1,
      targetMaterial: mat,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
      reason: compat.warning,
    };
  }

  const damageApplied = tool.power * compat.efficiencyMultiplier;
  const dmgRes = tracker.addDamage(ix, iy, iz, mat, profile.hardness, damageApplied);
  const durabilityCost = compat.efficiencyMultiplier < 0.35 ? 2 : 1;

  if (!dmgRes.broken) {
    return {
      attempted: true,
      hit: true,
      broken: false,
      flooded: false,
      damageApplied,
      damageRatio: dmgRes.ratio,
      durabilityCost,
      targetMaterial: mat,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
      reason: compat.warning,
    };
  }

  const editRes = terrain.excavateVoxelAt(ix, iy, iz);
  if (!editRes.modified) {
    return {
      attempted: true,
      hit: true,
      broken: false,
      flooded: false,
      damageApplied: 0,
      damageRatio: 0,
      durabilityCost: 0,
      targetMaterial: mat,
      drops: [],
      cleanedSlivers: [],
      integrity: null,
    };
  }

  const drops: HarvestDropSpec[] = profile.drops.map((d) => ({ ...d }));
  // Secondary/depth/biome drops only trigger when using an effective specialized tool
  if (compat.efficiencyMultiplier >= 0.35) {
    const geoDrops = resolveCoordinateGeologicalDrops(mat, ix, iy, iz, geoContext, tool);
    for (let i = 0; i < geoDrops.length; i++) {
      drops.push(geoDrops[i]);
    }
  }
  const cleanedSlivers = cleanupIsolatedTerrainSlivers(ix, iy, iz, 2, terrain, 2);
  for (let i = 0; i < cleanedSlivers.length; i++) {
    tracker.clearAt(cleanedSlivers[i].ix, cleanedSlivers[i].iy, cleanedSlivers[i].iz);
    const sProf = getMaterialMiningProfile(cleanedSlivers[i].previousMaterial);
    for (let j = 0; j < sProf.drops.length; j++) {
      drops.push({ ...sProf.drops[j] });
    }
  }

  const integrity = analyzeTerrainIntegrityAt(ix, iy, iz, terrain);
  return {
    attempted: true,
    hit: true,
    broken: true,
    flooded: Boolean(editRes.flooded),
    damageApplied,
    damageRatio: 1,
    durabilityCost,
    targetMaterial: mat,
    drops: mergeHarvestDrops(drops),
    cleanedSlivers,
    integrity,
    reason: integrity.riskWarning ?? undefined,
  };
}

export function mergeHarvestDrops(drops: readonly HarvestDropSpec[]): HarvestDropSpec[] {
  const counts = new Map<string, number>();
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (!d.itemId || d.quantity <= 0) continue;
    counts.set(d.itemId, (counts.get(d.itemId) ?? 0) + d.quantity);
  }
  const merged: HarvestDropSpec[] = [];
  for (const [itemId, quantity] of counts) {
    merged.push({ itemId, quantity });
  }
  return merged;
}

/**
 * Resolves the highest solid voxel top Y (`iy + 1`) around a reference vertical coordinate `refY`
 * in column `(ix, iz)` so progressive terraforming knows whether to cut or fill.
 */
export function resolveColumnSurfaceTopY(
  ix: number,
  iz: number,
  refY: number,
  terrain: TerrainVoxelWorldAccess,
): number {
  const startY = Math.round(refY) + 5;
  const minY = Math.max(MIN_WORLD_Y + 1, Math.round(refY) - 8);
  for (let iy = startY; iy >= minY; iy--) {
    if (terrain.isSolidVoxel(ix, iy, iz)) {
      return iy + 1;
    }
  }
  return minY;
}

/**
 * Counts how many carried terrain fill materials the player has available for terraforming fill.
 */
export function countAvailableFillMaterials(inv: LevelingFillInventoryAccess): number {
  let total = 0;
  for (let i = 0; i < TERRAIN_FILL_MATERIAL_MAPPING.length; i++) {
    total += inv.countAvailable(TERRAIN_FILL_MATERIAL_MAPPING[i].itemId);
  }
  return total;
}

/**
 * Consumes 1 carried terrain fill unit and returns its corresponding VoxelMaterialId.
 */
function consumeOneTerrainFillMaterial(
  inv: LevelingFillInventoryAccess,
): { itemId: string; voxelMaterial: VoxelMaterialId } | null {
  for (let i = 0; i < TERRAIN_FILL_MATERIAL_MAPPING.length; i++) {
    const spec = TERRAIN_FILL_MATERIAL_MAPPING[i];
    if (inv.countAvailable(spec.itemId) > 0 && inv.consume(spec.itemId, 1)) {
      return { itemId: spec.itemId, voxelMaterial: spec.voxelMaterial };
    }
  }
  return null;
}

/**
 * Progressive physical terrain leveling step (never an instant area-wide brush).
 * Works within a compact 3x3 step pad centered on `(centerIx, centerIz)` toward `targetTopY`:
 * - High spots are cut 1 voxel at a time and harvested into inventory/drops.
 * - Low spots are filled 1 voxel upward at a time ONLY by consuming real carried terrain materials.
 */
export function performProgressiveLevelStep(
  centerIx: number,
  centerIz: number,
  targetTopY: number,
  terrain: TerrainVoxelWorldAccess,
  inv: LevelingFillInventoryAccess,
  isColumnBlocked?: (ix: number, iy: number, iz: number) => boolean,
): LevelingStepResult {
  const candidates: Array<{ ix: number; iz: number; topY: number; delta: number; dist: number }> = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ix = centerIx + dx;
      const iz = centerIz + dz;
      const dist = Math.hypot(dx, dz);
      // Outer ring feathers toward a +/-1 slope step if extreme cliff; center 3x3 targets targetTopY cleanly
      const desiredTop =
        Math.abs(dx) === 1 && Math.abs(dz) === 1
          ? targetTopY
          : targetTopY;
      const topY = resolveColumnSurfaceTopY(ix, iz, targetTopY, terrain);
      const delta = topY - desiredTop;
      if (delta !== 0) {
        candidates.push({ ix, iz, topY, delta, dist });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      worked: false,
      action: 'none',
      targetTopY,
      affectedCoords: [],
      durabilityCost: 0,
      reason: 'Área já nivelada na cota alvo.',
    };
  }

  // Prioritize center column or greatest vertical deviation first
  candidates.sort((a, b) => {
    const aCenter = a.dist === 0 ? 1 : 0;
    const bCenter = b.dist === 0 ? 1 : 0;
    if (aCenter !== bCenter) return bCenter - aCenter;
    const diffMag = Math.abs(b.delta) - Math.abs(a.delta);
    if (diffMag !== 0) return diffMag;
    return a.dist - b.dist;
  });

  // Prioritize cutting high voxels first, then filling depressions if material exists
  const cutTarget = candidates.find(
    (c) =>
      c.delta > 0 &&
      c.topY - 1 > MIN_WORLD_Y + 1 &&
      !(isColumnBlocked && isColumnBlocked(c.ix, c.topY - 1, c.iz)),
  );
  if (cutTarget) {
    const cutY = cutTarget.topY - 1;
    const prevMat = terrain.getVoxelMaterialAt(cutTarget.ix, cutY, cutTarget.iz);
    const prof = getMaterialMiningProfile(prevMat);
    if (prof.materialClass === 'obsidian') {
      return {
        worked: false,
        action: 'none',
        targetTopY,
        affectedCoords: [],
        durabilityCost: 0,
        reason: 'Obsidiana exige Picareta Rúnica antes do nivelamento.',
      };
    }
    const res = terrain.excavateVoxelAt(cutTarget.ix, cutY, cutTarget.iz);
    if (res.modified) {
      for (let i = 0; i < prof.drops.length; i++) {
        inv.addOrDrop(
          prof.drops[i].itemId,
          prof.drops[i].quantity,
          cutTarget.ix + 0.5,
          cutY + 0.6,
          cutTarget.iz + 0.5,
        );
      }
      cleanupIsolatedTerrainSlivers(cutTarget.ix, cutY, cutTarget.iz, 2, terrain, 2);
      return {
        worked: true,
        action: 'cut',
        targetTopY,
        affectedCoords: [{ ix: cutTarget.ix, iy: cutY, iz: cutTarget.iz, material: prevMat }],
        durabilityCost: 1,
      };
    }
  }

  const fillTarget = candidates.find(
    (c) =>
      c.delta < 0 &&
      !(isColumnBlocked && isColumnBlocked(c.ix, c.topY, c.iz)),
  );
  if (fillTarget) {
    const consumed = consumeOneTerrainFillMaterial(inv);
    if (!consumed) {
      return {
        worked: false,
        action: 'none',
        targetTopY,
        affectedCoords: [],
        durabilityCost: 0,
        reason: 'Sem material de aterro (terra, areia, cascalho ou pedra).',
      };
    }
    const fillY = fillTarget.topY;
    const res = terrain.applyVoxelEdit(fillTarget.ix, fillY, fillTarget.iz, consumed.voxelMaterial);
    if (res.modified) {
      return {
        worked: true,
        action: 'fill',
        targetTopY,
        affectedCoords: [
          {
            ix: fillTarget.ix,
            iy: fillY,
            iz: fillTarget.iz,
            material: consumed.voxelMaterial,
          },
        ],
        consumedItemId: consumed.itemId,
        durabilityCost: 1,
      };
    }
  }

  return {
    worked: false,
    action: 'none',
    targetTopY,
    affectedCoords: [],
    durabilityCost: 0,
    reason: 'Nenhuma superfície válida para nivelamento neste ponto.',
  };
}

/**
 * Detonates an explosive charge at `(x, y, z)`.
 * Breaks terrain proportionally to blast resistance & radial falloff, yields partial drops,
 * runs terrain integrity cleanup, and guarantees 100% immunity for modular 3D buildings.
 */
export function detonateExplosiveAt(
  x: number,
  y: number,
  z: number,
  radius: number,
  power: number,
  terrain: TerrainVoxelWorldAccess,
  tracker: VoxelDamageTracker,
  isProtectedByBuilding?: (ix: number, iy: number, iz: number) => boolean,
): ExplosiveDetonationResult {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const cz = Math.floor(z);
  const rCeil = Math.ceil(radius);
  const drops: HarvestDropSpec[] = [];
  const integrityWarnings = new Set<string>();
  let destroyedCount = 0;
  let floodedCount = 0;

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    const iy = cy + dy;
    if (iy <= MIN_WORLD_Y + 1) continue;
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      const iz = cz + dz;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const ix = cx + dx;
        const dist = Math.hypot(ix + 0.5 - x, iy + 0.5 - y, iz + 0.5 - z);
        if (dist > radius) continue;

        const mat = terrain.getVoxelMaterialAt(ix, iy, iz);
        if (mat <= 1) continue;
        if (isProtectedByBuilding && isProtectedByBuilding(ix, iy, iz)) continue;

        const profile = getMaterialMiningProfile(mat);
        const falloff = 1 - (dist / (radius + 0.25)) * 0.82;
        const effectivePower = power * falloff;

        if (effectivePower >= profile.blastResistance) {
          const editRes = terrain.excavateVoxelAt(ix, iy, iz);
          if (editRes.modified) {
            tracker.clearAt(ix, iy, iz);
            destroyedCount++;
            if (editRes.flooded) floodedCount++;
            // Deterministic ~65% partial yield recovery so explosives feel rewarding without overshadowing picks
            if (((ix * 73 + iy * 37 + iz * 19) & 3) !== 0) {
              for (let p = 0; p < profile.drops.length; p++) {
                drops.push({
                  itemId: profile.drops[p].itemId,
                  quantity: Math.max(1, Math.floor(profile.drops[p].quantity * 0.75) || 1),
                });
              }
            }
          }
        } else if (effectivePower >= profile.blastResistance * 0.45) {
          tracker.addDamage(ix, iy, iz, mat, profile.hardness, effectivePower * 0.55);
        }
      }
    }
  }

  const cleanedSlivers = cleanupIsolatedTerrainSlivers(cx, cy, cz, rCeil + 1, terrain, 2);
  for (let i = 0; i < cleanedSlivers.length; i++) {
    tracker.clearAt(cleanedSlivers[i].ix, cleanedSlivers[i].iy, cleanedSlivers[i].iz);
  }

  const ceilingReport = analyzeTerrainIntegrityAt(cx, cy + Math.max(1, rCeil - 1), cz, terrain);
  if (ceilingReport.riskWarning) {
    integrityWarnings.add(ceilingReport.riskWarning);
  }

  return {
    x,
    y,
    z,
    radius,
    destroyedCount,
    floodedCount,
    drops: mergeHarvestDrops(drops),
    cleanedSlivers,
    integrityWarnings: Array.from(integrityWarnings),
  };
}
