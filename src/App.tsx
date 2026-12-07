import { useEffect, useRef, useState } from 'react';
import { HUDRoot } from './components/hud/HUDRoot';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { createInitialBuildingHudSnapshot } from './game/building/buildingManager';
import { DEFAULT_TEST_ARENA_CONFIG } from './game/core/environmentConfig';
import { GameEngine } from './game/core/gameEngine';
import { GamePhase, HUDStateSnapshot } from './game/core/types';
import {
  buildEquippedAbilitiesHudView,
  buildHotbarHudView,
  createInitialInventory,
  getEquippedItem,
  getEquippedWeaponDefinition,
} from './game/equipment/equipmentSystem';
import { createSpecialAttackState } from './game/weapons/specialAttacks';

const _initInventory = createInitialInventory(DEFAULT_TEST_ARENA_CONFIG);
const _initSpecials = createSpecialAttackState();
const _initEquippedItem = getEquippedItem(_initInventory);
const _initEquippedWeapon = getEquippedWeaponDefinition(_initInventory);

const INITIAL_HUD: HUDStateSnapshot = {
  phase: 'title',
  environmentMode: DEFAULT_TEST_ARENA_CONFIG.mode,
  environmentLabel: DEFAULT_TEST_ARENA_CONFIG.label,
  playerHp: 100,
  playerMaxHp: 100,
  playerLevel: null,
  hotbarSlots: buildHotbarHudView(_initInventory),
  selectedHotbarIndex: _initInventory.selectedSlotIndex,
  equippedWeaponName: _initEquippedItem?.name ?? null,
  equippedWeaponCategory: _initEquippedWeapon?.category ?? null,
  equippedAbilities: buildEquippedAbilitiesHudView(_initInventory, _initSpecials),
  building: createInitialBuildingHudSnapshot(),
  rangedAim: {
    active: false,
    isDrawing: false,
    reticleX: 0.5,
    reticleY: 0.5,
    chargeRatio: 0,
    comboStep: 0,
    comboStepKind: null,
    blocked: false,
    predictedScreenX: null,
    predictedScreenY: null,
    targetDistance: null,
  },
  isDefending: false,
  comboStep: 0,
  damageDealt: 0,
  damageTaken: 0,
  elapsedSeconds: 0,
  damagePopups: [],
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HUDStateSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const params = new URLSearchParams(window.location.search);
    const initialPhase: GamePhase = params.get('autostart') === '1' ? 'playing' : 'title';

    const engine = new GameEngine(mountEl, initialPhase, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#161e27]">
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="w-full h-full"
      />

      {hud.phase === 'title' && (
        <TitleScreen onStart={() => engineRef.current?.startGame()} />
      )}

      {(hud.phase === 'playing' || hud.phase === 'paused') && (
        <HUDRoot
          hud={hud}
          onSelectHotbarSlot={(slotIndex) =>
            engineRef.current?.selectHotbarSlotIndex(slotIndex)
          }
          onSelectBuildingBarSlot={(slotIndex) =>
            engineRef.current?.selectBuildingBarSlot(slotIndex)
          }
          onSelectBuildingPiece={(pieceId) =>
            engineRef.current?.selectBuildingPiece(pieceId)
          }
          onToggleCatalog={() => engineRef.current?.toggleBuildingCatalog()}
          onCloseCatalog={() => engineRef.current?.closeBuildingCatalog()}
          onToggleSnap={() => engineRef.current?.toggleBuildingSnap()}
          onExitBuildMode={() => engineRef.current?.selectHotbarSlotIndex(0)}
        />
      )}

      <StatusModal
        hud={hud}
        onResume={() => engineRef.current?.togglePause()}
        onRestart={() => engineRef.current?.startGame()}
        onTitle={() => engineRef.current?.returnToTitle()}
      />
    </main>
  );
}
