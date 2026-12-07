import React, { useEffect, useRef, useState } from 'react';

interface HealthDisplayProps {
  hp: number;
  maxHp: number;
}

/**
 * Horizontal crimson vitality bar with smooth CSS transitions for both damage and healing,
 * plus a subtle delayed damage-drain trail.
 */
export const HealthDisplay: React.FC<HealthDisplayProps> = React.memo(({ hp, maxHp }) => {
  const safeMax = Math.max(1, maxHp);
  const clampedHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
  const [trailHp, setTrailHp] = useState(clampedHp);
  const prevHpRef = useRef(clampedHp);

  useEffect(() => {
    if (clampedHp < prevHpRef.current) {
      const timer = window.setTimeout(() => {
        setTrailHp(clampedHp);
      }, 240);
      prevHpRef.current = clampedHp;
      return () => window.clearTimeout(timer);
    }
    prevHpRef.current = clampedHp;
    setTrailHp(clampedHp);
  }, [clampedHp]);

  const pct = (clampedHp / safeMax) * 100;
  const trailPct = Math.max(pct, (trailHp / safeMax) * 100);

  return (
    <div data-testid="health-display" className="w-full">
      <div className="relative h-2.5 sm:h-3 w-full bg-[#1a1114] border border-[#4f2d32] overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 bg-[#d97706]/70 transition-[width] duration-300 ease-out"
          style={{ width: `${trailPct}%` }}
        />
        <div
          data-testid="health-bar-fill"
          className="absolute inset-y-0 left-0 bg-[#c93b2b] transition-[width] duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
});
