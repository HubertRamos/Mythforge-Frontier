import React from 'react';
import { WeaponIconId } from '../../game/core/types';

interface EquippedWeaponIconProps {
  iconId: WeaponIconId;
  name: string;
}

/**
 * Custom hand-crafted Mythforge Frontier SVG emblem for equipped weapons.
 * Extensible by iconId without coupling to combat or inventory logic.
 */
export const EquippedWeaponIcon: React.FC<EquippedWeaponIconProps> = ({ iconId, name }) => {
  if (iconId === 'ironbrand_sword') {
    return (
      <svg
        viewBox="0 0 36 36"
        className="w-[76%] h-[76%] pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
        role="img"
        aria-label={name}
      >
        {/* Dark silhouette rim for high legibility against dark forged slot */}
        <path
          d="M28.8 5.2 L30.8 7.2 L16.2 21.8 L14.2 19.8 Z"
          fill="#0b1017"
          stroke="#0b1017"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Forged steel blade body */}
        <polygon points="29.4,5.4 30.6,6.6 28.8,10.2 16.2,21.6 14.4,19.8 25.8,7.2" fill="#cbd5e1" />
        {/* Bevel top highlight edge */}
        <polygon points="29.4,5.4 30.1,6.1 15.6,20.6 14.9,19.9" fill="#f1f5f9" />
        {/* Central fuller groove */}
        <line x1="27.2" y1="8.8" x2="17.2" y2="18.8" stroke="#64748b" strokeWidth="1.2" />

        {/* Burnished bronze/gold crossguard */}
        <path
          d="M11.2 17.6 L18.4 24.8 L16.9 26.3 L9.7 19.1 Z"
          fill="#d4a054"
          stroke="#0b1017"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="14.1" cy="21.9" r="1.45" fill="#38bdf8" stroke="#0b1017" strokeWidth="0.8" />

        {/* Wrapped grip & bronze pommel */}
        <path
          d="M12.5 23.5 L8.6 27.4 L10.2 29.0 L14.1 25.1 Z"
          fill="#7c4728"
          stroke="#0b1017"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <circle cx="7.9" cy="28.1" r="2.1" fill="#d4a054" stroke="#0b1017" strokeWidth="1.1" />
      </svg>
    );
  }

  return null;
};
