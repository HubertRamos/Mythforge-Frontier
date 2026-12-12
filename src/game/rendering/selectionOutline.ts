import * as THREE from 'three';

interface SavedEmissive {
  material: THREE.MeshStandardMaterial;
  emissiveHex: number;
  emissiveIntensity: number;
}

/**
 * Lightweight highlight controller that tints the currently targeted interactive
 * prop (door or runic waystone) via emissive glow and restores original material state cleanly.
 */
export class SelectionOutlineController {
  private colorHex: number;
  private activeId: string | null = null;
  private activeObject: THREE.Object3D | null = null;
  private savedEmissives: SavedEmissive[] = [];

  constructor(initialColorHex = 0x7dd3fc) {
    this.colorHex = initialColorHex;
  }

  public setColor(hex: number): void {
    if (this.colorHex === hex) return;
    this.colorHex = hex;
    for (let i = 0; i < this.savedEmissives.length; i++) {
      this.savedEmissives[i].material.emissive.setHex(this.colorHex);
    }
  }

  public setTarget(id: string | null, object: THREE.Object3D | null): void {
    if (id === this.activeId && object === this.activeObject) {
      return;
    }
    this.clear();
    if (!id || !object) return;

    this.activeId = id;
    this.activeObject = object;
    const seen = new Set<THREE.Material>();

    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (seen.has(mat)) continue;
        seen.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial) {
          this.savedEmissives.push({
            material: mat,
            emissiveHex: mat.emissive.getHex(),
            emissiveIntensity: mat.emissiveIntensity,
          });
          mat.emissive.setHex(this.colorHex);
          mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.38);
        }
      }
    });
  }

  public clear(): void {
    for (let i = 0; i < this.savedEmissives.length; i++) {
      const entry = this.savedEmissives[i];
      entry.material.emissive.setHex(entry.emissiveHex);
      entry.material.emissiveIntensity = entry.emissiveIntensity;
    }
    this.savedEmissives = [];
    this.activeId = null;
    this.activeObject = null;
  }

  public dispose(): void {
    this.clear();
  }
}
