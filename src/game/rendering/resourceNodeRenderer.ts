import * as THREE from 'three';
import { MineralOutcropKind, MineralOutcropNode } from '../terrain/resourceNodeSystem';

interface OutcropRenderEntry {
  id: string;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

/**
 * Lightweight 3D renderer for deterministic surface mineral/coal/stone outcrops
 * and highlight ring when targeted by the player's pickaxe or inspection ray.
 */
export class ResourceNodeRenderer {
  private readonly root = new THREE.Group();
  private readonly entries = new Map<string, OutcropRenderEntry>();

  private readonly rockBaseGeo: THREE.BufferGeometry;
  private readonly rockCapGeo: THREE.BufferGeometry;
  private readonly veinGeo: THREE.BufferGeometry;
  private readonly crystalGeo: THREE.BufferGeometry;
  private readonly ringGeo: THREE.BufferGeometry;

  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkSlateMat: THREE.MeshStandardMaterial;
  private readonly coalMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly copperMat: THREE.MeshStandardMaterial;
  private readonly tinMat: THREE.MeshStandardMaterial;
  private readonly flintMat: THREE.MeshStandardMaterial;
  private readonly sulfurMat: THREE.MeshStandardMaterial;
  private readonly silverMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly quartzMat: THREE.MeshStandardMaterial;
  private readonly shellMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    this.root.name = 'SurfaceMineralOutcropsRoot';

    this.rockBaseGeo = new THREE.DodecahedronGeometry(0.68, 0);
    this.rockCapGeo = new THREE.DodecahedronGeometry(0.46, 0);
    this.veinGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.crystalGeo = new THREE.ConeGeometry(0.14, 0.56, 6);
    this.ringGeo = new THREE.RingGeometry(0.95, 1.16, 24);
    this.ringGeo.rotateX(-Math.PI * 0.5);

    this.stoneMat = new THREE.MeshStandardMaterial({
      color: 0x7b838e,
      roughness: 0.88,
      metalness: 0.08,
      flatShading: true,
    });
    this.darkSlateMat = new THREE.MeshStandardMaterial({
      color: 0x4b5360,
      roughness: 0.85,
      metalness: 0.14,
      flatShading: true,
    });
    this.coalMat = new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.52,
      metalness: 0.28,
      flatShading: true,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      color: 0xc27838,
      emissive: 0x451a03,
      emissiveIntensity: 0.25,
      roughness: 0.36,
      metalness: 0.72,
      flatShading: true,
    });
    this.crystalMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.25,
      flatShading: true,
    });
    this.copperMat = new THREE.MeshStandardMaterial({
      color: 0xd96b27,
      emissive: 0x3f1b06,
      emissiveIntensity: 0.2,
      roughness: 0.35,
      metalness: 0.75,
      flatShading: true,
    });
    this.tinMat = new THREE.MeshStandardMaterial({
      color: 0x9aa8b8,
      roughness: 0.42,
      metalness: 0.65,
      flatShading: true,
    });
    this.flintMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.3,
      metalness: 0.15,
      flatShading: true,
    });
    this.sulfurMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      emissive: 0x713f12,
      emissiveIntensity: 0.35,
      roughness: 0.55,
      metalness: 0.1,
      flatShading: true,
    });
    this.silverMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x334155,
      emissiveIntensity: 0.2,
      roughness: 0.25,
      metalness: 0.88,
      flatShading: true,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0x78350f,
      emissiveIntensity: 0.3,
      roughness: 0.24,
      metalness: 0.9,
      flatShading: true,
    });
    this.quartzMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xbae6fd,
      emissiveIntensity: 0.35,
      roughness: 0.2,
      metalness: 0.18,
      flatShading: true,
    });
    this.shellMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      roughness: 0.55,
      metalness: 0.08,
      flatShading: true,
    });

    scene.add(this.root);
  }

  private getAccentMaterial(kind: MineralOutcropKind): THREE.MeshStandardMaterial {
    switch (kind) {
      case 'coal_deposit':
        return this.coalMat;
      case 'iron_vein':
        return this.ironMat;
      case 'crystal_outcrop':
      case 'relic_monolith':
        return this.crystalMat;
      case 'copper_vein':
        return this.copperMat;
      case 'tin_vein':
        return this.tinMat;
      case 'flint_nodule':
        return this.flintMat;
      case 'sulfur_vent':
        return this.sulfurMat;
      case 'silver_vein':
        return this.silverMat;
      case 'gold_vein':
        return this.goldMat;
      case 'quartz_cluster':
        return this.quartzMat;
      case 'shell_cluster':
        return this.shellMat;
      default:
        return this.stoneMat;
    }
  }

  private buildOutcropGroup(node: MineralOutcropNode): OutcropRenderEntry {
    const group = new THREE.Group();
    group.name = `MineralOutcrop_${node.id}`;
    group.position.set(node.x, node.y, node.z);
    group.rotation.y = node.yaw;

    const baseMat =
      node.kind === 'coal_deposit' ||
      node.kind === 'iron_vein' ||
      node.kind === 'sulfur_vent' ||
      node.kind === 'relic_monolith'
        ? this.darkSlateMat
        : this.stoneMat;

    const base = new THREE.Mesh(this.rockBaseGeo, baseMat);
    base.scale.set(node.radius * 1.05, node.height * 0.62, node.radius * 0.96);
    base.position.set(0, node.height * 0.28, 0);
    base.rotation.set(0.14, 0.35, -0.08);
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const cap = new THREE.Mesh(this.rockCapGeo, baseMat);
    cap.scale.set(node.radius * 0.85, node.height * 0.6, node.radius * 0.8);
    cap.position.set(0.24, node.height * 0.56, -0.14);
    cap.rotation.set(-0.22, 0.8, 0.18);
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(cap);

    const accentMat = this.getAccentMaterial(node.kind);
    if (
      node.kind === 'crystal_outcrop' ||
      node.kind === 'quartz_cluster' ||
      node.kind === 'relic_monolith'
    ) {
      const crystalOffsets: Array<[number, number, number, number, number]> = [
        [0, node.height * 0.72, 0, 0.12, -0.1],
        [-0.22, node.height * 0.56, 0.18, 0.35, 0.28],
        [0.2, node.height * 0.58, -0.18, -0.28, -0.34],
      ];
      for (const [ox, oy, oz, rx, rz] of crystalOffsets) {
        const sp = new THREE.Mesh(this.crystalGeo, accentMat);
        sp.position.set(ox, oy, oz);
        sp.rotation.set(rx, 0.4, rz);
        sp.castShadow = true;
        group.add(sp);
      }
    } else if (node.kind !== 'stone_boulder') {
      const veinOffsets: Array<[number, number, number, number]> = [
        [-0.28, node.height * 0.42, 0.36, 1.1],
        [0.32, node.height * 0.54, 0.22, 0.95],
        [0.05, node.height * 0.68, -0.26, 0.85],
        [-0.36, node.height * 0.34, -0.22, 1.0],
      ];
      for (const [vx, vy, vz, sc] of veinOffsets) {
        const chunk = new THREE.Mesh(this.veinGeo, accentMat);
        chunk.position.set(vx, vy, vz);
        chunk.scale.setScalar(sc);
        chunk.rotation.set(vx * 2, vz * 3, vy);
        chunk.castShadow = true;
        group.add(chunk);
      }
    }

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.set(0, 0.06, 0);
    ringMesh.scale.setScalar(Math.max(0.75, node.radius));
    ringMesh.visible = false;
    group.add(ringMesh);

    this.root.add(group);
    return { id: node.id, group, ringMesh, ringMat };
  }

  public sync(
    nodes: readonly MineralOutcropNode[],
    targetedNodeId: string | null,
    targetDamageRatio: number,
    targetValidTool: boolean,
  ): void {
    const activeIds = new Set<string>();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      activeIds.add(node.id);
      let entry = this.entries.get(node.id);
      if (!entry) {
        entry = this.buildOutcropGroup(node);
        this.entries.set(node.id, entry);
      }
      entry.group.position.set(node.x, node.y, node.z);
      const isTargeted = targetedNodeId === node.id;
      entry.ringMesh.visible = isTargeted;
      if (isTargeted) {
        entry.ringMat.color.setHex(
          !targetValidTool
            ? 0xef4444
            : targetDamageRatio > 0.01
              ? 0xf59e0b
              : 0x34d399,
        );
      }
    }

    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(entry.group);
        entry.ringMat.dispose();
        this.entries.delete(id);
      }
    }
  }

  public dispose(): void {
    for (const entry of this.entries.values()) {
      this.root.remove(entry.group);
      entry.ringMat.dispose();
    }
    this.entries.clear();
    this.rockBaseGeo.dispose();
    this.rockCapGeo.dispose();
    this.veinGeo.dispose();
    this.crystalGeo.dispose();
    this.ringGeo.dispose();
    this.stoneMat.dispose();
    this.darkSlateMat.dispose();
    this.coalMat.dispose();
    this.ironMat.dispose();
    this.crystalMat.dispose();
    this.copperMat.dispose();
    this.tinMat.dispose();
    this.flintMat.dispose();
    this.sulfurMat.dispose();
    this.silverMat.dispose();
    this.goldMat.dispose();
    this.quartzMat.dispose();
    this.shellMat.dispose();
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }
}
