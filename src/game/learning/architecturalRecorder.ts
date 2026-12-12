import { BUILDING_PIECES } from '../building/buildingCatalog';
import { BuildingInstance } from '../building/buildingTypes';
import {
  BuildOperationDelta,
  BuildOperationEvent,
  BuildOperationType,
} from './freeBuildTypes';

const ENTRANCE_PIECE_IDS = new Set<string>([
  'door',
  'door_ornate',
  'door_double',
  'door_iron_fortified',
  'door_tall',
  'doorframe',
  'doorframe_double',
  'doorframe_tall',
  'gate_double_grand',
  'gate_portcullis',
  'gate_portcullis_grand',
  'gatehouse_arch_wide',
]);

const ROOF_CATEGORY = 'coberturas';
const FLOOR_CATEGORY = 'pisos';
const WALL_CATEGORY = 'paredes';

function clusterPiecesNear(
  seedPiece: BuildingInstance,
  allPieces: readonly BuildingInstance[],
): BuildingInstance[] {
  const byId = new Map<string, BuildingInstance>();
  for (const p of allPieces) byId.set(p.id, p);

  const visited = new Set<string>([seedPiece.id]);
  const queue: BuildingInstance[] = [seedPiece];
  const cluster: BuildingInstance[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    cluster.push(cur);
    for (const cid of cur.connections) {
      if (!visited.has(cid)) {
        const next = byId.get(cid);
        if (next) {
          visited.add(cid);
          queue.push(next);
        }
      }
    }
    for (const other of allPieces) {
      if (visited.has(other.id)) continue;
      const dist = Math.hypot(
        other.position.x - cur.position.x,
        other.position.y - cur.position.y,
        other.position.z - cur.position.z,
      );
      if (dist <= 3.35) {
        visited.add(other.id);
        queue.push(other);
      }
    }
  }
  return cluster;
}

/**
 * Estimates whether a structural cluster contains at least one enclosed perimeter of walls/doors.
 */
export function estimateEnclosedRoomCount(cluster: readonly BuildingInstance[]): number {
  const walls = cluster.filter((p) => {
    const def = BUILDING_PIECES[p.pieceId];
    return (
      def?.category === WALL_CATEGORY ||
      def?.category === 'muralhas' ||
      ENTRANCE_PIECE_IDS.has(p.pieceId)
    );
  });
  if (walls.length < 4) return 0;

  // Group into 2.6m elevation bands to detect enclosed wall loops per floor
  const bands = new Map<number, BuildingInstance[]>();
  for (const w of walls) {
    const band = Math.round(w.position.y / 2.6);
    const list = bands.get(band) ?? [];
    list.push(w);
    bands.set(band, list);
  }

  let rooms = 0;
  for (const bandWalls of bands.values()) {
    if (bandWalls.length < 4) continue;
    const xs = bandWalls.map((w) => w.position.x);
    const zs = bandWalls.map((w) => w.position.z);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanZ = Math.max(...zs) - Math.min(...zs);
    if (spanX >= 2.2 && spanZ >= 2.2) {
      const approxCells = Math.max(1, Math.round((spanX / 3) * (spanZ / 3)));
      const perimeterWallsNeeded = Math.max(4, Math.ceil((spanX + spanZ) / 3) * 1.4);
      if (bandWalls.length >= perimeterWallsNeeded) {
        rooms += Math.max(1, Math.min(approxCells, Math.floor(bandWalls.length / 4)));
      }
    }
  }
  return rooms;
}

export class ArchitecturalOperationRecorder {
  private events: BuildOperationEvent[] = [];
  private nextSeq: number;
  private knownClusterFloors = new Map<string, number>();
  private knownClusterRooms = new Map<string, number>();
  private formedClusters = new Set<string>();
  private readonly maxEvents: number;

  constructor(
    initialEvents: readonly BuildOperationEvent[] = [],
    initialNextSeq = 1,
    maxEvents = 1500,
  ) {
    this.events = initialEvents.map((e) => ({
      ...e,
      delta: { ...e.delta },
    }));
    this.nextSeq = Math.max(initialNextSeq, this.events.length + 1);
    this.maxEvents = maxEvents;
  }

  public getEvents(): readonly BuildOperationEvent[] {
    return this.events;
  }

  public getNextSeq(): number {
    return this.nextSeq;
  }

  public record(
    type: BuildOperationType,
    summary: string,
    delta: BuildOperationDelta,
    options?: { actor?: 'player' | 'system_analyzer'; clusterId?: string; timestamp?: number },
  ): BuildOperationEvent {
    const seq = this.nextSeq++;
    const ev: BuildOperationEvent = {
      id: `op_${seq}_${type}`,
      seq,
      timestamp: options?.timestamp ?? Date.now(),
      type,
      summary,
      actor: options?.actor ?? 'player',
      clusterId: options?.clusterId,
      delta,
    };
    this.events.push(ev);
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    return ev;
  }

  /**
   * Records a piece placement and automatically derives semantic architectural events
   * (connections, structure formation, upper floor addition, roof, entrance, room detection).
   */
  public recordPiecePlaced(
    placed: BuildingInstance,
    allStructures: readonly BuildingInstance[],
  ): BuildOperationEvent[] {
    const emitted: BuildOperationEvent[] = [];
    const def = BUILDING_PIECES[placed.pieceId];
    const cluster = clusterPiecesNear(placed, allStructures);
    const clusterId = cluster
      .map((c) => c.id)
      .sort()[0] ?? placed.id;

    emitted.push(
      this.record(
        'place_piece',
        `Colocou ${def?.name ?? placed.pieceId}`,
        {
          pieceIds: [placed.id as unknown as BuildingInstance['pieceId']],
          instanceIds: [placed.id],
          positions: [{ ...placed.position }],
          rotations: [
            {
              yaw: placed.yaw,
              pitch: placed.pitch ?? 0,
              roll: placed.roll ?? 0,
            },
          ],
        },
        { clusterId },
      ),
    );
    // Keep exact BuildingPieceId in delta.pieceIds
    emitted[0].delta.pieceIds = [placed.pieceId];

    if (placed.connections.length > 0) {
      emitted.push(
        this.record(
          'connect_pieces',
          `Conectou ${def?.shortName ?? placed.pieceId} a ${placed.connections.length} peça(s)`,
          {
            pieceIds: [placed.pieceId],
            instanceIds: [placed.id, ...placed.connections],
          },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    }

    if (cluster.length >= 4 && !this.formedClusters.has(clusterId)) {
      this.formedClusters.add(clusterId);
      emitted.push(
        this.record(
          'structure_formed',
          `Nova composição estrutural formada (${cluster.length} peças)`,
          { instanceIds: cluster.map((c) => c.id) },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    }

    if (ENTRANCE_PIECE_IDS.has(placed.pieceId)) {
      emitted.push(
        this.record(
          'entrance_added',
          `Acesso/entrada adicionado (${def?.name ?? placed.pieceId})`,
          { pieceIds: [placed.pieceId], instanceIds: [placed.id], positions: [{ ...placed.position }] },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    }

    if (def?.category === ROOF_CATEGORY) {
      emitted.push(
        this.record(
          'roof_added',
          `Cobertura adicionada (${def.name})`,
          { pieceIds: [placed.pieceId], instanceIds: [placed.id], positions: [{ ...placed.position }] },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    }

    // Story / floor elevation check
    const minY = Math.min(...cluster.map((c) => c.position.y));
    const relStory = Math.max(1, Math.floor((placed.position.y - minY + 0.5) / 2.6) + 1);
    const prevStories = this.knownClusterFloors.get(clusterId) ?? 1;
    if ((def?.category === FLOOR_CATEGORY || relStory > 1) && relStory > prevStories) {
      this.knownClusterFloors.set(clusterId, relStory);
      emitted.push(
        this.record(
          'story_added',
          `Pavimento ${relStory} iniciado na estrutura`,
          { instanceIds: [placed.id], storyLevel: relStory },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    } else if (!this.knownClusterFloors.has(clusterId)) {
      this.knownClusterFloors.set(clusterId, 1);
    }

    // Room enclosure heuristic check
    const roomCount = estimateEnclosedRoomCount(cluster);
    const prevRooms = this.knownClusterRooms.get(clusterId) ?? 0;
    if (roomCount > prevRooms) {
      this.knownClusterRooms.set(clusterId, roomCount);
      emitted.push(
        this.record(
          'room_detected',
          `Recinto fechado detectado (${roomCount} cômodo(s))`,
          { instanceIds: cluster.map((c) => c.id), roomCount },
          { actor: 'system_analyzer', clusterId },
        ),
      );
    }

    return emitted;
  }

  /**
   * Reconstructs simplified structural placement state from a recorded operation log slice.
   */
  public static reconstructTimelineSummary(
    events: readonly BuildOperationEvent[],
  ): {
    totalPlaced: number;
    totalRemoved: number;
    groupMoves: number;
    duplications: number;
    streetsPaved: number;
    plazasPaved: number;
    blueprintsInstantiated: number;
    roomsDetected: number;
  } {
    let totalPlaced = 0;
    let totalRemoved = 0;
    let groupMoves = 0;
    let duplications = 0;
    let streetsPaved = 0;
    let plazasPaved = 0;
    let blueprintsInstantiated = 0;
    let roomsDetected = 0;

    for (const ev of events) {
      if (ev.type === 'place_piece') totalPlaced++;
      else if (ev.type === 'remove_piece') totalRemoved += ev.delta.instanceIds?.length ?? 1;
      else if (ev.type === 'move_group') groupMoves++;
      else if (ev.type === 'duplicate_group') duplications++;
      else if (ev.type === 'pave_street') streetsPaved++;
      else if (ev.type === 'pave_plaza') plazasPaved++;
      else if (ev.type === 'instantiate_blueprint') blueprintsInstantiated++;
      else if (ev.type === 'room_detected') roomsDetected = Math.max(roomsDetected, ev.delta.roomCount ?? 1);
    }

    return {
      totalPlaced,
      totalRemoved,
      groupMoves,
      duplications,
      streetsPaved,
      plazasPaved,
      blueprintsInstantiated,
      roomsDetected,
    };
  }
}
