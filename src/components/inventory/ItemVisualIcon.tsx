import React from 'react';
import { EquippedWeaponIcon } from '../hud/EquippedWeaponIcon';

interface ItemVisualIconProps {
  iconId: string;
  name: string;
  className?: string;
}

/**
 * Custom Mythforge Frontier SVG icon renderer covering weapons, armor pieces,
 * accessories, crafting materials, arrows, consumables, and the Building Bench.
 */
export const ItemVisualIcon: React.FC<ItemVisualIconProps> = ({
  iconId,
  name,
  className = 'w-[76%] h-[76%]',
}) => {
  if (iconId === 'ironbrand_sword' || iconId === 'oak_longbow' || iconId === 'building_bench') {
    return <EquippedWeaponIcon iconId={iconId} name={name} />;
  }

  if (iconId === 'runesteel_sword') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="29.5,5 31,6.5 29,10.5 16.5,22 14,19.5 25.5,7" fill="#bae6fd" stroke="#0b1017" strokeWidth="1.4" />
        <line x1="27.2" y1="8.4" x2="17.2" y2="18.4" stroke="#38bdf8" strokeWidth="1.8" />
        <path d="M11 17.4 L18.6 25 L17 26.6 L9.4 19 Z" fill="#e0b266" stroke="#0b1017" strokeWidth="1.2" />
        <circle cx="14" cy="22" r="1.7" fill="#67e8f9" stroke="#0b1017" strokeWidth="0.8" />
        <path d="M12.4 23.6 L8.4 27.6 L10 29.2 L14 25.2 Z" fill="#334155" stroke="#0b1017" strokeWidth="1" />
        <circle cx="7.8" cy="28.2" r="2.1" fill="#e0b266" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'ashwood_bow') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="12" y1="6" x2="12" y2="30" stroke="#e2e8f0" strokeWidth="1.2" />
        <path d="M12 6 C23 9.5, 23 26.5, 12 30" fill="none" stroke="#0b1017" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M12 6 C23 9.5, 23 26.5, 12 30" fill="none" stroke="#d4a054" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="12" cy="6" r="1.8" fill="#67e8f9" stroke="#0b1017" strokeWidth="0.9" />
        <circle cx="12" cy="30" r="1.8" fill="#67e8f9" stroke="#0b1017" strokeWidth="0.9" />
        <line x1="8" y1="18" x2="28" y2="18" stroke="#f8fafc" strokeWidth="1.8" strokeLinecap="round" />
        <polygon points="31,18 25.5,15.2 25.5,20.8" fill="#fde047" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'iron_helm') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M9 17 C9 9.5, 27 9.5, 27 17 L28 27 L21.5 27 L20 21 L16 21 L14.5 27 L8 27 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <rect x="16.5" y="7" width="3" height="11" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <path d="M11 19 L25 19" stroke="#0b1017" strokeWidth="2" />
        <path d="M12 15.5 C14 12.5, 22 12.5, 24 15.5" fill="none" stroke="#e2e8f0" strokeWidth="1.2" opacity="0.7" />
      </svg>
    );
  }

  if (iconId === 'vanguard_chestplate') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M7 10 L13 7 L18 10 L23 7 L29 10 L27 17 L24 16 L24 29 L12 29 L12 16 L9 17 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12 13 L24 13 L22 25 L14 25 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.1" />
        <polygon points="18,14 21,18 18,22 15,18" fill="#38bdf8" stroke="#0b1017" strokeWidth="0.9" />
        <path d="M6.5 11.5 C8.5 8.5, 11.5 8.5, 12.5 11.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <path d="M23.5 11.5 C24.5 8.5, 27.5 8.5, 29.5 11.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'leather_gloves') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M10 15 L10 24 L24 24 L25 14 L22 14 L22 10 L19 10 L19 14 L17 14 L17 9 L14 9 L14 14 L12 14 L12 11 L10 11 Z" fill="#8b5a36" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="9" y="23" width="16" height="4.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1.2" />
      </svg>
    );
  }

  if (iconId === 'iron_greaves') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M9 8 L17 8 L16.5 29 L10.5 29 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M19 8 L27 8 L25.5 29 L19.5 29 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="10" y="16" width="6.5" height="3.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <rect x="19.5" y="16" width="6.5" height="3.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'scout_boots') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M9 9 L16 9 L16 21 L22 23 L22 27 L8 27 Z" fill="#7c4f2b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M18 11 L25 11 L25 22 L30 24 L30 28 L17 28 Z" fill="#9a6439" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="9" y="9" width="7" height="3" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <rect x="18" y="11" width="7" height="3" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'vanguard_buckler') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="18" cy="18" r="11" fill="#475569" stroke="#0b1017" strokeWidth="1.8" />
        <circle cx="18" cy="18" r="8.5" fill="none" stroke="#d4a054" strokeWidth="2.2" />
        <circle cx="18" cy="18" r="3.4" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.1" />
      </svg>
    );
  }

  if (iconId === 'hunter_quiver') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="21" y1="7" x2="16" y2="16" stroke="#cbd5e1" strokeWidth="1.7" />
        <line x1="25" y1="9" x2="18" y2="17" stroke="#38bdf8" strokeWidth="1.7" />
        <line x1="27" y1="12" x2="20" y2="18" stroke="#cbd5e1" strokeWidth="1.7" />
        <path d="M15 13 L23 17 L16 29 L9 25 Z" fill="#7c4728" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M14.5 14 L22.5 18" stroke="#d4a054" strokeWidth="2.4" />
      </svg>
    );
  }

  if (iconId === 'bronze_signet') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="18" cy="20" r="8.5" fill="none" stroke="#0b1017" strokeWidth="5.4" />
        <circle cx="18" cy="20" r="8.5" fill="none" stroke="#d4a054" strokeWidth="3.2" />
        <polygon points="18,7 22,12 18,16 14,12" fill="#f59e0b" stroke="#0b1017" strokeWidth="1.2" />
      </svg>
    );
  }

  if (iconId === 'sky_amulet') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M11 8 Q18 16 25 8" fill="none" stroke="#d4a054" strokeWidth="2.2" />
        <polygon points="18,13 25,21 18,30 11,21" fill="#38bdf8" stroke="#0b1017" strokeWidth="1.5" />
        <polygon points="18,15.5 22,21 18,26.5 14,21" fill="#bae6fd" />
      </svg>
    );
  }

  if (iconId === 'healing_draught') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <rect x="15" y="6" width="6" height="4" fill="#b67d46" stroke="#0b1017" strokeWidth="1.1" />
        <path d="M14 10 L22 10 L21 14 L27 21 C28 24, 26 29, 22 29 L14 29 C10 29, 8 24, 9 21 L15 14 Z" fill="#dc2626" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12 22 C13 25, 16 27, 21 26" fill="none" stroke="#fca5a5" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'healing_potion_test') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <ellipse cx="18" cy="26" rx="11" ry="4.5" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.3" />
        <path d="M7 14 L29 14 L28 24 C28 28, 8 28, 8 24 Z" fill="#f1f5f9" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <ellipse cx="18" cy="14" rx="11" ry="4.2" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.3" />
        <ellipse cx="18" cy="15.5" rx="7.6" ry="3.0" fill="#b91c1c" stroke="#7f1d1d" strokeWidth="1" />
        <ellipse cx="15.5" cy="14.9" rx="2.3" ry="0.9" fill="#f87171" opacity="0.7" />
      </svg>
    );
  }

  if (iconId === 'hunting_arrows') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="7" y1="25" x2="24" y2="8" stroke="#e2e8f0" strokeWidth="2" />
        <polygon points="27,6 21.5,7.5 25.5,11.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="0.9" />
        <line x1="11" y1="28" x2="28" y2="11" stroke="#e2e8f0" strokeWidth="2" />
        <polygon points="31,9 25.5,10.5 29.5,14.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="0.9" />
        <path d="M6 26 L9 29 M10 29 L13 32" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'raw_iron') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="8,24 11,11 20,8 28,15 26,27 14,29" fill="#64748b" stroke="#0b1017" strokeWidth="1.6" />
        <polygon points="11,11 20,8 22,17 13,18" fill="#94a3b8" />
        <polygon points="18,19 25,18 24,25 16,25" fill="#cbd5e1" opacity="0.65" />
      </svg>
    );
  }

  if (iconId === 'coal') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="8,23 12,11 21,9 28,16 25,27 13,28" fill="#1e242d" stroke="#0b1017" strokeWidth="1.6" />
        <polygon points="12,11 21,9 22,17 14,18" fill="#374151" />
        <polygon points="17,19 25,17 23,24 15,24" fill="#4b5563" opacity="0.7" />
      </svg>
    );
  }

  if (iconId === 'wood_timber') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="6,19 23,10 30,14 13,24" fill="#9a6439" stroke="#0b1017" strokeWidth="1.4" />
        <polygon points="6,24 23,15 30,19 13,29" fill="#7c4728" stroke="#0b1017" strokeWidth="1.4" />
        <ellipse cx="9.5" cy="21.5" rx="2.5" ry="2.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'forged_stone') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <rect x="7" y="16" width="14" height="10" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" />
        <rect x="15" y="10" width="14" height="10" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
      </svg>
    );
  }

  if (iconId === 'earth_soil') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="18,7 29,12.5 29,23.5 18,29 7,23.5 7,12.5" fill="#6f4f37" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <polygon points="18,7 29,12.5 18,17.5 7,12.5" fill="#5c8b3f" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
        <polygon points="18,17.5 29,12.5 29,23.5 18,29" fill="#553c29" />
      </svg>
    );
  }

  if (iconId === 'coastal_sand') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M6 26 Q13 13 20 17 Q26 11 31 26 Z" fill="#dfb97a" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9 24 Q15 17 21 20" fill="none" stroke="#f5deb3" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (iconId === 'river_gravel') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="13" cy="22" r="5" fill="#7c7a72" stroke="#0b1017" strokeWidth="1.3" />
        <circle cx="22" cy="23" r="4.6" fill="#969285" stroke="#0b1017" strokeWidth="1.3" />
        <circle cx="17.5" cy="14.5" r="4.8" fill="#a8a296" stroke="#0b1017" strokeWidth="1.3" />
      </svg>
    );
  }

  if (iconId === 'camp_shovel' || iconId === 'reinforced_shovel') {
    const isTier2 = iconId === 'reinforced_shovel';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="8" y1="28" x2="21.5" y2="14.5" stroke="#0b1017" strokeWidth="4.2" strokeLinecap="round" />
        <line x1="8" y1="28" x2="21.5" y2="14.5" stroke="#9a6439" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M6.5 29.5 L10 26" stroke="#d4a054" strokeWidth="2.8" strokeLinecap="round" />
        <path
          d="M20 16 L24 12 L29 7 L28.5 14.5 L24 19 Z"
          fill={isTier2 ? '#bae6fd' : '#94a3b8'}
          stroke="#0b1017"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {isTier2 && <circle cx="23.5" cy="14.5" r="1.6" fill="#38bdf8" />}
      </svg>
    );
  }

  if (iconId === 'iron_pickaxe' || iconId === 'runesteel_pickaxe') {
    const isTier2 = iconId === 'runesteel_pickaxe';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="8" y1="28" x2="24" y2="12" stroke="#0b1017" strokeWidth="4.2" strokeLinecap="round" />
        <line x1="8" y1="28" x2="24" y2="12" stroke="#8b5a36" strokeWidth="2.4" strokeLinecap="round" />
        <path
          d="M12 9.5 C19 8.5, 25.5 12, 27.5 24 L24.5 21.5 C23 15, 19.5 12.5, 14 12 Z"
          fill={isTier2 ? '#7dd3fc' : '#cbd5e1'}
          stroke="#0b1017"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {isTier2 && <circle cx="22.8" cy="13.2" r="2" fill="#e0f2fe" stroke="#0284c7" strokeWidth="0.9" />}
      </svg>
    );
  }

  if (iconId === 'woodcutter_axe') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M8.5 28.5 Q16 20.5 24.5 10.5" fill="none" stroke="#0b1017" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M8.5 28.5 Q16 20.5 24.5 10.5" fill="none" stroke="#9a6439" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="8.5" cy="28.5" r="2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <path
          d="M19 10.5 L23.5 7.5 C27 10.5, 28.5 16, 26.5 21.5 L20.5 17.5 C19.5 15, 18.8 12.8, 19 10.5 Z"
          fill="#94a3b8"
          stroke="#0b1017"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path
          d="M24.2 8.2 C27 11.2, 28.2 15.8, 26.5 20.8"
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <rect x="17.8" y="10.2" width="4.2" height="4.4" rx="0.8" transform="rotate(-38 19.9 12.4)" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }

  if (iconId === 'terrain_leveler') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="18" y1="7" x2="18" y2="23" stroke="#0b1017" strokeWidth="4.4" strokeLinecap="round" />
        <line x1="18" y1="7" x2="18" y2="23" stroke="#9a6439" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="8" y="21.5" width="20" height="7" rx="1" fill="#d4a054" stroke="#0b1017" strokeWidth="1.5" />
        <line x1="11" y1="25" x2="25" y2="25" stroke="#475569" strokeWidth="1.8" />
      </svg>
    );
  }

  if (iconId === 'blasting_charge') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="16.5" cy="20.5" r="8.5" fill="#334155" stroke="#0b1017" strokeWidth="1.6" />
        <rect x="14" y="10.5" width="5" height="3.2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        <path d="M18.5 11 Q23 7 27 9" fill="none" stroke="#cbd5e1" strokeWidth="1.6" strokeLinecap="round" />
        <polygon points="28,6 29.5,9 32,8.5 29.8,10.8 31,13 28,11.5 25.5,13 26.8,10.5 25,8.5 27.2,9" fill="#fb923c" />
        <circle cx="14" cy="18" r="2" fill="#f97316" opacity="0.85" />
      </svg>
    );
  }

  if (iconId === 'flint_hatchet') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="8" y1="28" x2="23" y2="12" stroke="#0b1017" strokeWidth="4.2" strokeLinecap="round" />
        <line x1="8" y1="28" x2="23" y2="12" stroke="#8b5a36" strokeWidth="2.4" strokeLinecap="round" />
        <polygon points="19,10 27,8 29,15 22,19" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" />
        <line x1="20" y1="13" x2="24" y2="16" stroke="#d4a054" strokeWidth="1.8" />
      </svg>
    );
  }

  if (iconId === 'stone_pickaxe') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <line x1="8" y1="28" x2="23" y2="13" stroke="#0b1017" strokeWidth="4.2" strokeLinecap="round" />
        <line x1="8" y1="28" x2="23" y2="13" stroke="#8b5a36" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M12 10 Q21 8 28 22 L24 21 Q20 13 13 13 Z" fill="#78716c" stroke="#0b1017" strokeWidth="1.4" />
      </svg>
    );
  }

  if (iconId === 'foraging_knife') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M15 21 L27 7 Q30 10 22 22 Z" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        <line x1="14" y1="22" x2="9" y2="28" stroke="#e5dcc5" strokeWidth="4" strokeLinecap="round" />
        <line x1="14" y1="22" x2="9" y2="28" stroke="#7c4728" strokeWidth="1.6" strokeDasharray="2 2" />
      </svg>
    );
  }

  // Category A: Vegetação & orgânicos
  if (iconId === 'wood_twigs') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M7 26 L26 10 M17 17 L13 9 M19 16 L28 19 M10 28 L29 22" stroke="#7c4728" strokeWidth="2.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (iconId === 'plant_fiber' || iconId === 'dry_thatch' || iconId === 'plant_cordage') {
    const col = iconId === 'dry_thatch' ? '#d4a054' : iconId === 'plant_cordage' ? '#b68c52' : '#4ade80';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        {iconId === 'plant_cordage' ? (
          <>
            <circle cx="18" cy="18" r="9.5" fill="none" stroke="#0b1017" strokeWidth="5.5" />
            <circle cx="18" cy="18" r="9.5" fill="none" stroke={col} strokeWidth="3.5" strokeDasharray="3 2" />
          </>
        ) : (
          <path d="M10 28 Q14 14 12 8 M16 28 Q18 15 20 7 M22 28 Q23 17 28 11" fill="none" stroke={col} strokeWidth="3" strokeLinecap="round" />
        )}
      </svg>
    );
  }
  if (iconId === 'vine_rope') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M8 12 Q18 7 25 14 Q30 20 20 24 Q10 26 14 18" fill="none" stroke="#15803d" strokeWidth="3.4" strokeLinecap="round" />
        <circle cx="24" cy="13" r="2.3" fill="#4ade80" />
        <circle cx="14" cy="24" r="2.3" fill="#4ade80" />
      </svg>
    );
  }
  if (iconId === 'tree_bark' || iconId === 'tanned_leather' || iconId === 'raw_hide') {
    const fill = iconId === 'tree_bark' ? '#5c3a21' : iconId === 'tanned_leather' ? '#b45309' : '#d6b28f';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M9 10 L18 12 L27 9 L25 18 L28 27 L18 25 L8 28 L11 18 Z" fill={fill} stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M14 15 L14 22 M21 14 L21 21" stroke="#0b1017" strokeWidth="1.2" opacity="0.45" />
      </svg>
    );
  }
  if (iconId === 'tree_resin' || iconId === 'amber_fossil') {
    const fill = iconId === 'amber_fossil' ? '#f59e0b' : '#fbbf24';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M18 6 C25 14, 27 22, 24 27 C21 30, 15 30, 12 27 C9 22, 11 14, 18 6 Z" fill={fill} stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="16" cy="21" r="2.2" fill="#fef3c7" opacity="0.75" />
      </svg>
    );
  }
  if (iconId === 'wild_mushroom') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <rect x="15" y="18" width="6" height="11" rx="2" fill="#efe2c5" stroke="#0b1017" strokeWidth="1.4" />
        <path d="M7 19 C7 9, 29 9, 29 19 Z" fill="#dc2626" stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="14" cy="14" r="1.8" fill="#fef3c7" />
        <circle cx="22" cy="15" r="1.5" fill="#fef3c7" />
      </svg>
    );
  }
  if (iconId === 'wild_berries' || iconId === 'berry_ration') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M12 12 Q18 7 24 12" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="13" cy="20" r="4.5" fill="#7e22ce" stroke="#0b1017" strokeWidth="1.3" />
        <circle cx="22" cy="19" r="4.5" fill="#be123c" stroke="#0b1017" strokeWidth="1.3" />
        <circle cx="17.5" cy="25" r="4.5" fill="#9333ea" stroke="#0b1017" strokeWidth="1.3" />
      </svg>
    );
  }
  if (iconId === 'wild_seeds') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <ellipse cx="12" cy="21" rx="3.2" ry="5" transform="rotate(-20 12 21)" fill="#d4a054" stroke="#0b1017" strokeWidth="1.3" />
        <ellipse cx="22" cy="22" rx="3.2" ry="5" transform="rotate(22 22 22)" fill="#ca8a04" stroke="#0b1017" strokeWidth="1.3" />
        <ellipse cx="18" cy="13" rx="3" ry="4.8" fill="#eab308" stroke="#0b1017" strokeWidth="1.3" />
      </svg>
    );
  }
  if (iconId === 'medicinal_herb' || iconId === 'aquatic_lotus') {
    const col = iconId === 'aquatic_lotus' ? '#f472b6' : '#10b981';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M18 29 L18 12" stroke="#15803d" strokeWidth="2.2" />
        <path d="M18 24 Q9 20 9 13 Q15 13 18 20 Z" fill={col} stroke="#0b1017" strokeWidth="1.2" />
        <path d="M18 24 Q27 20 27 13 Q21 13 18 20 Z" fill={col} stroke="#0b1017" strokeWidth="1.2" />
        <path d="M18 19 Q14 10 18 6 Q22 10 18 19 Z" fill={iconId === 'aquatic_lotus' ? '#fbcfe8' : '#34d399'} stroke="#0b1017" strokeWidth="1.2" />
      </svg>
    );
  }

  // Category B: Minerais & Lingotes
  if (
    iconId === 'raw_copper' ||
    iconId === 'raw_tin' ||
    iconId === 'raw_silver' ||
    iconId === 'raw_gold' ||
    iconId === 'sulfur' ||
    iconId === 'flint'
  ) {
    const col =
      iconId === 'raw_copper'
        ? '#ea580c'
        : iconId === 'raw_tin'
          ? '#94a3b8'
          : iconId === 'raw_silver'
            ? '#e2e8f0'
            : iconId === 'raw_gold'
              ? '#facc15'
              : iconId === 'sulfur'
                ? '#fde047'
                : '#475569';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="8,24 12,10 21,8 28,15 25,27 13,29" fill={col} stroke="#0b1017" strokeWidth="1.5" />
        <polygon points="12,10 21,8 21,17 14,18" fill="#ffffff" opacity="0.28" />
      </svg>
    );
  }
  if (iconId === 'raw_quartz' || iconId === 'abyssal_crystal') {
    const col = iconId === 'abyssal_crystal' ? '#818cf8' : '#f8fafc';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="18,5 25,14 22,29 14,29 11,14" fill={col} stroke="#0b1017" strokeWidth="1.4" />
        <polygon points="24,12 30,19 26,29 21,29" fill={col} stroke="#0b1017" strokeWidth="1.2" opacity="0.85" />
      </svg>
    );
  }
  if (
    iconId === 'copper_ingot' ||
    iconId === 'bronze_ingot' ||
    iconId === 'iron_ingot' ||
    iconId === 'silver_ingot' ||
    iconId === 'gold_ingot' ||
    iconId === 'runesteel_ingot'
  ) {
    const col =
      iconId === 'copper_ingot'
        ? '#ea580c'
        : iconId === 'bronze_ingot'
          ? '#d97706'
          : iconId === 'silver_ingot'
            ? '#e2e8f0'
            : iconId === 'gold_ingot'
              ? '#facc15'
              : iconId === 'runesteel_ingot'
                ? '#38bdf8'
                : '#94a3b8';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="7,22 14,13 29,13 22,22" fill={col} stroke="#0b1017" strokeWidth="1.4" />
        <polygon points="7,22 22,22 22,27 7,27" fill={col} stroke="#0b1017" strokeWidth="1.4" opacity="0.85" />
        <polygon points="22,22 29,13 29,18 22,27" fill={col} stroke="#0b1017" strokeWidth="1.4" opacity="0.7" />
      </svg>
    );
  }

  // Category C: Criaturas
  if (iconId === 'raw_meat' || iconId === 'cooked_meat') {
    const meatFill = iconId === 'cooked_meat' ? '#9a3412' : '#dc2626';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <ellipse cx="18" cy="19" rx="10" ry="7.5" fill={meatFill} stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="15" cy="18" r="2.8" fill="#fef3c7" stroke="#0b1017" strokeWidth="1" />
      </svg>
    );
  }
  if (iconId === 'animal_bone') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M10 24 L24 10" stroke="#e2e8f0" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="9" cy="23" r="3" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.2" />
        <circle cx="12" cy="26" r="3" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.2" />
        <circle cx="24" cy="9" r="3" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.2" />
        <circle cx="27" cy="12" r="3" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.2" />
      </svg>
    );
  }
  if (iconId === 'bird_feather') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M9 27 Q14 14 27 8 Q25 19 14 24 Z" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.4" />
        <line x1="8" y1="28" x2="25" y2="10" stroke="#475569" strokeWidth="1.5" />
      </svg>
    );
  }
  if (iconId === 'beast_fang' || iconId === 'horn_antler') {
    const col = iconId === 'horn_antler' ? '#d6c29f' : '#f8fafc';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M11 8 Q14 22 26 28 Q20 17 17 8 Z" fill={col} stroke="#0b1017" strokeWidth="1.5" />
      </svg>
    );
  }
  if (iconId === 'animal_tendon') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M8 22 C13 10, 23 26, 28 14" fill="none" stroke="#fca5a5" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M8 22 C13 10, 23 26, 28 14" fill="none" stroke="#0b1017" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (iconId === 'creature_scale') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="18,7 27,15 22,28 14,28 9,15" fill="#14b8a6" stroke="#0b1017" strokeWidth="1.5" />
        <path d="M13 18 Q18 22 23 18" fill="none" stroke="#99f6e4" strokeWidth="1.6" />
      </svg>
    );
  }

  // Category D: Aquáticos
  if (iconId === 'raw_fish' || iconId === 'roasted_fish') {
    const fishFill = iconId === 'roasted_fish' ? '#c2410c' : '#38bdf8';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M10 18 Q18 9 28 18 Q18 27 10 18 Z" fill={fishFill} stroke="#0b1017" strokeWidth="1.5" />
        <polygon points="10,18 5,13 5,23" fill={fishFill} stroke="#0b1017" strokeWidth="1.4" />
        <circle cx="22" cy="17" r="1.4" fill="#0b1017" />
      </svg>
    );
  }
  if (iconId === 'sea_kelp') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M13 29 Q9 20 15 14 Q18 9 14 6" fill="none" stroke="#15803d" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M22 29 Q27 21 20 15 Q17 10 23 7" fill="none" stroke="#22c55e" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (iconId === 'seashell') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M8 22 C8 11, 28 11, 28 22 L21 28 L15 28 Z" fill="#fde68a" stroke="#0b1017" strokeWidth="1.5" />
        <line x1="18" y1="27" x2="18" y2="14" stroke="#b45309" strokeWidth="1.2" />
        <line x1="18" y1="27" x2="12" y2="16" stroke="#b45309" strokeWidth="1.2" />
        <line x1="18" y1="27" x2="24" y2="16" stroke="#b45309" strokeWidth="1.2" />
      </svg>
    );
  }
  if (iconId === 'river_pearl') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="18" cy="18" r="8.5" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="15" cy="15" r="2.5" fill="#bae6fd" />
      </svg>
    );
  }
  if (iconId === 'coral_fragment') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <path d="M18 28 L18 14 M18 19 L11 11 M18 16 L26 10 M13 14 L10 8" stroke="#fb7185" strokeWidth="3.6" strokeLinecap="round" />
      </svg>
    );
  }

  // Category E & Alchemical / Salve
  if (iconId === 'ember_core') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <circle cx="18" cy="18" r="9" fill="#ea580c" stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="18" cy="18" r="4.5" fill="#fde047" />
      </svg>
    );
  }
  if (iconId === 'ancient_relic_fragment') {
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <polygon points="11,9 25,7 27,25 14,29 9,20" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" />
        <path d="M15 13 L21 13 L18 22 M14 18 L22 18" fill="none" stroke="#38bdf8" strokeWidth="1.8" />
      </svg>
    );
  }
  if (iconId === 'alchemical_reagent' || iconId === 'herbal_salve') {
    const col = iconId === 'alchemical_reagent' ? '#a855f7' : '#22c55e';
    return (
      <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
        <rect x="14" y="7" width="8" height="4" fill="#b67d46" stroke="#0b1017" strokeWidth="1.1" />
        <circle cx="18" cy="21" r="8.5" fill={col} stroke="#0b1017" strokeWidth="1.5" />
        <circle cx="15" cy="19" r="2.2" fill="#ffffff" opacity="0.55" />
      </svg>
    );
  }

  // arcane_shard / fallback
  return (
    <svg viewBox="0 0 36 36" className={`${className} pointer-events-none`} role="img" aria-label={name}>
      <polygon points="18,5 26,15 21,30 13,30 10,16" fill="#22d3ee" stroke="#0b1017" strokeWidth="1.5" />
      <polygon points="18,7 22,16 18,27 14,16" fill="#a5f3fc" />
    </svg>
  );
};
