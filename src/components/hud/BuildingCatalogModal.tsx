import React, { useMemo, useState } from 'react';
import {
  BUILDING_CATEGORIES,
  getBuildingPieceMaterialCost,
  getCatalogPieceList,
} from '../../game/building/buildingCatalog';
import {
  BuildingCategory,
  BuildingHudSnapshot,
  BuildingPieceDef,
  BuildingPieceId,
} from '../../game/building/buildingTypes';
import { ITEM_REGISTRY } from '../../game/inventory/itemRegistry';
import { LearnedArchitecturalBlueprint } from '../../game/learning/freeBuildTypes';
import { PieceIcon } from './PieceIcon';

interface BuildingCatalogModalProps {
  building: BuildingHudSnapshot;
  onSelectPiece: (pieceId: BuildingPieceId) => void;
  onClose: () => void;
  onToggleSnap: () => void;
  onExitBuildMode: () => void;
  blueprints?: readonly LearnedArchitecturalBlueprint[];
  activeBlueprintId?: string | null;
  onSelectBlueprint?: (blueprintId: string) => void;
}

const SUPPORT_ROLE_LABEL: Record<string, string> = {
  anchor: 'Ancoragem no solo',
  vertical_support: 'Suporte vertical',
  span_support: 'Estrutura / Parede',
  dependent: 'Requer apoio',
  attachment: 'Acoplamento',
};

const MATERIAL_TIER_LABEL: Record<string, string> = {
  wood: 'Madeira',
  stone: 'Pedra',
  metal: 'Metal',
  arcane: 'Arcano',
};

const ARCH_CATEGORY_LABEL: Record<string, string> = {
  residencia: 'Residência',
  oficina: 'Oficina',
  comercio: 'Comércio',
  taverna: 'Taverna',
  templo: 'Templo',
  civico: 'Cívico',
  fortificacao: 'Fortificação',
  ponte_infra: 'Infraestrutura',
  outro: 'Outro',
};

/**
 * Categorized modular Building Catalog opened with Tab when Mesa de Construção is equipped
 * or inside Modo de Construção Livre (which also exposes Blueprints Aprendidos).
 */
export const BuildingCatalogModal: React.FC<BuildingCatalogModalProps> = ({
  building,
  onSelectPiece,
  onClose,
  onToggleSnap,
  onExitBuildMode,
  blueprints,
  activeBlueprintId,
  onSelectBlueprint,
}) => {
  const [activeCategory, setActiveCategory] = useState<'all' | 'blueprints' | BuildingCategory>('all');
  const [query, setQuery] = useState('');

  const useUnifiedWalls = building.experimentalConnectableWalls !== false;
  const catalogPieces = useMemo(
    () => getCatalogPieceList(useUnifiedWalls),
    [useUnifiedWalls],
  );

  const matchesCategory = (piece: BuildingPieceDef, cat: 'all' | 'blueprints' | BuildingCategory) => {
    if (cat === 'all') return true;
    if (cat === 'blueprints') return false;
    if (cat === 'muralhas') {
      if (useUnifiedWalls) {
        return piece.category === 'muralhas';
      }
      return piece.category === 'muralhas' || piece.id === 'foundation_octagonal';
    }
    return piece.category === cat;
  };

  const filteredPieces = useMemo(() => {
    if (activeCategory === 'blueprints') return [];
    const q = query.trim().toLowerCase();
    return catalogPieces.filter((p) => {
      if (!matchesCategory(p, activeCategory)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.shortName.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, catalogPieces, query]);

  const filteredBlueprints = useMemo(() => {
    if (!blueprints) return [];
    const q = query.trim().toLowerCase();
    if (!q) return blueprints;
    return blueprints.filter(
      (bp) =>
        bp.name.toLowerCase().includes(q) ||
        bp.functionLabel.toLowerCase().includes(q) ||
        bp.category.toLowerCase().includes(q),
    );
  }, [blueprints, query]);

  const showBlueprintsTab = Boolean(onSelectBlueprint);

  return (
    <div
      data-testid="building-catalog-modal"
      role="dialog"
      aria-label="Catálogo de Construção"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b10]/76 pointer-events-auto"
    >
      <div className="w-full max-w-5xl bg-[#0e141d] border-2 border-[#c79248]/80 shadow-[0_24px_64px_rgba(0,0,0,0.78)] text-[#f4efe6]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#d4a054] font-semibold">
              {building.creativeMode
                ? `Construção Livre · Biblioteca Modular (${catalogPieces.length} peças)`
                : `Mesa de Construção · Biblioteca Modular (${catalogPieces.length} peças)`}
            </p>
            <h2
              className="text-lg sm:text-xl font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              Catálogo de Construção
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="text"
              data-testid="catalog-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={activeCategory === 'blueprints' ? 'Buscar blueprint...' : 'Buscar peça...'}
              aria-label="Buscar peça no catálogo"
              className="w-40 sm:w-48 px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] focus:border-[#e0b266] text-[#f4efe6] placeholder-[#64748b] outline-none"
            />
            <button
              type="button"
              data-testid="catalog-snap-toggle"
              onClick={onToggleSnap}
              className={`px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap ${
                building.snapEnabled
                  ? 'bg-[#13293a] border-[#38bdf8]/80 text-[#7dd3fc]'
                  : 'bg-[#142a24] border-[#34d399]/80 text-[#6ee7b7]'
              }`}
            >
              [G] {building.snapEnabled ? 'Auto-Encaixe' : 'Modo Livre'}
            </button>
            {!building.creativeMode && (
              <button
                type="button"
                data-testid="catalog-exit-build"
                onClick={onExitBuildMode}
                className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider bg-[#1a2230] hover:bg-[#253042] border border-[#475569] text-[#cbd5e1] transition-colors cursor-pointer whitespace-nowrap"
              >
                [B] Voltar à Arma
              </button>
            )}
            <button
              type="button"
              data-testid="catalog-close-button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] transition-colors cursor-pointer whitespace-nowrap"
            >
              [Tab] Fechar
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 px-5 py-2 bg-[#0c1118] border-b border-[#293444]">
          <button
            type="button"
            data-testid="catalog-cat-all"
            onClick={() => setActiveCategory('all')}
            className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              activeCategory === 'all'
                ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
            }`}
          >
            Todas ({catalogPieces.length})
          </button>
          {BUILDING_CATEGORIES.map((cat) => {
            const count = catalogPieces.filter((p) => matchesCategory(p, cat.id)).length;
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`catalog-cat-${cat.id}`}
                onClick={() => setActiveCategory(cat.id)}
                className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                    : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
          {showBlueprintsTab && (
            <button
              type="button"
              data-testid="catalog-cat-blueprints"
              onClick={() => setActiveCategory('blueprints')}
              className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                activeCategory === 'blueprints'
                  ? 'bg-[#122638] border-[#38bdf8] text-[#7dd3fc]'
                  : 'bg-[#111c28] border-[#2e4b66] text-[#7dd3fc]/85 hover:text-[#bae6fd]'
              }`}
            >
              Blueprints Aprendidos ({blueprints?.length ?? 0})
            </button>
          )}
        </div>

        {/* Modular Piece Grid or Blueprints Grid */}
        {activeCategory === 'blueprints' && showBlueprintsTab ? (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[55vh] overflow-y-auto">
            {filteredBlueprints.length === 0 ? (
              <div className="col-span-full py-10 text-center border border-[#293444] bg-[#0b1017] text-xs text-[#94a3b8]">
                Nenhum blueprint arquitetônico registrado ainda. Construa uma estrutura e pressione <strong className="text-[#f4d799]">[K]</strong> para registrar na base de conhecimento.
              </div>
            ) : (
              filteredBlueprints.map((bp) => {
                const isSelected = activeBlueprintId === bp.id;
                return (
                  <button
                    key={bp.id}
                    type="button"
                    data-testid={`catalog-blueprint-${bp.id}`}
                    onClick={() => onSelectBlueprint?.(bp.id)}
                    className={`text-left p-3.5 flex flex-col justify-between border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#13293a] border-2 border-[#38bdf8]'
                        : 'bg-[#131b25] hover:bg-[#192433] border-[#364457] hover:border-[#38bdf8]/80'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#0c1118] border border-[#38bdf8]/55 text-[#7dd3fc]">
                          {ARCH_CATEGORY_LABEL[bp.category] ?? bp.category}
                        </span>
                        <span className="text-[10px] font-mono text-[#cbd5e1]">
                          {bp.structural.pieceCount} peças · {bp.structural.floorCount} pav.
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[#f4efe6]">{bp.name}</h3>
                      <p className="mt-0.5 text-[11px] text-[#94a3b8]">
                        {bp.functionLabel || 'Uso misto'} · {bp.structural.footprintWidth.toFixed(1)}×
                        {bp.structural.footprintDepth.toFixed(1)}m · alt {bp.structural.totalHeight.toFixed(1)}m
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-[#cbd5e1]">
                        <span className="px-1.5 py-0.5 bg-[#0c1118] border border-[#334155]">
                          {bp.structural.enclosedRoomCount} cômodo(s)
                        </span>
                        <span className="px-1.5 py-0.5 bg-[#0c1118] border border-[#334155]">
                          {bp.structural.hasRoofCoverage ? 'Com cobertura' : 'Sem cobertura'}
                        </span>
                        {bp.urbanContext.nearestStreetName && (
                          <span className="px-1.5 py-0.5 bg-[#0c1118] border border-[#334155] text-[#f4d799]">
                            {bp.urbanContext.nearestStreetName}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-[#263140] flex items-center justify-between text-[10px]">
                      <span className="text-[#6ee7b7] font-semibold">Instanciar no terreno</span>
                      <span className="text-[#94a3b8] font-mono">v{bp.version}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 max-h-[55vh] overflow-y-auto">
            {filteredPieces.map((piece) => {
              const isSelected = building.selectedPieceId === piece.id;
              const barSlotIdx = building.barSlots.findIndex((s) => s.pieceId === piece.id);

              return (
                <button
                  key={piece.id}
                  type="button"
                  data-testid={`catalog-piece-${piece.id}`}
                  onClick={() => onSelectPiece(piece.id)}
                  className={`group text-left p-3 flex flex-col justify-between border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#1d2736] border-2 border-[#e0b266] shadow-[0_0_16px_rgba(224,178,102,0.2)]'
                      : 'bg-[#131b25] hover:bg-[#192433] border-[#364457] hover:border-[#c79248]/80'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="w-12 h-12 flex items-center justify-center bg-[#0c1118] border border-[#3e4c60] group-hover:border-[#e0b266]/70">
                        <PieceIcon pieceId={piece.id} name={piece.name} className="w-9 h-9" />
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#0c1118] border border-[#334155] text-[#cbd5e1]">
                          {piece.categoryLabel}
                        </span>
                        {barSlotIdx >= 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-extrabold bg-[#1f2937] border border-[#e0b266]/65 text-[#f4d799]">
                            Tecla {barSlotIdx + 1}
                          </span>
                        )}
                      </div>
                    </div>

                    <h3 className="text-sm font-bold text-[#f4efe6] group-hover:text-[#f4d799] transition-colors">
                      {piece.name}
                    </h3>
                    <p className="mt-1 text-[11px] leading-snug text-[#94a3b8]">
                      {piece.description}
                    </p>
                    {!building.infiniteResources && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {getBuildingPieceMaterialCost(piece.id).map((entry) => (
                          <span
                            key={entry.itemId}
                            className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#0c1118] border border-[#334155] text-[#f4d799]"
                          >
                            {entry.quantity}× {ITEM_REGISTRY[entry.itemId]?.name ?? entry.itemId}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 pt-2 border-t border-[#263140] flex items-center justify-between gap-2 text-[10px] text-[#cbd5e1]">
                    <span>
                      {piece.dimensions.width.toFixed(1)}×{piece.dimensions.height.toFixed(1)}×
                      {piece.dimensions.depth.toFixed(1)}m · {MATERIAL_TIER_LABEL[piece.materialTier] ?? 'Madeira'}
                    </span>
                    <span className="text-[#7dd3fc] font-semibold text-right shrink-0">
                      {SUPPORT_ROLE_LABEL[piece.supportRole] ?? 'Modular'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-2.5 bg-[#0b1017] border-t border-[#293444] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94a3b8]">
          <span>
            {activeCategory === 'blueprints'
              ? 'Clique em um blueprint aprendido para posicioná-lo livremente sobre o terreno.'
              : 'Clique em uma peça para selecioná-la imediatamente na barra de construção.'}
          </span>
          <div className="flex items-center gap-3">
            {building.infiniteResources && (
              <span className="text-[#6ee7b7] font-semibold">
                {building.environmentLabel}: Recursos ∞
              </span>
            )}
            <span className="text-[#cbd5e1] font-semibold">
              Estruturas construídas: {building.placedCount}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
