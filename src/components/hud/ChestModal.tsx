import React, { useState } from 'react';
import { ChestModalSnapshot, HUDStateSnapshot, InventoryHudStackView } from '../../game/core/types';
import {
  BUILDING_BENCH_SLOT_INDEX,
  VISIBLE_HOTBAR_SLOT_COUNT,
} from '../../game/equipment/equipmentSystem';
import { getItemDefinition } from '../../game/inventory/itemRegistry';
import { ChestTransferLocation } from '../../game/world/worldChestPersistence';
import { ItemVisualIcon } from '../inventory/ItemVisualIcon';

interface ChestModalProps {
  chest: ChestModalSnapshot;
  hud: HUDStateSnapshot;
  onMoveSlot: (
    chestId: string,
    from: ChestTransferLocation,
    to: ChestTransferLocation,
  ) => void;
  onQuickTransfer: (chestId: string, from: ChestTransferLocation) => void;
  onSplitStack: (chestId: string, from: ChestTransferLocation) => void;
  onClose: () => void;
}

function sameChestLoc(
  a: ChestTransferLocation | null,
  b: ChestTransferLocation | null,
): boolean {
  return Boolean(a && b && a.area === b.area && a.index === b.index);
}

export const ChestModal: React.FC<ChestModalProps> = ({
  chest,
  hud,
  onMoveSlot,
  onQuickTransfer,
  onSplitStack,
  onClose,
}) => {
  const [selectedLoc, setSelectedLoc] = useState<ChestTransferLocation | null>(null);
  const [dragSource, setDragSource] = useState<ChestTransferLocation | null>(null);

  const readStack = (loc: ChestTransferLocation | null): InventoryHudStackView | null => {
    if (!loc) return null;
    if (loc.area === 'chest') return chest.slots[loc.index] ?? null;
    if (loc.area === 'backpack') return hud.inventory.backpackSlots[loc.index] ?? null;
    return hud.inventory.hotbarStacks[loc.index] ?? null;
  };

  const handleSlotClick = (
    e: React.MouseEvent,
    loc: ChestTransferLocation,
    stack: InventoryHudStackView | null,
    locked = false,
  ) => {
    e.stopPropagation();
    if (locked) return;
    if (e.shiftKey && stack) {
      onQuickTransfer(chest.chestId, loc);
      setSelectedLoc(null);
      return;
    }
    if (selectedLoc) {
      if (sameChestLoc(selectedLoc, loc)) {
        setSelectedLoc(null);
        return;
      }
      if (readStack(selectedLoc)) {
        onMoveSlot(chest.chestId, selectedLoc, loc);
        setSelectedLoc(null);
        return;
      }
    }
    if (stack) {
      setSelectedLoc(loc);
    }
  };

  const handleSlotContext = (
    e: React.MouseEvent,
    loc: ChestTransferLocation,
    stack: InventoryHudStackView | null,
    locked = false,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (locked || !stack || stack.quantity <= 1) return;
    onSplitStack(chest.chestId, loc);
    setSelectedLoc(null);
  };

  const renderSlot = (
    loc: ChestTransferLocation,
    stack: InventoryHudStackView | null,
    opts: {
      testId: string;
      badge?: string;
      locked?: boolean;
    },
  ) => {
    const def = getItemDefinition(stack?.itemId);
    const isSelected = sameChestLoc(selectedLoc, loc);
    const locked = Boolean(opts.locked);

    return (
      <button
        key={opts.testId}
        type="button"
        data-testid={opts.testId}
        data-item-id={stack?.itemId ?? 'empty'}
        data-quantity={stack?.quantity ?? 0}
        draggable={!locked && Boolean(stack)}
        onDragStart={(e) => {
          if (locked || !stack) {
            e.preventDefault();
            return;
          }
          setDragSource(loc);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDragSource(null)}
        onDragOver={(e) => {
          if (!locked) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (locked || !dragSource) return;
          onMoveSlot(chest.chestId, dragSource, loc);
          setDragSource(null);
          setSelectedLoc(null);
        }}
        onClick={(e) => handleSlotClick(e, loc, stack, locked)}
        onContextMenu={(e) => handleSlotContext(e, loc, stack, locked)}
        title={
          def
            ? `${def.name}${stack && stack.quantity > 1 ? ` (x${stack.quantity})` : ''}`
            : 'Espaço vazio'
        }
        className={`relative w-11 h-11 sm:w-12 sm:h-12 flex items-center justify-center border transition-colors select-none ${
          locked
            ? 'bg-[#151e28] border-[#c79248]/50 opacity-80 cursor-not-allowed'
            : isSelected
              ? 'bg-[#1c2635] border-2 border-[#e0b266] shadow-[0_0_10px_rgba(224,178,102,0.25)] cursor-pointer'
              : stack
                ? 'bg-[#131b26] hover:bg-[#192433] border-[#455469] hover:border-[#c79248]/80 cursor-pointer'
                : 'bg-[#0c1118] hover:bg-[#121923] border-[#263140] cursor-pointer'
        }`}
      >
        {def && <ItemVisualIcon iconId={def.iconId} name={def.name} />}

        {stack && stack.quantity > 1 && (
          <span className="absolute top-0 left-0 px-1 h-[14px] flex items-center justify-center bg-[#090d13]/95 border-b border-r border-[#475569] text-[10px] font-extrabold tabular-nums text-[#f4efe6] leading-none">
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
                    Math.min(
                      1,
                      (stack.durability ?? stack.maxDurability ?? 1) /
                        (stack.maxDurability ?? 1),
                    ),
                  ) * 100,
                )}%`,
                backgroundColor: '#34d399',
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
      data-testid="chest-modal"
      role="dialog"
      aria-label={chest.label}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-30 flex items-center justify-center p-2 sm:p-4 bg-[#070b10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#0e141d] border-2 border-[#c79248]/85 shadow-[0_24px_64px_rgba(0,0,0,0.88)] text-[#f4efe6]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#d4a054] font-semibold">
              Armazenamento da Base · {chest.usedSlots}/{chest.capacity} espaços
            </p>
            <h2
              className="text-base sm:text-lg font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              {chest.label}
            </h2>
          </div>

          <button
            type="button"
            data-testid="chest-close-btn"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer"
          >
            [Esc] Fechar
          </button>
        </div>

        {chest.statusMessage && (
          <div
            data-testid="chest-status-message"
            className="px-4 py-1.5 bg-[#231910] border-b border-[#c79248]/50 text-xs font-semibold text-[#fcd34d]"
          >
            {chest.statusMessage}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Chest 20-slot Grid (5 cols x 4 rows) */}
          <div className="bg-[#111824] border border-[#2d3b4e] p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#f4d799]">
                Baú ({chest.usedSlots}/{chest.capacity})
              </span>
              <span className="text-[10px] text-[#94a3b8]">
                Clique ou Arraste · Shift+Clique transfere
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 w-fit">
              {chest.slots.map((st, idx) =>
                renderSlot({ area: 'chest', index: idx }, st, {
                  testId: `chest-slot-${idx}`,
                }),
              )}
            </div>
          </div>

          {/* Player Backpack (27) + Hotbar (7) */}
          <div className="bg-[#111824] border border-[#2d3b4e] p-3 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]">
                  Mochila ({hud.inventory.usedBackpackSlots}/{hud.inventory.backpackCapacity})
                </span>
                <span className="text-[10px] text-[#94a3b8]">
                  Botão Direito divide pilha
                </span>
              </div>
              <div className="grid grid-cols-9 gap-1 w-fit">
                {hud.inventory.backpackSlots.map((st, idx) =>
                  renderSlot({ area: 'backpack', index: idx }, st, {
                    testId: `chest-backpack-slot-${idx}`,
                  }),
                )}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1] mb-1.5">
                Barra Rápida
              </div>
              <div className="flex flex-wrap gap-1">
                {hud.inventory.hotbarStacks
                  .slice(0, VISIBLE_HOTBAR_SLOT_COUNT)
                  .map((st, idx) =>
                    renderSlot({ area: 'hotbar', index: idx }, st, {
                      testId: `chest-hotbar-slot-${idx}`,
                      badge: `${idx + 1}`,
                      locked: idx === BUILDING_BENCH_SLOT_INDEX,
                    }),
                  )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
