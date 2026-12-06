import React from 'react';
import { HUDStateSnapshot } from '../../game/core/types';
import { AbilityBar } from './AbilityBar';
import { Hotbar } from './Hotbar';
import { PlayerStatus } from './PlayerStatus';

interface HUDRootProps {
  hud: HUDStateSnapshot;
}

/**
 * Official Mythforge Frontier Main Gameplay HUD.
 * Unified bottom-center dock:
 * - Left: Compact PlayerStatus (HealthDisplay + LevelDisplay)
 * - Right: Dynamic AbilityBar flush above the 7-slot Hotbar
 * Plus the discrete centered 3D aiming reticle during active gameplay.
 */
export const HUDRoot: React.FC<HUDRootProps> = ({ hud }) => {
  return (
    <div
      data-testid="hud-root"
      className="fixed inset-0 z-10 pointer-events-none select-none"
    >
      {/* Discrete Fixed Center-Screen 3D Aiming Crosshair */}
      {hud.phase === 'playing' && (
        <div
          data-testid="center-crosshair"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 32 32"
            className={`w-7 h-7 transition-transform duration-100 ${
              hud.isDefending || hud.comboStep > 0 ? 'scale-90' : 'scale-100'
            }`}
          >
            <g stroke="#0b1118" strokeWidth="3" strokeLinecap="round" opacity="0.72">
              <line x1="16" y1="5" x2="16" y2="11" />
              <line x1="16" y1="21" x2="16" y2="27" />
              <line x1="5" y1="16" x2="11" y2="16" />
              <line x1="21" y1="16" x2="27" y2="16" />
            </g>
            <g
              stroke={hud.isDefending ? '#38bdf8' : '#f4efe6'}
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <line x1="16" y1="5" x2="16" y2="11" />
              <line x1="16" y1="21" x2="16" y2="27" />
              <line x1="5" y1="16" x2="11" y2="16" />
              <line x1="21" y1="16" x2="27" y2="16" />
            </g>
            <circle
              cx="16"
              cy="16"
              r="1.7"
              fill={hud.isDefending ? '#38bdf8' : '#7dd3fc'}
              stroke="#0b1118"
              strokeWidth="0.9"
            />
          </svg>
        </div>
      )}

      {/* Unified Bottom-Center Composition: [PlayerStatus] | [AbilityBar + 7-Slot Hotbar] */}
      <div
        data-testid="hud-bottom-dock"
        className="fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 flex items-end justify-center gap-1.5 sm:gap-2.5 md:gap-3"
      >
        <PlayerStatus
          hp={hud.playerHp}
          maxHp={hud.playerMaxHp}
          level={hud.playerLevel}
        />

        <div
          data-testid="hud-equipment-dock"
          className="flex flex-col items-center"
        >
          <AbilityBar abilities={hud.equippedAbilities} />
          <Hotbar slots={hud.hotbarSlots} selectedIndex={hud.selectedHotbarIndex} />
        </div>
      </div>
    </div>
  );
};
