import React from 'react';
import { BuildingHudSnapshot } from '../../game/building/buildingTypes';
import { ITEM_REGISTRY } from '../../game/inventory/itemRegistry';
import { PieceIcon } from './PieceIcon';

interface BuildingBarProps {
  building: BuildingHudSnapshot;
  interactive: boolean;
  onSelectBarSlot: (slotIndex: number) => void;
  onToggleCatalog: () => void;
  onToggleSnap: () => void;
}

/**
 * Contextual 9-slot Building Bar seated flush atop the Hotbar whenever
 * the Mesa de Construção (Slot 7) is equipped, replacing the Combat AbilityBar.
 */
export const BuildingBar: React.FC<BuildingBarProps> = React.memo(({
  building,
  interactive,
  onSelectBarSlot,
  onToggleCatalog,
  onToggleSnap,
}) => {
  const hasMultiAnchors =
    typeof building.snapAnchorsRequired === 'number' && building.snapAnchorsRequired > 1;
  const anchorSuffix = hasMultiAnchors
    ? ` (${building.snapAnchorsMatched ?? 0}/${building.snapAnchorsRequired} apoios)`
    : '';
  const modeStatusText = building.placementCancelled
    ? 'Posicionamento cancelado · Selecione 1–9 ou peça no catálogo'
    : !building.isValidPlacement
      ? `Inválido: ${building.invalidReason ?? 'Local bloqueado'}`
      : building.snappedToName
        ? `Encaixe: ${building.snappedToName}${anchorSuffix}`
        : `Posicionamento Livre${anchorSuffix}`;

  const statusToneClass = building.placementCancelled
    ? 'text-[#cbd5e1] border-[#475569]/80'
    : !building.isValidPlacement
      ? 'text-[#fca5a5] border-[#ef4444]/65'
      : building.snappedToName
        ? 'text-[#7dd3fc] border-[#38bdf8]/65'
        : 'text-[#6ee7b7] border-[#10b981]/65';

  return (
    <div
      data-testid="building-bar-container"
      className="flex flex-col items-center"
    >
      {/* Compact Selected Piece + Snap/Validation Header Strip */}
      <div
        data-testid="building-piece-info"
        onMouseDown={(e) => e.stopPropagation()}
        className="mb-1 flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1 bg-[#0d1219]/92 border border-[#455365]/85 shadow-[0_6px_18px_rgba(5,9,15,0.55)] text-[10px] sm:text-[11px]"
      >
        <span className="font-bold tracking-wide text-[#f4d799]">
          {building.selectedPieceName ?? 'Espaço vazio'}
        </span>

        <span className="text-[#475569]">•</span>

        <span className={`px-1.5 py-0.5 bg-[#111822] border ${statusToneClass} font-semibold`}>
          {modeStatusText}
        </span>

        <span className="hidden md:inline text-[#94a3b8] font-medium">
          {building.rotationDeg}° · Alt {building.heightOffset >= 0 ? '+' : ''}
          {building.heightOffset.toFixed(2)}m
        </span>

        {!building.infiniteResources && building.selectedPieceCost && building.selectedPieceCost.length > 0 && (
          <span
            data-testid="building-piece-cost"
            className="px-1.5 py-0.5 bg-[#121923] border border-[#475569]/80 text-[#e2e8f0] font-medium flex flex-wrap items-center gap-1.5"
          >
            {building.selectedPieceCost.map((c, idx) => (
              <span
                key={c.itemId}
                className={c.available >= c.required ? 'text-[#e2e8f0]' : 'text-[#fca5a5]'}
              >
                {idx > 0 ? '+ ' : ''}
                {c.required}× {c.itemName || ITEM_REGISTRY[c.itemId]?.name || c.itemId}{' '}
                <span className="text-[#94a3b8]">({c.available})</span>
              </span>
            ))}
          </span>
        )}

        {building.infiniteResources && (
          <span
            data-testid="building-infinite-resources"
            className="px-1.5 py-0.5 bg-[#122620] border border-[#34d399]/65 text-[#6ee7b7] font-bold"
          >
            Recursos ∞ · Testes
          </span>
        )}

        {interactive && (
          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              data-testid="building-snap-toggle"
              onClick={onToggleSnap}
              className={`px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border transition-colors pointer-events-auto cursor-pointer ${
                building.snapEnabled
                  ? 'bg-[#13293a] border-[#38bdf8]/80 text-[#7dd3fc]'
                  : 'bg-[#142a24] border-[#34d399]/80 text-[#6ee7b7]'
              }`}
            >
              [G] {building.snapEnabled ? 'Encaixe' : 'Livre'}
            </button>
            <button
              type="button"
              data-testid="building-catalog-button"
              onClick={onToggleCatalog}
              className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#1a2230] hover:bg-[#243044] border border-[#e0b266]/75 text-[#f4d799] transition-colors pointer-events-auto cursor-pointer"
            >
              [Tab] Catálogo
            </button>
          </div>
        )}
      </div>

      {/* 9-Slot Building Bar aligned cleanly above the 7-slot Hotbar */}
      <div
        data-testid="building-bar"
        role="region"
        aria-label="Barra de Construção Modular"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 py-1 bg-[#0d1219]/88 border border-[#455365]/85 border-b-0"
      >
        {building.barSlots.map((slot) => {
          const selected = slot.slotIndex === building.selectedBarIndex;
          const isEmpty = !slot.pieceId;

          return (
            <button
              key={slot.slotIndex}
              type="button"
              data-testid={`building-slot-${slot.slotIndex}`}
              data-selected={selected ? 'true' : 'false'}
              data-piece={slot.pieceId ?? 'empty'}
              onClick={() => onSelectBarSlot(slot.slotIndex)}
              aria-label={
                slot.name
                  ? `${slot.name} (Tecla ${slot.slotIndex + 1})`
                  : `Espaço vazio ${slot.slotIndex + 1}`
              }
              title={slot.name ? `${slot.name} [${slot.slotIndex + 1}]` : `Vazio [${slot.slotIndex + 1}]`}
              className={`relative w-[28px] h-[28px] sm:w-10 sm:h-10 md:w-11 md:h-11 flex items-center justify-center border transition-transform duration-150 ${
                interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
              } ${
                selected
                  ? 'bg-[#1f2938]/95 border-2 border-[#e0b266] shadow-[inset_0_0_8px_rgba(224,178,102,0.22),0_0_10px_rgba(224,178,102,0.2)] scale-[1.03]'
                  : isEmpty
                    ? 'bg-[#10151d]/74 border-[#2b3646]/80'
                    : 'bg-[#141d28]/90 border-[#516277] hover:border-[#94a3b8]'
              }`}
            >
              {selected && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-[2px] bg-[#f4d799]"
                />
              )}

              {slot.pieceId && <PieceIcon pieceId={slot.pieceId} name={slot.name ?? undefined} />}

              <span
                className={`absolute bottom-0 right-0 px-1 h-[12px] sm:h-[13px] flex items-center justify-center text-[8px] sm:text-[9px] font-extrabold leading-none border-t border-l ${
                  selected
                    ? 'bg-[#0c1118]/95 border-[#e0b266]/80 text-[#f4d799]'
                    : 'bg-[#0b0f16]/95 border-[#3b4758] text-[#cbd5e1]'
                }`}
              >
                {slot.slotIndex + 1}
              </span>
            </button>
          );
        })}
      </div>

      {/* Subtle contextual key hints strip */}
      <div className="hidden sm:flex items-center gap-2 px-2 py-0.5 bg-[#0a0e14]/90 border border-[#334155]/75 border-b-0 text-[9px] text-[#94a3b8] tracking-wide">
        <span><strong className="text-[#e2e8f0]">LMB</strong> Construir</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">RMB</strong> Cancelar · <strong className="text-[#e2e8f0]">RMB+Arrastar</strong> Girar Câmera</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">R</strong> Girar Peça</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">Scroll</strong> Altura</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">G</strong> Encaixe</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">F</strong> Remover</span>
        <span>·</span>
        <span><strong className="text-[#e2e8f0]">Tab</strong> Catálogo</span>
      </div>
    </div>
  );
});
