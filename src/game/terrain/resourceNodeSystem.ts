import { EquipmentKind } from '../core/types';
import { hash2i } from '../world/prng';
import { VegetationInstanceRecord } from '../world/vegetationPlacement';
import { HarvestDropSpec, TerraformingToolSpec } from './terraformingSystem';
import { getTreeFellingMaxHealth, WOODCUTTER_AXE_SPEC } from './treeFellingSystem';

export type MineralOutcropKind =
  | 'stone_boulder'
  | 'coal_deposit'
  | 'iron_vein'
  | 'crystal_outcrop';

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
    return {
      label: 'Afloramento Rochoso com Ferro',
      maxHealth: Math.round(62 * rec.scale),
      requiredTier: 1,
      particleColorHex: 0xd97706,
      drops: [
        { itemId: 'forged_stone', quantity: 2 },
        { itemId: 'raw_iron', quantity: hashRoll > 0.4 ? 2 : 1 },
      ],
    };
  }
  return {
    label: hashRoll > 0.55 ? 'Rocha com Veio de Carvão' : 'Matacão de Granito',
    maxHealth: Math.round(48 * rec.scale),
    requiredTier: 1,
    particleColorHex: hashRoll > 0.55 ? 0x334155 : 0x8b95a5,
    drops:
      hashRoll > 0.55
        ? [
            { itemId: 'forged_stone', quantity: 2 },
            { itemId: 'coal', quantity: 1 },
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
 * Only an axe deals effective felling damage; other tools return clear resistance feedback.
 */
export function evaluateTreeHarvestAttempt(
  toolKind: EquipmentKind | null | undefined,
  rec: VegetationInstanceRecord,
  applyDamage: (id: string, maxHealth: number, dmg: number) => {
    broken: boolean;
    damageRatio: number;
  },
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
      reason: 'Use o Machado de Lenhador para cortar árvores.',
    };
  }
  const maxHealth = getTreeFellingMaxHealth(rec);
  const res = applyDamage(rec.id, maxHealth, WOODCUTTER_AXE_SPEC.power);
  const woodQty = Math.max(2, Math.round(rec.scale * 3));
  return {
    attempted: true,
    effective: true,
    felled: res.broken,
    damageApplied: WOODCUTTER_AXE_SPEC.power,
    damageRatio: res.damageRatio,
    durabilityCost: 1,
    drops: res.broken ? [{ itemId: 'wood_timber', quantity: woodQty }] : [],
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
    particleColorHex: number;
    drops: readonly HarvestDropSpec[];
  },
  tracker: ResourceNodeDamageTracker,
): HarvestNodeHitResult {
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
  return {
    attempted: true,
    effective: true,
    broken: res.broken,
    damageApplied: res.damageApplied,
    damageRatio: res.damageRatio,
    durabilityCost: 1,
    drops: res.broken ? node.drops : [],
    label: node.label,
    particleColorHex: node.particleColorHex,
    reason: res.broken
      ? `${node.label} minerado!`
      : `${node.label} (${Math.round(res.damageRatio * 100)}%)`,
  };
}

/**
 * Builds deterministic surface mineral/stone/coal outcrops around a spawn point so
 * the normal world always offers accessible stone, iron ore, and coal alongside trees.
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
      particleColorHex: s.particleColorHex,
      drops: s.drops,
    });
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
