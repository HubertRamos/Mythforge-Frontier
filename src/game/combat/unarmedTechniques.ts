import type { SpecialChargeConfig } from './balanceConfig';
import type {
  AbilityIconId,
  SpecialActivationMode,
  SpecialAttackKey,
  SwordComboStep,
} from '../core/types';

export type UnarmedTechniqueTier = 'starter' | 'intermediate' | 'advanced_hook';
export type UnarmedTechniqueCategory = 'combo' | 'kick' | 'defense' | 'dodge' | 'counter' | 'special' | 'aerial';
export type UnarmedUnlockSource = 'starter' | 'trainer' | 'discovery' | 'mastery';
export type UnarmedSpecialAnimationStyle =
  | 'powerful_hook'
  | 'spinning_kick'
  | 'knee_strike'
  | 'charged_punch'
  | 'body_charge';

export interface UnarmedUnlockRequirement {
  source: UnarmedUnlockSource;
  summary: string;
  prerequisiteIds: readonly string[];
  minPracticeHits?: number;
  trainerCoinCost?: number;
  requiresStarterQuestCompleted?: boolean;
}

export interface UnarmedSpecialSpec {
  id: string;
  name: string;
  iconId: AbilityIconId;
  activationMode: SpecialActivationMode;
  chargeConfig?: SpecialChargeConfig;
  animationStyle: UnarmedSpecialAnimationStyle;
  hitboxShape: 'arc' | 'thrust';
  windup: number;
  activeDuration: number;
  recovery: number;
  cooldown: number;
  range: number;
  halfArcRad: number;
  thrustHalfWidth: number;
  damage: number;
  knockback: number;
  poiseDamage: number;
  windupMoveScale: number;
  recoveryMoveScale: number;
  lungeSpeed: number;
  interruptsWindup: boolean;
  /** Future stamina cost hook (0 enforced until stamina exists) */
  futureStaminaCost: number;
}

export interface UnarmedTechniqueDef {
  id: string;
  name: string;
  description: string;
  tier: UnarmedTechniqueTier;
  category: UnarmedTechniqueCategory;
  implemented: boolean;
  defaultSlot: SpecialAttackKey | null;
  slotCompatibility: readonly SpecialAttackKey[];
  unlockRequirement: UnarmedUnlockRequirement;
  futureStaminaCost: number;
  specialSpec?: UnarmedSpecialSpec;
}

export interface UnarmedProgressionState {
  unlockedIds: string[];
  equippedSlots: Record<SpecialAttackKey, string | null>;
  practiceHits: number;
  masteryPoints: number;
  discoveredScrollIds: string[];
}

export interface SerializedUnarmedProgressionState {
  unlockedIds: string[];
  equippedSlots: Record<SpecialAttackKey, string | null>;
  practiceHits: number;
  masteryPoints: number;
  discoveredScrollIds: string[];
}

export const STARTER_UNARMED_TECHNIQUE_IDS = [
  'unarmed_starter_combo',
  'unarmed_starter_front_kick',
  'unarmed_starter_guard',
  'unarmed_starter_dodge',
  'unarmed_starter_counter',
  'unarmed_starter_aerial_kick',
] as const;

export const UNARMED_AERIAL_STRIKE_STEP: SwordComboStep = {
  step: 1,
  name: 'Chute Descendente',
  stateName: 'airAttack',
  strikeKind: 'aerial_kick',
  shape: 'arc',
  windup: 0.055,
  activeDuration: 0.145,
  recovery: 0.2,
  comboWindow: 0.56,
  range: 1.95,
  halfArcRad: (74 * Math.PI) / 180,
  thrustHalfWidth: 0,
  damage: 13,
  damageMultiplier: 1.44,
  poiseDamage: 1.35,
  attackKind: 'heavy',
  knockback: 3.8,
  lungeSpeed: 2.6,
};

export const UNARMED_COUNTER_STRIKE_STEP: SwordComboStep = {
  step: 1,
  name: 'Contra-Ataque Corporal',
  stateName: 'counterAttack',
  strikeKind: 'counter',
  shape: 'thrust',
  windup: 0.045,
  activeDuration: 0.11,
  recovery: 0.16,
  comboWindow: 0.48,
  range: 2.1,
  halfArcRad: (34 * Math.PI) / 180,
  thrustHalfWidth: 0.56,
  damage: 17,
  damageMultiplier: 1.88,
  poiseDamage: 2.35,
  attackKind: 'heavy',
  knockback: 4.9,
  lungeSpeed: 4.4,
  interruptsWindup: true,
};

export const UNARMED_TECHNIQUE_CATALOG: Record<string, UnarmedTechniqueDef> = {
  unarmed_starter_combo: {
    id: 'unarmed_starter_combo',
    name: 'Combos Básicos de Socos',
    description: 'Sequência marcial combinando direto, cruzado e cotovelada em gancho.',
    tier: 'starter',
    category: 'combo',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de combate corporal.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },
  unarmed_starter_front_kick: {
    id: 'unarmed_starter_front_kick',
    name: 'Chute Frontal e Lateral',
    description: 'Chute frontal de alcance estendido e chute lateral finalizador no combo.',
    tier: 'starter',
    category: 'kick',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de combate corporal.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },
  unarmed_starter_guard: {
    id: 'unarmed_starter_guard',
    name: 'Guarda Corporal',
    description: 'Postura defensiva com os braços para mitigar ataques frontais.',
    tier: 'starter',
    category: 'defense',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de defesa corporal.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },
  unarmed_starter_dodge: {
    id: 'unarmed_starter_dodge',
    name: 'Esquiva Marcial',
    description: 'Deslocamento evasivo rápido que preserva a cadência do combo.',
    tier: 'starter',
    category: 'dodge',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de mobilidade.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },
  unarmed_starter_counter: {
    id: 'unarmed_starter_counter',
    name: 'Contra-Ataque Básico',
    description: 'Golpe rápido de resposta imediata ao defender um ataque frontal.',
    tier: 'starter',
    category: 'counter',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de defesa e resposta.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },
  unarmed_starter_aerial_kick: {
    id: 'unarmed_starter_aerial_kick',
    name: 'Chute Descendente',
    description: 'Golpe aéreo simples em queda com continuação fluida ao aterrissar.',
    tier: 'starter',
    category: 'aerial',
    implemented: true,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'starter',
      summary: 'Conhecimento inicial de mobilidade aérea.',
      prerequisiteIds: [],
    },
    futureStaminaCost: 0,
  },

  // Intermediate Learnable Techniques (Z / X / C Special Slots)
  unarmed_powerful_hook: {
    id: 'unarmed_powerful_hook',
    name: 'Gancho Poderoso',
    description: 'Uppercut concentrado capaz de quebrar postura e abalar inimigos leves e médios.',
    tier: 'intermediate',
    category: 'special',
    implemented: true,
    defaultSlot: 'z',
    slotCompatibility: ['z', 'x'],
    unlockRequirement: {
      source: 'trainer',
      summary: 'Aprendido com instrutores de Pedralva ou após 12 acertos marciais.',
      prerequisiteIds: ['unarmed_starter_combo'],
      minPracticeHits: 12,
      trainerCoinCost: 25,
    },
    futureStaminaCost: 14,
    specialSpec: {
      id: 'unarmed_powerful_hook',
      name: 'Gancho Poderoso',
      iconId: 'unarmed_hook',
      activationMode: 'instant',
      animationStyle: 'powerful_hook',
      hitboxShape: 'arc',
      windup: 0.11,
      activeDuration: 0.12,
      recovery: 0.22,
      cooldown: 3.8,
      range: 2.05,
      halfArcRad: (76 * Math.PI) / 180,
      thrustHalfWidth: 0,
      damage: 22,
      knockback: 5.4,
      poiseDamage: 2.8,
      windupMoveScale: 0.48,
      recoveryMoveScale: 0.65,
      lungeSpeed: 4.6,
      interruptsWindup: true,
      futureStaminaCost: 14,
    },
  },
  unarmed_spinning_kick: {
    id: 'unarmed_spinning_kick',
    name: 'Chute Giratório',
    description: 'Varredura circular ampla que atinge múltiplos inimigos ao redor.',
    tier: 'intermediate',
    category: 'special',
    implemented: true,
    defaultSlot: 'x',
    slotCompatibility: ['x', 'z'],
    unlockRequirement: {
      source: 'trainer',
      summary: 'Aprendido com mestres de combate ou após 20 acertos marciais.',
      prerequisiteIds: ['unarmed_starter_front_kick'],
      minPracticeHits: 20,
      trainerCoinCost: 35,
    },
    futureStaminaCost: 18,
    specialSpec: {
      id: 'unarmed_spinning_kick',
      name: 'Chute Giratório',
      iconId: 'unarmed_spin_kick',
      activationMode: 'instant',
      animationStyle: 'spinning_kick',
      hitboxShape: 'arc',
      windup: 0.14,
      activeDuration: 0.15,
      recovery: 0.28,
      cooldown: 5.2,
      range: 2.4,
      halfArcRad: (155 * Math.PI) / 180,
      thrustHalfWidth: 0,
      damage: 25,
      knockback: 6.8,
      poiseDamage: 2.6,
      windupMoveScale: 0.42,
      recoveryMoveScale: 0.62,
      lungeSpeed: 3.2,
      interruptsWindup: false,
      futureStaminaCost: 18,
    },
  },
  unarmed_knee_strike: {
    id: 'unarmed_knee_strike',
    name: 'Joelhada',
    description: 'Avanço curto de altíssima velocidade focado em interromper golpes inimigos.',
    tier: 'intermediate',
    category: 'special',
    implemented: true,
    defaultSlot: 'z',
    slotCompatibility: ['z', 'x'],
    unlockRequirement: {
      source: 'discovery',
      summary: 'Descoberta em ruínas/pergaminhos ou treino corporal.',
      prerequisiteIds: ['unarmed_starter_combo'],
      minPracticeHits: 16,
      trainerCoinCost: 30,
    },
    futureStaminaCost: 12,
    specialSpec: {
      id: 'unarmed_knee_strike',
      name: 'Joelhada',
      iconId: 'unarmed_knee',
      activationMode: 'instant',
      animationStyle: 'knee_strike',
      hitboxShape: 'thrust',
      windup: 0.055,
      activeDuration: 0.1,
      recovery: 0.18,
      cooldown: 3.4,
      range: 1.95,
      halfArcRad: (32 * Math.PI) / 180,
      thrustHalfWidth: 0.6,
      damage: 19,
      knockback: 3.4,
      poiseDamage: 3.1,
      windupMoveScale: 0.56,
      recoveryMoveScale: 0.72,
      lungeSpeed: 8.2,
      interruptsWindup: true,
      futureStaminaCost: 12,
    },
  },
  unarmed_charged_punch: {
    id: 'unarmed_charged_punch',
    name: 'Soco Carregado',
    description: 'Concentra força no punho ao segurar [C] para liberar um impacto devastador.',
    tier: 'intermediate',
    category: 'special',
    implemented: true,
    defaultSlot: 'c',
    slotCompatibility: ['c'],
    unlockRequirement: {
      source: 'mastery',
      summary: 'Dominado pela prática contínua ou treinamento avançado em Pedralva.',
      prerequisiteIds: ['unarmed_powerful_hook'],
      minPracticeHits: 28,
      trainerCoinCost: 45,
    },
    futureStaminaCost: 24,
    specialSpec: {
      id: 'unarmed_charged_punch',
      name: 'Soco Carregado',
      iconId: 'unarmed_charged_punch',
      activationMode: 'chargeable',
      chargeConfig: {
        minChargeTime: 0.14,
        maxChargeTime: 0.95,
        minDamageScale: 0.85,
        maxDamageScale: 1.9,
        minRangeScale: 0.95,
        maxRangeScale: 1.38,
        minAoeScale: 1.0,
        maxAoeScale: 1.25,
        minDurationScale: 1.0,
        maxDurationScale: 1.15,
        speedScale: 1.25,
        moveScaleWhileCharging: 0.54,
        cancelStartsCooldown: false,
      },
      animationStyle: 'charged_punch',
      hitboxShape: 'thrust',
      windup: 0.14,
      activeDuration: 0.13,
      recovery: 0.34,
      cooldown: 7.0,
      range: 2.15,
      halfArcRad: (40 * Math.PI) / 180,
      thrustHalfWidth: 0.68,
      damage: 28,
      knockback: 7.8,
      poiseDamage: 3.6,
      windupMoveScale: 0.32,
      recoveryMoveScale: 0.48,
      lungeSpeed: 5.8,
      interruptsWindup: true,
      futureStaminaCost: 24,
    },
  },
  unarmed_body_charge: {
    id: 'unarmed_body_charge',
    name: 'Investida Corporal',
    description: 'Arremetida com o ombro que fecha distância rapidamente e empurra adversários.',
    tier: 'intermediate',
    category: 'special',
    implemented: true,
    defaultSlot: 'x',
    slotCompatibility: ['x', 'c', 'z'],
    unlockRequirement: {
      source: 'discovery',
      summary: 'Descoberta pelo mundo ou aprendizado com mestres.',
      prerequisiteIds: ['unarmed_starter_dodge'],
      minPracticeHits: 24,
      trainerCoinCost: 40,
    },
    futureStaminaCost: 20,
    specialSpec: {
      id: 'unarmed_body_charge',
      name: 'Investida Corporal',
      iconId: 'unarmed_body_charge',
      activationMode: 'instant',
      animationStyle: 'body_charge',
      hitboxShape: 'thrust',
      windup: 0.08,
      activeDuration: 0.16,
      recovery: 0.25,
      cooldown: 5.8,
      range: 2.25,
      halfArcRad: (38 * Math.PI) / 180,
      thrustHalfWidth: 0.74,
      damage: 23,
      knockback: 8.6,
      poiseDamage: 3.3,
      windupMoveScale: 0.44,
      recoveryMoveScale: 0.58,
      lungeSpeed: 12.2,
      interruptsWindup: true,
      futureStaminaCost: 20,
    },
  },

  // Future Advanced Technique Hooks (Prepared architecture — not active until future milestone)
  unarmed_adv_long_combo: {
    id: 'unarmed_adv_long_combo',
    name: 'Cadência do Mestre (7 Golpes)',
    description: 'Expande combos desarmados com transições avançadas de punho e chute.',
    tier: 'advanced_hook',
    category: 'combo',
    implemented: false,
    defaultSlot: null,
    slotCompatibility: [],
    unlockRequirement: {
      source: 'mastery',
      summary: 'Requer mestre avançado de artes marciais.',
      prerequisiteIds: ['unarmed_powerful_hook', 'unarmed_spinning_kick'],
    },
    futureStaminaCost: 0,
  },
  unarmed_adv_special_counter: {
    id: 'unarmed_adv_special_counter',
    name: 'Contra-Ataque Implacável',
    description: 'Aparada avançada que projeta o oponente para trás e quebra postura pesada.',
    tier: 'advanced_hook',
    category: 'counter',
    implemented: false,
    defaultSlot: null,
    slotCompatibility: ['z'],
    unlockRequirement: {
      source: 'trainer',
      summary: 'Técnica futura ensinada por Mestres de Combate.',
      prerequisiteIds: ['unarmed_starter_counter', 'unarmed_knee_strike'],
    },
    futureStaminaCost: 18,
  },
  unarmed_adv_interrupt_palm: {
    id: 'unarmed_adv_interrupt_palm',
    name: 'Palma Disruptora',
    description: 'Golpe preciso focado em cancelar preparações pesadas e escudos.',
    tier: 'advanced_hook',
    category: 'special',
    implemented: false,
    defaultSlot: null,
    slotCompatibility: ['z', 'x'],
    unlockRequirement: {
      source: 'discovery',
      summary: 'Técnica futura encontrada em santuários marciais.',
      prerequisiteIds: ['unarmed_knee_strike'],
    },
    futureStaminaCost: 16,
  },
  unarmed_adv_high_impact_palm: {
    id: 'unarmed_adv_high_impact_palm',
    name: 'Onda de Impacto Interno',
    description: 'Golpe de altíssimo impacto capaz de atravessar defesas pesadas.',
    tier: 'advanced_hook',
    category: 'special',
    implemented: false,
    defaultSlot: null,
    slotCompatibility: ['c'],
    unlockRequirement: {
      source: 'mastery',
      summary: 'Técnica futura de alto impacto.',
      prerequisiteIds: ['unarmed_charged_punch'],
    },
    futureStaminaCost: 30,
  },
  unarmed_adv_aerial_combo: {
    id: 'unarmed_adv_aerial_combo',
    name: 'Tempestade Aérea',
    description: 'Sequência de chutes no ar seguida de queda sísmica.',
    tier: 'advanced_hook',
    category: 'aerial',
    implemented: false,
    defaultSlot: null,
    slotCompatibility: ['x', 'c'],
    unlockRequirement: {
      source: 'trainer',
      summary: 'Combinação aérea futura.',
      prerequisiteIds: ['unarmed_starter_aerial_kick', 'unarmed_spinning_kick'],
    },
    futureStaminaCost: 22,
  },
};

export function createInitialUnarmedProgressionState(): UnarmedProgressionState {
  return {
    unlockedIds: [...STARTER_UNARMED_TECHNIQUE_IDS],
    equippedSlots: {
      z: null,
      x: null,
      c: null,
    },
    practiceHits: 0,
    masteryPoints: 0,
    discoveredScrollIds: [],
  };
}

export function getUnarmedTechniqueDef(id: string | null | undefined): UnarmedTechniqueDef | null {
  if (!id) return null;
  return UNARMED_TECHNIQUE_CATALOG[id] ?? null;
}

export function hasUnlockedUnarmedTechnique(
  state: UnarmedProgressionState,
  techId: string,
): boolean {
  return state.unlockedIds.includes(techId);
}

export function arePrerequisitesMet(
  state: UnarmedProgressionState,
  techId: string,
): boolean {
  const def = getUnarmedTechniqueDef(techId);
  if (!def) return false;
  return def.unlockRequirement.prerequisiteIds.every((req) => state.unlockedIds.includes(req));
}

export function getEquippedUnarmedSpecialForSlot(
  state: UnarmedProgressionState,
  key: SpecialAttackKey,
): UnarmedTechniqueDef | null {
  const techId = state.equippedSlots[key];
  if (!techId) return null;
  if (!hasUnlockedUnarmedTechnique(state, techId)) return null;
  const def = getUnarmedTechniqueDef(techId);
  if (!def || !def.implemented || !def.specialSpec) return null;
  if (!def.slotCompatibility.includes(key)) return null;
  return def;
}

export function canUseUnarmedSpecialKey(
  state: UnarmedProgressionState,
  key: SpecialAttackKey,
): boolean {
  return getEquippedUnarmedSpecialForSlot(state, key) !== null;
}

export function getUnarmedSpecialSpecForSlot(
  state: UnarmedProgressionState,
  key: SpecialAttackKey,
): UnarmedSpecialSpec | null {
  return getEquippedUnarmedSpecialForSlot(state, key)?.specialSpec ?? null;
}

export function assignUnarmedTechniqueToSlot(
  state: UnarmedProgressionState,
  key: SpecialAttackKey,
  techId: string | null,
): { ok: boolean; message: string } {
  if (techId === null) {
    state.equippedSlots[key] = null;
    return { ok: true, message: `Slot ${key.toUpperCase()} esvaziado.` };
  }
  const def = getUnarmedTechniqueDef(techId);
  if (!def || !def.implemented || !def.specialSpec) {
    return { ok: false, message: 'Técnica indisponível para slot especial.' };
  }
  if (!hasUnlockedUnarmedTechnique(state, techId)) {
    return { ok: false, message: `Técnica "${def.name}" ainda não desbloqueada.` };
  }
  if (!def.slotCompatibility.includes(key)) {
    return { ok: false, message: `"${def.name}" não é compatível com o slot ${key.toUpperCase()}.` };
  }
  // Ensure same technique is not duplicated on multiple Z/X/C keys simultaneously
  for (const otherKey of ['z', 'x', 'c'] as const) {
    if (otherKey !== key && state.equippedSlots[otherKey] === techId) {
      state.equippedSlots[otherKey] = null;
    }
  }
  state.equippedSlots[key] = techId;
  return { ok: true, message: `${def.name} equipada em [${key.toUpperCase()}].` };
}

export interface UnarmedUnlockResult {
  unlocked: boolean;
  alreadyUnlocked: boolean;
  autoEquippedSlot: SpecialAttackKey | null;
  technique: UnarmedTechniqueDef | null;
  message: string;
}

export function unlockUnarmedTechnique(
  state: UnarmedProgressionState,
  techId: string,
  autoEquip = true,
): UnarmedUnlockResult {
  const def = getUnarmedTechniqueDef(techId);
  if (!def) {
    return {
      unlocked: false,
      alreadyUnlocked: false,
      autoEquippedSlot: null,
      technique: null,
      message: 'Técnica desconhecida.',
    };
  }
  if (!def.implemented) {
    return {
      unlocked: false,
      alreadyUnlocked: false,
      autoEquippedSlot: null,
      technique: def,
      message: `${def.name} está reservada para maestria futura.`,
    };
  }
  if (state.unlockedIds.includes(techId)) {
    return {
      unlocked: false,
      alreadyUnlocked: true,
      autoEquippedSlot: null,
      technique: def,
      message: `${def.name} já foi aprendida.`,
    };
  }
  if (!arePrerequisitesMet(state, techId)) {
    return {
      unlocked: false,
      alreadyUnlocked: false,
      autoEquippedSlot: null,
      technique: def,
      message: `Pré-requisitos pendentes para ${def.name}.`,
    };
  }

  state.unlockedIds.push(techId);
  let autoEquippedSlot: SpecialAttackKey | null = null;

  if (autoEquip && def.specialSpec) {
    const preferredOrder: SpecialAttackKey[] = [];
    if (def.defaultSlot) preferredOrder.push(def.defaultSlot);
    for (const k of def.slotCompatibility) {
      if (!preferredOrder.includes(k)) preferredOrder.push(k);
    }
    for (const k of preferredOrder) {
      if (!state.equippedSlots[k]) {
        state.equippedSlots[k] = def.id;
        autoEquippedSlot = k;
        break;
      }
    }
  }

  return {
    unlocked: true,
    alreadyUnlocked: false,
    autoEquippedSlot,
    technique: def,
    message: autoEquippedSlot
      ? `Nova técnica aprendida: ${def.name} [${autoEquippedSlot.toUpperCase()}]!`
      : `Nova técnica aprendida: ${def.name}!`,
  };
}

/**
 * Combat practice progression hook: records unarmed combat hits and automatically teaches
 * eligible practice-based intermediate martial techniques when thresholds are reached.
 */
export function recordUnarmedPracticeHit(
  state: UnarmedProgressionState,
  hitCount = 1,
): UnarmedUnlockResult[] {
  if (hitCount <= 0) return [];
  state.practiceHits += Math.floor(hitCount);
  const newlyUnlocked: UnarmedUnlockResult[] = [];
  for (const def of Object.values(UNARMED_TECHNIQUE_CATALOG)) {
    if (!def.implemented || def.tier !== 'intermediate') continue;
    if (hasUnlockedUnarmedTechnique(state, def.id)) continue;
    const minHits = def.unlockRequirement.minPracticeHits;
    if (typeof minHits === 'number' && state.practiceHits >= minHits && arePrerequisitesMet(state, def.id)) {
      const res = unlockUnarmedTechnique(state, def.id, true);
      if (res.unlocked) {
        newlyUnlocked.push(res);
      }
    }
  }
  return newlyUnlocked;
}

/**
 * Trainer / Master NPC integration hook: evaluates and learns a technique in exchange for coins
 * (without hardcoding UI or bypassing prerequisites).
 */
export function learnTechniqueFromTrainer(
  state: UnarmedProgressionState,
  techId: string,
  playerCoins: number,
): {
  ok: boolean;
  coinsRemaining: number;
  autoEquippedSlot: SpecialAttackKey | null;
  message: string;
} {
  const def = getUnarmedTechniqueDef(techId);
  if (!def || !def.implemented) {
    return { ok: false, coinsRemaining: playerCoins, autoEquippedSlot: null, message: 'Técnica indisponível.' };
  }
  if (hasUnlockedUnarmedTechnique(state, techId)) {
    return { ok: false, coinsRemaining: playerCoins, autoEquippedSlot: null, message: 'Técnica já aprendida.' };
  }
  if (!arePrerequisitesMet(state, techId)) {
    return {
      ok: false,
      coinsRemaining: playerCoins,
      autoEquippedSlot: null,
      message: 'Domine as técnicas anteriores primeiro.',
    };
  }
  const cost = def.unlockRequirement.trainerCoinCost ?? 0;
  if (playerCoins < cost) {
    return {
      ok: false,
      coinsRemaining: playerCoins,
      autoEquippedSlot: null,
      message: `Moedas insuficientes (${cost} necessárias).`,
    };
  }
  const res = unlockUnarmedTechnique(state, techId, true);
  if (!res.unlocked) {
    return { ok: false, coinsRemaining: playerCoins, autoEquippedSlot: null, message: res.message };
  }
  return {
    ok: true,
    coinsRemaining: Math.max(0, playerCoins - cost),
    autoEquippedSlot: res.autoEquippedSlot,
    message: res.message,
  };
}

/**
 * World discovery integration hook (scrolls, shrines, ruins).
 */
export function discoverUnarmedScroll(
  state: UnarmedProgressionState,
  scrollId: string,
  techId: string,
): UnarmedUnlockResult {
  if (!state.discoveredScrollIds.includes(scrollId)) {
    state.discoveredScrollIds.push(scrollId);
  }
  return unlockUnarmedTechnique(state, techId, true);
}

export function serializeUnarmedProgression(
  state: UnarmedProgressionState,
): SerializedUnarmedProgressionState {
  return {
    unlockedIds: [...state.unlockedIds],
    equippedSlots: {
      z: state.equippedSlots.z,
      x: state.equippedSlots.x,
      c: state.equippedSlots.c,
    },
    practiceHits: Math.max(0, Math.floor(state.practiceHits)),
    masteryPoints: Math.max(0, Math.floor(state.masteryPoints)),
    discoveredScrollIds: [...state.discoveredScrollIds],
  };
}

export function sanitizeUnarmedProgressionState(raw: unknown): UnarmedProgressionState {
  const base = createInitialUnarmedProgressionState();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const r = raw as Record<string, unknown>;
  const unlockedSet = new Set<string>(STARTER_UNARMED_TECHNIQUE_IDS);
  if (Array.isArray(r.unlockedIds)) {
    for (const entry of r.unlockedIds) {
      if (typeof entry === 'string') {
        const def = getUnarmedTechniqueDef(entry);
        if (def && def.implemented) {
          unlockedSet.add(def.id);
        }
      }
    }
  }
  base.unlockedIds = Array.from(unlockedSet);

  if (r.equippedSlots && typeof r.equippedSlots === 'object') {
    const slots = r.equippedSlots as Record<string, unknown>;
    const used = new Set<string>();
    for (const key of ['z', 'x', 'c'] as const) {
      const candidate = slots[key];
      if (typeof candidate !== 'string' || !unlockedSet.has(candidate) || used.has(candidate)) {
        base.equippedSlots[key] = null;
        continue;
      }
      const def = getUnarmedTechniqueDef(candidate);
      if (def && def.implemented && def.specialSpec && def.slotCompatibility.includes(key)) {
        base.equippedSlots[key] = def.id;
        used.add(def.id);
      } else {
        base.equippedSlots[key] = null;
      }
    }
  }

  base.practiceHits =
    typeof r.practiceHits === 'number' && Number.isFinite(r.practiceHits)
      ? Math.max(0, Math.floor(r.practiceHits))
      : 0;
  base.masteryPoints =
    typeof r.masteryPoints === 'number' && Number.isFinite(r.masteryPoints)
      ? Math.max(0, Math.floor(r.masteryPoints))
      : 0;

  if (Array.isArray(r.discoveredScrollIds)) {
    const scrolls = new Set<string>();
    for (const s of r.discoveredScrollIds) {
      if (typeof s === 'string' && s.length > 0) scrolls.add(s);
    }
    base.discoveredScrollIds = Array.from(scrolls);
  }

  return base;
}
