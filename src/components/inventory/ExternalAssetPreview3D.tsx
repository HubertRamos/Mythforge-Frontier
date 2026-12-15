import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  disposeExternalAssetInstance,
  externalAssetLoader,
} from '../../game/assets/externalAssetLoader';

interface ExternalAssetPreview3DProps {
  externalAssetId: string;
  title?: string;
}

function detectSoftwareRenderer(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|Software|Mesa/i.test(rendererStr);
  } catch {
    return true;
  }
}

/**
 * Interactive 3D WebGL model preview for external VOXEL STUDIO assets inside the Inventory Inspector.
 * Uses on-demand rendering, RoomEnvironment PMREM, and automatic bounding-box camera framing.
 */
export const ExternalAssetPreview3D: React.FC<ExternalAssetPreview3DProps> = ({
  externalAssetId,
  title,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const renderFnRef = useRef<(() => void) | null>(null);
  const pivotRef = useRef<THREE.Group | null>(null);
  const orbitRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0.58, pitch: 0.68 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const [webGlAvailable, setWebGlAvailable] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const isSoftware = detectSoftwareRenderer();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftware,
        alpha: true,
        powerPreference: isSoftware ? 'low-power' : 'default',
      });
    } catch {
      setWebGlAvailable(false);
      return;
    }

    const width = Math.max(180, host.clientWidth || 240);
    const height = Math.max(132, host.clientHeight || 144);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.setPixelRatio(isSoftware ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.01, 20);

    const keyLight = new THREE.DirectionalLight(0xfff4e2, 2.1);
    keyLight.position.set(1.8, 2.8, 2.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.0);
    rimLight.position.set(-2.0, 1.4, -1.8);
    scene.add(rimLight);

    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.9);
    scene.add(hemi);

    const pedestalGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.008, 24);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.72,
      metalness: 0.22,
      envMapIntensity: 0.45,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.004;
    scene.add(pedestal);

    const pivot = new THREE.Group();
    scene.add(pivot);
    pivotRef.current = pivot;

    let radius = 0.06;
    let centerY = 0.024;

    const renderScene = () => {
      const dist = (radius / Math.sin(THREE.MathUtils.degToRad(17))) * 1.18;
      const { yaw, pitch } = orbitRef.current;
      const cosP = Math.cos(pitch);
      camera.position.set(
        Math.sin(yaw) * cosP * dist,
        centerY + Math.sin(pitch) * dist,
        Math.cos(yaw) * cosP * dist,
      );
      camera.lookAt(0, centerY, 0);
      renderer.render(scene, camera);
    };
    renderFnRef.current = renderScene;

    let disposed = false;
    setLoaded(false);

    void externalAssetLoader.instantiate(externalAssetId, 'preview').then((instance) => {
      if (disposed || !instance) return;
      pivot.add(instance);
      const box = new THREE.Box3().setFromObject(instance);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      // Keep bottom-center aligned on pedestal top (y = 0)
      instance.position.set(-center.x, -box.min.y, -center.z);
      centerY = size.y * 0.5;
      radius = Math.max(0.03, size.length() * 0.5);

      pedestal.scale.setScalar(Math.max(0.8, size.x / 0.08));
      setLoaded(true);
      renderScene();
    });

    renderScene();

    return () => {
      disposed = true;
      renderFnRef.current = null;
      pivotRef.current = null;
      while (pivot.children.length > 0) {
        const ch = pivot.children[0];
        pivot.remove(ch);
        disposeExternalAssetInstance(ch);
      }
      pedestalGeo.dispose();
      pedestalMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [externalAssetId]);

  return (
    <div
      data-testid="external-asset-preview-3d"
      data-external-asset-id={externalAssetId}
      data-loaded={loaded ? 'true' : 'false'}
      aria-label={title ? `Visualização 3D: ${title}` : 'Visualização 3D do modelo'}
      onPointerDown={(e) => {
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.x;
        const dy = e.clientY - dragRef.current.y;
        dragRef.current.x = e.clientX;
        dragRef.current.y = e.clientY;
        orbitRef.current.yaw += dx * 0.016;
        orbitRef.current.pitch = Math.max(
          -0.25,
          Math.min(1.25, orbitRef.current.pitch + dy * 0.012),
        );
        renderFnRef.current?.();
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      className="relative mt-2.5 w-full h-[142px] bg-gradient-to-b from-[#131b26] to-[#0b1017] border border-[#3a4759] cursor-grab active:cursor-grabbing overflow-hidden"
    >
      {webGlAvailable ? (
        <div ref={mountRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-[11px] text-[#94a3b8]">
          Visualização 3D indisponível
        </div>
      )}
      <div className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-[#090d13]/85 border border-[#c79248]/50 text-[9px] font-bold uppercase tracking-wider text-[#f4d799]">
        Modelo 3D
      </div>
      <div className="pointer-events-none absolute bottom-1 right-1.5 px-1.5 py-0.5 bg-[#090d13]/80 border border-[#334155] text-[9px] text-[#94a3b8]">
        Arraste para girar
      </div>
    </div>
  );
};
