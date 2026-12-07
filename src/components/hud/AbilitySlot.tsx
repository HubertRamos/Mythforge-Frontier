import React from 'react';
import { AbilityIconId, EquippedAbilityHudView } from '../../game/core/types';
import { CooldownDisplay } from './CooldownDisplay';

interface AbilitySlotProps {
  ability: EquippedAbilityHudView;
}

const AbilityIconSvg: React.FC<{ iconId: AbilityIconId; ready: boolean }> = ({ iconId, ready }) => {
  const opacityClass = ready ? 'opacity-100' : 'opacity-60';

  if (iconId === 'lightning_slash') {
    return (
      <svg
        viewBox="0 0 32 32"
        className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
        aria-hidden="true"
      >
        <path
          d="M5 24 L15 17 L13 14 L27 6 L19 16 L21 19 L8 26 Z"
          fill="#a5f3fc"
          stroke="#0a0f16"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M6 12 L14 8" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M18 25 L26 21" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'devastating_cleave') {
    return (
      <svg
        viewBox="0 0 32 32"
        className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
        aria-hidden="true"
      >
        <path
          d="M6 22 C4 12, 12 5, 23 7 C26 7.5, 28 9.5, 27 12 C21 9.5, 13 11, 10.5 18 C9.5 21, 9 23.5, 11 25.5 C8.5 25.5, 6.8 24.2, 6 22 Z"
          fill="#fbbf24"
          stroke="#0a0f16"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M16 18 L26 26" stroke="#e2e8f0" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M14 23 L19 18" stroke="#d4a054" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'explosive_arrow') {
    return (
      <svg
        viewBox="0 0 32 32"
        className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
        aria-hidden="true"
      >
        <path
          d="M21 5 L23 10 L28 9 L24 14 L28 18 L22 18 L21 23 L17 18 L12 18 L16 14 L13 9 L18 11 Z"
          fill="#f97316"
          stroke="#0a0f16"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="21" cy="14" r="2.4" fill="#fde047" />
        <path d="M5 27 L17 15" stroke="#f4efe6" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M4 23 L7 25 L9 28" stroke="#fb923c" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'arrow_rain') {
    return (
      <svg
        viewBox="0 0 32 32"
        className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
        aria-hidden="true"
      >
        <ellipse
          cx="16"
          cy="25"
          rx="10"
          ry="3"
          fill="#fbbf24"
          fillOpacity="0.22"
          stroke="#fbbf24"
          strokeWidth="1.4"
        />
        <path d="M9 5 L12 17 M16 4 L16 20 M23 6 L20 18" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" />
        <path d="M10.5 15.5 L12.3 18.5 L13.8 15" fill="#fbbf24" />
        <path d="M14.2 18.5 L16 22 L17.8 18.5" fill="#fde047" />
        <path d="M18.2 16 L19.8 19.5 L21.7 16.5" fill="#fbbf24" />
      </svg>
    );
  }

  if (iconId === 'piercing_arrow') {
    return (
      <svg
        viewBox="0 0 32 32"
        className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
        aria-hidden="true"
      >
        <ellipse
          cx="13"
          cy="19"
          rx="3"
          ry="6"
          transform="rotate(-45 13 19)"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="1.6"
        />
        <ellipse
          cx="19"
          cy="13"
          rx="2.6"
          ry="5.2"
          transform="rotate(-45 19 13)"
          fill="none"
          stroke="#a5f3fc"
          strokeWidth="1.5"
        />
        <path d="M5 27 L25 7" stroke="#f8fafc" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M20 7 L27 5 L25 12 Z" fill="#fde047" stroke="#0a0f16" strokeWidth="1" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 32 32"
      className={`w-[70%] h-[70%] pointer-events-none ${opacityClass}`}
      aria-hidden="true"
    >
      <path
        d="M9 24 C15 21, 20 15, 22 7 C25 11, 26 17, 23 22 C20 26.5, 14 27, 9 24 Z"
        fill="#38bdf8"
        stroke="#0a0f16"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M6 17 L15 13" stroke="#f1f5f9" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 22 L12 19" stroke="#7dd3fc" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Individual special ability slot synced to equipped weapon capability and live cooldown state.
 */
export const AbilitySlot: React.FC<AbilitySlotProps> = ({ ability }) => {
  return (
    <div
      data-testid={`ability-slot-${ability.key}`}
      data-key={ability.key}
      data-ready={ability.isReady ? 'true' : 'false'}
      data-active={ability.isActive ? 'true' : 'false'}
      aria-label={`${ability.name} (${ability.key.toUpperCase()})`}
      className={`relative w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 flex items-center justify-center border transition-transform duration-150 ${
        ability.isActive
          ? 'bg-[#192c3d]/92 border-[#7dd3fc] scale-[1.03]'
          : ability.isReady
            ? 'bg-[#141c26]/90 border-[#5c6d82]'
            : 'bg-[#10151d]/84 border-[#2f3b4b]'
      }`}
    >
      <AbilityIconSvg iconId={ability.iconId} ready={ability.isReady} />

      <CooldownDisplay
        cooldownRemaining={ability.cooldownRemaining}
        maxCooldown={ability.maxCooldown}
        abilityKey={ability.key}
      />

      {/* Crisp Keycap Badge tucked cleanly inside bottom-right */}
      <span
        data-testid={`ability-key-${ability.key}`}
        className={`absolute bottom-0 right-0 px-1 h-[13px] sm:h-[14px] flex items-center justify-center text-[9px] sm:text-[10px] font-extrabold uppercase leading-none border-t border-l ${
          ability.isReady
            ? 'bg-[#0c1118]/95 border-[#c79248]/70 text-[#f4efe6]'
            : 'bg-[#0b0f16]/95 border-[#3b4758] text-[#94a3b8]'
        }`}
      >
        {ability.key.toUpperCase()}
      </span>
    </div>
  );
};
