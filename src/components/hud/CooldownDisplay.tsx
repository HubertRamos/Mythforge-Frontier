import React from 'react';

interface CooldownDisplayProps {
  cooldownRemaining: number;
  maxCooldown: number;
  abilityKey: string;
}

/**
 * Real-time radial + scrim cooldown presentation rendered on top of an ability icon
 * only while the ability is recharging.
 */
export const CooldownDisplay: React.FC<CooldownDisplayProps> = ({
  cooldownRemaining,
  maxCooldown,
  abilityKey,
}) => {
  if (cooldownRemaining <= 0.04) {
    return null;
  }

  const ratio = Math.min(1, Math.max(0, cooldownRemaining / Math.max(0.1, maxCooldown)));
  const sweepDeg = Math.round(ratio * 360);

  return (
    <div
      data-testid={`ability-cooldown-${abilityKey}`}
      className="absolute inset-0 flex items-center justify-center bg-[#080b10]/65 pointer-events-none"
      style={{
        backgroundImage: `conic-gradient(from 0deg, rgba(8, 12, 18, 0.84) ${sweepDeg}deg, rgba(8, 12, 18, 0.18) ${sweepDeg}deg)`,
      }}
    >
      <span className="text-[11px] sm:text-xs font-bold text-[#f4efe6] tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
        {cooldownRemaining.toFixed(1)}s
      </span>
    </div>
  );
};
