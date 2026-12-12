import React, { useEffect, useState } from 'react';
import { ArchitecturalOperationRecorder } from '../../game/learning/architecturalRecorder';
import {
  ArchitecturalCategoryTag,
  ArchitecturalKnowledgeStore,
  BuildOperationEvent,
  LearnedNeighborhoodPattern,
  UrbanisticKnowledgeStore,
} from '../../game/learning/freeBuildTypes';

export type KnowledgeModalTab = 'architectural' | 'urbanistic' | 'register' | 'operations';

interface CreativeKnowledgeModalProps {
  open: boolean;
  initialTab?: KnowledgeModalTab;
  architectural: ArchitecturalKnowledgeStore;
  urbanistic: UrbanisticKnowledgeStore;
  operations: readonly BuildOperationEvent[];
  selectedCount: number;
  placedCount: number;
  onClose: () => void;
  onSelectBlueprintForPlacement: (blueprintId: string) => void;
  onDeleteBlueprint: (blueprintId: string) => void;
  onRegisterBlueprint: (input: {
    name: string;
    category: ArchitecturalCategoryTag;
    functionLabel: string;
    notes: string;
  }) => boolean;
  onRegisterNeighborhoodPattern: (input: {
    name: string;
    districtRole: LearnedNeighborhoodPattern['districtRole'];
    notes: string;
  }) => boolean;
  onDeleteNeighborhoodPattern: (id: string) => void;
}

const ARCH_CATEGORIES: { id: ArchitecturalCategoryTag; label: string }[] = [
  { id: 'residencia', label: 'Residência' },
  { id: 'oficina', label: 'Oficina' },
  { id: 'comercio', label: 'Comércio' },
  { id: 'taverna', label: 'Taverna / Estalagem' },
  { id: 'templo', label: 'Templo / Santuário' },
  { id: 'civico', label: 'Edifício Cívico' },
  { id: 'fortificacao', label: 'Fortificação / Torre' },
  { id: 'ponte_infra', label: 'Ponte / Infraestrutura' },
  { id: 'outro', label: 'Outro' },
];

const DISTRICT_ROLES: { id: LearnedNeighborhoodPattern['districtRole']; label: string }[] = [
  { id: 'nucleo_residencial', label: 'Núcleo Residencial' },
  { id: 'eixo_comercial', label: 'Eixo Comercial' },
  { id: 'bairro_artesanal', label: 'Bairro Artesanal' },
  { id: 'largo_civico', label: 'Largo Cívico' },
  { id: 'posto_fronteira', label: 'Posto de Fronteira' },
  { id: 'misto', label: 'Tecido Misto' },
];

export const CreativeKnowledgeModal: React.FC<CreativeKnowledgeModalProps> = ({
  open,
  initialTab = 'architectural',
  architectural,
  urbanistic,
  operations,
  selectedCount,
  placedCount,
  onClose,
  onSelectBlueprintForPlacement,
  onDeleteBlueprint,
  onRegisterBlueprint,
  onRegisterNeighborhoodPattern,
  onDeleteNeighborhoodPattern,
}) => {
  const [tab, setTab] = useState<KnowledgeModalTab>(initialTab);
  const [bpName, setBpName] = useState('');
  const [bpCategory, setBpCategory] = useState<ArchitecturalCategoryTag>('residencia');
  const [bpFunction, setBpFunction] = useState('');
  const [bpNotes, setBpNotes] = useState('');

  const [neighName, setNeighName] = useState('');
  const [neighRole, setNeighRole] = useState<LearnedNeighborhoodPattern['districtRole']>(
    'nucleo_residencial',
  );
  const [neighNotes, setNeighNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [opFilter, setOpFilter] = useState<'all' | 'player' | 'system_analyzer'>('all');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFeedback(null);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const summary = ArchitecturalOperationRecorder.reconstructTimelineSummary(operations);
  const filteredOps = operations
    .filter((o) => (opFilter === 'all' ? true : o.actor === opFilter))
    .slice(-120)
    .reverse();

  const topConnections = Object.entries(architectural.connectionFrequencies)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);

  const handleSubmitBlueprint = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onRegisterBlueprint({
      name: bpName.trim() || `Obra ${architectural.blueprints.length + 1}`,
      category: bpCategory,
      functionLabel: bpFunction.trim() || 'Uso geral',
      notes: bpNotes.trim(),
    });
    if (ok) {
      setBpName('');
      setBpFunction('');
      setBpNotes('');
      setFeedback('Blueprint arquitetônico registrado com sucesso.');
      setTab('architectural');
    } else {
      setFeedback('Selecione ou construa peças no mundo antes de registrar a obra.');
    }
  };

  const handleSubmitNeighborhood = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onRegisterNeighborhoodPattern({
      name: neighName.trim() || `Bairro ${urbanistic.neighborhoodPatterns.length + 1}`,
      districtRole: neighRole,
      notes: neighNotes.trim(),
    });
    if (ok) {
      setNeighName('');
      setNeighNotes('');
      setFeedback('Padrão urbanístico de bairro registrado com sucesso.');
    } else {
      setFeedback('Construa edificações, ruas ou praças antes de registrar um bairro.');
    }
  };

  return (
    <div
      data-testid="creative-knowledge-modal"
      role="dialog"
      aria-label="Sistema de Aprendizado Arquitetônico e Urbanístico"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#060a10]/82 pointer-events-auto"
    >
      <div className="w-full max-w-5xl bg-[#0e141d] border-2 border-[#c79248]/85 shadow-[0_24px_64px_rgba(0,0,0,0.82)] text-[#f4efe6] flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-[#121a26] border-b border-[#3a4759]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#d4a054] font-semibold">
              Base de Conhecimento das Civilizações
            </p>
            <h2
              className="text-lg sm:text-xl font-bold tracking-wide text-[#f8f3ea]"
              style={{ fontFamily: 'Georgia, serif' }}
            >
              Aprendizado Arquitetônico &amp; Urbanístico
            </h2>
          </div>

          <button
            type="button"
            data-testid="knowledge-close-button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#221a12] hover:bg-[#312418] border border-[#e0b266]/80 text-[#f4d799] cursor-pointer"
          >
            [K / Esc] Fechar
          </button>
        </div>

        {/* Domain Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 px-5 py-2 bg-[#0c1118] border-b border-[#293444]">
          <button
            type="button"
            data-testid="knowledge-tab-architectural"
            onClick={() => setTab('architectural')}
            className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
              tab === 'architectural'
                ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
            }`}
          >
            Arquitetura ({architectural.blueprints.length}{' '}
            {architectural.blueprints.length === 1 ? 'obra' : 'obras'})
          </button>
          <button
            type="button"
            data-testid="knowledge-tab-urbanistic"
            onClick={() => setTab('urbanistic')}
            className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
              tab === 'urbanistic'
                ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
            }`}
          >
            Urbanismo &amp; Bairros ({urbanistic.neighborhoodPatterns.length}{' '}
            {urbanistic.neighborhoodPatterns.length === 1 ? 'padrão' : 'padrões'})
          </button>
          <button
            type="button"
            data-testid="knowledge-tab-register"
            onClick={() => setTab('register')}
            className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
              tab === 'register'
                ? 'bg-[#122638] border-[#38bdf8] text-[#7dd3fc]'
                : 'bg-[#111c28] border-[#2e4b66] text-[#7dd3fc]/85 hover:text-[#bae6fd]'
            }`}
          >
            Registrar Obra
          </button>
          <button
            type="button"
            data-testid="knowledge-tab-operations"
            onClick={() => setTab('operations')}
            className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
              tab === 'operations'
                ? 'bg-[#251d14] border-[#e0b266] text-[#f4d799]'
                : 'bg-[#141c27] border-[#334155] text-[#94a3b8] hover:text-[#e2e8f0]'
            }`}
          >
            Operações ({operations.length})
          </button>
        </div>

        {feedback && (
          <div className="px-5 py-2 bg-[#112432] border-b border-[#38bdf8]/50 text-xs text-[#bae6fd]">
            {feedback}
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {tab === 'architectural' && (
            <>
              <section>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054] mb-2">
                  Blueprints Arquitetônicos Aprendidos ({architectural.blueprints.length})
                </h3>
                {architectural.blueprints.length === 0 ? (
                  <div className="p-4 border border-[#293444] bg-[#0b1017] text-xs text-[#94a3b8]">
                    Nenhuma obra confirmada ainda. Use a aba <strong className="text-[#7dd3fc]">Registrar Obra</strong> para salvar uma construção modular como blueprint reutilizável.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {architectural.blueprints.map((bp) => (
                      <div
                        key={bp.id}
                        data-testid={`knowledge-bp-${bp.id}`}
                        className="p-3.5 bg-[#121a25] border border-[#3a4759] flex flex-col justify-between gap-2"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-[#0b1017] border border-[#c79248]/60 text-[#f4d799]">
                              {ARCH_CATEGORIES.find((c) => c.id === bp.category)?.label ?? bp.category}
                            </span>
                            <span className="text-[10px] font-mono text-[#94a3b8]">
                              {bp.structural.pieceCount} peças · {bp.structural.floorCount} pav.
                            </span>
                          </div>
                          <h4 className="mt-1.5 text-sm font-bold text-[#f8f3ea]">{bp.name}</h4>
                          <p className="text-[11px] text-[#94a3b8]">
                            Função: {bp.functionLabel} · {bp.structural.footprintWidth.toFixed(1)}×
                            {bp.structural.footprintDepth.toFixed(1)}m · alt {bp.structural.totalHeight.toFixed(1)}m
                          </p>
                          <p className="mt-1 text-[10px] text-[#cbd5e1]">
                            Cômodos: {bp.structural.enclosedRoomCount} · Acessos: {bp.structural.entranceCount} · Cobertura:{' '}
                            {bp.structural.hasRoofCoverage ? 'Sim' : 'Não'}
                            {bp.urbanContext.nearestStreetName
                              ? ` · Recuo: ${bp.urbanContext.streetSetbackMeters ?? '—'}m (${bp.urbanContext.nearestStreetName})`
                              : ''}
                          </p>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-[#263140]">
                          <button
                            type="button"
                            data-testid={`knowledge-instantiate-${bp.id}`}
                            onClick={() => {
                              onSelectBlueprintForPlacement(bp.id);
                              onClose();
                            }}
                            className="px-2.5 py-1 bg-[#122638] hover:bg-[#1a354d] border border-[#38bdf8]/80 text-[10px] font-bold uppercase tracking-wider text-[#7dd3fc] cursor-pointer"
                          >
                            Instanciar no Mundo
                          </button>
                          <button
                            type="button"
                            data-testid={`knowledge-delete-bp-${bp.id}`}
                            onClick={() => onDeleteBlueprint(bp.id)}
                            className="px-2 py-1 bg-[#251819] hover:bg-[#352022] border border-[#ef4444]/65 text-[10px] font-semibold uppercase text-[#fca5a5] cursor-pointer"
                          >
                            Excluir
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="p-3 bg-[#0b1017] border border-[#293444]">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#d4a054] mb-2">
                    Padrões Construtivos Extraídos ({architectural.patterns.length})
                  </h4>
                  {architectural.patterns.length === 0 ? (
                    <p className="text-[11px] text-[#64748b]">Nenhum padrão extraído.</p>
                  ) : (
                    <ul className="space-y-1.5 text-[11px]">
                      {architectural.patterns.map((pt) => (
                        <li key={pt.id} className="flex items-center justify-between border-b border-[#1d2736] pb-1">
                          <span className="text-[#e2e8f0]">{pt.label}</span>
                          <span className="font-mono text-[10px] text-[#7dd3fc]">
                            ×{pt.observedCount} · {pt.typicalFloorCount} pav.
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="p-3 bg-[#0b1017] border border-[#293444]">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#d4a054] mb-2">
                    Conexões Modulares Frequentes
                  </h4>
                  {topConnections.length === 0 ? (
                    <p className="text-[11px] text-[#64748b]">Sem conexões registradas.</p>
                  ) : (
                    <ul className="space-y-1 text-[11px]">
                      {topConnections.map(([pair, count]) => (
                        <li key={pair} className="flex items-center justify-between text-[#cbd5e1]">
                          <span className="font-mono text-[10px]">{pair}</span>
                          <span className="text-[#6ee7b7] font-mono text-[10px]">{count}×</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}

          {tab === 'urbanistic' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="p-2.5 bg-[#0b1017] border border-[#293444]">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Ruas &amp; Vias</div>
                  <div className="text-lg font-bold text-[#f4d799]">{urbanistic.streets.length}</div>
                </div>
                <div className="p-2.5 bg-[#0b1017] border border-[#293444]">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Praças &amp; Largos</div>
                  <div className="text-lg font-bold text-[#f4d799]">{urbanistic.plazas.length}</div>
                </div>
                <div className="p-2.5 bg-[#0b1017] border border-[#293444]">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Lotes / Ocupações</div>
                  <div className="text-lg font-bold text-[#7dd3fc]">{urbanistic.lots.length}</div>
                </div>
                <div className="p-2.5 bg-[#0b1017] border border-[#293444]">
                  <div className="text-[10px] uppercase text-[#94a3b8]">Vielas / Passagens</div>
                  <div className="text-lg font-bold text-[#6ee7b7]">{urbanistic.alleyCorridorCount}</div>
                </div>
              </div>

              {/* Register Neighborhood Pattern Form */}
              <form
                onSubmit={handleSubmitNeighborhood}
                className="p-3.5 bg-[#111924] border border-[#3a4759] space-y-2.5"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7dd3fc]">
                  Registrar Padrão de Bairro / Setor Urbano
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    data-testid="neighborhood-name-input"
                    value={neighName}
                    onChange={(e) => setNeighName(e.target.value)}
                    placeholder="Nome do bairro ou setor..."
                    className="px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                  />
                  <select
                    aria-label="Papel urbano do bairro"
                    value={neighRole}
                    onChange={(e) =>
                      setNeighRole(e.target.value as LearnedNeighborhoodPattern['districtRole'])
                    }
                    className="px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                  >
                    {DISTRICT_ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    data-testid="neighborhood-submit-btn"
                    className="px-3 py-1.5 bg-[#122638] hover:bg-[#1a354d] border border-[#38bdf8] text-xs font-bold uppercase tracking-wider text-[#7dd3fc] cursor-pointer"
                  >
                    Salvar Padrão Urbano
                  </button>
                </div>
                <input
                  type="text"
                  value={neighNotes}
                  onChange={(e) => setNeighNotes(e.target.value)}
                  placeholder="Observações sobre recuos, eixo viário ou implantação..."
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#cbd5e1]"
                />
              </form>

              {/* Learned Neighborhood Patterns */}
              <section>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4a054] mb-2">
                  Padrões Urbanísticos Confirmados ({urbanistic.neighborhoodPatterns.length})
                </h3>
                {urbanistic.neighborhoodPatterns.length === 0 ? (
                  <p className="text-xs text-[#94a3b8]">
                    Nenhum padrão de bairro registrado ainda.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {urbanistic.neighborhoodPatterns.map((np) => (
                      <div
                        key={np.id}
                        className="p-3 bg-[#121a25] border border-[#3a4759] space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-[#f4efe6]">{np.name}</span>
                          <button
                            type="button"
                            onClick={() => onDeleteNeighborhoodPattern(np.id)}
                            className="text-[10px] text-[#fca5a5] hover:underline cursor-pointer"
                          >
                            Excluir
                          </button>
                        </div>
                        <p className="text-[11px] text-[#cbd5e1]">
                          {DISTRICT_ROLES.find((r) => r.id === np.districtRole)?.label ?? np.districtRole} ·{' '}
                          {np.buildingCount} edificações · área média {np.meanLotAreaSqM}m²
                        </p>
                        <p className="text-[10px] text-[#94a3b8]">
                          Espaçamento médio: {np.meanBuildingSpacing ?? '—'}m · Recuo médio:{' '}
                          {np.meanStreetSetback ?? '—'}m · Declividade: {np.meanTerrainSlopeDeg}°
                        </p>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {np.compatibleCivilizationArchetypes.map((arch) => (
                            <span
                              key={arch}
                              className="px-1.5 py-0.5 text-[10px] bg-[#0b1017] border border-[#334155] text-[#6ee7b7]"
                            >
                              {arch}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'register' && (
            <form
              onSubmit={handleSubmitBlueprint}
              className="max-w-xl mx-auto p-4 bg-[#111924] border border-[#c79248]/75 space-y-3"
            >
              <div className="border-b border-[#293444] pb-2">
                <h3 className="text-sm font-bold text-[#f4d799]">
                  Registrar Construção como Blueprint Aprendido
                </h3>
                <p className="text-[11px] text-[#94a3b8] mt-0.5">
                  {selectedCount > 0
                    ? `${selectedCount} peça(s) selecionada(s) serão extraídas em coordenadas locais relativas.`
                    : `Nenhuma peça isolada selecionada — serão analisadas as ${placedCount} peça(s) construídas na cena.`}
                </p>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#cbd5e1] mb-1">
                  Nome da Obra
                </label>
                <input
                  type="text"
                  data-testid="register-bp-name"
                  value={bpName}
                  onChange={(e) => setBpName(e.target.value)}
                  placeholder="Ex.: Casa do Ferreiro, Sobrado da Esquina..."
                  required
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#cbd5e1] mb-1">
                    Categoria Arquitetônica
                  </label>
                  <select
                    data-testid="register-bp-category"
                    value={bpCategory}
                    onChange={(e) => setBpCategory(e.target.value as ArchitecturalCategoryTag)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                  >
                    {ARCH_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#cbd5e1] mb-1">
                    Função Urbana
                  </label>
                  <input
                    type="text"
                    data-testid="register-bp-function"
                    value={bpFunction}
                    onChange={(e) => setBpFunction(e.target.value)}
                    placeholder="Ex.: Moradia e oficina térrea"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#cbd5e1] mb-1">
                  Notas Arquitetônicas
                </label>
                <textarea
                  rows={2}
                  value={bpNotes}
                  onChange={(e) => setBpNotes(e.target.value)}
                  placeholder="Observações de fachada, beiral, acesso ou implantação..."
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0b1017] border border-[#3a4759] text-[#f4efe6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTab('architectural')}
                  className="px-3 py-1.5 text-xs bg-[#1a2230] border border-[#475569] text-[#cbd5e1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="register-bp-submit"
                  className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider bg-[#d4a054] hover:bg-[#e4b468] border border-[#f3d49b] text-[#141920] cursor-pointer"
                >
                  Confirmar Registro
                </button>
              </div>
            </form>
          )}

          {tab === 'operations' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#0b1017] border border-[#293444] text-[11px]">
                <div className="flex flex-wrap gap-3 text-[#cbd5e1]">
                  <span>Colocadas: <strong className="text-[#f4d799]">{summary.totalPlaced}</strong></span>
                  <span>Removidas: <strong className="text-[#fca5a5]">{summary.totalRemoved}</strong></span>
                  <span>Cômodos: <strong className="text-[#6ee7b7]">{summary.roomsDetected}</strong></span>
                  <span>Ruas: <strong className="text-[#7dd3fc]">{summary.streetsPaved}</strong></span>
                  <span>Praças: <strong className="text-[#7dd3fc]">{summary.plazasPaved}</strong></span>
                  <span>Instâncias: <strong className="text-[#f4d799]">{summary.blueprintsInstantiated}</strong></span>
                </div>
                <select
                  aria-label="Filtrar ator das operações"
                  value={opFilter}
                  onChange={(e) => setOpFilter(e.target.value as typeof opFilter)}
                  className="px-2 py-0.5 bg-[#141c27] border border-[#334155] text-[10px] text-[#e2e8f0]"
                >
                  <option value="all">Todas as operações</option>
                  <option value="player">Ações do jogador</option>
                  <option value="system_analyzer">Eventos semânticos</option>
                </select>
              </div>

              <div className="border border-[#293444] bg-[#0b1017] max-h-72 overflow-y-auto divide-y divide-[#1a2230]">
                {filteredOps.length === 0 ? (
                  <p className="p-4 text-xs text-[#64748b]">Nenhuma operação registrada ainda.</p>
                ) : (
                  filteredOps.map((ev) => (
                    <div key={ev.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[10px] text-[#64748b] shrink-0">#{ev.seq}</span>
                        <span
                          className={`px-1.5 py-0.2 text-[9px] font-bold uppercase border shrink-0 ${
                            ev.actor === 'system_analyzer'
                              ? 'bg-[#122638] border-[#38bdf8]/60 text-[#7dd3fc]'
                              : 'bg-[#211b13] border-[#c79248]/60 text-[#f4d799]'
                          }`}
                        >
                          {ev.type}
                        </span>
                        <span className="text-[#e2e8f0] truncate">{ev.summary}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
