import React from 'react';
import { HotbarSlotHudView } from '../../game/core/types';
import { EquippedWeaponIcon } from './EquippedWeaponIcon';

interface HotbarSlotProps {
  slot: HotbarSlotHudView;
  selected: boolean;
}

/**
 * Individual hotbar cell: highlights the active slot, shows equipped item icon centered,
 * and keeps empty slots visible yet discreet.
 */
export const HotbarSlot: React.FC<HotbarSlotProps> = ({ slot, selected }) => {
  const isEmpty = !slot.itemId || !slot.iconId;

  return (
    <div
      data-testid={`hotbar-slot-${slot.slotIndex}`}
      data-selected={selected ? 'true' : 'false'}
      data-empty={isEmpty ? 'true' : 'false'}
      aria-label={slot.itemName ? `${slot.itemName}, Slot ${slot.slotIndex + 1}` : `Empty Slot ${slot.slotIndex + 1}`}
      className={`relative w-[28px] h-[28px] sm:w-10 sm:h-10 md:w-11 md:h-11 flex items-center justify-center transition-colors duration-150 ${
        selected
          ? 'bg-[#1c2635]/92 border-2 border-[#e0b266] shadow-[inset_0_0_8px_rgba(224,178,102,0.16),0_0_10px_rgba(224,178,102,0.18)]'
          : isEmpty
            ? 'bg-[#111720]/64 border border-[#2d3848]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'
            : 'bg-[#16202c]/86 border border-[#4a5a6f]'
      }`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-[2px] bg-[#f4d799]"
        />
      )}

      {slot.iconId && slot.itemName && (
        <EquippedWeaponIcon iconId={slot.iconId} name={slot.itemName} />
      )}
    </div>
  );
};
