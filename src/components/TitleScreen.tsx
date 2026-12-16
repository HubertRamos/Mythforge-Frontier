import React, { useMemo, useState } from 'react';
import { hasCharacterAppearanceForSeed } from '../game/character/characterAppearancePersistence';
import { DEFAULT_WORLD_SEED } from '../game/world/worldConfig';
import { loadWorldPlayerState } from '../game/world/worldPlayerPersistence';

interface TitleScreenProps {
  initialSeed?: string;
  onContinueWorld: (seed: string) => void;
  onStartNewAdventure: (seed: string) => void;
  onStartFreeBuild: (seed: string) => void;
  onStartArena: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  initialSeed = DEFAULT_WORLD_SEED,
  onContinueWorld,
  onStartNewAdventure,
  onStartFreeBuild,
  onStartArena,
}) => {
  const [seed, setSeed] = useState(initialSeed);
  const cleanSeed = seed.trim() || DEFAULT_WORLD_SEED;

  const hasSavedAdventure = useMemo(() => {
    return (
      hasCharacterAppearanceForSeed(cleanSeed) ||
      loadWorldPlayerState(cleanSeed) !== null
    );
  }, [cleanSeed]);

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14 pointer-events-none select-none"
      style={{
        background:
          'radial-gradient(circle at 65% 48%, rgba(16, 22, 30, 0.08) 0%, rgba(13, 18, 24, 0.68) 72%, rgba(10, 14, 19, 0.86) 100%)',
      }}
    >
      {/* Upper-Left Calm Negative Space Lockup */}
      <div className="max-w-3xl pt-4 md:pt-8 pointer-events-auto">
        {/* Bespoke Inline SVG Crest + Title Emblem */}
        <svg
          viewBox="0 0 420 130"
          className="w-full max-w-[400px] h-auto mb-5"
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

        <div className="mb-4 flex items-center gap-2">
          <label
            htmlFor="title-seed-input"
            className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]"
          >
            Seed do Mundo:
          </label>
          <input
            id="title-seed-input"
            type="text"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            className="w-52 px-2.5 py-1.5 bg-[#0f1620]/90 border border-[#47586e] text-xs font-mono text-[#f8fafc] focus:outline-none focus:border-[#d4a054]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasSavedAdventure ? (
            <>
              <button
                type="button"
                data-start="true"
                data-testid="title-continue-adventure"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onContinueWorld(cleanSeed);
                }}
                className="px-7 py-3.5 text-sm md:text-base font-bold tracking-wider uppercase text-[#141920] bg-[#d4a054] hover:bg-[#e4b468] active:translate-y-0.5 border-2 border-[#f3d49b] shadow-lg transition-colors cursor-pointer"
              >
                Continuar Aventura
              </button>

              <button
                type="button"
                data-start-new="true"
                data-testid="title-new-adventure"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onStartNewAdventure(cleanSeed);
                }}
                className="px-5 py-3.5 text-sm md:text-base font-bold tracking-wider uppercase text-[#f3d49b] bg-[#241d14]/95 hover:bg-[#33281b] active:translate-y-0.5 border-2 border-[#d4a054]/85 shadow-lg transition-colors cursor-pointer"
              >
                Nova Aventura
              </button>
            </>
          ) : (
            <button
              type="button"
              data-start="true"
              data-testid="title-start-adventure"
              onClick={(e) => {
                e.currentTarget.blur();
                onStartNewAdventure(cleanSeed);
              }}
              className="px-7 py-3.5 text-sm md:text-base font-bold tracking-wider uppercase text-[#141920] bg-[#d4a054] hover:bg-[#e4b468] active:translate-y-0.5 border-2 border-[#f3d49b] shadow-lg transition-colors cursor-pointer"
            >
              Explorar Mundo 3D
            </button>
          )}

          <button
            type="button"
            data-start-creative="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartFreeBuild(cleanSeed);
            }}
            className="px-5 py-3.5 text-sm md:text-base font-bold tracking-wider uppercase text-[#7dd3fc] bg-[#10202e]/95 hover:bg-[#173046] active:translate-y-0.5 border-2 border-[#38bdf8]/80 shadow-lg transition-colors cursor-pointer"
          >
            Construção Livre
          </button>

          <button
            type="button"
            data-start-arena="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartArena();
            }}
            className="px-5 py-3.5 text-sm md:text-base font-bold tracking-wider uppercase text-[#e2e8f0] bg-[#1b2430]/90 hover:bg-[#253244] active:translate-y-0.5 border-2 border-[#51657e] shadow-lg transition-colors cursor-pointer"
          >
            Arena de Testes
          </button>
        </div>
      </div>

      {/* Single Flat Control Hint Line in Bottom Safe Margin */}
      <div className="text-xs md:text-sm tracking-wide text-[#cbd5e1] font-medium">
        Mundo Aberto: Exploração em Terra e Mar · Construção Livre: Voo 3D, Arquitetura Modular e Aprendizado Urbano · Arena: Combate e Testes
      </div>
    </div>
  );
};
