import React, { useEffect, useState } from 'react';
import {
  ALL_FAUNA_SPECIES,
  FaunaBehaviorState,
  FaunaSpeciesId,
} from '../../game/fauna/faunaCatalog';
import {
  FaunaInspectorEntry,
  WorldExplorerHudSnapshot,
} from '../../game/world/worldEngine';

interface FaunaDevPanelProps {
  snapshot: WorldExplorerHudSnapshot;
  getInspectorList: () => FaunaInspectorEntry[];
  onSpawnSpecies: (speciesId: FaunaSpeciesId) => void;
  onSpawnScenario: (
    scenario: 'wolf_vs_deer' | 'eagle_vs_hare' | 'bear_river' | 'deer_herd' | 'boar_pack',
  ) => void;
  onClearDevFauna: () => void;
  onToggleAiPaused: (paused: boolean) => void;
  onToggleDebugOverlay: (enabled: boolean) => void;
  onSetStateOverride: (actorId: string, state: FaunaBehaviorState | null) => void;
  onSetTimeOfDay: (timeOfDay: number) => void;
  onClose: () => void;
}

const CORE_SPECIES: readonly { id: FaunaSpeciesId; label: string }[] = [
  { id: 'meadow_stag', label: 'Cervo' },
  { id: 'wild_boar', label: 'Javali' },
  { id: 'meadow_hare', label: 'Lebre' },
  { id: 'timber_wolf', label: 'Lobo' },
  { id: 'brown_bear', label: 'Urso' },
  { id: 'highland_eagle', label: 'Águia' },
];

const OVERRIDE_STATES: readonly FaunaBehaviorState[] = [
  'idle',
  'wander',
  'forage',
  'drink',
  'rest',
  'alert',
  'flee',
  'hunt',
  'defend',
  'fly',
  'dive',
  'perch',
];

const NeedBar: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => (
  <div className="flex items-center gap-1.5 text-[10px]">
    <span className="w-12 text-[#94a3b8] shrink-0">{label}</span>
    <div className="flex-1 h-1.5 bg-[#0f172a] overflow-hidden">
      <div className="h-full" style={{ width: `${Math.round(value)}%`, backgroundColor: color }} />
    </div>
    <span className="w-7 text-right tabular-nums text-[#cbd5e1]">{Math.round(value)}%</span>
  </div>
);

function formatClock(timeOfDay: number): string {
  const totalMin = Math.round((((timeOfDay % 1) + 1) % 1) * 24 * 60);
  const hh = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const FaunaDevPanel: React.FC<FaunaDevPanelProps> = ({
  snapshot,
  getInspectorList,
  onSpawnSpecies,
  onSpawnScenario,
  onClearDevFauna,
  onToggleAiPaused,
  onToggleDebugOverlay,
  onSetStateOverride,
  onSetTimeOfDay,
  onClose,
}) => {
  const [entries, setEntries] = useState<FaunaInspectorEntry[]>(() => getInspectorList());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [extraSpecies, setExtraSpecies] = useState<FaunaSpeciesId>('highland_aurochs');

  useEffect(() => {
    const refresh = () => {
      const list = getInspectorList();
      setEntries(list);
      setSelectedId((prev) => {
        if (prev && list.some((e) => e.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 240);
    return () => window.clearInterval(timer);
  }, [getInspectorList, snapshot.faunaStats.totalActors]);

  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;
  const aiPaused = snapshot.faunaStats.paused;
  const renderStats = snapshot.faunaRenderStats;

  return (
    <div
      data-testid="fauna-dev-panel"
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="fixed top-14 right-3 z-50 w-[min(410px,94vw)] max-h-[84vh] overflow-y-auto bg-[#0b1118]/96 border border-[#3a4a5e] shadow-2xl text-[#e2e8f0] p-3 pointer-events-auto flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between border-b border-[#253244] pb-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#f4d799]">
            Ecossistema Vivo · Ferramenta Dev [F4]
          </div>
          <div className="text-[10px] text-[#94a3b8] tabular-nums">
            Ativos: {snapshot.faunaStats.totalActors} ({snapshot.faunaStats.nearCount} perto) · Rigs MFS:{' '}
            {renderStats?.renderedRigs ?? 0} · Cache Regiões: {snapshot.faunaStats.cachedUnloadedRegions}
          </div>
        </div>
        <button
          type="button"
          data-testid="fauna-dev-close"
          onClick={onClose}
          className="px-2 py-0.5 bg-[#182230] hover:bg-[#243347] border border-[#3a4a5e] text-[11px] font-bold cursor-pointer"
        >
          Fechar
        </button>
      </div>

      {/* Controls Row */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="fauna-dev-pause-btn"
          onClick={() => onToggleAiPaused(!aiPaused)}
          className={`px-2 py-1 border text-[11px] font-bold cursor-pointer ${
            aiPaused
              ? 'bg-[#78350f]/90 border-[#f59e0b] text-[#fef3c7]'
              : 'bg-[#132233] hover:bg-[#1a2f46] border-[#38bdf8]/60 text-[#e0f2fe]'
          }`}
        >
          {aiPaused ? 'Retomar IA Fauna' : 'Pausar IA Fauna'}
        </button>
        <button
          type="button"
          data-testid="fauna-dev-overlay-btn"
          onClick={() => onToggleDebugOverlay(!snapshot.faunaDebugOverlay)}
          className={`px-2 py-1 border text-[11px] font-bold cursor-pointer ${
            snapshot.faunaDebugOverlay
              ? 'bg-[#14532d]/90 border-[#22c55e] text-[#dcfce7]'
              : 'bg-[#132233] hover:bg-[#1a2f46] border-[#3a4a5e] text-[#cbd5e1]'
          }`}
        >
          {snapshot.faunaDebugOverlay ? 'FOV & Percepção 3D: ON' : 'FOV & Percepção 3D: OFF'}
        </button>
      </div>

      {/* Time of day scrubber */}
      <div className="bg-[#0f1722] border border-[#243244] p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-[#cbd5e1]">Hora do Dia (Ciclo Ecológico)</span>
          <span className="font-mono text-[#fcd34d]">{formatClock(snapshot.timeOfDay)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={0.99}
          step={0.01}
          value={snapshot.timeOfDay}
          onChange={(e) => onSetTimeOfDay(Number(e.target.value))}
          className="w-full accent-[#d4a054] cursor-pointer"
        />
        <div className="grid grid-cols-4 gap-1">
          {[
            { label: 'Alvorada', tod: 0.27 },
            { label: 'Meio-Dia', tod: 0.5 },
            { label: 'Crepúsculo', tod: 0.74 },
            { label: 'Noite', tod: 0.04 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onSetTimeOfDay(preset.tod)}
              className="px-1.5 py-0.5 bg-[#182230] hover:bg-[#233245] border border-[#324358] text-[10px] font-semibold cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Spawn Primary 6 MFS Species */}
      <div className="bg-[#0f1722] border border-[#243244] p-2 flex flex-col gap-1.5">
        <div className="text-[11px] font-semibold text-[#cbd5e1]">
          Spawnar Espécie MFS Próxima
        </div>
        <div className="grid grid-cols-3 gap-1">
          {CORE_SPECIES.map((sp) => (
            <button
              key={sp.id}
              type="button"
              data-testid={`fauna-spawn-${sp.id}`}
              onClick={() => onSpawnSpecies(sp.id)}
              className="px-2 py-1 bg-[#182534] hover:bg-[#22354a] border border-[#3a4a5e] text-[11px] font-bold text-[#f4d799] cursor-pointer"
            >
              + {sp.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 mt-0.5">
          <select
            value={extraSpecies}
            onChange={(e) => setExtraSpecies(e.target.value as FaunaSpeciesId)}
            className="flex-1 bg-[#0b1118] border border-[#3a4a5e] px-1.5 py-1 text-[11px] text-[#e2e8f0]"
          >
            {ALL_FAUNA_SPECIES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.domain})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onSpawnSpecies(extraSpecies)}
            className="px-2.5 py-1 bg-[#1d2d40] hover:bg-[#273d57] border border-[#3a4a5e] text-[11px] font-semibold cursor-pointer"
          >
            Spawnar
          </button>
        </div>
      </div>

      {/* Ecological Scenarios */}
      <div className="bg-[#0f1722] border border-[#243244] p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#cbd5e1]">Cenários de Interação</span>
          <button
            type="button"
            data-testid="fauna-dev-clear-btn"
            onClick={onClearDevFauna}
            className="px-1.5 py-0.5 bg-[#3f1d1d] hover:bg-[#5c2525] border border-[#ef4444]/60 text-[10px] font-semibold text-[#fecaca] cursor-pointer"
          >
            Limpar Testes
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            data-testid="fauna-scenario-wolf-deer"
            onClick={() => onSpawnScenario('wolf_vs_deer')}
            className="px-2 py-1 bg-[#182230] hover:bg-[#243347] border border-[#3a4a5e] text-[10px] font-semibold cursor-pointer"
          >
            Alcateia vs Cervo
          </button>
          <button
            type="button"
            data-testid="fauna-scenario-eagle-hare"
            onClick={() => onSpawnScenario('eagle_vs_hare')}
            className="px-2 py-1 bg-[#182230] hover:bg-[#243347] border border-[#3a4a5e] text-[10px] font-semibold cursor-pointer"
          >
            Águia vs Lebre
          </button>
          <button
            type="button"
            onClick={() => onSpawnScenario('deer_herd')}
            className="px-2 py-1 bg-[#182230] hover:bg-[#243347] border border-[#3a4a5e] text-[10px] font-semibold cursor-pointer"
          >
            Manada de Cervos
          </button>
          <button
            type="button"
            onClick={() => onSpawnScenario('bear_river')}
            className="px-2 py-1 bg-[#182230] hover:bg-[#243347] border border-[#3a4a5e] text-[10px] font-semibold cursor-pointer"
          >
            Urso Forrageando
          </button>
        </div>
      </div>

      {/* Nearby Inspector */}
      <div className="bg-[#0f1722] border border-[#243244] p-2 flex flex-col gap-1.5">
        <div className="text-[11px] font-semibold text-[#cbd5e1]">
          Indivíduos Próximos ({entries.length})
        </div>
        <div className="max-h-28 overflow-y-auto flex flex-col gap-1 pr-0.5">
          {entries.length === 0 ? (
            <div className="text-[10px] text-[#64748b] py-1">
              Nenhuma criatura próxima. Use Spawnar acima.
            </div>
          ) : (
            entries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedId(entry.id)}
                className={`w-full text-left px-2 py-1 border text-[10px] flex items-center justify-between cursor-pointer ${
                  selected?.id === entry.id
                    ? 'bg-[#1a2f46] border-[#38bdf8] text-[#f8fafc]'
                    : 'bg-[#0b1118] hover:bg-[#131d29] border-[#243244] text-[#cbd5e1]'
                }`}
              >
                <span className="font-semibold truncate">
                  {entry.speciesName} {entry.isDevSpawn ? '★' : ''}
                </span>
                <span className="tabular-nums text-[#fcd34d] ml-2 shrink-0">
                  {entry.state} · {entry.distanceMeters}m
                </span>
              </button>
            ))
          )}
        </div>

        {selected && (
          <div className="border-t border-[#243244] pt-2 mt-1 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <strong className="text-[#f4d799]">{selected.speciesName}</strong>
              <span className="text-[10px] text-[#94a3b8] tabular-nums">
                HP {selected.hp}/{selected.maxHp} · Habitat: {selected.habitatSuitability}
              </span>
            </div>
            <div className="text-[10px] text-[#94a3b8] flex flex-wrap gap-x-3 gap-y-0.5">
              <span>
                Estado: <strong className="text-[#7dd3fc]">{selected.state}</strong>
              </span>
              <span>
                Alvo:{' '}
                <strong className="text-[#fcd34d]">
                  {selected.perceivedTargetLabel ?? 'Nenhum'}
                </strong>
              </span>
              <span>
                MFS:{' '}
                <strong className={selected.mfsLoaded ? 'text-[#86efac]' : 'text-[#fca5a5]'}>
                  {selected.mfsLoaded
                    ? `${selected.mfsVoxels} vox / ${selected.mfsTriangles} tri`
                    : 'Carregando...'}
                </strong>
              </span>
            </div>

            <div className="flex flex-col gap-1 mt-0.5">
              <NeedBar label="Fome" value={selected.needs.hunger} color="#f59e0b" />
              <NeedBar label="Sede" value={selected.needs.thirst} color="#38bdf8" />
              <NeedBar label="Fadiga" value={selected.needs.fatigue} color="#a855f7" />
              <NeedBar label="Medo" value={selected.needs.fear} color="#ef4444" />
            </div>

            <div className="flex items-center gap-1.5 mt-1">
              <span className="text-[10px] text-[#94a3b8]">Forçar Estado:</span>
              <select
                data-testid="fauna-dev-state-override"
                value={selected.manualOverride ?? 'auto'}
                onChange={(e) => {
                  const v = e.target.value;
                  onSetStateOverride(selected.id, v === 'auto' ? null : (v as FaunaBehaviorState));
                }}
                className="flex-1 bg-[#0b1118] border border-[#3a4a5e] px-1.5 py-0.5 text-[10px] text-[#e2e8f0]"
              >
                <option value="auto">Automático (IA Ecológica)</option>
                {OVERRIDE_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
