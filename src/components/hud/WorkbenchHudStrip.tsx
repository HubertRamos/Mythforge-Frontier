import React from 'react';
import { WorkbenchHudSnapshot } from '../../game/core/types';

interface WorkbenchHudStripProps {
  workbench: WorkbenchHudSnapshot;
  onWithdrawHotbar: () => void;
  onClearGrid: () => void;
  onToggleRecipeBook: () => void;
  onTurnBookPage: (dir: -1 | 1) => void;
  onSelectBookGuide: () => void;
  onExecute: () => void;
  onCollect: () => void;
  onAddCampfireFuel?: (itemId?: string) => void;
  onExit: () => void;
}

/**
 * Compact contextual status strip seated directly above the player's original 7-slot Hotbar
 * during physical 3D workbench interaction.
 * All recipe browsing happens directly on the interactive 3D book on the bench (no modal overlay).
 */
export const WorkbenchHudStrip: React.FC<WorkbenchHudStripProps> = ({
  workbench,
  onWithdrawHotbar,
  onClearGrid,
  onToggleRecipeBook,
  onTurnBookPage,
  onSelectBookGuide,
  onExecute,
  onCollect,
  onAddCampfireFuel,
  onExit,
}) => {
  if (!workbench.active) return null;

  const isExecuting = workbench.phase === 'executing_operation';
  const progressPct = Math.round(Math.max(0, Math.min(1, workbench.operationProgress)) * 100);
  const hasAnyPlaced = workbench.workSlots.some((s) => s !== null);
  const totalPages = Math.max(1, workbench.bookTotalPages);
  const canPrevPage = workbench.bookPageIndex > 0;
  const canNextPage = workbench.bookPageIndex + 1 < totalPages;
  const isCurrentBookGuide = Boolean(
    workbench.bookSelectedGuideRecipeId &&
      workbench.recipeBook?.entries[workbench.bookPageIndex]?.recipeId ===
        workbench.bookSelectedGuideRecipeId,
  );
  const campfireFuel =
    workbench.stationType === 'campfire' ? workbench.campfireFuelHud ?? null : null;

  return (
    <div
      data-testid="workbench-hud-strip"
      className="mb-1 max-w-[min(94vw,760px)] px-2.5 py-1 bg-[#0d1219]/92 border border-[#c79248]/80 shadow-[0_8px_22px_rgba(0,0,0,0.6)] flex flex-wrap items-center justify-center gap-2 text-[11px] pointer-events-auto"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="text-[#f4d799] font-bold">
        {workbench.stationName ?? 'Estação de Fabricação'}
      </span>

      {campfireFuel && (
        <div
          data-testid="campfire-fuel-hud"
          className="flex flex-wrap items-center gap-1 px-1.5 py-0.5 bg-[#111822] border border-[#475569]/70"
        >
          <span
            className={`font-bold tabular-nums ${
              campfireFuel.lit ? 'text-[#fb923c]' : 'text-[#fca5a5]'
            }`}
          >
            {campfireFuel.lit
              ? `Acesa · ${campfireFuel.fuelSecondsRemaining}s`
              : 'Apagada · Adicione combustível'}
          </span>
          {campfireFuel.validFuels.map((fuel) => (
            <button
              key={fuel.itemId}
              type="button"
              data-testid={`campfire-add-fuel-${fuel.itemId}`}
              disabled={fuel.ownedCount <= 0}
              onClick={() => onAddCampfireFuel?.(fuel.itemId)}
              title={`Adicionar ${fuel.name} (+${fuel.burnSeconds}s)`}
              className={`px-1.5 py-0.5 border text-[10px] font-semibold ${
                fuel.ownedCount > 0
                  ? 'bg-[#2a1a0e] hover:bg-[#3f2513] border-[#fb923c]/75 text-[#fed7aa] cursor-pointer'
                  : 'bg-[#101620] border-[#334155]/60 text-[#64748b] cursor-not-allowed'
              }`}
            >
              +{fuel.name} ({fuel.ownedCount})
            </button>
          ))}
        </div>
      )}

      {workbench.recipeBookOpen ? (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            data-testid="workbench-book-prev-btn"
            disabled={!canPrevPage}
            onClick={() => onTurnBookPage(-1)}
            className={`px-1.5 py-0.5 border text-[11px] font-semibold ${
              canPrevPage
                ? 'bg-[#172231] hover:bg-[#223146] border-[#c79248]/70 text-[#f4d799] cursor-pointer'
                : 'bg-[#111722] border-[#334155]/50 text-[#64748b] cursor-not-allowed'
            }`}
          >
            ‹ [A]
          </button>
          <span
            data-testid="workbench-book-page-indicator"
            className="px-1 text-[#e2e8f0] tabular-nums font-semibold"
          >
            Pág. {workbench.bookPageIndex + 1}/{totalPages}
          </span>
          <button
            type="button"
            data-testid="workbench-book-next-btn"
            disabled={!canNextPage}
            onClick={() => onTurnBookPage(1)}
            className={`px-1.5 py-0.5 border text-[11px] font-semibold ${
              canNextPage
                ? 'bg-[#172231] hover:bg-[#223146] border-[#c79248]/70 text-[#f4d799] cursor-pointer'
                : 'bg-[#111722] border-[#334155]/50 text-[#64748b] cursor-not-allowed'
            }`}
          >
            [D] ›
          </button>
          {workbench.bookActiveRecipeDiscovered && (
            <button
              type="button"
              data-testid="workbench-book-guide-btn"
              onClick={onSelectBookGuide}
              className={`px-2 py-0.5 border text-[11px] font-bold cursor-pointer ${
                isCurrentBookGuide
                  ? 'bg-[#14532d]/90 hover:bg-[#166534] border-[#34d399]/80 text-[#ecfdf5]'
                  : 'bg-[#172536] hover:bg-[#1f334a] border-[#38bdf8]/75 text-[#e0f2fe]'
              }`}
            >
              {isCurrentBookGuide ? '✓ Guia Fixado [F]' : '[F] Fixar Guia'}
            </button>
          )}
        </div>
      ) : isExecuting ? (
        <div className="flex items-center gap-2">
          <span className="text-[#fbbf24] font-bold">
            {workbench.operationLabel ?? 'Fabricando'}...
          </span>
          <div className="w-24 h-2 bg-[#162130] border border-[#2d3e52] overflow-hidden">
            <div
              className="h-full bg-[#f59e0b] transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="tabular-nums text-[#cbd5e1]">{progressPct}%</span>
        </div>
      ) : workbench.outputPending ? (
        <div className="flex items-center gap-2">
          <span className="text-[#34d399] font-bold">
            Pronto: {workbench.outputPending.itemName}
            {workbench.outputPending.quantity > 1
              ? ` x${workbench.outputPending.quantity}`
              : ''}
          </span>
          <button
            type="button"
            data-testid="workbench-collect-btn"
            onClick={onCollect}
            className="px-2 py-0.5 bg-[#14532d]/90 hover:bg-[#166534] border border-[#34d399]/75 text-[#ecfdf5] font-bold cursor-pointer"
          >
            [F] Coletar
          </button>
        </div>
      ) : (
        <>
          {workbench.grabbedItemName ? (
            <span className="text-[#7dd3fc] font-semibold">
              Na mão: {workbench.grabbedItemName}
            </span>
          ) : null}

          {workbench.hoveredTargetLabel ? (
            <span data-testid="workbench-hover-label" className="text-[#cbd5e1]">
              · {workbench.hoveredTargetLabel}
            </span>
          ) : !workbench.grabbedItemName && workbench.statusMessage ? (
            <span className="text-[#cbd5e1]">· {workbench.statusMessage}</span>
          ) : null}

          {workbench.matchedRecipe && !workbench.grabbedItemName ? (
            <button
              type="button"
              data-testid="workbench-execute-btn"
              onClick={onExecute}
              className="px-2 py-0.5 bg-[#78350f]/90 hover:bg-[#92400e] border border-[#fbbf24]/80 text-[#fef3c7] font-bold cursor-pointer"
            >
              [F] {workbench.matchedRecipe.operationLabel}: {workbench.matchedRecipe.outputName}
            </button>
          ) : workbench.canWithdrawSelectedSlot && workbench.selectedHotbarMaterialName ? (
            <button
              type="button"
              data-testid="workbench-withdraw-btn"
              onClick={onWithdrawHotbar}
              className="px-2 py-0.5 bg-[#172536] hover:bg-[#1f334a] border border-[#38bdf8]/75 text-[#e0f2fe] font-semibold cursor-pointer"
            >
              [F] Pegar {workbench.selectedHotbarMaterialName}
            </button>
          ) : null}

          {hasAnyPlaced && (
            <button
              type="button"
              data-testid="workbench-clear-btn"
              onClick={onClearGrid}
              className="px-1.5 py-0.5 bg-[#1e2938]/85 hover:bg-[#2a384b] border border-[#475569] text-[#cbd5e1] text-[10px] font-semibold cursor-pointer"
            >
              Devolver tudo
            </button>
          )}
        </>
      )}

      <button
        type="button"
        data-testid="workbench-recipe-book-btn"
        onClick={onToggleRecipeBook}
        className={`px-2 py-0.5 border text-[11px] font-semibold cursor-pointer ${
          workbench.recipeBookOpen
            ? 'bg-[#78350f]/90 border-[#f4d799] text-[#fef3c7]'
            : 'bg-[#172231] hover:bg-[#223146] border-[#c79248]/70 text-[#f4d799]'
        }`}
      >
        {workbench.recipeBookOpen ? '[L] Fechar Livro' : '[L] Livro'}
      </button>

      <button
        type="button"
        data-testid="workbench-exit-btn"
        onClick={onExit}
        className="px-2 py-0.5 bg-[#1e2938]/90 hover:bg-[#2a384b] border border-[#475569] text-[#cbd5e1] font-semibold cursor-pointer"
      >
        [Esc] Sair
      </button>
    </div>
  );
};
