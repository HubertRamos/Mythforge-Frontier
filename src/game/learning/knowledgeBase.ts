import { CivilizationStorageAdapter } from '../civilization/civilizationSimulation';
import {
  FREE_BUILD_KNOWLEDGE_STORAGE_KEY,
  getDefaultBrowserStorage,
} from './freeBuildEnvironment';
import {
  ArchitecturalKnowledgeStore,
  LearnedArchitecturalBlueprint,
  LearnedNeighborhoodPattern,
  UrbanLotKnowledge,
  UrbanPlazaKnowledge,
  UrbanStreetKnowledge,
  UrbanisticKnowledgeStore,
} from './freeBuildTypes';
import { extractArchitecturalPatternFromBlueprint } from './urbanAnalyzer';

export interface SerializedLearningKnowledge {
  version: 1;
  architectural: ArchitecturalKnowledgeStore;
  urbanistic: UrbanisticKnowledgeStore;
}

export function createEmptyArchitecturalStore(): ArchitecturalKnowledgeStore {
  return {
    version: 1,
    blueprints: [],
    patterns: [],
    connectionFrequencies: {},
    evolutionLog: [],
  };
}

export function createEmptyUrbanisticStore(): UrbanisticKnowledgeStore {
  return {
    version: 1,
    streets: [],
    plazas: [],
    lots: [],
    neighborhoodPatterns: [],
    alleyCorridorCount: 0,
    evolutionLog: [],
  };
}

/**
 * Manages the separated Architectural Knowledge and Urbanistic Knowledge repositories.
 * All permanent architectural blueprints and neighborhood patterns are explicitly registered
 * by the player (never silently promoted as authoritative urban doctrine).
 */
export class CivilizationKnowledgeBase {
  private architectural: ArchitecturalKnowledgeStore;
  private urbanistic: UrbanisticKnowledgeStore;
  private readonly storage: CivilizationStorageAdapter | null;
  private versionCounter = 1;

  constructor(storage: CivilizationStorageAdapter | null = getDefaultBrowserStorage()) {
    this.storage = storage;
    this.architectural = createEmptyArchitecturalStore();
    this.urbanistic = createEmptyUrbanisticStore();
    this.load();
  }

  public getVersion(): number {
    return this.versionCounter;
  }

  public getArchitecturalKnowledge(): Readonly<ArchitecturalKnowledgeStore> {
    return this.architectural;
  }

  public getUrbanisticKnowledge(): Readonly<UrbanisticKnowledgeStore> {
    return this.urbanistic;
  }

  public getBlueprintById(id: string): LearnedArchitecturalBlueprint | undefined {
    return this.architectural.blueprints.find((b) => b.id === id);
  }

  /**
   * Registers or updates a player-approved Architectural Blueprint, updating pattern frequencies,
   * observed connection rules, and the architectural evolution log.
   */
  public registerArchitecturalBlueprint(bp: LearnedArchitecturalBlueprint): void {
    const existingIdx = this.architectural.blueprints.findIndex((b) => b.id === bp.id);
    const isUpdate = existingIdx >= 0;
    if (isUpdate) {
      this.architectural.blueprints[existingIdx] = bp;
    } else {
      this.architectural.blueprints.unshift(bp);
    }

    // Update connection frequency table
    const byLocal = new Map(bp.pieces.map((p) => [p.localId, p.pieceId]));
    for (const p of bp.pieces) {
      for (const cid of p.connections) {
        const target = byLocal.get(cid);
        if (!target) continue;
        const pairKey = p.pieceId <= target ? `${p.pieceId} <-> ${target}` : `${target} <-> ${p.pieceId}`;
        this.architectural.connectionFrequencies[pairKey] =
          (this.architectural.connectionFrequencies[pairKey] ?? 0) + 1;
      }
    }

    // Extract or increment matching architectural pattern
    const extracted = extractArchitecturalPatternFromBlueprint(bp);
    const patIdx = this.architectural.patterns.findIndex(
      (pt) => pt.signature === extracted.signature,
    );
    if (patIdx >= 0) {
      const prev = this.architectural.patterns[patIdx];
      this.architectural.patterns[patIdx] = {
        ...extracted,
        id: prev.id,
        observedCount: prev.observedCount + 1,
      };
    } else {
      this.architectural.patterns.unshift(extracted);
    }

    this.architectural.evolutionLog.unshift({
      id: `evo_arch_${Date.now()}_${this.architectural.evolutionLog.length + 1}`,
      timestamp: Date.now(),
      domain: 'architectural',
      action: isUpdate ? 'updated' : 'registered',
      targetId: bp.id,
      summary: `${isUpdate ? 'Atualizou' : 'Registrou'} obra "${bp.name}" (${bp.category}, ${bp.structural.pieceCount} peças, ${bp.structural.floorCount} pav.)`,
    });
    if (this.architectural.evolutionLog.length > 100) {
      this.architectural.evolutionLog.length = 100;
    }

    this.versionCounter++;
    this.save();
  }

  public deleteBlueprint(id: string): boolean {
    const prevLen = this.architectural.blueprints.length;
    this.architectural.blueprints = this.architectural.blueprints.filter((b) => b.id !== id);
    if (this.architectural.blueprints.length !== prevLen) {
      this.versionCounter++;
      this.save();
      return true;
    }
    return false;
  }

  /**
   * Synchronizes observed urban layout metrics (streets, plazas, lots, alleys) into the
   * Urbanistic Knowledge Store without modifying Architectural Blueprints.
   */
  public syncObservedUrbanLayout(data: {
    streets: UrbanStreetKnowledge[];
    plazas: UrbanPlazaKnowledge[];
    lots: UrbanLotKnowledge[];
    alleyCorridorCount: number;
  }): void {
    this.urbanistic.streets = data.streets;
    this.urbanistic.plazas = data.plazas;
    this.urbanistic.lots = data.lots;
    this.urbanistic.alleyCorridorCount = data.alleyCorridorCount;
    this.versionCounter++;
    this.save();
  }

  /**
   * Registers a player-confirmed Neighborhood / District Pattern into Urbanistic Knowledge.
   */
  public registerNeighborhoodPattern(pattern: LearnedNeighborhoodPattern): void {
    const existingIdx = this.urbanistic.neighborhoodPatterns.findIndex((p) => p.id === pattern.id);
    const isUpdate = existingIdx >= 0;
    if (isUpdate) {
      this.urbanistic.neighborhoodPatterns[existingIdx] = pattern;
    } else {
      this.urbanistic.neighborhoodPatterns.unshift(pattern);
    }

    this.urbanistic.evolutionLog.unshift({
      id: `evo_urb_${Date.now()}_${this.urbanistic.evolutionLog.length + 1}`,
      timestamp: Date.now(),
      domain: 'urbanistic',
      action: 'registered',
      targetId: pattern.id,
      summary: `Registrou padrão de bairro "${pattern.name}" (${pattern.buildingCount} edificações, ${pattern.streetIds.length} ruas)`,
    });
    if (this.urbanistic.evolutionLog.length > 100) {
      this.urbanistic.evolutionLog.length = 100;
    }

    this.versionCounter++;
    this.save();
  }

  public deleteNeighborhoodPattern(id: string): boolean {
    const prevLen = this.urbanistic.neighborhoodPatterns.length;
    this.urbanistic.neighborhoodPatterns = this.urbanistic.neighborhoodPatterns.filter(
      (p) => p.id !== id,
    );
    if (this.urbanistic.neighborhoodPatterns.length !== prevLen) {
      this.versionCounter++;
      this.save();
      return true;
    }
    return false;
  }

  public save(): boolean {
    if (!this.storage) return false;
    try {
      const payload: SerializedLearningKnowledge = {
        version: 1,
        architectural: this.architectural,
        urbanistic: this.urbanistic,
      };
      this.storage.setItem(FREE_BUILD_KNOWLEDGE_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public load(): boolean {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(FREE_BUILD_KNOWLEDGE_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<SerializedLearningKnowledge>;
      if (!parsed || parsed.version !== 1) return false;
      if (parsed.architectural) {
        this.architectural = {
          version: 1,
          blueprints: Array.isArray(parsed.architectural.blueprints)
            ? parsed.architectural.blueprints
            : [],
          patterns: Array.isArray(parsed.architectural.patterns)
            ? parsed.architectural.patterns
            : [],
          connectionFrequencies: parsed.architectural.connectionFrequencies ?? {},
          evolutionLog: Array.isArray(parsed.architectural.evolutionLog)
            ? parsed.architectural.evolutionLog
            : [],
        };
      }
      if (parsed.urbanistic) {
        this.urbanistic = {
          version: 1,
          streets: Array.isArray(parsed.urbanistic.streets) ? parsed.urbanistic.streets : [],
          plazas: Array.isArray(parsed.urbanistic.plazas) ? parsed.urbanistic.plazas : [],
          lots: Array.isArray(parsed.urbanistic.lots) ? parsed.urbanistic.lots : [],
          neighborhoodPatterns: Array.isArray(parsed.urbanistic.neighborhoodPatterns)
            ? parsed.urbanistic.neighborhoodPatterns
            : [],
          alleyCorridorCount:
            typeof parsed.urbanistic.alleyCorridorCount === 'number'
              ? parsed.urbanistic.alleyCorridorCount
              : 0,
          evolutionLog: Array.isArray(parsed.urbanistic.evolutionLog)
            ? parsed.urbanistic.evolutionLog
            : [],
        };
      }
      this.versionCounter++;
      return true;
    } catch {
      return false;
    }
  }
}
