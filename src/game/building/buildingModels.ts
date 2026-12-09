import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILDING_PIECES } from './buildingCatalog';
import {
  BUILDING_CELL_SIZE,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WALL_THICKNESS,
  BuildingMaterialTier,
  BuildingPieceId,
  SettlementArchitecturalModuleId,
} from './buildingTypes';

export interface BuildingMaterialPalette {
  plankMat: THREE.MeshStandardMaterial;
  plankAltMat: THREE.MeshStandardMaterial;
  timberMat: THREE.MeshStandardMaterial;
  shingleMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
  clothMat: THREE.MeshStandardMaterial;
  emberMat: THREE.MeshStandardMaterial;
  crystalMat: THREE.MeshStandardMaterial;
}

export interface BuildingModelLibrary {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  shingleAlbedo: THREE.CanvasTexture;
  createPieceMesh: (
    pieceId: BuildingPieceId,
    tier: BuildingMaterialTier,
    isPreview: boolean,
    culturalAccentHex?: string,
  ) => THREE.Group;
  createSettlementPropMesh: (
    kind: SettlementArchitecturalModuleId,
    tier: BuildingMaterialTier,
    culturalAccentHex?: string,
  ) => THREE.Group;
  setPreviewVisualState: (
    group: THREE.Group,
    valid: boolean,
    snapped: boolean,
  ) => void;
  setTargetHighlight: (group: THREE.Group, highlighted: boolean) => void;
  setDoorOpenVisual: (group: THREE.Group, isOpen: boolean, dt?: number) => void;
  setOnMaterialCreated?: (cb: (mat: THREE.Material) => void) => void;
  dispose: () => void;
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function createWoodTextures(maxAnisotropy: number) {
  // 1. Timber grain albedo & bump
  const wCanvas = document.createElement('canvas');
  wCanvas.width = 256;
  wCanvas.height = 256;
  const wCtx = wCanvas.getContext('2d')!;

  const wbCanvas = document.createElement('canvas');
  wbCanvas.width = 256;
  wbCanvas.height = 256;
  const wbCtx = wbCanvas.getContext('2d')!;

  wCtx.fillStyle = '#8b613c';
  wCtx.fillRect(0, 0, 256, 256);
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const streak = Math.sin(y * 0.24) * 10 + (hash2(y, 3) - 0.5) * 16;
    const r = Math.min(255, Math.max(0, 134 + streak));
    const g = Math.min(255, Math.max(0, 92 + streak * 0.7));
    const b = Math.min(255, Math.max(0, 56 + streak * 0.45));
    wCtx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
    wCtx.fillRect(0, y, 256, 1);

    const bv = Math.min(255, Math.max(0, 128 + streak * 1.6));
    wbCtx.fillStyle = `rgb(${Math.round(bv)},${Math.round(bv)},${Math.round(bv)})`;
    wbCtx.fillRect(0, y, 256, 1);
  }

  // Plank seam lines
  wCtx.fillStyle = 'rgba(34, 20, 10, 0.55)';
  wbCtx.fillStyle = '#383838';
  for (let y = 32; y < 256; y += 64) {
    wCtx.fillRect(0, y, 256, 2);
    wbCtx.fillRect(0, y, 256, 3);
  }

  const woodAlbedo = new THREE.CanvasTexture(wCanvas);
  woodAlbedo.colorSpace = THREE.SRGBColorSpace;
  woodAlbedo.wrapS = THREE.RepeatWrapping;
  woodAlbedo.wrapT = THREE.RepeatWrapping;
  woodAlbedo.anisotropy = maxAnisotropy;

  const woodBump = new THREE.CanvasTexture(wbCanvas);
  woodBump.wrapS = THREE.RepeatWrapping;
  woodBump.wrapT = THREE.RepeatWrapping;
  woodBump.anisotropy = maxAnisotropy;

  // 2. Shingle course albedo
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 256;
  const sCtx = sCanvas.getContext('2d')!;
  sCtx.fillStyle = '#62422a';
  sCtx.fillRect(0, 0, 256, 256);

  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const tone = 82 + Math.floor(hash2(col + 5, row + 19) * 32);
      sCtx.fillStyle = `rgb(${tone + 12}, ${Math.floor(tone * 0.72)}, ${Math.floor(tone * 0.48)})`;
      sCtx.fillRect(x + 1, y + 1, 30, 30);
    }
    sCtx.fillStyle = 'rgba(20, 12, 8, 0.45)';
    sCtx.fillRect(0, y + 30, 256, 2);
  }

  const shingleAlbedo = new THREE.CanvasTexture(sCanvas);
  shingleAlbedo.colorSpace = THREE.SRGBColorSpace;
  shingleAlbedo.wrapS = THREE.RepeatWrapping;
  shingleAlbedo.wrapT = THREE.RepeatWrapping;
  shingleAlbedo.anisotropy = maxAnisotropy;

  return { woodAlbedo, woodBump, shingleAlbedo };
}

export function createBuildingModelLibrary(
  stoneAlbedo: THREE.Texture,
  stoneBump: THREE.Texture,
  maxAnisotropy: number,
): BuildingModelLibrary {
  const { woodAlbedo, woodBump, shingleAlbedo } = createWoodTextures(maxAnisotropy);
  const trackedGeometries: THREE.BufferGeometry[] = [];
  const trackedMaterials: THREE.Material[] = [];
  let onMaterialCreated: ((mat: THREE.Material) => void) | null = null;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMaterials.push(m);
    if (onMaterialCreated) {
      onMaterialCreated(m);
    }
    return m;
  };

  // Shared preview ghost materials (cloned once for valid-snap, valid-free, invalid)
  const previewSnapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.52,
      roughness: 0.4,
      metalness: 0.15,
      depthWrite: false,
    }),
  );
  const previewFreeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.5,
      roughness: 0.45,
      metalness: 0.1,
      depthWrite: false,
    }),
  );
  const previewInvalidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0xdc2626,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.48,
      roughness: 0.45,
      metalness: 0.1,
      depthWrite: false,
    }),
  );

  // Cache reusable geometry builders per piece
  const geoCache = new Map<string, THREE.BufferGeometry>();
  const getBox = (w: number, h: number, d: number): THREE.BufferGeometry => {
    const key = `box:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
    let g = geoCache.get(key);
    if (!g) {
      g = trackGeo(new THREE.BoxGeometry(w, h, d));
      geoCache.set(key, g);
    }
    return g;
  };
  const getCyl = (rt: number, rb: number, h: number, segs: number): THREE.BufferGeometry => {
    const key = `cyl:${rt.toFixed(3)}:${rb.toFixed(3)}:${h.toFixed(3)}:${segs}`;
    let g = geoCache.get(key);
    if (!g) {
      g = trackGeo(new THREE.CylinderGeometry(rt, rb, h, segs));
      geoCache.set(key, g);
    }
    return g;
  };

  // Extruded stringer geometry for Stair (side carriage beam ascending from +Z to -Z)
  const buildStringerGeo = (): THREE.BufferGeometry => {
    const key = 'stair_stringer';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const H = BUILDING_WALL_HEIGHT;
    const shape = new THREE.Shape();
    // Shape in X-Y plane (later rotated +90 deg around Y so +X maps to -Z!)
    shape.moveTo(-half, 0);
    shape.lineTo(-half + 0.36, 0);
    shape.lineTo(half, H - 0.34);
    shape.lineTo(half, H);
    shape.lineTo(half - 0.28, H);
    shape.lineTo(-half, 0.28);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
      }),
    );
    g.rotateY(Math.PI * 0.5);
    g.translate(-0.07, 0, 0);
    geoCache.set(key, g);
    return g;
  };

  // Extruded pitched truss profile for Roof
  const buildRoofTrussGeo = (): THREE.BufferGeometry => {
    const key = 'roof_truss';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const rH = BUILDING_ROOF_HEIGHT;
    const shape = new THREE.Shape();
    // In X-Y plane, rotated so +X maps to -Z
    shape.moveTo(-half - 0.12, -0.04);
    shape.lineTo(half + 0.04, rH - 0.16);
    shape.lineTo(half + 0.04, rH);
    shape.lineTo(-half - 0.12, 0.14);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
      }),
    );
    g.rotateY(Math.PI * 0.5);
    g.translate(-0.08, 0, 0);
    geoCache.set(key, g);
    return g;
  };

  const paletteCache = new Map<string, BuildingMaterialPalette>();
  const highlightPaletteCache = new Map<string, BuildingMaterialPalette>();
  interface MergedPartSpec {
    slot: keyof BuildingMaterialPalette;
    geo: THREE.BufferGeometry;
  }
  const mergedPartsCache = new Map<string, MergedPartSpec[]>();

  function resolvePaletteSlot(
    mat: THREE.Material,
    p: BuildingMaterialPalette,
  ): keyof BuildingMaterialPalette {
    if (mat === p.plankMat) return 'plankMat';
    if (mat === p.plankAltMat) return 'plankAltMat';
    if (mat === p.timberMat) return 'timberMat';
    if (mat === p.shingleMat) return 'shingleMat';
    if (mat === p.stoneMat) return 'stoneMat';
    if (mat === p.ironMat) return 'ironMat';
    if (mat === p.clothMat) return 'clothMat';
    if (mat === p.emberMat) return 'emberMat';
    if (mat === p.crystalMat) return 'crystalMat';
    return 'stoneMat';
  }

  function appendMergedParts(
    target: THREE.Object3D,
    specs: readonly MergedPartSpec[],
    palette: BuildingMaterialPalette,
    isPreview: boolean,
  ): void {
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const m = new THREE.Mesh(sp.geo, isPreview ? previewFreeMat : palette[sp.slot]);
      m.userData.paletteSlot = sp.slot;
      m.castShadow = !isPreview;
      m.receiveShadow = !isPreview;
      target.add(m);
    }
  }

  function bakeDirectMeshChildren(
    container: THREE.Object3D,
    cacheKey: string,
    palette: BuildingMaterialPalette,
    isPreview: boolean,
  ): void {
    let specs = mergedPartsCache.get(cacheKey);
    if (!specs) {
      const buckets = new Map<keyof BuildingMaterialPalette, THREE.BufferGeometry[]>();
      const directMeshes: THREE.Mesh[] = [];
      for (let i = 0; i < container.children.length; i++) {
        const ch = container.children[i] as THREE.Mesh;
        if (ch.isMesh) {
          directMeshes.push(ch);
        }
      }
      for (let i = 0; i < directMeshes.length; i++) {
        const ch = directMeshes[i];
        const slot =
          (ch.userData.paletteSlot as keyof BuildingMaterialPalette | undefined) ??
          resolvePaletteSlot(ch.material as THREE.Material, palette);
        ch.updateMatrix();
        const transformed = ch.geometry.clone();
        transformed.applyMatrix4(ch.matrix);
        let arr = buckets.get(slot);
        if (!arr) {
          arr = [];
          buckets.set(slot, arr);
        }
        arr.push(transformed);
      }

      specs = [];
      for (const [slot, list] of buckets.entries()) {
        if (list.length === 0) continue;
        if (list.length === 1) {
          const single = trackGeo(list[0]);
          specs.push({ slot, geo: single });
        } else {
          const allIndexed = list.every((g) => g.index !== null);
          const normalized = allIndexed
            ? list
            : list.map((g) => {
                if (!g.index) return g;
                const ni = g.toNonIndexed();
                g.dispose();
                return ni;
              });
          const merged = mergeGeometries(normalized, false);
          for (let j = 0; j < normalized.length; j++) {
            normalized[j].dispose();
          }
          if (merged) {
            merged.computeBoundingBox();
            merged.computeBoundingSphere();
            trackGeo(merged);
            specs.push({ slot, geo: merged });
          }
        }
      }
      mergedPartsCache.set(cacheKey, specs);
    }

    for (let i = container.children.length - 1; i >= 0; i--) {
      const ch = container.children[i] as THREE.Mesh;
      if (ch.isMesh) {
        container.remove(ch);
      }
    }
    appendMergedParts(container, specs, palette, isPreview);
  }

  function getOrCreatePalette(
    tier: BuildingMaterialTier,
    accentHex = '#c27d38',
    highlighted = false,
  ): BuildingMaterialPalette {
    const cleanHex = accentHex || '#c27d38';
    const key = `${tier}:${cleanHex}:${highlighted ? 'hi' : 'std'}`;
    const cache = highlighted ? highlightPaletteCache : paletteCache;
    const existing = cache.get(key);
    if (existing) return existing;

    const accentColor = new THREE.Color(cleanHex);
    const roofColor = new THREE.Color(
      tier === 'stone'
        ? 0x5c6878
        : tier === 'metal'
          ? 0x4b5563
          : tier === 'arcane'
            ? 0x3b4d7a
            : 0x9b5a34,
    ).lerp(accentColor, 0.22);

    const makeStd = (
      params: THREE.MeshStandardMaterialParameters,
    ): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial(params);
      if (highlighted) {
        m.emissive.setHex(0xd97706);
        m.emissiveIntensity = 0.42;
      }
      return trackMat(m);
    };

    const isStoneDom = tier === 'stone' || tier === 'arcane';
    const plankMat = makeStd({
      color:
        tier === 'stone'
          ? 0xb8b2a6
          : tier === 'metal'
            ? 0x8e959e
            : tier === 'arcane'
              ? 0xd2dbe6
              : 0xc8925e,
      map: isStoneDom ? stoneAlbedo : woodAlbedo,
      bumpMap: isStoneDom ? stoneBump : woodBump,
      bumpScale: isStoneDom ? 0.045 : 0.035,
      roughness: isStoneDom ? 0.85 : 0.78,
      metalness: tier === 'metal' ? 0.28 : 0.05,
    });

    const plankAltMat = makeStd({
      color:
        tier === 'stone'
          ? 0x9e988c
          : tier === 'metal'
            ? 0x737a84
            : tier === 'arcane'
              ? 0xb6c4d6
              : 0xad7848,
      map: isStoneDom ? stoneAlbedo : woodAlbedo,
      bumpMap: isStoneDom ? stoneBump : woodBump,
      bumpScale: 0.04,
      roughness: 0.84,
      metalness: tier === 'metal' ? 0.24 : 0.05,
    });

    const timberMat = makeStd({
      color:
        tier === 'stone'
          ? 0x625042
          : tier === 'metal'
            ? 0x4f5662
            : tier === 'arcane'
              ? 0x4d5a6e
              : 0x6e472a,
      map: woodAlbedo,
      bumpMap: woodBump,
      bumpScale: 0.04,
      roughness: tier === 'metal' ? 0.54 : 0.85,
      metalness: tier === 'metal' ? 0.45 : 0.06,
    });

    const shingleMat = makeStd({
      color: roofColor,
      map: shingleAlbedo,
      bumpMap: woodBump,
      bumpScale: 0.048,
      roughness: 0.82,
      metalness: tier === 'metal' ? 0.22 : 0.06,
    });

    const stoneMat = makeStd({
      color:
        tier === 'arcane'
          ? 0xcbd5e1
          : tier === 'stone'
            ? 0x8a8f96
            : 0x7b8086,
      map: stoneAlbedo,
      bumpMap: stoneBump,
      bumpScale: 0.055,
      roughness: 0.88,
      metalness: 0.08,
    });

    const ironMat = makeStd({
      color: tier === 'arcane' ? 0xd4af37 : 0x454d58,
      roughness: tier === 'arcane' ? 0.28 : 0.36,
      metalness: 0.84,
    });

    const clothMat = makeStd({
      color: accentColor,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    const emberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff8a30,
        emissive: 0xff6218,
        emissiveIntensity: highlighted ? 1.5 : 1.15,
        roughness: 0.4,
        metalness: 0.05,
      }),
    );

    const crystalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: accentColor.clone().lerp(new THREE.Color(0x67e8f9), 0.45),
        emissive: accentColor.clone().lerp(new THREE.Color(0x38bdf8), 0.5),
        emissiveIntensity: highlighted ? 1.2 : 0.72,
        roughness: 0.22,
        metalness: 0.2,
      }),
    );

    const built: BuildingMaterialPalette = {
      plankMat,
      plankAltMat,
      timberMat,
      shingleMat,
      stoneMat,
      ironMat,
      clothMat,
      emberMat,
      crystalMat,
    };
    cache.set(key, built);
    return built;
  }

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    isPreview: boolean,
    rx = 0,
    ry = 0,
    rz = 0,
    matSlot?: keyof BuildingMaterialPalette,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      m.rotation.set(rx, ry, rz);
    }
    if (matSlot) {
      m.userData.paletteSlot = matSlot;
    }
    m.castShadow = !isPreview;
    m.receiveShadow = !isPreview;
    parent.add(m);
    return m;
  };

  function createPieceMesh(
    pieceId: BuildingPieceId,
    tier: BuildingMaterialTier,
    isPreview: boolean,
    culturalAccentHex = '#c27d38',
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = `BuildPiece_${pieceId}`;

    const palette = getOrCreatePalette(tier, culturalAccentHex, false);
    const matOf = (m: THREE.MeshStandardMaterial): THREE.Material =>
      isPreview ? previewFreeMat : m;

    const cachedPieceKey = `piece:${pieceId}`;
    const cachedMain = mergedPartsCache.get(cachedPieceKey);
    if (cachedMain && !isPreview && pieceId !== 'door') {
      appendMergedParts(root, cachedMain, palette, false);
      root.userData.buildingPalette = palette;
      root.userData.buildingTier = tier;
      root.userData.buildingAccentHex = culturalAccentHex;
      root.userData.isPreview = false;
      return root;
    }
    if (cachedMain && !isPreview && pieceId === 'door') {
      const cachedHinge = mergedPartsCache.get('piece:door:hinge');
      if (cachedHinge) {
        appendMergedParts(root, cachedMain, palette, false);
        const hinge = new THREE.Group();
        hinge.name = 'DoorHinge';
        hinge.position.set(-0.61, 0, 0);
        appendMergedParts(hinge, cachedHinge, palette, false);
        root.add(hinge);
        root.userData.buildingPalette = palette;
        root.userData.buildingTier = tier;
        root.userData.buildingAccentHex = culturalAccentHex;
        root.userData.isPreview = false;
        return root;
      }
    }

    const CELL = BUILDING_CELL_SIZE;
    const HALF = CELL * 0.5;
    const H = BUILDING_WALL_HEIGHT;
    const F_H = BUILDING_FOUNDATION_HEIGHT;
    const FL_H = BUILDING_FLOOR_THICKNESS;
    const WT = BUILDING_WALL_THICKNESS;

    if (pieceId === 'foundation') {
      // Deep stone masonry footing (extends ~1.25m below y=0 to ground cleanly on any terrain slope)
      const skirtDepth = 1.25;
      addMesh(
        root,
        getBox(CELL - 0.1, F_H + skirtDepth - 0.08, CELL - 0.1),
        matOf(palette.stoneMat),
        0,
        (F_H - 0.08 - skirtDepth) * 0.5,
        0,
        isPreview,
        0,
        0,
        0,
        'stoneMat',
      );
      // 4 carved corner stone piers
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(
            root,
            getBox(0.46, F_H + skirtDepth + 0.02, 0.46),
            matOf(palette.stoneMat),
            sx * (HALF - 0.22),
            (F_H - skirtDepth) * 0.5,
            sz * (HALF - 0.22),
            isPreview,
            0,
            0,
            0,
            'stoneMat',
          );
          // Iron corner straps
          addMesh(
            root,
            getBox(0.32, 0.08, 0.32),
            matOf(palette.ironMat),
            sx * (HALF - 0.2),
            F_H - 0.06,
            sz * (HALF - 0.2),
            isPreview,
          );
        }
      }
      // Heavy perimeter timber sill beams
      addMesh(root, getBox(CELL, 0.18, 0.24), matOf(palette.timberMat), 0, F_H - 0.12, -HALF + 0.12, isPreview);
      addMesh(root, getBox(CELL, 0.18, 0.24), matOf(palette.timberMat), 0, F_H - 0.12, HALF - 0.12, isPreview);
      addMesh(root, getBox(0.24, 0.18, CELL - 0.48), matOf(palette.timberMat), -HALF + 0.12, F_H - 0.12, 0, isPreview);
      addMesh(root, getBox(0.24, 0.18, CELL - 0.48), matOf(palette.timberMat), HALF - 0.12, F_H - 0.12, 0, isPreview);

      // 6 beveled timber deck planks
      const plankW = (CELL - 0.52) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.26 + plankW * (i + 0.5);
        addMesh(
          root,
          getBox(plankW - 0.03, 0.1, CELL - 0.44),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          F_H - 0.05,
          0,
          isPreview,
        );
      }
    } else if (pieceId === 'pillar') {
      // Stone plinth base
      addMesh(root, getBox(0.48, 0.24, 0.48), matOf(palette.stoneMat), 0, 0.12, 0, isPreview);
      // Chamfered 8-sided heavy oak shaft
      addMesh(root, getCyl(0.16, 0.18, H - 0.44, 8), matOf(palette.timberMat), 0, 0.24 + (H - 0.44) * 0.5, 0, isPreview);
      // Lower & upper forged iron collar bands
      addMesh(root, getCyl(0.195, 0.195, 0.1, 8), matOf(palette.ironMat), 0, 0.36, 0, isPreview);
      addMesh(root, getCyl(0.195, 0.195, 0.1, 8), matOf(palette.ironMat), 0, H - 0.34, 0, isPreview);
      // Flared timber capital
      addMesh(root, getBox(0.46, 0.22, 0.46), matOf(palette.timberMat), 0, H - 0.11, 0, isPreview);
      // Diagonal corbel braces
      addMesh(root, getBox(0.12, 0.36, 0.12), matOf(palette.plankAltMat), 0.16, H - 0.34, 0, isPreview, 0, 0, -0.58);
      addMesh(root, getBox(0.12, 0.36, 0.12), matOf(palette.plankAltMat), -0.16, H - 0.34, 0, isPreview, 0, 0, 0.58);
    } else if (pieceId === 'wall') {
      // Bottom sill & top plate
      addMesh(root, getBox(CELL, 0.18, WT), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(CELL, 0.2, WT), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      // Mid horizontal rail
      addMesh(root, getBox(CELL - 0.24, 0.14, WT - 0.02), matOf(palette.timberMat), 0, H * 0.52, 0, isPreview);
      // End vertical posts + center post
      addMesh(root, getBox(0.2, H - 0.2, WT), matOf(palette.timberMat), -HALF + 0.1, H * 0.5, 0, isPreview);
      addMesh(root, getBox(0.2, H - 0.2, WT), matOf(palette.timberMat), HALF - 0.1, H * 0.5, 0, isPreview);
      addMesh(root, getBox(0.16, H - 0.2, WT - 0.02), matOf(palette.timberMat), 0, H * 0.5, 0, isPreview);

      // 6 vertical plank panels recessed inside frame
      const panelW = (CELL - 0.44) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.22 + panelW * (i + 0.5);
        addMesh(
          root,
          getBox(panelW - 0.025, H - 0.36, WT * 0.62),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          H * 0.5,
          0,
          isPreview,
        );
      }

      // Medieval half-timber diagonal braces
      addMesh(root, getBox(0.12, 1.48, WT - 0.03), matOf(palette.timberMat), -0.72, 1.32, 0, isPreview, 0, 0, -0.68);
      addMesh(root, getBox(0.12, 1.48, WT - 0.03), matOf(palette.timberMat), 0.72, 1.32, 0, isPreview, 0, 0, 0.68);

      // Iron corner brackets
      addMesh(root, getBox(0.22, 0.1, WT + 0.02), matOf(palette.ironMat), -HALF + 0.13, H - 0.18, 0, isPreview);
      addMesh(root, getBox(0.22, 0.1, WT + 0.02), matOf(palette.ironMat), HALF - 0.13, H - 0.18, 0, isPreview);
    } else if (pieceId === 'doorframe') {
      // Left & right side wall bays (leaving x in [-0.66, +0.66], y in [0, 2.04] open)
      for (const side of [-1, 1]) {
        const cx = side * 1.08;
        // Bottom sill
        addMesh(root, getBox(0.84, 0.18, WT), matOf(palette.timberMat), cx, 0.09, 0, isPreview);
        // Outer post & inner jamb post
        addMesh(root, getBox(0.2, H - 0.2, WT), matOf(palette.timberMat), side * (HALF - 0.1), H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.16, 2.16, WT + 0.02), matOf(palette.timberMat), side * 0.74, 1.08, 0, isPreview);
        // Side infill planks
        addMesh(root, getBox(0.46, H - 0.36, WT * 0.62), matOf(palette.plankMat), cx, H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.48, 0.12, WT - 0.02), matOf(palette.timberMat), cx, H * 0.52, 0, isPreview);
      }
      // Heavy carved lintel beam + top plate
      addMesh(root, getBox(1.64, 0.22, WT + 0.03), matOf(palette.timberMat), 0, 2.14, 0, isPreview);
      addMesh(root, getBox(CELL, 0.2, WT), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      // Upper transom infill above doorway
      addMesh(root, getBox(1.32, 0.26, WT * 0.65), matOf(palette.plankAltMat), 0, 2.38, 0, isPreview);
      // Corbel brackets under lintel
      addMesh(root, getBox(0.12, 0.26, WT - 0.02), matOf(palette.timberMat), -0.58, 1.94, 0, isPreview, 0, 0, -0.65);
      addMesh(root, getBox(0.12, 0.26, WT - 0.02), matOf(palette.timberMat), 0.58, 1.94, 0, isPreview, 0, 0, 0.65);
      // Iron hinge plates on left jamb
      addMesh(root, getBox(0.08, 0.14, WT + 0.04), matOf(palette.ironMat), -0.64, 0.45, 0, isPreview);
      addMesh(root, getBox(0.08, 0.14, WT + 0.04), matOf(palette.ironMat), -0.64, 1.62, 0, isPreview);
    } else if (pieceId === 'door') {
      // Dedicated hinge group at left jamb (x = -0.61) for clean swinging animation
      const hinge = new THREE.Group();
      hinge.name = 'DoorHinge';
      hinge.position.set(-0.61, 0, 0);
      root.add(hinge);

      const leafW = 1.22;
      const leafH = 2.02;
      const leafD = 0.11;
      const cx = leafW * 0.5;

      // 4 vertical oak planks
      const pW = leafW / 4;
      for (let i = 0; i < 4; i++) {
        addMesh(
          hinge,
          getBox(pW - 0.02, leafH, leafD),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          pW * (i + 0.5),
          leafH * 0.5,
          0,
          isPreview,
        );
      }
      // Horizontal Z-battens & diagonal brace
      addMesh(hinge, getBox(leafW - 0.06, 0.14, leafD + 0.04), matOf(palette.timberMat), cx, 0.34, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.06, 0.14, leafD + 0.04), matOf(palette.timberMat), cx, 1.68, 0, isPreview);
      addMesh(hinge, getBox(0.12, 1.48, leafD + 0.03), matOf(palette.timberMat), cx, 1.01, 0, isPreview, 0, 0, -0.64);
      // Forged iron strap hinges
      addMesh(hinge, getBox(0.74, 0.08, leafD + 0.055), matOf(palette.ironMat), 0.39, 0.45, 0, isPreview);
      addMesh(hinge, getBox(0.74, 0.08, leafD + 0.055), matOf(palette.ironMat), 0.39, 1.62, 0, isPreview);
      // Iron latch handle on both sides
      addMesh(hinge, getBox(0.12, 0.22, leafD + 0.08), matOf(palette.ironMat), leafW - 0.18, 0.98, 0, isPreview);
    } else if (pieceId === 'floor') {
      // Exposed ceiling joists underneath
      addMesh(root, getBox(CELL, 0.12, 0.18), matOf(palette.timberMat), 0, 0.06, -HALF + 0.09, isPreview);
      addMesh(root, getBox(CELL, 0.12, 0.18), matOf(palette.timberMat), 0, 0.06, HALF - 0.09, isPreview);
      addMesh(root, getBox(0.18, 0.12, CELL - 0.36), matOf(palette.timberMat), -HALF + 0.09, 0.06, 0, isPreview);
      addMesh(root, getBox(0.18, 0.12, CELL - 0.36), matOf(palette.timberMat), HALF - 0.09, 0.06, 0, isPreview);
      addMesh(root, getBox(0.16, 0.12, CELL - 0.36), matOf(palette.timberMat), 0, 0.06, 0, isPreview);

      // 6 top floorboards
      const plankW = CELL / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + plankW * (i + 0.5);
        addMesh(
          root,
          getBox(plankW - 0.03, 0.1, CELL),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          FL_H - 0.05,
          0,
          isPreview,
        );
      }
      // Corner iron tie plates
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(root, getBox(0.24, 0.03, 0.24), matOf(palette.ironMat), sx * (HALF - 0.14), FL_H + 0.005, sz * (HALF - 0.14), isPreview);
        }
      }
    } else if (pieceId === 'stair') {
      // Two sloped stringer carriage beams
      const stringerGeo = buildStringerGeo();
      addMesh(root, stringerGeo, matOf(palette.timberMat), -HALF + 0.16, 0, 0, isPreview);
      addMesh(root, stringerGeo, matOf(palette.timberMat), HALF - 0.16, 0, 0, isPreview);
      addMesh(root, stringerGeo, matOf(palette.timberMat), 0, 0, 0, isPreview);

      // 8 heavy oak treads ascending from +Z (y=0) to -Z (y=H)
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sy = t * H;
        const sz = HALF - t * CELL;
        addMesh(
          root,
          getBox(CELL - 0.16, 0.12, CELL / steps + 0.06),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          0,
          sy,
          sz,
          isPreview,
        );
      }

      // Twin handrails + newel posts
      const railLen = Math.hypot(CELL, H) + 0.1;
      const slopeAngle = Math.atan2(H, CELL);
      for (const side of [-1, 1]) {
        const rx = side * (HALF - 0.12);
        addMesh(root, getBox(0.12, 0.95, 0.12), matOf(palette.timberMat), rx, 0.48, HALF - 0.14, isPreview);
        addMesh(root, getBox(0.12, 0.95, 0.12), matOf(palette.timberMat), rx, H + 0.48, -HALF + 0.14, isPreview);
        addMesh(root, getBox(0.1, 0.78, 0.1), matOf(palette.timberMat), rx, H * 0.5 + 0.4, 0, isPreview);
        addMesh(
          root,
          getBox(0.11, 0.1, railLen),
          matOf(palette.plankAltMat),
          rx,
          H * 0.5 + 0.9,
          0,
          isPreview,
          slopeAngle,
          0,
          0,
        );
      }
    } else if (pieceId === 'roof') {
      const trussGeo = buildRoofTrussGeo();
      // Left, center, and right sloped rafters
      addMesh(root, trussGeo, matOf(palette.timberMat), -HALF + 0.12, 0, 0, isPreview);
      addMesh(root, trussGeo, matOf(palette.timberMat), 0, 0, 0, isPreview);
      addMesh(root, trussGeo, matOf(palette.timberMat), HALF - 0.12, 0, 0, isPreview);

      // Sloped sheathing deck
      const slopeLen = Math.hypot(CELL + 0.16, BUILDING_ROOF_HEIGHT);
      const slopeAngle = Math.atan2(BUILDING_ROOF_HEIGHT, CELL + 0.16);
      addMesh(
        root,
        getBox(CELL + 0.16, 0.12, slopeLen),
        matOf(palette.plankAltMat),
        0,
        BUILDING_ROOF_HEIGHT * 0.5 + 0.04,
        -0.04,
        isPreview,
        slopeAngle,
        0,
        0,
      );

      // 5 overlapping stepped shingle courses for unmistakable silhouette
      const courses = 5;
      for (let i = 0; i < courses; i++) {
        const t = (i + 0.5) / courses;
        const cz = HALF + 0.06 - t * (CELL + 0.08);
        const cy = t * BUILDING_ROOF_HEIGHT + 0.12;
        addMesh(
          root,
          getBox(CELL + 0.2, 0.08, (CELL + 0.2) / courses + 0.12),
          matOf(palette.shingleMat),
          0,
          cy,
          cz,
          isPreview,
          slopeAngle + 0.05,
          0,
          0,
        );
      }

      // Iron ridge cap & eave trim
      addMesh(root, getBox(CELL + 0.24, 0.14, 0.22), matOf(palette.ironMat), 0, BUILDING_ROOF_HEIGHT + 0.12, -HALF + 0.02, isPreview);
    }

    // Store palette keys & material slot references for shared fast highlighting
    root.userData.buildingPalette = palette;
    root.userData.buildingTier = tier;
    root.userData.buildingAccentHex = culturalAccentHex;
    root.userData.isPreview = isPreview;
    if (!isPreview) {
      bakeDirectMeshChildren(root, cachedPieceKey, palette, false);
      const hinge = root.getObjectByName('DoorHinge');
      if (hinge) {
        bakeDirectMeshChildren(hinge, 'piece:door:hinge', palette, false);
      }
    }
    return root;
  }

  function createSettlementPropMesh(
    kind: SettlementArchitecturalModuleId,
    tier: BuildingMaterialTier,
    culturalAccentHex = '#c27d38',
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = `SettlementModule_${kind}`;
    const p = getOrCreatePalette(tier, culturalAccentHex, false);
    const propCacheKey = `prop:${kind}`;
    const cachedProp = mergedPartsCache.get(propCacheKey);
    if (cachedProp) {
      appendMergedParts(root, cachedProp, p, false);
      root.userData.buildingPalette = p;
      root.userData.settlementPropKind = kind;
      return root;
    }

    if (kind === 'plaza_paving') {
      // Octagonal carved stone dais + curb + compass center medallion (deep skirt for slopes)
      addMesh(root, getCyl(4.4, 4.65, 1.35, 8), p.stoneMat, 0, -0.52, 0, false);
      addMesh(root, getCyl(3.95, 4.05, 0.2, 8), p.plankAltMat, 0, 0.14, 0, false);
      addMesh(root, getCyl(1.45, 1.55, 0.24, 8), p.stoneMat, 0, 0.16, 0, false);
      addMesh(root, getCyl(0.85, 0.9, 0.26, 8), p.clothMat, 0, 0.17, 0, false);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addMesh(root, getBox(0.55, 0.34, 0.45), p.stoneMat, Math.cos(a) * 4.15, 0.18, Math.sin(a) * 4.15, false, 0, -a, 0);
      }
    } else if (kind === 'road_cobble') {
      // Modular cobbled street slab anchored down -1.1m with side curbs
      addMesh(root, getBox(2.55, 1.18, 3.25), p.stoneMat, 0, -0.52, 0, false);
      addMesh(root, getBox(0.28, 0.16, 3.22), p.plankAltMat, -1.26, 0.08, 0, false);
      addMesh(root, getBox(0.28, 0.16, 3.22), p.plankAltMat, 1.26, 0.08, 0, false);
      // Alternating stone pavers on surface
      for (let row = -1; row <= 1; row++) {
        addMesh(root, getBox(0.95, 0.08, 0.84), p.plankMat, -0.52, 0.09, row * 1.02, false);
        addMesh(root, getBox(0.95, 0.08, 0.84), p.stoneMat, 0.52, 0.09, row * 1.02 + 0.12, false);
      }
    } else if (kind === 'road_timber') {
      // Timber boardwalk over cross-sleepers
      addMesh(root, getBox(2.2, 0.95, 3.15), p.timberMat, 0, -0.42, 0, false);
      addMesh(root, getBox(0.2, 0.22, 3.2), p.timberMat, -0.95, 0.08, 0, false);
      addMesh(root, getBox(0.2, 0.22, 3.2), p.timberMat, 0.95, 0.08, 0, false);
      for (let i = -3; i <= 3; i++) {
        addMesh(root, getBox(2.1, 0.08, 0.34), i % 2 === 0 ? p.plankMat : p.plankAltMat, 0, 0.14, i * 0.43, false);
      }
    } else if (kind === 'hearth_fire') {
      // Stone firepit ring + charred logs + glowing embers + 3 curved wooden benches
      addMesh(root, getCyl(1.35, 1.5, 1.0, 10), p.stoneMat, 0, -0.45, 0, false);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addMesh(root, getBox(0.44, 0.34, 0.36), p.stoneMat, Math.cos(a) * 1.1, 0.2, Math.sin(a) * 1.1, false, 0, -a, 0);
      }
      addMesh(root, getCyl(0.11, 0.13, 1.25, 6), p.timberMat, 0, 0.22, 0, false, Math.PI * 0.44, 0.35, 0);
      addMesh(root, getCyl(0.11, 0.13, 1.25, 6), p.timberMat, 0, 0.25, 0, false, Math.PI * 0.44, -0.75, 0);
      addMesh(root, getCyl(0.32, 0.56, 0.26, 8), p.emberMat, 0, 0.18, 0, false);
      addMesh(root, getCyl(0.06, 0.34, 0.65, 6), p.emberMat, 0, 0.52, 0, false);
      // 3 benches
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        const bx = Math.cos(a) * 2.45;
        const bz = Math.sin(a) * 2.45;
        addMesh(root, getBox(1.5, 0.12, 0.44), p.plankMat, bx, 0.42, bz, false, 0, -a + Math.PI * 0.5, 0);
        addMesh(root, getBox(0.16, 0.46, 0.36), p.timberMat, bx, 0.18, bz, false, 0, -a + Math.PI * 0.5, 0);
      }
    } else if (kind === 'lantern_post') {
      // Grounded stone post collar, timber mast, arm bracket, glowing lantern
      addMesh(root, getCyl(0.24, 0.3, 1.05, 6), p.stoneMat, 0, -0.35, 0, false);
      addMesh(root, getCyl(0.1, 0.13, 2.85, 8), p.timberMat, 0, 1.4, 0, false);
      addMesh(root, getBox(0.75, 0.1, 0.1), p.ironMat, 0.3, 2.65, 0, false);
      addMesh(root, getCyl(0.04, 0.04, 0.28, 6), p.ironMat, 0.62, 2.48, 0, false);
      addMesh(root, getCyl(0.18, 0.14, 0.32, 6), p.emberMat, 0.62, 2.24, 0, false);
      addMesh(root, getCyl(0.05, 0.22, 0.16, 6), p.ironMat, 0.62, 2.42, 0, false);
    } else if (kind === 'palisade_wall') {
      // Sharpened log stockade with rubble plinth and cross-rails
      addMesh(root, getBox(3.15, 1.25, 0.72), p.stoneMat, 0, -0.5, 0, false);
      for (let i = -3; i <= 3; i++) {
        const px = i * 0.43;
        const hVar = 2.95 + ((Math.abs(i) * 37) % 5) * 0.08;
        addMesh(root, getCyl(0.19, 0.21, hVar, 8), i % 2 === 0 ? p.timberMat : p.plankAltMat, px, hVar * 0.5 - 0.1, 0, false);
        addMesh(root, getCyl(0.02, 0.19, 0.45, 8), p.plankMat, px, hVar + 0.12, 0, false);
      }
      addMesh(root, getBox(3.12, 0.18, 0.5), p.timberMat, 0, 0.95, 0, false);
      addMesh(root, getBox(3.12, 0.18, 0.5), p.timberMat, 0, 2.15, 0, false);
    } else if (kind === 'stone_curtain_wall') {
      // Heavy battered stone masonry wall + catwalk + crenellations
      addMesh(root, getBox(3.2, 1.35, 1.25), p.stoneMat, 0, -0.55, 0, false);
      addMesh(root, getBox(3.18, 3.25, 1.02), p.stoneMat, 0, 1.6, 0, false);
      addMesh(root, getBox(3.1, 0.16, 0.85), p.plankMat, 0, 2.85, 0.62, false);
      // Buttresses & merlons
      for (const sx of [-1.05, 0, 1.05]) {
        addMesh(root, getBox(0.56, 0.78, 0.42), p.stoneMat, sx, 3.55, -0.28, false);
        addMesh(root, getBox(0.6, 0.14, 0.46), p.plankAltMat, sx, 3.96, -0.28, false);
      }
      addMesh(root, getBox(0.45, 2.5, 1.26), p.stoneMat, -1.36, 1.25, 0, false);
      addMesh(root, getBox(0.45, 2.5, 1.26), p.stoneMat, 1.36, 1.25, 0, false);
    } else if (kind === 'gate_arch') {
      // Monumental open gateway flanked by heavy piers, arch lintel, banners & sconces
      addMesh(root, getBox(4.8, 1.2, 1.4), p.stoneMat, 0, -0.55, 0, false);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(1.15, 3.85, 1.25), p.stoneMat, side * 1.95, 1.9, 0, false);
        addMesh(root, getBox(1.25, 0.35, 1.35), p.timberMat, side * 1.95, 3.95, 0, false);
        // Hanging cultural banner
        addMesh(root, getBox(0.58, 1.45, 0.08), p.clothMat, side * 1.95, 2.55, 0.68, false);
        // Gate torch sconce
        addMesh(root, getCyl(0.14, 0.1, 0.28, 6), p.emberMat, side * 1.35, 2.4, 0.66, false);
      }
      // Overhead timber/stone bridge lintel
      addMesh(root, getBox(4.9, 0.72, 1.15), p.timberMat, 0, 3.65, 0, false);
      addMesh(root, getBox(1.2, 0.55, 0.18), p.clothMat, 0, 3.65, 0.62, false);
      addMesh(root, getBox(4.95, 0.45, 1.3), p.stoneMat, 0, 4.2, 0, false);
    } else if (kind === 'smithy_forge') {
      // Stone chimney hearth + timber work canopy + anvil + quenching trough
      addMesh(root, getBox(3.4, 1.15, 2.8), p.stoneMat, 0, -0.5, 0, false);
      addMesh(root, getBox(1.35, 2.3, 1.15), p.stoneMat, -0.9, 1.15, -0.65, false);
      addMesh(root, getCyl(0.32, 0.52, 1.35, 6), p.stoneMat, -0.9, 2.95, -0.65, false);
      addMesh(root, getBox(0.68, 0.32, 0.62), p.emberMat, -0.9, 0.96, -0.1, false);
      // Canopy posts + sloped shelter roof
      for (const sx of [-1.45, 1.45]) {
        for (const sz of [-1.15, 1.15]) {
          addMesh(root, getCyl(0.11, 0.13, 2.45, 6), p.timberMat, sx, 1.22, sz, false);
        }
      }
      addMesh(root, getBox(3.5, 0.14, 2.85), p.shingleMat, 0, 2.55, 0, false, 0.22, 0, 0);
      // Anvil on oak stump
      addMesh(root, getCyl(0.3, 0.34, 0.68, 8), p.timberMat, 0.72, 0.38, 0.4, false);
      addMesh(root, getBox(0.76, 0.26, 0.34), p.ironMat, 0.72, 0.85, 0.4, false);
      // Quenching barrel
      addMesh(root, getCyl(0.32, 0.28, 0.72, 8), p.plankAltMat, 1.15, 0.4, -0.65, false);
    } else if (kind === 'storage_crates') {
      // Timber pallet, banded barrels, stacked crates, draped cultural tarp
      addMesh(root, getBox(2.6, 1.05, 2.2), p.stoneMat, 0, -0.48, 0, false);
      addMesh(root, getBox(2.5, 0.14, 2.1), p.timberMat, 0, 0.1, 0, false);
      addMesh(root, getBox(0.86, 0.82, 0.86), p.plankMat, -0.62, 0.56, -0.35, false, 0, 0.12, 0);
      addMesh(root, getBox(0.74, 0.72, 0.74), p.plankAltMat, -0.58, 1.32, -0.32, false, 0, -0.18, 0);
      addMesh(root, getBox(0.92, 0.78, 0.88), p.plankMat, 0.52, 0.54, -0.38, false, 0, -0.08, 0);
      addMesh(root, getCyl(0.32, 0.28, 0.86, 10), p.plankAltMat, -0.55, 0.58, 0.58, false);
      addMesh(root, getCyl(0.34, 0.34, 0.08, 10), p.ironMat, -0.55, 0.82, 0.58, false);
      addMesh(root, getCyl(0.32, 0.28, 0.86, 10), p.plankMat, 0.22, 0.58, 0.62, false);
      addMesh(root, getCyl(0.38, 0.52, 0.55, 8), p.clothMat, 0.72, 1.1, -0.38, false);
    } else if (kind === 'nomad_yurt') {
      // Circular stone/timber plinth + 10-sided ribbed yurt wall + sloped conical cultural canvas dome + crown ring
      addMesh(root, getCyl(2.45, 2.65, 1.1, 10), p.stoneMat, 0, -0.42, 0, false);
      addMesh(root, getCyl(2.28, 2.35, 1.65, 10), p.clothMat, 0, 0.92, 0, false);
      addMesh(root, getCyl(2.38, 2.38, 0.22, 10), p.plankAltMat, 0, 1.68, 0, false);
      addMesh(root, getCyl(0.42, 2.48, 1.45, 10), p.shingleMat, 0, 2.45, 0, false);
      addMesh(root, getCyl(0.5, 0.52, 0.24, 8), p.timberMat, 0, 3.18, 0, false);
      // Exposed exterior ribs
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        addMesh(root, getBox(0.14, 1.68, 0.14), p.timberMat, Math.cos(a) * 2.32, 0.92, Math.sin(a) * 2.32, false, 0, -a, 0);
      }
      // Carved wooden entrance doorway facing +Z
      addMesh(root, getBox(1.32, 1.72, 0.55), p.timberMat, 0, 0.96, 2.18, false);
      addMesh(root, getBox(0.9, 1.45, 0.14), p.plankMat, 0, 0.84, 2.32, false);
    } else if (kind === 'dock_pier') {
      // Driven timber pilings reaching deep (-3.6m) into waterbed + planked deck + mooring bollards
      for (const sx of [-1.35, 1.35]) {
        for (const sz of [-1.8, 0, 1.8]) {
          addMesh(root, getCyl(0.18, 0.22, 4.8, 8), p.timberMat, sx, -1.35, sz, false);
          addMesh(root, getCyl(0.21, 0.21, 0.22, 8), p.ironMat, sx, 0.88, sz, false);
        }
      }
      addMesh(root, getBox(0.24, 0.22, 4.6), p.timberMat, -1.25, 0.15, 0, false);
      addMesh(root, getBox(0.24, 0.22, 4.6), p.timberMat, 1.25, 0.15, 0, false);
      for (let i = -5; i <= 5; i++) {
        addMesh(root, getBox(2.95, 0.1, 0.36), i % 2 === 0 ? p.plankMat : p.plankAltMat, 0, 0.3, i * 0.41, false);
      }
      // Cargo crate & rope bollard at pier tip
      addMesh(root, getBox(0.75, 0.66, 0.75), p.plankAltMat, -0.65, 0.68, 1.15, false);
    } else if (kind === 'mine_headframe') {
      // Quarry platform + A-frame hoist gantry + pulley wheel + ore cart
      addMesh(root, getBox(3.4, 1.2, 3.4), p.stoneMat, 0, -0.5, 0, false);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.24, 4.1, 0.24), p.timberMat, side * 1.1, 1.9, -0.35, false, -0.18, 0, side * 0.15);
        addMesh(root, getBox(0.24, 3.8, 0.24), p.timberMat, side * 1.1, 1.75, 0.85, false, 0.25, 0, side * 0.15);
      }
      addMesh(root, getBox(2.0, 0.28, 0.55), p.timberMat, 0, 3.72, 0.2, false);
      addMesh(root, getCyl(0.68, 0.68, 0.16, 12), p.ironMat, 0, 3.65, 0.2, false, 0, 0, Math.PI * 0.5);
      // Minecart on rails
      addMesh(root, getBox(1.1, 0.65, 1.45), p.ironMat, 0, 0.52, 0.7, false);
      addMesh(root, getBox(0.12, 0.1, 2.8), p.ironMat, -0.45, 0.14, 0.4, false);
      addMesh(root, getBox(0.12, 0.1, 2.8), p.ironMat, 0.45, 0.14, 0.4, false);
    } else if (kind === 'shrine_sanctuary') {
      // Stepped stone sanctuary dais + 4 carved pillars + arched canopy + sacred luminous core
      addMesh(root, getCyl(2.85, 3.1, 1.25, 8), p.stoneMat, 0, -0.45, 0, false);
      addMesh(root, getCyl(2.25, 2.4, 0.36, 8), p.plankAltMat, 0, 0.32, 0, false);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        addMesh(root, getCyl(0.2, 0.25, 3.0, 8), p.stoneMat, Math.cos(a) * 1.65, 1.95, Math.sin(a) * 1.65, false);
      }
      addMesh(root, getCyl(2.15, 2.35, 0.32, 8), p.stoneMat, 0, 3.55, 0, false);
      addMesh(root, getCyl(0.25, 1.95, 1.35, 8), p.shingleMat, 0, 4.35, 0, false);
      // Altar + floating resonant crystal
      addMesh(root, getCyl(0.62, 0.78, 0.92, 6), p.stoneMat, 0, 0.92, 0, false);
      addMesh(root, getCyl(0.06, 0.36, 0.72, 6), p.crystalMat, 0, 1.95, 0, false);
      addMesh(root, getCyl(0.36, 0.06, 0.55, 6), p.crystalMat, 0, 1.35, 0, false);
    } else if (kind === 'celestial_observatory') {
      // Raised stone rotunda + bronze armillary rings + luminous celestial core
      addMesh(root, getCyl(3.0, 3.25, 1.25, 12), p.stoneMat, 0, -0.45, 0, false);
      addMesh(root, getCyl(2.55, 2.7, 0.5, 12), p.stoneMat, 0, 0.42, 0, false);
      addMesh(root, getCyl(0.45, 0.62, 1.45, 8), p.stoneMat, 0, 1.35, 0, false);
      // Nested tilted astrolabe rings
      addMesh(root, getCyl(1.42, 1.42, 0.14, 16), p.ironMat, 0, 2.75, 0, false, 0.45, 0.2, 0.35);
      addMesh(root, getCyl(1.16, 1.16, 0.12, 16), p.ironMat, 0, 2.75, 0, false, -0.65, 0.5, -0.25);
      addMesh(root, getCyl(0.34, 0.34, 0.54, 8), p.crystalMat, 0, 2.75, 0, false);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addMesh(root, getCyl(0.14, 0.18, 2.1, 6), p.stoneMat, Math.cos(a) * 2.15, 1.6, Math.sin(a) * 2.15, false);
      }
    } else if (kind === 'cultural_totem') {
      // Stone cairn base + carved layered totem monolith + crossed timber horns + cultural banners
      addMesh(root, getCyl(1.15, 1.35, 1.1, 8), p.stoneMat, 0, -0.4, 0, false);
      addMesh(root, getCyl(0.36, 0.46, 3.4, 8), p.timberMat, 0, 1.85, 0, false);
      addMesh(root, getBox(1.65, 0.32, 0.32), p.plankMat, 0, 2.55, 0, false);
      addMesh(root, getBox(0.54, 1.25, 0.08), p.clothMat, -0.64, 1.85, 0.05, false);
      addMesh(root, getBox(0.54, 1.25, 0.08), p.clothMat, 0.64, 1.85, 0.05, false);
      addMesh(root, getCyl(0.18, 0.42, 0.72, 6), p.crystalMat, 0, 3.78, 0, false);
    } else if (kind === 'banner_standard') {
      // Tall heraldic standard mast with fluttering banner in society's mapColorHex
      addMesh(root, getCyl(0.36, 0.46, 0.95, 6), p.stoneMat, 0, -0.35, 0, false);
      addMesh(root, getCyl(0.08, 0.11, 3.8, 8), p.timberMat, 0, 1.9, 0, false);
      addMesh(root, getBox(1.1, 0.1, 0.1), p.ironMat, 0.48, 3.55, 0, false);
      addMesh(root, getBox(0.88, 1.75, 0.06), p.clothMat, 0.52, 2.62, 0, false);
      addMesh(root, getCyl(0.06, 0.14, 0.35, 6), p.ironMat, 0, 3.92, 0, false);
    }

    bakeDirectMeshChildren(root, propCacheKey, p, false);
    root.userData.buildingPalette = p;
    root.userData.settlementPropKind = kind;
    return root;
  }

  function setPreviewVisualState(
    group: THREE.Group,
    valid: boolean,
    snapped: boolean,
  ): void {
    const targetMat = !valid ? previewInvalidMat : snapped ? previewSnapMat : previewFreeMat;
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).material = targetMat;
      }
    });
  }

  function setTargetHighlight(group: THREE.Group, highlighted: boolean): void {
    const tier = (group.userData.buildingTier as BuildingMaterialTier | undefined) ?? 'wood';
    const accentHex = (group.userData.buildingAccentHex as string | undefined) ?? '#c27d38';
    const targetPalette = getOrCreatePalette(tier, accentHex, highlighted);
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const slot = mesh.userData.paletteSlot as keyof BuildingMaterialPalette | undefined;
      if (slot && targetPalette[slot]) {
        mesh.material = targetPalette[slot];
      }
    });
  }

  function setDoorOpenVisual(group: THREE.Group, isOpen: boolean, dt = 1): void {
    const hinge = group.getObjectByName('DoorHinge');
    if (!hinge) return;
    const targetRot = isOpen ? -Math.PI * 0.48 : 0;
    if (dt >= 0.99) {
      hinge.rotation.y = targetRot;
    } else {
      hinge.rotation.y += (targetRot - hinge.rotation.y) * (1 - Math.exp(-12 * dt));
    }
  }

  function dispose(): void {
    paletteCache.clear();
    highlightPaletteCache.clear();
    mergedPartsCache.clear();
    trackedGeometries.forEach((g) => g.dispose());
    trackedMaterials.forEach((m) => m.dispose());
    woodAlbedo.dispose();
    woodBump.dispose();
    shingleAlbedo.dispose();
  }

  // Warm piece catalog dimensions reference to keep static check happy
  void BUILDING_PIECES;

  return {
    woodAlbedo,
    woodBump,
    shingleAlbedo,
    createPieceMesh,
    createSettlementPropMesh,
    setPreviewVisualState,
    setTargetHighlight,
    setDoorOpenVisual,
    setOnMaterialCreated: (cb: (mat: THREE.Material) => void) => {
      onMaterialCreated = cb;
      for (let i = 0; i < trackedMaterials.length; i++) {
        cb(trackedMaterials[i]);
      }
    },
    dispose,
  };
}
