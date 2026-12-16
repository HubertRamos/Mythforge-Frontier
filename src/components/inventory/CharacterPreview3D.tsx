import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  CharacterAppearanceConfig,
  createDefaultCharacterAppearance,
} from '../../game/character/characterAppearance';
import { loadCharacterAssetManifest } from '../../game/character/characterAssetRegistry';
import { CharacterArmorVisualState } from '../../game/equipment/equipmentSystem';
import {
  applyArmorVisualState,
  applyCharacterAppearance,
  buildCharacterRig,
  CharacterRig,
  syncRigHeldExternalItem,
} from '../../game/rendering/characterModel';

interface CharacterPreview3DProps {
  armorVisual: CharacterArmorVisualState;
  activeHotbarItemId?: string | null;
  appearance?: CharacterAppearanceConfig | null;
}

function createSolidTexture(rgba: [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(rgba);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Interactive 3D Character Viewport embedded inside the Inventory Equipment panel.
 * Reflects equipped armor, off-hand shield/quiver, main-hand sword/bow, and character appearance in real time.
 * Uses on-demand rendering to remain lightweight even under software WebGL.
 */
export const CharacterPreview3D: React.FC<CharacterPreview3DProps> = ({
  armorVisual,
  activeHotbarItemId,
  appearance,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<CharacterRig | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const renderFnRef = useRef<(() => void) | null>(null);
  const appearanceRef = useRef<CharacterAppearanceConfig | null>(appearance ?? null);
  appearanceRef.current = appearance ?? null;
  const yawRef = useRef<number>(0.38);
  const draggingRef = useRef<{ active: boolean; lastX: number }>({ active: false, lastX: 0 });
  const [webGlAvailable, setWebGlAvailable] = useState(true);
  const [modelSource, setModelSource] = useState<string>('procedural_fallback');

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebGlAvailable(false);
      return;
    }

    const width = Math.max(180, host.clientWidth || 220);
    const height = Math.max(220, host.clientHeight || 280);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
    const initialScale = appearanceRef.current?.bodyScale.heightScale ?? 1.0;
    camera.position.set(0, 1.35 * initialScale, 3.35 * Math.max(1, initialScale));
    camera.lookAt(0, 1.0 * initialScale, 0);
    cameraRef.current = camera;

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.3);
    keyLight.position.set(2.2, 3.4, 2.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x67e8f9, 1.25);
    rimLight.position.set(-2.5, 2.2, -1.8);
    scene.add(rimLight);

    const hemi = new THREE.HemisphereLight(0x9fb8d8, 0x262018, 1.05);
    scene.add(hemi);

    const shadowTex = createSolidTexture([0, 0, 0, 0]);
    const bumpTex = createSolidTexture([128, 128, 128, 255]);
    const applyPreviewPose = (targetRig: CharacterRig, holdsExternal: boolean) => {
      const shZSign = targetRig.modelSource === 'mfs' ? -1 : 1;
      targetRig.shoulderR.rotation.set(
        holdsExternal ? -0.34 : 0,
        0,
        holdsExternal ? -0.16 * shZSign : -0.1 * shZSign,
      );
      targetRig.shoulderL.rotation.set(0, 0, 0.1 * shZSign);
      targetRig.elbowR.rotation.set(holdsExternal ? -0.79 : 0, 0, 0);
      targetRig.elbowL.rotation.set(-0.14, 0, 0);
    };

    void loadCharacterAssetManifest().then(() => {
      const currentRig = rigRef.current;
      if (currentRig) {
        applyCharacterAppearance(
          currentRig,
          appearanceRef.current ?? createDefaultCharacterAppearance(),
        );
        renderFnRef.current?.();
      }
    });

    const rig = buildCharacterRig(shadowTex, bumpTex, {
      appearance: appearanceRef.current ?? createDefaultCharacterAppearance(),
      onMfsModelApplied: (updatedRig) => {
        setModelSource(updatedRig.modelSource);
        const holdingExt = updatedRig.heldExternalItemPivot.visible;
        applyPreviewPose(updatedRig, holdingExt);
        renderFnRef.current?.();
      },
      onAppearanceUpdated: () => {
        renderFnRef.current?.();
      },
    });
    setModelSource(rig.modelSource);
    rig.contactShadow.visible = false;

    const pedestalGeo = new THREE.CylinderGeometry(0.68, 0.78, 0.14, 24);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      roughness: 0.72,
      metalness: 0.25,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.07;
    scene.add(pedestal);

    const ringGeo = new THREE.RingGeometry(0.64, 0.7, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xc79248, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.005;
    scene.add(ring);

    scene.add(rig.root);
    rigRef.current = rig;

    const renderPreview = () => {
      rig.root.rotation.y = yawRef.current;
      renderer.render(scene, camera);
    };
    renderFnRef.current = renderPreview;

    const isBow =
      armorVisual.equippedWeaponId === 'oak_longbow' ||
      armorVisual.equippedWeaponId === 'ashwood_bow';
    const isSword =
      armorVisual.equippedWeaponId === 'ironbrand_sword' ||
      armorVisual.equippedWeaponId === 'runesteel_sword';
    applyArmorVisualState(rig, armorVisual, isBow, armorVisual.equippedWeaponId);
    rig.swordPivot.visible = isSword;
    rig.bowPivot.visible = isBow;
    rig.shovelPivot.visible = false;
    rig.pickaxePivot.visible = false;
    rig.axePivot.visible = false;
    rig.levelerPivot.visible = false;
    rig.explosivePivot.visible = false;
    const holdsExternal =
      !isSword &&
      !isBow &&
      syncRigHeldExternalItem(rig, activeHotbarItemId, () => renderFnRef.current?.());
    applyPreviewPose(rig, holdsExternal);
    renderPreview();

    return () => {
      renderFnRef.current = null;
      rigRef.current = null;
      cameraRef.current = null;
      rig.dispose();
      pedestalGeo.dispose();
      pedestalMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      shadowTex.dispose();
      bumpTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const rig = rigRef.current;
    const camera = cameraRef.current;
    if (!rig) return;
    if (appearance) {
      applyCharacterAppearance(rig, appearance);
      if (camera) {
        const hScale = appearance.bodyScale.heightScale;
        camera.position.set(0, 1.35 * hScale, 3.35 * Math.max(1, hScale));
        camera.lookAt(0, 1.0 * hScale, 0);
      }
    }
    const isBow =
      armorVisual.equippedWeaponId === 'oak_longbow' ||
      armorVisual.equippedWeaponId === 'ashwood_bow';
    const isSword =
      armorVisual.equippedWeaponId === 'ironbrand_sword' ||
      armorVisual.equippedWeaponId === 'runesteel_sword';
    rig.swordPivot.visible = isSword;
    rig.bowPivot.visible = isBow;
    rig.shovelPivot.visible = false;
    rig.pickaxePivot.visible = false;
    rig.axePivot.visible = false;
    rig.levelerPivot.visible = false;
    rig.explosivePivot.visible = false;
    applyArmorVisualState(rig, armorVisual, isBow, armorVisual.equippedWeaponId);
    const holdsExternal =
      !isSword &&
      !isBow &&
      syncRigHeldExternalItem(rig, activeHotbarItemId, () => renderFnRef.current?.());
    const shZSign = rig.modelSource === 'mfs' ? -1 : 1;
    rig.shoulderR.rotation.set(
      holdsExternal ? -0.34 : 0,
      0,
      holdsExternal ? -0.16 * shZSign : -0.1 * shZSign,
    );
    rig.shoulderL.rotation.set(0, 0, 0.1 * shZSign);
    rig.elbowR.rotation.set(holdsExternal ? -0.79 : 0, 0, 0);
    rig.elbowL.rotation.set(-0.14, 0, 0);
    renderFnRef.current?.();
  }, [armorVisual, activeHotbarItemId, appearance]);

  return (
    <div
      data-testid="inventory-character-preview"
      data-model-source={modelSource}
      data-hair-style={appearance?.hair.styleId ?? 'default'}
      data-face-style={appearance?.face.styleId ?? 'default'}
      data-height-scale={appearance?.bodyScale.heightScale.toFixed(2) ?? '1.00'}
      data-head-armor={String(armorVisual.hasHeadArmor)}
      data-chest-armor={String(armorVisual.hasChestArmor)}
      data-gloves-armor={String(armorVisual.hasGlovesArmor)}
      data-legs-armor={String(armorVisual.hasLegsArmor)}
      data-boots-armor={String(armorVisual.hasBootsArmor)}
      data-offhand-shield={String(armorVisual.hasOffHandShield)}
      data-offhand-quiver={String(armorVisual.hasOffHandQuiver)}
      data-weapon-id={armorVisual.equippedWeaponId ?? 'none'}
      onPointerDown={(e) => {
        draggingRef.current = { active: true, lastX: e.clientX };
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current.active) return;
        const dx = e.clientX - draggingRef.current.lastX;
        draggingRef.current.lastX = e.clientX;
        yawRef.current += dx * 0.015;
        renderFnRef.current?.();
      }}
      onPointerUp={() => {
        draggingRef.current.active = false;
      }}
      onPointerLeave={() => {
        draggingRef.current.active = false;
      }}
      className="relative w-full h-[250px] bg-gradient-to-b from-[#131b26] to-[#0b1017] border border-[#3a4759] cursor-grab active:cursor-grabbing overflow-hidden"
    >
      {webGlAvailable ? (
        <div ref={mountRef} className="w-full h-full" />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-xs text-[#94a3b8]">
          Visualização 3D indisponível
        </div>
      )}
      <div className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-[#090d13]/85 border border-[#334155] text-[10px] text-[#94a3b8] whitespace-nowrap">
        Arraste para girar
      </div>
    </div>
  );
};
