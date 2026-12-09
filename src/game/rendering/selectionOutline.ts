import * as THREE from 'three';

/**
 * Renders a crisp 3D edge-contour outline strictly on the currently selected
 * interactive object (door, gate, or shrine). Clears immediately when target is null.
 */
export class SelectionOutlineController {
  private readonly edgesCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
  private readonly lineMaterial: THREE.LineBasicMaterial;
  private readonly activeLines: THREE.LineSegments[] = [];
  private activeTargetId: string | null = null;
  private activeRoot: THREE.Object3D | null = null;

  constructor(colorHex = 0x7dd3fc) {
    this.lineMaterial = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
      depthWrite: false,
    });
  }

  public getActiveTargetId(): string | null {
    return this.activeTargetId;
  }

  public setColor(colorHex: number): void {
    this.lineMaterial.color.setHex(colorHex);
  }

  public setTarget(targetId: string | null, rootObject: THREE.Object3D | null): void {
    if (this.activeTargetId === targetId && this.activeRoot === rootObject) {
      return;
    }

    this.clear();

    if (!targetId || !rootObject) {
      return;
    }

    this.activeTargetId = targetId;
    this.activeRoot = rootObject;

    rootObject.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      if (mesh.userData?.isSelectionOutline || mesh.userData?.targetKind === 'interactable') {
        return;
      }
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) {
        if (mat.every((m) => !m || m.visible === false)) return;
      } else if (mat && mat.visible === false) {
        return;
      }

      let edgesGeo = this.edgesCache.get(mesh.geometry);
      if (!edgesGeo) {
        edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 24);
        this.edgesCache.set(mesh.geometry, edgesGeo);
      }

      const line = new THREE.LineSegments(edgesGeo, this.lineMaterial);
      line.renderOrder = 6;
      line.scale.setScalar(1.006);
      line.raycast = () => {};
      line.userData.isSelectionOutline = true;
      line.userData.cameraIgnore = true;
      line.userData.cameraEnvIgnore = true;
      mesh.add(line);
      this.activeLines.push(line);
    });
  }

  public clear(): void {
    for (let i = 0; i < this.activeLines.length; i++) {
      const line = this.activeLines[i];
      line.parent?.remove(line);
    }
    this.activeLines.length = 0;
    this.activeTargetId = null;
    this.activeRoot = null;
  }

  public dispose(): void {
    this.clear();
    this.lineMaterial.dispose();
  }
}
