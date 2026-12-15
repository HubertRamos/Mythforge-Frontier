import React from 'react';
import { MerchantModalSnapshot } from '../../game/core/types';
import { ItemVisualIcon } from '../inventory/ItemVisualIcon';

interface MerchantModalProps {
  modal: MerchantModalSnapshot;
  onBuy: (itemId: string) => void;
  onClose: () => void;
}

export const MerchantModal: React.FC<MerchantModalProps> = ({ modal, onBuy, onClose }) => {
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      data-testid="merchant-modal"
      role="dialog"
      aria-label={`Comércio de ${modal.merchantName}`}
      onMouseDown={stopBubble}
      onClick={stopBubble}
      className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-5 bg-[#070b10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#0e141d] border-2 border-[#c79248]/85 shadow-[0_24px_64px_rgba(0,0,0,0.88)] text-[#f4efe6]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#d4a054] font-semibold">
              Pedralva · Comércio de Ferramentas
            </p>
            <h2
              className="text-base sm:text-lg font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              {modal.merchantName}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              data-testid="merchant-player-coins"
              className="px-3 py-1.5 bg-[#151e2b] border border-[#c79248]/75 text-xs font-extrabold tabular-nums text-[#fde047] flex items-center gap-1.5"
            >
              <span
                aria-hidden="true"
                className="inline-block w-2.5 h-2.5 rounded-full bg-[#fbbf24] border border-[#fef08a]"
              />
              Moedas: {modal.playerCoins}
            </div>
            <button
              type="button"
              data-testid="merchant-modal-close-btn"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer"
            >
              [Esc] Fechar
            </button>
          </div>
        </div>

        {/* Status feedback */}
        {modal.statusMessage && (
          <div
            data-testid="merchant-status-message"
            className="px-4 py-2 bg-[#231910] border-b border-[#c79248]/50 text-xs font-semibold text-[#fcd34d]"
          >
            {modal.statusMessage}
          </div>
        )}

        {/* Catalog */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
          {modal.items.map((item) => {
            const canBuy = item.canAfford && item.hasInventorySpace;
            return (
              <div
                key={item.itemId}
                data-testid={`merchant-item-${item.itemId}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3 bg-[#121a26] border border-[#2d3b4e] hover:border-[#c79248]/60 transition-colors"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="w-11 h-11 shrink-0 flex items-center justify-center bg-[#0c1118] border border-[#3a4759]">
                    <ItemVisualIcon iconId={item.iconId} name={item.name} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#f4efe6]">{item.name}</span>
                      <span className="px-2 py-0.5 bg-[#0b1017] border border-[#c79248]/60 text-[11px] font-extrabold tabular-nums text-[#fde047]">
                        {item.price} moedas
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#cbd5e1]">{item.roleHint}</p>
                    <p className="mt-0.5 text-[11px] text-[#94a3b8] line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0">
                  {item.disabledReason && (
                    <span className="text-[11px] font-semibold text-[#fca5a5] tabular-nums">
                      {item.disabledReason}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid={`merchant-buy-${item.itemId}`}
                    onClick={() => onBuy(item.itemId)}
                    disabled={!canBuy}
                    className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider border transition-colors ${
                      canBuy
                        ? 'bg-[#c79248] hover:bg-[#dfb066] border-[#f4d799] text-[#0c1118] cursor-pointer'
                        : 'bg-[#171f2a] border-[#334155] text-[#64748b] cursor-not-allowed'
                    }`}
                  >
                    Comprar
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#101722] border-t border-[#2d3b4e] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94a3b8]">
          <span>As ferramentas adquiridas vão diretamente para a mochila.</span>
          <span>Equipe-as na barra rápida (teclas 1–6) pelo inventário [E].</span>
        </div>
      </div>
    </div>
  );
};
