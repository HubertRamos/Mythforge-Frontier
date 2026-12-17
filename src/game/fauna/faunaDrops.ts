import { FaunaSpeciesId } from './faunaCatalog';
import { HarvestDropSpec } from '../terrain/terraformingSystem';
import { hash2i } from '../world/prng';

export interface FaunaDropRule {
  itemId: string;
  minQty: number;
  maxQty: number;
  chance: number;
  knifeBonus?: number;
}

export const FAUNA_DROP_TABLES: Record<FaunaSpeciesId, readonly FaunaDropRule[]> = {
  meadow_stag: [
    { itemId: 'raw_meat', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 1, maxQty: 2, chance: 1.0, knifeBonus: 1 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 2, chance: 0.85 },
    { itemId: 'horn_antler', minQty: 1, maxQty: 1, chance: 0.55 },
    { itemId: 'animal_tendon', minQty: 1, maxQty: 1, chance: 0.45 },
  ],
  wild_boar: [
    { itemId: 'raw_meat', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 1, maxQty: 2, chance: 0.95, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 1, maxQty: 2, chance: 0.85 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 2, chance: 0.7 },
  ],
  meadow_hare: [
    { itemId: 'raw_meat', minQty: 1, maxQty: 1, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 1, maxQty: 1, chance: 0.95, knifeBonus: 1 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 1, chance: 0.55 },
  ],
  highland_aurochs: [
    { itemId: 'raw_meat', minQty: 3, maxQty: 4, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 2, chance: 0.9 },
    { itemId: 'horn_antler', minQty: 1, maxQty: 2, chance: 0.8 },
    { itemId: 'animal_tendon', minQty: 1, maxQty: 2, chance: 0.65 },
  ],
  timber_wolf: [
    { itemId: 'raw_meat', minQty: 1, maxQty: 2, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 1, maxQty: 2, chance: 0.95, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 1, maxQty: 2, chance: 0.85 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 1, chance: 0.6 },
    { itemId: 'animal_tendon', minQty: 1, maxQty: 1, chance: 0.5 },
  ],
  brown_bear: [
    { itemId: 'raw_meat', minQty: 3, maxQty: 5, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_hide', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 1, maxQty: 2, chance: 0.9 },
    { itemId: 'animal_bone', minQty: 2, maxQty: 3, chance: 0.85 },
    { itemId: 'animal_tendon', minQty: 1, maxQty: 2, chance: 0.7 },
  ],
  dune_stalker: [
    { itemId: 'raw_meat', minQty: 1, maxQty: 2, chance: 0.9, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 1, maxQty: 2, chance: 0.9 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 2, chance: 0.7 },
    { itemId: 'animal_tendon', minQty: 1, maxQty: 1, chance: 0.55 },
  ],
  marsh_toad: [
    { itemId: 'raw_meat', minQty: 1, maxQty: 1, chance: 0.9, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 1, maxQty: 2, chance: 0.95, knifeBonus: 1 },
    { itemId: 'aquatic_lotus', minQty: 1, maxQty: 1, chance: 0.4 },
  ],
  ember_golem: [
    { itemId: 'ember_core', minQty: 1, maxQty: 1, chance: 1.0 },
    { itemId: 'sulfur', minQty: 1, maxQty: 2, chance: 0.95 },
    { itemId: 'forged_stone', minQty: 2, maxQty: 3, chance: 1.0 },
    { itemId: 'coal', minQty: 1, maxQty: 2, chance: 0.7 },
  ],
  river_trout: [
    { itemId: 'raw_fish', minQty: 1, maxQty: 2, chance: 1.0, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 1, maxQty: 1, chance: 0.4 },
  ],
  coral_reef_fish: [
    { itemId: 'raw_fish', minQty: 1, maxQty: 2, chance: 1.0, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 1, maxQty: 1, chance: 0.5 },
    { itemId: 'coral_fragment', minQty: 1, maxQty: 1, chance: 0.25 },
  ],
  reef_shark: [
    { itemId: 'raw_fish', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 1, maxQty: 2, chance: 0.9, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 2, maxQty: 3, chance: 0.9 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 2, chance: 0.5 },
  ],
  abyssal_leviathan_ray: [
    { itemId: 'raw_fish', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'creature_scale', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'abyssal_crystal', minQty: 1, maxQty: 1, chance: 0.85 },
    { itemId: 'river_pearl', minQty: 1, maxQty: 2, chance: 0.65 },
  ],
  forest_songbird: [
    { itemId: 'bird_feather', minQty: 2, maxQty: 3, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_meat', minQty: 1, maxQty: 1, chance: 0.75 },
  ],
  coastal_gull: [
    { itemId: 'bird_feather', minQty: 2, maxQty: 4, chance: 1.0, knifeBonus: 1 },
    { itemId: 'raw_meat', minQty: 1, maxQty: 1, chance: 0.8 },
    { itemId: 'raw_fish', minQty: 1, maxQty: 1, chance: 0.3 },
  ],
  highland_eagle: [
    { itemId: 'bird_feather', minQty: 3, maxQty: 5, chance: 1.0, knifeBonus: 2 },
    { itemId: 'raw_meat', minQty: 1, maxQty: 2, chance: 0.9 },
    { itemId: 'animal_bone', minQty: 1, maxQty: 1, chance: 0.65 },
  ],
  aether_wyvern: [
    { itemId: 'creature_scale', minQty: 2, maxQty: 4, chance: 1.0, knifeBonus: 1 },
    { itemId: 'arcane_shard', minQty: 1, maxQty: 2, chance: 1.0 },
    { itemId: 'bird_feather', minQty: 2, maxQty: 3, chance: 0.85, knifeBonus: 1 },
    { itemId: 'beast_fang', minQty: 1, maxQty: 2, chance: 0.8 },
    { itemId: 'raw_meat', minQty: 2, maxQty: 3, chance: 0.85 },
  ],
};

export const SENTINEL_DROP_TABLE: readonly FaunaDropRule[] = [
  { itemId: 'ancient_relic_fragment', minQty: 1, maxQty: 2, chance: 1.0 },
  { itemId: 'raw_iron', minQty: 2, maxQty: 3, chance: 1.0 },
  { itemId: 'arcane_shard', minQty: 1, maxQty: 2, chance: 0.85 },
];

function evaluateDropTable(
  table: readonly FaunaDropRule[],
  x: number,
  z: number,
  seed: number,
  hasKnife: boolean,
): HarvestDropSpec[] {
  const ix = Math.round(x * 13);
  const iz = Math.round(z * 13);
  const out: HarvestDropSpec[] = [];

  for (let i = 0; i < table.length; i++) {
    const rule = table[i];
    const rollChance = hash2i(ix + i * 31, iz - i * 17, seed + i * 97);
    if (rollChance > rule.chance) continue;

    const span = Math.max(0, rule.maxQty - rule.minQty);
    const rollQty = hash2i(ix - i * 23, iz + i * 41, seed + 511 + i * 53);
    let qty = rule.minQty + Math.floor(rollQty * (span + 0.999));
    if (hasKnife && rule.knifeBonus) {
      qty += rule.knifeBonus;
    }
    if (qty > 0) {
      out.push({ itemId: rule.itemId, quantity: qty });
    }
  }

  return out;
}

export function resolveFaunaKillDrops(
  speciesId: FaunaSpeciesId,
  x: number,
  z: number,
  hasKnife = false,
): HarvestDropSpec[] {
  const table = FAUNA_DROP_TABLES[speciesId];
  if (!table) return [];
  const speciesSeed = speciesId.split('').reduce((acc, ch, idx) => acc + ch.charCodeAt(0) * (idx + 7), 1901);
  return evaluateDropTable(table, x, z, speciesSeed, hasKnife);
}

export function resolveSentinelKillDrops(
  x: number,
  z: number,
  hasKnife = false,
): HarvestDropSpec[] {
  return evaluateDropTable(SENTINEL_DROP_TABLE, x, z, 7741, hasKnife);
}
