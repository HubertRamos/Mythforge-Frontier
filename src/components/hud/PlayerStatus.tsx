import React from 'react';
import { HealthDisplay } from './HealthDisplay';
import { LevelDisplay } from './LevelDisplay';

interface PlayerStatusProps {
  hp: number;
  maxHp: number;
  level: number | null;
}

/**
 * Compact left-side player status dock containing strictly Level and Vitality (HP).
 * Styled to align seamlessly beside the 7-slot hotbar.
 */
export const PlayerStatus: React.FC<PlayerStatusProps> = React.memo(({ hp, maxHp, level }) => {
  const safeMax = Math.max(1, Math.round(maxHp));
  const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp)));

  return (
    <div
      data-testid="player-status"
      aria-label="Player Status"
      className="shrink-0 w-[98px] sm:w-[178px] md:w-[208px] h-[36px] sm:h-[58px] md:h-[62px] flex flex-col justify-center px-1.5 sm:px-3 py-1 sm:py-2 bg-[#0d1219]/84 border border-[#455365]/85 shadow-[0_10px_28px_rgba(5,9,15,0.58)]"
    >
      <div className="flex items-baseline justify-between gap-1 sm:gap-2 mb-1 sm:mb-1.5">
        <LevelDisplay level={level} />
        <span
          data-testid="player-hp-value"
          className="text-[10px] sm:text-xs font-extrabold tracking-tight text-[#f4efe6] tabular-nums whitespace-nowrap"
        >
          {safeHp} / {safeMax}
        </span>
      </div>
      <HealthDisplay hp={safeHp} maxHp={safeMax} />
    </div>
  );
});
