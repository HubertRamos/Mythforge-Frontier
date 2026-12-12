import { BuildingInstance } from '../building/buildingTypes';
import { FreeBuildPlazaArea, FreeBuildStreetStroke } from './freeBuildTypes';

export interface PiecePoseSnapshot {
  id: string;
  position: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  roll: number;
}

export type CreativeUndoEntry =
  | {
      kind: 'add_pieces';
      label: string;
      pieces: BuildingInstance[];
    }
  | {
      kind: 'remove_pieces';
      label: string;
      pieces: BuildingInstance[];
    }
  | {
      kind: 'transform_pieces';
      label: string;
      before: PiecePoseSnapshot[];
      after: PiecePoseSnapshot[];
    }
  | {
      kind: 'add_street';
      label: string;
      street: FreeBuildStreetStroke;
    }
  | {
      kind: 'add_plaza';
      label: string;
      plaza: FreeBuildPlazaArea;
    };

function clonePiece(p: BuildingInstance): BuildingInstance {
  return {
    ...p,
    position: { ...p.position },
    connections: [...p.connections],
  };
}

function cloneEntry(entry: CreativeUndoEntry): CreativeUndoEntry {
  if (entry.kind === 'add_pieces' || entry.kind === 'remove_pieces') {
    return {
      kind: entry.kind,
      label: entry.label,
      pieces: entry.pieces.map(clonePiece),
    };
  }
  if (entry.kind === 'transform_pieces') {
    return {
      kind: entry.kind,
      label: entry.label,
      before: entry.before.map((b) => ({ ...b, position: { ...b.position } })),
      after: entry.after.map((a) => ({ ...a, position: { ...a.position } })),
    };
  }
  if (entry.kind === 'add_street') {
    return {
      kind: entry.kind,
      label: entry.label,
      street: {
        ...entry.street,
        points: entry.street.points.map((pt) => ({ ...pt })),
      },
    };
  }
  return {
    kind: entry.kind,
    label: entry.label,
    plaza: { ...entry.plaza },
  };
}

export class CreativeUndoHistory {
  private undoStack: CreativeUndoEntry[] = [];
  private redoStack: CreativeUndoEntry[] = [];
  private readonly maxDepth: number;

  constructor(maxDepth = 120) {
    this.maxDepth = maxDepth;
  }

  public push(entry: CreativeUndoEntry): void {
    this.undoStack.push(cloneEntry(entry));
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public popUndo(): CreativeUndoEntry | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return cloneEntry(entry);
  }

  public popRedo(): CreativeUndoEntry | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return cloneEntry(entry);
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
