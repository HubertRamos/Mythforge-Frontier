import { BuildingInstance } from '../building/buildingTypes';
import { CivilizationStorageAdapter } from '../civilization/civilizationSimulation';
import { CivilizationWorldState, SettlementRecord } from '../civilization/civilizationTypes';
import {
  migrateLegacyFreeBuildSave,
  WORLD_GEO_LAYOUT_VERSION,
} from '../world/worldGeoMigration';
import { FreeBuildWorldSave } from './freeBuildTypes';

export const PEDRALVA_VILLAGE_SETTLEMENT_ID = 'set_pedralva_burgh';

export const FREE_BUILD_STATE_STORAGE_PREFIX = 'mythforge_free_build_state_v1:';
export const FREE_BUILD_CIV_STORAGE_PREFIX = 'mythforge_free_build_civs_v1:';
export const FREE_BUILD_MOD_STORAGE_PREFIX = 'mythforge_free_build_edits_v1:';
export const FREE_BUILD_PLAYER_STORAGE_PREFIX = 'mythforge_free_build_player_v1:';
export const FREE_BUILD_KNOWLEDGE_STORAGE_KEY = 'mythforge_free_build_knowledge_v1';

export interface VillageRemovalResult {
  removedSettlementIds: string[];
  preservedPlayerPieces: BuildingInstance[];
  clearedBurghStreetAnchor: boolean;
}

/**
 * Removes generated village settlement(s) (Pedralva by default) from the provided
 * civilization state while preserving:
 * - all natural terrain, biomes, and vegetation
 * - non-village settlements and regions
 * - any player-authored structures (`extraPlayerPieces`) previously attached to the village
 */
export function removeVillageFromWorldState(
  state: CivilizationWorldState,
  options?: {
    targetSettlementIds?: readonly string[];
    removedTombstones?: readonly string[];
  },
): VillageRemovalResult {
  const targets = new Set<string>([
    ...(options?.targetSettlementIds ?? [PEDRALVA_VILLAGE_SETTLEMENT_ID]),
    ...(options?.removedTombstones ?? []),
  ]);

  const removedSettlementIds: string[] = [];
  const preservedPlayerPieces: BuildingInstance[] = [];
  const keptSettlements: SettlementRecord[] = [];

  for (const settlement of state.settlements) {
    if (targets.has(settlement.id)) {
      removedSettlementIds.push(settlement.id);
      if (settlement.physicalLayout?.extraPlayerPieces?.length) {
        for (const piece of settlement.physicalLayout.extraPlayerPieces) {
          preservedPlayerPieces.push({
            ...piece,
            settlementId: undefined,
            settlementBuildingId: undefined,
            connections: Array.isArray(piece.connections) ? [...piece.connections] : [],
          });
        }
      }
      continue;
    }
    keptSettlements.push(settlement);
  }

  if (removedSettlementIds.length > 0) {
    state.settlements = keptSettlements;
    const removedSet = new Set(removedSettlementIds);
    const activeSettlementIds = new Set(keptSettlements.map((s) => s.id));

    for (const society of state.societies) {
      society.settlementIds = society.settlementIds.filter((id) => !removedSet.has(id));
      if (society.settlementIds.length === 0) {
        // Keep territory cleanly stripped if society had only the removed village
        society.estimatedPopulation = 0;
        society.territoryIds = [];
      }
    }

    const emptySocietyIds = new Set(
      state.societies.filter((s) => s.settlementIds.length === 0).map((s) => s.id),
    );

    if (emptySocietyIds.size > 0) {
      state.societies = state.societies.filter((s) => !emptySocietyIds.has(s.id));
      state.territories = state.territories.filter(
        (t) => !emptySocietyIds.has(t.ownerSocietyId),
      );
      state.historicalEvents = state.historicalEvents.filter(
        (ev) => !ev.settlementId || activeSettlementIds.has(ev.settlementId),
      );
    }
  }

  return {
    removedSettlementIds,
    preservedPlayerPieces,
    clearedBurghStreetAnchor: targets.has(PEDRALVA_VILLAGE_SETTLEMENT_ID),
  };
}

export function getFreeBuildStateKey(seed: string): string {
  return `${FREE_BUILD_STATE_STORAGE_PREFIX}${seed}`;
}

export function createEmptyFreeBuildSave(seed: string): FreeBuildWorldSave {
  return {
    version: 1,
    geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
    seed,
    removedVillageIds: [PEDRALVA_VILLAGE_SETTLEMENT_ID],
    preservedPlayerPieces: [],
    structures: [],
    paving: {
      streets: [],
      plazas: [],
    },
    operations: [],
    nextOpSeq: 1,
    flySpeedMultiplier: 1,
    noclip: false,
  };
}

export function loadFreeBuildWorldSave(
  seed: string,
  storage: CivilizationStorageAdapter | null = getDefaultBrowserStorage(),
): FreeBuildWorldSave {
  const fallback = createEmptyFreeBuildSave(seed);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(getFreeBuildStateKey(seed));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<FreeBuildWorldSave>;
    if (!parsed || parsed.version !== 1 || parsed.seed !== seed) return fallback;
    const baseSave: FreeBuildWorldSave = {
      version: 1,
      geoLayoutVersion: parsed.geoLayoutVersion,
      seed,
      removedVillageIds: Array.isArray(parsed.removedVillageIds)
        ? Array.from(new Set([...parsed.removedVillageIds, PEDRALVA_VILLAGE_SETTLEMENT_ID]))
        : [PEDRALVA_VILLAGE_SETTLEMENT_ID],
      preservedPlayerPieces: Array.isArray(parsed.preservedPlayerPieces)
        ? parsed.preservedPlayerPieces
        : [],
      structures: Array.isArray(parsed.structures) ? parsed.structures : [],
      paving: {
        streets: Array.isArray(parsed.paving?.streets) ? parsed.paving!.streets : [],
        plazas: Array.isArray(parsed.paving?.plazas) ? parsed.paving!.plazas : [],
      },
      operations: Array.isArray(parsed.operations) ? parsed.operations : [],
      nextOpSeq: typeof parsed.nextOpSeq === 'number' ? parsed.nextOpSeq : 1,
      flySpeedMultiplier:
        typeof parsed.flySpeedMultiplier === 'number' ? parsed.flySpeedMultiplier : 1,
      noclip: Boolean(parsed.noclip),
      cameraState: parsed.cameraState,
    };
    const { state: migratedSave, migrated } = migrateLegacyFreeBuildSave(baseSave);
    if (migrated) {
      saveFreeBuildWorldSave(migratedSave, storage);
    }
    return migratedSave;
  } catch {
    return fallback;
  }
}

export function saveFreeBuildWorldSave(
  save: FreeBuildWorldSave,
  storage: CivilizationStorageAdapter | null = getDefaultBrowserStorage(),
): boolean {
  if (!storage) return false;
  try {
    const payload: FreeBuildWorldSave = {
      ...save,
      geoLayoutVersion: save.geoLayoutVersion ?? WORLD_GEO_LAYOUT_VERSION,
    };
    storage.setItem(getFreeBuildStateKey(save.seed), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function getDefaultBrowserStorage(): CivilizationStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}
