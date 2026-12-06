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

  if (iconId === 'oak_longbow') {
    return (
      <svg
        viewBox="0 0 36 36"
        className="w-[78%] h-[78%] pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
        role="img"
        aria-label={name}
      >
        {/* Bowstring */}
        <line x1="12" y1="6.5" x2="12" y2="29.5" stroke="#cbd5e1" strokeWidth="1.2" />
        {/* Curved oak bow stave */}
        <path
          d="M12 6.5 C22 10.5, 22 25.5, 12 29.5"
          fill="none"
          stroke="#0b1017"
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        <path
          d="M12 6.5 C22 10.5, 22 25.5, 12 29.5"
          fill="none"
          stroke="#b67d46"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Bronze limb tips */}
        <circle cx="12" cy="6.5" r="1.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
        <circle cx="12" cy="29.5" r="1.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
        {/* Nocked arrow shaft & glowing fletching */}
        <line x1="8.5" y1="18" x2="27.5" y2="18" stroke="#0b1017" strokeWidth="3.0" strokeLinecap="round" />
        <line x1="8.5" y1="18" x2="27.5" y2="18" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
        <polygon points="30.5,18 25.2,15.3 25.2,20.7" fill="#d4a054" stroke="#0b1017" strokeWidth="1" strokeLinejoin="round" />
        <polygon points="7.5,18 11.2,15.8 10.2,18 11.2,20.2" fill="#38bdf8" stroke="#0b1017" strokeWidth="0.8" strokeLinejoin="round" />
      </svg>
    );
  }

  if (iconId === 'building_bench') {
    return (
      <svg
        viewBox="0 0 36 36"
        className="w-[78%] h-[78%] pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
        role="img"
        aria-label={name}
      >
        {/* Workbench legs */}
        <rect x="6.5" y="19" width="3.5" height="11" fill="#6b4420" stroke="#0b1017" strokeWidth="1.2" />
        <rect x="26" y="19" width="3.5" height="11" fill="#6b4420" stroke="#0b1017" strokeWidth="1.2" />
        <rect x="8.5" y="24" width="19" height="2.6" fill="#523317" stroke="#0b1017" strokeWidth="1" />
        {/* Heavy oak tabletop */}
        <polygon
          points="4,15 32,15 30,20 6,20"
          fill="#b67d46"
          stroke="#0b1017"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <rect x="5" y="12.5" width="26" height="3.2" fill="#d4a054" stroke="#0b1017" strokeWidth="1.3" />
        {/* Rolled blueprint scroll on left */}
        <rect
          x="7"
          y="8.5"
          width="10"
          height="4.5"
          rx="1.5"
          fill="#7dd3fc"
          stroke="#0b1017"
          strokeWidth="1.2"
        />
        <line x1="9.5" y1="10.7" x2="14.5" y2="10.7" stroke="#0c4a6e" strokeWidth="1.1" />
        {/* Forged carpenter's hammer on right */}
        <line x1="20" y1="13" x2="26.5" y2="7" stroke="#7c4728" strokeWidth="2.4" strokeLinecap="round" />
        <rect
          x="23.5"
          y="4.5"
          width="6.5"
          height="3.8"
          rx="0.6"
          transform="rotate(38 26.5 6.4)"
          fill="#cbd5e1"
          stroke="#0b1017"
          strokeWidth="1.1"
        />
      </svg>
    );
  }

  return null;
};
