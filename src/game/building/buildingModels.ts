import * as THREE from 'three';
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
} from './buildingTypes';

export interface BuildingMaterialPalette {
  plankMat: THREE.MeshStandardMaterial;
  plankAltMat: THREE.MeshStandardMaterial;
  timberMat: THREE.MeshStandardMaterial;
  shingleMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
}

export interface BuildingModelLibrary {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  shingleAlbedo: THREE.CanvasTexture;
  createPieceMesh: (
    pieceId: BuildingPieceId,
    tier: BuildingMaterialTier,
    isPreview: boolean,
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

  function createTierPalette(tier: BuildingMaterialTier): BuildingMaterialPalette {
    // Extensible material tier factory (wood implemented now; stone/metal/arcane ready)
    const tint =
      tier === 'stone'
        ? 0x9ca3af
        : tier === 'metal'
          ? 0x94a3b8
          : tier === 'arcane'
            ? 0x67e8f9
            : 0xffffff;
    const plankMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: tier === 'wood' ? 0xc28e5c : tint,
        map: woodAlbedo,
        bumpMap: woodBump,
        bumpScale: 0.035,
        roughness: 0.78,
        metalness: 0.04,
      }),
    );
    const plankAltMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: tier === 'wood' ? 0xa97648 : tint,
        map: woodAlbedo,
        bumpMap: woodBump,
        bumpScale: 0.035,
        roughness: 0.82,
        metalness: 0.04,
      }),
    );
    const timberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: tier === 'wood' ? 0x6e472a : tint,
        map: woodAlbedo,
        bumpMap: woodBump,
        bumpScale: 0.04,
        roughness: 0.86,
        metalness: 0.05,
      }),
    );
    const shingleMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: tier === 'wood' ? 0x93623d : tint,
        map: shingleAlbedo,
        bumpMap: woodBump,
        bumpScale: 0.045,
        roughness: 0.84,
        metalness: 0.05,
      }),
    );
    const stoneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7b8086,
        map: stoneAlbedo,
        bumpMap: stoneBump,
        bumpScale: 0.05,
        roughness: 0.88,
        metalness: 0.08,
      }),
    );
    const ironMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x454d58,
        roughness: 0.36,
        metalness: 0.84,
      }),
    );
    return { plankMat, plankAltMat, timberMat, shingleMat, stoneMat, ironMat };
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
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      m.rotation.set(rx, ry, rz);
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
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = `BuildPiece_${pieceId}`;

    const palette = createTierPalette(tier);
    const matOf = (m: THREE.MeshStandardMaterial): THREE.Material =>
      isPreview ? previewFreeMat : m;

    const CELL = BUILDING_CELL_SIZE;
    const HALF = CELL * 0.5;
    const H = BUILDING_WALL_HEIGHT;
    const F_H = BUILDING_FOUNDATION_HEIGHT;
    const FL_H = BUILDING_FLOOR_THICKNESS;
    const WT = BUILDING_WALL_THICKNESS;

    if (pieceId === 'foundation') {
      // Stone masonry footing (extends slightly below y=0 to ground cleanly on slopes)
      addMesh(
        root,
        getBox(CELL - 0.12, F_H + 0.24, CELL - 0.12),
        matOf(palette.stoneMat),
        0,
        (F_H - 0.42) * 0.5,
        0,
        isPreview,
      );
      // 4 carved corner stone piers
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(
            root,
            getBox(0.46, F_H + 0.34, 0.46),
            matOf(palette.stoneMat),
            sx * (HALF - 0.22),
            (F_H - 0.34) * 0.5,
            sz * (HALF - 0.22),
            isPreview,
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

    // Store palette & preview materials on userData for fast state updates
    root.userData.buildingPalette = palette;
    root.userData.isPreview = isPreview;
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
    const palette = group.userData.buildingPalette as BuildingMaterialPalette | undefined;
    if (!palette) return;
    const mats = [
      palette.plankMat,
      palette.plankAltMat,
      palette.timberMat,
      palette.shingleMat,
      palette.stoneMat,
      palette.ironMat,
    ];
    for (const m of mats) {
      if (highlighted) {
        m.emissive.setHex(0xd97706);
        m.emissiveIntensity = 0.42;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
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
