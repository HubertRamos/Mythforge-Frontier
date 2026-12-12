import React from 'react';
import { HotbarSlotHudView } from '../../game/core/types';
import { ItemVisualIcon } from '../inventory/ItemVisualIcon';

interface HotbarSlotProps {
  slot: HotbarSlotHudView;
  selected: boolean;
  onSelect?: (slotIndex: number) => void;
}

/**
 * Individual hotbar cell: highlights the active slot, shows equipped item icon centered,
 * shows stack quantity when > 1, and keeps empty slots visible yet discreet.
 */
export const HotbarSlot: React.FC<HotbarSlotProps> = React.memo(({ slot, selected, onSelect }) => {
  const isEmpty = !slot.itemId || !slot.iconId;
  const isBuildingBench = slot.kind === 'building_tool';
  const qty = slot.quantity ?? 1;
  const hasDurability = !isEmpty && (slot.maxDurability ?? 0) > 0;
  const durMax = slot.maxDurability ?? 1;
  const durCur = slot.durability ?? durMax;
  const durRatio = hasDurability ? Math.max(0, Math.min(1, durCur / durMax)) : 1;
  const durColor =
    durRatio > 0.5 ? '#34d399' : durRatio > 0.22 ? '#f59e0b' : '#ef4444';

  return (
    <button
      type="button"
      data-testid={`hotbar-slot-${slot.slotIndex}`}
      data-selected={selected ? 'true' : 'false'}
      data-empty={isEmpty ? 'true' : 'false'}
      data-kind={slot.kind ?? 'empty'}
      data-quantity={isEmpty ? 0 : qty}
      data-durability={hasDurability ? durCur : undefined}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => onSelect?.(slot.slotIndex)}
      title={slot.itemName ? `${slot.itemName} [${slot.slotIndex + 1}]` : `Espaço ${slot.slotIndex + 1}`}
      aria-label={slot.itemName ? `${slot.itemName}, Slot ${slot.slotIndex + 1}` : `Empty Slot ${slot.slotIndex + 1}`}
      className={`relative w-[26px] h-[26px] sm:w-10 sm:h-10 md:w-11 md:h-11 flex items-center justify-center transition-colors duration-150 pointer-events-auto cursor-pointer ${
        selected
          ? 'bg-[#1c2635]/92 border-2 border-[#e0b266] shadow-[inset_0_0_8px_rgba(224,178,102,0.16),0_0_10px_rgba(224,178,102,0.18)]'
          : isEmpty
            ? 'bg-[#111720]/64 border border-[#2d3848]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'
            : isBuildingBench
              ? 'bg-[#17212b]/90 border border-[#c79248]/70 hover:border-[#e0b266]'
              : 'bg-[#16202c]/86 border border-[#4a5a6f] hover:border-[#94a3b8]'
      }`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-[2px] bg-[#f4d799]"
        />
      )}

      {slot.iconId && slot.itemName && (
        <ItemVisualIcon iconId={slot.iconId} name={slot.itemName} />
      )}

      {!isEmpty && qty > 1 && (
        <span className="absolute top-0 left-0 px-1 h-[12px] flex items-center justify-center bg-[#090d13]/92 border-b border-r border-[#3e4c5e] text-[9px] font-extrabold tabular-nums text-[#f4efe6] leading-none">
          {qty}
        </span>
      )}

      {hasDurability && (
        <span
          aria-hidden="true"
          className="absolute bottom-[1px] left-[2px] right-[14px] h-[2.5px] bg-[#0b1017]/90 overflow-hidden"
        >
          <span
            className="block h-full"
            style={{ width: `${Math.round(durRatio * 100)}%`, backgroundColor: durColor }}
          />
        </span>
      )}

      <span
        className={`absolute bottom-0 right-0 px-1 h-[12px] sm:h-[13px] flex items-center justify-center text-[8px] sm:text-[9px] font-bold leading-none border-t border-l ${
          selected
            ? 'bg-[#0c1118]/95 border-[#e0b266]/75 text-[#f4d799]'
            : 'bg-[#0b0f16]/90 border-[#2d3848] text-[#94a3b8]'
        }`}
      >
        {slot.slotIndex + 1}
      </span>
    </button>
  );
});
