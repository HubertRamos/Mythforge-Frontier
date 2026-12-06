import React from 'react';
import { EquippedAbilityHudView } from '../../game/core/types';
import { AbilitySlot } from './AbilitySlot';

interface AbilityBarProps {
  abilities: readonly EquippedAbilityHudView[];
}

/**
 * Dynamic horizontal bar seated directly atop the hotbar as an integrated extension.
 * Automatically hides when the currently equipped item grants zero special abilities.
 */
export const AbilityBar: React.FC<AbilityBarProps> = ({ abilities }) => {
  if (abilities.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="ability-bar"
      aria-label="Equipped Weapon Abilities"
      className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 py-1 bg-[#0d1219]/84 border border-[#455365]/85 border-b-0"
    >
      {abilities.map((ability) => (
        <AbilitySlot key={ability.id} ability={ability} />
      ))}
    </div>
  );
};
