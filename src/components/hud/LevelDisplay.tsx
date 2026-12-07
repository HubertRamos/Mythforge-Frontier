import React from 'react';

interface LevelDisplayProps {
  level: number | null;
}

/**
 * Compact character level readout sourced from the progression system.
 * Renders an uninitialized dash when no progression system is active yet.
 */
export const LevelDisplay: React.FC<LevelDisplayProps> = React.memo(({ level }) => {
  const hasLevel = level !== null && Number.isFinite(level);

  return (
    <span
      data-testid="player-level-value"
      data-level={hasLevel ? String(level) : 'unassigned'}
      className="text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-[#d4a054] tabular-nums whitespace-nowrap shrink-0"
    >
      {hasLevel ? `Nv. ${Math.round(level)}` : 'Nv. —'}
    </span>
  );
});
