import React from 'react';
import { HotbarSlotHudView } from '../../game/core/types';
import { HotbarSlot } from './HotbarSlot';

export const VISIBLE_HOTBAR_SLOTS = 7;

interface HotbarProps {
  slots: readonly HotbarSlotHudView[];
  selectedIndex: number;
  onSelectSlot?: (slotIndex: number) => void;
}

/**
 * Minimalist 7-slot equipment hotbar presentation backed by the existing inventory state.
 */
export const Hotbar: React.FC<HotbarProps> = React.memo(({ slots, selectedIndex, onSelectSlot }) => {
  const visibleSlots = slots.slice(0, VISIBLE_HOTBAR_SLOTS);

  return (
    <div
      data-testid="hotbar"
      role="region"
      aria-label="Equipment Hotbar"
      className="flex items-center gap-[3px] sm:gap-1.5 p-1 sm:p-2 bg-[#0d1219]/84 border border-[#455365]/85 shadow-[0_10px_28px_rgba(5,9,15,0.58)]"
    >
      {visibleSlots.map((slot) => (
        <HotbarSlot
          key={slot.slotIndex}
          slot={slot}
          selected={slot.slotIndex === selectedIndex}
          onSelect={onSelectSlot}
        />
      ))}
    </div>
  );
});
