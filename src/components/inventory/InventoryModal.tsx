import React, { useMemo, useState } from 'react';
import {
  ALL_CRAFTING_STATION_TYPES,
  CraftingStationType,
  getCraftingStationDef,
} from '../../game/crafting/craftingStations';
import {
  buildCraftingIngredientStatuses,
  CRAFTING_RECIPES,
} from '../../game/inventory/craftingRecipes';
import {
  EQUIPMENT_SLOT_LABELS,
  EquipmentSlotKey,
  getItemDefinition,
  isItemCompatibleWithEquipmentSlot,
  resolveConsumableHealAmount,
} from '../../game/inventory/itemRegistry';
import {
  canFitItemInBackpack,
  InventorySlotLocation,
  VISIBLE_HOTBAR_SLOT_COUNT,
  BUILDING_BENCH_SLOT_INDEX,
} from '../../game/equipment/equipmentSystem';
import { HUDStateSnapshot, InventoryHudStackView } from '../../game/core/types';
import { ARENA_TEST_ZONES } from '../../game/world/arenaData';
import { CharacterPreview3D } from './CharacterPreview3D';
import { ExternalAssetPreview3D } from './ExternalAssetPreview3D';
import { ItemVisualIcon } from './ItemVisualIcon';

type InventoryModalTab = 'inventory' | 'crafting' | 'building' | 'knowledge';

export interface InventoryModalProps {
  hud: HUDStateSnapshot;
  onClose: () => void;
  onMoveSlot: (from: InventorySlotLocation, to: InventorySlotLocation) => void;
  onSplitStack: (from: InventorySlotLocation, to?: InventorySlotLocation) => void;
  onQuickTransfer: (from: InventorySlotLocation) => void;
  onUseOrEquipSlot: (loc: InventorySlotLocation) => void;
  onCraftRecipe: (recipeId: string) => void;
  onOpenBuildingFromInventory: () => void;
}

const LEFT_EQUIP_SLOTS: readonly EquipmentSlotKey[] = [
  'head',
  'chest',
  'gloves',
  'legs',
  'boots',
];

const RIGHT_EQUIP_SLOTS: readonly EquipmentSlotKey[] = [
  'mainHand',
  'offHand',
  'accessory1',
  'accessory2',
];

function sameLocation(a: InventorySlotLocation | null, b: InventorySlotLocation | null): boolean {
  if (!a || !b || a.area !== b.area) return false;
  if (a.area === 'equipment' && b.area === 'equipment') return a.slotKey === b.slotKey;
  if (a.area !== 'equipment' && b.area !== 'equipment') return a.index === b.index;
  return false;
}

function getStackFromSnapshot(
  hud: HUDStateSnapshot,
  loc: InventorySlotLocation | null,
): InventoryHudStackView | null {
  if (!loc) return null;
  if (loc.area === 'backpack') return hud.inventory.backpackSlots[loc.index] ?? null;
  if (loc.area === 'hotbar') return hud.inventory.hotbarStacks[loc.index] ?? null;
  return hud.inventory.equipmentSlots[loc.slotKey] ?? null;
}

function formatStatLines(stats: {
  attackBonus?: number;
  defenseBonus?: number;
  maxHpBonus?: number;
  critChanceBonus?: number;
  moveSpeedBonus?: number;
  healAmount?: number;
}): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  if (stats.attackBonus) lines.push({ label: 'Ataque', value: `+${stats.attackBonus}` });
  if (stats.defenseBonus) {
    lines.push({ label: 'Defesa', value: `+${Math.round(stats.defenseBonus * 100)}%` });
  }
  if (stats.maxHpBonus) lines.push({ label: 'Vida Máx.', value: `+${stats.maxHpBonus}` });
  if (stats.critChanceBonus) {
    lines.push({ label: 'Crítico', value: `+${Math.round(stats.critChanceBonus * 100)}%` });
  }
  if (stats.moveSpeedBonus) {
    lines.push({ label: 'Velocidade', value: `+${Math.round(stats.moveSpeedBonus * 100)}%` });
  }
  if (stats.healAmount) lines.push({ label: 'Restauração', value: `+${stats.healAmount} HP` });
  return lines;
}

/**
 * Full Mythforge Frontier Inventory Modal (Minecraft-inspired slot/stack architecture):
 * - 27-slot backpack + 7-slot hotbar integration + 9 equipment slots + 3D Character Preview
 * - Drag & drop, right-click stack splitting, Shift+click quick-transfer, double-click equip/use
 * - Item Inspector with live equipped comparison
 * - Tabs: Inventário, Fabricação, Construção, Conhecimentos
 */
export const InventoryModal: React.FC<InventoryModalProps> = ({
  hud,
  onClose,
  onMoveSlot,
  onSplitStack,
  onQuickTransfer,
  onUseOrEquipSlot,
  onCraftRecipe,
  onOpenBuildingFromInventory,
}) => {
  const [activeTab, setActiveTab] = useState<InventoryModalTab>('inventory');
  const [selectedLoc, setSelectedLoc] = useState<InventorySlotLocation | null>({
    area: 'equipment',
    slotKey: 'mainHand',
  });
  const [dragSource, setDragSource] = useState<InventorySlotLocation | null>(null);
  const [craftFilter, setCraftFilter] = useState<
    'Todas' | 'Materiais' | 'Armaduras' | 'Armas' | 'Ferramentas' | 'Suprimentos'
  >('Todas');
  const [stationFilter, setStationFilter] = useState<'all' | 'hand' | CraftingStationType>('all');

  const selectedStack = getStackFromSnapshot(hud, selectedLoc);
  const selectedDef = getItemDefinition(selectedStack?.itemId);

  const countInHudInventory = (itemId: string): number => {
    let total = 0;
    for (let i = 0; i < hud.inventory.backpackSlots.length; i++) {
      const s = hud.inventory.backpackSlots[i];
      if (s && s.itemId === itemId) total += s.quantity;
    }
    for (let i = 0; i < hud.inventory.hotbarStacks.length; i++) {
      if (i === BUILDING_BENCH_SLOT_INDEX) continue;
      const s = hud.inventory.hotbarStacks[i];
      if (s && s.itemId === itemId) total += s.quantity;
    }
    return total;
  };

  const canFitOutputInSnapshot = (itemId: string, qty: number): boolean => {
    const def = getItemDefinition(itemId);
    if (!def) return false;
    const maxStack = Math.max(1, def.maxStack);
    let cap = 0;
    for (let i = 0; i < hud.inventory.backpackSlots.length; i++) {
      const s = hud.inventory.backpackSlots[i];
      if (!s) cap += maxStack;
      else if (s.itemId === itemId && s.quantity < maxStack) cap += maxStack - s.quantity;
      if (cap >= qty) return true;
    }
    return false;
  };

  const nearbyStationSet = useMemo(
    () => new Set<CraftingStationType>(hud.inventory.nearbyStationTypes ?? []),
    [hud.inventory.nearbyStationTypes],
  );
  const enforceStationProximity =
    !hud.inventory.environmentInfiniteCrafting &&
    hud.inventory.nearbyStationTypes !== undefined;

  const craftingViews = useMemo(() => {
    const byCat =
      craftFilter === 'Todas'
        ? CRAFTING_RECIPES
        : CRAFTING_RECIPES.filter((r) => r.categoryLabel === craftFilter);
    const list =
      stationFilter === 'all'
        ? byCat
        : stationFilter === 'hand'
          ? byCat.filter((r) => Boolean(r.craftableByHand))
          : byCat.filter((r) => r.stationType === stationFilter);

    return list.map((recipe) => {
      const outDef = getItemDefinition(recipe.outputItemId);
      const stationDef = getCraftingStationDef(recipe.stationType);
      const ingredients = buildCraftingIngredientStatuses(
        recipe,
        countInHudInventory,
        hud.inventory.environmentInfiniteCrafting,
      );
      const hasSpace = canFitOutputInSnapshot(recipe.outputItemId, recipe.outputQuantity);
      const stationSatisfied =
        !enforceStationProximity ||
        Boolean(recipe.craftableByHand) ||
        nearbyStationSet.has(recipe.stationType);
      const canCraft =
        ingredients.every((ing) => ing.satisfied) && hasSpace && stationSatisfied;
      return {
        recipe,
        outDef,
        stationDef,
        stationSatisfied,
        ingredients,
        hasSpace,
        canCraft,
      };
    });
  }, [craftFilter, stationFilter, enforceStationProximity, nearbyStationSet, hud.inventoryVersion, hud.inventory]);

  const compareTargetSlot: EquipmentSlotKey | null = useMemo(() => {
    if (!selectedDef || selectedDef.compatibleSlots.length === 0) return null;
    if (selectedLoc?.area === 'equipment') return null;
    return selectedDef.compatibleSlots[0];
  }, [selectedDef, selectedLoc]);

  const equippedForCompareDef = useMemo(() => {
    if (!compareTargetSlot) return null;
    const st = hud.inventory.equipmentSlots[compareTargetSlot];
    return getItemDefinition(st?.itemId);
  }, [compareTargetSlot, hud.inventory.equipmentSlots]);

  const statComparisonDeltas = useMemo(() => {
    if (!selectedDef || !compareTargetSlot) return [];
    const cur = equippedForCompareDef?.stats ?? {};
    const next = selectedDef.stats ?? {};
    const fields: {
      key: keyof typeof next;
      label: string;
      isPct?: boolean;
    }[] = [
      { key: 'attackBonus', label: 'ATQ' },
      { key: 'defenseBonus', label: 'DEF', isPct: true },
      { key: 'maxHpBonus', label: 'HP Máx.' },
      { key: 'critChanceBonus', label: 'Crítico', isPct: true },
      { key: 'moveSpeedBonus', label: 'Velocidade', isPct: true },
    ];
    const diffs: { label: string; delta: number; formatted: string }[] = [];
    for (const f of fields) {
      const d = (next[f.key] ?? 0) - (cur[f.key] ?? 0);
      if (Math.abs(d) > 0.0001) {
        const val = f.isPct ? Math.round(d * 100) : d;
        const sign = val > 0 ? '+' : '';
        diffs.push({
          label: f.label,
          delta: d,
          formatted: `${sign}${val}${f.isPct ? '%' : ''}`,
        });
      }
    }
    return diffs;
  }, [selectedDef, compareTargetSlot, equippedForCompareDef]);

  const handleSlotClick = (
    e: React.MouseEvent,
    loc: InventorySlotLocation,
    stack: InventoryHudStackView | null,
  ) => {
    e.stopPropagation();
    if (e.shiftKey && stack) {
      onQuickTransfer(loc);
      return;
    }
    setSelectedLoc(loc);
  };

  const handleSlotContextMenu = (
    e: React.MouseEvent,
    loc: InventorySlotLocation,
    stack: InventoryHudStackView | null,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (stack && stack.quantity > 1) {
      onSplitStack(loc);
    } else {
      setSelectedLoc(loc);
    }
  };

  const handleDropOnSlot = (e: React.DragEvent, targetLoc: InventorySlotLocation) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragSource) return;
    onMoveSlot(dragSource, targetLoc);
    setSelectedLoc(targetLoc);
    setDragSource(null);
  };

  const stats = hud.inventory.equippedStats;
  const activeDraggedStack = getStackFromSnapshot(hud, dragSource);

  const renderSlotButton = (
    loc: InventorySlotLocation,
    stack: InventoryHudStackView | null,
    opts: {
      testId: string;
      badge?: string;
      locked?: boolean;
      slotHint?: string;
      highlightCompatible?: boolean;
    },
  ) => {
    const def = getItemDefinition(stack?.itemId);
    const isSelected = sameLocation(selectedLoc, loc);
    const isCompat =
      Boolean(opts.highlightCompatible) &&
      activeDraggedStack &&
      loc.area === 'equipment' &&
      isItemCompatibleWithEquipmentSlot(activeDraggedStack.itemId, loc.slotKey);

    return (
      <button
        key={opts.testId}
        type="button"
        data-testid={opts.testId}
        data-item-id={stack?.itemId ?? 'empty'}
        data-quantity={stack?.quantity ?? 0}
        draggable={!opts.locked && Boolean(stack)}
        onDragStart={(e) => {
          if (opts.locked || !stack) {
            e.preventDefault();
            return;
          }
          setDragSource(loc);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDragSource(null)}
        onDragOver={(e) => {
          if (!opts.locked) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!opts.locked) handleDropOnSlot(e, loc);
        }}
        onClick={(e) => handleSlotClick(e, loc, stack)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (stack && !opts.locked) onUseOrEquipSlot(loc);
        }}
        onContextMenu={(e) => handleSlotContextMenu(e, loc, stack)}
        title={
          def
            ? `${def.name}${stack && stack.quantity > 1 ? ` (x${stack.quantity})` : ''}`
            : opts.slotHint ?? 'Espaço vazio'
        }
        className={`relative w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center border transition-colors select-none cursor-pointer ${
          isSelected
            ? 'bg-[#1c2635] border-2 border-[#e0b266] shadow-[0_0_10px_rgba(224,178,102,0.22)]'
            : isCompat
              ? 'bg-[#142a22] border-2 border-[#34d399]'
              : opts.locked
                ? 'bg-[#151e28] border-[#c79248]/55 opacity-85 cursor-not-allowed'
                : stack
                  ? 'bg-[#131b26] hover:bg-[#192433] border-[#455469] hover:border-[#c79248]/80'
                  : 'bg-[#0c1118] hover:bg-[#121923] border-[#263140]'
        }`}
      >
        {def ? (
          <ItemVisualIcon iconId={def.iconId} name={def.name} />
        ) : (
          opts.slotHint && (
            <span className="text-[9px] uppercase tracking-wider text-[#475569] font-bold text-center px-0.5 leading-tight pointer-events-none">
              {opts.slotHint}
            </span>
          )
        )}

        {stack && stack.quantity > 1 && (
          <span
            data-testid={`${opts.testId}-qty`}
            className="absolute top-0 left-0 px-1 h-[14px] flex items-center justify-center bg-[#090d13]/95 border-b border-r border-[#475569] text-[10px] font-extrabold tabular-nums text-[#f4efe6] leading-none"
          >
            {stack.quantity}
          </span>
        )}

        {stack && (stack.maxDurability ?? 0) > 0 && (
          <span
            aria-hidden="true"
            className="absolute bottom-[1px] left-[2px] right-[14px] h-[2.5px] bg-[#0b1017]/90 overflow-hidden"
          >
            <span
              className="block h-full"
              style={{
                width: `${Math.round(
                  Math.max(
                    0,
                    Math.min(1, (stack.durability ?? stack.maxDurability ?? 1) / (stack.maxDurability ?? 1)),
                  ) * 100,
                )}%`,
                backgroundColor:
                  (stack.durability ?? stack.maxDurability ?? 1) / (stack.maxDurability ?? 1) > 0.5
                    ? '#34d399'
                    : (stack.durability ?? stack.maxDurability ?? 1) / (stack.maxDurability ?? 1) > 0.22
                      ? '#f59e0b'
                      : '#ef4444',
              }}
            />
          </span>
        )}

        {opts.badge && (
          <span className="absolute bottom-0 right-0 px-1 h-[13px] flex items-center justify-center bg-[#0b1017]/95 border-t border-l border-[#334155] text-[9px] font-bold text-[#94a3b8] leading-none">
            {opts.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      data-testid="inventory-modal"
      role="dialog"
      aria-label="Inventário e Forja"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-30 flex items-center justify-center p-2 sm:p-4 bg-[#070b10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col bg-[#0e141d] border-2 border-[#c79248]/80 shadow-[0_24px_64px_rgba(0,0,0,0.85)] text-[#f4efe6]">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-[0.22em] text-[#d4a054] font-semibold">
                Mythforge Frontier · {hud.environmentLabel}
              </p>
              <h2
                className="text-base sm:text-lg font-bold tracking-wide text-[#f8f3ea]"
                style={{ fontFamily: 'Georgia, serif' }}
              >
                Inventário do Aventureiro
              </h2>
            </div>
            {hud.environmentMode === 'campaign' && (
              <div
                data-testid="inventory-coins-readout"
                className="px-2.5 py-1 bg-[#161f2c] border border-[#c79248]/70 text-xs font-extrabold tabular-nums text-[#fde047] flex items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-2 h-2 rounded-full bg-[#fbbf24] border border-[#fef08a]"
                />
                Moedas: {hud.playerCoins ?? 0}
              </div>
            )}
          </div>

          {/* Primary Navigation Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'inventory', label: 'Inventário' },
                { id: 'crafting', label: 'Fabricação' },
                { id: 'building', label: 'Construção' },
                { id: 'knowledge', label: 'Conhecimentos' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`inventory-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#261d14] border-[#e0b266] text-[#f4d799]'
                    : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <button
              type="button"
              data-testid="inventory-close-button"
              onClick={onClose}
              className="ml-2 px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer"
            >
              [E / Esc] Fechar
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {activeTab === 'inventory' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Column 1: Equipment + Live 3D Character Preview + Summary */}
              <section className="lg:col-span-4 bg-[#101620] border border-[#2d3848] p-3">
                <div className="flex items-center justify-between mb-2.5 pb-1.5 border-b border-[#253040]">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054]">
                    Equipamentos
                  </h3>
                  <span className="text-[11px] text-[#94a3b8]">9 espaços</span>
                </div>

                <div className="grid grid-cols-[auto_1fr_auto] gap-2.5 items-center">
                  {/* Armor Column */}
                  <div className="flex flex-col gap-1.5">
                    {LEFT_EQUIP_SLOTS.map((slotKey) => {
                      const stack = hud.inventory.equipmentSlots[slotKey];
                      const shortLabel: Record<string, string> = {
                        head: 'Elmo',
                        chest: 'Peito',
                        gloves: 'Luvas',
                        legs: 'Calça',
                        boots: 'Botas',
                      };
                      return renderSlotButton({ area: 'equipment', slotKey }, stack, {
                        testId: `equip-slot-${slotKey}`,
                        slotHint: shortLabel[slotKey],
                        highlightCompatible: true,
                      });
                    })}
                  </div>

                  {/* Live 3D Character Preview */}
                  <CharacterPreview3D
                    armorVisual={hud.inventory.armorVisual}
                    activeHotbarItemId={hud.hotbarSlots[hud.selectedHotbarIndex]?.itemId ?? null}
                    appearance={hud.characterAppearance}
                  />

                  {/* Weapons & Accessories Column */}
                  <div className="flex flex-col gap-1.5">
                    {RIGHT_EQUIP_SLOTS.map((slotKey) => {
                      const stack = hud.inventory.equipmentSlots[slotKey];
                      const shortLabel: Record<string, string> = {
                        mainHand: 'Arma',
                        offHand: 'Sec.',
                        accessory1: 'Aces.1',
                        accessory2: 'Aces.2',
                      };
                      return renderSlotButton({ area: 'equipment', slotKey }, stack, {
                        testId: `equip-slot-${slotKey}`,
                        slotHint: shortLabel[slotKey],
                        highlightCompatible: true,
                      });
                    })}
                  </div>
                </div>

                {/* Live Aggregated Equipment Stat Summary */}
                <div
                  data-testid="inventory-stats-summary"
                  className="mt-3 pt-2.5 border-t border-[#253040] grid grid-cols-5 gap-1.5 text-center"
                >
                  <div className="p-1.5 bg-[#0b1017] border border-[#263140]">
                    <div className="text-[9px] uppercase text-[#94a3b8]">ATQ</div>
                    <div className="text-xs font-bold tabular-nums text-[#f4d799]">
                      +{stats.attackBonus}
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b1017] border border-[#263140]">
                    <div className="text-[9px] uppercase text-[#94a3b8]">DEF</div>
                    <div className="text-xs font-bold tabular-nums text-[#7dd3fc]">
                      +{Math.round(stats.defenseBonus * 100)}%
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b1017] border border-[#263140]">
                    <div className="text-[9px] uppercase text-[#94a3b8]">HP</div>
                    <div className="text-xs font-bold tabular-nums text-[#34d399]">
                      +{stats.maxHpBonus}
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b1017] border border-[#263140]">
                    <div className="text-[9px] uppercase text-[#94a3b8]">CRIT</div>
                    <div className="text-xs font-bold tabular-nums text-[#fbbf24]">
                      +{Math.round(stats.critChanceBonus * 100)}%
                    </div>
                  </div>
                  <div className="p-1.5 bg-[#0b1017] border border-[#263140]">
                    <div className="text-[9px] uppercase text-[#94a3b8]">VEL</div>
                    <div className="text-xs font-bold tabular-nums text-[#e2e8f0]">
                      +{Math.round(stats.moveSpeedBonus * 100)}%
                    </div>
                  </div>
                </div>
              </section>

              {/* Column 2: 27-Slot Backpack + 7-Slot Hotbar Sync */}
              <section className="lg:col-span-5 bg-[#101620] border border-[#2d3848] p-3">
                <div className="flex items-center justify-between mb-2.5 pb-1.5 border-b border-[#253040]">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054]">
                    Mochila
                  </h3>
                  <span
                    data-testid="inventory-backpack-counter"
                    className="text-xs font-bold tabular-nums text-[#e2e8f0]"
                  >
                    {hud.inventory.usedBackpackSlots}/{hud.inventory.backpackCapacity} espaços
                  </span>
                </div>

                {/* 9x3 = 27 Backpack Slots */}
                <div
                  data-testid="inventory-backpack-grid"
                  className="grid grid-cols-9 gap-1.5 justify-items-center"
                >
                  {hud.inventory.backpackSlots.map((stack, index) =>
                    renderSlotButton({ area: 'backpack', index }, stack, {
                      testId: `backpack-slot-${index}`,
                    }),
                  )}
                </div>

                {/* 7-Slot Hotbar Transfer Area */}
                <div className="mt-4 pt-3 border-t border-[#253040]">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#cbd5e1]">
                      Barra Rápida (Hotbar 1–7)
                    </h4>
                    <span className="text-[10px] text-[#94a3b8]">Espaço 7 fixo na Mesa</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5 justify-items-center">
                    {Array.from({ length: VISIBLE_HOTBAR_SLOT_COUNT }).map((_, index) => {
                      const stack = hud.inventory.hotbarStacks[index] ?? null;
                      const locked = index === BUILDING_BENCH_SLOT_INDEX;
                      return renderSlotButton({ area: 'hotbar', index }, stack, {
                        testId: `inventory-hotbar-slot-${index}`,
                        badge: String(index + 1),
                        locked,
                      });
                    })}
                  </div>
                </div>

                <p className="mt-3 text-[11px] text-[#94a3b8] leading-snug">
                  Arraste para mover ou empilhar · Clique direito divide pilha · Shift+Clique
                  transfere · Duplo clique equipa ou consome.
                </p>
              </section>

              {/* Column 3: Item Inspector & Equipped Comparison */}
              <section
                data-testid="inventory-inspector"
                className="lg:col-span-3 bg-[#101620] border border-[#2d3848] p-3 flex flex-col justify-between min-h-[340px]"
              >
                {selectedDef && selectedStack ? (
                  <div>
                    <div className="flex items-start gap-3 pb-2.5 border-b border-[#253040]">
                      <div className="w-13 h-13 shrink-0 flex items-center justify-center bg-[#0b1017] border border-[#c79248]/70">
                        <ItemVisualIcon
                          iconId={selectedDef.iconId}
                          name={selectedDef.name}
                          className="w-10 h-10"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider border ${
                              selectedDef.rarity === 'incomum'
                                ? 'bg-[#122634] border-[#38bdf8]/75 text-[#7dd3fc]'
                                : 'bg-[#171f2b] border-[#475569] text-[#cbd5e1]'
                            }`}
                          >
                            {selectedDef.rarity}
                          </span>
                          <span className="text-[10px] text-[#94a3b8]">
                            Qtd: {selectedStack.quantity}/{selectedDef.maxStack}
                          </span>
                        </div>
                        <h4
                          data-testid="inspector-item-name"
                          className="mt-1 text-sm font-bold text-[#f8f3ea] leading-tight"
                        >
                          {selectedDef.name}
                        </h4>
                      </div>
                    </div>

                    {selectedDef.externalAssetId && (
                      <ExternalAssetPreview3D
                        externalAssetId={selectedDef.externalAssetId}
                        title={selectedDef.name}
                      />
                    )}

                    <p className="mt-2.5 text-xs text-[#cbd5e1] leading-relaxed">
                      {selectedDef.description}
                    </p>

                    {selectedDef.consumableEffect?.configurable &&
                      resolveConsumableHealAmount(selectedDef) === null && (
                        <div
                          data-testid="inspector-configurable-effect"
                          className="mt-2.5 px-2.5 py-1.5 bg-[#161f2c] border border-[#c79248]/55 text-[11px] text-[#f4d799]"
                        >
                          {selectedDef.consumableEffect.note ??
                            'Efeito de cura configurável — valor ainda não definido.'}
                        </div>
                      )}

                    {/* Item Durability & Stats */}
                    {(selectedStack.maxDurability ?? 0) > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#253040] flex justify-between text-xs">
                        <span className="text-[#94a3b8]">Durabilidade</span>
                        <span className="font-bold tabular-nums text-[#7dd3fc]">
                          {selectedStack.durability ?? selectedStack.maxDurability} /{' '}
                          {selectedStack.maxDurability}
                        </span>
                      </div>
                    )}
                    {formatStatLines(selectedDef.stats).length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#253040] space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#d4a054]">
                          Atributos do Item
                        </div>
                        {formatStatLines(selectedDef.stats).map((line) => (
                          <div key={line.label} className="flex justify-between text-xs">
                            <span className="text-[#94a3b8]">{line.label}</span>
                            <span className="font-bold text-[#34d399]">{line.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Comparison against currently equipped slot item */}
                    {compareTargetSlot && (
                      <div className="mt-3 pt-2.5 border-t border-[#253040]">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#7dd3fc]">
                          Comparação ({EQUIPMENT_SLOT_LABELS[compareTargetSlot]})
                        </div>
                        <div className="mt-1 text-[11px] text-[#94a3b8]">
                          Equipado agora:{' '}
                          <span className="text-[#e2e8f0] font-semibold">
                            {equippedForCompareDef?.name ?? 'Nenhum'}
                          </span>
                        </div>
                        {statComparisonDeltas.length > 0 ? (
                          <div className="mt-1.5 space-y-0.5">
                            {statComparisonDeltas.map((d) => (
                              <div key={d.label} className="flex justify-between text-xs">
                                <span className="text-[#94a3b8]">{d.label}</span>
                                <span
                                  className={`font-bold tabular-nums ${
                                    d.delta > 0 ? 'text-[#34d399]' : 'text-[#f87171]'
                                  }`}
                                >
                                  {d.formatted}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-[#64748b]">
                            Mesmo perfil numérico.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center px-3 text-xs text-[#64748b]">
                    Selecione um item na mochila, barra rápida ou equipamentos para inspecionar
                    atributos e comparações.
                  </div>
                )}

                {/* Inspector Actions */}
                {selectedLoc && selectedStack && selectedDef && (
                  <div className="mt-4 pt-3 border-t border-[#253040] flex flex-col gap-1.5">
                    {(selectedDef.compatibleSlots.length > 0 ||
                      selectedDef.category === 'consumable' ||
                      selectedLoc.area === 'equipment') &&
                      !(
                        selectedLoc.area === 'hotbar' &&
                        selectedLoc.index === BUILDING_BENCH_SLOT_INDEX
                      ) && (
                        <button
                          type="button"
                          data-testid="inspector-action-btn"
                          onClick={() => onUseOrEquipSlot(selectedLoc)}
                          className="w-full py-1.5 px-3 text-xs font-bold uppercase tracking-wider bg-[#261d14] hover:bg-[#34271a] border border-[#e0b266] text-[#f4d799] cursor-pointer"
                        >
                          {selectedDef.category === 'consumable'
                            ? resolveConsumableHealAmount(selectedDef) === null
                              ? 'Efeito Configurável'
                              : 'Usar Poção'
                            : selectedLoc.area === 'equipment'
                              ? 'Guardar na Mochila'
                              : 'Equipar Item'}
                        </button>
                      )}

                    {selectedStack.quantity > 1 && selectedLoc.area !== 'equipment' && (
                      <button
                        type="button"
                        data-testid="inspector-split-btn"
                        onClick={() => onSplitStack(selectedLoc)}
                        className="w-full py-1.5 px-3 text-xs font-semibold uppercase tracking-wider bg-[#151e2a] hover:bg-[#1d2938] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                      >
                        Dividir Pilha
                      </button>
                    )}

                    {!(
                      selectedLoc.area === 'hotbar' &&
                      selectedLoc.index === BUILDING_BENCH_SLOT_INDEX
                    ) && (
                      <button
                        type="button"
                        data-testid="inspector-transfer-btn"
                        onClick={() => onQuickTransfer(selectedLoc)}
                        className="w-full py-1.5 px-3 text-xs font-semibold uppercase tracking-wider bg-[#131a24] hover:bg-[#1a2433] border border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0] cursor-pointer"
                      >
                        {selectedLoc.area === 'backpack'
                          ? 'Transferência Rápida'
                          : 'Mover para Mochila'}
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'crafting' && (
            <div data-testid="inventory-crafting-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap gap-1.5">
                  {(['Todas', 'Materiais', 'Armaduras', 'Armas', 'Ferramentas', 'Suprimentos'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        data-testid={`craft-filter-${cat}`}
                        onClick={() => setCraftFilter(cat)}
                        className={`px-3 py-1 text-xs font-bold uppercase tracking-wider border cursor-pointer ${
                          craftFilter === cat
                            ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                            : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
                        }`}
                      >
                        {cat}
                      </button>
                    ),
                  )}
                </div>
                <div className="text-xs font-semibold">
                  {hud.inventory.environmentInfiniteCrafting ? (
                    <span className="text-[#6ee7b7]">
                      Modo Arena de Testes: Materiais Infinitos (∞)
                    </span>
                  ) : (
                    <span className="text-[#cbd5e1]">
                      Modo Campanha: Consome materiais da mochila
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mb-3">
                <button
                  type="button"
                  data-testid="craft-station-all"
                  onClick={() => setStationFilter('all')}
                  className={`px-2.5 py-0.5 text-[11px] font-bold border cursor-pointer ${
                    stationFilter === 'all'
                      ? 'bg-[#1a2736] border-[#7dd3fc] text-[#e0f2fe]'
                      : 'bg-[#101722] border-[#283548] text-[#94a3b8] hover:text-[#e2e8f0]'
                  }`}
                >
                  Todas Estações
                </button>
                <button
                  type="button"
                  data-testid="craft-station-hand"
                  onClick={() => setStationFilter('hand')}
                  className={`px-2.5 py-0.5 text-[11px] font-bold border cursor-pointer ${
                    stationFilter === 'hand'
                      ? 'bg-[#132922] border-[#34d399] text-[#d1fae5]'
                      : 'bg-[#101722] border-[#283548] text-[#94a3b8] hover:text-[#e2e8f0]'
                  }`}
                >
                  À Mão
                </button>
                {ALL_CRAFTING_STATION_TYPES.map((stType) => {
                  const def = getCraftingStationDef(stType);
                  const isNear = nearbyStationSet.has(stType);
                  const isSelected = stationFilter === stType;
                  return (
                    <button
                      key={stType}
                      type="button"
                      data-testid={`craft-station-${stType}`}
                      onClick={() => setStationFilter(stType)}
                      className={`px-2.5 py-0.5 text-[11px] font-semibold border cursor-pointer ${
                        isSelected
                          ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                          : isNear
                            ? 'bg-[#12261e] border-[#34d399]/60 text-[#a7f3d0]'
                            : 'bg-[#101722] border-[#283548] text-[#94a3b8] hover:text-[#e2e8f0]'
                      }`}
                    >
                      {def.shortName}
                      {enforceStationProximity && isNear ? ' · Perto' : ''}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {craftingViews.map((entry) => (
                  <div
                    key={entry.recipe.id}
                    data-testid={`craft-card-${entry.recipe.id}`}
                    className="p-3 bg-[#111822] border border-[#334155] flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-start gap-2.5">
                        <div className="w-11 h-11 shrink-0 flex items-center justify-center bg-[#0b1017] border border-[#455469]">
                          {entry.outDef && (
                            <ItemVisualIcon
                              iconId={entry.outDef.iconId}
                              name={entry.outDef.name}
                              className="w-9 h-9"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="text-[10px] uppercase tracking-wider text-[#d4a054] font-bold">
                              {entry.recipe.categoryLabel}
                              {entry.recipe.outputQuantity > 1
                                ? ` · x${entry.recipe.outputQuantity}`
                                : ''}
                            </div>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 border ${
                                entry.stationSatisfied
                                  ? 'bg-[#12261e] border-[#34d399]/60 text-[#6ee7b7]'
                                  : 'bg-[#261b12] border-[#f59e0b]/60 text-[#fcd34d]'
                              }`}
                            >
                              {entry.recipe.craftableByHand
                                ? `À Mão / ${entry.stationDef.shortName}`
                                : entry.stationDef.shortName}
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-[#f8f3ea]">
                            {entry.outDef?.name ?? entry.recipe.outputItemId}
                          </h4>
                        </div>
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#94a3b8] leading-snug">
                        {entry.outDef?.description}
                      </p>

                      <div className="mt-2.5 pt-2 border-t border-[#222d3d] space-y-1">
                        {entry.ingredients.map((ing) => (
                          <div
                            key={ing.itemId}
                            className="flex items-center justify-between text-[11px]"
                          >
                            <span className="text-[#cbd5e1]">{ing.itemName}</span>
                            <span
                              className={`font-bold tabular-nums ${
                                ing.satisfied ? 'text-[#34d399]' : 'text-[#f87171]'
                              }`}
                            >
                              {hud.inventory.environmentInfiniteCrafting
                                ? `∞ / ${ing.required}`
                                : `${ing.available} / ${ing.required}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid={`craft-btn-${entry.recipe.id}`}
                      disabled={!entry.canCraft}
                      onClick={() => onCraftRecipe(entry.recipe.id)}
                      className={`w-full py-1.5 px-3 text-xs font-bold uppercase tracking-wider border transition-colors ${
                        entry.canCraft
                          ? 'bg-[#261d14] hover:bg-[#352719] border-[#e0b266] text-[#f4d799] cursor-pointer'
                          : 'bg-[#12171f] border-[#283242] text-[#64748b] cursor-not-allowed'
                      }`}
                    >
                      {!entry.hasSpace
                        ? 'Mochila Cheia'
                        : !entry.stationSatisfied
                          ? `Requer: ${entry.stationDef.shortName}`
                          : entry.canCraft
                            ? 'Fabricar'
                            : 'Materiais Insuficientes'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'building' && (
            <div
              data-testid="inventory-building-panel"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <div className="p-4 bg-[#111822] border border-[#334155]">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-12 h-12 flex items-center justify-center bg-[#0b1017] border border-[#c79248]">
                    <ItemVisualIcon
                      iconId="building_bench"
                      name="Mesa de Construção"
                      className="w-9 h-9"
                    />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#f4d799]">
                      Mesa de Construção Integrada
                    </h3>
                    <p className="text-xs text-[#94a3b8]">
                      Fixada permanentemente no Espaço 7 da Hotbar
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[#cbd5e1] leading-relaxed mb-4">
                  Use a Área C (Construção) a oeste do pátio central para testar fundações, muros,
                  portas funcionais, escadas e telhados com auto-encaixe e integridade estrutural.
                </p>
                <div className="flex items-center justify-between text-xs p-2.5 bg-[#0b1017] border border-[#263140] mb-4">
                  <span className="text-[#94a3b8]">Estruturas ativas na arena</span>
                  <span className="font-bold tabular-nums text-[#7dd3fc]">
                    {hud.building.placedCount}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="inventory-open-building-btn"
                  onClick={onOpenBuildingFromInventory}
                  className="w-full py-2 px-4 text-xs font-bold uppercase tracking-wider bg-[#261d14] hover:bg-[#352719] border border-[#e0b266] text-[#f4d799] cursor-pointer"
                >
                  Equipar Mesa [7] e Abrir Catálogo
                </button>
              </div>

              <div className="p-4 bg-[#111822] border border-[#334155] space-y-2 text-xs text-[#cbd5e1]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#d4a054]">
                  Atalhos do Modo Construção
                </h4>
                <div className="flex justify-between py-1 border-b border-[#222d3d]">
                  <span>Tecla [7] ou [B]</span>
                  <span className="text-[#f4d799] font-semibold">Entrar / Sair da Mesa</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#222d3d]">
                  <span>Tecla [Tab]</span>
                  <span className="text-[#f4d799] font-semibold">Abrir Catálogo Completo</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#222d3d]">
                  <span>Tecla [R] / Scroll</span>
                  <span className="text-[#f4d799] font-semibold">Rotacionar / Altura</span>
                </div>
                <div className="flex justify-between py-1">
                  <span>Tecla [G] / [F]</span>
                  <span className="text-[#f4d799] font-semibold">Snap / Remover ([F] Portas fora da Mesa)</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'knowledge' && (
            <div
              data-testid="inventory-knowledge-panel"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <div className="p-4 bg-[#111822] border border-[#334155] space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054]">
                  Habilidades Especiais (Z / X / C)
                </h3>
                <p className="text-xs text-[#cbd5e1] leading-relaxed">
                  Habilidades <strong>Instantâneas</strong> (Z e X) ativam no pressionar da tecla.
                  Habilidades <strong>Carregáveis</strong> (Espada [C] Corte de Ruptura e Arco [C]
                  Flecha Perfurante) carregam enquanto você mantém [C] pressionado e disparam ao
                  soltar com alcance, dano e potência proporcionais. Pressione RMB durante a carga
                  para cancelar sem entrar em recarga.
                </p>
              </div>

              <div className="p-4 bg-[#111822] border border-[#334155]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054] mb-2">
                  Mapa Expandido da Arena de Testes
                </h3>
                <div className="space-y-1.5">
                  {ARENA_TEST_ZONES.map((zone) => (
                    <div
                      key={zone.id}
                      className="flex items-center justify-between text-xs py-1 border-b border-[#222d3d] last:border-b-0"
                    >
                      <span className="font-semibold text-[#f4efe6]">{zone.name}</span>
                      <span className="text-[11px] text-[#94a3b8]">{zone.subtitle}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
