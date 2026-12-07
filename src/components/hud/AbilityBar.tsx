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
function abilitiesEqual(
  a: readonly EquippedAbilityHudView[],
  b: readonly EquippedAbilityHudView[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.isReady !== y.isReady ||
      x.isActive !== y.isActive ||
      x.isCharging !== y.isCharging ||
      x.isFullCharge !== y.isFullCharge ||
      Math.abs(x.cooldownRemaining - y.cooldownRemaining) > 0.04 ||
      Math.abs(x.chargeRatio - y.chargeRatio) > 0.01
    ) {
      return false;
    }
  }
  return true;
}

export const AbilityBar: React.FC<AbilityBarProps> = React.memo(
  ({ abilities }) => {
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
  },
  (prev, next) => abilitiesEqual(prev.abilities, next.abilities),
);
