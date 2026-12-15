import { GameEnvironmentConfig } from '../core/environmentConfig';
import {
  addItemToBackpack,
  BUILDING_BENCH_SLOT_INDEX,
  canFitItemInBackpack,
  EquipmentInventoryState,
  returnOneItemToInventoryPreferHotbar,
  VISIBLE_HOTBAR_SLOT_COUNT,
  withdrawOneFromHotbarSlot,
} from '../equipment/equipmentSystem';
import { getItemDefinition, ITEM_REGISTRY } from '../inventory/itemRegistry';
import {
  CRAFTING_OPERATIONS,
  CraftingOperationVerb,
  matchWorkbenchRecipeFromGrid,
  WorkbenchRecipeDef,
} from './craftingOperations';
import {
  ALL_CRAFTING_STATION_TYPES,
  CraftingStationType,
  DEFAULT_WORKBENCH_STATION_TYPE,
  getCraftingStationDef,
} from './craftingStations';

export const WORKBENCH_GRID_COLS = 3;
export const WORKBENCH_GRID_ROWS = 3;
export const WORKBENCH_WORK_SLOT_COUNT = WORKBENCH_GRID_COLS * WORKBENCH_GRID_ROWS;
export const WORKBENCH_INTERACT_RANGE = 3.5;

export interface WorkbenchStationRecord {
  id: string;
  name: string;
  stationType?: CraftingStationType;
  x: number;
  y: number;
  z: number;
  yaw: number;
  chunkX: number;
  chunkZ: number;
  managedByBuildingManager?: boolean;
}

export interface WorkbenchWorkSlot {
  itemId: string;
  quantity: number;
  sourceHotbarIndices?: number[];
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
  | 'reach_hotbar'
  | 'open_book'
  | 'close_book'
  | 'turn_page_next'
  | 'turn_page_prev'
  | 'select_book_recipe'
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

export interface WorkbenchBookState {
  open: boolean;
  openBlend: number;
  currentPageIndex: number;
  pendingPageIndex: number | null;
  turnDirection: -1 | 0 | 1;
  turnProgress: number;
  selectedGuideRecipeId: string | null;
}

export interface WorkbenchOutputPending {
  recipeId: string;
  itemId: string;
  itemName: string;
  quantity: number;
}

export type WorkbenchGridSlots = [
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
  WorkbenchWorkSlot | null,
];

export interface WorkbenchSessionState {
  active: boolean;
  phase: WorkbenchSessionPhase;
  stationType: CraftingStationType;
  station: WorkbenchStationRecord | null;
  recipeBookOpen: boolean;
  book: WorkbenchBookState;
  grabbedItemId: string | null;
  grabbedSourceHotbarIndex: number | null;
  workSlots: WorkbenchGridSlots;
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

export const WORKBENCH_CRAFTABLE_MATERIAL_IDS: readonly string[] = Object.values(
  ITEM_REGISTRY,
)
  .filter((def) => def.category === 'material')
  .map((def) => def.id);

function createEmptyGridSlots(): WorkbenchGridSlots {
  return [null, null, null, null, null, null, null, null, null];
}

function createInitialBookState(): WorkbenchBookState {
  return {
    open: false,
    openBlend: 0,
    currentPageIndex: 0,
    pendingPageIndex: null,
    turnDirection: 0,
    turnProgress: 0,
    selectedGuideRecipeId: null,
  };
}

export function createInitialWorkbenchSession(): WorkbenchSessionState {
  return {
    active: false,
    phase: 'idle',
    stationType: DEFAULT_WORKBENCH_STATION_TYPE,
    station: null,
    recipeBookOpen: false,
    book: createInitialBookState(),
    grabbedItemId: null,
    grabbedSourceHotbarIndex: null,
    workSlots: createEmptyGridSlots(),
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
 * Calibrated at 0.64m from bench center so both arms comfortably reach all 3×3 grid cells in 1st-person.
 */
export function computeWorkbenchStandPose(station: WorkbenchStationRecord): {
  x: number;
  y: number;
  z: number;
  yaw: number;
} {
  // Bench front faces +Z in local bench space (rotated by station.yaw)
  const standDist = 0.64;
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

export function isSlotIndexActiveForStation(
  slotIndex: number,
  stationType: CraftingStationType = DEFAULT_WORKBENCH_STATION_TYPE,
): boolean {
  if (slotIndex < 0 || slotIndex >= WORKBENCH_WORK_SLOT_COUNT) return false;
  const def = getCraftingStationDef(stationType);
  const r = Math.floor(slotIndex / WORKBENCH_GRID_COLS);
  const c = slotIndex % WORKBENCH_GRID_COLS;
  return r < def.gridRows && c < def.gridCols;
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
    stationType: DEFAULT_WORKBENCH_STATION_TYPE,
    x: bx,
    y: by,
    z: bz,
    yaw: Math.atan2(spawnX - bx, spawnZ - bz),
    chunkX: Math.floor(bx / 16),
    chunkZ: Math.floor(bz / 16),
  };
}

/**
 * Builds the complete starter camp crafting circle with all 7 specialized stations
 * arranged naturally in an open, walkable semicircle facing inward toward camp center.
 */
export function buildStarterCampStations(
  spawnX: number,
  spawnZ: number,
  terrainHeightAt: (x: number, z: number) => number,
  isSpotClear?: (x: number, z: number, radius: number) => boolean,
): WorkbenchStationRecord[] {
  const primary = buildStarterWorkbenchStation(spawnX, spawnZ, terrainHeightAt);
  const campCenterX = spawnX + 2.4;
  const campCenterZ = spawnZ - 1.4;

  // Deterministic offsets forming an ergonomic open workshop ring around starter camp
  const relativeOffsets: Record<CraftingStationType, { dx: number; dz: number; id: string }> = {
    workbench_3x3: { dx: 4.2, dz: -3.6, id: 'workbench_starter_camp' },
    campfire: { dx: 1.5, dz: -3.2, id: 'campfire_starter_camp' },
    forge_hearth: { dx: 6.8, dz: -2.2, id: 'forge_hearth_starter_camp' },
    carpentry_bench: { dx: 6.4, dz: 0.7, id: 'carpentry_bench_starter_camp' },
    tailoring_loom: { dx: 3.9, dz: 2.2, id: 'tailoring_loom_starter_camp' },
    alchemy_table: { dx: 1.1, dz: 1.8, id: 'alchemy_table_starter_camp' },
    engineering_bench: { dx: -0.9, dz: -0.6, id: 'engineering_bench_starter_camp' },
  };

  const placed: WorkbenchStationRecord[] = [];
  for (const stationType of ALL_CRAFTING_STATION_TYPES) {
    const def = getCraftingStationDef(stationType);
    const spec = relativeOffsets[stationType];
    let sx = spawnX + spec.dx;
    let sz = spawnZ + spec.dz;
    let sy = terrainHeightAt(sx, sz);

    const spotValid = (x: number, z: number, y: number): boolean => {
      if (y <= 0.25) return false;
      if (isSpotClear && !isSpotClear(x, z, 1.45)) return false;
      for (const prev of placed) {
        if (Math.hypot(prev.x - x, prev.z - z) < 2.35) return false;
      }
      return true;
    };

    if (!spotValid(sx, sz, sy) && stationType !== 'workbench_3x3') {
      outer: for (let rStep = 1; rStep <= 4; rStep++) {
        const rad = rStep * 1.1;
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * Math.PI * 2;
          const tx = spawnX + spec.dx + Math.cos(ang) * rad;
          const tz = spawnZ + spec.dz + Math.sin(ang) * rad;
          const ty = terrainHeightAt(tx, tz);
          if (spotValid(tx, tz, ty)) {
            sx = tx;
            sz = tz;
            sy = ty;
            break outer;
          }
        }
      }
    } else if (stationType === 'workbench_3x3') {
      sx = primary.x;
      sz = primary.z;
      sy = primary.y;
    }

    placed.push({
      id: spec.id,
      name: def.name,
      stationType,
      x: sx,
      y: sy,
      z: sz,
      yaw:
        stationType === 'workbench_3x3'
          ? primary.yaw
          : Math.atan2(campCenterX - sx, campCenterZ - sz),
      chunkX: Math.floor(sx / 16),
      chunkZ: Math.floor(sz / 16),
    });
  }

  return placed;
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

function refreshMatchedRecipe(session: WorkbenchSessionState): void {
  session.matchedRecipe = matchWorkbenchRecipeFromGrid(session.workSlots, session.stationType);
}

export function setWorkbenchRecipeBookOpen(session: WorkbenchSessionState, open: boolean): void {
  if (!session.active) return;
  if (session.recipeBookOpen === open && session.book.open === open) return;
  session.recipeBookOpen = open;
  session.book.open = open;
  if (!open) {
    if (session.book.pendingPageIndex !== null) {
      session.book.currentPageIndex = session.book.pendingPageIndex;
      session.book.pendingPageIndex = null;
    }
    session.book.turnDirection = 0;
    session.book.turnProgress = 0;
  }
  if (!session.grabbedItemId && session.phase !== 'executing_operation') {
    session.handMotion = {
      mode: open ? 'open_book' : 'close_book',
      targetSlotIndex: -1,
      targetItemId: null,
      timer: 0,
      duration: open ? 0.28 : 0.24,
    };
  }
  if (open) {
    setWorkbenchStatus(
      session,
      'Folheie o livro com [A]/[D] ou clique nas páginas — [F] fixa guia na grade, [L] fecha.',
      3.4,
    );
  }
  session.version++;
}

export function toggleWorkbenchRecipeBook(session: WorkbenchSessionState): boolean {
  if (!session.active) return false;
  const next = !session.book.open;
  setWorkbenchRecipeBookOpen(session, next);
  return session.book.open;
}

export function turnWorkbenchBookPage(
  session: WorkbenchSessionState,
  dir: -1 | 1,
  totalPages: number,
): boolean {
  if (!session.active || totalPages <= 0) return false;
  if (!session.book.open) {
    setWorkbenchRecipeBookOpen(session, true);
  }
  const baseIdx = session.book.pendingPageIndex ?? session.book.currentPageIndex;
  const clampedBase = Math.max(0, Math.min(totalPages - 1, baseIdx));
  const nextIdx = clampedBase + dir;
  if (nextIdx < 0 || nextIdx >= totalPages) {
    setWorkbenchStatus(
      session,
      dir < 0 ? 'Você já está na primeira página do tratado.' : 'Você chegou ao fim do tratado.',
      1.8,
    );
    return false;
  }
  if (session.book.pendingPageIndex !== null) {
    session.book.currentPageIndex = session.book.pendingPageIndex;
  }
  session.book.pendingPageIndex = nextIdx;
  session.book.turnDirection = dir;
  session.book.turnProgress = 0;
  if (!session.grabbedItemId && session.phase !== 'executing_operation') {
    session.handMotion = {
      mode: dir > 0 ? 'turn_page_next' : 'turn_page_prev',
      targetSlotIndex: -1,
      targetItemId: null,
      timer: 0,
      duration: 0.28,
    };
  }
  session.version++;
  return true;
}

export function jumpWorkbenchBookToPage(
  session: WorkbenchSessionState,
  targetPageIndex: number,
  totalPages: number,
): boolean {
  if (!session.active || totalPages <= 0) return false;
  const clampedTarget = Math.max(0, Math.min(totalPages - 1, targetPageIndex));
  if (!session.book.open) {
    setWorkbenchRecipeBookOpen(session, true);
  }
  const current = session.book.pendingPageIndex ?? session.book.currentPageIndex;
  if (clampedTarget === current) {
    session.book.currentPageIndex = clampedTarget;
    session.version++;
    return false;
  }
  const dir: -1 | 1 = clampedTarget > current ? 1 : -1;
  session.book.pendingPageIndex = clampedTarget;
  session.book.turnDirection = dir;
  session.book.turnProgress = 0;
  if (!session.grabbedItemId && session.phase !== 'executing_operation') {
    session.handMotion = {
      mode: dir > 0 ? 'turn_page_next' : 'turn_page_prev',
      targetSlotIndex: -1,
      targetItemId: null,
      timer: 0,
      duration: 0.28,
    };
  }
  session.version++;
  return true;
}

export function selectWorkbenchBookGuideRecipe(
  session: WorkbenchSessionState,
  recipeId: string | null,
  recipeName?: string | null,
  discovered = true,
): boolean {
  if (!session.active) return false;
  if (recipeId === null) {
    if (session.book.selectedGuideRecipeId === null) return false;
    session.book.selectedGuideRecipeId = null;
    setWorkbenchStatus(session, 'Guia de receita removido da bancada.', 2.0);
    session.version++;
    return true;
  }
  if (!discovered) {
    setWorkbenchStatus(
      session,
      'Receita ainda não descoberta — colete novos materiais para revelar suas anotações.',
      2.8,
    );
    return false;
  }
  const alreadySelected = session.book.selectedGuideRecipeId === recipeId;
  session.book.selectedGuideRecipeId = alreadySelected ? null : recipeId;
  if (!session.grabbedItemId && session.phase !== 'executing_operation') {
    session.handMotion = {
      mode: 'select_book_recipe',
      targetSlotIndex: -1,
      targetItemId: null,
      timer: 0,
      duration: 0.24,
    };
  }
  const stDef = getCraftingStationDef(session.stationType);
  setWorkbenchStatus(
    session,
    alreadySelected
      ? 'Marca-página de guia removido.'
      : `Guia fixado: ${recipeName ?? recipeId} — monte os materiais manualmente na grade ${stDef.gridCols}×${stDef.gridRows}.`,
    3.2,
  );
  session.version++;
  return true;
}

export function enterWorkbenchSession(
  session: WorkbenchSessionState,
  station: WorkbenchStationRecord,
): void {
  session.active = true;
  session.phase = 'entering';
  session.stationType = station.stationType ?? DEFAULT_WORKBENCH_STATION_TYPE;
  session.station = station;
  session.recipeBookOpen = false;
  session.book = createInitialBookState();
  session.grabbedItemId = null;
  session.grabbedSourceHotbarIndex = null;
  session.workSlots = createEmptyGridSlots();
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
  const stDef = getCraftingStationDef(session.stationType);
  setWorkbenchStatus(
    session,
    `${stDef.name}: selecione um material [1–6] e pressione [F] para pegar, ou abra o Livro [L].`,
    3.8,
  );
}

/**
 * Inspects whether a hotbar slot currently holds a valid craftable material.
 */
export function getSelectedHotbarCraftMaterial(
  inventory: EquipmentInventoryState,
  slotIndex = inventory.selectedSlotIndex,
): { itemId: string; itemName: string; quantity: number } | null {
  if (
    slotIndex < 0 ||
    slotIndex >= VISIBLE_HOTBAR_SLOT_COUNT ||
    slotIndex === BUILDING_BENCH_SLOT_INDEX
  ) {
    return null;
  }
  const stack = inventory.hotbarStacks[slotIndex];
  const fallbackId = inventory.slots[slotIndex]?.id ?? null;
  const itemId = stack?.itemId ?? fallbackId;
  if (!itemId || (stack && stack.quantity <= 0)) return null;
  const def = getItemDefinition(itemId);
  if (!def || def.category !== 'material') return null;
  return {
    itemId: def.id,
    itemName: def.name,
    quantity: stack?.quantity ?? 1,
  };
}

/**
 * Withdraws 1 real unit from the player's original hotbar slot into the character's hand.
 * Never duplicates items; decrements hotbar stack 1-for-1 immediately.
 */
export function withdrawMaterialFromHotbarSlot(
  session: WorkbenchSessionState,
  inventory: EquipmentInventoryState,
  slotIndex = inventory.selectedSlotIndex,
  infiniteResources = false,
): { grabbed: boolean; itemId?: string; reason?: string } {
  if (!session.active || (session.phase !== 'manipulating' && session.phase !== 'entering')) {
    return { grabbed: false, reason: 'Bancada ocupada no momento.' };
  }
  if (session.outputPending) {
    return { grabbed: false, reason: 'Recolha o item fabricado antes de iniciar outra peça.' };
  }

  // Validate target slot BEFORE returning any currently held item
  if (
    slotIndex < 0 ||
    slotIndex >= VISIBLE_HOTBAR_SLOT_COUNT ||
    slotIndex === BUILDING_BENCH_SLOT_INDEX
  ) {
    const reason =
      slotIndex === BUILDING_BENCH_SLOT_INDEX
        ? 'O espaço 7 é reservado à Mesa de Construção.'
        : 'Espaço da barra rápida inválido.';
    setWorkbenchStatus(session, reason);
    return { grabbed: false, reason };
  }

  const targetStack = inventory.hotbarStacks[slotIndex];
  const targetId = targetStack?.itemId ?? inventory.slots[slotIndex]?.id ?? null;
  const targetDef = targetId ? getItemDefinition(targetId) : null;
  if (!targetId || (targetStack && targetStack.quantity <= 0)) {
    const reason = 'Espaço selecionado na barra rápida está vazio.';
    setWorkbenchStatus(session, reason);
    return { grabbed: false, reason };
  }
  if (!targetDef || targetDef.category !== 'material') {
    const reason = `${targetDef?.name ?? 'Este item'} não pode ser usado como material na bancada.`;
    setWorkbenchStatus(session, reason);
    return { grabbed: false, reason };
  }

  // If player already holds 1 unit in hand, return it cleanly to inventory first (zero loss/duplication)
  if (session.grabbedItemId) {
    if (!infiniteResources) {
      returnOneItemToInventoryPreferHotbar(
        inventory,
        session.grabbedItemId,
        session.grabbedSourceHotbarIndex,
      );
    }
    session.grabbedItemId = null;
    session.grabbedSourceHotbarIndex = null;
  }

  const res = withdrawOneFromHotbarSlot(inventory, slotIndex, infiniteResources);
  if (!res.ok || !res.itemId) {
    const reason = res.reason ?? 'Material indisponível na barra rápida.';
    setWorkbenchStatus(session, reason);
    return { grabbed: false, reason };
  }

  session.grabbedItemId = res.itemId;
  session.grabbedSourceHotbarIndex = res.sourceHotbarIndex ?? slotIndex;
  session.phase = 'manipulating';
  session.handMotion = {
    mode: 'reach_hotbar',
    targetSlotIndex: -1,
    targetItemId: res.itemId,
    timer: 0,
    duration: 0.22,
  };
  const stDef = getCraftingStationDef(session.stationType);
  setWorkbenchStatus(
    session,
    `Segurando ${res.itemName ?? res.itemId} — clique em um ponto da grade ${stDef.gridCols}×${stDef.gridRows} para posicionar.`,
    2.6,
  );
  return { grabbed: true, itemId: res.itemId };
}

/**
 * Returns the currently held hand item back to its original hotbar slot (or backpack fallback).
 */
export function returnGrabbedMaterialToInventory(
  session: WorkbenchSessionState,
  inventory: EquipmentInventoryState,
  infiniteResources = false,
): boolean {
  if (!session.grabbedItemId) return false;
  if (!infiniteResources) {
    returnOneItemToInventoryPreferHotbar(
      inventory,
      session.grabbedItemId,
      session.grabbedSourceHotbarIndex,
    );
  }
  session.grabbedItemId = null;
  session.grabbedSourceHotbarIndex = null;
  session.handMotion = {
    mode: 'rest',
    targetSlotIndex: -1,
    targetItemId: null,
    timer: 0,
    duration: 0.2,
  };
  setWorkbenchStatus(session, 'Material devolvido à barra rápida.', 2.0);
  return true;
}

function slotCoordLabel(slotIndex: number): string {
  const r = Math.floor(slotIndex / WORKBENCH_GRID_COLS) + 1;
  const c = (slotIndex % WORKBENCH_GRID_COLS) + 1;
  return `${r},${c}`;
}

export function interactWithWorkbenchWorkSlot(
  session: WorkbenchSessionState,
  slotIndex: number,
  _inventory?: EquipmentInventoryState,
  _infiniteResources = false,
): { changed: boolean; action: 'placed' | 'picked' | 'rejected'; reason?: string } {
  if (
    !session.active ||
    (session.phase !== 'manipulating' && session.phase !== 'entering') ||
    !isSlotIndexActiveForStation(slotIndex, session.stationType)
  ) {
    return { changed: false, action: 'rejected', reason: 'Célula indisponível.' };
  }
  if (session.outputPending) {
    return { changed: false, action: 'rejected', reason: 'Recolha o item pronto primeiro.' };
  }

  const existing = session.workSlots[slotIndex];

  // If holding a material in hand -> place 1 unit onto clicked 3x3 tabletop spot
  if (session.grabbedItemId) {
    const heldId = session.grabbedItemId;
    if (existing && existing.itemId !== heldId) {
      setWorkbenchStatus(session, 'Esta célula já contém outro material. Retire-o ou escolha outra posição.');
      return { changed: false, action: 'rejected', reason: 'Material diferente na célula.' };
    }
    const maxSlotStack = 12;
    if (existing && existing.quantity >= maxSlotStack) {
      setWorkbenchStatus(session, 'Limite desta célula atingido.');
      return { changed: false, action: 'rejected', reason: 'Célula cheia.' };
    }

    const prevSources = existing?.sourceHotbarIndices ? [...existing.sourceHotbarIndices] : [];
    if (session.grabbedSourceHotbarIndex !== null) {
      prevSources.push(session.grabbedSourceHotbarIndex);
    }

    session.workSlots[slotIndex] = {
      itemId: heldId,
      quantity: (existing?.quantity ?? 0) + 1,
      sourceHotbarIndices: prevSources,
    };
    session.grabbedItemId = null;
    session.grabbedSourceHotbarIndex = null;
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
      const outName =
        getItemDefinition(session.matchedRecipe.outputItemId)?.name ??
        session.matchedRecipe.outputItemId;
      setWorkbenchStatus(session, `Padrão válido: ${outName} — [${op.label}]`, 3.2);
    } else {
      const defName = getItemDefinition(heldId)?.name ?? heldId;
      setWorkbenchStatus(session, `${defName} posicionado em [${slotCoordLabel(slotIndex)}].`, 2.0);
    }
    return { changed: true, action: 'placed' };
  }

  // Hand is empty: pick 1 unit from clicked cell into hand to reposition or return with right-click
  if (!existing || existing.quantity <= 0) {
    setWorkbenchStatus(
      session,
      'Selecione um material na barra rápida [1–6] e pressione [F] (ou clique no espaço) para pegar.',
    );
    return { changed: false, action: 'rejected', reason: 'Mão vazia e célula vazia.' };
  }

  const nextSources = existing.sourceHotbarIndices ? [...existing.sourceHotbarIndices] : [];
  const poppedSource = nextSources.length > 0 ? nextSources.pop()! : null;

  if (existing.quantity <= 1) {
    session.workSlots[slotIndex] = null;
  } else {
    session.workSlots[slotIndex] = {
      itemId: existing.itemId,
      quantity: existing.quantity - 1,
      sourceHotbarIndices: nextSources,
    };
  }
  session.grabbedItemId = existing.itemId;
  session.grabbedSourceHotbarIndex = poppedSource;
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
  setWorkbenchStatus(
    session,
    `${defName} recolhido de [${slotCoordLabel(slotIndex)}] — reposicione ou clique direito para devolver.`,
    2.4,
  );
  return { changed: true, action: 'picked' };
}

/**
 * Right-click helper on an occupied 3×3 cell: returns 1 unit directly back to its hotbar slot (or backpack).
 */
export function returnMaterialFromWorkbenchSlot(
  session: WorkbenchSessionState,
  slotIndex: number,
  inventory?: EquipmentInventoryState,
  infiniteResources = false,
): { changed: boolean } {
  if (
    !session.active ||
    (session.phase !== 'manipulating' && session.phase !== 'entering') ||
    !isSlotIndexActiveForStation(slotIndex, session.stationType) ||
    session.outputPending
  ) {
    return { changed: false };
  }
  const existing = session.workSlots[slotIndex];
  if (!existing || existing.quantity <= 0) {
    return { changed: false };
  }
  const nextSources = existing.sourceHotbarIndices ? [...existing.sourceHotbarIndices] : [];
  const preferredIdx = nextSources.length > 0 ? nextSources.pop()! : null;

  if (existing.quantity <= 1) {
    session.workSlots[slotIndex] = null;
  } else {
    session.workSlots[slotIndex] = {
      itemId: existing.itemId,
      quantity: existing.quantity - 1,
      sourceHotbarIndices: nextSources,
    };
  }
  if (inventory && !infiniteResources) {
    returnOneItemToInventoryPreferHotbar(inventory, existing.itemId, preferredIdx);
  }
  session.phase = 'manipulating';
  session.handMotion = {
    mode: 'place_slot',
    targetSlotIndex: slotIndex,
    targetItemId: existing.itemId,
    timer: 0,
    duration: 0.2,
  };
  refreshMatchedRecipe(session);
  const defName = getItemDefinition(existing.itemId)?.name ?? existing.itemId;
  setWorkbenchStatus(session, `${defName} devolvido à barra rápida.`, 2.0);
  return { changed: true };
}

export function clearWorkbenchGridSlots(
  session: WorkbenchSessionState,
  inventory?: EquipmentInventoryState,
  infiniteResources = false,
): boolean {
  if (
    !session.active ||
    (session.phase !== 'manipulating' && session.phase !== 'entering') ||
    session.outputPending
  ) {
    return false;
  }
  const hadAnything = Boolean(session.grabbedItemId) || session.workSlots.some((s) => s !== null);
  if (inventory && !infiniteResources) {
    if (session.grabbedItemId) {
      returnOneItemToInventoryPreferHotbar(
        inventory,
        session.grabbedItemId,
        session.grabbedSourceHotbarIndex,
      );
    }
    for (let i = 0; i < session.workSlots.length; i++) {
      const sl = session.workSlots[i];
      if (!sl || sl.quantity <= 0) continue;
      const srcs = sl.sourceHotbarIndices ?? [];
      for (let q = 0; q < sl.quantity; q++) {
        const preferred = q < srcs.length ? srcs[q] : null;
        returnOneItemToInventoryPreferHotbar(inventory, sl.itemId, preferred);
      }
    }
  }
  session.grabbedItemId = null;
  session.grabbedSourceHotbarIndex = null;
  session.workSlots = createEmptyGridSlots();
  session.matchedRecipe = null;
  session.handMotion.mode = 'rest';
  if (hadAnything) {
    const stDef = getCraftingStationDef(session.stationType);
    setWorkbenchStatus(
      session,
      `Grade ${stDef.gridCols}×${stDef.gridRows} limpa — materiais devolvidos à barra rápida.`,
      2.2,
    );
  }
  return hadAnything;
}

function workSlotsSatisfyRecipe(
  session: WorkbenchSessionState,
  recipe: WorkbenchRecipeDef,
): boolean {
  const placed = getPlacedWorkSlotCounts(session);
  for (let i = 0; i < recipe.ingredients.length; i++) {
    const ing = recipe.ingredients[i];
    if ((placed.get(ing.itemId) ?? 0) < ing.quantity) {
      return false;
    }
  }
  return true;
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
  const stDef = getCraftingStationDef(session.stationType);
  const gridLabel = `${stDef.gridCols}×${stDef.gridRows}`;
  const recipe = session.matchedRecipe;
  if (!recipe) {
    const placedCount = getPlacedWorkSlotCounts(session).size;
    const msg =
      placedCount === 0
        ? `Posicione materiais da hotbar na grade ${gridLabel} de ${stDef.shortName} primeiro.`
        : `Padrão inválido na grade ${gridLabel} — consulte o Livro de Receitas [L].`;
    setWorkbenchStatus(session, msg, 2.8);
    return { started: false, reason: msg };
  }

  if (!workSlotsSatisfyRecipe(session, recipe)) {
    const msg = `Materiais insuficientes na grade ${gridLabel}.`;
    setWorkbenchStatus(session, msg);
    return { started: false, reason: msg };
  }

  const infinite = Boolean(environment.infiniteBuildingResources);
  if (!infinite) {
    if (!canFitItemInBackpack(inventory, recipe.outputItemId, recipe.outputQuantity)) {
      const msg = 'Mochila cheia — libere espaço antes de fabricar!';
      setWorkbenchStatus(session, msg, 3.0);
      return { started: false, reason: msg };
    }
  }

  const opSpec = CRAFTING_OPERATIONS[recipe.operationVerb];
  session.recipeBookOpen = false;
  session.book.open = false;
  session.book.turnDirection = 0;
  session.book.turnProgress = 0;
  session.book.pendingPageIndex = null;
  session.phase = 'executing_operation';
  session.activeOperation = recipe.operationVerb;
  session.operationProgress = 0;
  session.operationStrikeIndex = 0;
  session.handMotion = {
    mode: 'operate_tool',
    targetSlotIndex: stDef.gridCols >= 3 && stDef.gridRows >= 3 ? 4 : 0,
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

function stepWorkbenchBookAnimation(session: WorkbenchSessionState, dt: number): void {
  const targetOpen = session.active && session.book.open ? 1 : 0;
  const openSpeed = 4.8;
  if (session.book.openBlend < targetOpen) {
    session.book.openBlend = Math.min(targetOpen, session.book.openBlend + dt * openSpeed);
  } else if (session.book.openBlend > targetOpen) {
    session.book.openBlend = Math.max(targetOpen, session.book.openBlend - dt * openSpeed);
  }

  if (session.book.turnDirection !== 0) {
    session.book.turnProgress = Math.min(1, session.book.turnProgress + dt / 0.28);
    if (session.book.turnProgress >= 0.52 && session.book.pendingPageIndex !== null) {
      session.book.currentPageIndex = session.book.pendingPageIndex;
      session.book.pendingPageIndex = null;
      session.version++;
    }
    if (session.book.turnProgress >= 1) {
      if (session.book.pendingPageIndex !== null) {
        session.book.currentPageIndex = session.book.pendingPageIndex;
        session.book.pendingPageIndex = null;
      }
      session.book.turnDirection = 0;
      session.book.turnProgress = 0;
      session.version++;
    }
  }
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
  stepWorkbenchBookAnimation(session, dt);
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
      session.recipeBookOpen = false;
      session.book.open = false;
      session.book.openBlend = 0;
      session.book.turnDirection = 0;
      session.book.turnProgress = 0;
      session.book.pendingPageIndex = null;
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
          const reason = 'Mochila cheia — materiais preservados na bancada.';
          setWorkbenchStatus(session, reason);
          events.craftFailedReason = reason;
          return events;
        }
        if (!workSlotsSatisfyRecipe(session, recipe)) {
          session.phase = 'manipulating';
          session.activeOperation = null;
          session.operationProgress = 0;
          session.handMotion.mode = 'rest';
          const reason = 'Faltam materiais na bancada para concluir a fabricação.';
          setWorkbenchStatus(session, reason);
          events.craftFailedReason = reason;
          return events;
        }
      }

      // Consume the staged bench items upon confirmed completion (already withdrawn from hotbar)
      const outName = getItemDefinition(recipe.outputItemId)?.name ?? recipe.outputItemId;
      const pending: WorkbenchOutputPending = {
        recipeId: recipe.id,
        itemId: recipe.outputItemId,
        itemName: outName,
        quantity: recipe.outputQuantity,
      };
      session.workSlots = createEmptyGridSlots();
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
 * Returns every unconsumed material (held in hand or placed in 3×3 work spots)
 * back to its original hotbar slot (or backpack fallback) so nothing is ever lost.
 */
export function cancelAndExitWorkbenchSession(
  session: WorkbenchSessionState,
  immediate = false,
  inventory?: EquipmentInventoryState,
  infiniteResources = false,
): boolean {
  if (!session.active && session.phase === 'idle') return false;
  let returnedAny = false;
  if (inventory && !infiniteResources) {
    if (session.grabbedItemId) {
      returnOneItemToInventoryPreferHotbar(
        inventory,
        session.grabbedItemId,
        session.grabbedSourceHotbarIndex,
      );
      returnedAny = true;
    }
    for (let i = 0; i < session.workSlots.length; i++) {
      const sl = session.workSlots[i];
      if (!sl || sl.quantity <= 0) continue;
      const srcs = sl.sourceHotbarIndices ?? [];
      for (let q = 0; q < sl.quantity; q++) {
        const preferred = q < srcs.length ? srcs[q] : null;
        returnOneItemToInventoryPreferHotbar(inventory, sl.itemId, preferred);
        returnedAny = true;
      }
    }
  }
  session.recipeBookOpen = false;
  session.book.open = false;
  session.book.turnDirection = 0;
  session.book.turnProgress = 0;
  session.book.pendingPageIndex = null;
  session.book.selectedGuideRecipeId = null;
  session.grabbedItemId = null;
  session.grabbedSourceHotbarIndex = null;
  session.workSlots = createEmptyGridSlots();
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
    session.book.openBlend = 0;
    session.cameraBlend = 0;
  } else {
    session.active = false;
    session.phase = 'exiting';
  }
  session.version++;
  return returnedAny;
}
