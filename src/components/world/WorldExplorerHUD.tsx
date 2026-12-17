import React, { useEffect, useState } from 'react';
import { WorldCameraScalePreset } from '../../game/camera/freeWorldCamera';
import { AtmosphereQualityPreset } from '../../game/world/worldAtmosphere';
import { LANDFORM_LABELS } from '../../game/world/worldConfig';
import {
  FaunaBehaviorState,
  FaunaSpeciesId,
} from '../../game/fauna/faunaCatalog';
import {
  FaunaInspectorEntry,
  WorldExplorerHudSnapshot,
} from '../../game/world/worldEngine';
import { FaunaDevPanel } from './FaunaDevPanel';
import { WorldDiagnosticsPanel } from './WorldDiagnosticsPanel';

interface WorldExplorerHUDProps {
  snapshot: WorldExplorerHudSnapshot;
  onFlyToScale: (preset: WorldCameraScalePreset) => void;
  onFocusContinent: (index: number) => void;
  onTeleportToCivilization: (destinationId: string) => void;
  onRegenerateSeed: (seed: string) => void;
  onToggleExploreMode: () => void;
  onToggleMap: () => void;
  onToggleRecoveryMode: () => void;
  onToggleDiagnostics: () => void;
  onToggleFaunaDev: () => void;
  getFaunaInspectorList: () => FaunaInspectorEntry[];
  onSpawnDevFauna: (speciesId: FaunaSpeciesId) => void;
  onSpawnDevScenario: (
    scenario: 'wolf_vs_deer' | 'eagle_vs_hare' | 'bear_river' | 'deer_herd' | 'boar_pack',
  ) => void;
  onClearDevFauna: () => void;
  onToggleFaunaAiPaused: (paused: boolean) => void;
  onToggleFaunaDebugOverlay: (enabled: boolean) => void;
  onSetDevFaunaOverride: (actorId: string, state: FaunaBehaviorState | null) => void;
  onSetWorldTimeOfDay: (timeOfDay: number) => void;
  onSelectQuality: (selection: AtmosphereQualityPreset | 'auto') => void;
  onEnterArena: () => void;
  onReturnTitle: () => void;
}

const SCALE_PRESETS: { id: WorldCameraScalePreset; label: string }[] = [
  { id: 'global', label: 'Global (5 Continentes)' },
  { id: 'continental', label: 'Continental' },
  { id: 'regional', label: 'Cordilheiras' },
  { id: 'local', label: 'Local (Voxels 16×16)' },
  { id: 'submarine', label: 'Submarino (Fossa)' },
  { id: 'river', label: 'Rio' },
  { id: 'lake', label: 'Lago' },
  { id: 'waterfall', label: 'Cachoeira' },
  { id: 'coast', label: 'Costa' },
];

export const WorldExplorerHUD: React.FC<WorldExplorerHUDProps> = ({
  snapshot,
  onFlyToScale,
  onFocusContinent,
  onTeleportToCivilization,
  onRegenerateSeed,
  onToggleExploreMode,
  onToggleMap,
  onToggleRecoveryMode,
  onToggleDiagnostics,
  onToggleFaunaDev,
  getFaunaInspectorList,
  onSpawnDevFauna,
  onSpawnDevScenario,
  onClearDevFauna,
  onToggleFaunaAiPaused,
  onToggleFaunaDebugOverlay,
  onSetDevFaunaOverride,
  onSetWorldTimeOfDay,
  onSelectQuality,
  onEnterArena,
  onReturnTitle,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [seedInput, setSeedInput] = useState(snapshot.seed);
  const [selectedTpId, setSelectedTpId] = useState<string>('');
  const isCharacterMode = snapshot.exploreMode === 'character';

  useEffect(() => {
    setSeedInput(snapshot.seed);
  }, [snapshot.seed]);

  useEffect(() => {
    const tps = snapshot.civilizationTeleports;
    if (tps.length === 0) {
      if (selectedTpId !== '') setSelectedTpId('');
      return;
    }
    if (!tps.some((tp) => tp.id === selectedTpId)) {
      setSelectedTpId(tps[0].id);
    }
  }, [snapshot.civilizationTeleports, selectedTpId]);

  const selectedDestination =
    snapshot.civilizationTeleports.find((tp) => tp.id === selectedTpId) ??
    snapshot.civilizationTeleports[0] ??
    null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isCharacterMode) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyH' && !e.repeat) {
        setCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCharacterMode]);

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onRegenerateSeed(seedInput);
  };

  const handleRandomSeed = () => {
    const num = Math.floor(10000 + Math.random() * 89999);
    const next = `MYTHFORGE-${num}`;
    setSeedInput(next);
    onRegenerateSeed(next);
  };

  const regionLabel = snapshot.activeContinentName
    ? `${snapshot.activeContinentName} · ${snapshot.activeEcosystemLabel} · ${LANDFORM_LABELS[snapshot.activeLandform]}`
    : `Oceano Aberto · ${LANDFORM_LABELS[snapshot.activeLandform]}`;

  return (
    <div
      data-testid="world-explorer-hud"
      className="fixed inset-0 z-10 pointer-events-none select-none"
    >
      {/* Top Controls: Top-Right compact bar in Character Mode (stacks below zone badge on <640px), Top-Left in Aerial Mode */}
      <div
        className={`fixed flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-auto max-w-[calc(100vw-16px)] ${
          isCharacterMode ? 'top-11 right-2 sm:top-3 sm:right-3 justify-end' : 'top-2 left-2 sm:top-3 sm:left-3'
        }`}
      >
        {!isCharacterMode && (
          <div
            data-testid="world-region-badge"
            className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-[#0b1119]/92 border border-[#3a4a5e] text-[11px] sm:text-xs font-semibold text-[#f1f5f9] shadow-lg"
          >
            <span className="text-[#d4a054] font-bold">{regionLabel}</span>
            <span className="mx-2 text-[#475569]">|</span>
            <span className="tabular-nums text-[#cbd5e1]">
              Alt {snapshot.cameraY}m · Solo {snapshot.terrainElevationBelow}m
            </span>
            <span className="hidden md:inline text-[#64748b] ml-2 tabular-nums">
              ({snapshot.cameraX}, {snapshot.cameraZ})
            </span>
            {snapshot.isUnderwater && (
              <span className="ml-2 px-1.5 py-0.5 bg-[#0e7490]/80 text-[#cffafe] text-[10px] font-bold uppercase tracking-wider">
                Submerso
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          data-testid="world-mode-toggle"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleExploreMode}
          className={`px-2 py-1 sm:px-3 sm:py-1.5 border text-[11px] sm:text-xs font-bold cursor-pointer ${
            isCharacterMode
              ? 'bg-[#0e3a52]/95 hover:bg-[#134e6f] border-[#38bdf8] text-[#e0f2fe]'
              : 'bg-[#2a2112]/95 hover:bg-[#3d2f18] border-[#d4a054] text-[#fde68a]'
          }`}
        >
          {isCharacterMode ? 'Visão Aérea [V]' : 'Explorar Personagem [V]'}
        </button>

        <button
          type="button"
          data-testid="world-map-toggle"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleMap}
          className={`px-2 py-1 sm:px-2.5 sm:py-1.5 border text-[11px] sm:text-xs font-bold cursor-pointer ${
            snapshot.mapOpen
              ? 'bg-[#c79248] border-[#f4d799] text-[#0c1118]'
              : 'bg-[#111822]/92 hover:bg-[#1a2433] border-[#c79248]/60 text-[#f4d799]'
          }`}
        >
          Mapa [M]
        </button>

        <button
          type="button"
          data-testid="world-recovery-toggle"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleRecoveryMode}
          title={
            snapshot.recoveryFallbackReason
              ? `Fallback automático: ${snapshot.recoveryFallbackReason}`
              : 'Alternar renderização segura sem HDR/pós-processamento'
          }
          className={`px-2 py-1 sm:px-2.5 sm:py-1.5 border text-[11px] sm:text-xs font-bold cursor-pointer ${
            snapshot.recoveryMode
              ? 'bg-[#78350f]/95 hover:bg-[#92400e] border-[#f59e0b] text-[#fef3c7]'
              : 'bg-[#111822]/92 hover:bg-[#1a2433] border-[#3a4a5e] text-[#cbd5e1]'
          }`}
        >
          {snapshot.recoveryMode ? 'Recuperação Visual: ON' : 'Recuperação Visual'}
        </button>

        <button
          type="button"
          data-testid="world-diagnostics-toggle"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleDiagnostics}
          title="Alternar painel de desempenho e perfis gráficos [F3]"
          className={`px-2 py-1 sm:px-2.5 sm:py-1.5 border text-[11px] sm:text-xs font-bold cursor-pointer ${
            snapshot.diagnosticsVisible
              ? 'bg-[#0e3a52]/95 hover:bg-[#134e6f] border-[#38bdf8] text-[#e0f2fe]'
              : 'bg-[#111822]/92 hover:bg-[#1a2433] border-[#3a4a5e] text-[#cbd5e1]'
          }`}
        >
          Perf [F3]
        </button>

        <button
          type="button"
          data-testid="world-fauna-dev-toggle"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onToggleFaunaDev}
          title="Alternar painel dev do Ecossistema Vivo & Criaturas MFS [F4]"
          className={`px-2 py-1 sm:px-2.5 sm:py-1.5 border text-[11px] sm:text-xs font-bold cursor-pointer ${
            snapshot.faunaDevOpen
              ? 'bg-[#1b3b28]/95 hover:bg-[#234d34] border-[#4ade80] text-[#dcfce7]'
              : 'bg-[#111822]/92 hover:bg-[#1a2433] border-[#3a4a5e] text-[#cbd5e1]'
          }`}
        >
          Eco [F4]
        </button>

        <button
          type="button"
          data-testid="world-to-arena-btn"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onEnterArena}
          className="px-2 py-1 sm:px-2.5 sm:py-1.5 bg-[#151e2a]/92 hover:bg-[#1e2b3c] border border-[#c79248]/75 text-[11px] sm:text-xs font-bold text-[#f4d799] cursor-pointer"
        >
          Arena de Testes
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onReturnTitle}
          className="px-2 py-1 sm:px-2.5 sm:py-1.5 bg-[#111822]/92 hover:bg-[#1a2433] border border-[#3a4a5e] text-[11px] sm:text-xs font-semibold text-[#cbd5e1] cursor-pointer"
        >
          Menu
        </button>
      </div>

      {/* Collapsible Unified Bottom Control Dock (Aerial Mode only — Character Mode uses the full gameplay HUDRoot) */}
      {!isCharacterMode && (
      <div
        className="fixed bottom-4 left-1/2 w-[min(940px,95vw)] flex flex-col items-center pointer-events-auto transition-transform duration-200"
        style={{
          transform: collapsed ? 'translate(-50%, calc(100% - 30px))' : 'translate(-50%, 0)',
        }}
      >
        <button
          type="button"
          data-testid="world-hud-toggle"
          onClick={() => setCollapsed((c) => !c)}
          className="px-3.5 py-1 bg-[#0e151f]/95 hover:bg-[#172231] border border-b-0 border-[#3c4d63] text-[11px] font-bold tracking-wide text-[#cbd5e1] cursor-pointer"
        >
          {collapsed ? '▴ Mostrar Controles [H]' : '▾ Ocultar Controles [H]'}
        </button>

        <div className="w-full p-3 bg-[#0c121b]/95 border border-[#3c4d63] shadow-[0_14px_38px_rgba(0,0,0,0.65)] flex flex-col gap-2.5">
          {/* Row 1: Scale Presets + Continent Quick Jumps */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] mr-1">
                Escala:
              </span>
              {SCALE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`scale-preset-${p.id}`}
                  onClick={() => onFlyToScale(p.id)}
                  className="px-2.5 py-1 bg-[#16202e] hover:bg-[#223247] border border-[#455a73] text-[11px] font-semibold text-[#e2e8f0] cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] mr-1">
                Continentes:
              </span>
              {snapshot.continents.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-testid={`continent-btn-${c.index + 1}`}
                  title={c.name}
                  onClick={() => onFocusContinent(c.index)}
                  className="px-2 py-1 bg-[#1a222d] hover:bg-[#2a3647] border border-[#c79248]/55 text-[11px] font-bold text-[#f4d799] cursor-pointer"
                >
                  {c.index + 1}
                </button>
              ))}
            </div>
          </div>

          {/* Row 1.5: Flight Navigation TPs for Generated Civilizations & Settlements (Aerial Mode only) */}
          <div
            data-testid="civ-tp-panel"
            className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#223042]"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <label
                htmlFor="civ-tp-select"
                className="text-[10px] font-bold uppercase tracking-wider text-[#d4a054] shrink-0"
              >
                Cidade de Referência (Voo):
              </label>
              <select
                id="civ-tp-select"
                data-testid="civ-tp-select"
                value={selectedDestination?.id ?? ''}
                disabled={snapshot.civilizationTeleports.length === 0}
                onMouseDown={(e) => e.stopPropagation()}
                onChange={(e) => {
                  setSelectedTpId(e.target.value);
                  e.currentTarget.blur();
                }}
                className="max-w-[330px] px-2 py-1 bg-[#080d14] border border-[#3a4a5e] text-xs text-[#f1f5f9] focus:outline-none focus:border-[#d4a054] cursor-pointer disabled:opacity-50"
              >
                {snapshot.civilizationTeleports.length === 0 ? (
                  <option value="">Nenhuma civilização gerada</option>
                ) : (
                  snapshot.civilizationTeleports.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.societyName} — {tp.settlementName} ({tp.settlementScaleLabel})
                    </option>
                  ))
                )}
              </select>

              <button
                type="button"
                data-testid="civ-tp-go-btn"
                disabled={!selectedDestination}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  if (selectedDestination) {
                    onTeleportToCivilization(selectedDestination.id);
                  }
                  e.currentTarget.blur();
                }}
                className="px-2.5 py-1 bg-[#1e2f44] hover:bg-[#2b4360] border border-[#38bdf8]/70 text-[11px] font-bold text-[#e0f2fe] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Teleportar
              </button>
            </div>

            {selectedDestination && (
              <div
                data-testid="civ-tp-info"
                className="flex flex-wrap items-center gap-2 text-[11px] text-[#cbd5e1] truncate"
              >
                <span className="font-semibold text-[#f4d799]">
                  {selectedDestination.societyName}
                </span>
                <span className="text-[#64748b]">·</span>
                <span className="text-[#e2e8f0]">
                  {selectedDestination.settlementName} ({selectedDestination.settlementScaleLabel})
                </span>
                {selectedDestination.continentName && (
                  <span className="text-[#94a3b8]">
                    [{selectedDestination.continentName}]
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Row 2: Seed Control + Streaming/LOD Telemetry + Navigation Hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#223042]">
            <form onSubmit={handleSeedSubmit} className="flex items-center gap-1.5">
              <label
                htmlFor="world-seed-input"
                className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]"
              >
                Seed:
              </label>
              <input
                id="world-seed-input"
                data-testid="world-seed-input"
                type="text"
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                className="w-44 px-2 py-1 bg-[#080d14] border border-[#3a4a5e] text-xs font-mono text-[#f1f5f9] focus:outline-none focus:border-[#d4a054]"
              />
              <button
                type="submit"
                data-testid="world-seed-apply"
                className="px-2.5 py-1 bg-[#d4a054] hover:bg-[#e3b369] text-[11px] font-bold text-[#11161d] cursor-pointer"
              >
                Gerar
              </button>
              <button
                type="button"
                onClick={handleRandomSeed}
                className="px-2 py-1 bg-[#182230] hover:bg-[#233245] border border-[#3e5168] text-[11px] font-semibold text-[#cbd5e1] cursor-pointer"
              >
                Aleatória
              </button>
            </form>

            <div className="flex items-center gap-3 text-[11px] tabular-nums text-[#94a3b8]">
              <span>
                LOD Tiles: <strong className="text-[#e2e8f0]">{snapshot.quadStats.activeLeafNodes}</strong>
              </span>
              <span>
                Chunks 16×16: <strong className="text-[#7dd3fc]">{snapshot.chunkStats.loadedChunks}</strong>
              </span>
              <span>
                Seções 16³: <strong className="text-[#7dd3fc]">{snapshot.chunkStats.loadedSections}</strong>
              </span>
              <span>
                Fauna: <strong className="text-[#fcd34d]">{snapshot.faunaStats.totalActors}</strong>
              </span>
              <span>
                FPS: <strong className="text-[#86efac]">{snapshot.fps}</strong>
              </span>
            </div>
          </div>

          <div className="text-[10px] text-[#94a3b8] tracking-wide">
            WASD Mover · Arrastar Mouse Olhar (360° / Inclinação) · Scroll Zoom Progressivo · Space/E Subir · C/Q Descer · Shift Acelerar · V Explorar Personagem · M Mapa
          </div>
        </div>
      </div>
      )}

      {snapshot.diagnosticsVisible && (
        <WorldDiagnosticsPanel
          snapshot={snapshot}
          onSelectQuality={onSelectQuality}
          onClose={onToggleDiagnostics}
        />
      )}

      {snapshot.faunaDevOpen && (
        <FaunaDevPanel
          snapshot={snapshot}
          getInspectorList={getFaunaInspectorList}
          onSpawnSpecies={onSpawnDevFauna}
          onSpawnScenario={onSpawnDevScenario}
          onClearDevFauna={onClearDevFauna}
          onToggleAiPaused={onToggleFaunaAiPaused}
          onToggleDebugOverlay={onToggleFaunaDebugOverlay}
          onSetStateOverride={onSetDevFaunaOverride}
          onSetTimeOfDay={onSetWorldTimeOfDay}
          onClose={onToggleFaunaDev}
        />
      )}
    </div>
  );
};
