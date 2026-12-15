import React from 'react';
import { BuildingPieceId } from '../../game/building/buildingTypes';
import { HUDStateSnapshot } from '../../game/core/types';
import { InventorySlotLocation } from '../../game/equipment/equipmentSystem';
import { ChestTransferLocation } from '../../game/world/worldChestPersistence';
import { InventoryModal } from '../inventory/InventoryModal';
import { AbilityBar } from './AbilityBar';
import { BuildingBar } from './BuildingBar';
import { BuildingCatalogModal } from './BuildingCatalogModal';
import { ChestModal } from './ChestModal';
import { DeathBackpackModal } from './DeathBackpackModal';
import { Hotbar } from './Hotbar';
import { MerchantModal } from './MerchantModal';
import { PlayerStatus } from './PlayerStatus';
import { QuestDialogueModal } from './QuestDialogueModal';
import { WorkbenchHudStrip } from './WorkbenchHudStrip';

interface HUDRootProps {
  hud: HUDStateSnapshot;
  onSelectHotbarSlot: (slotIndex: number) => void;
  onSelectBuildingBarSlot: (slotIndex: number) => void;
  onSelectBuildingPiece: (pieceId: BuildingPieceId) => void;
  onToggleCatalog: () => void;
  onCloseCatalog: () => void;
  onToggleSnap: () => void;
  onExitBuildMode: () => void;
  onToggleInventory: () => void;
  onCloseInventory: () => void;
  onMoveInventorySlot: (from: InventorySlotLocation, to: InventorySlotLocation) => void;
  onSplitInventoryStack: (from: InventorySlotLocation, to?: InventorySlotLocation) => void;
  onQuickTransferInventorySlot: (from: InventorySlotLocation) => void;
  onUseOrEquipInventorySlot: (loc: InventorySlotLocation) => void;
  onCraftInventoryRecipe: (recipeId: string) => void;
  onOpenBuildingFromInventory: () => void;
  onWorkbenchHotbarSlotClick?: (slotIndex: number) => void;
  onWorkbenchWithdrawHotbar?: () => void;
  onWorkbenchClearGrid?: () => void;
  onWorkbenchToggleRecipeBook?: () => void;
  onWorkbenchTurnBookPage?: (dir: -1 | 1) => void;
  onWorkbenchSelectBookGuide?: () => void;
  onWorkbenchExecute?: () => void;
  onWorkbenchCollect?: () => void;
  onWorkbenchAddCampfireFuel?: (itemId?: string) => void;
  onWorkbenchExit?: () => void;
  onRecoverDeathBackpackEntry?: (packId: string, entryIndex: number) => void;
  onRecoverAllDeathBackpack?: (packId: string) => void;
  onCloseDeathBackpackModal?: () => void;
  onChestMoveSlot?: (
    chestId: string,
    from: ChestTransferLocation,
    to: ChestTransferLocation,
  ) => void;
  onChestQuickTransfer?: (chestId: string, from: ChestTransferLocation) => void;
  onChestSplitStack?: (chestId: string, from: ChestTransferLocation) => void;
  onCloseChestModal?: () => void;
  onAcceptStarterQuest?: () => void;
  onAbandonStarterQuest?: () => void;
  onCompleteStarterQuest?: () => void;
  onCloseQuestModal?: () => void;
  onBuyMerchantItem?: (itemId: string) => void;
  onCloseMerchantModal?: () => void;
}

/**
 * Official Mythforge Frontier Main Gameplay HUD.
 * Unified bottom-center dock:
 * - Left: Compact PlayerStatus (HealthDisplay + LevelDisplay)
 * - Right: Contextual bar (AbilityBar in combat OR 9-slot BuildingBar in building mode)
 *   seated cleanly above the 7-slot Hotbar.
 */
export const HUDRoot: React.FC<HUDRootProps> = ({
  hud,
  onSelectHotbarSlot,
  onSelectBuildingBarSlot,
  onSelectBuildingPiece,
  onToggleCatalog,
  onCloseCatalog,
  onToggleSnap,
  onExitBuildMode,
  onToggleInventory,
  onCloseInventory,
  onMoveInventorySlot,
  onSplitInventoryStack,
  onQuickTransferInventorySlot,
  onUseOrEquipInventorySlot,
  onCraftInventoryRecipe,
  onOpenBuildingFromInventory,
  onWorkbenchHotbarSlotClick,
  onWorkbenchWithdrawHotbar,
  onWorkbenchClearGrid,
  onWorkbenchToggleRecipeBook,
  onWorkbenchTurnBookPage,
  onWorkbenchSelectBookGuide,
  onWorkbenchExecute,
  onWorkbenchCollect,
  onWorkbenchAddCampfireFuel,
  onWorkbenchExit,
  onRecoverDeathBackpackEntry,
  onRecoverAllDeathBackpack,
  onCloseDeathBackpackModal,
  onChestMoveSlot,
  onChestQuickTransfer,
  onChestSplitStack,
  onCloseChestModal,
  onAcceptStarterQuest,
  onAbandonStarterQuest,
  onCompleteStarterQuest,
  onCloseQuestModal,
  onBuyMerchantItem,
  onCloseMerchantModal,
}) => {
  const inBuildMode = hud.building.active;
  const inWorkbenchMode = Boolean(hud.workbench?.active);
  const anyModalOpen =
    hud.building.catalogOpen ||
    hud.inventoryOpen ||
    Boolean(hud.deathBackpackModal) ||
    Boolean(hud.chestModal) ||
    Boolean(hud.questDialogueModal) ||
    Boolean(hud.merchantModal);
  const crosshairStroke = inBuildMode
    ? hud.building.placementCancelled
      ? '#cbd5e1'
      : !hud.building.isValidPlacement
        ? '#f87171'
        : hud.building.snappedToName
          ? '#38bdf8'
          : '#34d399'
    : hud.isDefending
      ? '#38bdf8'
      : '#f4efe6';

  return (
    <div
      data-testid="hud-root"
      className="fixed inset-0 z-10 pointer-events-none select-none"
    >
      {/* Top-left discreet Zone, Inventory, Coins & Active Quest Objective */}
      {hud.phase === 'playing' && !hud.inventoryOpen && (
        <div className="fixed top-2 left-2 sm:top-3 sm:left-3 max-w-[calc(100vw-16px)] flex flex-col items-start gap-1.5 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-auto">
            {hud.activeZoneLabel && (
              <div
                data-testid="arena-zone-badge"
                className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#0b1017]/84 border border-[#364457]/90 text-[10px] sm:text-[11px] font-semibold text-[#e2e8f0] truncate max-w-[132px] sm:max-w-none"
              >
                {hud.activeZoneLabel}
              </div>
            )}
            <button
              type="button"
              data-testid="hud-inventory-button"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={onToggleInventory}
              className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#141c27]/90 hover:bg-[#1e2938] border border-[#c79248]/75 text-[10px] sm:text-[11px] font-bold text-[#f4d799] cursor-pointer"
            >
              [E] Inventário
            </button>
            {hud.environmentMode === 'campaign' && (
              <div
                data-testid="player-coins-readout"
                className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#0b1017]/88 border border-[#c79248]/75 text-[10px] sm:text-[11px] font-extrabold tabular-nums text-[#fde047] flex items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-2 h-2 rounded-full bg-[#fbbf24] border border-[#fef08a]"
                />
                Moedas: {hud.playerCoins ?? 0}
              </div>
            )}
            {hud.activeRespawnAnchor?.kind === 'bed' && (
              <div
                data-testid="hud-respawn-anchor-badge"
                className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#0b1017]/84 border border-[#34d399]/65 text-[10px] sm:text-[11px] font-semibold text-[#a7f3d0]"
              >
                Respawn: {hud.activeRespawnAnchor.label}
              </div>
            )}
          </div>

          {hud.starterQuest?.objectiveText && (
            <div
              data-testid="quest-objective-tracker"
              className="mt-16 sm:mt-0 max-w-[min(320px,calc(100vw-16px))] px-2.5 py-1.5 bg-[#0b1017]/88 border border-[#364457]/90 border-l-2 border-l-[#e0b266] shadow-[0_6px_18px_rgba(0,0,0,0.48)]"
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#f4d799]">
                Missão: {hud.starterQuest.title}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#e2e8f0]">
                {hud.starterQuest.objectiveText}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top-center transient building status or persistence warning toast */}
      {hud.phase === 'playing' && hud.building.statusBanner && (
        <div
          data-testid="building-status-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-[#0d1219]/92 border border-[#e0b266]/70 text-[#f4d799] text-xs font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.55)]"
        >
          {hud.building.statusBanner}
        </div>
      )}
      {hud.persistenceWarning && (
        <div
          data-testid="persistence-warning-banner"
          className="fixed top-12 left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-[#1b1012]/94 border border-[#f87171]/75 text-[#fecaca] text-xs font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.55)]"
        >
          {hud.persistenceWarning}
        </div>
      )}

      {/* Discrete Fixed Center-Screen 3D Aiming Reticle (hidden in free-cursor Build Mode or Workbench) */}
      {hud.phase === 'playing' && !anyModalOpen && !inBuildMode && !inWorkbenchMode && (
        <div
          data-testid="center-crosshair"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        >
          {hud.rangedAim.active ? (
            (() => {
              const charge = Math.max(0, Math.min(1, hud.rangedAim.chargeRatio));
              const isMulti = hud.rangedAim.comboStep === 3;
              const isChargedStep = hud.rangedAim.comboStep === 2;
              const radius = isChargedStep ? 14.5 : 13.5;
              const circumference = 2 * Math.PI * radius;
              const dashOffset = circumference * (1 - charge);
              const spread = isMulti ? 9.5 : 7.5 - charge * (isChargedStep ? 4.0 : 2.8);
              const strokeColor = hud.rangedAim.blocked
                ? '#fca5a5'
                : charge >= 0.95
                  ? '#fde047'
                  : '#f4efe6';

              return (
                <svg viewBox="0 0 44 44" className="w-10 h-10">
                  <circle
                    cx="22"
                    cy="22"
                    r={radius}
                    fill="none"
                    stroke="#0b1118"
                    strokeOpacity="0.4"
                    strokeWidth="2.2"
                  />
                  {charge > 0.02 && (
                    <circle
                      cx="22"
                      cy="22"
                      r={radius}
                      fill="none"
                      stroke={charge >= 0.95 ? '#fde047' : isChargedStep ? '#fbbf24' : '#38bdf8'}
                      strokeWidth={isChargedStep ? '2.4' : '2.0'}
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 22 22)"
                    />
                  )}
                  <g stroke="#0b1118" strokeWidth="2.8" strokeLinecap="round" opacity="0.72">
                    <line x1="22" y1={22 - spread - 5} x2="22" y2={22 - spread} />
                    <line x1="22" y1={22 + spread} x2="22" y2={22 + spread + 5} />
                    <line x1={22 - spread - 5} y1="22" x2={22 - spread} y2="22" />
                    <line x1={22 + spread} y1="22" x2={22 + spread + 5} y2="22" />
                  </g>
                  <g stroke={strokeColor} strokeWidth="1.5" strokeLinecap="round">
                    <line x1="22" y1={22 - spread - 5} x2="22" y2={22 - spread} />
                    <line x1="22" y1={22 + spread} x2="22" y2={22 + spread + 5} />
                    <line x1={22 - spread - 5} y1="22" x2={22 - spread} y2="22" />
                    <line x1={22 + spread} y1="22" x2={22 + spread + 5} y2="22" />
                  </g>
                  {isMulti && (
                    <g fill="#7dd3fc" stroke="#0b1118" strokeWidth="0.7">
                      <circle cx="9.5" cy="22" r="1.5" />
                      <circle cx="34.5" cy="22" r="1.5" />
                    </g>
                  )}
                  <circle
                    cx="22"
                    cy="22"
                    r="1.7"
                    fill={strokeColor}
                    stroke="#0b1118"
                    strokeWidth="0.9"
                  />
                </svg>
              );
            })()
          ) : (
            <svg
              viewBox="0 0 32 32"
              className={`w-7 h-7 transition-transform duration-100 ${
                hud.isDefending || hud.comboStep > 0 ? 'scale-90' : 'scale-100'
              }`}
            >
              <g stroke="#0b1118" strokeWidth="3" strokeLinecap="round" opacity="0.72">
                <line x1="16" y1="5" x2="16" y2="11" />
                <line x1="16" y1="21" x2="16" y2="27" />
                <line x1="5" y1="16" x2="11" y2="16" />
                <line x1="21" y1="16" x2="27" y2="16" />
              </g>
              <g
                stroke={crosshairStroke}
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <line x1="16" y1="5" x2="16" y2="11" />
                <line x1="16" y1="21" x2="16" y2="27" />
                <line x1="5" y1="16" x2="11" y2="16" />
                <line x1="21" y1="16" x2="27" y2="16" />
              </g>
              <circle
                cx="16"
                cy="16"
                r="1.7"
                fill={crosshairStroke}
                stroke="#0b1118"
                strokeWidth="0.9"
              />
            </svg>
          )}
        </div>
      )}

      {/* Contextual World Interaction Prompt ([Botão Esquerdo] / [F] on doors, waystone, or workbench) */}
      {hud.phase === 'playing' && !anyModalOpen && !inBuildMode && !inWorkbenchMode && hud.contextualInteractable && (
        <div
          data-testid="contextual-interact-prompt"
          className="fixed left-1/2 top-[calc(50%+26px)] -translate-x-1/2 px-3 py-1 bg-[#0b1017]/92 border border-[#38bdf8]/75 text-[11px] text-[#f4efe6] whitespace-nowrap shadow-[0_6px_18px_rgba(0,0,0,0.55)]"
        >
          <span className="font-semibold text-[#f4d799]">
            {hud.contextualInteractable.name}
          </span>
          <span className="ml-2 font-semibold text-[#7dd3fc]">
            {hud.contextualInteractable.triggerKeyLabel ?? '[Botão Esquerdo]'}{' '}
            {hud.contextualInteractable.actionLabel}
          </span>
        </div>
      )}

      {/* Unarmed Counter-Attack / Guard-Break Tactical Prompt */}
      {hud.phase === 'playing' &&
        !anyModalOpen &&
        !inBuildMode &&
        !inWorkbenchMode &&
        (hud.unarmedCounterReady || hud.unarmedGuardBroken) && (
          <div
            data-testid={hud.unarmedGuardBroken ? 'unarmed-guard-broken-prompt' : 'unarmed-counter-ready-prompt'}
            className={`fixed left-1/2 ${
              hud.contextualInteractable ? 'top-[calc(50%+54px)]' : 'top-[calc(50%+26px)]'
            } -translate-x-1/2 px-2.5 py-0.5 bg-[#0b1017]/92 border text-[11px] font-bold uppercase tracking-wide whitespace-nowrap shadow-[0_6px_18px_rgba(0,0,0,0.55)] ${
              hud.unarmedGuardBroken
                ? 'border-[#f87171]/80 text-[#fca5a5]'
                : 'border-[#fde047]/85 text-[#fde047]'
            }`}
          >
            {hud.unarmedGuardBroken ? 'Guarda Quebrada' : 'Contra-Ataque [LMB]'}
          </div>
        )}

      {/* Building Catalog Modal (Tab when Mesa de Construção is equipped) */}
      {hud.phase === 'playing' && inBuildMode && hud.building.catalogOpen && (
        <BuildingCatalogModal
          building={hud.building}
          onSelectPiece={onSelectBuildingPiece}
          onClose={onCloseCatalog}
          onToggleSnap={onToggleSnap}
          onExitBuildMode={onExitBuildMode}
        />
      )}

      {/* Full Character Inventory Modal (E) */}
      {hud.phase === 'playing' && hud.inventoryOpen && (
        <InventoryModal
          hud={hud}
          onClose={onCloseInventory}
          onMoveSlot={onMoveInventorySlot}
          onSplitStack={onSplitInventoryStack}
          onQuickTransfer={onQuickTransferInventorySlot}
          onUseOrEquipSlot={onUseOrEquipInventorySlot}
          onCraftRecipe={onCraftInventoryRecipe}
          onOpenBuildingFromInventory={onOpenBuildingFromInventory}
        />
      )}

      {/* Recoverable Death Backpack Modal */}
      {hud.phase === 'playing' && hud.deathBackpackModal && (
        <DeathBackpackModal
          modal={hud.deathBackpackModal}
          onRecoverEntry={(packId, entryIndex) =>
            onRecoverDeathBackpackEntry?.(packId, entryIndex)
          }
          onRecoverAll={(packId) => onRecoverAllDeathBackpack?.(packId)}
          onClose={() => onCloseDeathBackpackModal?.()}
        />
      )}

      {/* Buildable Storage Chest Modal */}
      {hud.phase === 'playing' && hud.chestModal && (
        <ChestModal
          chest={hud.chestModal}
          hud={hud}
          onMoveSlot={(chestId, from, to) => onChestMoveSlot?.(chestId, from, to)}
          onQuickTransfer={(chestId, from) => onChestQuickTransfer?.(chestId, from)}
          onSplitStack={(chestId, from) => onChestSplitStack?.(chestId, from)}
          onClose={() => onCloseChestModal?.()}
        />
      )}

      {/* Starter Quest Dialogue Modal */}
      {hud.phase === 'playing' && hud.questDialogueModal && (
        <QuestDialogueModal
          modal={hud.questDialogueModal}
          onAccept={() => onAcceptStarterQuest?.()}
          onAbandon={() => onAbandonStarterQuest?.()}
          onComplete={() => onCompleteStarterQuest?.()}
          onClose={() => onCloseQuestModal?.()}
        />
      )}

      {/* Starter Merchant Modal */}
      {hud.phase === 'playing' && hud.merchantModal && (
        <MerchantModal
          modal={hud.merchantModal}
          onBuy={(itemId) => onBuyMerchantItem?.(itemId)}
          onClose={() => onCloseMerchantModal?.()}
        />
      )}

      {/* Conditional Aquatic Oxygen & Abyssal Pressure Gauge */}
      {hud.phase === 'playing' &&
        !hud.inventoryOpen &&
        hud.aquatic &&
        (hud.aquatic.isUnderwater ||
          hud.aquatic.oxygenRatio < 0.995 ||
          hud.aquatic.pressureWarning) && (() => {
          const aq = hud.aquatic;
          const pct = Math.max(0, Math.min(100, Math.round(aq.oxygenRatio * 100)));
          const critical = aq.oxygenRatio < 0.28 || aq.pressureWarning;
          const low = aq.oxygenRatio < 0.55;
          const barColor = critical
            ? 'bg-[#ef4444]'
            : low
              ? 'bg-[#f59e0b]'
              : aq.isRecoveringOxygen
                ? 'bg-[#34d399]'
                : 'bg-[#38bdf8]';
          const borderColor = critical
            ? 'border-[#f87171]/85'
            : 'border-[#38bdf8]/75';
          const statusTitle = aq.pressureWarning
            ? `Pressão Abissal (>${aq.maxSafeDepth}m)`
            : critical
              ? 'Fôlego Crítico!'
              : aq.isRecoveringOxygen
                ? 'Recuperando Fôlego'
                : 'Oxigênio';

          return (
            <div
              data-testid="aquatic-breath-hud"
              className={`fixed bottom-[146px] sm:bottom-[156px] left-1/2 -translate-x-1/2 w-[min(310px,88vw)] px-3 py-2 bg-[#0b1119]/92 border ${borderColor} shadow-[0_10px_28px_rgba(0,0,0,0.65)] pointer-events-none`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold tracking-wide mb-1">
                <span className={critical ? 'text-[#fca5a5]' : 'text-[#e0f2fe]'}>
                  {statusTitle}
                </span>
                <span className="tabular-nums text-[#cbd5e1]">
                  <span className={critical ? 'text-[#f87171]' : 'text-[#7dd3fc]'}>
                    {pct}%
                  </span>
                  {aq.submersionDepth > 0.2 && (
                    <span className="ml-2 text-[#94a3b8]">
                      · Prof. {aq.submersionDepth.toFixed(1)}m
                    </span>
                  )}
                </span>
              </div>
              <div className="w-full h-2 bg-[#162130] border border-[#2d3e52] overflow-hidden">
                <div
                  className={`h-full transition-[width] duration-100 ${barColor}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] text-[#94a3b8]">
                <span>Espaço Subir · C/Ctrl Mergulhar</span>
                <span>Shift Impulso</span>
              </div>
            </div>
          );
        })()}

      {/* Transient World-Projected Damage Feedback Popups */}
      {hud.phase === 'playing' && hud.damagePopups.length > 0 && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          {hud.damagePopups.map((popup) => {
            const opacity = Math.max(0, 1 - popup.ageRatio * popup.ageRatio);
            const liftPx = popup.ageRatio * 34;
            const colorClass = popup.isPlayerHurt
              ? popup.isBlocked
                ? 'text-[#7dd3fc] text-xs'
                : 'text-[#f87171] text-sm'
              : popup.isCritical
                ? 'text-[#fde047] text-base sm:text-lg'
                : popup.isHeavy
                  ? 'text-[#fcd34d] text-sm sm:text-base'
                  : 'text-[#f8fafc] text-xs sm:text-sm';

            return (
              <div
                key={popup.id}
                data-testid="damage-popup"
                style={{
                  left: `${popup.screenX * 100}%`,
                  top: `${popup.screenY * 100}%`,
                  transform: `translate(-50%, calc(-50% - ${liftPx}px))`,
                  opacity,
                }}
                className={`fixed font-extrabold tabular-nums tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] ${colorClass}`}
              >
                {popup.isBlocked ? `BLOQ ${popup.amount}` : popup.amount}
                {popup.isCritical && !popup.isPlayerHurt ? '!' : ''}
              </div>
            );
          })}
        </div>
      )}

      {/* Unified Bottom-Center Composition: [PlayerStatus] | [Contextual Bar + Original 7-Slot Hotbar] */}
      <div
        data-testid="hud-bottom-dock"
        className="fixed bottom-2 sm:bottom-5 left-1/2 -translate-x-1/2 max-w-[calc(100vw-12px)] flex items-end justify-center gap-1 sm:gap-2.5 md:gap-3"
      >
        <PlayerStatus
          hp={hud.playerHp}
          maxHp={hud.playerMaxHp}
          level={hud.playerLevel}
        />

        <div
          data-testid="hud-equipment-dock"
          className="flex flex-col items-center"
        >
          {inWorkbenchMode && hud.phase === 'playing' && !anyModalOpen && hud.workbench ? (
            <WorkbenchHudStrip
              workbench={hud.workbench}
              onWithdrawHotbar={() => onWorkbenchWithdrawHotbar?.()}
              onClearGrid={() => onWorkbenchClearGrid?.()}
              onToggleRecipeBook={() => onWorkbenchToggleRecipeBook?.()}
              onTurnBookPage={(dir) => onWorkbenchTurnBookPage?.(dir)}
              onSelectBookGuide={() => onWorkbenchSelectBookGuide?.()}
              onExecute={() => onWorkbenchExecute?.()}
              onCollect={() => onWorkbenchCollect?.()}
              onAddCampfireFuel={(itemId) => onWorkbenchAddCampfireFuel?.(itemId)}
              onExit={() => onWorkbenchExit?.()}
            />
          ) : inBuildMode ? (
            <>
              {!anyModalOpen && hud.phase === 'playing' && hud.building.targetBuilding && (
                <div
                  data-testid="building-target-prompt"
                  className="mb-1 px-2.5 py-1 bg-[#0b1017]/92 border border-[#455365]/85 text-[11px] text-[#f4efe6] whitespace-nowrap shadow-[0_6px_18px_rgba(0,0,0,0.5)]"
                >
                  <span className="font-semibold text-[#f4d799]">
                    {hud.building.targetBuilding.name}
                  </span>
                  <span className="ml-2 text-[#fca5a5]">[F] Remover</span>
                </div>
              )}
              <BuildingBar
                building={hud.building}
                interactive={hud.phase === 'playing'}
                onSelectBarSlot={onSelectBuildingBarSlot}
                onToggleCatalog={onToggleCatalog}
                onToggleSnap={onToggleSnap}
              />
            </>
          ) : hud.equippedAbilities.length > 0 ? (
            <AbilityBar abilities={hud.equippedAbilities} />
          ) : hud.terraforming ? (
            <div
              data-testid="terraforming-hud-readout"
              className="mb-1 max-w-[min(92vw,520px)] px-2.5 py-0.5 bg-[#0d1219]/90 border border-[#455365]/90 text-[11px] font-semibold tracking-wide text-[#e2e8f0] text-center leading-snug"
            >
              <span className="text-[#f4d799]">{hud.terraforming.toolName}</span>
              {hud.terraforming.targetMaterialLabel && (
                <span className="ml-2 text-[#cbd5e1]">
                  · {hud.terraforming.targetMaterialLabel}
                  {hud.terraforming.targetDamageRatio > 0.01 &&
                    ` (${Math.round(hud.terraforming.targetDamageRatio * 100)}%)`}
                </span>
              )}
              {hud.terraforming.toolKind === 'leveling_tool' && (
                <span className="ml-2 text-[#7dd3fc]">
                  · Cota Y={hud.terraforming.levelTargetY ?? 'Auto'} · Aterro:{' '}
                  {hud.terraforming.carriedFillCount}
                  {!hud.terraforming.statusMessage && ' · LMB Nivelar · RMB Fixar'}
                </span>
              )}
              {hud.terraforming.toolKind === 'explosive' && !hud.terraforming.statusMessage && (
                <span className="ml-2 text-[#fdba74]">· LMB Arremessar</span>
              )}
              {hud.terraforming.toolKind === 'axe' && !hud.terraforming.statusMessage && (
                <span className="ml-2 text-[#bef264]">· LMB Derrubar Árvore</span>
              )}
              {hud.terraforming.statusMessage && (
                <span className="ml-2 text-[#fde047]">· {hud.terraforming.statusMessage}</span>
              )}
            </div>
          ) : hud.equippedWeaponName ? (
            <div
              data-testid="equipped-weapon-label"
              className="mb-1 px-2.5 py-0.5 bg-[#0d1219]/88 border border-[#455365]/85 text-[11px] font-semibold tracking-wide text-[#e2e8f0]"
            >
              {hud.equippedWeaponName}
              {hud.equippedWeaponCategory === 'ranged' && (
                <span className="ml-2 text-[#7dd3fc]">
                  {hud.rangedAim.active
                    ? '· Soltar LMB Disparar · RMB Cancelar'
                    : '· Segurar LMB Mirar'}
                </span>
              )}
            </div>
          ) : null}

          <Hotbar
            slots={hud.hotbarSlots}
            selectedIndex={hud.selectedHotbarIndex}
            onSelectSlot={
              inWorkbenchMode && onWorkbenchHotbarSlotClick
                ? onWorkbenchHotbarSlotClick
                : onSelectHotbarSlot
            }
          />
        </div>
      </div>
    </div>
  );
};
