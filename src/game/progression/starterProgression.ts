import {
  addItemToBackpack,
  canFitItemInBackpack,
  EquipmentInventoryState,
} from '../equipment/equipmentSystem';
import { getItemDefinition } from '../inventory/itemRegistry';

export const STARTER_QUEST_ID = 'lost_parcel_pedralva' as const;
export const STARTER_QUEST_TITLE = 'Uma encomenda perdida';
export const STARTER_QUEST_GIVER_ID = 'npc_aldric_messenger';
export const STARTER_QUEST_GIVER_NAME = 'Mensageiro Aldric';
export const STARTER_MERCHANT_ID = 'npc_torben_merchant';
export const STARTER_MERCHANT_NAME = 'Mercador Torben';
export const STARTER_PARCEL_ID = 'quest_lost_parcel';
export const STARTER_PARCEL_NAME = 'Encomenda Perdida';

export type StarterQuestStatus =
  | 'not_started'
  | 'active'
  | 'parcel_collected'
  | 'completed';

export interface StarterQuestState {
  questId: typeof STARTER_QUEST_ID;
  status: StarterQuestStatus;
  rewardClaimed: boolean;
}

export interface StarterProgressionState {
  coins: number;
  quest: StarterQuestState;
}

export interface MerchantCatalogItem {
  itemId: string;
  price: number;
  roleHint: string;
}

export const STARTER_MERCHANT_PICKAXE_ID = 'stone_pickaxe';
export const STARTER_MERCHANT_AXE_ID = 'flint_hatchet';
export const STARTER_MERCHANT_PICKAXE_PRICE = 40;
export const STARTER_MERCHANT_AXE_PRICE = 40;

export const STARTER_MERCHANT_ITEMS: readonly MerchantCatalogItem[] = [
  {
    itemId: STARTER_MERCHANT_PICKAXE_ID,
    price: STARTER_MERCHANT_PICKAXE_PRICE,
    roleHint: 'Quebra rochas e veios minerais iniciais',
  },
  {
    itemId: STARTER_MERCHANT_AXE_ID,
    price: STARTER_MERCHANT_AXE_PRICE,
    roleHint: 'Derruba árvores e coleta madeira',
  },
] as const;

/**
 * Reward strictly equals the exact price of the basic pickaxe + basic axe
 * sold by the Pedralva starter merchant.
 */
export const STARTER_QUEST_REWARD_COINS: number = STARTER_MERCHANT_ITEMS.reduce(
  (sum, item) => sum + item.price,
  0,
);

export interface SerializedStarterQuestState {
  questId: typeof STARTER_QUEST_ID;
  status: StarterQuestStatus;
  rewardClaimed: boolean;
}

export function createInitialStarterProgressionState(): StarterProgressionState {
  return {
    coins: 0,
    quest: {
      questId: STARTER_QUEST_ID,
      status: 'not_started',
      rewardClaimed: false,
    },
  };
}

export function sanitizeCoinsValue(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

export function sanitizeStarterQuestState(raw: unknown): StarterQuestState {
  if (!raw || typeof raw !== 'object') {
    return createInitialStarterProgressionState().quest;
  }
  const r = raw as Record<string, unknown>;
  const rewardClaimed = r.rewardClaimed === true;
  if (rewardClaimed) {
    return {
      questId: STARTER_QUEST_ID,
      status: 'completed',
      rewardClaimed: true,
    };
  }
  const status: StarterQuestStatus =
    r.status === 'active' || r.status === 'parcel_collected' || r.status === 'completed'
      ? r.status
      : 'not_started';
  if (status === 'completed') {
    // Without rewardClaimed=true, avoid soft-locking unpaid completed save
    return {
      questId: STARTER_QUEST_ID,
      status: 'parcel_collected',
      rewardClaimed: false,
    };
  }
  return {
    questId: STARTER_QUEST_ID,
    status,
    rewardClaimed: false,
  };
}

export function sanitizeStarterProgressionSave(
  rawCoins: unknown,
  rawQuest: unknown,
): StarterProgressionState {
  return {
    coins: sanitizeCoinsValue(rawCoins),
    quest: sanitizeStarterQuestState(rawQuest),
  };
}

export interface QuestTransitionResult {
  ok: boolean;
  state: StarterProgressionState;
  coinsAwarded: number;
  message: string;
}

export function acceptStarterQuest(state: StarterProgressionState): QuestTransitionResult {
  if (state.quest.rewardClaimed || state.quest.status === 'completed') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'Você já entregou a encomenda perdida de Aldric.',
    };
  }
  if (state.quest.status === 'active' || state.quest.status === 'parcel_collected') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'A missão já está em andamento.',
    };
  }
  return {
    ok: true,
    state: {
      coins: state.coins,
      quest: {
        questId: STARTER_QUEST_ID,
        status: 'active',
        rewardClaimed: false,
      },
    },
    coinsAwarded: 0,
    message: 'Missão aceita: Uma encomenda perdida.',
  };
}

export function abandonStarterQuest(state: StarterProgressionState): QuestTransitionResult {
  if (state.quest.rewardClaimed || state.quest.status === 'completed') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'Missões concluídas não podem ser abandonadas.',
    };
  }
  if (state.quest.status === 'not_started') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'Você não possui missão ativa para abandonar.',
    };
  }
  return {
    ok: true,
    state: {
      coins: state.coins,
      quest: {
        questId: STARTER_QUEST_ID,
        status: 'not_started',
        rewardClaimed: false,
      },
    },
    coinsAwarded: 0,
    message: 'Missão abandonada. A encomenda voltou ao ponto de busca.',
  };
}

export function collectStarterParcel(state: StarterProgressionState): QuestTransitionResult {
  if (state.quest.rewardClaimed || state.quest.status !== 'active') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'Aceite a missão com o Mensageiro Aldric antes de recolher a encomenda.',
    };
  }
  return {
    ok: true,
    state: {
      coins: state.coins,
      quest: {
        questId: STARTER_QUEST_ID,
        status: 'parcel_collected',
        rewardClaimed: false,
      },
    },
    coinsAwarded: 0,
    message: 'Encomenda recuperada! Retorne ao Mensageiro Aldric em Pedralva.',
  };
}

export function completeStarterQuest(state: StarterProgressionState): QuestTransitionResult {
  if (state.quest.rewardClaimed || state.quest.status === 'completed') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'A recompensa desta missão já foi entregue.',
    };
  }
  if (state.quest.status !== 'parcel_collected') {
    return {
      ok: false,
      state,
      coinsAwarded: 0,
      message: 'Encontre a encomenda perdida antes de retornar ao Mensageiro Aldric.',
    };
  }
  return {
    ok: true,
    state: {
      coins: state.coins + STARTER_QUEST_REWARD_COINS,
      quest: {
        questId: STARTER_QUEST_ID,
        status: 'completed',
        rewardClaimed: true,
      },
    },
    coinsAwarded: STARTER_QUEST_REWARD_COINS,
    message: `Encomenda entregue! Você recebeu ${STARTER_QUEST_REWARD_COINS} moedas.`,
  };
}

export interface MerchantPurchaseResult {
  ok: boolean;
  coins: number;
  itemId: string;
  itemName: string;
  price: number;
  message: string;
}

export function getStarterMerchantCatalog(): readonly MerchantCatalogItem[] {
  return STARTER_MERCHANT_ITEMS;
}

export function purchaseStarterMerchantItem(
  inventory: EquipmentInventoryState,
  coins: number,
  itemId: string,
): MerchantPurchaseResult {
  const entry = STARTER_MERCHANT_ITEMS.find((it) => it.itemId === itemId);
  const def = getItemDefinition(itemId);
  if (!entry || !def) {
    return {
      ok: false,
      coins,
      itemId,
      itemName: itemId,
      price: 0,
      message: 'Item indisponível neste mercador.',
    };
  }

  const safeCoins = sanitizeCoinsValue(coins);
  if (safeCoins < entry.price) {
    return {
      ok: false,
      coins: safeCoins,
      itemId: def.id,
      itemName: def.name,
      price: entry.price,
      message: `Moedas insuficientes! Precisa de ${entry.price} moedas.`,
    };
  }

  if (!canFitItemInBackpack(inventory, def.id, 1)) {
    return {
      ok: false,
      coins: safeCoins,
      itemId: def.id,
      itemName: def.name,
      price: entry.price,
      message: 'Inventário cheio! Libere um espaço na mochila antes de comprar.',
    };
  }

  const added = addItemToBackpack(inventory, def.id, 1);
  if (added.added < 1) {
    return {
      ok: false,
      coins: safeCoins,
      itemId: def.id,
      itemName: def.name,
      price: entry.price,
      message: 'Não foi possível adicionar o item ao inventário.',
    };
  }

  return {
    ok: true,
    coins: safeCoins - entry.price,
    itemId: def.id,
    itemName: def.name,
    price: entry.price,
    message: `Comprou ${def.name} por ${entry.price} moedas.`,
  };
}

export function getStarterQuestObjectiveText(status: StarterQuestStatus): string | null {
  if (status === 'active') {
    return 'Procure a encomenda perdida nos arredores de Pedralva.';
  }
  if (status === 'parcel_collected') {
    return 'Entregue a encomenda ao Mensageiro Aldric em Pedralva.';
  }
  return null;
}

export interface WorldProgressionAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface PedralvaProgressionPlacements {
  questGiver: WorldProgressionAnchor;
  merchant: WorldProgressionAnchor;
  parcel: WorldProgressionAnchor;
}

export interface ProgressionTerrainQuery {
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  plazaX: number;
  plazaZ: number;
  sampleGroundY: (x: number, z: number) => number;
  isDryWalkable: (x: number, z: number) => boolean;
  isSpotClear: (x: number, z: number, pad: number) => boolean;
}

function yawFacingTarget(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}

function findClearDrySpot(
  candidates: readonly { x: number; z: number }[],
  pad: number,
  query: ProgressionTerrainQuery,
  fallback: { x: number; z: number },
): { x: number; y: number; z: number } {
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!query.isDryWalkable(c.x, c.z)) continue;
    if (!query.isSpotClear(c.x, c.z, pad)) continue;
    const y = query.sampleGroundY(c.x, c.z);
    if (Number.isFinite(y) && Math.abs(y - query.spawnY) <= 14) {
      return { x: c.x, y, z: c.z };
    }
  }
  const fy = query.sampleGroundY(fallback.x, fallback.z);
  return {
    x: fallback.x,
    y: Number.isFinite(fy) ? fy : query.spawnY,
    z: fallback.z,
  };
}

/**
 * Resolves deterministic, obstacle-free, dry walkable world positions around Pedralva
 * for the Quest Giver NPC (Aldric), Merchant NPC (Torben), and the Lost Parcel.
 */
export function resolvePedralvaProgressionPlacements(
  query: ProgressionTerrainQuery,
): PedralvaProgressionPlacements {
  const { spawnX, spawnZ, plazaX, plazaZ } = query;

  // 1. Quest Giver (Mensageiro Aldric): close to starter spawn along the open plaza path
  const questCandidates: { x: number; z: number }[] = [
    { x: spawnX - 4.2, z: spawnZ - 6.8 },
    { x: spawnX + 4.4, z: spawnZ - 6.5 },
    { x: plazaX + 6.5, z: plazaZ + 17.5 },
    { x: plazaX + 11.5, z: plazaZ + 18.0 },
    { x: spawnX - 5.5, z: spawnZ - 4.0 },
    { x: spawnX + 5.5, z: spawnZ - 4.0 },
  ];
  for (let angDeg = 0; angDeg < 360; angDeg += 30) {
    const rad = (angDeg * Math.PI) / 180;
    questCandidates.push({
      x: spawnX + Math.cos(rad) * 7.2,
      z: spawnZ + Math.sin(rad) * 7.2,
    });
  }
  const qSpot = findClearDrySpot(questCandidates, 1.05, query, {
    x: spawnX - 4.0,
    z: spawnZ - 6.5,
  });

  // 2. Merchant (Mercador Torben): near the starter market stalls by Pedralva plaza
  const merchantCandidates: { x: number; z: number }[] = [
    { x: plazaX + 13.6, z: plazaZ + 26.8 },
    { x: plazaX + 12.2, z: plazaZ + 22.8 },
    { x: plazaX + 13.8, z: plazaZ + 20.5 },
    { x: spawnX + 7.2, z: spawnZ - 3.6 },
    { x: spawnX + 6.8, z: spawnZ + 2.5 },
  ];
  for (let angDeg = 0; angDeg < 360; angDeg += 30) {
    const rad = (angDeg * Math.PI) / 180;
    const cx = spawnX + Math.cos(rad) * 11.0;
    const cz = spawnZ + Math.sin(rad) * 11.0;
    if (Math.hypot(cx - qSpot.x, cz - qSpot.z) >= 5.0) {
      merchantCandidates.push({ x: cx, z: cz });
    }
  }
  const mSpot = findClearDrySpot(merchantCandidates, 1.1, query, {
    x: spawnX + 7.0,
    z: spawnZ - 3.0,
  });

  // 3. Lost Parcel (Encomenda Perdida): reachable nearby without tools or combat (~34–46m out)
  const parcelCandidates: { x: number; z: number }[] = [
    { x: plazaX + 26.5, z: plazaZ + 56.0 },
    { x: plazaX - 24.0, z: plazaZ + 48.0 },
    { x: spawnX + 22.0, z: spawnZ + 28.0 },
    { x: spawnX - 26.0, z: spawnZ + 22.0 },
  ];
  for (const radius of [36, 42, 30, 48]) {
    for (let angDeg = 0; angDeg < 360; angDeg += 20) {
      const rad = (angDeg * Math.PI) / 180;
      parcelCandidates.push({
        x: spawnX + Math.cos(rad) * radius,
        z: spawnZ + Math.sin(rad) * radius,
      });
    }
  }
  const pSpot = findClearDrySpot(parcelCandidates, 1.35, query, {
    x: spawnX + 22.0,
    z: spawnZ + 26.0,
  });

  return {
    questGiver: {
      x: Number(qSpot.x.toFixed(2)),
      y: Number(qSpot.y.toFixed(2)),
      z: Number(qSpot.z.toFixed(2)),
      yaw: yawFacingTarget(qSpot.x, qSpot.z, spawnX, spawnZ),
    },
    merchant: {
      x: Number(mSpot.x.toFixed(2)),
      y: Number(mSpot.y.toFixed(2)),
      z: Number(mSpot.z.toFixed(2)),
      yaw: yawFacingTarget(mSpot.x, mSpot.z, spawnX, spawnZ),
    },
    parcel: {
      x: Number(pSpot.x.toFixed(2)),
      y: Number(pSpot.y.toFixed(2)),
      z: Number(pSpot.z.toFixed(2)),
      yaw: 0.42,
    },
  };
}
