import * as THREE from 'three';
import {
  disposeExternalAssetInstance,
  externalAssetLoader,
} from '../assets/externalAssetLoader';
import { getItemDefinition } from '../inventory/itemRegistry';
import { WorldResourceDrop } from '../terrain/worldDropSystem';
import { ConservativeVisibilitySystem } from '../world/visibilityOcclusion';

const _dropSphere = new THREE.Sphere(new THREE.Vector3(), 0.45);

export interface ActiveExplosiveCharge {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseRemaining: number;
  totalFuse: number;
  radius: number;
  power: number;
  nextTickBeep: number;
}

export interface TerraformingVisualTarget {
  active: boolean;
  ix: number;
  iy: number;
  iz: number;
  damageRatio: number;
  colorHex: number;
  levelTargetY: number | null;
}

export interface TreeAimVisualTarget {
  active: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  damageRatio: number;
  colorHex: number;
}

const DROP_COLOR_MAP: Partial<Record<string, number>> = {
  earth_soil: 0x7c5334,
  coastal_sand: 0xe6c884,
  river_gravel: 0x9aa3ab,
  forged_stone: 0x7e8794,
  wood_timber: 0x8f5b34,
  wood_twigs: 0xa16207,
  plant_fiber: 0x65a30d,
  dry_thatch: 0xd97706,
  vine_rope: 0x4d7c0f,
  tree_bark: 0x78350f,
  tree_resin: 0xf59e0b,
  wild_mushroom: 0xd97757,
  wild_berries: 0xc026d3,
  wild_seeds: 0xa3e635,
  medicinal_herb: 0x34d399,
  raw_iron: 0xd97706,
  coal: 0x262c36,
  flint: 0x475569,
  raw_copper: 0xc2410c,
  raw_tin: 0x94a3b8,
  raw_silver: 0xe2e8f0,
  raw_gold: 0xfbbf24,
  raw_quartz: 0xf8fafc,
  sulfur: 0xeab308,
  raw_meat: 0xdc2626,
  raw_hide: 0x92400e,
  animal_bone: 0xf1f5f9,
  bird_feather: 0xe0f2fe,
  beast_fang: 0xfef3c7,
  horn_antler: 0xd6d3d1,
  animal_tendon: 0xfca5a5,
  creature_scale: 0x10b981,
  raw_fish: 0x38bdf8,
  sea_kelp: 0x15803d,
  seashell: 0xfde68a,
  river_pearl: 0xfdf2f8,
  coral_fragment: 0xfb7185,
  aquatic_lotus: 0xf472b6,
  arcane_shard: 0x38bdf8,
  amber_fossil: 0xf59e0b,
  ember_core: 0xf97316,
  abyssal_crystal: 0x6366f1,
  ancient_relic_fragment: 0x2dd4bf,
  healing_draught: 0x34d399,
};

/**
 * Renders tactile 3D feedback for world excavation, progressive leveling pads,
 * thrown blasting charges, and physical resource drops resting on voxel terrain.
 */
export class WorldTerraformingRenderer {
  private readonly root = new THREE.Group();
  private readonly aimWireframe: THREE.LineSegments;
  private readonly aimWireMat: THREE.LineBasicMaterial;
  private readonly aimCrackBox: THREE.Mesh;
  private readonly aimCrackMat: THREE.MeshBasicMaterial;
  private readonly levelRing: THREE.Mesh;
  private readonly levelRingMat: THREE.MeshBasicMaterial;
  private readonly treeRing: THREE.Mesh;
  private readonly treeRingMat: THREE.MeshBasicMaterial;
  private readonly treeCutBand: THREE.Mesh;
  private readonly treeCutBandMat: THREE.MeshBasicMaterial;

  private readonly dropGeo: THREE.BufferGeometry;
  private readonly dropPool: Array<{
    group: THREE.Group;
    fallbackMesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    externalInstance: THREE.Group | null;
    externalAssetId: string | null;
  }> = [];
  private readonly chargeGeo: THREE.BufferGeometry;
  private readonly fuseGeo: THREE.BufferGeometry;
  private readonly chargePool: Array<{
    group: THREE.Group;
    bodyMat: THREE.MeshStandardMaterial;
    sparkMat: THREE.MeshStandardMaterial;
  }> = [];

  public stats = {
    renderedDrops: 0,
    culledDrops: 0,
  };

  constructor(scene: THREE.Scene) {
    this.root.name = 'TerraformingVisualRoot';

    const boxGeo = new THREE.BoxGeometry(1.018, 1.018, 1.018);
    const edgesGeo = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();

    this.aimWireMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.88,
      depthTest: true,
    });
    this.aimWireframe = new THREE.LineSegments(edgesGeo, this.aimWireMat);
    this.aimWireframe.visible = false;
    this.root.add(this.aimWireframe);

    this.aimCrackMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.aimCrackBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.01, 1.01, 1.01),
      this.aimCrackMat,
    );
    this.aimCrackBox.visible = false;
    this.root.add(this.aimCrackBox);

    this.levelRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.levelRing = new THREE.Mesh(
      new THREE.PlaneGeometry(2.85, 2.85),
      this.levelRingMat,
    );
    this.levelRing.rotation.x = -Math.PI * 0.5;
    this.levelRing.visible = false;
    this.root.add(this.levelRing);

    this.treeRingMat = new THREE.MeshBasicMaterial({
      color: 0xa3e635,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.treeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.08, 24),
      this.treeRingMat,
    );
    this.treeRing.rotation.x = -Math.PI * 0.5;
    this.treeRing.visible = false;
    this.root.add(this.treeRing);

    this.treeCutBandMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.treeCutBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.06, 0.24, 20, 1, true),
      this.treeCutBandMat,
    );
    this.treeCutBand.visible = false;
    this.root.add(this.treeCutBand);

    this.dropGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.chargeGeo = new THREE.SphereGeometry(0.16, 12, 10);
    this.fuseGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.11, 6);

    scene.add(this.root);
  }

  public sync(
    elapsedSeconds: number,
    target: TerraformingVisualTarget | null,
    drops: readonly WorldResourceDrop[],
    charges: readonly ActiveExplosiveCharge[],
    frustum?: THREE.Frustum,
    visibility?: ConservativeVisibilitySystem,
    treeTarget?: TreeAimVisualTarget | null,
  ): void {
    if (target && target.active) {
      const cx = target.ix + 0.5;
      const cy = target.iy + 0.5;
      const cz = target.iz + 0.5;
      this.aimWireframe.position.set(cx, cy, cz);
      this.aimWireMat.color.setHex(target.colorHex);
      this.aimWireframe.visible = true;

      if (target.damageRatio > 0.01) {
        this.aimCrackBox.position.set(cx, cy, cz);
        this.aimCrackMat.color.setHex(target.colorHex);
        this.aimCrackMat.opacity = Math.min(0.45, 0.08 + target.damageRatio * 0.36);
        const s = 0.995 - target.damageRatio * 0.04;
        this.aimCrackBox.scale.set(s, s, s);
        this.aimCrackBox.visible = true;
      } else {
        this.aimCrackBox.visible = false;
      }

      if (target.levelTargetY !== null) {
        this.levelRing.position.set(cx, target.levelTargetY + 0.04, cz);
        this.levelRing.visible = true;
      } else {
        this.levelRing.visible = false;
      }
    } else {
      this.aimWireframe.visible = false;
      this.aimCrackBox.visible = false;
      this.levelRing.visible = false;
    }

    if (treeTarget && treeTarget.active) {
      const pulse = 1 + 0.04 * Math.sin(elapsedSeconds * 5.0);
      const r = Math.max(0.45, treeTarget.radius * 1.45) * pulse;
      this.treeRing.position.set(treeTarget.x, treeTarget.y + 0.08, treeTarget.z);
      this.treeRing.scale.setScalar(r);
      this.treeRingMat.color.setHex(treeTarget.colorHex);
      this.treeRing.visible = true;

      const bandR = Math.max(0.32, treeTarget.radius * 1.18);
      this.treeCutBand.position.set(treeTarget.x, treeTarget.y + 0.85, treeTarget.z);
      this.treeCutBand.scale.set(bandR, 1, bandR);
      this.treeCutBandMat.color.setHex(treeTarget.damageRatio > 0.01 ? 0xf59e0b : treeTarget.colorHex);
      this.treeCutBandMat.opacity = 0.24 + treeTarget.damageRatio * 0.48;
      this.treeCutBand.visible = true;
    } else {
      this.treeRing.visible = false;
      this.treeCutBand.visible = false;
    }

    // Sync world drops with Frustum + HZB occlusion culling
    while (this.dropPool.length < drops.length) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x222222,
        emissiveIntensity: 0.35,
        roughness: 0.42,
        metalness: 0.18,
      });
      const fallbackMesh = new THREE.Mesh(this.dropGeo, mat);
      fallbackMesh.castShadow = true;
      group.add(fallbackMesh);
      this.root.add(group);
      this.dropPool.push({
        group,
        fallbackMesh,
        mat,
        externalInstance: null,
        externalAssetId: null,
      });
    }
    let renderedDrops = 0;
    let culledDrops = 0;
    for (let i = 0; i < this.dropPool.length; i++) {
      const slot = this.dropPool[i];
      if (i >= drops.length) {
        slot.group.visible = false;
        continue;
      }
      const d = drops[i];
      let visible = true;
      if (visibility && frustum) {
        visible =
          visibility.testDynamicEntityVisibility(
            `drop_${d.id}`,
            d.x - 0.35,
            d.y - 0.35,
            d.z - 0.35,
            d.x + 0.35,
            d.y + 0.35,
            d.z + 0.35,
            frustum,
            0.9,
            14,
            1,
          ) === 'visible';
      } else if (frustum) {
        _dropSphere.center.set(d.x, d.y, d.z);
        visible = frustum.intersectsSphere(_dropSphere);
      }
      if (!visible) {
        slot.group.visible = false;
        culledDrops++;
        continue;
      }
      const bob = Math.sin(elapsedSeconds * 3.6 + d.bobPhase) * 0.07;
      slot.group.position.set(d.x, d.y + bob, d.z);
      slot.group.rotation.y = elapsedSeconds * 2.1 + d.bobPhase;

      const extAssetId = getItemDefinition(d.itemId)?.externalAssetId ?? null;
      if (extAssetId) {
        if (slot.externalAssetId !== extAssetId) {
          if (slot.externalInstance) {
            slot.group.remove(slot.externalInstance);
            disposeExternalAssetInstance(slot.externalInstance);
            slot.externalInstance = null;
          }
          slot.externalAssetId = extAssetId;
        }
        if (!slot.externalInstance) {
          const built = externalAssetLoader.instantiateSync(extAssetId, 'world_drop');
          if (built) {
            slot.externalInstance = built;
            slot.group.add(built);
          }
        }
      } else if (slot.externalInstance) {
        slot.group.remove(slot.externalInstance);
        disposeExternalAssetInstance(slot.externalInstance);
        slot.externalInstance = null;
        slot.externalAssetId = null;
      }

      if (slot.externalInstance) {
        slot.fallbackMesh.visible = false;
        slot.externalInstance.visible = true;
      } else {
        slot.fallbackMesh.visible = true;
        const colorHex = DROP_COLOR_MAP[d.itemId] ?? 0xd6d3d1;
        slot.mat.color.setHex(colorHex);
        slot.mat.emissive.setHex(colorHex);
        slot.mat.emissiveIntensity =
          d.itemId === 'runic_crystal' || d.itemId === 'arcane_shard' ? 0.65 : 0.2;
      }
      slot.group.visible = true;
      renderedDrops++;
    }
    this.stats.renderedDrops = renderedDrops;
    this.stats.culledDrops = culledDrops;
    if (visibility) {
      visibility.metrics.dropsCulled = culledDrops;
    }

    // Sync thrown explosive charges
    while (this.chargePool.length < charges.length) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x3b2a26,
        roughness: 0.58,
        metalness: 0.34,
      });
      const sparkMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf97316,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      });
      const body = new THREE.Mesh(this.chargeGeo, bodyMat);
      body.castShadow = true;
      group.add(body);
      const fuse = new THREE.Mesh(this.fuseGeo, sparkMat);
      fuse.position.set(0, 0.17, 0);
      group.add(fuse);
      this.root.add(group);
      this.chargePool.push({ group, bodyMat, sparkMat });
    }
    for (let i = 0; i < this.chargePool.length; i++) {
      const slot = this.chargePool[i];
      if (i >= charges.length) {
        slot.group.visible = false;
        continue;
      }
      const c = charges[i];
      slot.group.position.set(c.x, c.y, c.z);
      const frac = 1 - Math.max(0, c.fuseRemaining / Math.max(0.1, c.totalFuse));
      const blink = 0.5 + 0.5 * Math.sin(elapsedSeconds * (10 + frac * 34));
      slot.sparkMat.emissiveIntensity = 1.2 + blink * 2.8;
      slot.bodyMat.emissive.setHex(0x9a3412);
      slot.bodyMat.emissiveIntensity = frac * blink * 0.9;
      slot.group.visible = true;
    }
  }

  public dispose(): void {
    this.aimWireframe.geometry.dispose();
    this.aimWireMat.dispose();
    this.aimCrackBox.geometry.dispose();
    this.aimCrackMat.dispose();
    this.levelRing.geometry.dispose();
    this.levelRingMat.dispose();
    this.treeRing.geometry.dispose();
    this.treeRingMat.dispose();
    this.treeCutBand.geometry.dispose();
    this.treeCutBandMat.dispose();
    this.dropGeo.dispose();
    this.chargeGeo.dispose();
    this.fuseGeo.dispose();
    for (const d of this.dropPool) {
      d.mat.dispose();
      if (d.externalInstance) {
        disposeExternalAssetInstance(d.externalInstance);
        d.externalInstance = null;
      }
    }
    for (const c of this.chargePool) {
      c.bodyMat.dispose();
      c.sparkMat.dispose();
    }
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
