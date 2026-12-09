import React from 'react';
import { AtmosphereQualityPreset } from '../../game/world/worldAtmosphere';
import { WorldExplorerHudSnapshot } from '../../game/world/worldEngine';

interface WorldDiagnosticsPanelProps {
  snapshot: WorldExplorerHudSnapshot;
  onSelectQuality: (selection: AtmosphereQualityPreset | 'auto') => void;
  onClose: () => void;
}

const PRESET_OPTIONS: { id: AtmosphereQualityPreset; label: string }[] = [
  { id: 'low', label: 'Baixo' },
  { id: 'balanced', label: 'Equilibrado' },
  { id: 'high', label: 'Alto' },
  { id: 'ultra', label: 'Ultra' },
  { id: 'recovery', label: 'Rec. Visual' },
];

export const WorldDiagnosticsPanel: React.FC<WorldDiagnosticsPanelProps> = ({
  snapshot,
  onSelectQuality,
  onClose,
}) => {
  const { perf, chunkStats, quadStats, vegetationStats, faunaStats } = snapshot;
  const t = perf.timings;

  return (
    <aside
      data-testid="world-diagnostics-panel"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed top-14 right-3 z-20 w-[354px] max-w-[92vw] p-3 bg-[#090f17]/94 border border-[#3a4a5e] shadow-[0_14px_34px_rgba(0,0,0,0.72)] text-[11px] text-[#e2e8f0] pointer-events-auto select-none"
    >
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#223042]">
        <div className="font-bold tracking-wide text-[#f4d799]">
          Diagnóstico &amp; Qualidade <span className="text-[#64748b] font-normal">[F3]</span>
        </div>
        <button
          type="button"
          data-testid="diagnostics-close-btn"
          onClick={onClose}
          className="px-1.5 py-0.5 bg-[#16202e] hover:bg-[#223247] border border-[#3a4a5e] text-[10px] font-bold text-[#cbd5e1] cursor-pointer"
        >
          Fechar
        </button>
      </div>

      {/* Quality Preset & Auto Control */}
      <div className="mb-2.5 pb-2 border-b border-[#1c2838]">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
            Perfil Gráfico
          </span>
          <button
            type="button"
            data-testid="quality-auto-toggle"
            onClick={() =>
              onSelectQuality(
                snapshot.autoQualityEnabled ? snapshot.atmospherePreset : 'auto',
              )
            }
            className={`px-2 py-0.5 border text-[10px] font-bold cursor-pointer ${
              snapshot.autoQualityEnabled
                ? 'bg-[#0e3a52] border-[#38bdf8] text-[#e0f2fe]'
                : 'bg-[#151e2a] border-[#3a4a5e] text-[#94a3b8]'
            }`}
          >
            Auto: {snapshot.autoQualityEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {PRESET_OPTIONS.map((opt) => {
            const active = snapshot.atmospherePreset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`quality-preset-${opt.id}`}
                onClick={() => onSelectQuality(opt.id)}
                className={`px-0.5 py-1 border text-[10px] font-semibold text-center whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#2a2112] border-[#d4a054] text-[#fde68a]'
                    : 'bg-[#121a24] hover:bg-[#1a2636] border-[#334155] text-[#cbd5e1]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Core Render & Memory Telemetry */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums mb-2.5 pb-2 border-b border-[#1c2838]">
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">FPS / Frame:</span>
          <strong className="text-[#86efac]">
            {snapshot.fps} / {t.frameMs.toFixed(1)}ms
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Draw Calls:</span>
          <strong className="text-[#f8fafc]">{perf.drawCalls}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Triângulos:</span>
          <strong className="text-[#f8fafc]">{perf.triangles.toLocaleString('en-US')}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Heap JS:</span>
          <strong className="text-[#e2e8f0]">
            {perf.jsHeapMb !== null ? `${perf.jsHeapMb} MB` : 'N/A'}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Geometrias:</span>
          <strong className="text-[#cbd5e1]">{perf.geometries}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Texturas:</span>
          <strong className="text-[#cbd5e1]">{perf.textures}</strong>
        </div>
      </div>

      {/* World Streaming Counts */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums mb-2.5 pb-2 border-b border-[#1c2838]">
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Chunks Carreg.:</span>
          <strong className="text-[#7dd3fc]">{chunkStats.loadedChunks}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Chunks Render.:</span>
          <strong className="text-[#7dd3fc]">{perf.renderedVoxelChunks}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Seções Carreg.:</span>
          <strong className="text-[#7dd3fc]">{chunkStats.loadedSections}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Seções Render.:</span>
          <strong className="text-[#7dd3fc]">{perf.renderedVoxelSections}</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">LOD Tiles:</span>
          <strong className="text-[#e2e8f0]">
            {quadStats.renderedTerrainMeshes}/{quadStats.activeLeafNodes}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Vegetação / Fauna:</span>
          <strong className="text-[#fcd34d]">
            {vegetationStats.activeTrees + vegetationStats.activeUnderstory}/{faunaStats.totalActors}
          </strong>
        </div>
      </div>

      {/* Culling & Greedy Meshing Telemetry */}
      {perf.occlusion && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums mb-2.5 pb-2 border-b border-[#1c2838] text-[10.5px]">
          <div className="flex justify-between">
            <span className="text-[#94a3b8]">Frustum Cull:</span>
            <strong className="text-[#38bdf8]">
              {perf.occlusion.terrainSectionsFrustumCulled +
                perf.occlusion.quadNodesFrustumCulled +
                perf.occlusion.vegSlotsFrustumCulled +
                perf.occlusion.buildingsFrustumCulled +
                perf.occlusion.settlementsFrustumCulled +
                perf.occlusion.faunaFrustumCulled +
                perf.occlusion.waterSectorsFrustumCulled}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94a3b8]">Oclusão HZB:</span>
            <strong className="text-[#a78bfa]">
              {perf.occlusion.terrainSectionsOcclusionCulled +
                perf.occlusion.quadNodesOcclusionCulled +
                perf.occlusion.vegSlotsOcclusionCulled +
                perf.occlusion.buildingsOcclusionCulled +
                perf.occlusion.settlementsOcclusionCulled +
                perf.occlusion.faunaOcclusionCulled +
                perf.occlusion.waterSectorsOcclusionCulled}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94a3b8]">Greedy Tri. Poup.:</span>
            <strong className="text-[#34d399]">
              {perf.occlusion.greedyTrianglesSaved.toLocaleString('en-US')}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94a3b8]">Peças Render.:</span>
            <strong className="text-[#e2e8f0]">{perf.renderedBuildings ?? 0}</strong>
          </div>
        </div>
      )}

      {/* Per-Subsystem Timings */}
      <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] mb-1">
        Tempos por Sistema (CPU ms / GPU)
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums text-[10.5px]">
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Geração Chunk:</span>
          <span>{t.chunkGenMs.toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Build Malha:</span>
          <span>{t.meshBuildMs.toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Terreno &amp; LOD:</span>
          <span>{t.terrainMs.toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Vegetação:</span>
          <span>{t.vegetationMs.toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Fauna IA/Rig:</span>
          <span>{t.faunaMs.toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Culling / HZB:</span>
          <span>{(t.cullingCpuMs ?? 0).toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Água / Atmos.:</span>
          <span>{(t.waterMs + t.atmosphereMs).toFixed(2)}ms</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">CPU Frame:</span>
          <strong className="text-[#e2e8f0]">{t.cpuUpdateMs.toFixed(2)}ms</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">Render GL:</span>
          <strong className="text-[#e2e8f0]">{t.renderMs.toFixed(2)}ms</strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#94a3b8]">GPU Frame:</span>
          <strong className="text-[#e2e8f0]">
            {t.gpuMs !== null && t.gpuMs !== undefined ? `${t.gpuMs.toFixed(2)}ms` : 'N/A'}
          </strong>
        </div>
      </div>
    </aside>
  );
};
