import React from 'react';

interface TitleScreenProps {
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({ onStart }) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14 pointer-events-none select-none"
      style={{
        background:
          'radial-gradient(circle at 65% 48%, rgba(16, 22, 30, 0.12) 0%, rgba(13, 18, 24, 0.72) 72%, rgba(10, 14, 19, 0.88) 100%)',
      }}
    >
      {/* Upper-Left Calm Negative Space Lockup */}
      <div className="max-w-lg pt-4 md:pt-8 pointer-events-auto">
        {/* Bespoke Inline SVG Crest + Title Emblem */}
        <svg
          viewBox="0 0 420 130"
          className="w-full max-w-[400px] h-auto mb-6"
          role="img"
          aria-label="Mythforge Frontier"
        >
          {/* Forged Shield & Crossed Sword Crest */}
          <g transform="translate(8, 12)">
            <polygon
              points="34,4 64,18 58,64 34,94 10,64 4,18"
              fill="#1b2430"
              stroke="#c79248"
              strokeWidth="3"
            />
            <polygon
              points="34,14 54,24 50,58 34,82 18,58 14,24"
              fill="#263343"
              stroke="#5c728a"
              strokeWidth="1.5"
            />
            {/* Rune Blade Silhouette */}
            <polygon points="34,18 40,32 37,72 34,76 31,72 28,32" fill="#dbe5ef" />
            <rect x="22" y="64" width="24" height="5" rx="1" fill="#c79248" />
            <circle cx="34" cy="44" r="4" fill="#38bdf8" />
          </g>

          {/* Display Wordmark */}
          <text
            x="92"
            y="56"
            fill="#f4efe6"
            fontSize="40"
            fontWeight="800"
            letterSpacing="3"
            fontFamily="Georgia, 'Times New Roman', serif"
            stroke="#0e1318"
            strokeWidth="5"
            paintOrder="stroke fill"
          >
            MYTHFORGE
          </text>
          <text
            x="94"
            y="88"
            fill="#d4a054"
            fontSize="22"
            fontWeight="700"
            letterSpacing="8.5"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            stroke="#0e1318"
            strokeWidth="4"
            paintOrder="stroke fill"
          >
            FRONTIER
          </text>
          <line x1="94" y1="100" x2="352" y2="100" stroke="#7dd3fc" strokeWidth="2" strokeOpacity="0.6" />
        </svg>

        <div className="flex items-center gap-4">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-7 py-3.5 text-base font-bold tracking-wider uppercase text-[#141920] bg-[#d4a054] hover:bg-[#e4b468] active:translate-y-0.5 border-2 border-[#f3d49b] shadow-lg transition-colors cursor-pointer"
          >
            Enter Arena
          </button>
        </div>
      </div>

      {/* Single Flat Control Hint Line in Bottom Safe Margin */}
      <div className="text-xs md:text-sm tracking-wide text-[#cbd5e1] font-medium">
        WASD Move · Mouse Orbit & Aim · LMB Combo · Z/X/C Specials · RMB Defend · Q Dash / Air Dash · Space Jump · Shift Hold · E Inventory · F Interact · Esc Pause
      </div>
    </div>
  );
};
