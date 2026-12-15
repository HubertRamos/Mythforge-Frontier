import { SpecialAttackKey } from '../core/types';

export interface MoveInputAxes {
  forward: number; // +1 = W, -1 = S
  right: number;   // +1 = D, -1 = A
}

export interface InputCallbacks {
  onCameraRotate: (deltaX: number) => void;
  onCameraLookDelta?: (deltaX: number, deltaY: number) => void;
  onAttackPressed: () => void;
  onAttackReleased?: () => void;
  onRangedCancelPressed?: () => void;
  onRangedAimDelta?: (deltaX: number, deltaY: number) => void;
  onSpecialPressed: (key: SpecialAttackKey) => void;
  onSpecialReleased?: (key: SpecialAttackKey) => void;
  onSpecialCancelPressed?: () => void;
  onDefendChanged: (held: boolean) => void;
  onDashPressed: () => void;
  onJumpPressed: () => void;
  onShiftChanged: (held: boolean) => void;
  onInteractPressed: () => void;
  onPauseToggle: () => void;
  onMuteToggle: () => void;
  onZoom: (deltaY: number) => void;
  onTitleStartKey: () => void;
  onPointerLockChanged?: (locked: boolean) => void;
  // Contextual hotbar, inventory & building mode callbacks
  onInventoryToggle?: () => void;
  onDigitPressed?: (slotIndex: number) => void; // 0..8
  onCatalogToggle?: () => void;
  onBuildConfirmPressed?: () => void;
  onBuildCancelPressed?: () => void;
  onBuildRotatePressed?: (reverse: boolean) => void;
  onBuildHeightWheel?: (deltaY: number) => void;
  onBuildSnapToggle?: () => void;
  onBuildRemovePressed?: () => void;
  onBuildExitToggle?: () => void;
  onMapToggle?: () => void;
  onMapClose?: () => void;
  onLeftClickContextual?: () => boolean;
  onWorkbenchPrimaryClick?: () => void;
  onWorkbenchRightClick?: () => void;
  onWorkbenchExit?: () => void;
  onWorkbenchQuickAction?: () => void;
  onWorkbenchWithdrawHotbar?: () => void;
  onWorkbenchRecipeBookToggle?: () => void;
  onWorkbenchBookTurn?: (dir: -1 | 1) => void;
  onWorkbenchBookSelectGuide?: () => void;
  onCustomModalClose?: () => void;
}

const MAX_MOUSE_DELTA_PX = 140;

/**
 * Unified Input & Cursor Capture Manager:
 * - Locks and hides cursor at center of viewport during gameplay (`requestPointerLock`)
 * - Releases cursor cleanly on pause, catalog overlay, title, or end screens (`exitPointerLock`)
 * - Prevents initial capture/focus delta spikes on camera rotation
 * - Routes contextual inputs cleanly between Combat Mode and Building Mode without conflicts
 */
export class InputManager {
  private readonly domElement: HTMLElement;
  private readonly callbacks: InputCallbacks;

  private readonly keysHeld = new Set<string>();
  private isShiftHeld = false;
  private isLeftMouseHeld = false;
  private isRightMouseHeld = false;
  private isMiddleMouseHeld = false;
  private buildRmbDownX = 0;
  private buildRmbDownY = 0;
  private buildRmbDragged = false;
  private holdAttackTimer = 0;
  private gameActive = false;
  private titleActive = true;

  private buildingActive = false;
  private workbenchActive = false;
  private catalogOpen = false;
  private inventoryOpen = false;
  private mapOpen = false;
  private customModalOpen = false;
  private chargingSpecialActive = false;
  private placementCancelled = false;
  private rangedAimActive = false;
  private swimmingActive = false;

  private pointerLocked = false;
  private skipDeltaEvents = 0;
  private lastClientX: number | null = null;
  private lastClientY: number | null = null;
  private cursorNdcX = 0;
  private cursorNdcY = 0;
  private ignoreNextUnlockPause = false;
  private lastUnlockPauseMs = 0;

  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundFocus: () => void;
  private readonly boundVisibility: () => void;
  private readonly boundPointerLockChange: () => void;
  private readonly boundPointerLockError: () => void;
  private readonly boundMouseDown: (e: MouseEvent) => void;
  private readonly boundAuxClick: (e: MouseEvent) => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;

  constructor(domElement: HTMLElement, callbacks: InputCallbacks) {
    this.domElement = domElement;
    this.callbacks = callbacks;

    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundBlur = () => {
      this.clearHeldInputs();
      this.lastClientX = null;
      this.lastClientY = null;
    };
    this.boundFocus = () => {
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
      this.lastClientY = null;
    };
    this.boundVisibility = () => {
      if (document.hidden) {
        this.clearHeldInputs();
        this.lastClientX = null;
        this.lastClientY = null;
      } else {
        this.skipDeltaEvents = 2;
      }
    };
    this.boundPointerLockChange = this.handlePointerLockChange.bind(this);
    this.boundPointerLockError = () => {
      this.pointerLocked = document.pointerLockElement === this.domElement;
    };
    this.boundMouseDown = (e: MouseEvent) => {
      if (e.button === 1 && this.gameActive && this.buildingActive) {
        e.preventDefault();
      }
    };
    this.boundAuxClick = (e: MouseEvent) => {
      if (e.button === 1 && this.gameActive && this.buildingActive) {
        e.preventDefault();
      }
    };
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('pointermove', this.boundPointerMove);
    domElement.addEventListener('pointerdown', this.boundPointerDown);
    domElement.addEventListener('mousedown', this.boundMouseDown);
    domElement.addEventListener('auxclick', this.boundAuxClick);
    window.addEventListener('pointerup', this.boundPointerUp);
    domElement.addEventListener('wheel', this.boundWheel, { passive: false });
    domElement.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    window.addEventListener('focus', this.boundFocus);
    document.addEventListener('visibilitychange', this.boundVisibility);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    document.addEventListener('pointerlockerror', this.boundPointerLockError);
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public isRangedAimActive(): boolean {
    return this.rangedAimActive;
  }

  public isUiModalOpen(): boolean {
    return this.catalogOpen || this.inventoryOpen || this.mapOpen || this.customModalOpen;
  }

  public setChargingSpecialActive(active: boolean): void {
    this.chargingSpecialActive = active;
  }

  public setSwimmingActive(active: boolean): void {
    this.swimmingActive = active;
  }

  public isShiftHeldDown(): boolean {
    return this.gameActive && !this.inventoryOpen && !this.mapOpen && !this.customModalOpen && this.isShiftHeld;
  }

  /** Hold either Alt key while moving on land to sprint. */
  public isSprintHeldDown(): boolean {
    return this.gameActive && !this.buildingActive && !this.workbenchActive && !this.isUiModalOpen() &&
      (this.keysHeld.has('AltLeft') || this.keysHeld.has('AltRight'));
  }

  public getSwimVerticalInput(): number {
    if (!this.gameActive || this.inventoryOpen || this.mapOpen || this.customModalOpen) return 0;
    const up = this.keysHeld.has('Space') ? 1 : 0;
    const down =
      this.keysHeld.has('ControlLeft') ||
      (this.swimmingActive && this.keysHeld.has('KeyC'))
        ? 1
        : 0;
    return up - down;
  }

  public getCursorNdc(): { x: number; y: number } {
    return { x: this.cursorNdcX, y: this.cursorNdcY };
  }

  private updateCursorNdcFromEvent(e: { clientX: number; clientY: number }): void {
    const rect = this.domElement.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    this.cursorNdcX = Math.max(-1, Math.min(1, nx));
    this.cursorNdcY = Math.max(-1, Math.min(1, ny));
  }

  public setCustomModalOpen(open: boolean): void {
    if (this.customModalOpen === open) return;
    this.customModalOpen = open;
    if (open) {
      this.clearHeldInputs();
      this.setRangedAimActive(false);
      this.exitPointerLock();
      this.domElement.style.cursor = 'default';
    } else if (this.gameActive && !this.catalogOpen && !this.inventoryOpen && !this.mapOpen) {
      if (this.buildingActive) {
        this.domElement.style.cursor = 'default';
      } else {
        this.domElement.style.cursor = 'none';
        this.requestPointerLock();
      }
    }
  }

  public setInventoryOpen(open: boolean): void {
    if (this.inventoryOpen === open) return;
    this.inventoryOpen = open;
    if (open) {
      this.clearHeldInputs();
      this.setRangedAimActive(false);
      this.exitPointerLock();
      this.domElement.style.cursor = 'default';
    } else if (this.gameActive && !this.catalogOpen && !this.mapOpen && !this.customModalOpen) {
      if (this.buildingActive) {
        this.domElement.style.cursor = 'default';
      } else {
        this.domElement.style.cursor = 'none';
        this.requestPointerLock();
      }
    }
  }

  public setMapOpen(open: boolean): void {
    if (this.mapOpen === open) return;
    this.mapOpen = open;
    if (open) {
      this.clearHeldInputs();
      this.setRangedAimActive(false);
      this.exitPointerLock();
      this.domElement.style.cursor = 'default';
    } else if (this.gameActive && !this.catalogOpen && !this.inventoryOpen && !this.customModalOpen) {
      if (this.buildingActive) {
        this.domElement.style.cursor = 'default';
      } else {
        this.domElement.style.cursor = 'none';
        this.requestPointerLock();
      }
    }
  }

  public setRangedAimActive(active: boolean): void {
    if (this.rangedAimActive === active) return;
    this.rangedAimActive = active;
    if (this.gameActive && !this.isUiModalOpen() && !this.buildingActive) {
      this.domElement.style.cursor = 'none';
      if (!this.pointerLocked) {
        this.requestPointerLock();
      }
    }
  }

  public setBuildingState(active: boolean, catalogOpen: boolean, placementCancelled: boolean): void {
    const wasBuildingActive = this.buildingActive;
    this.buildingActive = active;
    this.catalogOpen = catalogOpen;
    this.placementCancelled = placementCancelled;

    if (active) {
      // Never carry held combat attack/guard state into building mode
      this.setRangedAimActive(false);
      this.isLeftMouseHeld = false;
      this.holdAttackTimer = 0;
      if (!wasBuildingActive) {
        if (this.isRightMouseHeld) {
          this.isRightMouseHeld = false;
          this.callbacks.onDefendChanged(false);
        }
        this.cursorNdcX = 0;
        this.cursorNdcY = 0;
        this.isMiddleMouseHeld = false;
        this.buildRmbDragged = false;
        this.lastClientX = null;
        this.lastClientY = null;
        this.skipDeltaEvents = 2;
      } else if (catalogOpen) {
        this.isRightMouseHeld = false;
        this.isMiddleMouseHeld = false;
        this.buildRmbDragged = false;
      }
    } else {
      this.isMiddleMouseHeld = false;
      this.isRightMouseHeld = false;
      this.buildRmbDragged = false;
      if (wasBuildingActive) {
        this.lastClientX = null;
        this.lastClientY = null;
        this.skipDeltaEvents = 2;
      }
    }

    if (this.gameActive) {
      if (active || this.isUiModalOpen()) {
        this.exitPointerLock();
        this.domElement.style.cursor = 'default';
      } else if (wasBuildingActive || !this.isUiModalOpen()) {
        this.domElement.style.cursor = 'none';
        if (wasBuildingActive) {
          this.requestPointerLock();
        }
      }
    }
  }

  public setWorkbenchActive(active: boolean): void {
    if (this.workbenchActive === active) return;
    this.workbenchActive = active;
    if (active) {
      this.clearHeldInputs();
      this.setRangedAimActive(false);
      this.exitPointerLock();
      this.domElement.style.cursor = 'pointer';
    } else if (this.gameActive && !this.isUiModalOpen()) {
      if (this.buildingActive) {
        this.domElement.style.cursor = 'default';
      } else {
        this.domElement.style.cursor = 'none';
        this.requestPointerLock();
      }
    }
  }

  public requestPointerLock(): void {
    if (!this.gameActive || this.isUiModalOpen() || this.buildingActive || this.workbenchActive) return;
    if (document.pointerLockElement === this.domElement) return;
    this.skipDeltaEvents = 2;
    this.lastClientX = null;
    this.lastClientY = null;
    try {
      const maybePromise = this.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Headless or browser gesture restriction fallback: handled cleanly on canvas pointerdown
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      this.ignoreNextUnlockPause = true;
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore if document is no longer active
      }
    }
    this.pointerLocked = false;
    this.domElement.style.cursor = 'default';
  }

  public setPhaseState(titleActive: boolean, gameActive: boolean): void {
    this.titleActive = titleActive;
    this.gameActive = gameActive;
    if (!gameActive) {
      this.rangedAimActive = false;
      this.clearHeldInputs();
      this.exitPointerLock();
    } else {
      this.domElement.style.cursor =
        this.isUiModalOpen() || this.buildingActive || this.workbenchActive ? 'default' : 'none';
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
      this.lastClientY = null;
    }
  }

  public clearHeldInputs(): void {
    this.keysHeld.clear();
    if (this.isShiftHeld) {
      this.isShiftHeld = false;
      this.callbacks.onShiftChanged(false);
    }
    if (this.isRightMouseHeld) {
      this.isRightMouseHeld = false;
      if (!this.buildingActive) {
        this.callbacks.onDefendChanged(false);
      }
    }
    if (this.chargingSpecialActive) {
      this.callbacks.onSpecialCancelPressed?.();
    }
    this.isLeftMouseHeld = false;
    this.isMiddleMouseHeld = false;
    this.buildRmbDragged = false;
    this.holdAttackTimer = 0;
    if (this.buildingActive && this.gameActive && !this.isUiModalOpen()) {
      this.domElement.style.cursor = 'default';
    }
  }

  public getMoveAxes(): MoveInputAxes {
    if (!this.gameActive || this.inventoryOpen || this.mapOpen || this.workbenchActive) {
      return { forward: 0, right: 0 };
    }
    const w = this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') ? 1 : 0;
    const s = this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') ? 1 : 0;
    const d = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0;
    const a = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0;
    return {
      forward: w - s,
      right: d - a,
    };
  }

  private handlePointerLockChange(): void {
    const nowLocked = document.pointerLockElement === this.domElement;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = nowLocked;

    if (nowLocked) {
      this.skipDeltaEvents = 2;
      this.lastClientX = null;
      this.lastClientY = null;
      this.domElement.style.cursor = 'none';
      this.callbacks.onPointerLockChanged?.(true);
      return;
    }

    this.domElement.style.cursor =
      this.gameActive && !this.isUiModalOpen() && !this.buildingActive && !this.workbenchActive
        ? 'none'
        : this.workbenchActive
          ? 'pointer'
          : 'default';
    this.lastClientX = null;
    this.lastClientY = null;
    this.callbacks.onPointerLockChanged?.(false);

    // If Esc released PointerLock while playing in a focused window (and no modal open), open Pause cleanly
    if (
      wasLocked &&
      this.gameActive &&
      !this.isUiModalOpen() &&
      !this.buildingActive &&
      !this.workbenchActive
    ) {
      if (this.ignoreNextUnlockPause) {
        this.ignoreNextUnlockPause = false;
      } else if (document.visibilityState === 'visible' && document.hasFocus()) {
        this.lastUnlockPauseMs = performance.now();
        this.callbacks.onPauseToggle();
      }
    }
    this.ignoreNextUnlockPause = false;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.gameActive || this.isUiModalOpen()) return;

    if (this.workbenchActive) {
      this.updateCursorNdcFromEvent(e);
      this.domElement.style.cursor = 'pointer';
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      return;
    }

    if (this.buildingActive) {
      // Free visible cursor inside Build Mode: update raycast NDC; allow horizontal camera orbit via RMB drag (primary) or MMB/Alt
      this.updateCursorNdcFromEvent(e);
      const isAltHeld = Boolean(e.altKey) || this.keysHeld.has('AltLeft') || this.keysHeld.has('AltRight');
      const isRmbHeld = this.isRightMouseHeld || (e.buttons & 2) !== 0;
      const isMmbHeld = this.isMiddleMouseHeld || (e.buttons & 4) !== 0;
      const isOrbitGesture = isRmbHeld || isMmbHeld || isAltHeld;
      if (isOrbitGesture) {
        let dx = 0;
        if (typeof e.movementX === 'number' && e.movementX !== 0) {
          dx = e.movementX;
        } else if (this.lastClientX !== null) {
          dx = e.clientX - this.lastClientX;
        }
        if (
          isRmbHeld &&
          (Math.abs(dx) >= 2 ||
            Math.hypot(e.clientX - this.buildRmbDownX, e.clientY - this.buildRmbDownY) >= 3)
        ) {
          this.buildRmbDragged = true;
        }
        this.domElement.style.cursor = 'grabbing';
        if (Math.abs(dx) <= 240 && dx !== 0) {
          const clampedDx = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, dx));
          this.callbacks.onCameraRotate(clampedDx);
        }
      } else {
        this.domElement.style.cursor = 'default';
      }
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      return;
    }

    if (this.skipDeltaEvents > 0) {
      this.skipDeltaEvents--;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      return;
    }

    let dx = 0;
    let dy = 0;
    const isOriginResetWarp =
      this.pointerLocked &&
      e.clientX === 0 &&
      e.clientY === 0 &&
      (Math.abs(e.movementX) > 140 || Math.abs(e.movementY) > 140);
    if (isOriginResetWarp) {
      return;
    }

    if (this.pointerLocked || e.movementX !== 0 || e.movementY !== 0) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.lastClientX !== null && this.lastClientY !== null) {
      dx = e.clientX - this.lastClientX;
      dy = e.clientY - this.lastClientY;
    }
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;

    // Discard single-event pointer warp/re-center spikes (>240px) instead of clamping into sudden camera yanks
    if (Math.abs(dx) > 240 || Math.abs(dy) > 240) {
      return;
    }

    const clampedDx = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, dx));
    const clampedDy = Math.max(-MAX_MOUSE_DELTA_PX, Math.min(MAX_MOUSE_DELTA_PX, dy));

    if (this.rangedAimActive) {
      if (clampedDx !== 0 || clampedDy !== 0) {
        this.callbacks.onRangedAimDelta?.(clampedDx, clampedDy);
      }
      return;
    }

    if (clampedDx !== 0 || clampedDy !== 0) {
      if (this.callbacks.onCameraLookDelta) {
        this.callbacks.onCameraLookDelta(clampedDx, clampedDy);
      } else if (clampedDx !== 0) {
        this.callbacks.onCameraRotate(clampedDx);
      }
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.gameActive || this.isUiModalOpen()) return;

    if (this.workbenchActive) {
      this.updateCursorNdcFromEvent(e);
      if (e.button === 0) {
        this.callbacks.onWorkbenchPrimaryClick?.();
      } else if (e.button === 2) {
        e.preventDefault();
        this.callbacks.onWorkbenchRightClick?.();
      }
      return;
    }

    if (this.buildingActive) {
      this.updateCursorNdcFromEvent(e);
      if (e.button === 1) {
        e.preventDefault();
        this.isMiddleMouseHeld = true;
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        this.domElement.style.cursor = 'grabbing';
        try {
          this.domElement.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic events without active pointer
        }
      } else if (e.button === 0) {
        this.callbacks.onBuildConfirmPressed?.();
      } else if (e.button === 2) {
        e.preventDefault();
        this.isRightMouseHeld = true;
        this.buildRmbDownX = e.clientX;
        this.buildRmbDownY = e.clientY;
        this.buildRmbDragged = false;
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        try {
          this.domElement.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic events without active pointer
        }
      }
      return;
    }

    if (!this.pointerLocked) {
      this.requestPointerLock();
    }

    if (e.button === 0) {
      if (this.callbacks.onLeftClickContextual?.()) {
        return;
      }
      this.isLeftMouseHeld = true;
      this.holdAttackTimer = 0.16;
      this.callbacks.onAttackPressed();
    } else if (e.button === 2) {
      e.preventDefault();
      if (this.chargingSpecialActive) {
        this.callbacks.onSpecialCancelPressed?.();
        return;
      }
      if (this.rangedAimActive) {
        this.callbacks.onRangedCancelPressed?.();
        return;
      }
      if (!this.isRightMouseHeld) {
        this.isRightMouseHeld = true;
        this.callbacks.onDefendChanged(true);
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.button === 1) {
      this.isMiddleMouseHeld = false;
      try {
        this.domElement.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic events
      }
      if (this.buildingActive && this.gameActive && !this.isUiModalOpen()) {
        this.domElement.style.cursor = 'default';
      }
    } else if (e.button === 0) {
      if (this.isLeftMouseHeld) {
        this.isLeftMouseHeld = false;
        this.callbacks.onAttackReleased?.();
      }
    } else if (e.button === 2) {
      if (this.buildingActive) {
        const wasHeld = this.isRightMouseHeld;
        const wasDragged = this.buildRmbDragged;
        const dx = typeof e.clientX === 'number' ? e.clientX - this.buildRmbDownX : 0;
        const dy = typeof e.clientY === 'number' ? e.clientY - this.buildRmbDownY : 0;
        const movedDist = Math.hypot(dx, dy);
        this.isRightMouseHeld = false;
        this.buildRmbDragged = false;
        try {
          this.domElement.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic events
        }
        if (this.gameActive && !this.isUiModalOpen()) {
          this.domElement.style.cursor = 'default';
        }
        if (wasHeld && !wasDragged && movedDist < 4 && this.gameActive && !this.isUiModalOpen()) {
          this.callbacks.onBuildCancelPressed?.();
        }
      } else if (this.isRightMouseHeld) {
        this.isRightMouseHeld = false;
        this.callbacks.onDefendChanged(false);
      }
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.gameActive || this.isUiModalOpen()) return;
    e.preventDefault();
    if (this.workbenchActive) {
      if (Math.abs(e.deltaY) >= 4) {
        this.callbacks.onWorkbenchBookTurn?.(e.deltaY > 0 ? 1 : -1);
      }
      return;
    }
    if (this.buildingActive && !this.placementCancelled && !e.ctrlKey) {
      this.callbacks.onBuildHeightWheel?.(e.deltaY);
      return;
    }
    this.callbacks.onZoom(e.deltaY);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }

    if (this.titleActive && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      this.callbacks.onTitleStartKey();
      return;
    }

    if (e.code === 'KeyM' && !e.repeat) {
      if (this.callbacks.onMapToggle) {
        if (this.gameActive) {
          e.preventDefault();
          this.callbacks.onMapToggle();
        }
        return;
      }
      this.callbacks.onMuteToggle();
      return;
    }

    if (e.code === 'Escape' && !e.repeat && this.gameActive && this.customModalOpen) {
      e.preventDefault();
      this.callbacks.onCustomModalClose?.();
      return;
    }

    if (e.code === 'Escape' && !e.repeat && this.gameActive && this.mapOpen) {
      e.preventDefault();
      this.callbacks.onMapClose?.();
      return;
    }

    if (e.code === 'KeyE' && !e.repeat && this.gameActive && !this.mapOpen && !this.customModalOpen) {
      e.preventDefault();
      this.callbacks.onInventoryToggle?.();
      return;
    }

    if (e.code === 'Escape' && !e.repeat && this.gameActive && this.inventoryOpen) {
      e.preventDefault();
      this.callbacks.onInventoryToggle?.();
      return;
    }

    if (this.gameActive && this.workbenchActive) {
      if ((e.code === 'Escape' || e.code === 'KeyB') && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchExit?.();
        return;
      }
      if (e.code === 'KeyL' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchRecipeBookToggle?.();
        return;
      }
      if ((e.code === 'KeyA' || e.code === 'ArrowLeft') && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchBookTurn?.(-1);
        return;
      }
      if ((e.code === 'KeyD' || e.code === 'ArrowRight') && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchBookTurn?.(1);
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchQuickAction?.();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onWorkbenchWithdrawHotbar?.();
        return;
      }
      if (e.code.startsWith('Digit') && !e.repeat) {
        const digit = Number(e.code.slice(5));
        if (digit >= 1 && digit <= 7) {
          e.preventDefault();
          this.callbacks.onDigitPressed?.(digit - 1);
          return;
        }
      }
      if (e.code === 'Space') {
        e.preventDefault();
      }
      return;
    }

    if (e.code === 'Escape' && !e.repeat && this.gameActive && this.catalogOpen) {
      e.preventDefault();
      this.callbacks.onCatalogToggle?.();
      return;
    }

    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (e.code === 'Escape' && performance.now() - this.lastUnlockPauseMs < 150) {
        return;
      }
      if (this.gameActive || document.body.dataset.state === 'paused') {
        this.callbacks.onPauseToggle();
      }
      return;
    }

    if (!this.gameActive || this.inventoryOpen || this.mapOpen || this.customModalOpen) return;

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space' ||
      e.code === 'Tab' ||
      e.code === 'AltLeft' ||
      e.code === 'AltRight'
    ) {
      e.preventDefault();
    }

    this.keysHeld.add(e.code);

    // Contextual Tab -> open/close Building Catalog (only active when Building Bench is equipped)
    if (e.code === 'Tab' && !e.repeat) {
      if (this.buildingActive) {
        this.callbacks.onCatalogToggle?.();
      }
      return;
    }

    // Contextual 1..9 -> selects building slot in Building Mode OR hotbar slot in Combat Mode
    if (e.code.startsWith('Digit') && !e.repeat) {
      const digit = Number(e.code.slice(5));
      if (digit >= 1 && digit <= 9) {
        this.callbacks.onDigitPressed?.(digit - 1);
        return;
      }
    }

    // Building-only shortcuts (never conflict with WASD, Q, Space, Shift, E)
    if (this.buildingActive) {
      if (e.code === 'KeyR' && !e.repeat) {
        this.callbacks.onBuildRotatePressed?.(e.shiftKey);
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        this.callbacks.onBuildSnapToggle?.();
        return;
      }
      if ((e.code === 'KeyF' || e.code === 'Delete' || e.code === 'Backspace') && !e.repeat) {
        this.callbacks.onBuildRemovePressed?.();
        return;
      }
      if (e.code === 'KeyB' && !e.repeat) {
        this.callbacks.onBuildExitToggle?.();
        return;
      }
    } else if (e.code === 'KeyB' && !e.repeat) {
      this.callbacks.onBuildExitToggle?.();
      return;
    }

    // Combat specials Z, X, C — disabled while Building Mode is active (and KeyC dives while swimming)
    if ((e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyC') && !e.repeat) {
      if (this.swimmingActive && e.code === 'KeyC') {
        return;
      }
      if (!this.buildingActive) {
        const key: SpecialAttackKey =
          e.code === 'KeyZ' ? 'z' : e.code === 'KeyX' ? 'x' : 'c';
        this.callbacks.onSpecialPressed(key);
      }
      return;
    }

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!this.isShiftHeld) {
        this.isShiftHeld = true;
        this.callbacks.onShiftChanged(true);
      }
      return;
    }

    if (e.code === 'KeyQ' && !e.repeat) {
      this.callbacks.onDashPressed();
      return;
    }

    if (e.code === 'Space' && !e.repeat) {
      this.callbacks.onJumpPressed();
      return;
    }

    if (e.code === 'KeyF' && !e.repeat && !this.buildingActive) {
      this.callbacks.onInteractPressed();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysHeld.delete(e.code);

    if (e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyC') {
      const key: SpecialAttackKey =
        e.code === 'KeyZ' ? 'z' : e.code === 'KeyX' ? 'x' : 'c';
      this.callbacks.onSpecialReleased?.(key);
    }

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      const otherShiftHeld =
        this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight');
      if (this.isShiftHeld && !otherShiftHeld) {
        this.isShiftHeld = false;
        this.callbacks.onShiftChanged(false);
      }
    }
  }

  public tickHeldMouse(dt: number): void {
    if (
      !this.gameActive ||
      this.buildingActive ||
      this.workbenchActive ||
      this.isUiModalOpen() ||
      this.rangedAimActive ||
      !this.isLeftMouseHeld ||
      this.isRightMouseHeld
    ) {
      return;
    }
    this.holdAttackTimer -= dt;
    if (this.holdAttackTimer <= 0) {
      this.holdAttackTimer = 0.16;
      this.callbacks.onAttackPressed();
    }
  }

  public dispose(): void {
    this.exitPointerLock();
    window.removeEventListener('pointermove', this.boundPointerMove);
    this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.domElement.removeEventListener('mousedown', this.boundMouseDown);
    this.domElement.removeEventListener('auxclick', this.boundAuxClick);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.domElement.removeEventListener('wheel', this.boundWheel);
    this.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    window.removeEventListener('focus', this.boundFocus);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    document.removeEventListener('pointerlockerror', this.boundPointerLockError);
  }
}
