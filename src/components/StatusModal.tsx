import React from 'react';
import { HUDStateSnapshot } from '../game/core/types';

interface StatusModalProps {
  hud: HUDStateSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  onResume,
  onRestart,
  onTitle,
}) => {
  if (hud.phase !== 'paused' && hud.phase !== 'victory' && hud.phase !== 'gameover') {
    return null;
  }

  const isPaused = hud.phase === 'paused';
  const isVictory = hud.phase === 'victory';
  const isOpenWorld =
    hud.environmentLabel === 'Mundo 3D' || hud.environmentLabel === 'Construção Livre';

  const title = isPaused
    ? isOpenWorld
      ? 'Pausado'
      : 'Paused'
    : isVictory
      ? 'Sentinel Vanquished'
      : isOpenWorld
        ? 'Você Caiu na Fronteira'
        : 'Fallen in the Frontier';

  const subtitle = isPaused
    ? isOpenWorld
      ? hud.environmentLabel === 'Construção Livre'
        ? 'Modo Construção Livre pausado'
        : 'Exploração do Mundo 3D pausada'
      : 'Arena simulation halted'
    : isVictory
      ? 'The Forgebane Sentinel has been defeated.'
      : isOpenWorld
        ? hud.deathBackpackCount && hud.deathBackpackCount > 0
          ? 'Seus itens ficaram guardados em uma mochila de morte no local da queda. Retorne para recuperá-los.'
          : 'Você retornará ao acampamento inicial com segurança para continuar sua exploração.'
        : 'Your adventurer fell before the Sentinel.';

  const primaryActionLabel = isVictory
    ? 'Fight Again'
    : isOpenWorld
      ? 'Renascer no Acampamento'
      : 'Try Again';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#0b0f15]/78">
      <div className="w-full max-w-md p-6 md:p-7 bg-[#161c24] border-2 border-[#c79248] shadow-2xl text-[#f4efe6]">
        <h2
          className="text-2xl font-extrabold tracking-wide uppercase mb-1"
          style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
        >
          {title}
        </h2>
        <p className="text-sm text-[#94a3b8] mb-5">{subtitle}</p>

        {/* Compact Tabular-Nums Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5 mb-6">
          <div className="p-3 bg-[#10151c] border border-[#334155]">
            <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold">
              {isOpenWorld ? 'Tempo' : 'Time'}
            </div>
            <div className="text-lg font-bold tabular-nums text-[#f4efe6]">
              {hud.elapsedSeconds}s
            </div>
          </div>
          <div className="p-3 bg-[#10151c] border border-[#334155]">
            <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold">
              {isOpenWorld ? 'Dano Causado' : 'Dmg Dealt'}
            </div>
            <div className="text-lg font-bold tabular-nums text-[#7dd3fc]">
              {hud.damageDealt}
            </div>
          </div>
          <div className="p-3 bg-[#10151c] border border-[#334155]">
            <div className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold">
              {isOpenWorld ? 'Dano Sofrido' : 'Dmg Taken'}
            </div>
            <div className="text-lg font-bold tabular-nums text-[#fca5a5]">
              {hud.damageTaken}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {isPaused ? (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onResume();
              }}
              className="flex-1 px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-[#141920] bg-[#d4a054] hover:bg-[#e4b468] border border-[#f3d49b] cursor-pointer"
            >
              {isOpenWorld ? 'Continuar' : 'Resume'}
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="flex-1 px-5 py-2.5 text-sm font-bold uppercase tracking-wider text-[#141920] bg-[#d4a054] hover:bg-[#e4b468] border border-[#f3d49b] cursor-pointer"
            >
              {primaryActionLabel}
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#e2e8f0] bg-[#222b37] hover:bg-[#2c3848] border border-[#475569] cursor-pointer"
            >
              {isOpenWorld ? 'Reiniciar' : 'Restart'}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTitle();
            }}
            className="px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-[#cbd5e1] bg-[#1b222c] hover:bg-[#252f3d] border border-[#3e4c5e] cursor-pointer"
          >
            {isOpenWorld ? 'Menu Inicial' : 'Title'}
          </button>
        </div>
      </div>
    </div>
  );
};
