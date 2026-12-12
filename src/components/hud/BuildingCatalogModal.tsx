import React, { useMemo, useState } from 'react';
import {
  BUILDING_CATEGORIES,
  getCatalogPieceList,
} from '../../game/building/buildingCatalog';
import {
  BuildingCategory,
  BuildingHudSnapshot,
  BuildingPieceDef,
  BuildingPieceId,
} from '../../game/building/buildingTypes';
import { PieceIcon } from './PieceIcon';

interface BuildingCatalogModalProps {
  building: BuildingHudSnapshot;
  onSelectPiece: (pieceId: BuildingPieceId) => void;
  onClose: () => void;
  onToggleSnap: () => void;
  onExitBuildMode: () => void;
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

/**
 * Categorized modular Building Catalog opened with Tab when Mesa de Construção is equipped.
 * Selecting a piece immediately equips it on the Building Bar and closes the catalog.
 */
export const BuildingCatalogModal: React.FC<BuildingCatalogModalProps> = ({
  building,
  onSelectPiece,
  onClose,
  onToggleSnap,
  onExitBuildMode,
}) => {
  const [activeCategory, setActiveCategory] = useState<'all' | BuildingCategory>('all');
  const [query, setQuery] = useState('');

  const useUnifiedWalls = building.experimentalConnectableWalls !== false;
  const catalogPieces = useMemo(
    () => getCatalogPieceList(useUnifiedWalls),
    [useUnifiedWalls],
  );

  const matchesCategory = (piece: BuildingPieceDef, cat: 'all' | BuildingCategory) => {
    if (cat === 'all') return true;
    if (cat === 'muralhas') {
      if (useUnifiedWalls) {
        return piece.category === 'muralhas';
      }
      return piece.category === 'muralhas' || piece.id === 'foundation_octagonal';
    }
    return piece.category === cat;
  };

  const filteredPieces = useMemo(() => {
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

  return (
    <div
      data-testid="building-catalog-modal"
      role="dialog"
      aria-label="Catálogo de Construção"
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b10]/76 pointer-events-auto"
    >
      <div className="w-full max-w-5xl bg-[#0e141d] border-2 border-[#c79248]/80 shadow-[0_24px_64px_rgba(0,0,0,0.78)] text-[#f4efe6]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#d4a054] font-semibold">
              Mesa de Construção · Biblioteca Modular ({catalogPieces.length} peças)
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
              placeholder="Buscar peça..."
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
            <button
              type="button"
              data-testid="catalog-exit-build"
              onClick={onExitBuildMode}
              className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider bg-[#1a2230] hover:bg-[#253042] border border-[#475569] text-[#cbd5e1] transition-colors cursor-pointer whitespace-nowrap"
            >
              [B] Voltar à Arma
            </button>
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
        </div>

        {/* Modular Piece Grid */}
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

        {/* Footer */}
        <div className="px-5 py-2.5 bg-[#0b1017] border-t border-[#293444] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94a3b8]">
          <span>
            Clique em uma peça para selecioná-la imediatamente na barra de construção.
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
