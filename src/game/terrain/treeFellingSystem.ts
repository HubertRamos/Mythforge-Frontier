import { VEGETATION_CATALOG, VegetationSpeciesId } from '../world/vegetationCatalog';
import { VegetationInstanceRecord } from '../world/vegetationPlacement';

export interface TreeAxeSpec {
  id: 'flint_hatchet' | 'woodcutter_axe';
  name: string;
  reach: number;
  aerialReach: number;
  cooldown: number;
  power: number;
  yieldTier: 1 | 2;
}

export const FLINT_HATCHET_SPEC: TreeAxeSpec = {
  id: 'flint_hatchet',
  name: 'Machadinha de Sílex',
  reach: 4.7,
  aerialReach: 75,
  cooldown: 0.44,
  power: 22,
  yieldTier: 1,
};

export const WOODCUTTER_AXE_SPEC: TreeAxeSpec = {
  id: 'woodcutter_axe',
  name: 'Machado de Lenhador',
  reach: 5.2,
  aerialReach: 75,
  cooldown: 0.36,
  power: 35,
  yieldTier: 2,
};

export const TREE_AXE_SPECS: Record<'flint_hatchet' | 'woodcutter_axe', TreeAxeSpec> = {
  flint_hatchet: FLINT_HATCHET_SPEC,
  woodcutter_axe: WOODCUTTER_AXE_SPEC,
};

export function getTreeAxeSpec(itemId: string | null | undefined): TreeAxeSpec {
  if (itemId === 'flint_hatchet') return FLINT_HATCHET_SPEC;
  return WOODCUTTER_AXE_SPEC;
}

export interface TreeHitShape {
  x: number;
  anchorY: number;
  z: number;
  trunkRadius: number;
  trunkBottomY: number;
  trunkTopY: number;
  canopyCenterX: number;
  canopyCenterY: number;
  canopyCenterZ: number;
  canopyRadius: number;
  totalHeight: number;
}

export interface TreeRaycastHit {
  record: VegetationInstanceRecord;
  shape: TreeHitShape;
  distance: number;
  hitZone: 'trunk' | 'canopy';
  hitPoint: { x: number; y: number; z: number };
}

interface TreeDamageEntry {
  damage: number;
  maxHealth: number;
  idleAge: number;
}

export function getTreeFellingMaxHealth(rec: Pick<VegetationInstanceRecord, 'speciesId' | 'scale'>): number {
  const sp = VEGETATION_CATALOG[rec.speciesId];
  const heightFactor = sp ? Math.max(0.75, sp.baseHeight / 9.0) : 1.0;
  // ~3 solid hits on a typical tree (power = 35), scaling slightly with larger specimens (2..5 hits)
  const raw = 96 * Math.max(0.72, rec.scale) * heightFactor;
  return Math.max(68, Math.min(172, Math.round(raw)));
}

export function computeTreeHitShape(
  rec: Pick<VegetationInstanceRecord, 'speciesId' | 'x' | 'y' | 'smoothY' | 'z' | 'scale'>,
  useVoxelAnchor = true,
): TreeHitShape {
  const sp = VEGETATION_CATALOG[rec.speciesId];
  const anchorY = useVoxelAnchor ? rec.y : rec.smoothY;
  const col = sp.collision;
  const scale = Math.max(0.4, rec.scale);
  const totalHeight = Math.max(3.5, sp.baseHeight * scale);
  const trunkRadius = Math.max(0.36, (col.radius > 0 ? col.radius : 0.45) * scale * 1.15);
  const trunkBottomY = anchorY - 0.35;
  const trunkTopY = anchorY + Math.max(2.6, totalHeight * 0.72);
  const canopyRadius = Math.max(1.25, sp.baseRadius * scale * 0.76);
  const canopyCenterY = anchorY + totalHeight * 0.74;

  return {
    x: rec.x,
    anchorY,
    z: rec.z,
    trunkRadius,
    trunkBottomY,
    trunkTopY,
    canopyCenterX: rec.x,
    canopyCenterY,
    canopyCenterZ: rec.z,
    canopyRadius,
    totalHeight,
  };
}

function intersectRayVerticalCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
  minY: number,
  maxY: number,
  maxDist: number,
): number | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  const rSq = radius * radius;
  let bestT = Infinity;

  if (a > 1e-8) {
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - rSq;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const t0 = (-b - sqrtDisc) / (2 * a);
      const t1 = (-b + sqrtDisc) / (2 * a);
      for (const t of [t0, t1]) {
        if (t >= 0 && t <= maxDist && t < bestT) {
          const hy = oy + dy * t;
          if (hy >= minY && hy <= maxY) {
            bestT = t;
          }
        }
      }
    }
  } else if (rx * rx + rz * rz <= rSq && Math.abs(dy) > 1e-6) {
    for (const capY of [minY, maxY]) {
      const t = (capY - oy) / dy;
      if (t >= 0 && t <= maxDist && t < bestT) {
        bestT = t;
      }
    }
  }

  return Number.isFinite(bestT) ? bestT : null;
}

function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number,
): number | null {
  const rx = ox - cx;
  const ry = oy - cy;
  const rz = oz - cz;
  const b = rx * dx + ry * dy + rz * dz;
  const c = rx * rx + ry * ry + rz * rz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  let t = -b - sqrtDisc;
  if (t < 0) {
    t = -b + sqrtDisc;
    if (t < 0) return null;
  }
  return t <= maxDist ? t : null;
}

/**
 * Raycasts strictly against `category === 'tree'` records so neighboring shrubs, grass,
 * rocks, and adjacent trees are never targeted by mistake.
 */
export function raycastTreeRecords(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  records: readonly VegetationInstanceRecord[],
  useVoxelAnchor = true,
  isRemoved?: (id: string) => boolean,
): TreeRaycastHit | null {
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-6 || maxDist <= 0) return null;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  let bestHit: TreeRaycastHit | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.category !== 'tree') continue;
    if (isRemoved?.(rec.id)) continue;

    const shape = computeTreeHitShape(rec, useVoxelAnchor);

    // Quick bounding sphere pre-reject along ray
    const midY = shape.anchorY + shape.totalHeight * 0.5;
    const boundR = Math.max(shape.canopyRadius, shape.totalHeight * 0.6) + 0.5;
    const toTreeX = shape.x - ox;
    const toTreeY = midY - oy;
    const toTreeZ = shape.z - oz;
    const proj = toTreeX * ndx + toTreeY * ndy + toTreeZ * ndz;
    if (proj < -boundR || proj > maxDist + boundR) continue;
    const perpSq =
      toTreeX * toTreeX + toTreeY * toTreeY + toTreeZ * toTreeZ - proj * proj;
    if (perpSq > boundR * boundR) continue;

    const tTrunk = intersectRayVerticalCylinder(
      ox,
      oy,
      oz,
      ndx,
      ndy,
      ndz,
      shape.x,
      shape.z,
      shape.trunkRadius,
      shape.trunkBottomY,
      shape.trunkTopY,
      maxDist,
    );
    const tCanopy = intersectRaySphere(
      ox,
      oy,
      oz,
      ndx,
      ndy,
      ndz,
      shape.canopyCenterX,
      shape.canopyCenterY,
      shape.canopyCenterZ,
      shape.canopyRadius,
      maxDist,
    );

    let t = Infinity;
    let hitZone: 'trunk' | 'canopy' = 'trunk';
    if (tTrunk !== null && (tCanopy === null || tTrunk <= tCanopy + 0.85)) {
      t = tTrunk;
      hitZone = 'trunk';
    } else if (tCanopy !== null) {
      t = tCanopy;
      hitZone = 'canopy';
    }

    if (!Number.isFinite(t)) continue;
    // Slight preference for direct trunk aim when a canopy sits slightly in front
    const score = hitZone === 'trunk' ? t - 0.35 : t;
    if (score < bestScore) {
      bestScore = score;
      bestHit = {
        record: rec,
        shape,
        distance: t,
        hitZone,
        hitPoint: {
          x: ox + ndx * t,
          y: oy + ndy * t,
          z: oz + ndz * t,
        },
      };
    }
  }

  return bestHit;
}

/**
 * Tracks progressive multi-hit chopping damage per individual tree ID (`rec.id`).
 */
export class TreeDamageTracker {
  private readonly entries = new Map<string, TreeDamageEntry>();

  public applyHit(
    treeId: string,
    maxHealth: number,
    damage: number,
  ): { damageRatio: number; felled: boolean } {
    const hpCap = Math.max(1, maxHealth);
    const prev = this.entries.get(treeId);
    const nextDamage = (prev?.damage ?? 0) + Math.max(0, damage);
    const felled = nextDamage >= hpCap;
    if (felled) {
      this.entries.delete(treeId);
      return { damageRatio: 1, felled: true };
    }
    this.entries.set(treeId, {
      damage: nextDamage,
      maxHealth: hpCap,
      idleAge: 0,
    });
    return { damageRatio: Math.min(1, nextDamage / hpCap), felled: false };
  }

  public getDamageRatio(treeId: string): number {
    const e = this.entries.get(treeId);
    return e ? Math.min(1, e.damage / e.maxHealth) : 0;
  }

  public clearAt(treeId: string): void {
    this.entries.delete(treeId);
  }

  public stepDecay(dt: number, maxIdleSeconds = 18): void {
    for (const [k, e] of this.entries) {
      e.idleAge += dt;
      if (e.idleAge >= maxIdleSeconds) {
        this.entries.delete(k);
      }
    }
  }

  public clear(): void {
    this.entries.clear();
  }
}

export function getTreeSpeciesLabel(speciesId: VegetationSpeciesId): string {
  return VEGETATION_CATALOG[speciesId]?.name ?? 'Árvore';
}
