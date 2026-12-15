import React from 'react';
import { DeathBackpackModalSnapshot } from '../../game/core/types';
import { ItemVisualIcon } from '../inventory/ItemVisualIcon';

interface DeathBackpackModalProps {
  modal: DeathBackpackModalSnapshot;
  onRecoverEntry: (packId: string, entryIndex: number) => void;
  onRecoverAll: (packId: string) => void;
  onClose: () => void;
}

function areaLabel(area: 'backpack' | 'hotbar' | 'equipment'): string {
  switch (area) {
    case 'equipment':
      return 'Equipamento';
    case 'hotbar':
      return 'Barra Rápida';
    case 'backpack':
    default:
      return 'Mochila';
  }
}

export const DeathBackpackModal: React.FC<DeathBackpackModalProps> = ({
  modal,
  onRecoverEntry,
  onRecoverAll,
  onClose,
}) => {
  return (
    <div
      data-testid="death-backpack-modal"
      role="dialog"
      aria-label="Recuperar Mochila Caída"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-5 bg-[#070b10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#0e141d] border-2 border-[#c79248]/85 shadow-[0_24px_64px_rgba(0,0,0,0.88)] text-[#f4efe6]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#d4a054] font-semibold">
              {modal.floatingOnWater ? 'Mochila Flutuando na Água' : 'Espólio da Mochila'} · (
              {Math.round(modal.x)}, {Math.round(modal.y)}, {Math.round(modal.z)})
            </p>
            <h2
              className="text-base sm:text-lg font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              Mochila Recuperável
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="death-pack-recover-all-btn"
              onClick={() => onRecoverAll(modal.packId)}
              disabled={modal.entries.length === 0}
              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider border transition-colors ${
                modal.entries.length > 0
                  ? 'bg-[#14532d]/90 hover:bg-[#166534] border-[#34d399]/80 text-[#ecfdf5] cursor-pointer'
                  : 'bg-[#161e29] border-[#334155] text-[#64748b] cursor-not-allowed'
              }`}
            >
              Recuperar Tudo
            </button>
            <button
              type="button"
              data-testid="death-pack-close-btn"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer"
            >
              [Esc] Fechar
            </button>
          </div>
        </div>

        {/* Status banner when partial or full */}
        {modal.statusMessage && (
          <div
            data-testid="death-pack-status-message"
            className="px-4 py-2 bg-[#231910] border-b border-[#c79248]/50 text-xs font-semibold text-[#fcd34d]"
          >
            {modal.statusMessage}
          </div>
        )}

        {/* Item list */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {modal.entries.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#94a3b8]">
              Mochila esvaziada.
            </div>
          ) : (
            modal.entries.map((entry) => {
              const hasDurability = (entry.maxDurability ?? 0) > 0;
              const durPct = hasDurability
                ? Math.round(
                    Math.max(
                      0,
                      Math.min(
                        1,
                        (entry.durability ?? entry.maxDurability ?? 1) /
                          (entry.maxDurability ?? 1),
                      ),
                    ) * 100,
                  )
                : null;

              return (
                <div
                  key={`${entry.entryIndex}-${entry.itemId}`}
                  data-testid={`death-pack-entry-${entry.entryIndex}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 bg-[#121a26] border border-[#2d3b4e] hover:border-[#c79248]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 flex items-center justify-center bg-[#0c1118] border border-[#3a4759]">
                      <ItemVisualIcon iconId={entry.iconId} name={entry.itemName} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#f4efe6] truncate">
                          {entry.itemName}
                        </span>
                        <span className="px-1.5 py-0.5 bg-[#0b1017] border border-[#334155] text-[11px] font-extrabold tabular-nums text-[#f4d799]">
                          x{entry.quantity}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#94a3b8]">
                        <span>Origem: {areaLabel(entry.sourceArea)}</span>
                        {durPct !== null && (
                          <span className="tabular-nums text-[#7dd3fc]">
                            · Durabilidade {durPct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`death-pack-take-${entry.entryIndex}`}
                    onClick={() => onRecoverEntry(modal.packId, entry.entryIndex)}
                    className="shrink-0 px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#172536] hover:bg-[#1f344d] border border-[#38bdf8]/75 text-[#e0f2fe] transition-colors cursor-pointer"
                  >
                    Pegar
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#101722] border-t border-[#2d3b4e] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94a3b8]">
          <span>Itens restantes: {modal.entries.length}</span>
          <span>Se o inventário encher, os itens não coletados permanecem na mochila no mundo.</span>
        </div>
      </div>
    </div>
  );
};
