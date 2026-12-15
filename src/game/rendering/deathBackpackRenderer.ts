import * as THREE from 'three';
import { DeathBackpackRecord } from '../world/deathBackpack';

/**
 * Renders recoverable player death backpacks in 3D with a subtle amber beacon ring
 * so players can visually locate and recover their items in the Open World.
 */
export class DeathBackpackRenderer {
  private readonly scene: THREE.Scene;
  private readonly meshes = new Map<string, THREE.Group>();
  private readonly leatherMat = new THREE.MeshStandardMaterial({
    color: 0x6f4325,
    roughness: 0.78,
    metalness: 0.08,
  });
  private readonly flapMat = new THREE.MeshStandardMaterial({
    color: 0x8b5632,
    roughness: 0.72,
    metalness: 0.1,
  });
  private readonly strapMat = new THREE.MeshStandardMaterial({
    color: 0xd4a054,
    roughness: 0.35,
    metalness: 0.65,
  });
  private readonly bedrollMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d3f,
    roughness: 0.85,
    metalness: 0.02,
  });
  private readonly beaconMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly beamMat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });

  private readonly packBodyGeo = new THREE.BoxGeometry(0.56, 0.52, 0.34);
  private readonly packFlapGeo = new THREE.BoxGeometry(0.58, 0.14, 0.36);
  private readonly pouchGeo = new THREE.BoxGeometry(0.14, 0.28, 0.2);
  private readonly strapGeo = new THREE.BoxGeometry(0.08, 0.54, 0.37);
  private readonly bedrollGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.58, 10);
  private readonly ringGeo = new THREE.RingGeometry(0.55, 0.74, 24);
  private readonly beamGeo = new THREE.CylinderGeometry(0.06, 0.22, 2.2, 12, 1, true);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private buildPackGroup(packId: string): THREE.Group {
    const group = new THREE.Group();
    group.name = `death_backpack_${packId}`;
    group.userData.deathPackId = packId;

    const body = new THREE.Mesh(this.packBodyGeo, this.leatherMat);
    body.position.set(0, 0.28, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const flap = new THREE.Mesh(this.packFlapGeo, this.flapMat);
    flap.position.set(0, 0.54, 0.02);
    flap.rotation.x = 0.08;
    flap.castShadow = true;
    group.add(flap);

    for (const side of [-1, 1]) {
      const pouch = new THREE.Mesh(this.pouchGeo, this.flapMat);
      pouch.position.set(side * 0.31, 0.25, 0);
      pouch.castShadow = true;
      group.add(pouch);

      const strap = new THREE.Mesh(this.strapGeo, this.strapMat);
      strap.position.set(side * 0.14, 0.28, 0);
      group.add(strap);
    }

    const bedroll = new THREE.Mesh(this.bedrollGeo, this.bedrollMat);
    bedroll.rotation.z = Math.PI * 0.5;
    bedroll.position.set(0, 0.66, -0.05);
    bedroll.castShadow = true;
    group.add(bedroll);

    const ring = new THREE.Mesh(this.ringGeo, this.beaconMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.set(0, 0.04, 0);
    ring.userData.isBeaconRing = true;
    group.add(ring);

    const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
    beam.position.set(0, 1.2, 0);
    beam.userData.isBeaconBeam = true;
    group.add(beam);

    return group;
  }

  public getMeshGroup(packId: string): THREE.Group | null {
    return this.meshes.get(packId) ?? null;
  }

  public sync(packs: readonly DeathBackpackRecord[], elapsed: number): void {
    const activeIds = new Set<string>();
    for (let i = 0; i < packs.length; i++) {
      const pack = packs[i];
      if (pack.items.length === 0) continue;
      activeIds.add(pack.id);
      let grp = this.meshes.get(pack.id);
      if (!grp) {
        grp = this.buildPackGroup(pack.id);
        this.scene.add(grp);
        this.meshes.set(pack.id, grp);
      }
      const bob = pack.floatingOnWater ? Math.sin(elapsed * 2.2 + i) * 0.06 : 0;
      grp.position.set(pack.x, pack.y + bob, pack.z);
      const pulse = 0.92 + Math.sin(elapsed * 3.1 + i) * 0.12;
      for (let c = 0; c < grp.children.length; c++) {
        const ch = grp.children[c];
        if (ch.userData.isBeaconRing) {
          ch.scale.set(pulse, pulse, 1);
        }
      }
    }

    for (const [id, grp] of this.meshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(grp);
        this.meshes.delete(id);
      }
    }
  }

  public dispose(): void {
    for (const grp of this.meshes.values()) {
      this.scene.remove(grp);
    }
    this.meshes.clear();
    this.leatherMat.dispose();
    this.flapMat.dispose();
    this.strapMat.dispose();
    this.bedrollMat.dispose();
    this.beaconMat.dispose();
    this.beamMat.dispose();
    this.packBodyGeo.dispose();
    this.packFlapGeo.dispose();
    this.pouchGeo.dispose();
    this.strapGeo.dispose();
    this.bedrollGeo.dispose();
    this.ringGeo.dispose();
    this.beamGeo.dispose();
  }
}
