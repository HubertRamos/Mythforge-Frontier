import React, { useEffect, useState } from 'react';
import { WorldCameraScalePreset } from '../../game/camera/freeWorldCamera';
import { LandformType } from '../../game/world/worldConfig';
import { WorldExplorerHudSnapshot } from '../../game/world/worldEngine';

interface WorldExplorerHUDProps {
  snapshot: WorldExplorerHudSnapshot;
  onFlyToScale: (preset: WorldCameraScalePreset) => void;
  onFocusContinent: (index: number) => void;
  onRegenerateSeed: (seed: string) => void;
  onToggleExploreMode: () => void;
  onEnterArena: () => void;
  onReturnTitle: () => void;
}

const LANDFORM_LABELS: Record<LandformType, string> = {
  ocean_trench: 'Fossa Oceânica',
  abyssal_plain: 'Planície Abissal',
  mid_ocean_ridge: 'Dorsal Submarina',
  hydrothermal_field: 'Região Hidrotermal',
  seamount: 'Vulcão Submarino',
  continental_shelf: 'Plataforma Continental',
  submarine_canyon: 'Cânion Submarino',
  coastline: 'Costa Litorânea',
  plains: 'Planície Extensa',
  valley: 'Vale Continental',
  depression: 'Depressão Tectônica',
  plateau: 'Planalto Elevado',
  mountain_range: 'Cordilheira',
  isolated_peak: 'Montanha Isolada',
  volcanic_region: 'Região Vulcânica',
};

const SCALE_PRESETS: { id: WorldCameraScalePreset; label: string }[] = [
  { id: 'global', label: 'Global (5 Continentes)' },
  { id: 'continental', label: 'Continental' },
  { id: 'regional', label: 'Cordilheiras' },
  { id: 'local', label: 'Local (Voxels 16×16)' },
  { id: 'submarine', label: 'Submarino (Fossa)' },
];

export const WorldExplorerHUD: React.FC<WorldExplorerHUDProps> = ({
  snapshot,
  onFlyToScale,
  onFocusContinent,
  onRegenerateSeed,
  onToggleExploreMode,
  onEnterArena,
  onReturnTitle,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [seedInput, setSeedInput] = useState(snapshot.seed);

  useEffect(() => {
    setSeedInput(snapshot.seed);
  }, [snapshot.seed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyH' && !e.repeat) {
        setCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
    ? `${snapshot.activeContinentName} · ${LANDFORM_LABELS[snapshot.activeLandform]}`
    : `Oceano Aberto · ${LANDFORM_LABELS[snapshot.activeLandform]}`;

  return (
    <div
      data-testid="world-explorer-hud"
      className="fixed inset-0 z-10 pointer-events-none select-none"
    >
      {/* Top-Left Minimal Geographic Telemetry Badge */}
      <div className="fixed top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-auto">
        <div
          data-testid="world-region-badge"
          className="px-3 py-1.5 bg-[#0b1119]/92 border border-[#3a4a5e] text-xs font-semibold text-[#f1f5f9] shadow-lg"
        >
          <span className="text-[#d4a054] font-bold">{regionLabel}</span>
          <span className="mx-2 text-[#475569]">|</span>
          {snapshot.exploreMode === 'character' && snapshot.playerX !== null ? (
            <span className="tabular-nums text-[#cbd5e1]">
              Personagem Y {snapshot.playerY}m · Solo {snapshot.terrainElevationBelow}m
              <span className="hidden md:inline text-[#7dd3fc] ml-2">
                ({snapshot.playerX}, {snapshot.playerZ}) · {snapshot.playerAnimState ?? 'idle'}
              </span>
            </span>
          ) : (
            <>
              <span className="tabular-nums text-[#cbd5e1]">
                Alt {snapshot.cameraY}m · Solo {snapshot.terrainElevationBelow}m
              </span>
              <span className="hidden md:inline text-[#64748b] ml-2 tabular-nums">
                ({snapshot.cameraX}, {snapshot.cameraZ})
              </span>
            </>
          )}
          {snapshot.isUnderwater && (
            <span className="ml-2 px-1.5 py-0.5 bg-[#0e7490]/80 text-[#cffafe] text-[10px] font-bold uppercase tracking-wider">
              Submerso
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="world-mode-toggle"
          onClick={onToggleExploreMode}
          className={`px-3 py-1.5 border text-xs font-bold cursor-pointer ${
            snapshot.exploreMode === 'character'
              ? 'bg-[#0e3a52]/95 hover:bg-[#134e6f] border-[#38bdf8] text-[#e0f2fe]'
              : 'bg-[#2a2112]/95 hover:bg-[#3d2f18] border-[#d4a054] text-[#fde68a]'
          }`}
        >
          {snapshot.exploreMode === 'character' ? 'Visão Aérea [V]' : 'Explorar Personagem [V]'}
        </button>

        <button
          type="button"
          data-testid="world-to-arena-btn"
          onClick={onEnterArena}
          className="px-2.5 py-1.5 bg-[#151e2a]/92 hover:bg-[#1e2b3c] border border-[#c79248]/75 text-xs font-bold text-[#f4d799] cursor-pointer"
        >
          Arena de Testes
        </button>

        <button
          type="button"
          onClick={onReturnTitle}
          className="px-2.5 py-1.5 bg-[#111822]/92 hover:bg-[#1a2433] border border-[#3a4a5e] text-xs font-semibold text-[#cbd5e1] cursor-pointer"
        >
          Menu
        </button>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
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
                FPS: <strong className="text-[#86efac]">{snapshot.fps}</strong>
              </span>
            </div>
          </div>

          <div className="text-[10px] text-[#94a3b8] tracking-wide">
            {snapshot.exploreMode === 'character'
              ? 'WASD Mover · Shift Correr · Espaço Pular · Mouse/Clique Girar Câmera (360°) · Scroll Zoom · V Modo Aéreo · ESC Liberar Cursor'
              : 'WASD Mover · Arrastar Mouse Olhar (360° / Inclinação) · Scroll Zoom Progressivo · Space/E Subir · C/Q Descer · Shift Acelerar · V Explorar Personagem'}
          </div>
        </div>
      </div>
    </div>
  );
};
