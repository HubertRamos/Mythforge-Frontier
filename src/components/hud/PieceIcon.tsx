import React from 'react';
import { BuildingPieceId } from '../../game/building/buildingTypes';

interface PieceIconProps {
  pieceId: BuildingPieceId;
  name?: string;
  className?: string;
}

/**
 * Hand-crafted medieval carpentry & masonry SVG emblems for all 39 modular 3D building pieces.
 * Styled to match the dark-forged slate + warm oak + burnished bronze HUD palette.
 */
export const PieceIcon: React.FC<PieceIconProps> = ({
  pieceId,
  name,
  className = 'w-[72%] h-[72%]',
}) => {
  const baseClass = `${className} pointer-events-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]`;

  switch (pieceId) {
    // ──────────────────────────────────────────────────────────────────────────
    // FUNDAÇÕES E ESTRUTURAS (7)
    // ──────────────────────────────────────────────────────────────────────────
    case 'foundation':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fundação'}>
          <polygon points="5,20 18,27 31,20 31,25 18,32 5,25" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,20 18,27 18,32 5,25" fill="#475569" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <polygon points="5,15 18,8 31,15 18,22" fill="#b67d46" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,15 18,22 31,15 31,19.5 18,26.5 5,19.5" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <line x1="11.5" y1="11.5" x2="24.5" y2="18.5" stroke="#5b3819" strokeWidth="1.1" />
          <line x1="14.5" y1="10" x2="27.5" y2="17" stroke="#5b3819" strokeWidth="1.1" />
        </svg>
      );

    case 'foundation_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fundação de Pedra'}>
          <polygon points="5,19 18,26 31,19 31,26 18,33 5,26" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,19 18,26 18,33 5,26" fill="#475569" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <polygon points="5,14 18,7 31,14 18,21" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,14 18,21 31,14 31,19 18,26 5,19" fill="#6e7b8b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <line x1="11" y1="11" x2="25" y2="18" stroke="#475569" strokeWidth="1.1" />
          <line x1="11" y1="18" x2="25" y2="11" stroke="#475569" strokeWidth="1.1" />
        </svg>
      );

    case 'foundation_elevated':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Base Elevada'}>
          <polygon points="5,16 18,23 31,16 31,29 18,35 5,29" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,16 18,23 18,35 5,29" fill="#475569" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <line x1="5" y1="22" x2="18" y2="29" stroke="#334155" strokeWidth="1.2" />
          <line x1="18" y1="29" x2="31" y2="22" stroke="#334155" strokeWidth="1.2" />
          <polygon points="5,11 18,4 31,11 18,18" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,11 18,18 31,11 31,16 18,23 5,16" fill="#7d8a9a" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );

    case 'pillar':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pilar'}>
          <polygon points="10,27 26,27 28,31 8,31" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="14" y="8" width="8" height="19" fill="#9b6737" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="15" y="9" width="2.4" height="17" fill="#c78e52" />
          <rect x="13" y="12" width="10" height="2.2" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="13" y="21" width="10" height="2.2" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          <polygon points="10,5 26,5 24,9 12,9" fill="#b67d46" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );

    case 'pillar_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pilar de Pedra'}>
          <polygon points="9,27 27,27 29,31 7,31" fill="#475569" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="13" y="9" width="10" height="18" fill="#8a96a6" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="14.2" y="10" width="2.5" height="16" fill="#b4bfcc" />
          <line x1="13" y1="15" x2="23" y2="15" stroke="#475569" strokeWidth="1.2" />
          <line x1="13" y1="21" x2="23" y2="21" stroke="#475569" strokeWidth="1.2" />
          <polygon points="9,5 27,5 25,9 11,9" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );

    case 'beam_horizontal':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Viga Horizontal'}>
          <rect x="4" y="13" width="28" height="8" rx="1" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="4" y="13" width="28" height="2.6" fill="#c78e52" stroke="#0b1017" strokeWidth="0.9" />
          <polygon points="6,21 11,21 6,27" fill="#6b4420" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <polygon points="30,21 25,21 30,27" fill="#6b4420" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <rect x="16" y="12.5" width="4" height="9" fill="#475569" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'structural_corner':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Canto Estrutural'}>
          <polygon points="8,27 28,27 30,31 6,31" fill="#475569" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="10" y="7" width="16" height="20" fill="#7c8a99" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="10" y="9" width="7" height="5" fill="#9fb0c2" stroke="#0b1017" strokeWidth="1" />
          <rect x="17" y="14" width="9" height="6" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
          <rect x="10" y="20" width="8" height="7" fill="#9fb0c2" stroke="#0b1017" strokeWidth="1" />
          <polygon points="8,4 28,4 26,8 10,8" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // PAREDES E FACHADAS (9)
    // ──────────────────────────────────────────────────────────────────────────
    case 'wall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede'}>
          <rect x="5" y="7" width="26" height="22" rx="1" fill="#9b6737" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="9" y1="14" x2="27" y2="14" stroke="#6b4420" strokeWidth="1.1" />
          <line x1="9" y1="21" x2="27" y2="21" stroke="#6b4420" strokeWidth="1.1" />
          <line x1="8" y1="26" x2="28" y2="10" stroke="#4a2e16" strokeWidth="2.8" />
          <line x1="8" y1="26" x2="28" y2="10" stroke="#c78e52" strokeWidth="1.1" />
          <rect x="5" y="7" width="3.5" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="27.5" y="7" width="3.5" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="7" width="26" height="3.2" fill="#7c5027" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="25.8" width="26" height="3.2" fill="#5b3819" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'wall_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede de Pedra'}>
          <rect x="5" y="7" width="26" height="22" rx="1" fill="#7b8796" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="5" y1="14" x2="31" y2="14" stroke="#334155" strokeWidth="1.2" />
          <line x1="5" y1="21" x2="31" y2="21" stroke="#334155" strokeWidth="1.2" />
          <line x1="13" y1="7" x2="13" y2="14" stroke="#334155" strokeWidth="1.2" />
          <line x1="23" y1="7" x2="23" y2="14" stroke="#334155" strokeWidth="1.2" />
          <line x1="18" y1="14" x2="18" y2="21" stroke="#334155" strokeWidth="1.2" />
          <line x1="12" y1="21" x2="12" y2="29" stroke="#334155" strokeWidth="1.2" />
          <line x1="24" y1="21" x2="24" y2="29" stroke="#334155" strokeWidth="1.2" />
          <rect x="5" y="25" width="26" height="4" fill="#475569" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'wall_plaster':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Rebocada'}>
          <rect x="5" y="7" width="26" height="22" rx="1" fill="#e5dccb" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="5" y="7" width="3.2" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="27.8" y="7" width="3.2" height="22" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="16.5" y="7" width="3" height="22" fill="#7c5027" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="5" y="16" width="26" height="2.6" fill="#7c5027" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="5" y="7" width="26" height="3" fill="#5b3819" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="25.5" width="26" height="3.5" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'half_wall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Meia Parede'}>
          <rect x="5" y="17" width="26" height="12" rx="1" fill="#7b8796" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="4" y="14.5" width="28" height="3.5" fill="#b67d46" stroke="#0b1017" strokeWidth="1.2" />
          <line x1="14" y1="18" x2="14" y2="29" stroke="#334155" strokeWidth="1.1" />
          <line x1="22" y1="18" x2="22" y2="29" stroke="#334155" strokeWidth="1.1" />
          <line x1="5" y1="23" x2="31" y2="23" stroke="#334155" strokeWidth="1.1" />
        </svg>
      );

    case 'window_wall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede com Janela'}>
          <path d="M5 7 H31 V29 H5 Z M13 13 V22 H23 V13 Z" fill="#e5dccb" fillRule="evenodd" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="13" y="13" width="10" height="9" fill="#1e293b" stroke="#6b4420" strokeWidth="1.6" />
          <rect x="12" y="21.5" width="12" height="2.4" fill="#9b6737" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="5" y="7" width="26" height="3" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="25.5" width="26" height="3.5" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'window_wall_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Janela Larga'}>
          <path d="M4 7 H32 V29 H4 Z M9 13 V21.5 H27 V13 Z" fill="#e5dccb" fillRule="evenodd" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="9" y="13" width="18" height="8.5" fill="#1e293b" stroke="#6b4420" strokeWidth="1.5" />
          <line x1="18" y1="13" x2="18" y2="21.5" stroke="#9b6737" strokeWidth="1.6" />
          <rect x="8" y="21" width="20" height="2.4" fill="#9b6737" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="4" y="7" width="28" height="3" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'doorframe':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portal'}>
          <path d="M5 7 H31 V29 H23.5 V15.5 H12.5 V29 H5 Z" fill="#9b6737" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="13" y="16" width="10" height="13" fill="#101824" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="11.5" y="13.2" width="13" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
          <rect x="5" y="7" width="26" height="3" fill="#6b4420" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'doorframe_double':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portal Duplo'}>
          <path d="M4 7 H32 V29 H26.5 V14.5 H9.5 V29 H4 Z" fill="#7c8a99" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="10" y="15" width="16" height="14" fill="#101824" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="8.5" y="12.2" width="19" height="2.8" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
          <rect x="4" y="7" width="28" height="3" fill="#475569" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'wall_gable':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Empena Triangular'}>
          <polygon points="4,27 18,9 32,27" fill="#e5dccb" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="18" y1="10" x2="18" y2="27" stroke="#6b4420" strokeWidth="2.2" />
          <line x1="11" y1="19" x2="25" y2="19" stroke="#6b4420" strokeWidth="1.8" />
          <polygon points="4,27 18,9 32,27 28.5,27 18,13 7.5,27" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // PORTAS E JANELAS (6)
    // ──────────────────────────────────────────────────────────────────────────
    case 'door':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta'}>
          <rect x="10" y="5" width="16" height="26" rx="1" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="15.2" y1="6" x2="15.2" y2="30" stroke="#4f3116" strokeWidth="1.1" />
          <line x1="20.8" y1="6" x2="20.8" y2="30" stroke="#4f3116" strokeWidth="1.1" />
          <rect x="10" y="10" width="9" height="2.4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="10" y="23" width="9" height="2.4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          <circle cx="22.5" cy="18.5" r="2.2" fill="none" stroke="#e0b266" strokeWidth="1.6" />
          <circle cx="22.5" cy="18.5" r="0.8" fill="#e0b266" />
        </svg>
      );

    case 'door_ornate':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta Ornamentada'}>
          <rect x="10" y="5" width="16" height="26" rx="1" fill="#6f411e" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="12.5" y="7.5" width="11" height="8" fill="#9b6737" stroke="#d4a054" strokeWidth="1.1" />
          <rect x="12.5" y="18.5" width="11" height="10" fill="#9b6737" stroke="#d4a054" strokeWidth="1.1" />
          <circle cx="18" cy="11.5" r="2" fill="#e0b266" stroke="#0b1017" strokeWidth="0.8" />
          <circle cx="22.5" cy="17.5" r="1.5" fill="#e0b266" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'door_double':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta Dupla'}>
          <rect x="5.5" y="6" width="12.5" height="24" fill="#7c4b23" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="18" y="6" width="12.5" height="24" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="7.5" y="9" width="8.5" height="7" fill="#a8703b" stroke="#d4a054" strokeWidth="0.9" />
          <rect x="20" y="9" width="8.5" height="7" fill="#a8703b" stroke="#d4a054" strokeWidth="0.9" />
          <circle cx="15.5" cy="19" r="1.4" fill="#e0b266" stroke="#0b1017" strokeWidth="0.8" />
          <circle cx="20.5" cy="19" r="1.4" fill="#e0b266" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'window_small':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela Pequena'}>
          <rect x="8" y="8" width="20" height="20" rx="1" fill="#78bdf2" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="8" y="8" width="20" height="20" fill="none" stroke="#8b5a2b" strokeWidth="3" />
          <line x1="18" y1="8" x2="18" y2="28" stroke="#6b4420" strokeWidth="2.2" />
          <line x1="8" y1="18" x2="28" y2="18" stroke="#6b4420" strokeWidth="2.2" />
          <line x1="11" y1="11" x2="15" y2="15" stroke="#e0f2fe" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'window_large':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela Grande'}>
          <rect x="4.5" y="9" width="27" height="18" rx="1" fill="#78bdf2" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="4.5" y="9" width="27" height="18" fill="none" stroke="#8b5a2b" strokeWidth="2.8" />
          <line x1="13.5" y1="9" x2="13.5" y2="27" stroke="#6b4420" strokeWidth="2" />
          <line x1="22.5" y1="9" x2="22.5" y2="27" stroke="#6b4420" strokeWidth="2" />
          <line x1="4.5" y1="18" x2="31.5" y2="18" stroke="#6b4420" strokeWidth="1.8" />
          <line x1="7" y1="12" x2="11" y2="16" stroke="#e0f2fe" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );

    case 'window_arched':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela em Arco'}>
          <path d="M9 28 V16 A9 9 0 0 1 27 16 V28 Z" fill="#78bdf2" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M9 28 V16 A9 9 0 0 1 27 16 V28 Z" fill="none" stroke="#6b4420" strokeWidth="2.6" />
          <line x1="18" y1="7.5" x2="18" y2="28" stroke="#6b4420" strokeWidth="2" />
          <line x1="9" y1="18" x2="27" y2="18" stroke="#6b4420" strokeWidth="1.8" />
          <line x1="12.5" y1="13" x2="15.5" y2="16" stroke="#e0f2fe" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // TELHADOS (6)
    // ──────────────────────────────────────────────────────────────────────────
    case 'roof':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado'}>
          <polygon points="7,25 18,10 29,25" fill="#6b4420" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <polygon points="3,24 18,8 21,10 6,26" fill="#a45c34" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <polygon points="33,24 18,8 15,10 30,26" fill="#854524" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <circle cx="18" cy="9" r="2.2" fill="#d4a054" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="8" y="23.5" width="20" height="3" fill="#b67d46" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'roof_steep':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Íngreme'}>
          <polygon points="6,28 18,5 30,28" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="4,28 18,4 20,7 7,29" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <polygon points="32,28 18,4 16,7 29,29" fill="#475569" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <line x1="10" y1="20" x2="26" y2="20" stroke="#334155" strokeWidth="1.3" />
          <circle cx="18" cy="5.5" r="2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'roof_gable':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Duas Águas'}>
          <polygon points="5,26 18,9 31,26" fill="#9b6737" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <polygon points="3,24 18,7 33,24 30,26.5 18,11 6,26.5" fill="#9a4f2d" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="8" y="23.5" width="20" height="3" fill="#b67d46" stroke="#0b1017" strokeWidth="1" />
          <circle cx="18" cy="18" r="2.2" fill="#1e293b" stroke="#d4a054" strokeWidth="1" />
        </svg>
      );

    case 'roof_corner':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado de Canto'}>
          <polygon points="18,6 31,22 18,30" fill="#7a3e21" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="18,6 5,22 18,30" fill="#a45c34" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="18" y1="6" x2="18" y2="30" stroke="#d4a054" strokeWidth="1.8" />
        </svg>
      );

    case 'roof_ridge':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Cumeeira'}>
          <polygon points="5,21 18,12 31,21 31,25 18,16 5,25" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="16,13.5 18,8 20,13.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1.1" strokeLinejoin="round" />
          <rect x="6" y="13" width="24" height="3.2" rx="1" fill="#c78e52" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'roof_eave':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Beiral'}>
          <polygon points="5,13 31,13 28,19 5,19" fill="#9a4f2d" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="7" y="19" width="4" height="7" fill="#6b4420" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="16" y="19" width="4" height="7" fill="#6b4420" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="25" y="19" width="4" height="7" fill="#6b4420" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // PISOS E PAVIMENTOS (6)
    // ──────────────────────────────────────────────────────────────────────────
    case 'floor':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso / Teto'}>
          <polygon points="4,17 18,10 32,17 18,24" fill="#c78e52" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="4,17 18,24 32,17 32,21 18,28 4,21" fill="#7c5027" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <line x1="9" y1="14.5" x2="23" y2="21.5" stroke="#5b3819" strokeWidth="1.1" />
          <line x1="13.5" y1="12.2" x2="27.5" y2="19.2" stroke="#5b3819" strokeWidth="1.1" />
          <circle cx="18" cy="17" r="1.4" fill="#475569" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'floor_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso de Pedra'}>
          <polygon points="4,17 18,10 32,17 18,24" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="4,17 18,24 32,17 32,21.5 18,28.5 4,21.5" fill="#526071" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <line x1="11" y1="13.5" x2="25" y2="20.5" stroke="#475569" strokeWidth="1.1" />
          <line x1="11" y1="20.5" x2="25" y2="13.5" stroke="#475569" strokeWidth="1.1" />
        </svg>
      );

    case 'stair':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada'}>
          <polygon points="6,29 6,23 12,23 12,17 18,17 18,11 24,11 24,6 30,6 30,29" fill="#6b4420" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="6" y="23" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="12" y="17" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="18" y="11" width="7" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="24" y="6" width="6.5" height="2.6" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <line x1="7" y1="19" x2="26" y2="4.5" stroke="#c78e52" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'stair_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada de Pedra'}>
          <polygon points="5,29 5,23 13,23 13,17 21,17 21,11 31,11 31,29" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="5" y="23" width="9" height="2.6" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="13" y="17" width="9" height="2.6" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="21" y="11" width="10" height="2.6" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.9" />
        </svg>
      );

    case 'balcony':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Sacada'}>
          <polygon points="5,23 18,17 31,23 18,29" fill="#b67d46" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="5,23 18,29 31,23 31,26 18,32 5,26" fill="#6b4420" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <line x1="7" y1="22" x2="7" y2="12" stroke="#9b6737" strokeWidth="2.2" />
          <line x1="18" y1="27" x2="18" y2="16" stroke="#9b6737" strokeWidth="2.2" />
          <line x1="29" y1="22" x2="29" y2="12" stroke="#9b6737" strokeWidth="2.2" />
          <polyline points="7,12 18,16.5 29,12" fill="none" stroke="#d4a054" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      );

    case 'railing':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parapeito'}>
          <rect x="5" y="11" width="26" height="3.2" fill="#c78e52" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="5" y="24" width="26" height="3" fill="#6b4420" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="7" y="14" width="3" height="10" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1" />
          <rect x="13.5" y="14" width="2.4" height="10" fill="#9b6737" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="20" y="14" width="2.4" height="10" fill="#9b6737" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="26" y="14" width="3" height="10" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // DETALHES ARQUITETÔNICOS (5)
    // ──────────────────────────────────────────────────────────────────────────
    case 'arch':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Arco de Pedra'}>
          <path d="M5 7 H31 V30 H24.5 V19 A6.5 6.5 0 0 0 11.5 19 V30 H5 Z" fill="#8a96a6" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="15.5,7 20.5,7 19.5,12 16.5,12" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'cornice':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Cornija'}>
          <polygon points="4,12 32,12 30,17 6,17" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="6" y="17" width="24" height="4" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="8" y="21" width="3.2" height="4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="16.4" y="21" width="3.2" height="4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="24.8" y="21" width="3.2" height="4" fill="#64748b" stroke="#0b1017" strokeWidth="0.9" />
        </svg>
      );

    case 'column_ornate':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Coluna Ornamentada'}>
          <polygon points="9,28 27,28 29,32 7,32" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="13" y="9" width="10" height="19" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <line x1="16" y1="9.5" x2="16" y2="27.5" stroke="#64748b" strokeWidth="1.1" />
          <line x1="20" y1="9.5" x2="20" y2="27.5" stroke="#64748b" strokeWidth="1.1" />
          <rect x="12" y="17.5" width="12" height="2.4" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <polygon points="8,4 28,4 25,9 11,9" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );

    case 'chimney':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Chaminé'}>
          <polygon points="10,31 12,11 24,11 26,31" fill="#7c8796" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="10" y="8" width="16" height="4" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="11.5" y1="17" x2="24.5" y2="17" stroke="#475569" strokeWidth="1.1" />
          <line x1="11" y1="23" x2="25" y2="23" stroke="#475569" strokeWidth="1.1" />
          <path d="M16 6 Q14 3 18 2 Q21 4 19 6" fill="none" stroke="#cbd5e1" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'facade_ornament':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Ornamento de Fachada'}>
          <polygon points="18,4 30,13 26,29 18,33 10,29 6,13" fill="#475569" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="18,8 26,14 23,26 18,29 13,26 10,14" fill="#d4a054" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="18" cy="18" r="3.2" fill="#0b1017" />
          <circle cx="18" cy="18" r="1.5" fill="#f4d799" />
        </svg>
      );

    // ──────────────────────────────────────────────────────────────────────────
    // BIBLIOTECA V1 — 33 NOVAS PEÇAS ARQUITETÔNICAS
    // ──────────────────────────────────────────────────────────────────────────
    case 'foundation_octagonal':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Base Octogonal'}>
          <polygon points="11,6 25,6 32,13 32,23 25,30 11,30 4,23 4,13" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="13,10 23,10 28,15 28,21 23,26 13,26 8,21 8,15" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="18" cy="18" r="3" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'foundation_bastion':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Baluarte'}>
          <polygon points="4,15 18,9 32,15 18,21" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="4,15 18,21 18,32 2,26" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="32,15 18,21 18,32 34,26" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );

    case 'foundation_plaza':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Laje de Praça'}>
          <polygon points="4,18 18,11 32,18 18,25" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="11" y1="14.5" x2="25" y2="21.5" stroke="#64748b" strokeWidth="1" />
          <line x1="11" y1="21.5" x2="25" y2="14.5" stroke="#64748b" strokeWidth="1" />
          <polygon points="4,18 18,25 32,18 32,22 18,29 4,22" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );

    case 'wall_battlement':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Muralha Ameada'}>
          <path d="M4,6 H11 V11 H15 V6 H21 V11 H25 V6 H32 V31 H4 Z" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="16.5" y="16" width="3" height="8" fill="#1e293b" />
          <line x1="5" y1="25" x2="31" y2="25" stroke="#475569" strokeWidth="1.2" />
        </svg>
      );

    case 'wall_timber_tudor':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Enxaimel Tudor'}>
          <rect x="4" y="6" width="28" height="24" fill="#efe3ca" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="4" y1="6" x2="32" y2="6" stroke="#5b3a1e" strokeWidth="3" />
          <line x1="4" y1="30" x2="32" y2="30" stroke="#5b3a1e" strokeWidth="3" />
          <line x1="6" y1="6" x2="6" y2="30" stroke="#5b3a1e" strokeWidth="2.4" />
          <line x1="18" y1="6" x2="18" y2="30" stroke="#5b3a1e" strokeWidth="2.2" />
          <line x1="30" y1="6" x2="30" y2="30" stroke="#5b3a1e" strokeWidth="2.4" />
          <line x1="6" y1="18" x2="30" y2="18" stroke="#6b4420" strokeWidth="2" />
          <line x1="6" y1="7" x2="17" y2="17" stroke="#6b4420" strokeWidth="1.6" />
          <line x1="30" y1="7" x2="19" y2="17" stroke="#6b4420" strokeWidth="1.6" />
        </svg>
      );

    case 'wall_arch_window':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Arco Janela'}>
          <rect x="4" y="6" width="28" height="24" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.5" />
          <path d="M11,26 V15 Q11,9 18,8 Q25,9 25,15 V26 Z" fill="#1e293b" stroke="#0b1017" strokeWidth="1.3" />
          <path d="M13.5,24.5 V15.5 Q13.5,11 18,10 Q22.5,11 22.5,15.5 V24.5 Z" fill="#93c5fd" opacity="0.7" />
        </svg>
      );

    case 'gate_portcullis':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Grade Levadiça'}>
          <rect x="6" y="6" width="24" height="4" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="9" y1="10" x2="9" y2="30" stroke="#94a3b8" strokeWidth="2.2" />
          <line x1="15" y1="10" x2="15" y2="30" stroke="#94a3b8" strokeWidth="2.2" />
          <line x1="21" y1="10" x2="21" y2="30" stroke="#94a3b8" strokeWidth="2.2" />
          <line x1="27" y1="10" x2="27" y2="30" stroke="#94a3b8" strokeWidth="2.2" />
          <line x1="6" y1="15" x2="30" y2="15" stroke="#475569" strokeWidth="2" />
          <line x1="6" y1="23" x2="30" y2="23" stroke="#475569" strokeWidth="2" />
        </svg>
      );

    case 'window_lancet':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela Ogival'}>
          <path d="M12,31 V14 Q12,6 18,4 Q24,6 24,14 V31 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" />
          <path d="M14.5,29 V15 Q14.5,9 18,7.5 Q21.5,9 21.5,15 V29 Z" fill="#fde68a" stroke="#0b1017" strokeWidth="1.1" />
          <line x1="18" y1="7.5" x2="18" y2="29" stroke="#334155" strokeWidth="1" />
          <line x1="14.5" y1="18" x2="21.5" y2="18" stroke="#334155" strokeWidth="1" />
        </svg>
      );

    case 'window_rose':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Vitral Rosácea'}>
          <circle cx="18" cy="18" r="13" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" />
          <circle cx="18" cy="18" r="9.5" fill="#fbbf24" stroke="#0b1017" strokeWidth="1.2" />
          <line x1="18" y1="8.5" x2="18" y2="27.5" stroke="#334155" strokeWidth="1.3" />
          <line x1="8.5" y1="18" x2="27.5" y2="18" stroke="#334155" strokeWidth="1.3" />
          <line x1="11.3" y1="11.3" x2="24.7" y2="24.7" stroke="#334155" strokeWidth="1.1" />
          <line x1="24.7" y1="11.3" x2="11.3" y2="24.7" stroke="#334155" strokeWidth="1.1" />
          <circle cx="18" cy="18" r="3" fill="#38bdf8" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'roof_conical':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Cônico'}>
          <polygon points="18,4 31,29 5,29" fill="#4f5d75" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <ellipse cx="18" cy="29" rx="13" ry="3.2" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.3" />
          <circle cx="18" cy="4.5" r="2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'roof_pyramid':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Piramidal'}>
          <polygon points="18,6 4,24 18,30" fill="#8b4528" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="18,6 32,24 18,30" fill="#a85532" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <circle cx="18" cy="6" r="2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'roof_dormer':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Mansarda'}>
          <polygon points="5,27 18,16 31,27" fill="#a85532" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="11,29 11,16 18,10 25,16 25,29" fill="#e5d7be" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="14.5" y="18" width="7" height="7" fill="#fde68a" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'roof_spire':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pináculo'}>
          <line x1="18" y1="3" x2="18" y2="11" stroke="#cbd5e1" strokeWidth="1.8" />
          <polygon points="18,4 24,6.5 18,9" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
          <polygon points="18,10 25,28 11,28" fill="#475569" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="12" y="28" width="12" height="4" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'floor_cobble':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Calçamento'}>
          <polygon points="4,18 18,11 32,18 18,25" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <circle cx="14" cy="17.5" r="2.2" fill="#94a3b8" stroke="#0b1017" strokeWidth="0.8" />
          <circle cx="19" cy="15.5" r="2" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.8" />
          <circle cx="18" cy="20" r="2.2" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.8" />
          <circle cx="23" cy="18" r="2" fill="#94a3b8" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'floor_marble':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso Nobre'}>
          <polygon points="4,18 18,11 32,18 18,25" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="11,14.5 18,11 25,14.5 18,18" fill="#475569" />
          <polygon points="11,21.5 18,18 25,21.5 18,25" fill="#475569" />
          <circle cx="18" cy="18" r="2" fill="#d4a054" />
        </svg>
      );

    case 'floor_grate':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Grade de Ferro'}>
          <polygon points="4,18 18,11 32,18 18,25" fill="none" stroke="#94a3b8" strokeWidth="2.2" strokeLinejoin="round" />
          <line x1="9" y1="15.5" x2="23" y2="22.5" stroke="#64748b" strokeWidth="1.4" />
          <line x1="13" y1="13.5" x2="27" y2="20.5" stroke="#64748b" strokeWidth="1.4" />
          <line x1="9" y1="20.5" x2="23" y2="13.5" stroke="#64748b" strokeWidth="1.4" />
          <line x1="13" y1="22.5" x2="27" y2="15.5" stroke="#64748b" strokeWidth="1.4" />
        </svg>
      );

    case 'floor_octagonal':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso Octogonal'}>
          <polygon points="12,8 24,8 30,14 30,22 24,28 12,28 6,22 6,14" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <polygon points="14,12 22,12 26,16 26,20 22,24 14,24 10,20 10,16" fill="#b67d46" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'stair_spiral':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada Caracol'}>
          <rect x="16" y="4" width="4" height="28" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="8" y="24" width="10" height="3.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="16" y="19" width="11" height="3.5" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="18" y="13" width="10" height="3.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="9" y="8" width="10" height="3.5" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'ramp_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Rampa de Pedra'}>
          <polygon points="4,28 32,12 32,28" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="12" y1="24" x2="12" y2="28" stroke="#475569" strokeWidth="1.1" />
          <line x1="20" y1="19.5" x2="20" y2="28" stroke="#475569" strokeWidth="1.1" />
          <line x1="27" y1="15.5" x2="27" y2="28" stroke="#475569" strokeWidth="1.1" />
        </svg>
      );

    case 'bridge_span':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Passadiço'}>
          <rect x="3" y="13" width="30" height="4" fill="#b67d46" stroke="#0b1017" strokeWidth="1.3" />
          <path d="M4,17 H32 V29 H27 A9,9 0 0 0 9,29 H4 Z" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="5" y1="9" x2="31" y2="9" stroke="#d4a054" strokeWidth="1.8" />
        </svg>
      );

    case 'balcony_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Sacada Nobre'}>
          <rect x="5" y="21" width="26" height="4" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="7" y="11" width="22" height="2.6" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="9" y="13.5" width="3" height="7.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
          <rect x="16.5" y="13.5" width="3" height="7.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
          <rect x="24" y="13.5" width="3" height="7.5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
          <polygon points="8,25 12,25 10,30" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
          <polygon points="24,25 28,25 26,30" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'gallery_overhang':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Galeria Saliente'}>
          <rect x="6" y="7" width="24" height="17" fill="#e5d7be" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="18" y1="7" x2="18" y2="24" stroke="#6b4420" strokeWidth="2.2" />
          <rect x="10" y="12" width="5" height="6" fill="#fde68a" stroke="#0b1017" strokeWidth="1" />
          <rect x="21" y="12" width="5" height="6" fill="#fde68a" stroke="#0b1017" strokeWidth="1" />
          <line x1="10" y1="24" x2="6" y2="31" stroke="#6b4420" strokeWidth="2.4" />
          <line x1="26" y1="24" x2="22" y2="31" stroke="#6b4420" strokeWidth="2.4" />
        </svg>
      );

    case 'parapet_crenellated':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parapeito Ameado'}>
          <path d="M4,12 H11 V17 H15 V12 H21 V17 H25 V12 H32 V27 H4 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="4" y1="21" x2="32" y2="21" stroke="#64748b" strokeWidth="1.2" />
        </svg>
      );

    case 'buttress':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Contraforte'}>
          <polygon points="8,31 8,7 16,7 20,16 25,19 29,31" fill="#8b96a6" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="10" y1="16" x2="20" y2="16" stroke="#cbd5e1" strokeWidth="1.3" />
          <line x1="10" y1="23" x2="26" y2="23" stroke="#cbd5e1" strokeWidth="1.3" />
        </svg>
      );

    case 'vault_rib':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Nervura de Abóbada'}>
          <path d="M5,28 Q18,8 31,28" fill="none" stroke="#94a3b8" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M11,30 Q18,12 25,30" fill="none" stroke="#cbd5e1" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="18" cy="17" r="3" fill="#d4a054" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'banner_standard':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Estandarte'}>
          <line x1="10" y1="4" x2="10" y2="32" stroke="#8b5a2b" strokeWidth="2.4" />
          <line x1="10" y1="8" x2="27" y2="8" stroke="#d4a054" strokeWidth="2.2" />
          <polygon points="12,9 25,9 25,27 18.5,23 12,27" fill="#b91c1c" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <circle cx="18.5" cy="15.5" r="2.6" fill="#d4a054" />
        </svg>
      );

    case 'brazier_standing':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Braseiro'}>
          <path d="M18,5 Q24,11 19,16 Q13,11 18,5 Z" fill="#f97316" stroke="#fde047" strokeWidth="1" />
          <polygon points="10,16 26,16 23,22 13,22" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="14" y1="22" x2="9" y2="32" stroke="#334155" strokeWidth="2.2" />
          <line x1="18" y1="22" x2="18" y2="32" stroke="#334155" strokeWidth="2.2" />
          <line x1="22" y1="22" x2="27" y2="32" stroke="#334155" strokeWidth="2.2" />
        </svg>
      );

    case 'lantern_post':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Poste com Lampião'}>
          <line x1="12" y1="32" x2="12" y2="7" stroke="#475569" strokeWidth="2.6" />
          <line x1="12" y1="7" x2="25" y2="7" stroke="#475569" strokeWidth="2.2" />
          <rect x="21" y="10" width="7" height="9" fill="#fde68a" stroke="#0b1017" strokeWidth="1.3" />
          <polygon points="20,10 29,10 24.5,7" fill="#334155" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'gargoyle_corbel':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Gárgula'}>
          <polygon points="6,19 20,19 18,30 6,30" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="12,19 19,10 28,13 30,18 22,20" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="15,15 11,8 19,11" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'market_stall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Barraca de Feira'}>
          <polygon points="4,15 8,8 28,8 32,15" fill="#dc2626" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="13,8 18,8 18,15 11,15" fill="#f8fafc" />
          <polygon points="23,8 28,8 30,15 24,15" fill="#f8fafc" />
          <line x1="7" y1="15" x2="7" y2="30" stroke="#6b4420" strokeWidth="2.2" />
          <line x1="29" y1="15" x2="29" y2="30" stroke="#6b4420" strokeWidth="2.2" />
          <rect x="7" y="22" width="22" height="8" fill="#b67d46" stroke="#0b1017" strokeWidth="1.4" />
        </svg>
      );

    case 'market_counter':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Balcão Comercial'}>
          <rect x="4" y="17" width="28" height="3.5" fill="#d4a054" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="6" y="20.5" width="24" height="10" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.4" />
          <circle cx="24" cy="14" r="2.5" fill="#38bdf8" stroke="#0b1017" strokeWidth="1" />
          <rect x="9" y="13" width="7" height="4" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'shop_awning':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Toldo de Loja'}>
          <polygon points="6,10 29,19 29,24 6,16" fill="#0284c7" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="6" y1="10" x2="6" y2="30" stroke="#6b4420" strokeWidth="2.4" />
          <line x1="6" y1="22" x2="22" y2="17" stroke="#8b5a2b" strokeWidth="2" />
        </svg>
      );

    case 'fountain_basin':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fonte de Praça'}>
          <polygon points="18,6 21,16 15,16" fill="#38bdf8" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="16" y="16" width="4" height="8" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.1" />
          <ellipse cx="18" cy="24" rx="12" ry="4" fill="#38bdf8" stroke="#0b1017" strokeWidth="1.2" />
          <path d="M6,24 V29 Q18,33 30,29 V24" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" />
        </svg>
      );

    case 'hearth_fireplace':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Lareira Senhorial'}>
          <polygon points="10,4 26,4 29,15 7,15" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <rect x="5" y="15" width="26" height="3" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="7" y="18" width="22" height="13" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <path d="M13,31 V23 A5,5 0 0 1 23,23 V31 Z" fill="#1e293b" stroke="#0b1017" strokeWidth="1.2" />
          <path d="M18,22 Q22,26 19,30 Q14,27 18,22 Z" fill="#f97316" />
        </svg>
      );

    case 'door_iron_fortified':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta Fortificada'}>
          <path d="M8,32 V13 Q8,5 18,5 Q28,5 28,13 V32 Z" fill="#475569" stroke="#0b1017" strokeWidth="1.6" />
          <line x1="8" y1="15" x2="28" y2="15" stroke="#1e293b" strokeWidth="2.4" />
          <line x1="8" y1="24" x2="28" y2="24" stroke="#1e293b" strokeWidth="2.4" />
          <circle cx="12" cy="11" r="1.2" fill="#cbd5e1" />
          <circle cx="24" cy="11" r="1.2" fill="#cbd5e1" />
          <circle cx="22.5" cy="20" r="1.8" fill="#d4a054" stroke="#0b1017" strokeWidth="0.9" />
        </svg>
      );

    case 'window_shuttered':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela com Veneziana'}>
          <rect x="4" y="10" width="6" height="16" fill="#7c4f28" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="26" y="10" width="6" height="16" fill="#7c4f28" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="10" y="9" width="16" height="18" fill="#fde68a" stroke="#0b1017" strokeWidth="1.4" />
          <line x1="18" y1="9" x2="18" y2="27" stroke="#475569" strokeWidth="1.2" />
          <line x1="10" y1="18" x2="26" y2="18" stroke="#475569" strokeWidth="1.2" />
        </svg>
      );

    case 'roof_hip_inner':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Canto Interno'}>
          <polygon points="4,28 16,8 32,12 22,28" fill="#a85532" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="4,28 16,8 16,28" fill="#843e22" stroke="#0b1017" strokeWidth="1.3" strokeLinejoin="round" />
          <line x1="16" y1="8" x2="22" y2="28" stroke="#fde68a" strokeWidth="1" opacity="0.6" />
        </svg>
      );

    case 'roof_octagonal':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Octogonal'}>
          <polygon points="18,4 7,22 13,29 23,29 29,22" fill="#526079" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="18" y1="4" x2="13" y2="29" stroke="#0b1017" strokeWidth="1" />
          <line x1="18" y1="4" x2="23" y2="29" stroke="#0b1017" strokeWidth="1" />
          <polygon points="18,4 13,29 23,29" fill="#64748b" opacity="0.55" />
          <circle cx="18" cy="4.2" r="2" fill="#d4a054" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'floor_trapdoor':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Piso com Alçapão'}>
          <polygon points="4,18 18,10 32,18 18,26" fill="#b67d46" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <polygon points="12,18 18,14.5 24,18 18,21.5" fill="#6b4420" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="18" cy="18.2" r="1.4" fill="#cbd5e1" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'stair_grand':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escadaria Nobre'}>
          <polygon points="4,29 32,29 32,24 4,24" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <polygon points="7,24 29,24 29,19 7,19" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.2" />
          <polygon points="10,19 26,19 26,14 10,14" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <polygon points="12,14 24,14 24,9 12,9" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.2" />
          <line x1="4" y1="29" x2="12" y2="9" stroke="#64748b" strokeWidth="2.2" />
          <line x1="32" y1="29" x2="24" y2="9" stroke="#64748b" strokeWidth="2.2" />
        </svg>
      );

    case 'ladder_wood':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada de Mão'}>
          <line x1="12" y1="4" x2="12" y2="32" stroke="#8b5a2b" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="24" y1="4" x2="24" y2="32" stroke="#8b5a2b" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="12" y1="9" x2="24" y2="9" stroke="#b67d46" strokeWidth="2.2" />
          <line x1="12" y1="15" x2="24" y2="15" stroke="#b67d46" strokeWidth="2.2" />
          <line x1="12" y1="21" x2="24" y2="21" stroke="#b67d46" strokeWidth="2.2" />
          <line x1="12" y1="27" x2="24" y2="27" stroke="#b67d46" strokeWidth="2.2" />
        </svg>
      );

    case 'arch_pointed_gothic':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Arco Gótico'}>
          <path d="M5,31 V7 H31 V31 H25 V17 Q25,10 18,7 Q11,10 11,17 V31 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M11,17 Q11,10 18,7 Q25,10 25,17" fill="none" stroke="#d4a054" strokeWidth="1.2" />
        </svg>
      );

    case 'column_marble':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Coluna de Mármore'}>
          <rect x="10" y="5" width="16" height="4" rx="1" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="13" y="9" width="10" height="18" fill="#f8fafc" stroke="#0b1017" strokeWidth="1.4" />
          <line x1="16" y1="10" x2="16" y2="26" stroke="#94a3b8" strokeWidth="1" />
          <line x1="20" y1="10" x2="20" y2="26" stroke="#94a3b8" strokeWidth="1" />
          <rect x="10" y="27" width="16" height="4.5" rx="1" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.3" />
        </svg>
      );

    case 'wall_tall_timber':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Alta Enxaimel'}>
          <rect x="6" y="4" width="24" height="28" fill="#9c6a3c" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="6" y="25" width="24" height="7" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="18" y1="4" x2="18" y2="25" stroke="#5b3819" strokeWidth="2" />
          <line x1="6" y1="14" x2="30" y2="14" stroke="#5b3819" strokeWidth="2" />
          <line x1="8" y1="6" x2="28" y2="24" stroke="#7c4f28" strokeWidth="1.4" />
        </svg>
      );

    case 'wall_tall_plaster':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Alta Caiada'}>
          <rect x="6" y="4" width="24" height="28" fill="#e7dcc8" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="6" y="25" width="24" height="7" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="6" y1="14" x2="30" y2="14" stroke="#5b3819" strokeWidth="2" />
          <line x1="18" y1="4" x2="18" y2="25" stroke="#5b3819" strokeWidth="2" />
          <line x1="7" y1="5" x2="17" y2="13" stroke="#7c4f28" strokeWidth="1.4" />
          <line x1="29" y1="5" x2="19" y2="13" stroke="#7c4f28" strokeWidth="1.4" />
        </svg>
      );

    case 'wall_tall_stone':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Alta de Pedra'}>
          <rect x="6" y="4" width="24" height="28" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <line x1="6" y1="11" x2="30" y2="11" stroke="#475569" strokeWidth="1.2" />
          <line x1="6" y1="18" x2="30" y2="18" stroke="#475569" strokeWidth="1.5" />
          <line x1="6" y1="25" x2="30" y2="25" stroke="#475569" strokeWidth="1.2" />
          <line x1="14" y1="4" x2="14" y2="11" stroke="#475569" strokeWidth="1.2" />
          <line x1="22" y1="11" x2="22" y2="18" stroke="#475569" strokeWidth="1.2" />
          <line x1="15" y1="18" x2="15" y2="25" stroke="#475569" strokeWidth="1.2" />
        </svg>
      );

    case 'window_wall_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede Alta com Janelão'}>
          <path d="M6,4 H30 V32 H6 Z M12,9 V23 H24 V9 Z" fillRule="evenodd" fill="#d8cbb5" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="12" y="9" width="12" height="14" fill="#fef08a" opacity="0.45" stroke="#5b3819" strokeWidth="1.3" />
          <line x1="18" y1="9" x2="18" y2="23" stroke="#5b3819" strokeWidth="1.2" />
          <rect x="6" y="25" width="24" height="7" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'doorframe_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portal Residencial Alto'}>
          <path d="M6,32 V4 H30 V32 H24 V13 Q24,9 18,9 Q12,9 12,13 V32 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="12" y="13" width="12" height="19" fill="none" stroke="#5b3819" strokeWidth="1.2" />
        </svg>
      );

    case 'wall_gable_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Empena Larga 6m'}>
          <polygon points="3,27 18,9 33,27" fill="#e7dcc8" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="18" y1="9" x2="18" y2="27" stroke="#5b3819" strokeWidth="1.6" />
          <line x1="11" y1="18" x2="25" y2="18" stroke="#5b3819" strokeWidth="1.6" />
        </svg>
      );

    case 'wall_fortress_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Muralha Monumental 5,2m'}>
          <path d="M5,4 H11 V9 H15 V4 H21 V9 H25 V4 H31 V32 H5 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="11" y="14" width="3" height="8" rx="0.8" fill="#1e293b" />
          <rect x="22" y="14" width="3" height="8" rx="0.8" fill="#1e293b" />
          <line x1="5" y1="25" x2="31" y2="25" stroke="#94a3b8" strokeWidth="1.5" />
          <line x1="5" y1="11" x2="31" y2="11" stroke="#cbd5e1" strokeWidth="1.2" />
        </svg>
      );

    case 'wall_connectable':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Muralha Conectável (Exp.)'}>
          <path d="M2,13 H6 V16 H10 V13 H12 V30 H2 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M24,13 H26 V16 H30 V13 H34 V30 H24 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M12,7 H16 V11 H20 V7 H24 V31 H12 Z" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="2" y1="22" x2="34" y2="22" stroke="#cbd5e1" strokeWidth="1.2" />
          <circle cx="18" cy="17" r="1.8" fill="#e0b266" />
        </svg>
      );

    case 'wall_hall_lancet':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Parede de Salão 5,2m'}>
          <rect x="6" y="4" width="24" height="28" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <path d="M13,24 V13 Q13,8 18,7 Q23,8 23,13 V24 Z" fill="#fef08a" stroke="#0b1017" strokeWidth="1.2" />
          <line x1="18" y1="7" x2="18" y2="24" stroke="#475569" strokeWidth="1.1" />
        </svg>
      );

    case 'wall_storefront_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fachada Comercial 6m'}>
          <rect x="3" y="6" width="30" height="25" fill="#e7dcc8" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="6" y="13" width="9" height="18" fill="#7c4f28" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="18" y="13" width="12" height="10" fill="#fde68a" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="18" y="23" width="12" height="8" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="3" y="6" width="30" height="4" fill="#5b3819" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'door_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Porta Residencial Alta'}>
          <rect x="10" y="4" width="16" height="28" rx="1" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1.5" />
          <rect x="13" y="7" width="10" height="6" fill="#fde68a" stroke="#0b1017" strokeWidth="1" />
          <line x1="10" y1="18" x2="26" y2="18" stroke="#334155" strokeWidth="1.6" />
          <circle cx="22.5" cy="21" r="1.5" fill="#d4a054" stroke="#0b1017" strokeWidth="0.8" />
        </svg>
      );

    case 'gate_double_grand':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portão Duplo de Salão'}>
          <rect x="5" y="5" width="26" height="26" rx="1" fill="#7c4f28" stroke="#0b1017" strokeWidth="1.5" />
          <line x1="18" y1="5" x2="18" y2="31" stroke="#0b1017" strokeWidth="1.4" />
          <line x1="5" y1="13" x2="31" y2="13" stroke="#334155" strokeWidth="1.6" />
          <line x1="5" y1="23" x2="31" y2="23" stroke="#334155" strokeWidth="1.6" />
          <circle cx="15" cy="18" r="1.3" fill="#d4a054" />
          <circle cx="21" cy="18" r="1.3" fill="#d4a054" />
        </svg>
      );

    case 'gate_portcullis_grand':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Portão Rastrilho Real'}>
          <rect x="5" y="5" width="26" height="4" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" />
          {[8, 13, 18, 23, 28].map((x) => (
            <line key={x} x1={x} y1="9" x2={x} y2="31" stroke="#475569" strokeWidth="2.2" />
          ))}
          {[13, 20, 27].map((y) => (
            <line key={y} x1="6" y1={y} x2="30" y2={y} stroke="#1e293b" strokeWidth="1.8" />
          ))}
        </svg>
      );

    case 'window_tall_mullioned':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Janela Alta Mainelada'}>
          <rect x="9" y="5" width="18" height="26" fill="#fde68a" stroke="#64748b" strokeWidth="2" />
          <line x1="18" y1="5" x2="18" y2="31" stroke="#64748b" strokeWidth="2" />
          <line x1="9" y1="15" x2="27" y2="15" stroke="#64748b" strokeWidth="2" />
          <rect x="7" y="29" width="22" height="3" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'window_rose_grand':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Rosácea Monumental'}>
          <circle cx="18" cy="18" r="13" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.5" />
          <circle cx="18" cy="18" r="9.5" fill="#7dd3fc" stroke="#0b1017" strokeWidth="1.1" />
          <circle cx="18" cy="18" r="3.5" fill="#fde047" stroke="#0b1017" strokeWidth="1" />
          <line x1="18" y1="8.5" x2="18" y2="27.5" stroke="#475569" strokeWidth="1.2" />
          <line x1="8.5" y1="18" x2="27.5" y2="18" stroke="#475569" strokeWidth="1.2" />
          <line x1="11.5" y1="11.5" x2="24.5" y2="24.5" stroke="#475569" strokeWidth="1.1" />
          <line x1="24.5" y1="11.5" x2="11.5" y2="24.5" stroke="#475569" strokeWidth="1.1" />
        </svg>
      );

    case 'roof_gable_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Duas Águas 6m'}>
          <polygon points="2,26 18,9 34,26 29,26 18,14 7,26" fill="#a85532" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="18" y1="9" x2="18" y2="14" stroke="#d4a054" strokeWidth="1.6" />
        </svg>
      );

    case 'roof_steep_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Telhado Íngreme 6m'}>
          <polygon points="3,28 18,5 33,28 28,28 18,12 8,28" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <circle cx="18" cy="5" r="1.8" fill="#d4a054" />
        </svg>
      );

    case 'roof_hip_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Água de Telhado Alta'}>
          <polygon points="5,29 14,7 31,7 22,29" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="9" y1="19" x2="26" y2="19" stroke="#64748b" strokeWidth="1.1" />
        </svg>
      );

    case 'roof_corner_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Espigão Telhado Alto'}>
          <polygon points="5,28 15,7 31,14 23,28" fill="#475569" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="15" y1="7" x2="23" y2="28" stroke="#94a3b8" strokeWidth="1.4" />
        </svg>
      );

    case 'roof_conical_grand':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Coruchéu Cônico Monumental'}>
          <polygon points="18,3 6,29 30,29" fill="#475569" stroke="#0b1017" strokeWidth="1.5" strokeLinejoin="round" />
          <line x1="18" y1="3" x2="13" y2="29" stroke="#1e293b" strokeWidth="1" />
          <line x1="18" y1="3" x2="23" y2="29" stroke="#1e293b" strokeWidth="1" />
          <circle cx="18" cy="3.5" r="1.8" fill="#d4a054" />
        </svg>
      );

    case 'roof_cupola_lantern':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Cúpula com Lanterna'}>
          <polygon points="18,4 11,14 25,14" fill="#475569" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="12" y="14" width="12" height="11" fill="#fde68a" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="18" y1="14" x2="18" y2="25" stroke="#5b3819" strokeWidth="1.3" />
          <rect x="9" y="25" width="18" height="5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.3" />
        </svg>
      );

    case 'stair_tall_hall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada 3,6m'}>
          <polyline points="5,30 11,30 11,24 17,24 17,18 23,18 23,12 31,12" fill="none" stroke="#b67d46" strokeWidth="3.2" strokeLinejoin="miter" />
          <line x1="5" y1="25" x2="29" y2="7" stroke="#5b3819" strokeWidth="1.8" />
        </svg>
      );

    case 'stair_ceremonial_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escadaria Cerimonial Larga'}>
          <rect x="4" y="25" width="28" height="5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="7" y="20" width="22" height="5" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="10" y="15" width="16" height="5" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="12" y="10" width="12" height="5" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'stair_spiral_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Escada Caracol Monumental'}>
          <rect x="16" y="4" width="4" height="28" fill="#64748b" stroke="#0b1017" strokeWidth="1.2" />
          <path d="M9,27 Q18,30 27,25 M9,19 Q18,22 27,17 M9,11 Q18,14 27,9" fill="none" stroke="#b67d46" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'machicolation_parapet':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Mata-Cães e Ameias'}>
          <rect x="5" y="7" width="6" height="8" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="15" y="7" width="6" height="8" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="25" y="7" width="6" height="8" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="5" y="15" width="26" height="8" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" />
          {[8, 15, 22, 27].map((x) => (
            <polygon key={x} points={`${x},23 ${x + 3},23 ${x + 2},30 ${x},30`} fill="#cbd5e1" stroke="#0b1017" strokeWidth="1" />
          ))}
        </svg>
      );

    case 'gatehouse_arch_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pórtico de Fortaleza 6m'}>
          <path d="M3,31 V6 H33 V31 H25 V19 A7,7 0 0 0 11,19 V31 Z" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="3" y="6" width="30" height="4" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'colonnade_arch_tall':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Arcada Alta 3,6m'}>
          <path d="M5,31 V5 H31 V31 H25 V15 A7,7 0 0 0 11,15 V31 Z" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.4" />
        </svg>
      );

    case 'pillar_monumental':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Pilar Monumental 5,2m'}>
          <rect x="9" y="4" width="18" height="4" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="13" y="8" width="10" height="20" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="9" y="28" width="18" height="4.5" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" />
        </svg>
      );

    case 'vault_hammerbeam':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Asna Monumental 6m'}>
          <polyline points="4,28 18,9 32,28" fill="none" stroke="#8b5a2b" strokeWidth="2.8" strokeLinejoin="round" />
          <line x1="4" y1="20" x2="12" y2="20" stroke="#5b3819" strokeWidth="2.4" />
          <line x1="24" y1="20" x2="32" y2="20" stroke="#5b3819" strokeWidth="2.4" />
          <line x1="10" y1="18" x2="26" y2="18" stroke="#b67d46" strokeWidth="2.2" />
        </svg>
      );

    case 'awning_wide':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Marquise Comercial 6m'}>
          <polygon points="4,12 32,12 34,24 2,24" fill="#0284c7" stroke="#0b1017" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="11" y1="12" x2="10" y2="24" stroke="#f8fafc" strokeWidth="2.2" />
          <line x1="18" y1="12" x2="18" y2="24" stroke="#f8fafc" strokeWidth="2.2" />
          <line x1="25" y1="12" x2="26" y2="24" stroke="#f8fafc" strokeWidth="2.2" />
        </svg>
      );

    case 'chest_storage':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Baú de Armazenamento'}>
          <path d="M5,15 C5,9 31,9 31,15 Z" fill="#9a6432" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="5" y="15" width="26" height="14" rx="1.5" fill="#7c4d25" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="9" y="11" width="3" height="18" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="24" y="11" width="3" height="18" fill="#475569" stroke="#0b1017" strokeWidth="0.9" />
          <rect x="15.5" y="14" width="5" height="6" rx="1" fill="#eab308" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'bed_camp':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Cama de Acampamento'}>
          <rect x="5" y="11" width="3" height="17" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="28" y="16" width="3" height="12" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="7" y="18" width="22" height="5" fill="#e2e8f0" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="8" y="14" width="7" height="4" rx="1" fill="#f8fafc" stroke="#0b1017" strokeWidth="1" />
          <rect x="15" y="17.5" width="14" height="5.5" fill="#b45309" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="6" y="23" width="24" height="3" fill="#7c4d25" stroke="#0b1017" strokeWidth="1.1" />
        </svg>
      );

    case 'station_workbench':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Bancada de Artesão 3×3'}>
          <rect x="5" y="12" width="26" height="4.5" fill="#b67d46" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="7" y="16.5" width="3.5" height="13" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="25.5" y="16.5" width="3.5" height="13" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="12" y="7" width="12" height="5" fill="#475569" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="13" y="20" width="10" height="3" fill="#7c4d25" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'station_campfire':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Fogueira de Acampamento'}>
          <path d="M18,7 C22,12 24,16 21,21 C19.5,23.5 16.5,23.5 15,21 C12,16 14,12 18,7 Z" fill="#f97316" stroke="#0b1017" strokeWidth="1.2" />
          <path d="M18,13 C20,16 20,19 18,21 C16,19 16,16 18,13 Z" fill="#fde047" />
          <line x1="8" y1="26" x2="28" y2="23" stroke="#7c4d25" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="8" y1="23" x2="28" y2="26" stroke="#5b3819" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="9" cy="28" r="2.3" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
          <circle cx="18" cy="29" r="2.4" fill="#64748b" stroke="#0b1017" strokeWidth="1" />
          <circle cx="27" cy="28" r="2.3" fill="#94a3b8" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'station_forge':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Forja de Fundição'}>
          <rect x="7" y="13" width="22" height="16" fill="#64748b" stroke="#0b1017" strokeWidth="1.4" />
          <rect x="13" y="6" width="10" height="7" fill="#475569" stroke="#0b1017" strokeWidth="1.3" />
          <path d="M12,29 V21 A6,6 0 0 1 24,21 V29 Z" fill="#1e293b" stroke="#0b1017" strokeWidth="1.2" />
          <circle cx="18" cy="24" r="3.5" fill="#f97316" />
        </svg>
      );

    case 'station_alchemy':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Mesa de Alquimia'}>
          <rect x="5" y="18" width="26" height="4" fill="#7c4d25" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="8" y="22" width="3" height="8" fill="#5b3819" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="25" y="22" width="3" height="8" fill="#5b3819" stroke="#0b1017" strokeWidth="1.1" />
          <path d="M13,9 H17 V12 L20,17.5 H10 L13,12 Z" fill="#38bdf8" stroke="#0b1017" strokeWidth="1.2" />
          <circle cx="24" cy="14" r="3.5" fill="#34d399" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );

    case 'station_carpentry':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Bancada de Carpintaria'}>
          <rect x="5" y="14" width="26" height="4" fill="#b67d46" stroke="#0b1017" strokeWidth="1.3" />
          <line x1="10" y1="18" x2="7" y2="29" stroke="#5b3819" strokeWidth="2.8" />
          <line x1="26" y1="18" x2="29" y2="29" stroke="#5b3819" strokeWidth="2.8" />
          <polygon points="12,8 25,11 24,14 11,11" fill="#cbd5e1" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="8" y="7" width="4" height="5" fill="#8b5a2b" stroke="#0b1017" strokeWidth="1" />
        </svg>
      );

    case 'station_tailoring':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Tear de Alfaiataria'}>
          <rect x="7" y="7" width="3" height="23" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="26" y="7" width="3" height="23" fill="#5b3819" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="6" y="7" width="24" height="3" fill="#7c4d25" stroke="#0b1017" strokeWidth="1.2" />
          <rect x="11" y="10" width="14" height="14" fill="#7f1d1d" stroke="#0b1017" strokeWidth="1.1" />
          <line x1="14" y1="10" x2="14" y2="24" stroke="#e2c07d" strokeWidth="1.2" />
          <line x1="18" y1="10" x2="18" y2="24" stroke="#e2c07d" strokeWidth="1.2" />
          <line x1="22" y1="10" x2="22" y2="24" stroke="#e2c07d" strokeWidth="1.2" />
        </svg>
      );

    case 'station_engineering':
      return (
        <svg viewBox="0 0 36 36" className={baseClass} role="img" aria-label={name ?? 'Mesa de Engenharia'}>
          <rect x="5" y="16" width="26" height="4" fill="#64748b" stroke="#0b1017" strokeWidth="1.3" />
          <rect x="8" y="20" width="3" height="10" fill="#475569" stroke="#0b1017" strokeWidth="1.1" />
          <rect x="25" y="20" width="3" height="10" fill="#475569" stroke="#0b1017" strokeWidth="1.1" />
          <circle cx="15" cy="11" r="4" fill="#d4a054" stroke="#0b1017" strokeWidth="1.2" />
          <circle cx="23" cy="12" r="3" fill="#94a3b8" stroke="#0b1017" strokeWidth="1.2" />
        </svg>
      );
  }
};
