import React from 'react';
import { BuildingHudSnapshot } from '../../game/building/buildingTypes';
import {
  CreativeHudSnapshot,
  CreativeToolMode,
  PavingSurfaceKind,
  RotationAxis,
  StreetHierarchyKind,
} from '../../game/learning/freeBuildTypes';
import { PieceIcon } from '../hud/PieceIcon';

interface CreativeModeHUDProps {
  creative: CreativeHudSnapshot;
  building: BuildingHudSnapshot;
  onSelectTool: (tool: CreativeToolMode) => void;
  onSelectBarSlot: (slotIndex: number) => void;
  onToggleCatalog: () => void;
  onToggleSnap: () => void;
  onToggleFloating: () => void;
  onCycleRotationAxis: () => void;
  onRotatePiece: () => void;
  onToggleNoclip: () => void;
  onSetFlySpeed: (speed: number) => void;
  onToggleWalkTest: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectCluster: () => void;
  onClearSelection: () => void;
  onDuplicateSelection: () => void;
  onStartMoveGroup: () => void;
  onDeleteSelection: () => void;
  onSetStreetConfig: (opts: {
    hierarchy?: StreetHierarchyKind;
    surface?: PavingSurfaceKind;
    width?: number;
  }) => void;
  onFinishStreet: () => void;
  onCancelStreet: () => void;
  onSetPlazaConfig: (opts: { surface?: PavingSurfaceKind; radius?: number }) => void;
  onClearBlueprint: () => void;
  onOpenKnowledgeModal: (tab?: 'architectural' | 'urbanistic' | 'register' | 'operations') => void;
  onCloseInspection: () => void;
  onReturnTitle: () => void;
}

const TOOL_ITEMS: { id: CreativeToolMode; label: string; hint: string }[] = [
  { id: 'place', label: 'Construir', hint: '1–9' },
  { id: 'select', label: 'Selecionar', hint: 'Clique / Shift' },
  { id: 'move_group', label: 'Mover', hint: 'M' },
  { id: 'inspect', label: 'Inspecionar', hint: 'I' },
  { id: 'pave_street', label: 'Ruas', hint: 'P' },
  { id: 'pave_plaza', label: 'Praças', hint: 'Clique' },
  { id: 'chop_tree', label: 'Machado', hint: 'Árvores' },
];

const STREET_HIERARCHY_OPTIONS: { id: StreetHierarchyKind; label: string }[] = [
  { id: 'avenida', label: 'Avenida (7.2m)' },
  { id: 'rua_principal', label: 'Rua Principal (4.8m)' },
  { id: 'rua_secundaria', label: 'Secundária (3.4m)' },
  { id: 'viela', label: 'Viela (2.2m)' },
];

const PAVING_SURFACE_OPTIONS: { id: PavingSurfaceKind; label: string }[] = [
  { id: 'cobble', label: 'Calçamento' },
  { id: 'stone', label: 'Laje de Pedra' },
  { id: 'earth', label: 'Terra Batida' },
  { id: 'timber', label: 'Tabuado' },
];

const ROTATION_AXIS_LABEL: Record<RotationAxis, string> = {
  yaw: 'Yaw',
  pitch: 'Pitch',
  roll: 'Roll',
};

export const CreativeModeHUD: React.FC<CreativeModeHUDProps> = ({
  creative,
  building,
  onSelectTool,
  onSelectBarSlot,
  onToggleCatalog,
  onToggleSnap,
  onToggleFloating,
  onCycleRotationAxis,
  onRotatePiece,
  onToggleNoclip,
  onSetFlySpeed,
  onToggleWalkTest,
  onUndo,
  onRedo,
  onSelectCluster,
  onClearSelection,
  onDuplicateSelection,
  onStartMoveGroup,
  onDeleteSelection,
  onSetStreetConfig,
  onFinishStreet,
  onCancelStreet,
  onSetPlazaConfig,
  onClearBlueprint,
  onOpenKnowledgeModal,
  onCloseInspection,
  onReturnTitle,
}) => {
  if (creative.walkTestMode) {
    return (
      <div
        data-testid="creative-walktest-banner"
        className="fixed top-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 bg-[#0d1219]/95 border border-[#38bdf8]/80 text-xs text-[#f4efe6] pointer-events-auto"
      >
        <span className="font-bold uppercase tracking-wider text-[#7dd3fc]">
          Teste a Pé na Construção
        </span>
        <span className="text-[#94a3b8]">·</span>
        <button
          type="button"
          data-testid="creative-exit-walktest"
          onClick={onToggleWalkTest}
          className="px-2 py-0.5 bg-[#122638] hover:bg-[#1a354d] border border-[#38bdf8]/80 text-[11px] font-bold uppercase tracking-wider text-[#bae6fd] cursor-pointer"
        >
          [V] Voltar ao Voo Livre
        </button>
        <button
          type="button"
          data-testid="creative-open-knowledge"
          onClick={() => onOpenKnowledgeModal('architectural')}
          className="px-2 py-0.5 bg-[#1c1610] hover:bg-[#2a2117] border border-[#c79248]/80 text-[11px] font-bold uppercase tracking-wider text-[#f4d799] cursor-pointer"
        >
          [K] Conhecimento ({creative.learnedBlueprintsCount})
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="creative-mode-hud"
      className="fixed inset-0 z-20 pointer-events-none select-none flex flex-col justify-between p-2.5"
    >
      {/* Top Perimeter Strip */}
      <div className="flex flex-col items-stretch gap-1.5">
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#0d1219]/92 border border-[#3f4d60] text-[11px] text-[#e2e8f0] pointer-events-auto"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-1.5 py-0.5 bg-[#122638] border border-[#38bdf8]/80 text-[10px] font-bold uppercase tracking-wider text-[#7dd3fc]">
              Construção Livre
            </span>
            <span className="font-mono text-[10px] text-[#cbd5e1]" data-testid="creative-coords">
              {creative.cameraPos.x}, {creative.cameraPos.y}, {creative.cameraPos.z}
            </span>
            <span className="text-[#475569]">|</span>
            <span className="text-[10px] text-[#6ee7b7] font-semibold" data-testid="creative-piece-count">
              {building.placedCount} peças · {creative.streetsCount} vias · {creative.plazasCount} praças
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Fly Speed Control */}
            <div className="flex items-center border border-[#3b4758] bg-[#111822]">
              <button
                type="button"
                data-testid="creative-speed-down"
                onClick={() => onSetFlySpeed(creative.flySpeedMultiplier - 0.25)}
                className="px-1.5 py-0.5 hover:bg-[#1d2736] text-[#cbd5e1] cursor-pointer"
                title="Reduzir velocidade de voo ["
              >
                −
              </button>
              <span className="px-1.5 py-0.5 text-[10px] font-mono text-[#f4d799]">
                Voo {creative.flySpeedMultiplier.toFixed(2)}x
              </span>
              <button
                type="button"
                data-testid="creative-speed-up"
                onClick={() => onSetFlySpeed(creative.flySpeedMultiplier + 0.25)}
                className="px-1.5 py-0.5 hover:bg-[#1d2736] text-[#cbd5e1] cursor-pointer"
                title="Aumentar velocidade de voo ]"
              >
                +
              </button>
            </div>

            <button
              type="button"
              data-testid="creative-noclip-toggle"
              onClick={onToggleNoclip}
              className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
                creative.noclip
                  ? 'bg-[#122638] border-[#38bdf8] text-[#7dd3fc]'
                  : 'bg-[#141c27] border-[#3b4758] text-[#94a3b8] hover:text-[#e2e8f0]'
              }`}
            >
              [N] {creative.noclip ? 'Atravessar ON' : 'Colisão Voo'}
            </button>

            <button
              type="button"
              data-testid="creative-walktest-toggle"
              onClick={onToggleWalkTest}
              className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#142a24] hover:bg-[#1b3a32] border border-[#34d399]/75 text-[#6ee7b7] cursor-pointer"
            >
              [V] Testar a Pé
            </button>

            <button
              type="button"
              data-testid="creative-undo-btn"
              onClick={onUndo}
              disabled={!creative.canUndo}
              className="px-1.5 py-0.5 text-[10px] font-bold uppercase border border-[#3b4758] bg-[#141c27] text-[#cbd5e1] disabled:opacity-40 cursor-pointer"
              title="Desfazer (Ctrl+Z)"
            >
              ↶
            </button>
            <button
              type="button"
              data-testid="creative-redo-btn"
              onClick={onRedo}
              disabled={!creative.canRedo}
              className="px-1.5 py-0.5 text-[10px] font-bold uppercase border border-[#3b4758] bg-[#141c27] text-[#cbd5e1] disabled:opacity-40 cursor-pointer"
              title="Refazer (Ctrl+Y)"
            >
              ↷
            </button>

            <button
              type="button"
              data-testid="creative-open-knowledge"
              onClick={() => onOpenKnowledgeModal('architectural')}
              className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#241b12] hover:bg-[#332619] border border-[#e0b266]/85 text-[#f4d799] cursor-pointer"
            >
              [K] Conhecimento ({creative.learnedBlueprintsCount}/{creative.neighborhoodPatternsCount})
            </button>

            <button
              type="button"
              data-testid="creative-open-catalog"
              onClick={onToggleCatalog}
              className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#1a2230] hover:bg-[#253042] border border-[#c79248]/75 text-[#f4d799] cursor-pointer"
            >
              [Tab] Catálogo
            </button>

            <button
              type="button"
              data-testid="creative-return-title"
              onClick={onReturnTitle}
              className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-[#1a1f28] hover:bg-[#28313f] border border-[#475569] text-[#cbd5e1] cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>

        {/* Contextual Secondary Bar (Selection / Paving / Blueprint / Status) */}
        {(creative.selectedCount > 0 ||
          creative.toolMode === 'pave_street' ||
          creative.toolMode === 'pave_plaza' ||
          creative.toolMode === 'place_blueprint' ||
          creative.toolMode === 'move_group' ||
          creative.statusMessage) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 bg-[#0d1219]/92 border border-[#3f4d60] text-[10px] text-[#e2e8f0] pointer-events-auto"
            >
              {creative.toolMode === 'pave_street' && (
                <>
                  <span className="font-bold text-[#fbbf24] uppercase">Pavimentar Via:</span>
                  <select
                    aria-label="Hierarquia da via"
                    value={creative.streetHierarchy}
                    onChange={(e) =>
                      onSetStreetConfig({ hierarchy: e.target.value as StreetHierarchyKind })
                    }
                    className="px-1.5 py-0.5 bg-[#0b1017] border border-[#3b4758] text-[#e2e8f0] text-[10px]"
                  >
                    {STREET_HIERARCHY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Material da via"
                    value={creative.pavingSurface}
                    onChange={(e) =>
                      onSetStreetConfig({ surface: e.target.value as PavingSurfaceKind })
                    }
                    className="px-1.5 py-0.5 bg-[#0b1017] border border-[#3b4758] text-[#e2e8f0] text-[10px]"
                  >
                    {PAVING_SURFACE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[#94a3b8]">
                    Vértices: <strong className="text-[#f4d799]">{creative.activeStreetPointsCount}</strong>
                  </span>
                  {creative.activeStreetPointsCount >= 2 && (
                    <button
                      type="button"
                      data-testid="creative-finish-street"
                      onClick={onFinishStreet}
                      className="px-2 py-0.5 bg-[#142a24] border border-[#34d399] text-[#6ee7b7] font-bold uppercase cursor-pointer"
                    >
                      [Enter] Concluir Rua
                    </button>
                  )}
                  {creative.activeStreetPointsCount > 0 && (
                    <button
                      type="button"
                      onClick={onCancelStreet}
                      className="px-2 py-0.5 bg-[#251819] border border-[#ef4444]/70 text-[#fca5a5] font-semibold uppercase cursor-pointer"
                    >
                      Cancelar
                    </button>
                  )}
                </>
              )}

              {creative.toolMode === 'pave_plaza' && (
                <>
                  <span className="font-bold text-[#fbbf24] uppercase">Demarcar Praça:</span>
                  <select
                    aria-label="Material da praça"
                    value={creative.pavingSurface}
                    onChange={(e) =>
                      onSetPlazaConfig({ surface: e.target.value as PavingSurfaceKind })
                    }
                    className="px-1.5 py-0.5 bg-[#0b1017] border border-[#3b4758] text-[#e2e8f0] text-[10px]"
                  >
                    {PAVING_SURFACE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    {[6, 9, 12, 16].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onSetPlazaConfig({ radius: r })}
                        className={`px-1.5 py-0.5 border text-[10px] cursor-pointer ${
                          Math.round(creative.plazaRadius) === r
                            ? 'bg-[#241b12] border-[#e0b266] text-[#f4d799]'
                            : 'bg-[#141c27] border-[#334155] text-[#94a3b8]'
                        }`}
                      >
                        {r}m
                      </button>
                    ))}
                  </div>
                </>
              )}

              {creative.toolMode === 'place_blueprint' && (
                <>
                  <span className="font-bold text-[#7dd3fc] uppercase">
                    Blueprint Ativo: {creative.activeBlueprintName ?? 'Nenhum'}
                  </span>
                  <button
                    type="button"
                    onClick={onClearBlueprint}
                    className="px-2 py-0.5 bg-[#1a2230] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                  >
                    Voltar a Peças
                  </button>
                </>
              )}

              {creative.selectedCount > 0 && (
                <>
                  <span className="font-bold text-[#f4d799]" data-testid="creative-selection-badge">
                    {creative.selectedCount} selecionada(s)
                  </span>
                  <button
                    type="button"
                    data-testid="creative-select-cluster"
                    onClick={onSelectCluster}
                    className="px-1.5 py-0.5 bg-[#141c27] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                  >
                    Grupo Conectado
                  </button>
                  <button
                    type="button"
                    data-testid="creative-move-group"
                    onClick={onStartMoveGroup}
                    className="px-1.5 py-0.5 bg-[#141c27] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                  >
                    Mover [M]
                  </button>
                  <button
                    type="button"
                    data-testid="creative-duplicate-group"
                    onClick={onDuplicateSelection}
                    className="px-1.5 py-0.5 bg-[#141c27] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                  >
                    Duplicar [Ctrl+D]
                  </button>
                  <button
                    type="button"
                    data-testid="creative-register-selected"
                    onClick={() => onOpenKnowledgeModal('register')}
                    className="px-2 py-0.5 bg-[#122638] border border-[#38bdf8]/80 text-[#7dd3fc] font-bold cursor-pointer"
                  >
                    Registrar Obra
                  </button>
                  <button
                    type="button"
                    data-testid="creative-delete-selected"
                    onClick={onDeleteSelection}
                    className="px-1.5 py-0.5 bg-[#251819] border border-[#ef4444]/70 text-[#fca5a5] cursor-pointer"
                  >
                    Remover [Del]
                  </button>
                  <button
                    type="button"
                    onClick={onClearSelection}
                    className="px-1.5 py-0.5 bg-[#141c27] border border-[#334155] text-[#94a3b8] cursor-pointer"
                  >
                    Limpar
                  </button>
                </>
              )}

              {creative.statusMessage && (
                <span className="text-[#bae6fd] font-medium ml-1" data-testid="creative-status-msg">
                  {creative.statusMessage}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right-Edge Compact Piece Inspection Card */}
      {creative.inspectedPiece && (
        <div
          data-testid="creative-inspection-card"
          onMouseDown={(e) => e.stopPropagation()}
          className="self-end w-64 p-2.5 bg-[#0d1219]/95 border border-[#c79248]/80 text-[11px] text-[#e2e8f0] pointer-events-auto"
        >
          <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#293444]">
            <span className="font-bold text-[#f4d799] truncate">{creative.inspectedPiece.name}</span>
            <button
              type="button"
              onClick={onCloseInspection}
              className="px-1 text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="grid grid-cols-2 gap-y-1 text-[10px]">
            <span className="text-[#94a3b8]">Categoria:</span>
            <span className="text-right">{creative.inspectedPiece.categoryLabel}</span>
            <span className="text-[#94a3b8]">Material:</span>
            <span className="text-right uppercase">{creative.inspectedPiece.materialTier}</span>
            <span className="text-[#94a3b8]">Dimensões:</span>
            <span className="text-right font-mono">
              {creative.inspectedPiece.dimensions.width.toFixed(1)}×
              {creative.inspectedPiece.dimensions.height.toFixed(1)}×
              {creative.inspectedPiece.dimensions.depth.toFixed(1)}m
            </span>
            <span className="text-[#94a3b8]">Posição:</span>
            <span className="text-right font-mono">
              {creative.inspectedPiece.position.x.toFixed(1)},{' '}
              {creative.inspectedPiece.position.y.toFixed(1)},{' '}
              {creative.inspectedPiece.position.z.toFixed(1)}
            </span>
            <span className="text-[#94a3b8]">Ângulos:</span>
            <span className="text-right font-mono">
              {creative.inspectedPiece.yawDeg}° / {creative.inspectedPiece.pitchDeg}° /{' '}
              {creative.inspectedPiece.rollDeg}°
            </span>
            <span className="text-[#94a3b8]">Estabilidade:</span>
            <span className="text-right font-semibold text-[#6ee7b7]">
              {Math.round(creative.inspectedPiece.stability * 100)}% ({creative.inspectedPiece.connectionsCount} conexões)
            </span>
          </div>
        </div>
      )}

      {/* Bottom Perimeter Creative Dock */}
      <div className="flex flex-col items-center gap-1">
        {/* Tool Mode Strip & Active Piece Info */}
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center justify-center gap-1 px-2 py-1 bg-[#0d1219]/92 border border-[#455365]/85 text-[10px] pointer-events-auto"
        >
          {TOOL_ITEMS.map((t) => {
            const active = creative.toolMode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`creative-tool-${t.id}`}
                onClick={() => onSelectTool(t.id)}
                className={`px-2 py-0.5 font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#241b12] border-[#e0b266] text-[#f4d799]'
                    : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
                }`}
              >
                {t.label} <span className="opacity-65">[{t.hint}]</span>
              </button>
            );
          })}

          <span className="text-[#475569] px-0.5">|</span>

          <button
            type="button"
            data-testid="creative-snap-toggle"
            onClick={onToggleSnap}
            className={`px-1.5 py-0.5 font-bold uppercase border cursor-pointer ${
              creative.snapEnabled
                ? 'bg-[#13293a] border-[#38bdf8]/80 text-[#7dd3fc]'
                : 'bg-[#142a24] border-[#34d399]/80 text-[#6ee7b7]'
            }`}
          >
            [G] {creative.snapEnabled ? 'Encaixe' : 'Livre'}
          </button>

          <button
            type="button"
            data-testid="creative-floating-toggle"
            onClick={onToggleFloating}
            className={`px-1.5 py-0.5 font-bold uppercase border cursor-pointer ${
              creative.allowFloating
                ? 'bg-[#13293a] border-[#38bdf8]/80 text-[#7dd3fc]'
                : 'bg-[#141c27] border-[#3b4758] text-[#cbd5e1]'
            }`}
          >
            [H] {creative.allowFloating ? 'Suspenso ON' : 'Apoio ON'}
          </button>

          <button
            type="button"
            data-testid="creative-axis-toggle"
            onClick={onCycleRotationAxis}
            className="px-1.5 py-0.5 font-bold uppercase border border-[#475569] bg-[#141c27] text-[#f4d799] cursor-pointer"
          >
            [X] Eixo: {ROTATION_AXIS_LABEL[creative.rotationAxis]}
          </button>

          <button
            type="button"
            data-testid="creative-rotate-btn"
            onClick={onRotatePiece}
            className="px-1.5 py-0.5 font-bold uppercase border border-[#475569] bg-[#141c27] text-[#cbd5e1] cursor-pointer"
          >
            [R] {building.rotationDeg}° / {building.pitchDeg ?? 0}° / {building.rollDeg ?? 0}°
          </button>
        </div>

        {/* 9-Slot Modular Piece Bar */}
        <div
          data-testid="creative-building-bar"
          onMouseDown={(e) => e.stopPropagation()}
          className="flex items-center justify-center gap-1 px-1.5 py-1 bg-[#0d1219]/92 border border-[#455365]/85 pointer-events-auto"
        >
          {building.barSlots.map((slot) => {
            const selected =
              creative.toolMode === 'place' && slot.slotIndex === building.selectedBarIndex;
            const isEmpty = !slot.pieceId;

            return (
              <button
                key={slot.slotIndex}
                type="button"
                data-testid={`creative-slot-${slot.slotIndex}`}
                data-selected={selected ? 'true' : 'false'}
                data-piece={slot.pieceId ?? 'empty'}
                onClick={() => onSelectBarSlot(slot.slotIndex)}
                title={
                  slot.name
                    ? `${slot.name} [${slot.slotIndex + 1}]`
                    : `Espaço vazio [${slot.slotIndex + 1}]`
                }
                className={`relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center border cursor-pointer ${
                  selected
                    ? 'bg-[#1f2938] border-2 border-[#e0b266]'
                    : isEmpty
                      ? 'bg-[#10151d] border-[#2b3646]'
                      : 'bg-[#141d28] border-[#516277] hover:border-[#94a3b8]'
                }`}
              >
                {slot.pieceId && <PieceIcon pieceId={slot.pieceId} name={slot.name ?? undefined} />}
                <span
                  className={`absolute bottom-0 right-0 px-1 h-3 flex items-center justify-center text-[8px] font-extrabold leading-none border-t border-l ${
                    selected
                      ? 'bg-[#0c1118] border-[#e0b266] text-[#f4d799]'
                      : 'bg-[#0b0f16] border-[#3b4758] text-[#cbd5e1]'
                  }`}
                >
                  {slot.slotIndex + 1}
                </span>
              </button>
            );
          })}

          <div className="hidden md:flex flex-col pl-2 pr-1 text-[10px] leading-tight">
            <span className="font-bold text-[#f4d799] truncate max-w-[160px]">
              {building.selectedPieceName ?? 'Sem peça'}
            </span>
            <span
              className={
                building.isValidPlacement ? 'text-[#6ee7b7]' : 'text-[#fca5a5]'
              }
            >
              {building.isValidPlacement
                ? building.snappedToName
                  ? `Encaixe: ${building.snappedToName}${
                      building.snapAnchorsRequired && building.snapAnchorsRequired > 1
                        ? ` (${building.snapAnchorsMatched ?? 0}/${building.snapAnchorsRequired} apoios)`
                        : ''
                    }`
                  : `Alcance 75m · Alt ${building.heightOffset >= 0 ? '+' : ''}${building.heightOffset.toFixed(1)}m`
                : building.invalidReason ?? 'Posição inválida'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
