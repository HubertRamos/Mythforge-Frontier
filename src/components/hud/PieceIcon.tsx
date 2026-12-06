import React from 'react';
import { BuildingPieceId } from '../../game/building/buildingTypes';

interface PieceIconProps {
  pieceId: BuildingPieceId;
  name?: string;
  className?: string;
}

/**
 * Hand-crafted medieval carpentry SVG emblems for each modular 3D building piece.
 * Styled to match the dark-forged slate + warm oak + burnished bronze HUD palette.
 */
export const PieceIcon: React.FC<PieceIconProps> = ({
  pieceId,
  name,
  className = 'w-[72%] h-[72%]',
}) => {
  const baseClass = `${className} pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]`;

  switch (pieceId) {
    case 'foundation':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fundação'}>
          {/* Stone plinth base */}
          <polygon
            points="5,20 18,27 31,20 31,25 18,32 5,25"
            fill="#64748b"
            stroke="#0b1017"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <polygon
            points="5,20 18,27 18,32 5,25"
            fill="#475569"
            stroke="#0b1017"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          {/* Timber deck top */}
          <polygon
            points="5,15 18,8 31,15 18,22"
            fill="#b67d46"
            stroke="#0b1017"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Plank seams & rim */}
          <polygon
            points="5,15 18,22 31,15 31,19.5 18,26.5 5,19.5"
            fill="#8b5a2b"
            stroke="#0b1017"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <line x1="11.5" y1="11.5" x2="24.5" y2="18.5" stroke="#5b3819" strokeWidth="1.1" />
          <line x1="14.5" y1="10" x2="27.5" y2="17" stroke="#5b3819" strokeWidth="1.1" />
        </svg>
      );

    case 'pillar':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pilar'}>
          {/* Stone pedestal */}
          <polygon
            points="10,27 26,27 28,31 8,31"
            fill="#64748b"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          {/* Vertical oak shaft */}
          <rect
            x="14"
            y="8"
            width="8"
            height="19"
            fill="#9b6737"
            stroke="#0b1017"
            strokeWidth="1.4"
          />
          {/* Highlight bevel */}
          <rect x="15" y="9" width="2.4" height="17" fill="#c78e52" />
          {/* Iron straps */}
          <rect x="13" y="12" width="10" height="2.2" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="13" y="21" width="10" height="2.2" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          {/* Timber capital */}
          <polygon
            points="10,5 26,5 24,9 12,9"
            fill="#b67d46"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'wall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede'}>
          {/* Wall panel */}
          <rect
            x="5"
            y="7"
            width="26"
            height="22"
            rx="1"
            fill="#9b6737"
            stroke="#0b1017"
            strokeWidth="1.5"
          />
          {/* Inner plaster/timber plank lines */}
          <line x1="9" y1="14" x2="27" y2="14" stroke="#6b4420" strokeWidth="1.1" />
          <line x1="9" y1="21" x2="27" y2="21" stroke="#6b4420" strokeWidth="1.1" />
          {/* Half-timbered diagonal brace */}
          <line x1="8" y1="26" x2="28" y2="10" stroke="#4a2e16" strokeWidth="2.8" />
          <line x1="8" y1="26" x2="28" y2="10" stroke="#c78e52" strokeWidth="1.1" />
          {/* Outer heavy timber posts & sill */}
          <rect x="5" y="7" width="3.5" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="27.5" y="7" width="3.5" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="7" width="26" height="3.2" fill="#7c5027" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="25.8" width="26" height="3.2" fill="#5b3819" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'doorframe':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portal'}>
          {/* Outer wall frame */}
          <path
            d="M5 7 H31 V29 H23.5 V15.5 H12.5 V29 H5 Z"
            fill="#9b6737"
            stroke="#0b1017"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {/* Doorway void highlight */}
          <rect
            x="13"
            y="16"
            width="10"
            height="13"
            fill="#101824"
            stroke="#0b1017"
            strokeWidth="1.1"
          />
          {/* Heavy lintel & jamb trim */}
          <rect x="11.5" y="13.2" width="13" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="7" width="26" height="3" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'door':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta'}>
          {/* Oak door leaf */}
          <rect
            x="10"
            y="5"
            width="16"
            height="26"
            rx="1"
            fill="#8b5a2b"
            stroke="#0b1017"
            strokeWidth="1.5"
          />
          {/* Vertical board seams */}
          <line x1="15.2" y1="6" x2="15.2" y2="30" stroke="#4f3116" strokeWidth="1.1" />
          <line x1="20.8" y1="6" x2="20.8" y2="30" stroke="#4f3116" strokeWidth="1.1" />
          {/* Iron hinge straps */}
          <rect x="10" y="10" width="9" height="2.4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="10" y="23" width="9" height="2.4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          {/* Iron ring handle */}
          <circle cx="22.5" cy="18.5" r="2.2" fill="none" stroke="#e0b266" strokeWidth="1.6" />
          <circle cx="22.5" cy="18.5" r="0.8" fill="#e0b266" />
        </svg>
      );

    case 'floor':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso / Teto'}>
          {/* Isometric timber slab */}
          <polygon
            points="4,17 18,10 32,17 18,24"
            fill="#c78e52"
            stroke="#0b1017"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <polygon
            points="4,17 18,24 32,17 32,21 18,28 4,21"
            fill="#7c5027"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          {/* Plank grooves */}
          <line x1="9" y1="14.5" x2="23" y2="21.5" stroke="#5b3819" strokeWidth="1.1" />
          <line x1="13.5" y1="12.2" x2="27.5" y2="19.2" stroke="#5b3819" strokeWidth="1.1" />
          {/* Iron corner brackets */}
          <circle cx="18" cy="17" r="1.4" fill="#475569" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'stair':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada'}>
          {/* Side timber stringer */}
          <polygon
            points="6,29 6,23 12,23 12,17 18,17 18,11 24,11 24,6 30,6 30,29"
            fill="#6b4420"
            stroke="#0b1017"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Step treads highlighted */}
          <rect x="6" y="23" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="12" y="17" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="18" y="11" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="24" y="6" width="6.5" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          {/* Handrail line */}
          <line x1="7" y1="19" x2="26" y2="4.5" stroke="#c78e52" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'roof':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado'}>
          {/* Gable timber under-triangle */}
          <polygon
            points="7,25 18,10 29,25"
            fill="#6b4420"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          {/* Left & Right shingle slopes */}
          <polygon
            points="3,24 18,8 21,10 6,26"
            fill="#a45c34"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <polygon
            points="33,24 18,8 15,10 30,26"
            fill="#854524"
            stroke="#0b1017"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          {/* Ridge beam */}
          <circle cx="18" cy="9" r="2.2" fill="#d4a054" stroke="#0b1017" strokeWidth="1.1" />
          {/* Horizontal tie beam */}
          <rect x="8" y="23.5" width="20" height="3" fill="#b67d46" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );
  }
};
