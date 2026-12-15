import { VoxelColliderQuery } from '../world/chunkSystem';
import { findVoxelGroundHeight } from '../world/worldCharacterPhysics';

export interface WorldResourceDrop {
  id: number;
  itemId: string;
  quantity: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  grounded: boolean;
  bobPhase: number;
  buoyantWaterY?: number;
}

export interface WorldDropPickupEvent {
  dropId: number;
  itemId: string;
  quantity: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Pure simulation state for physical 3D resource drops spawned when inventory is full
 * or when explosive blasts scatter harvested materials across terrain.
 */
export class WorldDropManager {
  public readonly drops: WorldResourceDrop[] = [];
  private nextId = 1;
  private readonly maxActiveDrops = 96;

  public spawnDrop(
    itemId: string,
    quantity: number,
    x: number,
    y: number,
    z: number,
    scatterAngle?: number,
    scatterSpeed = 1.6,
    buoyantWaterY?: number,
  ): WorldResourceDrop | null {
    if (!itemId || quantity <= 0) return null;

    // Merge into existing nearby idle drop of same itemId to keep drop counts tidy
    for (let i = 0; i < this.drops.length; i++) {
      const existing = this.drops[i];
      if (
        existing.itemId === itemId &&
        Math.hypot(existing.x - x, existing.z - z) <= 1.35 &&
        Math.abs(existing.y - y) <= 1.25 &&
        existing.quantity + quantity <= 64
      ) {
        existing.quantity += quantity;
        existing.age = Math.min(existing.age, 4);
        if (buoyantWaterY !== undefined) {
          existing.buoyantWaterY = buoyantWaterY;
        }
        return existing;
      }
    }

    if (this.drops.length >= this.maxActiveDrops) {
      this.drops.shift();
    }

    const angle = scatterAngle ?? ((this.nextId * 2.39996) % (Math.PI * 2));
    const drop: WorldResourceDrop = {
      id: this.nextId++,
      itemId,
      quantity,
      x,
      y: y + 0.18,
      z,
      vx: Math.cos(angle) * scatterSpeed,
      vy: 2.35,
      vz: Math.sin(angle) * scatterSpeed,
      age: 0,
      maxAge: 240,
      grounded: false,
      bobPhase: (this.nextId * 0.7) % (Math.PI * 2),
      buoyantWaterY,
    };
    this.drops.push(drop);
    return drop;
  }

  public step(
    dt: number,
    playerPos: { x: number; y: number; z: number } | null,
    voxelCollider: VoxelColliderQuery | undefined,
    tryCollect: (itemId: string, quantity: number) => { added: number; leftover: number },
    pickupRadius = 2.1,
  ): WorldDropPickupEvent[] {
    const pickups: WorldDropPickupEvent[] = [];

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      d.bobPhase += dt * 3.1;
      if (d.age >= d.maxAge) {
        this.drops.splice(i, 1);
        continue;
      }

      if (!d.grounded) {
        d.vy -= 14.5 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        d.vx *= Math.max(0, 1 - 3.6 * dt);
        d.vz *= Math.max(0, 1 - 3.6 * dt);

        if (d.buoyantWaterY !== undefined && d.y <= d.buoyantWaterY - 0.12 && d.vy <= 0) {
          d.y = d.buoyantWaterY - 0.12;
          d.vy = 0;
          d.vx = 0;
          d.vz = 0;
          d.grounded = true;
        } else {
          const groundY = voxelCollider
            ? findVoxelGroundHeight(d.x, d.z, d.y + 0.4, 0.25, voxelCollider, 0.5)
            : 0;
          if (d.y <= groundY + 0.05) {
            d.y = groundY + 0.05;
            d.vy = 0;
            d.vx = 0;
            d.vz = 0;
            d.grounded = true;
          }
        }
      }

      // Brief spawn grace period (0.45s) before magnetic auto-pickup triggers
      if (playerPos && d.age >= 0.45) {
        const dist = Math.hypot(playerPos.x - d.x, playerPos.z - d.z);
        const dy = Math.abs(playerPos.y + 0.7 - d.y);
        if (dist <= pickupRadius && dy <= 2.2) {
          const res = tryCollect(d.itemId, d.quantity);
          if (res.added > 0) {
            pickups.push({
              dropId: d.id,
              itemId: d.itemId,
              quantity: res.added,
              x: d.x,
              y: d.y,
              z: d.z,
            });
            if (res.leftover <= 0) {
              this.drops.splice(i, 1);
            } else {
              d.quantity = res.leftover;
            }
          }
        }
      }
    }

    return pickups;
  }

  public clear(): void {
    this.drops.length = 0;
  }
}
