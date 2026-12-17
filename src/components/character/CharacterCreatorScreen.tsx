import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  externalAssetLoader,
  MfsAssetLoadStatus,
} from '../../game/assets/externalAssetLoader';
import {
  CharacterAppearanceConfig,
  cloneCharacterAppearance,
  computeScaledPlayerMetrics,
  createDefaultCharacterAppearance,
  MAX_HEIGHT_SCALE,
  MAX_PROPORTION_SCALE,
  MIN_HEIGHT_SCALE,
  MIN_PROPORTION_SCALE,
  sanitizeBodyScale,
} from '../../game/character/characterAppearance';
import {
  CharacterAssetManifest,
  getActiveCharacterAssetManifest,
  loadCharacterAssetManifest,
} from '../../game/character/characterAssetRegistry';
import {
  applyCharacterAppearance,
  buildCharacterRig,
  CharacterRig,
} from '../../game/rendering/characterModel';

export type CreatorTabId = 'hair' | 'face' | 'body';
export type CreatorCameraPresetId = 'full' | 'face' | 'profile' | 'back';

interface CharacterCreatorScreenProps {
  worldSeed: string;
  initialAppearance?: CharacterAppearanceConfig | null;
  onConfirm: (appearance: CharacterAppearanceConfig) => void;
  onBack: () => void;
}

interface OrbitState {
  yaw: number;
  pitch: number;
  distance: number;
  focusHeightFactor: number;
  targetYaw: number;
  targetPitch: number;
  targetDistance: number;
  targetFocusHeightFactor: number;
}

function createSolidTexture(rgba: [number, number, number, number]): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function createRadialShadowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const alpha = Math.max(0, 1 - r) ** 1.8 * 145;
      const idx = (y * size + x) * 4;
      data[idx] = 8;
      data[idx + 1] = 12;
      data[idx + 2] = 18;
      data[idx + 3] = Math.round(alpha);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

const CAMERA_PRESETS: Record<
  CreatorCameraPresetId,
  {
    label: string;
    yaw: number;
    pitch: number;
    distance: number;
    focusHeightFactor: number;
  }
> = {
  full: {
    label: 'Corpo Inteiro',
    yaw: 0.34,
    pitch: 0.14,
    distance: 4.35,
    focusHeightFactor: 0.92,
  },
  face: {
    label: 'Rosto',
    yaw: 0.14,
    pitch: 0.05,
    distance: 1.65,
    focusHeightFactor: 1.6,
  },
  profile: {
    label: 'Perfil',
    yaw: 1.48,
    pitch: 0.1,
    distance: 3.35,
    focusHeightFactor: 1.04,
  },
  back: {
    label: 'Costas',
    yaw: Math.PI - 0.24,
    pitch: 0.14,
    distance: 3.9,
    focusHeightFactor: 0.98,
  },
};

function renderMfsStatusBadge(status: MfsAssetLoadStatus): { label: string; className: string } {
  if (status === 'loaded') {
    return {
      label: 'MFS Carregado',
      className: 'text-[#86efac] bg-[#122b1e] border-[#2f6b47]',
    };
  }
  if (status === 'loading') {
    return {
      label: 'Carregando .mfs',
      className: 'text-[#7dd3fc] bg-[#132638] border-[#2b587a]',
    };
  }
  if (status === 'missing') {
    return {
      label: 'Arquivo .mfs Pendente',
      className: 'text-[#f3d49b] bg-[#2a2114] border-[#785a2a]',
    };
  }
  return {
    label: 'Formato .mfs',
    className: 'text-[#cbd5e1] bg-[#17212e] border-[#39485c]',
  };
}

export const CharacterCreatorScreen: React.FC<CharacterCreatorScreenProps> = ({
  worldSeed,
  initialAppearance,
  onConfirm,
  onBack,
}) => {
  const [manifest, setManifest] = useState<CharacterAssetManifest>(() =>
    getActiveCharacterAssetManifest(),
  );
  const [appearance, setAppearance] = useState<CharacterAppearanceConfig>(() =>
    cloneCharacterAppearance(initialAppearance ?? createDefaultCharacterAppearance()),
  );
  const [activeTab, setActiveTab] = useState<CreatorTabId>('hair');
  const [activeCameraPreset, setActiveCameraPreset] = useState<CreatorCameraPresetId>('full');
  const [previewPose, setPreviewPose] = useState<'idle' | 'walk'>('idle');
  const [webGlAvailable, setWebGlAvailable] = useState(true);
  const [modelSource, setModelSource] = useState<'mfs' | 'procedural_fallback'>(
    'procedural_fallback',
  );
  const [hairStatus, setHairStatus] = useState<MfsAssetLoadStatus>('idle');
  const [faceStatus, setFaceStatus] = useState<MfsAssetLoadStatus>('idle');

  const viewportHostRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<CharacterRig | null>(null);
  const appearanceRef = useRef<CharacterAppearanceConfig>(appearance);
  appearanceRef.current = appearance;
  const previewPoseRef = useRef<'idle' | 'walk'>(previewPose);
  previewPoseRef.current = previewPose;

  const orbitRef = useRef<OrbitState>({
    yaw: CAMERA_PRESETS.full.yaw,
    pitch: CAMERA_PRESETS.full.pitch,
    distance: CAMERA_PRESETS.full.distance,
    focusHeightFactor: CAMERA_PRESETS.full.focusHeightFactor,
    targetYaw: CAMERA_PRESETS.full.yaw,
    targetPitch: CAMERA_PRESETS.full.pitch,
    targetDistance: CAMERA_PRESETS.full.distance,
    targetFocusHeightFactor: CAMERA_PRESETS.full.focusHeightFactor,
  });

  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const metrics = useMemo(
    () => computeScaledPlayerMetrics(appearance.bodyScale, 0.42),
    [appearance.bodyScale],
  );

  const selectCameraPreset = (preset: CreatorCameraPresetId) => {
    const cfg = CAMERA_PRESETS[preset];
    setActiveCameraPreset(preset);
    orbitRef.current.targetYaw = cfg.yaw;
    orbitRef.current.targetPitch = cfg.pitch;
    orbitRef.current.targetDistance = cfg.distance;
    orbitRef.current.targetFocusHeightFactor = cfg.focusHeightFactor;
  };

  useEffect(() => {
    let active = true;
    void loadCharacterAssetManifest().then((loaded) => {
      if (!active) return;
      setManifest(loaded);
      const rig = rigRef.current;
      if (rig) {
        applyCharacterAppearance(rig, appearanceRef.current);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const host = viewportHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebGlAvailable(false);
      return;
    }

    const width = Math.max(320, host.clientWidth || 720);
    const height = Math.max(320, host.clientHeight || 680);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c131d);
    scene.fog = new THREE.Fog(0x0c131d, 7.5, 18);

    const roomEnv = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.08, 36);

    const keyLight = new THREE.DirectionalLight(0xfff0d8, 2.35);
    keyLight.position.set(2.8, 4.4, 3.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xa3c5e8, 0.95);
    fillLight.position.set(-2.9, 2.4, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x67e8f9, 1.35);
    rimLight.position.set(-1.8, 2.9, -3.1);
    scene.add(rimLight);

    const hemi = new THREE.HemisphereLight(0xaec6e2, 0x241d15, 0.95);
    scene.add(hemi);

    const shadowTex = createRadialShadowTexture();
    const bumpTex = createSolidTexture([128, 128, 128, 255]);

    const groundGeo = new THREE.CircleGeometry(7.2, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x101824,
      roughness: 0.92,
      metalness: 0.08,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.y = -0.14;
    scene.add(ground);

    const pedestalGeo = new THREE.CylinderGeometry(0.92, 1.08, 0.14, 36);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x212c3b,
      roughness: 0.72,
      metalness: 0.28,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.07;
    scene.add(pedestal);

    const ringGeo = new THREE.RingGeometry(0.84, 0.92, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xd4a054,
      roughness: 0.4,
      metalness: 0.72,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.004;
    scene.add(ring);

    void externalAssetLoader.preloadAll();
    const syncAttachmentStatuses = (targetRig: CharacterRig) => {
      setHairStatus(
        targetRig.hairSocket.children.length > 0
          ? 'loaded'
          : targetRig.attachmentStatuses.hair,
      );
      setFaceStatus(
        targetRig.faceSocket.children.length > 0
          ? 'loaded'
          : targetRig.attachmentStatuses.face,
      );
    };

    const rig = buildCharacterRig(shadowTex, bumpTex, {
      appearance: appearanceRef.current,
      onMfsModelApplied: (updatedRig) => {
        setModelSource(updatedRig.modelSource);
        syncAttachmentStatuses(updatedRig);
      },
      onAppearanceUpdated: (updatedRig) => {
        syncAttachmentStatuses(updatedRig);
      },
    });
    setModelSource(rig.modelSource);
    syncAttachmentStatuses(rig);
    rig.contactShadow.visible = true;
    scene.add(rig.root);
    rigRef.current = rig;

    const handleResize = () => {
      const nextW = Math.max(320, host.clientWidth || width);
      const nextH = Math.max(320, host.clientHeight || height);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(host);

    let rafId = 0;
    let disposed = false;
    let prevTime = performance.now();
    let animClock = 0;

    const tick = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      animClock += dt;

      const orb = orbitRef.current;
      const damp = 1 - Math.exp(-10 * dt);
      orb.yaw += (orb.targetYaw - orb.yaw) * damp;
      orb.pitch += (orb.targetPitch - orb.pitch) * damp;
      orb.distance += (orb.targetDistance - orb.distance) * damp;
      orb.focusHeightFactor += (orb.targetFocusHeightFactor - orb.focusHeightFactor) * damp;

      const activeApp = appearanceRef.current;
      const hScale = activeApp.bodyScale.heightScale;
      const pScale = activeApp.bodyScale.proportionScale;
      const shZSign = rig.modelSource === 'mfs' ? -1 : 1;

      rig.bodyPivot.position.set(0, 0, 0);
      rig.bodyPivot.scale.set(pScale, hScale, pScale);
      rig.contactShadow.scale.set(pScale, 1, pScale);

      if (previewPoseRef.current === 'walk') {
        const stride = Math.sin(animClock * 5.2);
        const bounce = Math.abs(Math.cos(animClock * 5.2)) * 0.022;
        rig.hips.position.y = rig.baseHipsY + bounce;
        rig.spine.rotation.set(0.06, -stride * 0.08, 0);
        rig.hipL.rotation.set(stride * 0.42, 0, 0);
        rig.hipR.rotation.set(-stride * 0.42, 0, 0);
        rig.kneeL.rotation.set(Math.max(0, -stride) * 0.46, 0, 0);
        rig.kneeR.rotation.set(Math.max(0, stride) * 0.46, 0, 0);
        rig.shoulderL.rotation.set(-stride * 0.34, 0, 0.14 * shZSign);
        rig.shoulderR.rotation.set(stride * 0.34, 0, -0.14 * shZSign);
        rig.elbowL.rotation.set(-0.22 - Math.max(0, stride) * 0.2, 0, 0);
        rig.elbowR.rotation.set(-0.22 - Math.max(0, -stride) * 0.2, 0, 0);
        rig.headGroup.rotation.set(Math.sin(animClock * 2.6) * 0.02, 0, 0);
        rig.cloak.rotation.set(0.14 + Math.sin(animClock * 10.4) * 0.04, 0, 0);
      } else {
        const breath = Math.sin(animClock * 2.1);
        rig.hips.position.y = rig.baseHipsY + breath * 0.008;
        rig.spine.rotation.set(0.015 + breath * 0.012, 0, 0);
        rig.hipL.rotation.set(0, 0, 0);
        rig.hipR.rotation.set(0, 0, 0);
        rig.kneeL.rotation.set(0, 0, 0);
        rig.kneeR.rotation.set(0, 0, 0);
        rig.shoulderL.rotation.set(breath * 0.02, 0, 0.14 * shZSign);
        rig.shoulderR.rotation.set(-breath * 0.02, 0, -0.14 * shZSign);
        rig.elbowL.rotation.set(-0.18, 0, 0);
        rig.elbowR.rotation.set(-0.18, 0, 0);
        rig.headGroup.rotation.set(breath * 0.018, Math.sin(animClock * 0.85) * 0.04, 0);
        rig.cloak.rotation.set(0.08 + breath * 0.02, 0, 0);
      }

      const focusY = orb.focusHeightFactor * hScale;
      const dist = orb.distance * Math.max(0.95, hScale * 0.98);
      const horiz = Math.cos(orb.pitch) * dist;
      camera.position.set(
        Math.sin(orb.yaw) * horiz,
        focusY + Math.sin(orb.pitch) * dist,
        Math.cos(orb.yaw) * horiz,
      );
      camera.lookAt(0, focusY, 0);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      rigRef.current = null;
      rig.dispose();
      pedestalGeo.dispose();
      pedestalMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      shadowTex.dispose();
      bumpTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    applyCharacterAppearance(rig, appearance);
  }, [appearance]);

  const handleHairSelect = (styleId: string) => {
    setAppearance((prev) => ({
      ...prev,
      hair: { styleId },
    }));
  };

  const handleFaceSelect = (styleId: string) => {
    setAppearance((prev) => ({
      ...prev,
      face: { styleId },
    }));
  };

  const handleBodySelect = (baseBodyId: string) => {
    setAppearance((prev) => ({
      ...prev,
      baseBodyId,
    }));
  };

  const updateScale = (patch: Partial<CharacterAppearanceConfig['bodyScale']>) => {
    setAppearance((prev) => ({
      ...prev,
      bodyScale: sanitizeBodyScale({ ...prev.bodyScale, ...patch }),
    }));
  };

  const handleResetAll = () => {
    setAppearance(createDefaultCharacterAppearance());
  };

  const hairBadge = renderMfsStatusBadge(hairStatus);
  const faceBadge = renderMfsStatusBadge(faceStatus);

  return (
    <div
      data-testid="character-creator-screen"
      data-model-source={modelSource}
      data-hair-style={appearance.hair.styleId}
      data-face-style={appearance.face.styleId}
      data-hair-status={hairStatus}
      data-face-status={faceStatus}
      data-height-scale={appearance.bodyScale.heightScale.toFixed(2)}
      data-proportion-scale={appearance.bodyScale.proportionScale.toFixed(2)}
      className="fixed inset-0 z-30 flex flex-col bg-[#0b1017] text-[#e2e8f0] select-none"
    >
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-5 md:px-7 border-b border-[#2b3748] bg-[#101822] flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex flex-col">
            <h1 className="text-base md:text-lg font-extrabold tracking-wider uppercase text-[#f4efe6] font-serif">
              Criação de Personagem
            </h1>
            <span className="text-[11px] tracking-wide text-[#94a3b8] truncate">
              Seed da Aventura: <span className="font-mono text-[#cbd5e1]">{worldSeed}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            data-testid="creator-back-btn"
            onClick={onBack}
            className="px-4 py-2 text-xs md:text-sm font-bold tracking-wider uppercase text-[#cbd5e1] bg-[#182230] hover:bg-[#223044] border border-[#47586e] transition-colors cursor-pointer"
          >
            Voltar
          </button>
          <button
            type="button"
            data-testid="creator-confirm-btn"
            onClick={() => onConfirm(cloneCharacterAppearance(appearance))}
            className="px-5 py-2 text-xs md:text-sm font-bold tracking-wider uppercase text-[#141920] bg-[#d4a054] hover:bg-[#e5b568] border-2 border-[#f3d49b] shadow-md transition-colors cursor-pointer"
          >
            Confirmar e Entrar
          </button>
        </div>
      </header>

      {/* Main Split Studio */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Center / Left 3D Stage */}
        <section className="relative flex-1 min-h-[340px] bg-[#0c131d] overflow-hidden">
          {webGlAvailable ? (
            <div
              ref={viewportHostRef}
              data-testid="creator-3d-viewport"
              onPointerDown={(e) => {
                dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!dragRef.current.active) return;
                const dx = e.clientX - dragRef.current.lastX;
                const dy = e.clientY - dragRef.current.lastY;
                dragRef.current.lastX = e.clientX;
                dragRef.current.lastY = e.clientY;
                orbitRef.current.targetYaw += dx * 0.011;
                orbitRef.current.targetPitch = Math.max(
                  -0.38,
                  Math.min(0.55, orbitRef.current.targetPitch + dy * 0.008),
                );
              }}
              onPointerUp={(e) => {
                dragRef.current.active = false;
                e.currentTarget.releasePointerCapture?.(e.pointerId);
              }}
              onPointerCancel={() => {
                dragRef.current.active = false;
              }}
              onWheel={(e) => {
                const nextDist = orbitRef.current.targetDistance + e.deltaY * 0.0024;
                orbitRef.current.targetDistance = Math.max(1.35, Math.min(5.2, nextDist));
              }}
              className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-sm text-[#94a3b8]">
              Pré-visualização 3D indisponível neste dispositivo
            </div>
          )}

          {/* Top-Left Metrics Strip */}
          <div className="pointer-events-none absolute top-4 left-4 px-3 py-2 bg-[#0e1620]/90 border border-[#314054] text-xs space-y-0.5">
            <div className="font-semibold text-[#f4efe6]">
              Altura:{' '}
              <span className="text-[#d4a054]">{metrics.visualHeightMeters.toFixed(2)} m</span> ·
              Porte:{' '}
              <span className="text-[#7dd3fc]">
                {Math.round(appearance.bodyScale.proportionScale * 100)}%
              </span>
            </div>
            <div className="text-[11px] text-[#94a3b8]">
              Arraste para girar 360° · Roda do mouse para zoom
            </div>
          </div>

          {/* Bottom Camera Angle & Pose Bar */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#0e1620]/95 border border-[#354458] shadow-lg whitespace-nowrap">
            {(Object.keys(CAMERA_PRESETS) as CreatorCameraPresetId[]).map((presetId) => {
              const selected = activeCameraPreset === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  data-testid={`creator-camera-${presetId}`}
                  onClick={() => selectCameraPreset(presetId)}
                  className={`px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#d4a054] text-[#141920] border-[#f3d49b]'
                      : 'bg-[#17212e] text-[#cbd5e1] border-[#39485c] hover:bg-[#212f42]'
                  }`}
                >
                  {CAMERA_PRESETS[presetId].label}
                </button>
              );
            })}
            <span className="w-px h-4 bg-[#354458] mx-0.5 inline-block" />
            <button
              type="button"
              data-testid="creator-pose-toggle"
              onClick={() => setPreviewPose((prev) => (prev === 'idle' ? 'walk' : 'idle'))}
              className={`px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase border transition-colors cursor-pointer ${
                previewPose === 'walk'
                  ? 'bg-[#17364c] text-[#7dd3fc] border-[#38bdf8]'
                  : 'bg-[#17212e] text-[#cbd5e1] border-[#39485c] hover:bg-[#212f42]'
              }`}
            >
              {previewPose === 'walk' ? 'Pose: Caminhando' : 'Pose: Parado'}
            </button>
          </div>
        </section>

        {/* Right Controls Panel */}
        <aside className="w-full lg:w-[440px] xl:w-[470px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#2b3748] bg-[#101720] flex flex-col min-h-0 max-h-[48vh] lg:max-h-none">
          {/* 3 Domain Tabs (Strictly Scoped: Hair, Face, Body Scale) */}
          <nav className="grid grid-cols-3 border-b border-[#2b3748] bg-[#0d131b] shrink-0">
            {[
              { id: 'hair' as const, label: 'Cabelo' },
              { id: 'face' as const, label: 'Rosto' },
              { id: 'body' as const, label: 'Corpo' },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`creator-tab-${tab.id}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === 'face') selectCameraPreset('face');
                    else if (tab.id === 'body') selectCameraPreset('full');
                  }}
                  className={`py-3 text-xs md:text-sm font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#f3d49b] border-[#d4a054] bg-[#16202c]'
                      : 'text-[#94a3b8] border-transparent hover:text-[#e2e8f0] hover:bg-[#131c27]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Active Tab Options */}
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
            {activeTab === 'hair' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]">
                    Modelo de Cabelo (.mfs)
                  </h2>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide border ${hairBadge.className}`}
                  >
                    {hairBadge.label}
                  </span>
                </div>

                <div className="space-y-2">
                  {manifest.hair.map((entry) => {
                    const active = appearance.hair.styleId === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        data-testid={`hair-style-${entry.id}`}
                        onClick={() => handleHairSelect(entry.id)}
                        className={`w-full p-3 text-left border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#262016] border-[#d4a054] text-[#f8efe0]'
                            : 'bg-[#151e2a] border-[#2e3c4e] text-[#cbd5e1] hover:border-[#4b5f78]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{entry.name}</span>
                          <span className="text-[10px] font-mono text-[#94a3b8]">{entry.id}</span>
                        </div>
                        <div className="text-[11px] text-[#94a3b8] mt-1 leading-snug">
                          {entry.description}
                        </div>
                        <div className="text-[10px] font-mono text-[#7dd3fc] mt-1.5 break-all">
                          public{entry.path}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="p-3.5 bg-[#0e151f] border border-[#283546] text-xs text-[#94a3b8] space-y-1.5">
                  <div className="font-bold text-[#cbd5e1] uppercase tracking-wide text-[11px]">
                    Encaixe Modular (hairSocket)
                  </div>
                  <p className="leading-relaxed">
                    Exporte seu modelo no MYTHFORGE VOXEL STUDIO em formato{' '}
                    <span className="font-mono text-[#cbd5e1]">.mfs</span> para{' '}
                    <span className="font-mono text-[#d4a054] break-all">
                      public/assets/models/characters/player/hair/cabelo_base.mfs
                    </span>
                    . O cabelo acompanha automaticamente cabeça, animações e escala corporal.
                  </p>
                </div>
              </>
            )}

            {activeTab === 'face' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]">
                    Modelo de Rosto (.mfs)
                  </h2>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide border ${faceBadge.className}`}
                  >
                    {faceBadge.label}
                  </span>
                </div>

                <div className="space-y-2">
                  {manifest.face.map((entry) => {
                    const active = appearance.face.styleId === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        data-testid={`face-style-${entry.id}`}
                        onClick={() => handleFaceSelect(entry.id)}
                        className={`w-full p-3 text-left border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#262016] border-[#d4a054] text-[#f8efe0]'
                            : 'bg-[#151e2a] border-[#2e3c4e] text-[#cbd5e1] hover:border-[#4b5f78]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{entry.name}</span>
                          <span className="text-[10px] font-mono text-[#94a3b8]">{entry.id}</span>
                        </div>
                        <div className="text-[11px] text-[#94a3b8] mt-1 leading-snug">
                          {entry.description}
                        </div>
                        <div className="text-[10px] font-mono text-[#7dd3fc] mt-1.5 break-all">
                          public{entry.path}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="p-3.5 bg-[#0e151f] border border-[#283546] text-xs text-[#94a3b8] space-y-1.5">
                  <div className="font-bold text-[#cbd5e1] uppercase tracking-wide text-[11px]">
                    Encaixe Frontal (faceSocket)
                  </div>
                  <p className="leading-relaxed">
                    Exporte seu modelo no MYTHFORGE VOXEL STUDIO em formato{' '}
                    <span className="font-mono text-[#cbd5e1]">.mfs</span> para{' '}
                    <span className="font-mono text-[#d4a054] break-all">
                      public/assets/models/characters/player/face/rosto_base.mfs
                    </span>
                    . A face encaixa alinhada à frente da cabeça e segue a escala do personagem.
                  </p>
                </div>
              </>
            )}

            {activeTab === 'body' && (
              <>
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1] mb-2">
                    Corpo Base (.mfs)
                  </h2>
                  <div className="space-y-2">
                    {manifest.bodies.map((entry) => {
                      const active = appearance.baseBodyId === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          data-testid={`body-model-${entry.id}`}
                          onClick={() => handleBodySelect(entry.id)}
                          className={`w-full p-3 text-left border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#262016] border-[#d4a054] text-[#f8efe0]'
                              : 'bg-[#151e2a] border-[#2e3c4e] text-[#cbd5e1] hover:border-[#4b5f78]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold">{entry.name}</span>
                            <span className="text-[10px] font-mono text-[#86efac]">
                              {modelSource === 'mfs' ? 'MFS Ativo' : 'Fallback'}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-[#7dd3fc] mt-1 break-all">
                            public{entry.path}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-4 bg-[#151e2a] border border-[#2e3c4e] space-y-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="creator-height-slider"
                      className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]"
                    >
                      Altura Corporal
                    </label>
                    <span className="text-xs font-mono font-bold text-[#d4a054]">
                      {appearance.bodyScale.heightScale.toFixed(2)}x (
                      {metrics.visualHeightMeters.toFixed(2)} m)
                    </span>
                  </div>
                  <input
                    id="creator-height-slider"
                    data-testid="body-height-slider"
                    type="range"
                    min={MIN_HEIGHT_SCALE}
                    max={MAX_HEIGHT_SCALE}
                    step={0.01}
                    value={appearance.bodyScale.heightScale}
                    onChange={(e) => updateScale({ heightScale: Number(e.target.value) })}
                    className="w-full accent-[#d4a054] cursor-pointer"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Compacto', val: 0.92 },
                      { label: 'Padrão', val: 1.0 },
                      { label: 'Alto', val: 1.12 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => updateScale({ heightScale: preset.val })}
                        className={`py-1.5 text-[11px] font-bold uppercase border transition-colors cursor-pointer ${
                          Math.abs(appearance.bodyScale.heightScale - preset.val) < 0.015
                            ? 'bg-[#262016] border-[#d4a054] text-[#f8efe0]'
                            : 'bg-[#101720] border-[#2e3c4e] text-[#94a3b8] hover:text-[#e2e8f0]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 bg-[#151e2a] border border-[#2e3c4e] space-y-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="creator-proportion-slider"
                      className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]"
                    >
                      Proporção / Porte
                    </label>
                    <span className="text-xs font-mono font-bold text-[#7dd3fc]">
                      {Math.round(appearance.bodyScale.proportionScale * 100)}%
                    </span>
                  </div>
                  <input
                    id="creator-proportion-slider"
                    data-testid="body-proportion-slider"
                    type="range"
                    min={MIN_PROPORTION_SCALE}
                    max={MAX_PROPORTION_SCALE}
                    step={0.01}
                    value={appearance.bodyScale.proportionScale}
                    onChange={(e) => updateScale({ proportionScale: Number(e.target.value) })}
                    className="w-full accent-[#7dd3fc] cursor-pointer"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Esguio', val: 0.92 },
                      { label: 'Equilibrado', val: 1.0 },
                      { label: 'Robusto', val: 1.1 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => updateScale({ proportionScale: preset.val })}
                        className={`py-1.5 text-[11px] font-bold uppercase border transition-colors cursor-pointer ${
                          Math.abs(appearance.bodyScale.proportionScale - preset.val) < 0.015
                            ? 'bg-[#152533] border-[#38bdf8] text-[#e0f2fe]'
                            : 'bg-[#101720] border-[#2e3c4e] text-[#94a3b8] hover:text-[#e2e8f0]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3.5 bg-[#0e151f] border border-[#283546] text-xs text-[#94a3b8] space-y-1">
                  <div className="font-bold text-[#cbd5e1] uppercase tracking-wide text-[11px]">
                    Ajuste Proporcional Sincronizado
                  </div>
                  <p className="leading-relaxed">
                    Os pés permanecem alinhados ao solo e a altura da câmera, colisão física e
                    passagem por portas adaptam-se automaticamente à sua escala.
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Panel Footer */}
          <footer className="px-5 py-3 border-t border-[#2b3748] bg-[#0d131b] flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              data-testid="creator-reset-btn"
              onClick={handleResetAll}
              className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#cbd5e1] bg-[#16202d] hover:bg-[#1f2c3d] border border-[#3a4a60] transition-colors cursor-pointer"
            >
              Redefinir Padrão
            </button>
          </footer>
        </aside>
      </div>
    </div>
  );
};
