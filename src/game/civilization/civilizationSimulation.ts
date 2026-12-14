import { CHUNK_SIZE_X, CHUNK_SIZE_Z, SEA_LEVEL, WORLD_HALF_SIZE } from '../world/worldConfig';
import type { WorldGeographicModel } from '../world/worldData';
import {
  migrateLegacy16x9CivState,
  WORLD_GEO_LAYOUT_VERSION,
} from '../world/worldGeoMigration';
import { hashSeed, mulberry32 } from '../world/prng';
import { getOrganizationArchetype } from './civilizationConfigs';
import {
  buildAncestryComposition,
  buildCulturalIdentity,
  CIVILIZATION_GENERATOR_VERSION,
  createSettlementRecord,
  generateWorldCivilizations,
} from './civilizationGenerator';
import {
  buildOrganicSectorRadii,
  buildTerritoryEnvironmentProfile,
  evaluateGeographicSite,
  sampleOrganicSectorRadius,
} from './civilizationGeography';
import { normalizeLegacyPieceId } from '../building/buildingCatalog';
import { migrateLegacyWallInstances } from '../building/connectableWall';
import { BuildingInstance } from '../building/buildingTypes';
import {
  CivilizationPointQueryResult,
  CivilizationRecord,
  CivilizationWorldState,
  LeaderProfile,
  SerializedCivilizationState,
  SettlementBuildingBlueprint,
  SettlementBuildingRole,
  SettlementRecord,
  SettlementScale,
  SimulationDetailTier,
  SocialOrganizationType,
  TerritoryZone,
  WorldHistoricalEvent,
} from './civilizationTypes';
import {
  BURGH_PERIMETER_WALLS_ENABLED,
  generateBurghPhysicalLayout,
} from './burghLayoutGenerator';
import {
  addStructureToSettlementLayout,
  SETTLEMENT_LAYOUT_VERSION,
} from './settlementLayoutGenerator';

import {
  FREE_BUILD_CIV_STORAGE_PREFIX,
  removeVillageFromWorldState,
  VillageRemovalResult,
} from '../learning/freeBuildEnvironment';
import type { WorldProfile } from '../learning/freeBuildTypes';

export interface CivilizationStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

const LEGACY_CIV_STORAGE_PREFIX = 'mythforge_world_civs_v1:';
const CIV_STORAGE_PREFIX = 'mythforge_world_civs_v2:';
const SPATIAL_CELL_SIZE = 256;

function getDefaultCivStorage(): CivilizationStorageAdapter | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function cellKey(cx: number, cz: number): number {
  return (cz + 64) * 256 + (cx + 64);
}

interface SpatialBucket {
  territoryIndices: number[];
  settlementIndices: number[];
}

export interface ChunkCivilizationHook {
  chunkX: number;
  chunkZ: number;
  controllingSocietyId: string | null;
  isContested: boolean;
  territories: TerritoryZone[];
  settlements: SettlementRecord[];
  recommendedDetailTier: SimulationDetailTier;
}

/**
 * Pure simulation, spatial indexing, emergent faction lifecycle, and persistence manager
 * for world civilizations. Completely decoupled from Three.js rendering.
 */
export class CivilizationWorldManager {
  public readonly world: WorldGeographicModel;
  public readonly worldProfile: WorldProfile;
  private readonly storage: CivilizationStorageAdapter | null;

  private state: CivilizationWorldState;
  private nextIdSeq: number;

  private societyById = new Map<string, CivilizationRecord>();
  private territoryById = new Map<string, TerritoryZone>();
  private settlementById = new Map<string, SettlementRecord>();
  private spatialBuckets = new Map<number, SpatialBucket>();

  private dirty = false;
  private accumSimSeconds = 0;
  private stateVersion = 1;

  constructor(
    world: WorldGeographicModel,
    storage: CivilizationStorageAdapter | null = getDefaultCivStorage(),
    worldProfile: WorldProfile = 'exploration',
  ) {
    this.world = world;
    this.worldProfile = worldProfile;
    this.storage = storage;

    if (this.worldProfile === 'exploration') {
      this.purgeLegacyStorageKey();
    }
    const loadedResult = this.tryReadStorageState();
    let shouldPersistInitial = false;
    if (loadedResult) {
      const { payload: loaded, migrated } = loadedResult;
      this.state = {
        version: loaded.version,
        generatorVersion: loaded.generatorVersion,
        seed: loaded.seed,
        worldYear: loaded.worldYear,
        simulationTick: loaded.simulationTick,
        societies: loaded.societies,
        territories: loaded.territories,
        settlements: loaded.settlements,
        historicalEvents: loaded.historicalEvents,
      };
      this.nextIdSeq = loaded.nextIdSeq;
      shouldPersistInitial = migrated;
    } else {
      const hadStaleEntry = this.hasStoredStateEntry();
      const generated = generateWorldCivilizations(world);
      this.state = generated.state;
      this.nextIdSeq = generated.nextIdSeq;
      shouldPersistInitial = hadStaleEntry;
    }

    this.rebuildIndices();
    if (this.worldProfile === 'exploration') {
      const pedralva = this.getSettlementById('set_pedralva_burgh');
      if (pedralva) {
        this.world.setBurghStreetAnchor(pedralva.x, pedralva.z);
      } else {
        this.world.clearBurghStreetAnchor();
      }
    }
    if (shouldPersistInitial) {
      this.saveToStorage();
    }
  }

  private hasStoredStateEntry(): boolean {
    if (!this.storage) return false;
    try {
      return this.storage.getItem(this.getStorageKey()) !== null;
    } catch {
      return false;
    }
  }

  private purgeLegacyStorageKey(): void {
    if (!this.storage) return;
    try {
      const legacyKey = `${LEGACY_CIV_STORAGE_PREFIX}${this.world.getSeed()}`;
      if (this.storage.getItem(legacyKey) !== null) {
        if (this.storage.removeItem) {
          this.storage.removeItem(legacyKey);
        } else {
          this.storage.setItem(legacyKey, '');
        }
      }
    } catch {
      // Ignore storage access restrictions
    }
  }

  public getStorageKey(): string {
    const prefix =
      this.worldProfile === 'free_build' ? FREE_BUILD_CIV_STORAGE_PREFIX : CIV_STORAGE_PREFIX;
    return `${prefix}${this.world.getSeed()}`;
  }

  /**
   * Purges generated village settlement(s) (e.g. Pedralva) cleanly from this world profile,
   * preserving non-village settlements, natural terrain, and any player-authored structures.
   */
  public removeVillageSettlements(options?: {
    targetSettlementIds?: readonly string[];
    removedTombstones?: readonly string[];
  }): VillageRemovalResult {
    const result = removeVillageFromWorldState(this.state, options);
    if (result.clearedBurghStreetAnchor) {
      this.world.clearBurghStreetAnchor();
    }
    if (result.removedSettlementIds.length > 0) {
      this.rebuildIndices();
      this.dirty = true;
      this.saveToStorage();
    }
    return result;
  }

  public getState(): Readonly<CivilizationWorldState> {
    return this.state;
  }

  public getStateVersion(): number {
    return this.stateVersion;
  }

  public getSocieties(): readonly CivilizationRecord[] {
    return this.state.societies;
  }

  public getTerritories(): readonly TerritoryZone[] {
    return this.state.territories;
  }

  public getSettlements(): readonly SettlementRecord[] {
    return this.state.settlements;
  }

  public getHistoricalEvents(): readonly WorldHistoricalEvent[] {
    return this.state.historicalEvents;
  }

  public getSocietyById(id: string): CivilizationRecord | undefined {
    return this.societyById.get(id);
  }

  public getTerritoryById(id: string): TerritoryZone | undefined {
    return this.territoryById.get(id);
  }

  public getSettlementById(id: string): SettlementRecord | undefined {
    return this.settlementById.get(id);
  }

  private allocId(prefix: string): string {
    return `${prefix}_${(this.nextIdSeq++).toString(36)}`;
  }

  private rebuildIndices(): void {
    this.stateVersion++;
    this.societyById.clear();
    this.territoryById.clear();
    this.settlementById.clear();
    this.spatialBuckets.clear();

    for (let i = 0; i < this.state.societies.length; i++) {
      const s = this.state.societies[i];
      this.societyById.set(s.id, s);
    }

    for (let i = 0; i < this.state.territories.length; i++) {
      const t = this.state.territories[i];
      this.territoryById.set(t.id, t);
      const cx0 = Math.floor(t.minX / SPATIAL_CELL_SIZE);
      const cx1 = Math.floor(t.maxX / SPATIAL_CELL_SIZE);
      const cz0 = Math.floor(t.minZ / SPATIAL_CELL_SIZE);
      const cz1 = Math.floor(t.maxZ / SPATIAL_CELL_SIZE);
      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const k = cellKey(cx, cz);
          let b = this.spatialBuckets.get(k);
          if (!b) {
            b = { territoryIndices: [], settlementIndices: [] };
            this.spatialBuckets.set(k, b);
          }
          b.territoryIndices.push(i);
        }
      }
    }

    for (let i = 0; i < this.state.settlements.length; i++) {
      const st = this.state.settlements[i];
      this.settlementById.set(st.id, st);
      const cx = Math.floor(st.x / SPATIAL_CELL_SIZE);
      const cz = Math.floor(st.z / SPATIAL_CELL_SIZE);
      const k = cellKey(cx, cz);
      let b = this.spatialBuckets.get(k);
      if (!b) {
        b = { territoryIndices: [], settlementIndices: [] };
        this.spatialBuckets.set(k, b);
      }
      b.settlementIndices.push(i);
    }
  }

  public isPointInsideTerritory(wx: number, wz: number, t: TerritoryZone): boolean {
    if (wx < t.minX || wx > t.maxX || wz < t.minZ || wz > t.maxZ) return false;
    const dx = wx - t.anchorX;
    const dz = wz - t.anchorZ;
    const dist = Math.hypot(dx, dz);
    if (dist > t.maxRadius) return false;
    const allowedR = sampleOrganicSectorRadius(t.sectorRadii, dx, dz);
    return dist <= allowedR;
  }

  /**
   * Fast spatial lookup at world coordinates `(wx, wz)`.
   * Designed for player tracking, map discovery, and chunk-streaming checks.
   */
  public queryAtPoint(wx: number, wz: number, settlementProximity = 160): CivilizationPointQueryResult {
    const cx = Math.floor(wx / SPATIAL_CELL_SIZE);
    const cz = Math.floor(wz / SPATIAL_CELL_SIZE);

    const matchingTerritories: TerritoryZone[] = [];
    const seenTer = new Set<number>();
    const nearbySettlements: SettlementRecord[] = [];
    const seenSet = new Set<number>();

    const span = Math.ceil(settlementProximity / SPATIAL_CELL_SIZE);
    for (let dzCell = -span; dzCell <= span; dzCell++) {
      for (let dxCell = -span; dxCell <= span; dxCell++) {
        const bucket = this.spatialBuckets.get(cellKey(cx + dxCell, cz + dzCell));
        if (!bucket) continue;

        if (dxCell === 0 && dzCell === 0) {
          for (let i = 0; i < bucket.territoryIndices.length; i++) {
            const tIdx = bucket.territoryIndices[i];
            if (seenTer.has(tIdx)) continue;
            seenTer.add(tIdx);
            const t = this.state.territories[tIdx];
            if (this.isPointInsideTerritory(wx, wz, t)) {
              matchingTerritories.push(t);
            }
          }
        }

        for (let i = 0; i < bucket.settlementIndices.length; i++) {
          const sIdx = bucket.settlementIndices[i];
          if (seenSet.has(sIdx)) continue;
          seenSet.add(sIdx);
          const st = this.state.settlements[sIdx];
          if (Math.hypot(wx - st.x, wz - st.z) <= settlementProximity) {
            nearbySettlements.push(st);
          }
        }
      }
    }

    const societySet = new Set<string>();
    let controllingSocietyId: string | null = null;
    let bestRank = -1;

    for (let i = 0; i < matchingTerritories.length; i++) {
      const t = matchingTerritories[i];
      societySet.add(t.ownerSocietyId);
      const rank = t.occupationType === 'core' ? 3 : t.occupationType === 'influence' ? 2 : 1;
      if (rank > bestRank) {
        bestRank = rank;
        controllingSocietyId = t.ownerSocietyId;
      }
    }

    for (let i = 0; i < nearbySettlements.length; i++) {
      societySet.add(nearbySettlements[i].societyId);
    }

    const societies: CivilizationRecord[] = [];
    for (const sid of societySet) {
      const soc = this.societyById.get(sid);
      if (soc) societies.push(soc);
    }

    const isContested =
      matchingTerritories.some((t) => t.occupationType === 'contested' || t.contestedWithSocietyIds.length > 0) ||
      new Set(matchingTerritories.map((t) => t.ownerSocietyId)).size > 1;

    return {
      x: wx,
      z: wz,
      controllingSocietyId,
      isContested,
      territories: matchingTerritories,
      societies,
      nearbySettlements,
    };
  }

  public queryInBounds(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
  ): {
    territories: TerritoryZone[];
    settlements: SettlementRecord[];
    societies: CivilizationRecord[];
  } {
    const cx0 = Math.floor(minX / SPATIAL_CELL_SIZE);
    const cx1 = Math.floor(maxX / SPATIAL_CELL_SIZE);
    const cz0 = Math.floor(minZ / SPATIAL_CELL_SIZE);
    const cz1 = Math.floor(maxZ / SPATIAL_CELL_SIZE);

    const territories: TerritoryZone[] = [];
    const settlements: SettlementRecord[] = [];
    const seenTer = new Set<number>();
    const seenSet = new Set<number>();
    const socIds = new Set<string>();

    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const b = this.spatialBuckets.get(cellKey(cx, cz));
        if (!b) continue;
        for (let i = 0; i < b.territoryIndices.length; i++) {
          const idx = b.territoryIndices[i];
          if (seenTer.has(idx)) continue;
          seenTer.add(idx);
          const t = this.state.territories[idx];
          if (t.maxX >= minX && t.minX <= maxX && t.maxZ >= minZ && t.minZ <= maxZ) {
            territories.push(t);
            socIds.add(t.ownerSocietyId);
          }
        }
        for (let i = 0; i < b.settlementIndices.length; i++) {
          const idx = b.settlementIndices[i];
          if (seenSet.has(idx)) continue;
          seenSet.add(idx);
          const st = this.state.settlements[idx];
          if (st.x >= minX && st.x <= maxX && st.z >= minZ && st.z <= maxZ) {
            settlements.push(st);
            socIds.add(st.societyId);
          }
        }
      }
    }

    const societies: CivilizationRecord[] = [];
    for (const id of socIds) {
      const s = this.societyById.get(id);
      if (s) societies.push(s);
    }

    return { territories, settlements, societies };
  }

  /**
   * Lightweight streaming hook for `ChunkStreamingManager` & future world-populating layers.
   */
  public queryForChunk(
    chunkX: number,
    chunkZ: number,
    observerX = 0,
    observerZ = 0,
  ): ChunkCivilizationHook {
    const minX = chunkX * CHUNK_SIZE_X;
    const minZ = chunkZ * CHUNK_SIZE_Z;
    const centerX = minX + CHUNK_SIZE_X * 0.5;
    const centerZ = minZ + CHUNK_SIZE_Z * 0.5;
    const point = this.queryAtPoint(centerX, centerZ, CHUNK_SIZE_X * 2);
    return {
      chunkX,
      chunkZ,
      controllingSocietyId: point.controllingSocietyId,
      isContested: point.isContested,
      territories: point.territories,
      settlements: point.nearbySettlements,
      recommendedDetailTier: this.resolveDistanceTier(centerX, centerZ, observerX, observerZ),
    };
  }

  public resolveDistanceTier(
    x: number,
    z: number,
    observerX: number,
    observerZ: number,
  ): SimulationDetailTier {
    const d = Math.hypot(x - observerX, z - observerZ);
    if (d <= 950) return 'detailed';
    if (d <= 2200) return 'regional';
    return 'macro';
  }

  /**
   * Advances hybrid simulation at an ultra-lightweight macro cadence without spawning 3D NPCs.
   * Updates per-society simulation detail tier relative to observer position and nudges
   * settlement growth/resources cleanly.
   */
  public stepHybridSimulation(dtSeconds: number, observerX: number, observerZ: number): boolean {
    this.accumSimSeconds += dtSeconds;
    if (this.accumSimSeconds < 2.0) return false;
    this.accumSimSeconds = 0;

    this.state.simulationTick += 1;
    if (this.state.simulationTick % 30 === 0) {
      this.state.worldYear += 1;
    }

    for (let i = 0; i < this.state.societies.length; i++) {
      const soc = this.state.societies[i];
      if (soc.status === 'dissolved') continue;

      const primaryTer = this.territoryById.get(soc.territoryIds[0]);
      const tier = primaryTer
        ? this.resolveDistanceTier(primaryTer.anchorX, primaryTer.anchorZ, observerX, observerZ)
        : 'macro';
      soc.detailTier = tier;
      soc.lastSimulatedTick = this.state.simulationTick;

      // Detailed societies near player update settlement vitality smoothly; distant ones stay ultra-cheap
      if (tier === 'detailed' || this.state.simulationTick % 4 === 0) {
        let totalPop = 0;
        for (let j = 0; j < soc.settlementIds.length; j++) {
          const st = this.settlementById.get(soc.settlementIds[j]);
          if (!st) continue;
          if (st.lifecycleState === 'growing' && st.population < st.housingCapacity) {
            st.population += Math.max(1, Math.round(st.population * 0.002));
          }
          totalPop += st.population;
        }
        if (totalPop > 0) soc.estimatedPopulation = totalPop;
      }
    }

    this.dirty = true;
    return true;
  }

  /**
   * Spawns a new emergent smaller society/group (e.g., pioneer camp, frontier band, or schism faction)
   * grounded cleanly in real geography at `(worldX, worldZ)`.
   */
  public spawnEmergentFaction(input: {
    x: number;
    z: number;
    organizationType?: SocialOrganizationType;
    name?: string;
    parentSocietyId?: string;
    occupationType?: TerritoryZone['occupationType'];
    settlementScale?: SettlementScale;
    reasonSummary?: string;
  }): CivilizationRecord | null {
    const site = evaluateGeographicSite(this.world, input.x, input.z);
    if (site.geo.isOcean || site.water.hasWater || site.livabilityScore < 0.14) {
      return null;
    }

    const rng = mulberry32(
      hashSeed(`${this.world.getSeed()}_emergent_${this.nextIdSeq}_${Math.round(input.x)}_${Math.round(input.z)}`),
    );

    const orgType: SocialOrganizationType = input.organizationType ?? 'community';
    const arch = getOrganizationArchetype(orgType);
    const socId = this.allocId('soc');
    const culture = buildCulturalIdentity(site, this.allocId('cul'), rng);
    const ancestry = buildAncestryComposition(site, rng);

    const socName = input.name?.trim() || `${culture.name.replace('Tradição ', '')} Livre`;
    const terId = this.allocId('ter');
    const setId = this.allocId('set');

    const radius = Math.round(Math.min(200, arch.baseTerritoryRadius * 0.68));
    const sectorRadii = buildOrganicSectorRadii(
      this.world,
      site.x,
      site.z,
      radius,
      culture.environmentRelation === 'maritime',
    );
    const maxR = Math.max(...sectorRadii);

    const scale: SettlementScale =
      input.settlementScale ??
      (orgType === 'nomadic' || orgType === 'tribe' ? 'camp' : 'village');
    const pop = Math.max(24, Math.round(45 + site.livabilityScore * 90));

    const settlement = createSettlementRecord({
      world: this.world,
      id: setId,
      societyId: socId,
      territoryId: terId,
      name: `Vanguarda de ${socName.split(' ')[0]}`,
      scale,
      isCapital: true,
      site,
      population: pop,
      foundedTick: this.state.simulationTick,
      society: {
        id: socId,
        organizationType: orgType,
        culturalIdentity: culture,
        arcaneKnowledge: [],
      },
    });

    const territory: TerritoryZone = {
      id: terId,
      ownerSocietyId: socId,
      name: `Área de ${settlement.name}`,
      occupationType:
        input.occupationType ?? (orgType === 'nomadic' ? 'temporary_presence' : 'core'),
      continentIndex: site.continentIndex,
      anchorX: Math.round(site.x),
      anchorZ: Math.round(site.z),
      sectorRadii,
      maxRadius: maxR,
      minX: Math.round(site.x - maxR),
      maxX: Math.round(site.x + maxR),
      minZ: Math.round(site.z - maxR),
      maxZ: Math.round(site.z + maxR),
      settlementIds: [setId],
      knownResources: { ...site.resourceProfile },
      environment: buildTerritoryEnvironmentProfile(site),
      contestedWithSocietyIds: [],
      strategicValue: Number((site.livabilityScore * 0.7).toFixed(2)),
      stability: 0.52,
    };

    const leaderId = this.allocId('ldr');
    const elderId = this.allocId('ldr');
    const leaders: LeaderProfile[] = [
      {
        id: leaderId,
        name: `${culture.phoneticRoots[0] ?? 'Val'}en`,
        title: orgType === 'nomadic' ? 'Condutor Emergente' : 'Porta-Voz Fundador',
        role: 'supreme_leader',
        age: 31,
        tenureYears: 0,
        ancestryId: ancestry[0]?.ancestryId ?? 'hearth_folk',
        traits: ['pioneiro', 'adaptável'],
        legitimacy: 0.62,
        competence: 0.68,
        authorityScore: 0.64,
      },
      {
        id: elderId,
        name: `${culture.phoneticRoots[1] ?? 'Kor'}ia`,
        title: 'Conselheiro de Vigília',
        role: 'council_elder',
        age: 39,
        tenureYears: 0,
        ancestryId: ancestry[0]?.ancestryId ?? 'hearth_folk',
        traits: ['cauteloso'],
        legitimacy: 0.56,
        competence: 0.6,
        authorityScore: 0.5,
      },
    ];

    const emergentSociety: CivilizationRecord = {
      id: socId,
      name: socName,
      originKind: 'emergent',
      status: orgType === 'nomadic' ? 'migrating' : 'active',
      foundedYear: this.state.worldYear,
      originSummary:
        input.reasonSummary ??
        `Grupo emergente formado em ${site.continentName ?? 'fronteira costeira'} a partir de pioneiros locais.`,
      organizationType: orgType,
      culturalIdentity: culture,
      ancestryComposition: ancestry,
      estimatedPopulation: pop,
      cohesion: 0.56,
      autonomyDemand: Number(arch.governanceRules.localAutonomy.toFixed(2)),
      expansionTendency: 0.32,
      survivalResources: { ...site.resourceProfile },
      technologies: ['acampamento_avançado', 'coleta_regional'],
      arcaneKnowledge: [],
      leadership: {
        organizationType: orgType,
        supremeLeaderId: leaderId,
        councilMemberIds: [elderId],
        governorAssignments: [],
        succession: {
          primaryRule: arch.successionModes[0] ?? 'elective',
          fallbackRule: 'merit',
          designatedHeirIds: [elderId],
          councilInfluence: 0.72,
          fragmentationRisk: 0.25,
        },
      },
      leaders,
      territoryIds: [terId],
      settlementIds: [setId],
      relations: input.parentSocietyId
        ? [
            {
              targetSocietyId: input.parentSocietyId,
              stance: 'cautious',
              trustScore: -0.1,
              borderFriction: 0.35,
              reasonSummary: 'Desdobramento ou cisão recente da sociedade matriz.',
            },
          ]
        : [],
      detailTier: 'regional',
      lastSimulatedTick: this.state.simulationTick,
      parentSocietyId: input.parentSocietyId,
    };

    this.state.societies.push(emergentSociety);
    this.state.territories.push(territory);
    this.state.settlements.push(settlement);
    this.state.historicalEvents.push({
      id: this.allocId('evt'),
      tick: this.state.simulationTick,
      year: this.state.worldYear,
      type: 'emergent_group_formed',
      primarySocietyId: socId,
      secondarySocietyId: input.parentSocietyId,
      territoryId: terId,
      settlementId: setId,
      x: settlement.x,
      z: settlement.z,
      summary: `${socName} emergiu como nova sociedade (${arch.displayName}) em ${settlement.name}.`,
    });

    this.rebuildIndices();
    this.dirty = true;
    return emergentSociety;
  }

  /**
   * Resolves a leader succession event for a society following its configured succession rule
   * and evaluates `fragmentationRisk` (capable of causing a real schism / emergent faction).
   */
  public triggerLeaderSuccession(
    societyId: string,
    forceSchism = false,
  ): { newLeader: LeaderProfile | null; splinterSociety: CivilizationRecord | null } {
    const soc = this.societyById.get(societyId);
    if (!soc || soc.leaders.length === 0) {
      return { newLeader: null, splinterSociety: null };
    }

    const prevLeaderId = soc.leadership.supremeLeaderId;
    const candidates = soc.leaders.filter((l) => l.id !== prevLeaderId);
    let chosen: LeaderProfile | null = null;

    if (candidates.length > 0) {
      const rule = soc.leadership.succession.primaryRule;
      const sorted = [...candidates];
      if (rule === 'merit' || rule === 'elective') {
        sorted.sort((a, b) => b.competence - a.competence);
      } else if (rule === 'charismatic_claim') {
        sorted.sort((a, b) => b.authorityScore - a.authorityScore);
      } else {
        sorted.sort((a, b) => b.legitimacy - a.legitimacy);
      }
      chosen = sorted[0];
    } else {
      const freshId = this.allocId('ldr');
      chosen = {
        id: freshId,
        name: `${soc.culturalIdentity.phoneticRoots[0] ?? 'Thal'}or`,
        title: 'Sucessor Regente',
        role: 'supreme_leader',
        age: 34,
        tenureYears: 0,
        ancestryId: soc.ancestryComposition[0]?.ancestryId ?? 'hearth_folk',
        traits: ['pragmático'],
        legitimacy: 0.55,
        competence: 0.62,
        authorityScore: 0.6,
      };
      soc.leaders.push(chosen);
    }

    chosen.role = 'supreme_leader';
    chosen.legitimacy = Number(Math.max(0.42, chosen.legitimacy * 0.92).toFixed(2));
    soc.leadership.supremeLeaderId = chosen.id;
    soc.leaders = soc.leaders.filter((l) => l.id !== prevLeaderId);
    soc.leadership.councilMemberIds = soc.leaders
      .filter((l) => l.id !== chosen!.id)
      .map((l) => l.id);

    const primarySet = this.settlementById.get(soc.settlementIds[0]);
    this.state.historicalEvents.push({
      id: this.allocId('evt'),
      tick: this.state.simulationTick,
      year: this.state.worldYear,
      type: 'leader_succession',
      primarySocietyId: soc.id,
      settlementId: primarySet?.id,
      x: primarySet?.x ?? 0,
      z: primarySet?.z ?? 0,
      summary: `${chosen.name} assumiu a liderança de ${soc.name} via regra ${soc.leadership.succession.primaryRule}.`,
    });

    let splinterSociety: CivilizationRecord | null = null;
    if (forceSchism || (soc.cohesion < 0.45 && soc.settlementIds.length > 1)) {
      const lastSet = this.settlementById.get(soc.settlementIds[soc.settlementIds.length - 1]);
      const baseX = lastSet ? lastSet.x + 120 : (primarySet?.x ?? 0) + 180;
      const baseZ = lastSet ? lastSet.z + 90 : (primarySet?.z ?? 0) + 140;
      splinterSociety = this.spawnEmergentFaction({
        x: Math.max(-WORLD_HALF_SIZE + 64, Math.min(WORLD_HALF_SIZE - 64, baseX)),
        z: Math.max(-WORLD_HALF_SIZE + 64, Math.min(WORLD_HALF_SIZE - 64, baseZ)),
        organizationType: soc.organizationType === 'empire' ? 'kingdom' : 'community',
        parentSocietyId: soc.id,
        reasonSummary: `Cisão ocorrida durante a sucessão de ${soc.name}.`,
      });
      if (splinterSociety) {
        soc.status = 'fragmented';
        soc.cohesion = Number(Math.max(0.25, soc.cohesion - 0.14).toFixed(2));
        this.state.historicalEvents.push({
          id: this.allocId('evt'),
          tick: this.state.simulationTick,
          year: this.state.worldYear,
          type: 'schism_fragmentation',
          primarySocietyId: soc.id,
          secondarySocietyId: splinterSociety.id,
          x: baseX,
          z: baseZ,
          summary: `${splinterSociety.name} separou-se de ${soc.name} após disputa sucessória.`,
        });
      }
    }

    this.dirty = true;
    this.stateVersion++;
    return { newLeader: chosen, splinterSociety };
  }

  /**
   * Checks whether a world coordinate `(wx, wz)` lies inside any generated settlement
   * building plaza, building footprint, or traced road clearing so trees/rocks/shrubs do not spawn inside structures.
   */
  public isPointExcludedForVegetation(wx: number, wz: number, isGroundcover = false): boolean {
    const res = this.queryAtPoint(wx, wz, 280);
    if (res.nearbySettlements.length === 0) return false;
    for (let i = 0; i < res.nearbySettlements.length; i++) {
      const st = res.nearbySettlements[i];
      if (!st.physicalLayout) continue;
      const zones = st.physicalLayout.vegetationExclusions;
      for (let j = 0; j < zones.length; j++) {
        const z = zones[j];
        if (isGroundcover && !z.excludeGroundcover) continue;
        const dx = wx - z.x;
        const dz = wz - z.z;
        if (dx * dx + dz * dz <= z.radius * z.radius) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Persists door open/closed state changes on any settlement structural door.
   */
  public setSettlementDoorState(settlementId: string, pieceId: string, isOpen: boolean): boolean {
    const st = this.settlementById.get(settlementId);
    if (!st?.physicalLayout) return false;

    for (const bp of st.physicalLayout.buildings) {
      for (const piece of bp.structuralPieces) {
        if (piece.id === pieceId) {
          piece.isOpen = isOpen;
          this.dirty = true;
          return true;
        }
      }
    }
    if (st.physicalLayout.extraPlayerPieces) {
      for (const piece of st.physicalLayout.extraPlayerPieces) {
        if (piece.id === pieceId) {
          piece.isOpen = isOpen;
          this.dirty = true;
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Records removal of a settlement structural piece (or extra player piece attached to a settlement)
   * so deletions survive save and reload.
   */
  public markSettlementPieceRemoved(settlementId: string, pieceId: string): boolean {
    const st = this.settlementById.get(settlementId);
    if (!st?.physicalLayout) return false;

    for (const bp of st.physicalLayout.buildings) {
      const idx = bp.structuralPieces.findIndex((p) => p.id === pieceId);
      if (idx >= 0) {
        bp.structuralPieces.splice(idx, 1);
        if (bp.structuralPieces.length === 0 && bp.architecturalProps.length === 0) {
          bp.state = 'demolished';
        }
        st.physicalLayout.revision += 1;
        this.dirty = true;
        return true;
      }
    }

    if (st.physicalLayout.extraPlayerPieces) {
      const idx = st.physicalLayout.extraPlayerPieces.findIndex((p) => p.id === pieceId);
      if (idx >= 0) {
        st.physicalLayout.extraPlayerPieces.splice(idx, 1);
        st.physicalLayout.revision += 1;
        this.dirty = true;
        return true;
      }
    }
    return false;
  }

  /**
   * Associates a player-placed modular building piece within a settlement perimeter
   * so player extensions to towns/villages persist cleanly alongside settlement architecture.
   */
  public attachPlayerStructureToNearestSettlement(
    instance: BuildingInstance,
    maxDist = 96,
  ): string | null {
    const near = this.queryAtPoint(instance.position.x, instance.position.z, maxDist).nearbySettlements;
    if (near.length === 0) return null;

    let closest = near[0];
    let bestD = Math.hypot(instance.position.x - closest.x, instance.position.z - closest.z);
    for (let i = 1; i < near.length; i++) {
      const d = Math.hypot(instance.position.x - near[i].x, instance.position.z - near[i].z);
      if (d < bestD) {
        bestD = d;
        closest = near[i];
      }
    }

    if (!closest.physicalLayout) return null;
    if (!closest.physicalLayout.extraPlayerPieces) {
      closest.physicalLayout.extraPlayerPieces = [];
    }
    const storedCopy: BuildingInstance = {
      ...instance,
      position: { ...instance.position },
      connections: [...instance.connections],
      settlementId: closest.id,
    };
    closest.physicalLayout.extraPlayerPieces.push(storedCopy);
    instance.settlementId = closest.id;
    this.dirty = true;
    return closest.id;
  }

  /**
   * Evolution API (Requirement 7): Dynamically constructs a new modular building inside an
   * established or emergent settlement, updating roads, vegetation exclusions, revision counter,
   * and society capacity/defense metrics.
   */
  public expandSettlement(
    settlementId: string,
    role: Extract<SettlementBuildingRole, 'dwelling' | 'granary' | 'workshop' | 'watchtower' | 'civic_hall' | 'identity_monument'>,
    options?: {
      origin?: 'evolved' | 'player';
      label?: string;
      twoStory?: boolean;
      recordEvent?: boolean;
    },
  ): SettlementBuildingBlueprint | null {
    const settlement = this.settlementById.get(settlementId);
    if (!settlement) return null;
    const society = this.societyById.get(settlement.societyId);
    if (!society) return null;

    const blueprint = addStructureToSettlementLayout(this.world, settlement, society, role, options);
    if (!blueprint) return null;

    if (options?.recordEvent !== false) {
      this.state.historicalEvents.push({
        id: this.allocId('evt'),
        tick: this.state.simulationTick,
        year: this.state.worldYear,
        type: 'settlement_growth',
        primarySocietyId: society.id,
        territoryId: settlement.territoryId,
        settlementId: settlement.id,
        x: blueprint.centerX,
        z: blueprint.centerZ,
        summary: `${settlement.name} ergueu nova estrutura: ${blueprint.label}.`,
      });
    }

    this.stateVersion++;
    this.dirty = true;
    return blueprint;
  }

  public exportSerializedState(): SerializedCivilizationState {
    return {
      version: 1,
      geoLayoutVersion: WORLD_GEO_LAYOUT_VERSION,
      generatorVersion: CIVILIZATION_GENERATOR_VERSION,
      seed: this.world.getSeed(),
      worldYear: this.state.worldYear,
      simulationTick: this.state.simulationTick,
      nextIdSeq: this.nextIdSeq,
      societies: JSON.parse(JSON.stringify(this.state.societies)) as CivilizationRecord[],
      territories: JSON.parse(JSON.stringify(this.state.territories)) as TerritoryZone[],
      settlements: JSON.parse(JSON.stringify(this.state.settlements)) as SettlementRecord[],
      historicalEvents: JSON.parse(
        JSON.stringify(this.state.historicalEvents),
      ) as WorldHistoricalEvent[],
    };
  }

  public importSerializedState(payload: SerializedCivilizationState): boolean {
    if (
      !payload ||
      payload.version !== 1 ||
      payload.seed !== this.world.getSeed() ||
      !Array.isArray(payload.societies) ||
      !Array.isArray(payload.territories) ||
      !Array.isArray(payload.settlements) ||
      payload.settlements.some((s) => !s.physicalLayout || !Array.isArray(s.physicalLayout.buildings))
    ) {
      return false;
    }

    const { state: geoMigrated } = migrateLegacy16x9CivState(payload, this.world);

    this.state = {
      version: geoMigrated.version,
      generatorVersion: geoMigrated.generatorVersion ?? CIVILIZATION_GENERATOR_VERSION,
      seed: geoMigrated.seed,
      worldYear: geoMigrated.worldYear ?? 1,
      simulationTick: geoMigrated.simulationTick ?? 0,
      societies: geoMigrated.societies,
      territories: geoMigrated.territories,
      settlements: geoMigrated.settlements.map((s) =>
        this.upgradeSettlementLayoutIfNeeded(s, geoMigrated.societies).settlement,
      ),
      historicalEvents: Array.isArray(geoMigrated.historicalEvents) ? geoMigrated.historicalEvents : [],
    };
    this.nextIdSeq = typeof geoMigrated.nextIdSeq === 'number' ? geoMigrated.nextIdSeq : 1000;
    this.rebuildIndices();
    this.dirty = false;
    return true;
  }

  private isFortifiedWallBlueprint(bp: SettlementBuildingBlueprint): boolean {
    return (
      bp.role === 'wall_segment' &&
      bp.structuralPieces.some(
        (p) =>
          p.pieceId === 'foundation_bastion' ||
          p.pieceId === 'wall_fortress_tall' ||
          p.pieceId === 'wall_battlement' ||
          p.pieceId === 'wall_connectable',
      )
    );
  }

  private isPerimeterWallPieceId(pieceId: string): boolean {
    return (
      pieceId === 'wall_connectable' ||
      pieceId === 'wall_battlement' ||
      pieceId === 'wall_fortress_tall'
    );
  }

  private stripBurghPerimeterWalls(settlement: SettlementRecord): boolean {
    const layout = settlement.physicalLayout;
    const removedPieceIds = new Set<string>();
    const keptBuildings: SettlementBuildingBlueprint[] = [];
    let changed = false;

    for (const bp of layout.buildings) {
      const isWallBlueprint =
        bp.role === 'wall_segment' ||
        (bp.structuralPieces.length > 0 &&
          bp.structuralPieces.every((p) => this.isPerimeterWallPieceId(p.pieceId as string)));
      if (isWallBlueprint) {
        for (const p of bp.structuralPieces) {
          removedPieceIds.add(p.id);
        }
        changed = true;
        continue;
      }

      const filtered = bp.structuralPieces.filter((p) => {
        if (this.isPerimeterWallPieceId(p.pieceId as string)) {
          removedPieceIds.add(p.id);
          return false;
        }
        return true;
      });
      if (filtered.length !== bp.structuralPieces.length) {
        bp.structuralPieces = filtered;
        changed = true;
      }
      keptBuildings.push(bp);
    }

    if (changed) {
      layout.buildings = keptBuildings;
    }

    if (removedPieceIds.size > 0) {
      for (const bp of layout.buildings) {
        for (const piece of bp.structuralPieces) {
          if (!Array.isArray(piece.connections) || piece.connections.length === 0) continue;
          const pruned = piece.connections.filter((id) => !removedPieceIds.has(id));
          if (pruned.length !== piece.connections.length) {
            piece.connections = pruned;
          }
        }
      }
      if (layout.extraPlayerPieces) {
        for (const piece of layout.extraPlayerPieces) {
          if (!Array.isArray(piece.connections) || piece.connections.length === 0) continue;
          const pruned = piece.connections.filter((id) => !removedPieceIds.has(id));
          if (pruned.length !== piece.connections.length) {
            piece.connections = pruned;
          }
        }
      }
    }

    return changed;
  }

  private upgradeSettlementLayoutIfNeeded(
    settlement: SettlementRecord,
    societies: readonly CivilizationRecord[],
  ): { settlement: SettlementRecord; migrated: boolean } {
    let migrated = false;
    let revisionBumped = false;
    const layout = settlement.physicalLayout;
    const isBurgh =
      settlement.id === 'set_pedralva_burgh' ||
      settlement.id === 'set_reference_city' ||
      (settlement.scale === 'city' && settlement.isCapital);

    if (layout.version < SETTLEMENT_LAYOUT_VERSION) {
      if (isBurgh) {
        const society = societies.find((c) => c.id === settlement.societyId);
        if (society) {
          const fresh = generateBurghPhysicalLayout(
            this.world,
            settlement,
            society,
            layout.revision ?? 1,
          );
          if (BURGH_PERIMETER_WALLS_ENABLED) {
            const freshFortifiedById = new Map<string, SettlementBuildingBlueprint>();
            const freshFortifiedByLabel = new Map<string, SettlementBuildingBlueprint>();
            for (const bp of fresh.buildings) {
              if (!this.isFortifiedWallBlueprint(bp)) continue;
              freshFortifiedById.set(bp.id, bp);
              freshFortifiedByLabel.set(bp.label, bp);
            }
            layout.buildings = layout.buildings.map((bp) => {
              if (!this.isFortifiedWallBlueprint(bp)) return bp;
              return freshFortifiedById.get(bp.id) ?? freshFortifiedByLabel.get(bp.label) ?? bp;
            });
          }
          layout.roads = fresh.roads;
          layout.lanterns = fresh.lanterns;
          layout.walkableSurfaces = fresh.walkableSurfaces;
          layout.vegetationExclusions = fresh.vegetationExclusions;
        }
      }
      layout.version = SETTLEMENT_LAYOUT_VERSION;
      layout.revision = (layout.revision ?? 1) + 1;
      revisionBumped = true;
      migrated = true;
    }

    if (isBurgh && !BURGH_PERIMETER_WALLS_ENABLED) {
      const stripped = this.stripBurghPerimeterWalls(settlement);
      if (stripped) {
        if (!revisionBumped) {
          layout.revision = (layout.revision ?? 1) + 1;
        }
        migrated = true;
      }
    }

    const piecesMigrated = this.normalizeSettlementPieces(settlement);
    return { settlement, migrated: migrated || piecesMigrated };
  }

  private normalizeSettlementPieces(settlement: SettlementRecord): boolean {
    let changed = false;
    for (const bp of settlement.physicalLayout.buildings) {
      const prev = bp.structuralPieces;
      const next = migrateLegacyWallInstances(prev);
      if (next.length !== prev.length || next.some((p, idx) => p !== prev[idx])) {
        changed = true;
      }
      for (const piece of next) {
        const normalized = normalizeLegacyPieceId(piece.pieceId as string);
        if (normalized !== piece.pieceId) {
          piece.pieceId = normalized;
          changed = true;
        }
      }
      bp.structuralPieces = next;
    }
    if (settlement.physicalLayout.extraPlayerPieces) {
      const prev = settlement.physicalLayout.extraPlayerPieces;
      const next = migrateLegacyWallInstances(prev);
      if (next.length !== prev.length || next.some((p, idx) => p !== prev[idx])) {
        changed = true;
      }
      for (const piece of next) {
        const normalized = normalizeLegacyPieceId(piece.pieceId as string);
        if (normalized !== piece.pieceId) {
          piece.pieceId = normalized;
          changed = true;
        }
      }
      settlement.physicalLayout.extraPlayerPieces = next;
    }
    return changed;
  }

  public saveToStorage(storageOverride: CivilizationStorageAdapter | null = this.storage): boolean {
    if (!storageOverride) return false;
    try {
      const payload = this.exportSerializedState();
      storageOverride.setItem(this.getStorageKey(), JSON.stringify(payload));
      this.dirty = false;
      return true;
    } catch {
      return false;
    }
  }

  public flushPersistence(): void {
    if (this.dirty) {
      this.saveToStorage();
    }
  }

  private tryReadStorageState(): { payload: SerializedCivilizationState; migrated: boolean } | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.getStorageKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SerializedCivilizationState;
      if (
        !parsed ||
        parsed.version !== 1 ||
        parsed.generatorVersion !== CIVILIZATION_GENERATOR_VERSION ||
        parsed.seed !== this.world.getSeed() ||
        !Array.isArray(parsed.societies) ||
        !Array.isArray(parsed.settlements)
      ) {
        return null;
      }
      const geoRes = migrateLegacy16x9CivState(parsed, this.world);
      const effectiveParsed = geoRes.state;
      let migrated = geoRes.migrated;

      const seenSettlementIds = new Set<string>();
      for (const s of effectiveParsed.settlements) {
        if (!s || typeof s.id !== 'string' || seenSettlementIds.has(s.id)) {
          return null;
        }
        seenSettlementIds.add(s.id);
        if (
          typeof s.x !== 'number' ||
          !Number.isFinite(s.x) ||
          typeof s.z !== 'number' ||
          !Number.isFinite(s.z) ||
          !s.physicalLayout ||
          typeof s.physicalLayout.version !== 'number' ||
          s.physicalLayout.version > SETTLEMENT_LAYOUT_VERSION ||
          !Array.isArray(s.physicalLayout.buildings)
        ) {
          return null;
        }
        const geo = this.world.sampleAt(s.x, s.z);
        const water = this.world.sampleWaterAt(s.x, s.z, 0, geo.elevation);
        if (geo.isOcean || water.hasWater || geo.elevation < SEA_LEVEL + 0.5) {
          return null;
        }
      }
      effectiveParsed.settlements = effectiveParsed.settlements.map((s) => {
        const res = this.upgradeSettlementLayoutIfNeeded(s, effectiveParsed.societies);
        if (res.migrated) migrated = true;
        return res.settlement;
      });
      return { payload: effectiveParsed, migrated };
    } catch {
      return null;
    }
  }
}
