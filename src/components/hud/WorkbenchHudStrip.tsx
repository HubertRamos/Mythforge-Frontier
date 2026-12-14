import React from 'react';
import { WorkbenchHudSnapshot } from '../../game/core/types';

interface WorkbenchHudStripProps {
  workbench: WorkbenchHudSnapshot;
  onPickSupply: (itemId: string) => void;
  onExecute: () => void;
  onCollect: () => void;
  onExit: () => void;
}

/**
 * Discrete, minimal contextual HUD strip for the physical 3D Workbench (`Bancada de Artesão`).
 * Never opens a traditional giant recipe modal; shows only the held material, 3 tabletop slot chips,
 * direct action trigger when ready, and exit hint so the player interacts primarily with the 3D bench.
 */
export const WorkbenchHudStrip: React.FC<WorkbenchHudStripProps> = ({
  workbench,
  onPickSupply,
  onExecute,
  onCollect,
  onExit,
}) => {
  if (!workbench.active) return null;

  const isExecuting = workbench.phase === 'executing_operation';
  const progressPct = Math.round(Math.max(0, Math.min(1, workbench.operationProgress)) * 100);

  return (
    <div
      data-testid="workbench-hud-strip"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[min(94vw,680px)] pointer-events-auto flex flex-col items-center gap-1.5"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Top contextual micro-prompt */}
      <div className="px-3 py-1 bg-[#0b1017]/92 border border-[#c79248]/75 text-[11px] font-semibold text-[#f4efe6] shadow-[0_6px_18px_rgba(0,0,0,0.55)] flex items-center gap-2.5 flex-wrap justify-center">
        <span className="text-[#f4d799] font-bold">{workbench.stationName ?? 'Bancada de Artesão'}</span>
        {workbench.grabbedItemName ? (
          <span className="text-[#7dd3fc]">Na mão: {workbench.grabbedItemName}</span>
        ) : null}
        {workbench.hoveredTargetLabel ? (
          <span data-testid="workbench-hover-label" className="text-[#cbd5e1]">
            · {workbench.hoveredTargetLabel}
          </span>
        ) : !workbench.grabbedItemName && workbench.statusMessage ? (
          <span className="text-[#cbd5e1]">· {workbench.statusMessage}</span>
        ) : null}
      </div>

      {/* Executing progress or Output ready or Tray/Slots compact bar */}
      <div className="px-2.5 py-1.5 bg-[#0d131c]/92 border border-[#364457]/90 shadow-[0_10px_28px_rgba(0,0,0,0.65)] flex flex-wrap items-center justify-center gap-2 text-[11px]">
        {isExecuting ? (
          <div className="flex items-center gap-2.5 px-1">
            <span className="text-[#fbbf24] font-bold">
              {workbench.operationLabel ?? 'Fabricando'}...
            </span>
            <div className="w-32 h-2 bg-[#162130] border border-[#2d3e52] overflow-hidden">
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
              {workbench.outputPending.quantity > 1 ? ` x${workbench.outputPending.quantity}` : ''}
            </span>
            <button
              type="button"
              data-testid="workbench-collect-btn"
              onClick={onCollect}
              className="px-2.5 py-0.5 bg-[#14532d]/90 hover:bg-[#166534] border border-[#34d399]/75 text-[#ecfdf5] font-bold cursor-pointer"
            >
              [F] Coletar
            </button>
          </div>
        ) : (
          <>
            {/* Supply tray quick pills (mirroring physical 3D tray piles for accessibility) */}
            <div className="flex items-center gap-1 pr-2 border-r border-[#2d3e52]">
              <span className="text-[10px] text-[#94a3b8] mr-0.5">Bandeja:</span>
              {workbench.supplyItems.length === 0 ? (
                <span className="text-[10px] text-[#64748b]">Sem materiais</span>
              ) : (
                workbench.supplyItems.map((entry) => {
                  const selected = workbench.grabbedItemId === entry.itemId;
                  return (
                    <button
                      key={entry.itemId}
                      type="button"
                      data-testid={`workbench-supply-${entry.itemId}`}
                      onClick={() => onPickSupply(entry.itemId)}
                      className={`px-1.5 py-0.5 border text-[10px] font-semibold cursor-pointer ${
                        selected
                          ? 'bg-[#1e3a5f] border-[#fde047] text-[#fef08a]'
                          : 'bg-[#141c27] hover:bg-[#1e2938] border-[#3d4d63] text-[#e2e8f0]'
                      }`}
                    >
                      {entry.name} ({entry.availableCount})
                    </button>
                  );
                })
              )}
            </div>

            {/* 3 Work Slots summary */}
            <div className="flex items-center gap-1">
              {workbench.workSlots.map((sl, idx) => (
                <span
                  key={idx}
                  data-testid={`workbench-slot-${idx}`}
                  className={`px-1.5 py-0.5 border text-[10px] ${
                    sl
                      ? 'bg-[#1b2636] border-[#c79248]/75 text-[#f4d799]'
                      : 'bg-[#0b1017]/75 border-[#2b3748] text-[#64748b]'
                  }`}
                >
                  {sl ? `${sl.itemName} x${sl.quantity}` : `Encaixe ${idx + 1}`}
                </span>
              ))}
            </div>

            {workbench.matchedRecipe && !workbench.grabbedItemId && (
              <button
                type="button"
                data-testid="workbench-execute-btn"
                onClick={onExecute}
                className="px-2.5 py-0.5 bg-[#78350f]/90 hover:bg-[#92400e] border border-[#fbbf24]/80 text-[#fef3c7] font-bold cursor-pointer"
              >
                [F] {workbench.matchedRecipe.operationLabel}: {workbench.matchedRecipe.outputName}
              </button>
            )}
          </>
        )}

        <button
          type="button"
          data-testid="workbench-exit-btn"
          onClick={onExit}
          className="px-2 py-0.5 bg-[#1e2938]/90 hover:bg-[#2a384b] border border-[#475569] text-[#cbd5e1] font-semibold cursor-pointer"
        >
          [Esc] Sair
        </button>
      </div>
    </div>
  );
};
