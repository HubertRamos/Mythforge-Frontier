import { EquipmentKind } from '../core/types';
import { EcosystemSample, EcosystemType } from '../world/ecosystemGenerator';
import { hash2i } from '../world/prng';
import { SEA_LEVEL } from '../world/worldConfig';
import { VegetationSpeciesId } from '../world/vegetationCatalog';
import { VegetationInstanceRecord } from '../world/vegetationPlacement';
import { HarvestDropSpec, mergeHarvestDrops, TerraformingToolSpec } from './terraformingSystem';
import { getTreeAxeSpec, getTreeFellingMaxHealth } from './treeFellingSystem';

export type MineralOutcropKind =
  | 'stone_boulder'
  | 'coal_deposit'
  | 'iron_vein'
  | 'crystal_outcrop'
  | 'copper_vein'
  | 'tin_vein'
  | 'flint_nodule'
  | 'sulfur_vent'
  | 'silver_vein'
  | 'gold_vein'
  | 'quartz_cluster'
  | 'shell_cluster'
  | 'relic_monolith';

export interface MineralOutcropNode {
  id: string;
  kind: MineralOutcropKind;
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  yaw: number;
  maxHealth: number;
  requiredTier: 1 | 2;
  allowBareHand?: boolean;
  particleColorHex: number;
  drops: readonly HarvestDropSpec[];
}

export interface HarvestNodeHitResult {
  attempted: boolean;
  effective: boolean;
  broken: boolean;
  damageApplied: number;
  damageRatio: number;
  durabilityCost: number;
  drops: readonly HarvestDropSpec[];
  label: string;
  particleColorHex: number;
  reason?: string;
}

export interface TreeHarvestHitResult {
  attempted: boolean;
  effective: boolean;
  felled: boolean;
  damageApplied: number;
  damageRatio: number;
  durabilityCost: number;
  drops: readonly HarvestDropSpec[];
  reason?: string;
}

export interface FloraForageProfile {
  label: string;
  preferredTool: 'knife' | 'axe' | 'any';
  particleColorHex: number;
  drops: readonly HarvestDropSpec[];
  knifeBonusItemId?: string;
  axeBonusItemId?: string;
}

export interface FloraForageResult {
  foraged: boolean;
  label: string;
  particleColorHex: number;
  durabilityCost: number;
  drops: readonly HarvestDropSpec[];
  bonusApplied: boolean;
}

export const FORAGEABLE_FLORA_PROFILES: Partial<Record<VegetationSpeciesId, FloraForageProfile>> = {
  fallen_log: {
    label: 'Tronco Caído',
    preferredTool: 'axe',
    particleColorHex: 0x8f5b34,
    drops: [
      { itemId: 'wood_twigs', quantity: 2 },
      { itemId: 'tree_bark', quantity: 2 },
      { itemId: 'wild_mushroom', quantity: 1 },
    ],
    axeBonusItemId: 'wood_timber',
    knifeBonusItemId: 'tree_resin',
  },
  exposed_roots: {
    label: 'Raízes Expostas',
    preferredTool: 'axe',
    particleColorHex: 0x7c5334,
    drops: [
      { itemId: 'wood_twigs', quantity: 2 },
      { itemId: 'plant_fiber', quantity: 2 },
      { itemId: 'tree_resin', quantity: 1 },
    ],
    axeBonusItemId: 'wood_timber',
    knifeBonusItemId: 'medicinal_herb',
  },
  shrub_berry: {
    label: 'Arbusto de Frutas Silvestres',
    preferredTool: 'knife',
    particleColorHex: 0xc026d3,
    drops: [
      { itemId: 'wild_berries', quantity: 2 },
      { itemId: 'wood_twigs', quantity: 1 },
      { itemId: 'wild_seeds', quantity: 1 },
    ],
    knifeBonusItemId: 'wild_berries',
  },
  wildflower_cluster: {
    label: 'Moita de Flores & Ervas',
    preferredTool: 'knife',
    particleColorHex: 0x34d399,
    drops: [
      { itemId: 'medicinal_herb', quantity: 2 },
      { itemId: 'wild_seeds', quantity: 1 },
    ],
    knifeBonusItemId: 'medicinal_herb',
  },
  fern_broad: {
    label: 'Samambaia Larga',
    preferredTool: 'knife',
    particleColorHex: 0x4d7c0f,
    drops: [
      { itemId: 'plant_fiber', quantity: 2 },
      { itemId: 'medicinal_herb', quantity: 1 },
    ],
    knifeBonusItemId: 'plant_fiber',
  },
  grass_lush: {
    label: 'Capim Verdejante',
    preferredTool: 'knife',
    particleColorHex: 0x65a30d,
    drops: [
      { itemId: 'plant_fiber', quantity: 2 },
      { itemId: 'wild_seeds', quantity: 1 },
    ],
    knifeBonusItemId: 'plant_fiber',
  },
  grass_dry: {
    label: 'Palha Seca de Estepes',
    preferredTool: 'knife',
    particleColorHex: 0xd97706,
    drops: [
      { itemId: 'dry_thatch', quantity: 2 },
      { itemId: 'wild_seeds', quantity: 1 },
    ],
    knifeBonusItemId: 'dry_thatch',
  },
  wetland_reeds: {
    label: 'Juncos do Alagado',
    preferredTool: 'knife',
    particleColorHex: 0x84cc16,
    drops: [
      { itemId: 'dry_thatch', quantity: 2 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
    knifeBonusItemId: 'plant_fiber',
  },
  desert_cactus: {
    label: 'Cacto do Deserto',
    preferredTool: 'knife',
    particleColorHex: 0x16a34a,
    drops: [
      { itemId: 'plant_fiber', quantity: 1 },
      { itemId: 'wild_berries', quantity: 1 },
    ],
    knifeBonusItemId: 'medicinal_herb',
  },
  kelp_giant: {
    label: 'Alga Kelp Gigante',
    preferredTool: 'knife',
    particleColorHex: 0x15803d,
    drops: [{ itemId: 'sea_kelp', quantity: 3 }],
    knifeBonusItemId: 'sea_kelp',
  },
  seagrass_meadow: {
    label: 'Erva Marinha',
    preferredTool: 'knife',
    particleColorHex: 0x059669,
    drops: [
      { itemId: 'sea_kelp', quantity: 2 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
    knifeBonusItemId: 'sea_kelp',
  },
  freshwater_macrophyte: {
    label: 'Vegetação Fluvial Submersa',
    preferredTool: 'knife',
    particleColorHex: 0x10b981,
    drops: [
      { itemId: 'sea_kelp', quantity: 1 },
      { itemId: 'medicinal_herb', quantity: 1 },
    ],
    knifeBonusItemId: 'medicinal_herb',
  },
  reef_algae: {
    label: 'Algas de Recife',
    preferredTool: 'knife',
    particleColorHex: 0xf43f5e,
    drops: [
      { itemId: 'sea_kelp', quantity: 1 },
      { itemId: 'coral_fragment', quantity: 1 },
    ],
    knifeBonusItemId: 'coral_fragment',
  },
  water_lily: {
    label: 'Vitória-Régia',
    preferredTool: 'knife',
    particleColorHex: 0x22c55e,
    drops: [
      { itemId: 'aquatic_lotus', quantity: 1 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
    knifeBonusItemId: 'aquatic_lotus',
  },
  lotus_blossom: {
    label: 'Flor de Lótus Aquática',
    preferredTool: 'knife',
    particleColorHex: 0xf472b6,
    drops: [
      { itemId: 'aquatic_lotus', quantity: 2 },
      { itemId: 'medicinal_herb', quantity: 1 },
    ],
    knifeBonusItemId: 'aquatic_lotus',
  },
  duckweed_mat: {
    label: 'Tapete de Lentilhas-d’Água',
    preferredTool: 'any',
    particleColorHex: 0x84cc16,
    drops: [
      { itemId: 'sea_kelp', quantity: 1 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
    knifeBonusItemId: 'medicinal_herb',
  },
  cattail_reed_cluster: {
    label: 'Taboa Ribeirinha',
    preferredTool: 'knife',
    particleColorHex: 0xa16207,
    drops: [
      { itemId: 'dry_thatch', quantity: 2 },
      { itemId: 'plant_fiber', quantity: 1 },
    ],
    knifeBonusItemId: 'dry_thatch',
  },
  marsh_sedge: {
    label: 'Junça do Brejo',
    preferredTool: 'knife',
    particleColorHex: 0x65a30d,
    drops: [
      { itemId: 'plant_fiber', quantity: 2 },
      { itemId: 'dry_thatch', quantity: 1 },
    ],
    knifeBonusItemId: 'plant_fiber',
  },
  mangrove_root: {
    label: 'Raiz de Manguezal',
    preferredTool: 'axe',
    particleColorHex: 0x78350f,
    drops: [
      { itemId: 'wood_twigs', quantity: 2 },
      { itemId: 'vine_rope', quantity: 1 },
      { itemId: 'tree_bark', quantity: 1 },
    ],
    axeBonusItemId: 'wood_timber',
    knifeBonusItemId: 'vine_rope',
  },
};

export function isForageableFloraSpecies(speciesId: VegetationSpeciesId): boolean {
  return Boolean(FORAGEABLE_FLORA_PROFILES[speciesId]);
}

export function evaluateFloraForageAttempt(
  speciesId: VegetationSpeciesId,
  toolKind: EquipmentKind | null | undefined,
  rec?: Pick<VegetationInstanceRecord, 'x' | 'z'>,
): FloraForageResult {
  const profile = FORAGEABLE_FLORA_PROFILES[speciesId];
  if (!profile) {
    return {
      foraged: false,
      label: 'Vegetação',
      particleColorHex: 0x65a30d,
      durabilityCost: 0,
      drops: [],
      bonusApplied: false,
    };
  }

  const drops: HarvestDropSpec[] = profile.drops.map((d) => ({ ...d }));
  let bonusApplied = false;
  let durabilityCost = 0;

  if (toolKind === 'knife') {
    durabilityCost = 1;
    if (profile.knifeBonusItemId) {
      drops.push({ itemId: profile.knifeBonusItemId, quantity: 1 });
      bonusApplied = true;
    }
  } else if (toolKind === 'axe' && profile.axeBonusItemId) {
    durabilityCost = 1;
    drops.push({ itemId: profile.axeBonusItemId, quantity: 1 });
    bonusApplied = true;
  }

  // Deterministic rare truffle/mushroom/seed bonus on forest floors
  if (rec && (speciesId === 'fallen_log' || speciesId === 'fern_broad')) {
    const roll = hash2i(Math.round(rec.x * 10), Math.round(rec.z * 10), 6173);
    if (roll > 0.72) {
      drops.push({ itemId: 'wild_mushroom', quantity: 1 });
    }
  }

  return {
    foraged: true,
    label: profile.label,
    particleColorHex: profile.particleColorHex,
    durabilityCost,
    drops: mergeHarvestDrops(drops),
    bonusApplied,
  };
}

export function isHarvestableRockPropSpecies(speciesId: string): boolean {
  return speciesId === 'boulder_mossy' || speciesId === 'rock_cluster';
}

export function getRockPropHarvestProfile(rec: VegetationInstanceRecord): {
  label: string;
  maxHealth: number;
  requiredTier: 1 | 2;
  particleColorHex: number;
  drops: HarvestDropSpec[];
} {
  const isCluster = rec.speciesId === 'rock_cluster';
  const hashRoll = hash2i(Math.round(rec.x * 10), Math.round(rec.z * 10), 4219);
  if (isCluster) {
    const secondary =
      hashRoll > 0.68
        ? { itemId: 'raw_copper', quantity: 2 }
        : hashRoll > 0.36
          ? { itemId: 'raw_iron', quantity: 2 }
          : { itemId: 'flint', quantity: 2 };
    return {
      label:
        hashRoll > 0.68
          ? 'Afloramento Rochoso com Cobre'
          : hashRoll > 0.36
            ? 'Afloramento Rochoso com Ferro'
            : 'Afloramento de Sílex & Rocha',
      maxHealth: Math.round(62 * rec.scale),
      requiredTier: 1,
      particleColorHex: hashRoll > 0.68 ? 0xb45309 : 0xd97706,
      drops: [{ itemId: 'forged_stone', quantity: 2 }, secondary],
    };
  }
  return {
    label:
      hashRoll > 0.62
        ? 'Rocha com Veio de Carvão'
        : hashRoll > 0.32
          ? 'Matacão com Nódulo de Sílex'
          : 'Matacão de Granito',
    maxHealth: Math.round(48 * rec.scale),
    requiredTier: 1,
    particleColorHex: hashRoll > 0.62 ? 0x334155 : 0x8b95a5,
    drops:
      hashRoll > 0.62
        ? [
            { itemId: 'forged_stone', quantity: 2 },
            { itemId: 'coal', quantity: 1 },
          ]
        : hashRoll > 0.32
          ? [
              { itemId: 'forged_stone', quantity: 2 },
              { itemId: 'flint', quantity: 1 },
            ]
          : [{ itemId: 'forged_stone', quantity: 2 }],
  };
}

/**
 * Tracks accumulated damage on harvestable world rock/mineral outcrops and boulders
 * with progressive decay when untouched.
 */
export class ResourceNodeDamageTracker {
  private readonly nodes = new Map<
    string,
    { damage: number; maxHealth: number; idleTimer: number }
  >();

  public applyHit(
    nodeId: string,
    maxHealth: number,
    damage: number,
  ): { broken: boolean; damageApplied: number; damageRatio: number } {
    const safeMax = Math.max(1, maxHealth);
    const safeDmg = Math.max(0, damage);
    const existing = this.nodes.get(nodeId) ?? {
      damage: 0,
      maxHealth: safeMax,
      idleTimer: 0,
    };
    existing.maxHealth = safeMax;
    existing.damage = Math.min(safeMax, existing.damage + safeDmg);
    existing.idleTimer = 0;

    if (existing.damage >= safeMax) {
      this.nodes.delete(nodeId);
      return { broken: true, damageApplied: safeDmg, damageRatio: 1 };
    }
    this.nodes.set(nodeId, existing);
    return {
      broken: false,
      damageApplied: safeDmg,
      damageRatio: existing.damage / safeMax,
    };
  }

  public getDamageRatio(nodeId: string): number {
    const entry = this.nodes.get(nodeId);
    if (!entry || entry.maxHealth <= 0) return 0;
    return Math.min(1, entry.damage / entry.maxHealth);
  }

  public stepDecay(dt: number): void {
    if (dt <= 0 || this.nodes.size === 0) return;
    for (const [id, entry] of this.nodes.entries()) {
      entry.idleTimer += dt;
      if (entry.idleTimer >= 18) {
        entry.damage = Math.max(0, entry.damage - entry.maxHealth * 0.15 * dt);
        if (entry.damage <= 0.01) {
          this.nodes.delete(id);
        }
      }
    }
  }

  public clear(): void {
    this.nodes.clear();
  }
}

/**
 * Evaluates tool appropriateness when striking a tree.
 * Supports flint_hatchet (tier 1) and woodcutter_axe (tier 2) with authentic species secondary drops.
 */
export function evaluateTreeHarvestAttempt(
  toolKind: EquipmentKind | null | undefined,
  rec: VegetationInstanceRecord,
  applyDamage: (id: string, maxHealth: number, dmg: number) => {
    broken: boolean;
    damageRatio: number;
  },
  axeItemId?: string | null,
): TreeHarvestHitResult {
  if (toolKind !== 'axe') {
    return {
      attempted: true,
      effective: false,
      felled: false,
      damageApplied: 0,
      damageRatio: 0,
      durabilityCost: 0,
      drops: [],
      reason: 'Use um Machado ou Machadinha para derrubar árvores.',
    };
  }

  const axeSpec = getTreeAxeSpec(axeItemId);
  const maxHealth = getTreeFellingMaxHealth(rec);
  const res = applyDamage(rec.id, maxHealth, axeSpec.power);

  if (!res.broken) {
    return {
      attempted: true,
      effective: true,
      felled: false,
      damageApplied: axeSpec.power,
      damageRatio: res.damageRatio,
      durabilityCost: 1,
      drops: [],
    };
  }

  const tierBonus = axeSpec.yieldTier >= 2 ? 1 : 0;
  const woodQty = Math.max(2, Math.round(rec.scale * 3) + tierBonus);
  const drops: HarvestDropSpec[] = [
    { itemId: 'wood_timber', quantity: woodQty },
    { itemId: 'wood_twigs', quantity: 1 + tierBonus },
    { itemId: 'tree_bark', quantity: 1 },
  ];

  if (
    rec.speciesId === 'pine_tall' ||
    rec.speciesId === 'spruce_boreal' ||
    rec.speciesId === 'acacia_savanna' ||
    rec.speciesId === 'juniper_gnarled'
  ) {
    drops.push({ itemId: 'tree_resin', quantity: 1 + tierBonus });
  }
  if (rec.speciesId === 'tropical_emergent' || rec.speciesId === 'cypress_wetland') {
    drops.push({ itemId: 'vine_rope', quantity: 1 });
  }
  if (rec.speciesId === 'oak_ancient' || rec.speciesId === 'birch_silver') {
    drops.push({ itemId: 'wild_seeds', quantity: 1 });
  }
  if (rec.speciesId === 'coastal_palm') {
    drops.push({ itemId: 'plant_fiber', quantity: 2 });
  }

  const rareRoll = hash2i(Math.round(rec.x * 10), Math.round(rec.z * 10), 8831);
  if ((rec.speciesId === 'oak_ancient' || rec.speciesId === 'pine_tall') && rareRoll > 0.78) {
    drops.push({ itemId: 'amber_fossil', quantity: 1 });
  }

  return {
    attempted: true,
    effective: true,
    felled: true,
    damageApplied: axeSpec.power,
    damageRatio: res.damageRatio,
    durabilityCost: 1,
    drops: mergeHarvestDrops(drops),
  };
}

/**
 * Evaluates tool compatibility and damage when mining a 3D rock boulder or surface mineral outcrop.
 */
export function evaluateRockNodeHarvestAttempt(
  toolSpec: TerraformingToolSpec | null,
  toolKind: EquipmentKind | null | undefined,
  node: {
    id: string;
    label: string;
    maxHealth: number;
    requiredTier: 1 | 2;
    allowBareHand?: boolean;
    particleColorHex: number;
    drops: readonly HarvestDropSpec[];
  },
  tracker: ResourceNodeDamageTracker,
): HarvestNodeHitResult {
  if (node.allowBareHand && (toolKind !== 'pickaxe' || !toolSpec)) {
    const handPower = toolKind === 'knife' || toolKind === 'shovel' ? 24 : 18;
    const res = tracker.applyHit(node.id, node.maxHealth, handPower);
    return {
      attempted: true,
      effective: true,
      broken: res.broken,
      damageApplied: res.damageApplied,
      damageRatio: res.damageRatio,
      durabilityCost: toolKind === 'knife' || toolKind === 'shovel' ? 1 : 0,
      drops: res.broken ? node.drops : [],
      label: node.label,
      particleColorHex: node.particleColorHex,
      reason: res.broken ? `${node.label} coletado!` : `${node.label} (${Math.round(res.damageRatio * 100)}%)`,
    };
  }

  if (toolKind !== 'pickaxe' || !toolSpec || toolSpec.kind !== 'pickaxe') {
    return {
      attempted: true,
      effective: false,
      broken: false,
      damageApplied: 0,
      damageRatio: tracker.getDamageRatio(node.id),
      durabilityCost: 0,
      drops: [],
      label: node.label,
      particleColorHex: node.particleColorHex,
      reason: 'Use uma Picareta para minerar rochas e depósitos minerais.',
    };
  }

  if (toolSpec.tier < node.requiredTier) {
    return {
      attempted: true,
      effective: false,
      broken: false,
      damageApplied: 0,
      damageRatio: tracker.getDamageRatio(node.id),
      durabilityCost: 1,
      drops: [],
      label: node.label,
      particleColorHex: node.particleColorHex,
      reason: `${node.label} exige Picareta Rúnica (Tier 2).`,
    };
  }

  const res = tracker.applyHit(node.id, node.maxHealth, toolSpec.power);
  const drops: HarvestDropSpec[] = res.broken ? node.drops.map((d) => ({ ...d })) : [];
  if (res.broken && toolSpec.tier >= 2 && drops.length > 0) {
    drops.push({ itemId: drops[0].itemId, quantity: 1 });
  }

  return {
    attempted: true,
    effective: true,
    broken: res.broken,
    damageApplied: res.damageApplied,
    damageRatio: res.damageRatio,
    durabilityCost: 1,
    drops: mergeHarvestDrops(drops),
    label: node.label,
    particleColorHex: node.particleColorHex,
    reason: res.broken
      ? `${node.label} minerado!`
      : `${node.label} (${Math.round(res.damageRatio * 100)}%)`,
  };
}

/**
 * Builds deterministic surface mineral/stone/coal/copper/flint outcrops around a spawn point so
 * the normal world always offers accessible survival and progression minerals alongside trees.
 */
export function buildStarterMineralOutcrops(
  spawnX: number,
  spawnZ: number,
  terrainHeightAt: (x: number, z: number) => number,
  removedIds?: { has(id: string): boolean },
): MineralOutcropNode[] {
  const specs: Array<{
    suffix: string;
    kind: MineralOutcropKind;
    label: string;
    dx: number;
    dz: number;
    radius: number;
    height: number;
    yaw: number;
    maxHealth: number;
    requiredTier: 1 | 2;
    allowBareHand?: boolean;
    particleColorHex: number;
    drops: HarvestDropSpec[];
  }> = [
    {
      suffix: 'stone_w',
      kind: 'stone_boulder',
      label: 'Afloramento de Rocha Calcária',
      dx: -9.5,
      dz: -6.5,
      radius: 0.92,
      height: 1.05,
      yaw: 0.4,
      maxHealth: 44,
      requiredTier: 1,
      particleColorHex: 0x9aa3ab,
      drops: [{ itemId: 'forged_stone', quantity: 3 }],
    },
    {
      suffix: 'coal_nw',
      kind: 'coal_deposit',
      label: 'Depósito de Carvão Mineral',
      dx: -7.2,
      dz: -12.4,
      radius: 0.88,
      height: 0.96,
      yaw: 1.25,
      maxHealth: 48,
      requiredTier: 1,
      particleColorHex: 0x334155,
      drops: [
        { itemId: 'coal', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    },
    {
      suffix: 'iron_ne',
      kind: 'iron_vein',
      label: 'Veio Superficial de Ferro',
      dx: 10.6,
      dz: -8.8,
      radius: 0.96,
      height: 1.12,
      yaw: 2.1,
      maxHealth: 52,
      requiredTier: 1,
      particleColorHex: 0xd97706,
      drops: [
        { itemId: 'raw_iron', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    },
    {
      suffix: 'iron_se',
      kind: 'iron_vein',
      label: 'Afloramento Ferrífero',
      dx: 12.2,
      dz: 7.4,
      radius: 0.9,
      height: 1.02,
      yaw: 4.1,
      maxHealth: 52,
      requiredTier: 1,
      particleColorHex: 0xd97706,
      drops: [
        { itemId: 'raw_iron', quantity: 2 },
        { itemId: 'coal', quantity: 1 },
      ],
    },
    {
      suffix: 'crystal_e',
      kind: 'crystal_outcrop',
      label: 'Drusa de Cristal Arcano',
      dx: 14.5,
      dz: -2.2,
      radius: 0.82,
      height: 1.18,
      yaw: 0.95,
      maxHealth: 62,
      requiredTier: 1,
      particleColorHex: 0x38bdf8,
      drops: [
        { itemId: 'arcane_shard', quantity: 2 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    },
    {
      suffix: 'flint_sw',
      kind: 'flint_nodule',
      label: 'Nódulo de Sílex Lascável',
      dx: -5.4,
      dz: 8.6,
      radius: 0.72,
      height: 0.76,
      yaw: 1.7,
      maxHealth: 28,
      requiredTier: 1,
      allowBareHand: true,
      particleColorHex: 0x64748b,
      drops: [
        { itemId: 'flint', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    },
    {
      suffix: 'copper_s',
      kind: 'copper_vein',
      label: 'Veio Superficial de Cobre',
      dx: 5.8,
      dz: 11.4,
      radius: 0.88,
      height: 0.98,
      yaw: 2.85,
      maxHealth: 42,
      requiredTier: 1,
      particleColorHex: 0xc2410c,
      drops: [
        { itemId: 'raw_copper', quantity: 3 },
        { itemId: 'raw_tin', quantity: 1 },
      ],
    },
  ];

  const out: MineralOutcropNode[] = [];
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const id = `outcrop_${s.suffix}`;
    if (removedIds?.has(id)) continue;
    const x = spawnX + s.dx;
    const z = spawnZ + s.dz;
    const y = terrainHeightAt(x, z);
    out.push({
      id,
      kind: s.kind,
      label: s.label,
      x,
      y,
      z,
      radius: s.radius,
      height: s.height,
      yaw: s.yaw,
      maxHealth: s.maxHealth,
      requiredTier: s.requiredTier,
      allowBareHand: s.allowBareHand,
      particleColorHex: s.particleColorHex,
      drops: s.drops,
    });
  }
  return out;
}

const REGION_OUTCROP_GRID_METERS = 36;

interface OutcropTemplate {
  kind: MineralOutcropKind;
  label: string;
  radius: number;
  height: number;
  maxHealth: number;
  requiredTier: 1 | 2;
  allowBareHand?: boolean;
  particleColorHex: number;
  drops: readonly HarvestDropSpec[];
}

function selectBiomeOutcropTemplate(
  biome: EcosystemType,
  elevation: number,
  volcanic: number,
  roll: number,
): OutcropTemplate | null {
  if (elevation <= SEA_LEVEL - 1.5) return null;

  if (elevation <= SEA_LEVEL + 2.2 || biome === 'coastal_dunes') {
    if (roll < 0.35) {
      return {
        kind: 'shell_cluster',
        label: 'Banco de Conchas & Pérolas',
        radius: 0.74,
        height: 0.66,
        maxHealth: 24,
        requiredTier: 1,
        allowBareHand: true,
        particleColorHex: 0xfef08a,
        drops: [
          { itemId: 'seashell', quantity: 2 },
          { itemId: 'river_pearl', quantity: 1 },
          { itemId: 'coral_fragment', quantity: 1 },
          { itemId: 'coastal_sand', quantity: 1 },
        ],
      };
    }
    return roll < 0.65
      ? {
          kind: 'shell_cluster',
          label: 'Banco de Conchas & Calcário',
          radius: 0.72,
          height: 0.64,
          maxHealth: 24,
          requiredTier: 1,
          allowBareHand: true,
          particleColorHex: 0xfde68a,
          drops: [
            { itemId: 'seashell', quantity: 2 },
            { itemId: 'coral_fragment', quantity: 1 },
            { itemId: 'coastal_sand', quantity: 1 },
          ],
        }
      : {
          kind: 'flint_nodule',
          label: 'Seixos com Sílex',
          radius: 0.74,
          height: 0.72,
          maxHealth: 28,
          requiredTier: 1,
          allowBareHand: true,
          particleColorHex: 0x64748b,
          drops: [
            { itemId: 'flint', quantity: 2 },
            { itemId: 'river_gravel', quantity: 2 },
          ],
        };
  }

  if (biome === 'volcanic_barren' || volcanic > 0.48) {
    if (roll < 0.42) {
      return {
        kind: 'sulfur_vent',
        label: 'Fissura Sulfurosa Vulcânica',
        radius: 0.88,
        height: 0.96,
        maxHealth: 48,
        requiredTier: 1,
        particleColorHex: 0xeab308,
        drops: [
          { itemId: 'sulfur', quantity: 3 },
          { itemId: 'coal', quantity: 1 },
        ],
      };
    }
    if (roll >= 0.72) {
      return {
        kind: 'sulfur_vent',
        label: 'Afloramento de Núcleo de Brasa',
        radius: 0.9,
        height: 1.04,
        maxHealth: 56,
        requiredTier: 1,
        particleColorHex: 0xf97316,
        drops: [
          { itemId: 'ember_core', quantity: 1 },
          { itemId: 'sulfur', quantity: 2 },
          { itemId: 'forged_stone', quantity: 1 },
        ],
      };
    }
    return {
      kind: 'copper_vein',
      label: 'Veio Basáltico de Cobre',
      radius: 0.9,
      height: 1.0,
      maxHealth: 46,
      requiredTier: 1,
      particleColorHex: 0xc2410c,
      drops: [
        { itemId: 'raw_copper', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    };
  }

  if (biome === 'alpine_tundra' || biome === 'montane_forest' || elevation >= 26) {
    if (roll < 0.34) {
      return {
        kind: 'silver_vein',
        label: 'Veio Alpino de Prata',
        radius: 0.92,
        height: 1.06,
        maxHealth: 62,
        requiredTier: 1,
        particleColorHex: 0xe2e8f0,
        drops: [
          { itemId: 'raw_silver', quantity: 2 },
          { itemId: 'forged_stone', quantity: 2 },
        ],
      };
    }
    if (roll < 0.62) {
      return {
        kind: 'quartz_cluster',
        label: 'Drusa de Quartzo de Altitude',
        radius: 0.84,
        height: 1.12,
        maxHealth: 52,
        requiredTier: 1,
        particleColorHex: 0xf8fafc,
        drops: [
          { itemId: 'raw_quartz', quantity: 3 },
          { itemId: 'forged_stone', quantity: 1 },
        ],
      };
    }
    return {
      kind: 'gold_vein',
      label: 'Veio Aurífero Montanhoso',
      radius: 0.9,
      height: 1.04,
      maxHealth: 70,
      requiredTier: 2,
      particleColorHex: 0xfbbf24,
      drops: [
        { itemId: 'raw_gold', quantity: 2 },
        { itemId: 'raw_quartz', quantity: 1 },
      ],
    };
  }

  if (biome === 'arid_scrub' || biome === 'savanna') {
    if (roll < 0.45) {
      return {
        kind: 'copper_vein',
        label: 'Veio de Cobre da Savana',
        radius: 0.88,
        height: 0.98,
        maxHealth: 42,
        requiredTier: 1,
        particleColorHex: 0xc2410c,
        drops: [
          { itemId: 'raw_copper', quantity: 3 },
          { itemId: 'forged_stone', quantity: 1 },
        ],
      };
    }
    if (roll < 0.78) {
      return {
        kind: 'tin_vein',
        label: 'Afloramento de Estanho',
        radius: 0.86,
        height: 0.94,
        maxHealth: 44,
        requiredTier: 1,
        particleColorHex: 0x94a3b8,
        drops: [
          { itemId: 'raw_tin', quantity: 3 },
          { itemId: 'forged_stone', quantity: 1 },
        ],
      };
    }
    return {
      kind: 'relic_monolith',
      label: 'Monólito Antigo Eroído',
      radius: 0.88,
      height: 1.24,
      maxHealth: 66,
      requiredTier: 1,
      particleColorHex: 0x38bdf8,
      drops: [
        { itemId: 'ancient_relic_fragment', quantity: 2 },
        { itemId: 'forged_stone', quantity: 2 },
      ],
    };
  }

  // Heartland / Forests / Taiga / Wetlands
  if (roll < 0.25) {
    return {
      kind: 'flint_nodule',
      label: 'Nódulo de Sílex',
      radius: 0.74,
      height: 0.76,
      maxHealth: 28,
      requiredTier: 1,
      allowBareHand: true,
      particleColorHex: 0x64748b,
      drops: [
        { itemId: 'flint', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    };
  }
  if (roll < 0.5) {
    return {
      kind: 'copper_vein',
      label: 'Depósito de Cobre',
      radius: 0.88,
      height: 0.98,
      maxHealth: 44,
      requiredTier: 1,
      particleColorHex: 0xc2410c,
      drops: [
        { itemId: 'raw_copper', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    };
  }
  if (roll < 0.72) {
    return {
      kind: 'tin_vein',
      label: 'Depósito de Estanho',
      radius: 0.86,
      height: 0.95,
      maxHealth: 44,
      requiredTier: 1,
      particleColorHex: 0x94a3b8,
      drops: [
        { itemId: 'raw_tin', quantity: 3 },
        { itemId: 'forged_stone', quantity: 1 },
      ],
    };
  }
  if (roll < 0.84) {
    return {
      kind: 'iron_vein',
      label: 'Veio de Ferro Superficial',
      radius: 0.94,
      height: 1.08,
      maxHealth: 52,
      requiredTier: 1,
      particleColorHex: 0xd97706,
      drops: [
        { itemId: 'raw_iron', quantity: 3 },
        { itemId: 'coal', quantity: 1 },
      ],
    };
  }
  if (roll >= 0.92) {
    return {
      kind: 'relic_monolith',
      label: 'Monólito Antigo Eroído',
      radius: 0.88,
      height: 1.24,
      maxHealth: 66,
      requiredTier: 1,
      particleColorHex: 0x38bdf8,
      drops: [
        { itemId: 'ancient_relic_fragment', quantity: 2 },
        { itemId: 'forged_stone', quantity: 2 },
      ],
    };
  }
  return {
    kind: 'quartz_cluster',
    label: 'Afloramento de Quartzo',
    radius: 0.82,
    height: 1.06,
    maxHealth: 50,
    requiredTier: 1,
    particleColorHex: 0xf8fafc,
    drops: [
      { itemId: 'raw_quartz', quantity: 2 },
      { itemId: 'arcane_shard', quantity: 1 },
    ],
  };
}

/**
 * Generates deterministic biome-aligned surface outcrops in a radius around `(centerX, centerZ)`
 * so copper, tin, flint, sulfur, silver, gold, quartz, shells, and relic monoliths occur naturally across biomes.
 */
export function buildBiomeMineralOutcropsForRegion(
  centerX: number,
  centerZ: number,
  radiusMeters: number,
  terrainHeightAt: (x: number, z: number) => number,
  sampleBiomeAt: (x: number, z: number) => {
    ecosystem: Pick<EcosystemSample, 'primary'>;
    volcanicActivity: number;
  },
  seedNum: number,
  removedIds?: { has(id: string): boolean },
): MineralOutcropNode[] {
  const minGx = Math.floor((centerX - radiusMeters) / REGION_OUTCROP_GRID_METERS);
  const maxGx = Math.floor((centerX + radiusMeters) / REGION_OUTCROP_GRID_METERS);
  const minGz = Math.floor((centerZ - radiusMeters) / REGION_OUTCROP_GRID_METERS);
  const maxGz = Math.floor((centerZ + radiusMeters) / REGION_OUTCROP_GRID_METERS);
  const out: MineralOutcropNode[] = [];

  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const id = `bio_outcrop_${gx}_${gz}`;
      if (removedIds?.has(id)) continue;

      const presenceRoll = hash2i(gx, gz, seedNum + 3109);
      if (presenceRoll > 0.58) continue;

      const ox = (hash2i(gx, gz, seedNum + 4127) - 0.5) * 22;
      const oz = (hash2i(gx, gz, seedNum + 5231) - 0.5) * 22;
      const x = gx * REGION_OUTCROP_GRID_METERS + REGION_OUTCROP_GRID_METERS * 0.5 + ox;
      const z = gz * REGION_OUTCROP_GRID_METERS + REGION_OUTCROP_GRID_METERS * 0.5 + oz;
      if (Math.hypot(x - centerX, z - centerZ) > radiusMeters) continue;

      const y = terrainHeightAt(x, z);
      const geo = sampleBiomeAt(x, z);
      const kindRoll = hash2i(gx, gz, seedNum + 6421);
      const tpl = selectBiomeOutcropTemplate(geo.ecosystem.primary, y, geo.volcanicActivity, kindRoll);
      if (!tpl) continue;

      out.push({
        id,
        kind: tpl.kind,
        label: tpl.label,
        x,
        y,
        z,
        radius: tpl.radius,
        height: tpl.height,
        yaw: hash2i(gx, gz, seedNum + 7331) * Math.PI * 2,
        maxHealth: tpl.maxHealth,
        requiredTier: tpl.requiredTier,
        allowBareHand: tpl.allowBareHand,
        particleColorHex: tpl.particleColorHex,
        drops: tpl.drops,
      });
    }
  }
  return out;
}

export function raycastMineralOutcrops(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  nodes: readonly MineralOutcropNode[],
): { node: MineralOutcropNode; distance: number; hitPoint: { x: number; y: number; z: number } } | null {
  let best: {
    node: MineralOutcropNode;
    distance: number;
    hitPoint: { x: number; y: number; z: number };
  } | null = null;
  let bestDist = maxDistance;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const cx = n.x;
    const cy = n.y + n.height * 0.48;
    const cz = n.z;
    const ocX = originX - cx;
    const ocY = originY - cy;
    const ocZ = originZ - cz;
    const r = Math.max(0.65, n.radius * 1.12);

    const b = ocX * dirX + ocY * dirY + ocZ * dirZ;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
    const disc = b * b - c;
    if (disc < 0) continue;

    const sqrtDisc = Math.sqrt(disc);
    let t = -b - sqrtDisc;
    if (t < 0) t = -b + sqrtDisc;
    if (t < 0 || t > bestDist) continue;

    bestDist = t;
    best = {
      node: n,
      distance: t,
      hitPoint: {
        x: originX + dirX * t,
        y: originY + dirY * t,
        z: originZ + dirZ * t,
      },
    };
  }
  return best;
}
