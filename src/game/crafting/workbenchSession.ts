import { GameEnvironmentConfig } from '../core/environmentConfig';
import {
  addItemToBackpack,
  canFitItemInBackpack,
  consumeItemFromInventory,
  countItemInInventory,
  EquipmentInventoryState,
} from '../equipment/equipmentSystem';
import { getItemDefinition } from '../inventory/itemRegistry';
import {
  CRAFTING_OPERATIONS,
  CraftingOperationVerb,
  matchWorkbenchRecipeFromPlacedCounts,
  WorkbenchRecipeDef,
} from './craftingOperations';

export const WORKBENCH_WORK_SLOT_COUNT = 3;
export const WORKBENCH_INTERACT_RANGE = 3.5;

export interface WorkbenchStationRecord {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  chunkX: number;
  chunkZ: number;
}

export interface WorkbenchWorkSlot {
  itemId: string;
  quantity: number;
}

export type WorkbenchSessionPhase =
  | 'idle'
  | 'entering'
  | 'manipulating'
  | 'executing_operation'
  | 'output_ready'
  | 'exiting';

export type WorkbenchHandActionMode =
  | 'rest'
  | 'reach_tray'
  | 'carry'
  | 'place_slot'
  | 'operate_tool'
  | 'collect_output';

export interface WorkbenchHandMotionState {
  mode: WorkbenchHandActionMode;
  targetSlotIndex: number;
  targetItemId: string | null;
  timer: number;
  duration: number;
}

export interface WorkbenchOutputPending {
  recipeId: string;
  itemId: string;
  itemName: string;
  quantity: number;
}

export interface WorkbenchSessionState {
  active: boolean;
  phase: WorkbenchSessionPhase;
  station: WorkbenchStationRecord | null;
  grabbedItemId: string | null;
  workSlots: [WorkbenchWorkSlot | null, WorkbenchWorkSlot | null, WorkbenchWorkSlot | null];
  matchedRecipe: WorkbenchRecipeDef | null;
  activeOperation: CraftingOperationVerb | null;
  operationProgress: number;
  operationStrikeIndex: number;
  outputPending: WorkbenchOutputPending | null;
  statusMessage: string | null;
  statusTimer: number;
  cameraBlend: number;
  handMotion: WorkbenchHandMotionState;
  version: number;
}

export interface WorkbenchSupplyEntry {
  itemId: string;
  name: string;
  availableCount: number;
}

export const WORKBENCH_CRAFTABLE_MATERIAL_IDS: readonly string[] = [
  'wood_timber',
  'raw_iron',
  'forged_stone',
  'coal',
  'arcane_shard',
];

export function createInitialWorkbenchSession(): WorkbenchSessionState {
  return {
    active: false,
    phase: 'idle',
    station: null,
    grabbedItemId: null,
    workSlots: [null, null, null],
    matchedRecipe: null,
    activeOperation: null,
    operationProgress: 0,
    operationStrikeIndex: 0,
    outputPending: null,
    statusMessage: null,
    statusTimer: 0,
    cameraBlend: 0,
    handMotion: {
      mode: 'rest',
      targetSlotIndex: -1,
      targetItemId: null,
      timer: 0,
      duration: 0.25,
    },
    version: 1,
  };
}

/**
 * Computes the character stand position and yaw facing the front of a workbench.
 */
export function computeWorkbenchStandPose(station: WorkbenchStationRecord): {
  x: number;
  y: number;
  z: number;
  yaw: number;
} {
  // Bench front faces +Z in local bench space (rotated by station.yaw)
  const standDist = 0.78;
  const frontX = Math.sin(station.yaw);
  const frontZ = Math.cos(station.yaw);
  return {
    x: station.x + frontX * standDist,
    y: station.y,
    z: station.z + frontZ * standDist,
    // Character faces toward bench center (-front)
    yaw: Math.atan2(-frontX, -frontZ),
  };
}

/**
 * Computes a deterministic physical workbench station just outside the player's
 * normal-world starting spot on solid ground.
 */
export function buildStarterWorkbenchStation(
  spawnX: number,
  spawnZ: number,
  terrainHeightAt: (x: number, z: number) => number,
): WorkbenchStationRecord {
  const bx = spawnX + 4.2;
  const bz = spawnZ - 3.6;
  const by = terrainHeightAt(bx, bz);
  return {
    id: 'workbench_starter_camp',
    name: 'Bancada de Artesão',
    x: bx,
    y: by,
    z: bz,
    yaw: Math.atan2(spawnX - bx, spawnZ - bz),
    chunkX: Math.floor(bx / 16),
    chunkZ: Math.floor(bz / 16),
  };
}

function setWorkbenchStatus(session: WorkbenchSessionState, message: string, duration = 2.6): void {
  session.statusMessage = message;
  session.statusTimer = duration;
  session.version++;
}

export function getStagedMaterialCounts(session: WorkbenchSessionState): Map<string, number> {
  const counts = new Map<string, number>();
  if (session.grabbedItemId) {
    counts.set(session.grabbedItemId, (counts.get(session.grabbedItemId) ?? 0) + 1);
  }
  for (let i = 0; i < session.workSlots.length; i++) {
    const sl = session.workSlots[i];
    if (!sl || sl.quantity <= 0) continue;
    counts.set(sl.itemId, (counts.get(sl.itemId) ?? 0) + sl.quantity);
  }
  return counts;
}

export function getPlacedWorkSlotCounts(session: WorkbenchSessionState): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i < session.workSlots.length; i++) {
    const sl = session.workSlots[i];
    if (!sl || sl.quantity <= 0) continue;
    counts.set(sl.itemId, (counts.get(sl.itemId) ?? 0) + sl.quantity);
  }
  return counts;
}

export function getAvailableWorkbenchSupply(
  session: WorkbenchSessionState,
  inventory: EquipmentInventoryState,
  infiniteResources: boolean,
): WorkbenchSupplyEntry[] {
  const staged = getStagedMaterialCounts(session);
  const out: WorkbenchSupplyEntry[] = [];
  for (let i = 0; i < WORKBENCH_CRAFTABLE_MATERIAL_IDS.length; i++) {
    const itemId = WORKBENCH_CRAFTABLE_MATERIAL_IDS[i];
    const def = getItemDefinition(itemId);
    if (!def) continue;
    const invCount = infiniteResources ? 99 : countItemInInventory(inventory, itemId);
    const remaining = Math.max(0, invCount - (staged.get(itemId) ?? 0));
    if (remaining > 0) {
      out.push({
        itemId,
        name: def.name,
        availableCount: remaining,
      });
    }
  }
  return out;
}

function refreshMatchedRecipe(session: WorkbenchSessionState): void {
  const placed = getPlacedWorkSlotCounts(session);
  session.matchedRecipe = matchWorkbenchRecipeFromPlacedCounts(placed);
}

export function enterWorkbenchSession(
  session: WorkbenchSessionState,
  station: WorkbenchStationRecord,
): void {
  session.active = true;
  session.phase = 'entering';
  session.station = station;
  session.grabbedItemId = null;
  session.workSlots = [null, null, null];
  session.matchedRecipe = null;
  session.activeOperation = null;
  session.operationProgress = 0;
  session.operationStrikeIndex = 0;
  session.outputPending = null;
  session.handMotion = {
    mode: 'rest',
    targetSlotIndex: -1,
    targetItemId: null,
    timer: 0,
    duration: 0.25,
  };
  setWorkbenchStatus(session, 'Pegue um material da bandeja e posicione nos encaixes da bancada.', 3.4);
}

export function grabMaterialFromWorkbenchTray(
  session: WorkbenchSessionState,
  itemId: string,
  inventory: EquipmentInventoryState,
  infiniteResources: boolean,
): { grabbed: boolean; reason?: string } {
  if (!session.active || (session.phase !== 'manipulating' && session.phase !== 'entering')) {
    return { grabbed: false, reason: 'Bancada ocupada no momento.' };
  }
  if (session.outputPending) {
    return { grabbed: false, reason: 'Recolha o item fabricado antes de iniciar outra peça.' };
  }
  const available = getAvailableWorkbenchSupply(session, inventory, infiniteResources);
  const entry = available.find((e) => e.itemId === itemId);
  if (!entry || entry.availableCount <= 0) {
    setWorkbenchStatus(session, 'Material insuficiente no inventário.');
    return { grabbed: false, reason: 'Material insuficiente.' };
  }
  session.grabbedItemId = itemId;
  session.phase = 'manipulating';
  session.handMotion = {
    mode: 'reach_tray',
    targetSlotIndex: -1,
    targetItemId: itemId,
    timer: 0,
    duration: 0.26,
  };
  setWorkbenchStatus(session, `Segurando ${entry.name} — clique em um encaixe da bancada.`, 2.4);
  return { grabbed: true };
}

export function interactWithWorkbenchWorkSlot(
  session: WorkbenchSessionState,
  slotIndex: number,
  inventory: EquipmentInventoryState,
  infiniteResources: boolean,
): { changed: boolean; action: 'placed' | 'picked' | 'rejected'; reason?: string } {
  if (
    !session.active ||
    (session.phase !== 'manipulating' && session.phase !== 'entering') ||
    slotIndex < 0 ||
    slotIndex >= WORKBENCH_WORK_SLOT_COUNT
  ) {
    return { changed: false, action: 'rejected', reason: 'Encaixe indisponível.' };
  }
  if (session.outputPending) {
    return { changed: false, action: 'rejected', reason: 'Recolha o item pronto primeiro.' };
  }

  const existing = session.workSlots[slotIndex];

  // If holding a material in hand -> place 1 unit into slot
  if (session.grabbedItemId) {
    const heldId = session.grabbedItemId;
    if (existing && existing.itemId !== heldId) {
      setWorkbenchStatus(session, 'Este encaixe já contém outro material. Use outro espaço ou retire-o.');
      return { changed: false, action: 'rejected', reason: 'Material diferente no encaixe.' };
    }
    const maxSlotStack = 12;
    if (existing && existing.quantity >= maxSlotStack) {
      setWorkbenchStatus(session, 'Limite deste encaixe atingido.');
      return { changed: false, action: 'rejected', reason: 'Encaixe cheio.' };
    }

    // Double-check inventory availability before committing placement
    const staged = getStagedMaterialCounts(session);
    const invTotal = infiniteResources ? 99 : countItemInInventory(inventory, heldId);
    if ((staged.get(heldId) ?? 0) > invTotal) {
      session.grabbedItemId = null;
      return { changed: false, action: 'rejected', reason: 'Sem unidades extras no inventário.' };
    }

    session.workSlots[slotIndex] = {
      itemId: heldId,
      quantity: (existing?.quantity ?? 0) + 1,
    };
    session.grabbedItemId = null;
    session.phase = 'manipulating';
    session.handMotion = {
      mode: 'place_slot',
      targetSlotIndex: slotIndex,
      targetItemId: heldId,
      timer: 0,
      duration: 0.24,
    };
    refreshMatchedRecipe(session);
    if (session.matchedRecipe) {
      const op = CRAFTING_OPERATIONS[session.matchedRecipe.operationVerb];
      const outName = getItemDefinition(session.matchedRecipe.outputItemId)?.name ?? session.matchedRecipe.outputItemId;
      setWorkbenchStatus(session, `Receita pronta: ${outName} — [${op.label}]`, 3.2);
    } else {
      const defName = getItemDefinition(heldId)?.name ?? heldId;
      setWorkbenchStatus(session, `${defName} posicionado no encaixe ${slotIndex + 1}.`, 2.0);
    }
    return { changed: true, action: 'placed' };
  }

  // Hand is empty: remove 1 unit from clicked slot back to hand/supply
  if (!existing || existing.quantity <= 0) {
    setWorkbenchStatus(session, 'Pegue um material da bandeja antes de posicionar aqui.');
    return { changed: false, action: 'rejected', reason: 'Mão vazia e encaixe vazio.' };
  }

  if (existing.quantity <= 1) {
    session.workSlots[slotIndex] = null;
  } else {
    session.workSlots[slotIndex] = {
      itemId: existing.itemId,
      quantity: existing.quantity - 1,
    };
  }
  session.phase = 'manipulating';
  session.handMotion = {
    mode: 'place_slot',
    targetSlotIndex: slotIndex,
    targetItemId: existing.itemId,
    timer: 0,
    duration: 0.22,
  };
  refreshMatchedRecipe(session);
  const defName = getItemDefinition(existing.itemId)?.name ?? existing.itemId;
  setWorkbenchStatus(session, `${defName} recolhido do encaixe ${slotIndex + 1}.`, 2.0);
  return { changed: true, action: 'picked' };
}

export function startWorkbenchCraftingOperation(
  session: WorkbenchSessionState,
  inventory: EquipmentInventoryState,
  environment: Pick<GameEnvironmentConfig, 'infiniteBuildingResources'>,
): { started: boolean; reason?: string } {
  if (!session.active || (session.phase !== 'manipulating' && session.phase !== 'entering')) {
    return { started: false, reason: 'Bancada indisponível.' };
  }
  if (session.outputPending) {
    return { started: false, reason: 'Recolha o item fabricado primeiro.' };
  }
  if (session.grabbedItemId) {
    setWorkbenchStatus(session, 'Solte ou encaixe o material da mão antes de fabricar.');
    return { started: false, reason: 'Material ainda na mão.' };
  }

  refreshMatchedRecipe(session);
  const recipe = session.matchedRecipe;
  if (!recipe) {
    const placedCount = getPlacedWorkSlotCounts(session).size;
    const msg =
      placedCount === 0
        ? 'Posicione materiais nos encaixes da bancada primeiro.'
        : 'Combinação inválida na bancada — nenhuma receita corresponde aos materiais.';
    setWorkbenchStatus(session, msg, 2.8);
    return { started: false, reason: msg };
  }

  const infinite = Boolean(environment.infiniteBuildingResources);
  if (!infinite) {
    for (let i = 0; i < recipe.ingredients.length; i++) {
      const ing = recipe.ingredients[i];
      if (countItemInInventory(inventory, ing.itemId) < ing.quantity) {
        const msg = 'Recursos insuficientes no inventário.';
        setWorkbenchStatus(session, msg);
        return { started: false, reason: msg };
      }
    }
    if (!canFitItemInBackpack(inventory, recipe.outputItemId, recipe.outputQuantity)) {
      const msg = 'Mochila cheia — libere espaço antes de fabricar!';
      setWorkbenchStatus(session, msg, 3.0);
      return { started: false, reason: msg };
    }
  }

  const opSpec = CRAFTING_OPERATIONS[recipe.operationVerb];
  session.phase = 'executing_operation';
  session.activeOperation = recipe.operationVerb;
  session.operationProgress = 0;
  session.operationStrikeIndex = 0;
  session.handMotion = {
    mode: 'operate_tool',
    targetSlotIndex: 1,
    targetItemId: recipe.outputItemId,
    timer: 0,
    duration: opSpec.durationSeconds,
  };
  setWorkbenchStatus(session, `${opSpec.label}...`, opSpec.durationSeconds + 0.4);
  return { started: true };
}

export interface WorkbenchStepEvents {
  strikeTriggered: CraftingOperationVerb | null;
  craftCompleted: WorkbenchOutputPending | null;
  craftFailedReason: string | null;
}

export function stepWorkbenchSession(
  session: WorkbenchSessionState,
  dt: number,
  inventory: EquipmentInventoryState,
  environment: Pick<GameEnvironmentConfig, 'infiniteBuildingResources'>,
): WorkbenchStepEvents {
  const events: WorkbenchStepEvents = {
    strikeTriggered: null,
    craftCompleted: null,
    craftFailedReason: null,
  };
  if (!session.active && session.phase === 'idle') {
    session.cameraBlend = Math.max(0, session.cameraBlend - dt * 4.5);
    return events;
  }

  if (session.statusTimer > 0) {
    session.statusTimer = Math.max(0, session.statusTimer - dt);
    if (session.statusTimer <= 0) {
      session.statusMessage = null;
    }
  }

  if (session.phase === 'exiting') {
    session.cameraBlend = Math.max(0, session.cameraBlend - dt * 5.2);
    if (session.cameraBlend <= 0.001) {
      session.active = false;
      session.phase = 'idle';
      session.station = null;
      session.cameraBlend = 0;
      session.version++;
    }
    return events;
  }

  session.cameraBlend = Math.min(1, session.cameraBlend + dt * 5.0);
  if (session.phase === 'entering' && session.cameraBlend >= 0.995) {
    session.phase = 'manipulating';
    session.version++;
  }

  // Advance hand sub-motion
  if (session.handMotion.mode !== 'rest' && session.handMotion.mode !== 'operate_tool') {
    session.handMotion.timer += dt;
    if (session.handMotion.timer >= session.handMotion.duration) {
      session.handMotion.timer = session.handMotion.duration;
      session.handMotion.mode = session.grabbedItemId ? 'carry' : 'rest';
    }
  }

  if (session.phase === 'executing_operation' && session.activeOperation && session.matchedRecipe) {
    const opSpec = CRAFTING_OPERATIONS[session.activeOperation];
    const dur = Math.max(0.25, opSpec.durationSeconds);
    session.operationProgress = Math.min(1, session.operationProgress + dt / dur);
    session.handMotion.timer = session.operationProgress * dur;

    const targetStrike = Math.min(
      opSpec.strikeCount,
      Math.floor(session.operationProgress * opSpec.strikeCount) + 1,
    );
    if (targetStrike > session.operationStrikeIndex && session.operationProgress < 1) {
      session.operationStrikeIndex = targetStrike;
      events.strikeTriggered = session.activeOperation;
    }

    if (session.operationProgress >= 1) {
      const recipe = session.matchedRecipe;
      const infinite = Boolean(environment.infiniteBuildingResources);

      if (!infinite) {
        if (!canFitItemInBackpack(inventory, recipe.outputItemId, recipe.outputQuantity)) {
          session.phase = 'manipulating';
          session.activeOperation = null;
          session.operationProgress = 0;
          session.handMotion.mode = 'rest';
          const reason = 'Mochila cheia — materiais preservados.';
          setWorkbenchStatus(session, reason);
          events.craftFailedReason = reason;
          return events;
        }
        // Verify all ingredients exist, then consume atomically
        for (let i = 0; i < recipe.ingredients.length; i++) {
          const ing = recipe.ingredients[i];
          if (countItemInInventory(inventory, ing.itemId) < ing.quantity) {
            session.phase = 'manipulating';
            session.activeOperation = null;
            session.operationProgress = 0;
            session.handMotion.mode = 'rest';
            const reason = 'Faltam materiais para concluir a fabricação.';
            setWorkbenchStatus(session, reason);
            events.craftFailedReason = reason;
            return events;
          }
        }
        for (let i = 0; i < recipe.ingredients.length; i++) {
          const ing = recipe.ingredients[i];
          consumeItemFromInventory(inventory, ing.itemId, ing.quantity);
        }
      }

      const outName = getItemDefinition(recipe.outputItemId)?.name ?? recipe.outputItemId;
      const pending: WorkbenchOutputPending = {
        recipeId: recipe.id,
        itemId: recipe.outputItemId,
        itemName: outName,
        quantity: recipe.outputQuantity,
      };
      session.workSlots = [null, null, null];
      session.matchedRecipe = null;
      session.activeOperation = null;
      session.operationProgress = 0;
      session.outputPending = pending;
      session.phase = 'output_ready';
      session.handMotion = {
        mode: 'collect_output',
        targetSlotIndex: -1,
        targetItemId: pending.itemId,
        timer: 0,
        duration: 0.28,
      };
      setWorkbenchStatus(session, `${outName} pronto! Clique no item ou pressione [F] para coletar.`, 4.0);
      events.craftCompleted = pending;
    }
  }

  return events;
}

export function collectWorkbenchOutput(
  session: WorkbenchSessionState,
  inventory: EquipmentInventoryState,
): { collected: boolean; itemId?: string; quantity?: number; reason?: string } {
  if (!session.active || session.phase !== 'output_ready' || !session.outputPending) {
    return { collected: false, reason: 'Nenhum item pronto para coleta.' };
  }
  const pending = session.outputPending;
  const addRes = addItemToBackpack(inventory, pending.itemId, pending.quantity);
  if (addRes.added <= 0 || addRes.leftover > 0) {
    setWorkbenchStatus(session, 'Mochila sem espaço livre para coletar o item.');
    return { collected: false, reason: 'Mochila cheia.' };
  }

  session.outputPending = null;
  session.phase = 'manipulating';
  session.handMotion = {
    mode: 'rest',
    targetSlotIndex: -1,
    targetItemId: null,
    timer: 0,
    duration: 0.25,
  };
  setWorkbenchStatus(
    session,
    `${pending.itemName}${pending.quantity > 1 ? ` x${pending.quantity}` : ''} guardado no inventário!`,
    2.6,
  );
  return {
    collected: true,
    itemId: pending.itemId,
    quantity: pending.quantity,
  };
}

/**
 * Cancels and exits the physical workbench cleanly.
 * Any uncrafted materials staged on the bench or held in hand remain untouched in the player's inventory.
 */
export function cancelAndExitWorkbenchSession(
  session: WorkbenchSessionState,
  immediate = false,
): void {
  if (!session.active && session.phase === 'idle') return;
  session.grabbedItemId = null;
  session.workSlots = [null, null, null];
  session.matchedRecipe = null;
  session.activeOperation = null;
  session.operationProgress = 0;
  session.operationStrikeIndex = 0;
  session.outputPending = null;
  session.statusMessage = null;
  session.statusTimer = 0;
  session.handMotion = {
    mode: 'rest',
    targetSlotIndex: -1,
    targetItemId: null,
    timer: 0,
    duration: 0.2,
  };
  if (immediate) {
    session.active = false;
    session.phase = 'idle';
    session.station = null;
    session.cameraBlend = 0;
  } else {
    session.active = false;
    session.phase = 'exiting';
  }
  session.version++;
}
