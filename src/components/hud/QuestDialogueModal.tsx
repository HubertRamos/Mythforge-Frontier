import React from 'react';
import { QuestDialogueModalSnapshot } from '../../game/core/types';

interface QuestDialogueModalProps {
  modal: QuestDialogueModalSnapshot;
  onAccept: () => void;
  onAbandon: () => void;
  onComplete: () => void;
  onClose: () => void;
}

export const QuestDialogueModal: React.FC<QuestDialogueModalProps> = ({
  modal,
  onAccept,
  onAbandon,
  onComplete,
  onClose,
}) => {
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      data-testid="quest-dialogue-modal"
      role="dialog"
      aria-label={`Diálogo com ${modal.npcName}`}
      onMouseDown={stopBubble}
      onClick={stopBubble}
      className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-5 bg-[#070b10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-xl bg-[#0e141d] border-2 border-[#c79248]/85 shadow-[0_24px_64px_rgba(0,0,0,0.88)] text-[#f4efe6] flex flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#d4a054] font-semibold">
              Pedralva · Mensageiro Real
            </p>
            <h2
              className="text-base sm:text-lg font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              {modal.npcName}
            </h2>
          </div>

          <button
            type="button"
            data-testid="quest-modal-close-btn"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer"
          >
            [Esc] Fechar
          </button>
        </div>

        {/* Status feedback banner */}
        {modal.statusMessage && (
          <div
            data-testid="quest-modal-status-message"
            className="px-4 py-2 bg-[#231910] border-b border-[#c79248]/50 text-xs font-semibold text-[#fcd34d]"
          >
            {modal.statusMessage}
          </div>
        )}

        {/* Quest Narrative & Objective Card */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#273446]">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[#94a3b8] font-bold">
                Missão Inicial
              </span>
              <h3 className="text-sm sm:text-base font-bold text-[#f4d799]">{modal.title}</h3>
            </div>
            <div className="px-2.5 py-1 bg-[#161f2c] border border-[#c79248]/60 text-xs font-extrabold tabular-nums text-[#fde047]">
              Recompensa: {modal.rewardCoins} moedas
            </div>
          </div>

          {modal.status === 'not_started' && (
            <p className="text-sm leading-relaxed text-[#dbe4f0]">
              “Viajante, chegas em boa hora. Perdi uma encomenda selada nos arredores de
              Pedralva enquanto fugia de um vendaval na estrada. Traga-a de volta intacta e lhe
              pagarei <span className="font-bold text-[#fde047]">{modal.rewardCoins} moedas</span>{' '}
              — o bastante para comprar uma picareta e uma machadinha com o Mercador Torben.”
            </p>
          )}

          {modal.status === 'active' && (
            <p className="text-sm leading-relaxed text-[#dbe4f0]">
              “A encomenda caiu em terreno firme não muito longe da praça de Pedralva. Não
              precisas de armas nem ferramentas — basta seguires a marcação no mapa e trazê-la de
              volta.”
            </p>
          )}

          {modal.status === 'parcel_collected' && (
            <p className="text-sm leading-relaxed text-[#dbe4f0]">
              “Excelente! O selo está intacto e o conteúdo a salvo. Aqui está o pagamento
              combinado de{' '}
              <span className="font-bold text-[#fde047]">{modal.rewardCoins} moedas</span>. Visite
              o Mercador Torben na praça para adquirir suas primeiras ferramentas.”
            </p>
          )}

          {modal.status === 'completed' && (
            <p className="text-sm leading-relaxed text-[#cbd5e1]">
              “Graças a você a encomenda chegou ao destino sem danos. Com as ferramentas básicas do
              Mercador Torben, já podes extrair pedra e cortar madeira pela fronteira.”
            </p>
          )}

          {modal.objectiveText && (
            <div
              data-testid="quest-modal-objective"
              className="px-3 py-2 bg-[#111924] border border-[#32455d] text-xs text-[#e2e8f0]"
            >
              <span className="font-bold uppercase tracking-wider text-[#7dd3fc] mr-2">
                Objetivo:
              </span>
              {modal.objectiveText}
            </div>
          )}
        </div>

        {/* Action Footer */}
        <div className="px-4 sm:px-5 py-3 bg-[#101722] border-t border-[#2d3b4e] flex flex-wrap items-center justify-end gap-2">
          {modal.status === 'not_started' && (
            <button
              type="button"
              data-testid="quest-accept-btn"
              onClick={onAccept}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider bg-[#c79248] hover:bg-[#dfb066] text-[#0c1118] transition-colors cursor-pointer"
            >
              Aceitar Missão
            </button>
          )}

          {(modal.status === 'active' || modal.status === 'parcel_collected') && (
            <button
              type="button"
              data-testid="quest-abandon-btn"
              onClick={onAbandon}
              className="px-3 py-2 text-xs font-bold uppercase tracking-wider bg-[#2b1718] hover:bg-[#3f2021] border border-[#f87171]/60 text-[#fecaca] transition-colors cursor-pointer"
            >
              Abandonar Missão
            </button>
          )}

          {modal.status === 'parcel_collected' && !modal.rewardClaimed && (
            <button
              type="button"
              data-testid="quest-complete-btn"
              onClick={onComplete}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider bg-[#14532d] hover:bg-[#166534] border border-[#34d399]/80 text-[#ecfdf5] transition-colors cursor-pointer"
            >
              Entregar Encomenda (+{modal.rewardCoins} moedas)
            </button>
          )}

          <button
            type="button"
            data-testid="quest-continue-btn"
            onClick={onClose}
            className="px-3 py-2 text-xs font-bold uppercase tracking-wider bg-[#16202e] hover:bg-[#203044] border border-[#42556d] text-[#e2e8f0] transition-colors cursor-pointer"
          >
            {modal.status === 'active' ? 'Continuar' : 'Fechar'}
          </button>
        </div>
      </div>
    </div>
  );
};
