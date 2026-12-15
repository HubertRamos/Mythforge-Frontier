import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILDING_PIECES, STATION_PIECE_TO_TYPE } from './buildingCatalog';
import {
  buildCraftingStationStructureGroup,
  CraftingStationPalette,
  createStationExtendedPalette,
} from '../rendering/craftingStationModels';
import {
  BUILDING_BATTLEMENT_HEIGHT,
  BUILDING_CELL_SIZE,
  BUILDING_CONICAL_ROOF_HEIGHT,
  BUILDING_CUPOLA_ROOF_HEIGHT,
  BUILDING_ELEVATED_FOUNDATION_HEIGHT,
  BUILDING_FLOOR_THICKNESS,
  BUILDING_FOUNDATION_HEIGHT,
  BUILDING_GRAND_CONICAL_ROOF_HEIGHT,
  BUILDING_MACHICOLATION_HEIGHT,
  BUILDING_MONUMENTAL_WALL_HEIGHT,
  BUILDING_OCTAGON_OUTER_RADIUS,
  BUILDING_OCTAGON_ROOF_HEIGHT,
  BUILDING_OCTAGON_WALL_APOTHEM,
  BUILDING_PLAZA_HEIGHT,
  BUILDING_PYRAMID_ROOF_HEIGHT,
  BUILDING_RAMP_HEIGHT,
  BUILDING_ROOF_HEIGHT,
  BUILDING_TALL_ROOF_HEIGHT,
  BUILDING_TALL_WALL_HEIGHT,
  BUILDING_WALL_HEIGHT,
  BUILDING_WALL_THICKNESS,
  BUILDING_WIDE_ROOF_HEIGHT,
  BUILDING_WIDE_STEEP_ROOF_HEIGHT,
  BuildingMaterialTier,
  BuildingPieceId,
  SettlementArchitecturalModuleId,
  SnapAnchorEvaluation,
} from './buildingTypes';
import {
  CONNECTABLE_WALL_ARM_THICKNESS,
  CONNECTABLE_WALL_BASE_HEIGHT,
  CONNECTABLE_WALL_PIER_FOOTPRINT,
  CONNECTABLE_WALL_PIER_RADIUS,
  CONNECTABLE_WALL_PROFILE_SPECS,
  CONNECTABLE_WALL_TOTAL_HEIGHT,
  ConnectableWallState,
  getUniformSideMerlonLayout,
  shouldBuildPierSectorMerlon,
} from './connectableWall';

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
  plasterMat: THREE.MeshStandardMaterial;
  slateMat: THREE.MeshStandardMaterial;
  walkwayStoneMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  bronzeMat: THREE.MeshStandardMaterial;
}

export interface BuildingModelLibrary {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  shingleAlbedo: THREE.CanvasTexture;
  plasterAlbedo?: THREE.CanvasTexture;
  createPieceMesh: (
    pieceId: BuildingPieceId,
    tier: BuildingMaterialTier,
    isPreview: boolean,
    culturalAccentHex?: string,
    connectableWallState?: ConnectableWallState,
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
    anchorEvaluation?: SnapAnchorEvaluation,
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

  // 3. Warm lime-plaster trowel texture (stucco / half-timber infill)
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 256;
  pCanvas.height = 256;
  const pCtx = pCanvas.getContext('2d')!;
  pCtx.fillStyle = '#e7dcc8';
  pCtx.fillRect(0, 0, 256, 256);
  for (let py = 0; py < 256; py += 4) {
    for (let px = 0; px < 256; px += 4) {
      const n = (hash2(px * 0.25, py * 0.25) - 0.5) * 14;
      const r = Math.min(255, Math.max(0, 232 + n));
      const g = Math.min(255, Math.max(0, 220 + n * 0.92));
      const b = Math.min(255, Math.max(0, 198 + n * 0.85));
      pCtx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      pCtx.fillRect(px, py, 4, 4);
    }
  }
  const plasterAlbedo = new THREE.CanvasTexture(pCanvas);
  plasterAlbedo.colorSpace = THREE.SRGBColorSpace;
  plasterAlbedo.wrapS = THREE.RepeatWrapping;
  plasterAlbedo.wrapT = THREE.RepeatWrapping;
  plasterAlbedo.anisotropy = maxAnisotropy;

  return { woodAlbedo, woodBump, shingleAlbedo, plasterAlbedo };
}

export function createBuildingModelLibrary(
  stoneAlbedo: THREE.Texture,
  stoneBump: THREE.Texture,
  maxAnisotropy: number,
): BuildingModelLibrary {
  const { woodAlbedo, woodBump, shingleAlbedo, plasterAlbedo } = createWoodTextures(maxAnisotropy);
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
  const previewAnchorValidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const previewAnchorInvalidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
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
  const getCone = (r: number, h: number, segs: number): THREE.BufferGeometry => {
    const key = `cone:${r.toFixed(3)}:${h.toFixed(3)}:${segs}`;
    let g = geoCache.get(key);
    if (!g) {
      g = trackGeo(new THREE.ConeGeometry(r, h, segs));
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

  // Extruded steep pitched truss profile
  const buildSteepRoofTrussGeo = (): THREE.BufferGeometry => {
    const key = 'roof_steep_truss';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const sH = 2.15;
    const shape = new THREE.Shape();
    shape.moveTo(-half - 0.14, -0.04);
    shape.lineTo(half + 0.04, sH - 0.18);
    shape.lineTo(half + 0.04, sH);
    shape.lineTo(-half - 0.14, 0.16);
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

  // Extruded triangular gable wall infill (3.0m base, 1.45m peak, 0.20m thick)
  const buildGablePanelGeo = (): THREE.BufferGeometry => {
    const key = 'wall_gable_panel';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const rH = BUILDING_ROOF_HEIGHT;
    const shape = new THREE.Shape();
    shape.moveTo(-half + 0.04, 0.06);
    shape.lineTo(half - 0.04, 0.06);
    shape.lineTo(0, rH - 0.04);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 1,
      }),
    );
    g.translate(0, 0, -0.09);
    geoCache.set(key, g);
    return g;
  };

  // Extruded stone archway wall (pierced semi-circular arch opening 2.10m wide x 2.15m tall)
  const buildStoneArchWallGeo = (): THREE.BufferGeometry => {
    const key = 'stone_arch_wall';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const H = BUILDING_WALL_HEIGHT;
    const archR = 1.04;
    const springY = 1.12;
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.lineTo(-archR, 0);
    shape.lineTo(-archR, springY);
    shape.absarc(0, springY, archR, Math.PI, 0, true);
    shape.lineTo(archR, 0);
    shape.lineTo(half, 0);
    shape.lineTo(half, H);
    shape.lineTo(-half, H);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
        curveSegments: 16,
      }),
    );
    g.translate(0, 0, -0.14);
    geoCache.set(key, g);
    return g;
  };

  // Extruded arched stone window surround
  const buildArchedWindowFrameGeo = (): THREE.BufferGeometry => {
    const key = 'window_arched_frame';
    let g = geoCache.get(key);
    if (g) return g;
    const outerW = 0.52;
    const innerW = 0.36;
    const springY = 0.66;
    const shape = new THREE.Shape();
    shape.moveTo(-outerW, 0);
    shape.lineTo(outerW, 0);
    shape.lineTo(outerW, springY);
    shape.absarc(0, springY, outerW, 0, Math.PI, false);
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-innerW, 0.1);
    hole.lineTo(-innerW, springY);
    hole.absarc(0, springY, innerW, Math.PI, 0, true);
    hole.lineTo(innerW, 0.1);
    hole.closePath();
    shape.holes.push(hole);

    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 1,
        curveSegments: 14,
      }),
    );
    g.translate(0, 0, -0.08);
    geoCache.set(key, g);
    return g;
  };

  // Seamless hipped corner roof slopes (+Z face & +X face meeting along diagonal to peak at (-half, R_H, -half))
  const buildHipCornerRoofSlopeGeo = (): THREE.BufferGeometry => {
    const key = 'roof_corner_slope';
    let g = geoCache.get(key);
    if (g) return g;
    const h = BUILDING_CELL_SIZE * 0.5;
    const rH = BUILDING_ROOF_HEIGHT;
    const ov = 0.12;
    const th = 0.14;
    // Vertices:
    // P: inner peak (-h, rH, -h)
    // N: north-east edge corner (h + ov, rH, -h) -> wait! At x=+h, z=-h, it meets the NE roof edge which rises from (h, 0, -h)?
    // NO! Let's check exact edge profiles!
    // South face (+Z eave) is bounded by:
    //   (-h, rH, -h) [peak], (-h, 0, +h+ov) [SW eave corner], (+h+ov, 0, +h+ov) [SE corner].
    //   Wait: at x = -h, the West boundary rises linearly from z=+h (y=0) to z=-h (y=rH)! That matches an adjacent roof whose low eave is on +Z!
    // East face (+X eave) is bounded by:
    //   (-h, rH, -h) [peak], (+h+ov, 0, +h+ov) [SE corner], (+h+ov, 0, -h) [NE eave corner].
    //   At z = -h, the North boundary rises linearly from x=+h (y=0) to x=-h (y=rH)! That matches an adjacent roof whose low eave is on +X!
    const pTop = [-h, rH + th, -h];
    const swTop = [-h, th, h + ov];
    const seTop = [h + ov, th, h + ov];
    const neTop = [h + ov, th, -h];

    const pBot = [-h, rH - 0.04, -h];
    const swBot = [-h, -0.04, h + ov];
    const seBot = [h + ov, -0.04, h + ov];
    const neBot = [h + ov, -0.04, -h];

    const positions: number[] = [];
    const uvs: number[] = [];
    const pushTri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    };
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => {
      pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
      pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
    };

    // South (+Z) roof slope top & bottom
    pushTri(pTop, swTop, seTop, [0, 1], [0, 0], [1, 0]);
    pushTri(pBot, seBot, swBot, [0, 1], [1, 0], [0, 0]);
    // East (+X) roof slope top & bottom
    pushTri(pTop, seTop, neTop, [0, 1], [1, 0], [1, 1]);
    pushTri(pBot, neBot, seBot, [0, 1], [1, 1], [1, 0]);
    // Outer fascia edges (SW->SE and SE->NE) + West/North gable-edge thicknesses
    pushQuad(swBot, seBot, seTop, swTop);
    pushQuad(seBot, neBot, neTop, seTop);
    pushQuad(pBot, swBot, swTop, pTop);
    pushQuad(neBot, pBot, pTop, neTop);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.computeVertexNormals();
    g = trackGeo(geom);
    geoCache.set(key, g);
    return g;
  };

  // Concave inner valley roof geometry joining two orthogonal high ridges (-X and -Z) down to (+X, +Z) eave
  const buildHipInnerValleyRoofGeo = (): THREE.BufferGeometry => {
    const key = 'roof_hip_inner_slope';
    let g = geoCache.get(key);
    if (g) return g;
    const h = BUILDING_CELL_SIZE * 0.5;
    const rH = BUILDING_ROOF_HEIGHT;
    const ov = 0.08;
    const th = 0.14;

    const nwTop = [-h, rH + th, -h];
    const swTop = [-h, rH + th, h + ov];
    const seTop = [h + ov, th, h + ov];
    const neTop = [h + ov, rH + th, -h];

    const nwBot = [-h, rH - 0.04, -h];
    const swBot = [-h, rH - 0.04, h + ov];
    const seBot = [h + ov, -0.04, h + ov];
    const neBot = [h + ov, rH - 0.04, -h];

    const positions: number[] = [];
    const uvs: number[] = [];
    const pushTri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    };
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => {
      pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
      pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
    };

    pushTri(nwTop, swTop, seTop, [0, 1], [0, 0], [1, 0]);
    pushTri(nwTop, seTop, neTop, [0, 1], [1, 0], [1, 1]);
    pushTri(nwBot, seBot, swBot, [0, 1], [1, 0], [0, 0]);
    pushTri(nwBot, neBot, seBot, [0, 1], [1, 1], [1, 0]);

    pushQuad(swBot, seBot, seTop, swTop);
    pushQuad(seBot, neBot, neTop, seTop);
    pushQuad(nwBot, swBot, swTop, nwTop);
    pushQuad(neBot, nwBot, nwTop, neTop);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.computeVertexNormals();
    g = trackGeo(geom);
    geoCache.set(key, g);
    return g;
  };

  // Extruded pointed Gothic archway wall
  const buildGothicArchWallGeo = (): THREE.BufferGeometry => {
    const key = 'gothic_arch_wall';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const H = BUILDING_WALL_HEIGHT;
    const archR = 0.68;
    const springY = 1.38;
    const apexY = 2.08;
    const shape = new THREE.Shape();
    shape.moveTo(-half + 0.14, 0);
    shape.lineTo(-archR, 0);
    shape.lineTo(-archR, springY);
    shape.quadraticCurveTo(-archR * 0.68, 1.88, 0, apexY);
    shape.quadraticCurveTo(archR * 0.68, 1.88, archR, springY);
    shape.lineTo(archR, 0);
    shape.lineTo(half - 0.14, 0);
    shape.lineTo(half - 0.14, H);
    shape.lineTo(-half + 0.14, H);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 1,
        curveSegments: 14,
      }),
    );
    g.translate(0, 0, -0.14);
    geoCache.set(key, g);
    return g;
  };

  // Extruded wide gable wall infill (6.0m base, 2.40m peak)
  const buildWideGablePanelGeo = (): THREE.BufferGeometry => {
    const key = 'wall_gable_wide_panel';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE;
    const wrH = BUILDING_WIDE_ROOF_HEIGHT;
    const shape = new THREE.Shape();
    shape.moveTo(-half + 0.06, 0.06);
    shape.lineTo(half - 0.06, 0.06);
    shape.lineTo(0, wrH - 0.04);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
      }),
    );
    g.translate(0, 0, -0.09);
    geoCache.set(key, g);
    return g;
  };

  // Extruded monumental wide gatehouse stone arch (6.0m wide x 5.20m tall, 3.80m x 4.05m opening)
  const buildGatehouseWideArchGeo = (): THREE.BufferGeometry => {
    const key = 'gatehouse_arch_wide_wall';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE;
    const MH = BUILDING_MONUMENTAL_WALL_HEIGHT;
    const archR = 1.9;
    const springY = 2.15;
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.lineTo(-archR, 0);
    shape.lineTo(-archR, springY);
    shape.absarc(0, springY, archR, Math.PI, 0, true);
    shape.lineTo(archR, 0);
    shape.lineTo(half, 0);
    shape.lineTo(half, MH);
    shape.lineTo(-half, MH);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.96,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 1,
        curveSegments: 18,
      }),
    );
    g.translate(0, 0, -0.48);
    geoCache.set(key, g);
    return g;
  };

  // Extruded tall cloister stone arch (3.0m wide x 3.60m tall, 2.40m wide opening)
  const buildTallColonnadeArchGeo = (): THREE.BufferGeometry => {
    const key = 'colonnade_arch_tall_wall';
    let g = geoCache.get(key);
    if (g) return g;
    const half = BUILDING_CELL_SIZE * 0.5;
    const TH = BUILDING_TALL_WALL_HEIGHT;
    const archR = 1.2;
    const springY = 1.85;
    const shape = new THREE.Shape();
    shape.moveTo(-half, 0);
    shape.lineTo(-archR, 0);
    shape.lineTo(-archR, springY);
    shape.absarc(0, springY, archR, Math.PI, 0, true);
    shape.lineTo(archR, 0);
    shape.lineTo(half, 0);
    shape.lineTo(half, TH);
    shape.lineTo(-half, TH);
    shape.closePath();
    g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.38,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 1,
        curveSegments: 16,
      }),
    );
    g.translate(0, 0, -0.19);
    geoCache.set(key, g);
    return g;
  };

  // Tall hipped corner roof slopes matching TR_H = 2.20m
  const buildTallHipCornerRoofSlopeGeo = (): THREE.BufferGeometry => {
    const key = 'roof_corner_tall_slope';
    let g = geoCache.get(key);
    if (g) return g;
    const h = BUILDING_CELL_SIZE * 0.5;
    const rH = BUILDING_TALL_ROOF_HEIGHT;
    const ov = 0.14;
    const th = 0.15;
    const pTop = [-h, rH + th, -h];
    const swTop = [-h, th, h + ov];
    const seTop = [h + ov, th, h + ov];
    const neTop = [h + ov, th, -h];
    const pBot = [-h, rH - 0.04, -h];
    const swBot = [-h, -0.04, h + ov];
    const seBot = [h + ov, -0.04, h + ov];
    const neBot = [h + ov, -0.04, -h];
    const positions: number[] = [];
    const uvs: number[] = [];
    const pushTri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    };
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => {
      pushTri(a, b, c, [0, 0], [1, 0], [1, 1]);
      pushTri(a, c, d, [0, 0], [1, 1], [0, 1]);
    };
    pushTri(pTop, swTop, seTop, [0, 1], [0, 0], [1, 0]);
    pushTri(pBot, seBot, swBot, [0, 1], [1, 0], [0, 0]);
    pushTri(pTop, seTop, neTop, [0, 1], [1, 0], [1, 1]);
    pushTri(pBot, neBot, seBot, [0, 1], [1, 1], [1, 0]);
    pushQuad(swBot, seBot, seTop, swTop);
    pushQuad(seBot, neBot, neTop, seTop);
    pushQuad(pBot, swBot, swTop, pTop);
    pushQuad(neBot, pBot, pTop, neTop);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.computeVertexNormals();
    g = trackGeo(geom);
    geoCache.set(key, g);
    return g;
  };

  const paletteCache = new Map<string, BuildingMaterialPalette>();
  const highlightPaletteCache = new Map<string, BuildingMaterialPalette>();
  const stationPaletteCache = new Map<boolean, CraftingStationPalette>();
  interface MergedPartSpec {
    slot: keyof BuildingMaterialPalette;
    geo: THREE.BufferGeometry;
  }
  const mergedPartsCache = new Map<string, MergedPartSpec[]>();

  function getOrCreateStationPalette(highlighted: boolean): CraftingStationPalette {
    const existing = stationPaletteCache.get(highlighted);
    if (existing) return existing;
    const p = getOrCreatePalette('wood', '#c27d38', highlighted);
    const makeBaseMat = (hex: number, rough: number, metal: number, extra?: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: rough,
        metalness: metal,
        envMapIntensity: 0.34,
        ...extra,
      });
      if (highlighted) {
        m.emissive.setHex(0xd97706);
        m.emissiveIntensity = 0.36;
      }
      return trackMat(m);
    };
    const built = createStationExtendedPalette(
      {
        woodMat: p.plankMat,
        darkWoodMat: p.timberMat,
        ironMat: p.ironMat,
        bronzeMat: p.bronzeMat,
        stoneMat: p.stoneMat,
        coalMat: makeBaseMat(0x27272a, 0.92, 0.05),
        crystalMat: p.crystalMat,
        copperMat: makeBaseMat(0xb45309, 0.35, 0.72),
        goldMat: makeBaseMat(0xeab308, 0.28, 0.82),
        silverMat: makeBaseMat(0xd1d5db, 0.25, 0.85),
        herbMat: makeBaseMat(0x166534, 0.88, 0.02),
        leatherMat: makeBaseMat(0x78350f, 0.86, 0.04),
        emberMat: p.emberMat,
      },
      (m) => {
        if (highlighted && m instanceof THREE.MeshStandardMaterial && m.emissive.getHex() === 0) {
          m.emissive.setHex(0xd97706);
          m.emissiveIntensity = 0.28;
        }
        return trackMat(m);
      },
    );
    stationPaletteCache.set(highlighted, built);
    return built;
  }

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
    if (mat === p.plasterMat) return 'plasterMat';
    if (mat === p.slateMat) return 'slateMat';
    if (mat === p.walkwayStoneMat) return 'walkwayStoneMat';
    if (mat === p.glassMat) return 'glassMat';
    if (mat === p.bronzeMat) return 'bronzeMat';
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
        ? 0x626c7a
        : tier === 'metal'
          ? 0x4b5563
          : tier === 'arcane'
            ? 0x3b4d7a
            : 0x9b5a34,
    ).lerp(accentColor, 0.64);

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
          ? 0xe4ddd0
          : tier === 'metal'
            ? 0x9aa2ac
            : tier === 'arcane'
              ? 0xd8e0eb
              : 0xc99664,
      map: isStoneDom ? stoneAlbedo : woodAlbedo,
      bumpMap: isStoneDom ? stoneBump : woodBump,
      bumpScale: isStoneDom ? 0.042 : 0.035,
      roughness: isStoneDom ? 0.86 : 0.78,
      metalness: tier === 'metal' ? 0.28 : 0.04,
    });

    const plankAltMat = makeStd({
      color:
        tier === 'stone'
          ? 0xd2c9ba
          : tier === 'metal'
            ? 0x7b838e
            : tier === 'arcane'
              ? 0xb6c4d6
              : 0xb17d4c,
      map: isStoneDom ? stoneAlbedo : woodAlbedo,
      bumpMap: isStoneDom ? stoneBump : woodBump,
      bumpScale: 0.04,
      roughness: 0.84,
      metalness: tier === 'metal' ? 0.24 : 0.05,
    });

    const timberMat = makeStd({
      color:
        tier === 'stone'
          ? 0x6b513e
          : tier === 'metal'
            ? 0x4f5662
            : tier === 'arcane'
              ? 0x4d5a6e
              : 0x6b4326,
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
      roughness: 0.79,
      metalness: tier === 'metal' ? 0.22 : 0.06,
    });

    const stoneMat = makeStd({
      color:
        tier === 'arcane'
          ? 0xcbd5e1
          : tier === 'stone'
            ? 0xb5b7b9
            : 0x7e848a,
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

    const plasterMat = makeStd({
      color: 0xf1e6d2,
      map: plasterAlbedo,
      bumpMap: stoneBump,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.01,
    });

    const slateMat = makeStd({
      color: 0x4b5566,
      map: shingleAlbedo,
      bumpMap: woodBump,
      bumpScale: 0.045,
      roughness: 0.72,
      metalness: 0.12,
    });

    const glassMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfde6b0,
        emissive: 0xd99b38,
        emissiveIntensity: highlighted ? 1.15 : 0.42,
        roughness: 0.16,
        metalness: 0.25,
      }),
    );

    const bronzeMat = makeStd({
      color: 0xc29345,
      roughness: 0.32,
      metalness: 0.78,
    });

    const walkwayStoneMat = makeStd({
      color: tier === 'arcane' ? 0x94a3b8 : 0x7d838b,
      map: stoneAlbedo,
      bumpMap: stoneBump,
      bumpScale: 0.036,
      roughness: 0.9,
      metalness: 0.04,
    });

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
      plasterMat,
      slateMat,
      walkwayStoneMat,
      glassMat,
      bronzeMat,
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

  // Rotational-symmetric cylindrical joinery posts at wall endpoints (-HALF, +HALF)
  // prevent both 90-deg and 45-deg octagonal corner gaps and coplanar Z-fighting.
  const addWallCornerPosts = (
    parent: THREE.Object3D,
    matA: THREE.Material,
    matB: THREE.Material,
    radius: number,
    height: number,
    isPreview: boolean,
  ): void => {
    const hLeft = Math.max(0.2, height - 0.008);
    addMesh(parent, getCyl(radius - 0.004, radius - 0.004, hLeft, 12), matA, -BUILDING_CELL_SIZE * 0.5, hLeft * 0.5, 0, isPreview);
    addMesh(parent, getCyl(radius + 0.004, radius + 0.004, height, 12), matB, BUILDING_CELL_SIZE * 0.5, height * 0.5, 0, isPreview);
  };

  function createPieceMesh(
    pieceId: BuildingPieceId,
    tier: BuildingMaterialTier,
    isPreview: boolean,
    culturalAccentHex = '#c27d38',
    connectableWallState?: ConnectableWallState,
  ): THREE.Group {
    const root = new THREE.Group();
    root.name = `BuildPiece_${pieceId}`;

    const palette = getOrCreatePalette(tier, culturalAccentHex, false);
    const matOf = (m: THREE.MeshStandardMaterial): THREE.Material =>
      isPreview ? previewFreeMat : m;

    const isDynamicConnectableWall = pieceId === 'wall_connectable';
    const cachedPieceKey = `piece:${pieceId}`;
    const cachedMain = isDynamicConnectableWall ? undefined : mergedPartsCache.get(cachedPieceKey);
    const isSingleHingeDoor =
      pieceId === 'door' ||
      pieceId === 'door_ornate' ||
      pieceId === 'door_iron_fortified' ||
      pieceId === 'door_tall';
    const isDoubleHingeDoor = pieceId === 'door_double' || pieceId === 'gate_double_grand';
    const isLiftGate = pieceId === 'gate_portcullis' || pieceId === 'gate_portcullis_grand';
    if (pieceId === 'gate_portcullis_grand') {
      root.userData.doorLiftHeight = 3.55;
    }

    if (cachedMain && !isPreview && !isSingleHingeDoor && !isDoubleHingeDoor && !isLiftGate) {
      appendMergedParts(root, cachedMain, palette, false);
      root.userData.buildingPalette = palette;
      root.userData.buildingTier = tier;
      root.userData.buildingAccentHex = culturalAccentHex;
      root.userData.isPreview = false;
      return root;
    }
    if (cachedMain && !isPreview && isSingleHingeDoor) {
      const cachedHinge = mergedPartsCache.get(`piece:${pieceId}:hinge`);
      if (cachedHinge) {
        appendMergedParts(root, cachedMain, palette, false);
        const hinge = new THREE.Group();
        hinge.name = 'DoorHinge';
        hinge.position.set(pieceId === 'door_tall' ? -0.73 : -0.61, 0, 0);
        appendMergedParts(hinge, cachedHinge, palette, false);
        root.add(hinge);
        root.userData.buildingPalette = palette;
        root.userData.buildingTier = tier;
        root.userData.buildingAccentHex = culturalAccentHex;
        root.userData.isPreview = false;
        return root;
      }
    }
    if (cachedMain && !isPreview && isDoubleHingeDoor) {
      const cachedL = mergedPartsCache.get(`piece:${pieceId}:hingeL`);
      const cachedR = mergedPartsCache.get(`piece:${pieceId}:hingeR`);
      if (cachedL && cachedR) {
        const hingeX = pieceId === 'gate_double_grand' ? 1.42 : 0.9;
        appendMergedParts(root, cachedMain, palette, false);
        const hingeL = new THREE.Group();
        hingeL.name = 'DoorHingeLeft';
        hingeL.position.set(-hingeX, 0, 0);
        appendMergedParts(hingeL, cachedL, palette, false);
        const hingeR = new THREE.Group();
        hingeR.name = 'DoorHingeRight';
        hingeR.position.set(hingeX, 0, 0);
        appendMergedParts(hingeR, cachedR, palette, false);
        root.add(hingeL, hingeR);
        root.userData.buildingPalette = palette;
        root.userData.buildingTier = tier;
        root.userData.buildingAccentHex = culturalAccentHex;
        root.userData.isPreview = false;
        return root;
      }
    }
    if (cachedMain && !isPreview && isLiftGate) {
      const cachedLift = mergedPartsCache.get(`piece:${pieceId}:lift`);
      if (cachedLift) {
        appendMergedParts(root, cachedMain, palette, false);
        const lift = new THREE.Group();
        lift.name = 'DoorLift';
        appendMergedParts(lift, cachedLift, palette, false);
        root.add(lift);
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
    const TH = BUILDING_TALL_WALL_HEIGHT;
    const MH = BUILDING_MONUMENTAL_WALL_HEIGHT;
    const F_H = BUILDING_FOUNDATION_HEIGHT;
    const FL_H = BUILDING_FLOOR_THICKNESS;
    const WT = BUILDING_WALL_THICKNESS;

    if (pieceId === 'foundation') {
      // Deep stone masonry footing (kept strictly <= CELL - 0.012 to eliminate adjacent Z-fighting)
      const skirtDepth = 1.25;
      addMesh(
        root,
        getBox(CELL - 0.14, F_H + skirtDepth - 0.1, CELL - 0.14),
        matOf(palette.stoneMat),
        0,
        (F_H - 0.1 - skirtDepth) * 0.5,
        0,
        isPreview,
        0,
        0,
        0,
        'stoneMat',
      );
      // 4 carved corner stone piers recessed slightly below timber rim
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(
            root,
            getBox(0.42, F_H + skirtDepth - 0.02, 0.42),
            matOf(palette.stoneMat),
            sx * (HALF - 0.22),
            (F_H - 0.02 - skirtDepth) * 0.5,
            sz * (HALF - 0.22),
            isPreview,
            0,
            0,
            0,
            'stoneMat',
          );
          addMesh(
            root,
            getBox(0.24, 0.024, 0.24),
            matOf(palette.ironMat),
            sx * (HALF - 0.15),
            F_H - 0.008,
            sz * (HALF - 0.15),
            isPreview,
          );
        }
      }
      // Heavy perimeter timber sill beams (length CELL - 0.012, top at F_H - 0.02)
      addMesh(root, getBox(CELL - 0.012, 0.17, 0.24), matOf(palette.timberMat), 0, F_H - 0.105, -HALF + 0.125, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.17, 0.24), matOf(palette.timberMat), 0, F_H - 0.105, HALF - 0.125, isPreview);
      addMesh(root, getBox(0.24, 0.17, CELL - 0.5), matOf(palette.timberMat), -HALF + 0.125, F_H - 0.105, 0, isPreview);
      addMesh(root, getBox(0.24, 0.17, CELL - 0.5), matOf(palette.timberMat), HALF - 0.125, F_H - 0.105, 0, isPreview);

      // 6 beveled timber deck planks ending cleanly at F_H
      const plankW = (CELL - 0.52) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.26 + plankW * (i + 0.5);
        addMesh(
          root,
          getBox(plankW - 0.03, 0.09, CELL - 0.48),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          F_H - 0.045,
          0,
          isPreview,
        );
      }
    } else if (pieceId === 'pillar') {
      addMesh(root, getBox(0.48, 0.24, 0.48), matOf(palette.stoneMat), 0, 0.12, 0, isPreview);
      addMesh(root, getCyl(0.16, 0.18, H - 0.44, 8), matOf(palette.timberMat), 0, 0.24 + (H - 0.44) * 0.5, 0, isPreview);
      addMesh(root, getCyl(0.195, 0.195, 0.1, 8), matOf(palette.ironMat), 0, 0.36, 0, isPreview);
      addMesh(root, getCyl(0.195, 0.195, 0.1, 8), matOf(palette.ironMat), 0, H - 0.34, 0, isPreview);
      addMesh(root, getBox(0.46, 0.22, 0.46), matOf(palette.timberMat), 0, H - 0.11, 0, isPreview);
      addMesh(root, getBox(0.12, 0.36, 0.12), matOf(palette.plankAltMat), 0.16, H - 0.34, 0, isPreview, 0, 0, -0.58);
      addMesh(root, getBox(0.12, 0.36, 0.12), matOf(palette.plankAltMat), -0.16, H - 0.34, 0, isPreview, 0, 0, 0.58);
    } else if (pieceId === 'wall') {
      // Corner cylindrical joinery posts at +/-HALF close both 90-deg and 45-deg corners cleanly
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      // Bottom sill & top plate inset between corner posts (no corner overlap Z-fighting)
      addMesh(root, getBox(CELL - 0.24, 0.18, WT - 0.01), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      // Mid horizontal rail & center stud (staggered depths)
      addMesh(root, getBox(CELL - 0.28, 0.14, WT - 0.04), matOf(palette.timberMat), 0, H * 0.52, 0, isPreview);
      addMesh(root, getBox(0.16, H - 0.38, WT - 0.03), matOf(palette.timberMat), 0, H * 0.5, 0, isPreview);

      // 6 vertical plank panels recessed inside frame
      const panelW = (CELL - 0.44) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.22 + panelW * (i + 0.5);
        addMesh(
          root,
          getBox(panelW - 0.025, H - 0.38, WT * 0.62),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          H * 0.5,
          0,
          isPreview,
        );
      }

      // Medieval half-timber diagonal braces
      addMesh(root, getBox(0.12, 1.44, WT - 0.05), matOf(palette.timberMat), -0.72, 1.32, 0, isPreview, 0, 0, -0.68);
      addMesh(root, getBox(0.12, 1.44, WT - 0.05), matOf(palette.timberMat), 0.72, 1.32, 0, isPreview, 0, 0, 0.68);

      // Iron corner brackets
      addMesh(root, getBox(0.18, 0.1, WT + 0.016), matOf(palette.ironMat), -HALF + 0.22, H - 0.18, 0, isPreview);
      addMesh(root, getBox(0.18, 0.1, WT + 0.016), matOf(palette.ironMat), HALF - 0.22, H - 0.18, 0, isPreview);
    } else if (pieceId === 'doorframe') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      for (const side of [-1, 1]) {
        const cx = side * 1.04;
        addMesh(root, getBox(0.76, 0.18, WT - 0.01), matOf(palette.timberMat), cx, 0.09, 0, isPreview);
        addMesh(root, getBox(0.16, 2.16, WT + 0.016), matOf(palette.timberMat), side * 0.74, 1.08, 0, isPreview);
        addMesh(root, getBox(0.52, H - 0.38, WT * 0.62), matOf(palette.plankMat), cx, H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.52, 0.12, WT - 0.04), matOf(palette.timberMat), cx, H * 0.52, 0, isPreview);
      }
      addMesh(root, getBox(1.64, 0.22, WT + 0.028), matOf(palette.timberMat), 0, 2.14, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      addMesh(root, getBox(1.32, 0.26, WT * 0.64), matOf(palette.plankAltMat), 0, 2.38, 0, isPreview);
      addMesh(root, getBox(0.12, 0.26, WT - 0.03), matOf(palette.timberMat), -0.58, 1.94, 0, isPreview, 0, 0, -0.65);
      addMesh(root, getBox(0.12, 0.26, WT - 0.03), matOf(palette.timberMat), 0.58, 1.94, 0, isPreview, 0, 0, 0.65);
      addMesh(root, getBox(0.08, 0.14, WT + 0.04), matOf(palette.ironMat), -0.64, 0.45, 0, isPreview);
      addMesh(root, getBox(0.08, 0.14, WT + 0.04), matOf(palette.ironMat), -0.64, 1.62, 0, isPreview);
    } else if (pieceId === 'door') {
      const hinge = new THREE.Group();
      hinge.name = 'DoorHinge';
      hinge.position.set(-0.61, 0, 0);
      root.add(hinge);

      const leafW = 1.22;
      const leafH = 2.02;
      const leafD = 0.11;
      const cx = leafW * 0.5;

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
      addMesh(hinge, getBox(leafW - 0.06, 0.14, leafD + 0.03), matOf(palette.timberMat), cx, 0.34, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.06, 0.14, leafD + 0.03), matOf(palette.timberMat), cx, 1.68, 0, isPreview);
      addMesh(hinge, getBox(0.12, 1.44, leafD + 0.02), matOf(palette.timberMat), cx, 1.01, 0, isPreview, 0, 0, -0.64);
      addMesh(hinge, getBox(0.74, 0.08, leafD + 0.05), matOf(palette.ironMat), 0.39, 0.45, 0, isPreview);
      addMesh(hinge, getBox(0.74, 0.08, leafD + 0.05), matOf(palette.ironMat), 0.39, 1.62, 0, isPreview);
      addMesh(hinge, getBox(0.12, 0.22, leafD + 0.08), matOf(palette.ironMat), leafW - 0.18, 0.98, 0, isPreview);
    } else if (pieceId === 'floor') {
      // Exposed ceiling joists strictly in [0, 0.11] with inset side joists (zero overlap with adjacent floors)
      addMesh(root, getBox(CELL - 0.012, 0.11, 0.18), matOf(palette.timberMat), 0, 0.055, -HALF + 0.096, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.11, 0.18), matOf(palette.timberMat), 0, 0.055, HALF - 0.096, isPreview);
      addMesh(root, getBox(0.18, 0.11, CELL - 0.38), matOf(palette.timberMat), -HALF + 0.096, 0.055, 0, isPreview);
      addMesh(root, getBox(0.18, 0.11, CELL - 0.38), matOf(palette.timberMat), HALF - 0.096, 0.055, 0, isPreview);
      addMesh(root, getBox(0.16, 0.11, CELL - 0.38), matOf(palette.timberMat), 0, 0.055, 0, isPreview);

      // 6 top floorboards strictly in [0.11, FL_H]
      const plankW = (CELL - 0.02) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.01 + plankW * (i + 0.5);
        addMesh(
          root,
          getBox(plankW - 0.03, 0.09, CELL - 0.012),
          matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat),
          px,
          FL_H - 0.045,
          0,
          isPreview,
        );
      }
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(root, getBox(0.22, 0.024, 0.22), matOf(palette.ironMat), sx * (HALF - 0.15), FL_H + 0.008, sz * (HALF - 0.15), isPreview);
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
    } else if (pieceId === 'foundation_stone') {
      const skirtDepth = 1.25;
      addMesh(root, getBox(CELL - 0.08, F_H + skirtDepth - 0.1, CELL - 0.08), matOf(palette.stoneMat), 0, (F_H - 0.1 - skirtDepth) * 0.5, 0, isPreview);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(root, getBox(0.46, F_H + skirtDepth - 0.02, 0.46), matOf(palette.stoneMat), sx * (HALF - 0.235), (F_H - 0.02 - skirtDepth) * 0.5, sz * (HALF - 0.235), isPreview);
        }
      }
      // Ashlar border coping strictly inside CELL - 0.012, top at F_H - 0.015
      addMesh(root, getBox(CELL - 0.012, 0.13, 0.26), matOf(palette.plankAltMat), 0, F_H - 0.08, -HALF + 0.136, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.13, 0.26), matOf(palette.plankAltMat), 0, F_H - 0.08, HALF - 0.136, isPreview);
      addMesh(root, getBox(0.26, 0.13, CELL - 0.54), matOf(palette.plankAltMat), -HALF + 0.136, F_H - 0.08, 0, isPreview);
      addMesh(root, getBox(0.26, 0.13, CELL - 0.54), matOf(palette.plankAltMat), HALF - 0.136, F_H - 0.08, 0, isPreview);
      // 4x4 ashlar flagstones top at F_H
      const tileW = (CELL - 0.56) / 4;
      for (let ix = 0; ix < 4; ix++) {
        for (let iz = 0; iz < 4; iz++) {
          const tx = -HALF + 0.28 + tileW * (ix + 0.5);
          const tz = -HALF + 0.28 + tileW * (iz + 0.5);
          addMesh(
            root,
            getBox(tileW - 0.04, 0.08, tileW - 0.04),
            matOf((ix + iz) % 2 === 0 ? palette.plankMat : palette.stoneMat),
            tx,
            F_H - 0.04,
            tz,
            isPreview,
          );
        }
      }
    } else if (pieceId === 'foundation_elevated') {
      const EF_H = 1.3;
      const skirtDepth = 1.05;
      addMesh(root, getBox(CELL - 0.1, EF_H + skirtDepth - 0.1, CELL - 0.1), matOf(palette.stoneMat), 0, (EF_H - 0.1 - skirtDepth) * 0.5, 0, isPreview);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(root, getBox(0.46, EF_H + skirtDepth - 0.02, 0.46), matOf(palette.plankAltMat), sx * (HALF - 0.235), (EF_H - 0.02 - skirtDepth) * 0.5, sz * (HALF - 0.235), isPreview);
        }
      }
      addMesh(root, getBox(CELL - 0.012, 0.14, CELL - 0.012), matOf(palette.stoneMat), 0, 0.65, 0, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.15, CELL - 0.012), matOf(palette.timberMat), 0, EF_H - 0.095, 0, isPreview);
      const plankW = (CELL - 0.48) / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + 0.24 + plankW * (i + 0.5);
        addMesh(root, getBox(plankW - 0.03, 0.08, CELL - 0.42), matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat), px, EF_H - 0.04, 0, isPreview);
      }
    } else if (pieceId === 'pillar_stone') {
      addMesh(root, getBox(0.54, 0.24, 0.54), matOf(palette.stoneMat), 0, 0.12, 0, isPreview);
      addMesh(root, getBox(0.46, 0.14, 0.46), matOf(palette.plankAltMat), 0, 0.31, 0, isPreview);
      addMesh(root, getCyl(0.18, 0.21, H - 0.64, 8), matOf(palette.stoneMat), 0, 0.38 + (H - 0.64) * 0.5, 0, isPreview);
      addMesh(root, getCyl(0.22, 0.2, 0.1, 8), matOf(palette.plankAltMat), 0, H - 0.29, 0, isPreview);
      addMesh(root, getBox(0.52, 0.22, 0.52), matOf(palette.stoneMat), 0, H - 0.11, 0, isPreview);
    } else if (pieceId === 'beam_horizontal') {
      addMesh(root, getBox(CELL - 0.02, 0.22, 0.24), matOf(palette.timberMat), 0, 0.13, 0, isPreview);
      addMesh(root, getBox(CELL - 0.16, 0.07, 0.28), matOf(palette.plankAltMat), 0, 0.24, 0, isPreview);
      for (const bx of [-HALF + 0.22, 0, HALF - 0.22]) {
        addMesh(root, getBox(0.16, 0.26, 0.28), matOf(palette.ironMat), bx, 0.13, 0, isPreview);
      }
    } else if (pieceId === 'structural_corner') {
      addMesh(root, getBox(0.46, H, 0.46), matOf(palette.timberMat), 0, H * 0.5, 0, isPreview);
      for (let i = 0; i < 6; i++) {
        const y = 0.22 + i * 0.42;
        const w = i % 2 === 0 ? 0.54 : 0.48;
        addMesh(root, getBox(w, 0.34, w), matOf(i % 2 === 0 ? palette.stoneMat : palette.plankAltMat), 0, y, 0, isPreview);
      }
      addMesh(root, getBox(0.52, 0.12, 0.52), matOf(palette.ironMat), 0, H - 0.08, 0, isPreview);
    } else if (pieceId === 'wall_stone') {
      addWallCornerPosts(root, matOf(palette.plankAltMat), matOf(palette.plankAltMat), 0.162, H, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, 0.31), matOf(palette.plankAltMat), 0, 0.11, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, 0.31), matOf(palette.plankAltMat), 0, H - 0.11, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, H - 0.44, 0.25), matOf(palette.stoneMat), 0, H * 0.5, 0, isPreview);
      for (let row = 0; row < 4; row++) {
        const y = 0.46 + row * 0.54;
        const shift = (row % 2) * 0.34 - 0.17;
        for (let col = -1; col <= 1; col++) {
          const bx = col * 0.88 + shift;
          if (Math.abs(bx) > HALF - 0.52) continue;
          addMesh(
            root,
            getBox(0.76, 0.42, 0.3),
            matOf((row + col) % 2 === 0 ? palette.stoneMat : palette.plankAltMat),
            bx,
            y,
            0,
            isPreview,
          );
        }
      }
    } else if (pieceId === 'wall_plaster') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.18, WT - 0.01), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      addMesh(root, getBox(CELL - 0.28, 0.15, WT - 0.03), matOf(palette.timberMat), 0, 1.05, 0, isPreview);
      addMesh(root, getBox(0.16, H - 0.38, WT - 0.03), matOf(palette.timberMat), 0, H * 0.5, 0, isPreview);
      addMesh(root, getBox(CELL - 0.28, H - 0.38, WT * 0.64), matOf(palette.plasterMat), 0, H * 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(0.13, 1.44, WT - 0.05), matOf(palette.timberMat), -0.72, 1.75, 0, isPreview, 0, 0, 0.62);
      addMesh(root, getBox(0.13, 1.44, WT - 0.05), matOf(palette.timberMat), 0.72, 1.75, 0, isPreview, 0, 0, -0.62);
      addMesh(root, getBox(0.12, 0.86, WT - 0.05), matOf(palette.timberMat), -0.72, 0.56, 0, isPreview);
      addMesh(root, getBox(0.12, 0.86, WT - 0.05), matOf(palette.timberMat), 0.72, 0.56, 0, isPreview);
    } else if (pieceId === 'half_wall') {
      const HH = 1.3;
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5 + 0.01, HH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.stoneMat), 0, 0.1, 0, isPreview);
      addMesh(root, getBox(CELL - 0.26, HH - 0.38, WT * 0.78), matOf(palette.stoneMat), 0, 0.66, 0, isPreview);
      addMesh(root, getBox(CELL - 0.34, HH - 0.46, WT * 0.84), matOf(palette.plasterMat), 0, 0.68, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(CELL - 0.24, 0.18, WT + 0.06), matOf(palette.plankAltMat), 0, HH - 0.09, 0, isPreview);
    } else if (pieceId === 'window_wall') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.18, WT - 0.01), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.72, H - 0.38, WT * 0.64), matOf(palette.plankMat), side * 1.0, H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.15, 1.3, WT - 0.02), matOf(palette.timberMat), side * 0.62, 1.45, 0, isPreview);
      }
      addMesh(root, getBox(1.14, 0.7, WT * 0.64), matOf(palette.plankAltMat), 0, 0.54, 0, isPreview);
      addMesh(root, getBox(1.36, 0.14, WT + 0.05), matOf(palette.timberMat), 0, 0.9, 0, isPreview);
      addMesh(root, getBox(1.36, 0.14, WT + 0.03), matOf(palette.timberMat), 0, 2.02, 0, isPreview);
      addMesh(root, getBox(1.14, 0.34, WT * 0.64), matOf(palette.plasterMat), 0, 2.24, 0, isPreview, 0, 0, 0, 'plasterMat');
    } else if (pieceId === 'window_wall_wide') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.18, WT - 0.01), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.46, H - 0.38, WT * 0.64), matOf(palette.plasterMat), side * 1.15, H * 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
        addMesh(root, getBox(0.14, 1.38, WT - 0.02), matOf(palette.timberMat), side * 0.91, 1.48, 0, isPreview);
      }
      addMesh(root, getBox(1.74, 0.66, WT * 0.64), matOf(palette.plasterMat), 0, 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(1.94, 0.14, WT + 0.05), matOf(palette.timberMat), 0, 0.85, 0, isPreview);
      addMesh(root, getBox(1.94, 0.16, WT + 0.03), matOf(palette.timberMat), 0, 2.12, 0, isPreview);
      addMesh(root, getBox(1.74, 0.3, WT * 0.64), matOf(palette.plankAltMat), 0, 2.32, 0, isPreview);
    } else if (pieceId === 'doorframe_double') {
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.162, H, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.48, H - 0.22, 0.31), matOf(palette.stoneMat), side * 1.16, H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.18, 2.2, 0.33), matOf(palette.plankAltMat), side * 0.99, 1.11, 0, isPreview);
        addMesh(root, getBox(0.52, 0.2, 0.35), matOf(palette.stoneMat), side * 1.15, 0.1, 0, isPreview);
      }
      addMesh(root, getBox(2.22, 0.24, 0.35), matOf(palette.timberMat), 0, 2.22, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, 0.31), matOf(palette.stoneMat), 0, H - 0.11, 0, isPreview);
      addMesh(root, getBox(1.88, 0.26, 0.23), matOf(palette.plasterMat), 0, 2.42, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(0.32, 0.34, 0.37), matOf(palette.plankAltMat), 0, 2.36, 0, isPreview);
      addMesh(root, getBox(0.08, 0.14, 0.36), matOf(palette.ironMat), -0.92, 0.45, 0, isPreview);
      addMesh(root, getBox(0.08, 0.14, 0.36), matOf(palette.ironMat), 0.92, 0.45, 0, isPreview);
    } else if (pieceId === 'wall_gable') {
      const gableGeo = buildGablePanelGeo();
      addMesh(root, gableGeo, matOf(palette.plasterMat), 0, 0, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(CELL, 0.14, WT), matOf(palette.timberMat), 0, 0.07, 0, isPreview);
      addMesh(root, getBox(0.16, BUILDING_ROOF_HEIGHT - 0.12, WT - 0.02), matOf(palette.timberMat), 0, BUILDING_ROOF_HEIGHT * 0.5, 0, isPreview);
      const rLen = Math.hypot(HALF, BUILDING_ROOF_HEIGHT);
      const rAng = Math.atan2(BUILDING_ROOF_HEIGHT, HALF);
      addMesh(root, getBox(rLen + 0.08, 0.14, WT), matOf(palette.timberMat), -HALF * 0.5, BUILDING_ROOF_HEIGHT * 0.5, 0, isPreview, 0, 0, rAng);
      addMesh(root, getBox(rLen + 0.08, 0.14, WT), matOf(palette.timberMat), HALF * 0.5, BUILDING_ROOF_HEIGHT * 0.5, 0, isPreview, 0, 0, -rAng);
    } else if (pieceId === 'door_ornate') {
      const hinge = new THREE.Group();
      hinge.name = 'DoorHinge';
      hinge.position.set(-0.61, 0, 0);
      root.add(hinge);
      const leafW = 1.22;
      const leafH = 2.02;
      const leafD = 0.12;
      const cx = leafW * 0.5;
      addMesh(hinge, getBox(leafW, leafH, leafD), matOf(palette.timberMat), cx, leafH * 0.5, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.18, leafH - 0.22, leafD + 0.02), matOf(palette.plankMat), cx, leafH * 0.5, 0, isPreview);
      // Warm glazed spy-window + iron grille
      addMesh(hinge, getBox(0.32, 0.36, leafD + 0.03), matOf(palette.glassMat), cx, 1.52, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(hinge, getBox(0.05, 0.38, leafD + 0.05), matOf(palette.ironMat), cx, 1.52, 0, isPreview);
      addMesh(hinge, getBox(0.34, 0.05, leafD + 0.05), matOf(palette.ironMat), cx, 1.52, 0, isPreview);
      // 3 forged iron straps + bronze studs & ring knocker
      for (const hy of [0.35, 1.0, 1.75]) {
        addMesh(hinge, getBox(0.98, 0.09, leafD + 0.055), matOf(palette.ironMat), 0.51, hy, 0, isPreview);
      }
      addMesh(hinge, getCyl(0.08, 0.08, leafD + 0.09, 10), matOf(palette.bronzeMat), leafW - 0.22, 0.98, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'door_double') {
      const leafW = 0.89;
      const leafH = 2.12;
      const leafD = 0.12;
      const hingeL = new THREE.Group();
      hingeL.name = 'DoorHingeLeft';
      hingeL.position.set(-0.9, 0, 0);
      root.add(hingeL);
      addMesh(hingeL, getBox(leafW, leafH, leafD), matOf(palette.timberMat), leafW * 0.5, leafH * 0.5, 0, isPreview);
      addMesh(hingeL, getBox(leafW - 0.16, 0.78, leafD + 0.025), matOf(palette.plankMat), leafW * 0.5, 0.55, 0, isPreview);
      addMesh(hingeL, getBox(leafW - 0.16, 0.82, leafD + 0.025), matOf(palette.plankAltMat), leafW * 0.5, 1.54, 0, isPreview);
      addMesh(hingeL, getBox(0.68, 0.09, leafD + 0.05), matOf(palette.ironMat), 0.36, 0.42, 0, isPreview);
      addMesh(hingeL, getBox(0.68, 0.09, leafD + 0.05), matOf(palette.ironMat), 0.36, 1.72, 0, isPreview);
      addMesh(hingeL, getBox(0.09, 0.22, leafD + 0.08), matOf(palette.bronzeMat), leafW - 0.14, 1.02, 0, isPreview);

      const hingeR = new THREE.Group();
      hingeR.name = 'DoorHingeRight';
      hingeR.position.set(0.9, 0, 0);
      root.add(hingeR);
      addMesh(hingeR, getBox(leafW, leafH, leafD), matOf(palette.timberMat), -leafW * 0.5, leafH * 0.5, 0, isPreview);
      addMesh(hingeR, getBox(leafW - 0.16, 0.78, leafD + 0.025), matOf(palette.plankMat), -leafW * 0.5, 0.55, 0, isPreview);
      addMesh(hingeR, getBox(leafW - 0.16, 0.82, leafD + 0.025), matOf(palette.plankAltMat), -leafW * 0.5, 1.54, 0, isPreview);
      addMesh(hingeR, getBox(0.68, 0.09, leafD + 0.05), matOf(palette.ironMat), -0.36, 0.42, 0, isPreview);
      addMesh(hingeR, getBox(0.68, 0.09, leafD + 0.05), matOf(palette.ironMat), -0.36, 1.72, 0, isPreview);
      addMesh(hingeR, getBox(0.09, 0.22, leafD + 0.08), matOf(palette.bronzeMat), -leafW + 0.14, 1.02, 0, isPreview);
    } else if (pieceId === 'window_small') {
      // Sits inside window_wall opening [0..1.08]
      addMesh(root, getBox(1.1, 0.1, 0.22), matOf(palette.timberMat), 0, 0.05, 0, isPreview);
      addMesh(root, getBox(1.08, 0.1, 0.18), matOf(palette.timberMat), 0, 1.03, 0, isPreview);
      addMesh(root, getBox(0.1, 1.08, 0.18), matOf(palette.timberMat), -0.49, 0.54, 0, isPreview);
      addMesh(root, getBox(0.1, 1.08, 0.18), matOf(palette.timberMat), 0.49, 0.54, 0, isPreview);
      addMesh(root, getBox(0.88, 0.88, 0.06), matOf(palette.glassMat), 0, 0.54, 0, isPreview, 0, 0, 0, 'glassMat');
      // Cross mullions
      addMesh(root, getBox(0.06, 0.88, 0.1), matOf(palette.timberMat), 0, 0.54, 0, isPreview);
      addMesh(root, getBox(0.88, 0.06, 0.1), matOf(palette.timberMat), 0, 0.54, 0, isPreview);
    } else if (pieceId === 'window_large') {
      // Wide double casement [0..1.22] + projecting sill & shutters
      addMesh(root, getBox(1.72, 0.11, 0.24), matOf(palette.timberMat), 0, 0.055, 0, isPreview);
      addMesh(root, getBox(1.68, 0.11, 0.18), matOf(palette.timberMat), 0, 1.165, 0, isPreview);
      addMesh(root, getBox(0.11, 1.22, 0.18), matOf(palette.timberMat), -0.785, 0.61, 0, isPreview);
      addMesh(root, getBox(0.11, 1.22, 0.18), matOf(palette.timberMat), 0.785, 0.61, 0, isPreview);
      addMesh(root, getBox(0.11, 1.04, 0.18), matOf(palette.timberMat), 0, 0.61, 0, isPreview);
      addMesh(root, getBox(1.48, 1.02, 0.06), matOf(palette.glassMat), 0, 0.61, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getBox(1.48, 0.05, 0.1), matOf(palette.timberMat), 0, 0.61, 0, isPreview);
      addMesh(root, getBox(0.05, 1.02, 0.1), matOf(palette.timberMat), -0.39, 0.61, 0, isPreview);
      addMesh(root, getBox(0.05, 1.02, 0.1), matOf(palette.timberMat), 0.39, 0.61, 0, isPreview);
      // Flanking exterior timber shutters
      addMesh(root, getBox(0.3, 1.04, 0.06), matOf(palette.plankAltMat), -0.96, 0.61, -0.11, isPreview, 0, 0.18, 0);
      addMesh(root, getBox(0.3, 1.04, 0.06), matOf(palette.plankAltMat), 0.96, 0.61, -0.11, isPreview, 0, -0.18, 0);
    } else if (pieceId === 'window_arched') {
      const frameGeo = buildArchedWindowFrameGeo();
      addMesh(root, frameGeo, matOf(palette.stoneMat), 0, 0.06, 0, isPreview);
      addMesh(root, getBox(1.12, 0.12, 0.24), matOf(palette.plankAltMat), 0, 0.06, 0, isPreview);
      addMesh(root, getBox(0.7, 0.64, 0.06), matOf(palette.glassMat), 0, 0.44, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getCyl(0.35, 0.35, 0.06, 14), matOf(palette.glassMat), 0, 0.72, 0, isPreview, Math.PI * 0.5, 0, 0, 'glassMat');
      addMesh(root, getBox(0.05, 0.96, 0.1), matOf(palette.ironMat), 0, 0.58, 0, isPreview);
      addMesh(root, getBox(0.7, 0.05, 0.1), matOf(palette.ironMat), 0, 0.66, 0, isPreview);
    } else if (pieceId === 'roof_steep') {
      const SR_H = 2.15;
      const trussGeo = buildSteepRoofTrussGeo();
      addMesh(root, trussGeo, matOf(palette.timberMat), -HALF + 0.12, 0, 0, isPreview);
      addMesh(root, trussGeo, matOf(palette.timberMat), 0, 0, 0, isPreview);
      addMesh(root, trussGeo, matOf(palette.timberMat), HALF - 0.12, 0, 0, isPreview);
      const slopeLen = Math.hypot(CELL + 0.18, SR_H);
      const slopeAngle = Math.atan2(SR_H, CELL + 0.18);
      addMesh(root, getBox(CELL + 0.16, 0.12, slopeLen), matOf(palette.plankAltMat), 0, SR_H * 0.5 + 0.04, -0.04, isPreview, slopeAngle, 0, 0);
      const courses = 7;
      for (let i = 0; i < courses; i++) {
        const t = (i + 0.5) / courses;
        const cz = HALF + 0.08 - t * (CELL + 0.12);
        const cy = t * SR_H + 0.12;
        addMesh(root, getBox(CELL + 0.22, 0.08, (CELL + 0.22) / courses + 0.14), matOf(palette.slateMat), 0, cy, cz, isPreview, slopeAngle + 0.04, 0, 0, 'slateMat');
      }
      addMesh(root, getBox(CELL + 0.24, 0.15, 0.22), matOf(palette.ironMat), 0, SR_H + 0.12, -HALF + 0.02, isPreview);
    } else if (pieceId === 'roof_gable') {
      const slopeLen = Math.hypot(HALF + 0.18, BUILDING_ROOF_HEIGHT);
      const slopeAngle = Math.atan2(BUILDING_ROOF_HEIGHT, HALF + 0.18);
      // Symmetrical slopes dipping from center ridge (x=0, y=R_H) toward -X and +X eaves
      for (const side of [-1, 1]) {
        addMesh(root, getBox(slopeLen, 0.12, CELL + 0.18), matOf(palette.plankAltMat), side * (HALF * 0.5 + 0.04), BUILDING_ROOF_HEIGHT * 0.5 + 0.04, 0, isPreview, 0, 0, -side * slopeAngle);
        const courses = 4;
        for (let i = 0; i < courses; i++) {
          const t = (i + 0.5) / courses;
          const cx = side * (HALF + 0.1 - t * (HALF + 0.08));
          const cy = t * BUILDING_ROOF_HEIGHT + 0.12;
          addMesh(root, getBox((HALF + 0.2) / courses + 0.1, 0.08, CELL + 0.22), matOf(palette.shingleMat), cx, cy, 0, isPreview, 0, 0, -side * (slopeAngle + 0.04));
        }
      }
      // Ridge beam & front/back collar rafters
      addMesh(root, getBox(0.22, 0.22, CELL + 0.24), matOf(palette.timberMat), 0, BUILDING_ROOF_HEIGHT + 0.12, 0, isPreview);
      addMesh(root, getBox(CELL - 0.12, 0.14, 0.16), matOf(palette.timberMat), 0, 0.14, -HALF + 0.1, isPreview);
      addMesh(root, getBox(CELL - 0.12, 0.14, 0.16), matOf(palette.timberMat), 0, 0.14, HALF - 0.1, isPreview);
    } else if (pieceId === 'roof_corner') {
      const hipSlopeGeo = buildHipCornerRoofSlopeGeo();
      addMesh(root, hipSlopeGeo, matOf(palette.shingleMat), 0, 0, 0, isPreview);
      // Interior rafter ties along outer bottom edges
      addMesh(root, getBox(CELL, 0.14, 0.14), matOf(palette.timberMat), 0, 0.07, HALF - 0.08, isPreview);
      addMesh(root, getBox(0.14, 0.14, CELL), matOf(palette.timberMat), HALF - 0.08, 0.07, 0, isPreview);
      // Diagonal hip ridge cap beam from (+HALF+0.12, 0.12, +HALF+0.12) to (-HALF, R_H+0.12, -HALF)
      const hSpan = Math.hypot(CELL + 0.12, CELL + 0.12);
      const hipLen = Math.hypot(hSpan, BUILDING_ROOF_HEIGHT);
      const hipPitch = Math.atan2(BUILDING_ROOF_HEIGHT, hSpan);
      const hipCap = addMesh(
        root,
        getBox(0.18, 0.16, hipLen),
        matOf(palette.ironMat),
        0.06,
        BUILDING_ROOF_HEIGHT * 0.5 + 0.12,
        0.06,
        isPreview,
      );
      hipCap.rotation.order = 'YXZ';
      hipCap.rotation.set(hipPitch, Math.PI * 0.25, 0);
    } else if (pieceId === 'roof_ridge') {
      addMesh(root, getBox(CELL + 0.14, 0.22, 0.36), matOf(palette.stoneMat), 0, 0.11, 0, isPreview);
      addMesh(root, getBox(CELL + 0.18, 0.1, 0.22), matOf(palette.ironMat), 0, 0.24, 0, isPreview);
      for (const fx of [-HALF + 0.24, 0, HALF - 0.24]) {
        addMesh(root, getCyl(0.05, 0.11, 0.26, 8), matOf(palette.bronzeMat), fx, 0.34, 0, isPreview);
      }
    } else if (pieceId === 'roof_eave') {
      addMesh(root, getBox(CELL + 0.14, 0.14, 0.32), matOf(palette.timberMat), 0, 0.02, 0.1, isPreview);
      addMesh(root, getBox(CELL + 0.18, 0.08, 0.42), matOf(palette.plankAltMat), 0, 0.12, 0.14, isPreview);
      for (let i = -2; i <= 2; i++) {
        addMesh(root, getBox(0.12, 0.26, 0.28), matOf(palette.timberMat), i * 0.65, -0.1, 0.04, isPreview);
      }
    } else if (pieceId === 'floor_stone') {
      addMesh(root, getBox(CELL - 0.012, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, -HALF + 0.096, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, HALF - 0.096, isPreview);
      addMesh(root, getBox(0.18, 0.1, CELL - 0.38), matOf(palette.timberMat), -HALF + 0.096, 0.05, 0, isPreview);
      addMesh(root, getBox(0.18, 0.1, CELL - 0.38), matOf(palette.timberMat), HALF - 0.096, 0.05, 0, isPreview);
      const tileW = (CELL - 0.02) / 4;
      for (let ix = 0; ix < 4; ix++) {
        for (let iz = 0; iz < 4; iz++) {
          const tx = -HALF + 0.01 + tileW * (ix + 0.5);
          const tz = -HALF + 0.01 + tileW * (iz + 0.5);
          addMesh(root, getBox(tileW - 0.04, 0.1, tileW - 0.04), matOf((ix + iz) % 2 === 0 ? palette.stoneMat : palette.plankAltMat), tx, FL_H - 0.05, tz, isPreview);
        }
      }
    } else if (pieceId === 'stair_stone') {
      // 4 carved stone steps ascending 0 -> 0.65m from +Z (+0.75) to -Z (-0.75)
      addMesh(root, getBox(CELL - 0.08, 0.42, 1.46), matOf(palette.stoneMat), 0, -0.19, 0, isPreview);
      const steps = 4;
      const stepD = 1.5 / steps;
      for (let i = 0; i < steps; i++) {
        const sh = ((i + 1) / steps) * F_H;
        const sz = 0.75 - (i + 0.5) * stepD;
        addMesh(root, getBox(CELL - 0.36, sh + 0.06, stepD + 0.04), matOf(i % 2 === 0 ? palette.stoneMat : palette.plankAltMat), 0, sh * 0.5 - 0.02, sz, isPreview);
      }
      // Low stepped side cheek walls
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.22, 0.46, 1.5), matOf(palette.plankAltMat), side * (HALF - 0.11), 0.23, 0, isPreview);
        addMesh(root, getBox(0.24, 0.28, 0.9), matOf(palette.stoneMat), side * (HALF - 0.11), 0.52, -0.3, isPreview);
      }
    } else if (pieceId === 'balcony') {
      const d = 1.5;
      addMesh(root, getBox(CELL, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, -d * 0.5 + 0.09, isPreview);
      addMesh(root, getBox(CELL, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, d * 0.5 - 0.09, isPreview);
      const plankW = CELL / 6;
      for (let i = 0; i < 6; i++) {
        const px = -HALF + plankW * (i + 0.5);
        addMesh(root, getBox(plankW - 0.03, 0.11, d), matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat), px, FL_H - 0.055, 0, isPreview);
      }
      // 4 cantilevered corbel struts under the balcony
      for (const cx of [-HALF + 0.2, -0.5, 0.5, HALF - 0.2]) {
        addMesh(root, getBox(0.14, 0.14, d - 0.08), matOf(palette.timberMat), cx, 0.04, 0, isPreview);
        addMesh(root, getBox(0.12, 0.65, 0.14), matOf(palette.timberMat), cx, -0.22, 0.24, isPreview, 0.85, 0, 0);
      }
    } else if (pieceId === 'railing') {
      addMesh(root, getBox(0.16, 0.96, 0.18), matOf(palette.timberMat), -HALF + 0.08, 0.48, 0, isPreview);
      addMesh(root, getBox(0.16, 0.96, 0.18), matOf(palette.timberMat), HALF - 0.08, 0.48, 0, isPreview);
      addMesh(root, getBox(0.2, 0.08, 0.22), matOf(palette.plankAltMat), -HALF + 0.08, 0.98, 0, isPreview);
      addMesh(root, getBox(0.2, 0.08, 0.22), matOf(palette.plankAltMat), HALF - 0.08, 0.98, 0, isPreview);
      addMesh(root, getBox(CELL - 0.14, 0.1, 0.16), matOf(palette.timberMat), 0, 0.9, 0, isPreview);
      addMesh(root, getBox(CELL - 0.14, 0.1, 0.14), matOf(palette.timberMat), 0, 0.1, 0, isPreview);
      for (let i = -3; i <= 3; i++) {
        addMesh(root, getCyl(0.045, 0.055, 0.72, 8), matOf(i === 0 ? palette.ironMat : palette.plankAltMat), i * 0.36, 0.5, 0, isPreview);
      }
    } else if (pieceId === 'arch') {
      const archWallGeo = buildStoneArchWallGeo();
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.165, H, isPreview);
      addMesh(root, archWallGeo, matOf(palette.stoneMat), 0, 0, 0, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.48, 0.22, 0.36), matOf(palette.plankAltMat), side * 1.18, 0.11, 0, isPreview);
        addMesh(root, getBox(0.48, 0.14, 0.36), matOf(palette.plankAltMat), side * 1.18, 1.12, 0, isPreview);
      }
      addMesh(root, getBox(CELL - 0.24, 0.18, 0.34), matOf(palette.plankAltMat), 0, H - 0.09, 0, isPreview);
      for (let k = -3; k <= 3; k++) {
        const ang = (k / 4) * (Math.PI * 0.45);
        const r = 1.12;
        const vx = Math.sin(ang) * r;
        const vy = 1.12 + Math.cos(ang) * r;
        addMesh(root, getBox(k === 0 ? 0.26 : 0.18, k === 0 ? 0.34 : 0.24, 0.35), matOf(palette.plankAltMat), vx, vy, 0, isPreview, 0, 0, -ang);
      }
    } else if (pieceId === 'cornice') {
      addMesh(root, getBox(CELL + 0.06, 0.12, 0.22), matOf(palette.stoneMat), 0, 0.06, 0, isPreview);
      addMesh(root, getBox(CELL + 0.1, 0.14, 0.3), matOf(palette.plankAltMat), 0, 0.2, 0, isPreview);
      for (let i = -4; i <= 4; i++) {
        addMesh(root, getBox(0.16, 0.08, 0.28), matOf(palette.timberMat), i * 0.32, 0.04, 0, isPreview);
      }
    } else if (pieceId === 'column_ornate') {
      addMesh(root, getBox(0.52, 0.22, 0.52), matOf(palette.stoneMat), 0, 0.11, 0, isPreview);
      addMesh(root, getCyl(0.21, 0.24, 0.14, 12), matOf(palette.plankAltMat), 0, 0.29, 0, isPreview);
      addMesh(root, getCyl(0.16, 0.18, H - 0.64, 12), matOf(palette.plasterMat), 0, 0.36 + (H - 0.64) * 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getCyl(0.19, 0.19, 0.07, 12), matOf(palette.bronzeMat), 0, 0.44, 0, isPreview);
      addMesh(root, getCyl(0.19, 0.19, 0.07, 12), matOf(palette.bronzeMat), 0, H - 0.34, 0, isPreview);
      addMesh(root, getCyl(0.26, 0.17, 0.18, 10), matOf(palette.plankAltMat), 0, H - 0.2, 0, isPreview);
      addMesh(root, getBox(0.5, 0.12, 0.5), matOf(palette.stoneMat), 0, H - 0.06, 0, isPreview);
    } else if (pieceId === 'chimney') {
      // Tapered stone chimney stack (3.40m tall) with corbeled crown & slate rain hood
      addMesh(root, getBox(0.84, 0.72, 0.84), matOf(palette.stoneMat), 0, 0.36, 0, isPreview);
      addMesh(root, getBox(0.76, 1.35, 0.76), matOf(palette.stoneMat), 0, 1.38, 0, isPreview);
      addMesh(root, getBox(0.64, 0.95, 0.64), matOf(palette.plankAltMat), 0, 2.5, 0, isPreview);
      addMesh(root, getBox(0.8, 0.18, 0.8), matOf(palette.stoneMat), 0, 2.98, 0, isPreview);
      for (const sx of [-0.24, 0.24]) {
        for (const sz of [-0.24, 0.24]) {
          addMesh(root, getBox(0.12, 0.26, 0.12), matOf(palette.stoneMat), sx, 3.18, sz, isPreview);
        }
      }
      addMesh(root, getBox(0.84, 0.1, 0.84), matOf(palette.slateMat), 0, 3.34, 0, isPreview, 0, 0, 0, 'slateMat');
    } else if (pieceId === 'facade_ornament') {
      // Bracketed flower box + bronze heraldic shield plaque
      addMesh(root, getBox(1.16, 0.18, 0.26), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(0.14, 0.22, 0.24), matOf(palette.timberMat), -0.4, -0.08, 0.02, isPreview);
      addMesh(root, getBox(0.14, 0.22, 0.24), matOf(palette.timberMat), 0.4, -0.08, 0.02, isPreview);
      // Foliage & bloom accents inside trough
      addMesh(root, getBox(1.0, 0.14, 0.18), matOf(palette.clothMat), 0, 0.22, 0, isPreview);
      // Bronze crest shield mounted above
      addMesh(root, getCyl(0.2, 0.14, 0.08, 6), matOf(palette.bronzeMat), 0, 0.44, -0.06, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'foundation_octagonal') {
      // Proportional octagon foundation (~3.881m outer apothem / ~4.201m outer radius)
      // so standard 3.0m walls snap edge-to-edge on all 8 faces without overhang or gaps.
      const octR = BUILDING_OCTAGON_OUTER_RADIUS;
      const skirtDepth = 1.25;
      addMesh(
        root,
        getCyl(octR * 0.96, octR * 0.99, F_H + skirtDepth - 0.14, 8),
        matOf(palette.stoneMat),
        0,
        (F_H - 0.14 - skirtDepth) * 0.5,
        0,
        isPreview,
        0,
        Math.PI / 8,
        0,
        'stoneMat',
      );
      addMesh(
        root,
        getCyl(octR - 0.01, octR - 0.01, 0.14, 8),
        matOf(palette.plankAltMat),
        0,
        F_H - 0.09,
        0,
        isPreview,
        0,
        Math.PI / 8,
        0,
      );
      addMesh(
        root,
        getCyl(octR * 0.87, octR * 0.87, 0.05, 8),
        matOf(palette.slateMat),
        0,
        F_H - 0.025,
        0,
        isPreview,
        0,
        Math.PI / 8,
        0,
        'slateMat',
      );
      // 8 radial stone rib inlays + central bronze compass medallion
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 4;
        addMesh(root, getBox(0.24, 0.03, BUILDING_OCTAGON_WALL_APOTHEM * 1.88), matOf(palette.plankMat), 0, F_H - 0.004, 0, isPreview, 0, a, 0);
      }
      addMesh(root, getCyl(0.76, 0.82, 0.04, 8), matOf(palette.bronzeMat), 0, F_H + 0.008, 0, isPreview, 0, Math.PI / 8, 0);
    } else if (pieceId === 'foundation_bastion') {
      const EF_H = BUILDING_ELEVATED_FOUNDATION_HEIGHT;
      const skirtDepth = 1.15;
      addMesh(root, getBox(CELL - 0.1, EF_H + skirtDepth - 0.12, CELL - 0.1), matOf(palette.stoneMat), 0, (EF_H - 0.12 - skirtDepth) * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.012, 0.52, CELL - 0.012), matOf(palette.stoneMat), 0, 0.16, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.012, 0.14, CELL - 0.012), matOf(palette.plankAltMat), 0, EF_H - 0.09, 0, isPreview);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addMesh(root, getBox(0.38, EF_H + 0.04, 0.38), matOf(palette.plankAltMat), sx * (HALF - 0.205), EF_H * 0.5, sz * (HALF - 0.205), isPreview);
        }
      }
      addMesh(root, getBox(CELL - 0.44, 0.05, CELL - 0.44), matOf(palette.slateMat), 0, EF_H - 0.025, 0, isPreview);
    } else if (pieceId === 'foundation_plaza') {
      const PL_H = BUILDING_PLAZA_HEIGHT;
      const skirtDepth = 0.9;
      addMesh(root, getBox(CELL - 0.06, PL_H + skirtDepth - 0.07, CELL - 0.06), matOf(palette.stoneMat), 0, (PL_H - 0.07 - skirtDepth) * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (let gx = -1; gx <= 1; gx++) {
        for (let gz = -1; gz <= 1; gz++) {
          const isEven = (gx + gz) % 2 === 0;
          addMesh(root, getBox(0.92, 0.07, 0.92), matOf(isEven ? palette.plankAltMat : palette.stoneMat), gx * 0.96, PL_H - 0.035, gz * 0.96, isPreview);
        }
      }
      addMesh(root, getBox(CELL - 0.012, 0.08, 0.14), matOf(palette.slateMat), 0, PL_H - 0.05, -HALF + 0.076, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.08, 0.14), matOf(palette.slateMat), 0, PL_H - 0.05, HALF - 0.076, isPreview);
    } else if (pieceId === 'wall_battlement') {
      const BH = BUILDING_BATTLEMENT_HEIGHT;
      const merlonH = BH - H;
      // Rotational corner-joint masonry piers close straight, 45° octagonal, and 90° joins without gaps
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.21, H + 0.02, isPreview);
      // Battered stone plinth footing
      addMesh(root, getBox(CELL - 0.14, 0.44, WT + 0.18), matOf(palette.stoneMat), 0, 0.22, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.16, 0.1, WT + 0.14), matOf(palette.plankAltMat), 0, 0.48, 0, isPreview);
      // Robust curtain body & mid horizontal string course
      addMesh(root, getBox(CELL - 0.18, H - 0.66, WT + 0.1), matOf(palette.stoneMat), 0, 0.52 + (H - 0.66) * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.16, 0.1, WT + 0.14), matOf(palette.plankAltMat), 0, 1.56, 0, isPreview);
      // Projecting corbels supporting the outer battlement cornice (local -Z faces outward)
      for (const cx of [-1.05, -0.35, 0.35, 1.05]) {
        addMesh(root, getBox(0.18, 0.22, 0.16), matOf(palette.plankAltMat), cx, H - 0.26, -(WT * 0.5 + 0.08), isPreview);
      }
      // Upper parapet cornice slab (roofless top)
      addMesh(root, getBox(CELL - 0.12, 0.18, WT + 0.2), matOf(palette.plankAltMat), 0, H - 0.09, -0.02, isPreview);
      // Integrated merlons with beveled/stepped stone caps + continuous cylindrical vertex merlons
      for (const mx of [-0.56, 0.56]) {
        addMesh(root, getBox(0.58, merlonH - 0.08, WT + 0.08), matOf(palette.stoneMat), mx, H + (merlonH - 0.08) * 0.5, -0.02, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.64, 0.09, WT + 0.15), matOf(palette.plankAltMat), mx, BH - 0.045, -0.02, isPreview);
      }
      for (const [side, hOff] of [[-1, -0.008], [1, 0]] as const) {
        const px = side * HALF;
        const bodyH = merlonH - 0.08 + hOff;
        addMesh(root, getCyl(0.215 + side * 0.003, 0.215 + side * 0.003, bodyH, 12), matOf(palette.stoneMat), px, H + bodyH * 0.5, 0, isPreview);
        addMesh(root, getCyl(0.245 + side * 0.003, 0.23 + side * 0.003, 0.09, 12), matOf(palette.plankAltMat), px, BH - 0.045 + hOff, 0, isPreview);
      }
      // Deep central medieval crosslet arrow slit (distinct from gate/window openings)
      addMesh(root, getBox(0.13, 0.78, 0.1), matOf(palette.slateMat), 0, 1.82, -(WT * 0.5 + 0.04), isPreview);
      addMesh(root, getBox(0.38, 0.1, 0.1), matOf(palette.slateMat), 0, 1.94, -(WT * 0.5 + 0.04), isPreview);
      // Inner defensive timber/stone curb ledge
      addMesh(root, getBox(CELL - 0.24, 0.16, 0.22), matOf(palette.timberMat), 0, 0.14, WT * 0.5 + 0.12, isPreview);
    } else if (pieceId === 'gate_portcullis') {
      // Overhead stone/timber winch header stays on root; wrought-iron spiked grille lives in DoorLift
      addMesh(root, getBox(2.14, 0.22, 0.26), matOf(palette.timberMat), 0, 2.26, 0, isPreview);
      addMesh(root, getBox(2.2, 0.12, 0.3), matOf(palette.ironMat), 0, 2.38, 0, isPreview);
      const lift = new THREE.Group();
      lift.name = 'DoorLift';
      root.add(lift);
      for (const bx of [-0.82, -0.41, 0, 0.41, 0.82]) {
        addMesh(lift, getBox(0.08, 2.02, 0.08), matOf(palette.ironMat), bx, 1.15, 0, isPreview, 0, 0, 0, 'ironMat');
        addMesh(lift, getCone(0.055, 0.2, 6), matOf(palette.ironMat), bx, 0.08, 0, isPreview, Math.PI, 0, 0, 'ironMat');
      }
      for (const hy of [0.32, 0.92, 1.52, 2.04]) {
        addMesh(lift, getBox(1.88, 0.09, 0.11), matOf(palette.ironMat), 0, hy, 0, isPreview, 0, 0, 0, 'ironMat');
        for (const bx of [-0.82, -0.41, 0, 0.41, 0.82]) {
          addMesh(lift, getBox(0.12, 0.12, 0.14), matOf(palette.bronzeMat), bx, hy, 0, isPreview);
        }
      }
    } else if (pieceId === 'window_lancet') {
      addMesh(root, getBox(0.66, 0.12, 0.22), matOf(palette.stoneMat), 0, 0.06, 0, isPreview);
      addMesh(root, getBox(0.11, 1.04, 0.2), matOf(palette.stoneMat), -0.27, 0.62, 0, isPreview);
      addMesh(root, getBox(0.11, 1.04, 0.2), matOf(palette.stoneMat), 0.27, 0.62, 0, isPreview);
      addMesh(root, getBox(0.32, 0.11, 0.22), matOf(palette.stoneMat), -0.12, 1.16, 0, isPreview, 0, 0, 0.58);
      addMesh(root, getBox(0.32, 0.11, 0.22), matOf(palette.stoneMat), 0.12, 1.16, 0, isPreview, 0, 0, -0.58);
      addMesh(root, getBox(0.42, 0.98, 0.05), matOf(palette.glassMat), 0, 0.62, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getBox(0.05, 1.02, 0.08), matOf(palette.ironMat), 0, 0.64, 0, isPreview);
      addMesh(root, getBox(0.42, 0.05, 0.08), matOf(palette.ironMat), 0, 0.68, 0, isPreview);
    } else if (pieceId === 'window_rose') {
      const cy = 0.72;
      addMesh(root, getCyl(0.7, 0.7, 0.18, 16), matOf(palette.stoneMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0);
      addMesh(root, getCyl(0.56, 0.56, 0.07, 16), matOf(palette.glassMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0, 'glassMat');
      addMesh(root, getCyl(0.24, 0.24, 0.09, 12), matOf(palette.crystalMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0, 'crystalMat');
      for (let i = 0; i < 4; i++) {
        addMesh(root, getBox(1.12, 0.055, 0.12), matOf(palette.stoneMat), 0, cy, 0, isPreview, 0, 0, (i * Math.PI) / 4);
      }
      addMesh(root, getCyl(0.14, 0.14, 0.16, 12), matOf(palette.bronzeMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'roof_conical') {
      const CR_H = BUILDING_CONICAL_ROOF_HEIGHT;
      addMesh(root, getCone(1.82, CR_H, 12), matOf(palette.slateMat), 0, CR_H * 0.5 + 0.04, 0, isPreview, 0, 0, 0, 'slateMat');
      addMesh(root, getCyl(1.84, 1.72, 0.14, 12), matOf(palette.timberMat), 0, 0.07, 0, isPreview);
      addMesh(root, getCyl(0.26, 0.34, 0.22, 12), matOf(palette.bronzeMat), 0, CR_H - 0.08, 0, isPreview);
    } else if (pieceId === 'roof_pyramid') {
      const PR_H = BUILDING_PYRAMID_ROOF_HEIGHT;
      addMesh(root, getCone(2.14, PR_H, 4), matOf(palette.shingleMat), 0, PR_H * 0.5 + 0.06, 0, isPreview, 0, Math.PI * 0.25, 0, 'shingleMat');
      addMesh(root, getBox(CELL + 0.14, 0.12, CELL + 0.14), matOf(palette.timberMat), 0, 0.06, 0, isPreview);
      addMesh(root, getCyl(0.18, 0.24, 0.24, 8), matOf(palette.bronzeMat), 0, PR_H, 0, isPreview);
    } else if (pieceId === 'roof_dormer') {
      addMesh(root, getBox(1.16, 0.72, 1.24), matOf(palette.plasterMat), 0, 0.36, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(1.24, 0.12, 1.32), matOf(palette.timberMat), 0, 0.72, 0, isPreview);
      addMesh(root, getBox(0.86, 0.1, 1.44), matOf(palette.shingleMat), -0.36, 0.96, 0, isPreview, 0, 0, 0.64, 'shingleMat');
      addMesh(root, getBox(0.86, 0.1, 1.44), matOf(palette.shingleMat), 0.36, 0.96, 0, isPreview, 0, 0, -0.64, 'shingleMat');
      addMesh(root, getBox(0.62, 0.52, 0.06), matOf(palette.glassMat), 0, 0.38, -0.62, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getBox(0.06, 0.54, 0.09), matOf(palette.timberMat), 0, 0.38, -0.63, isPreview);
    } else if (pieceId === 'roof_spire') {
      addMesh(root, getCyl(0.46, 0.56, 0.42, 8), matOf(palette.stoneMat), 0, 0.21, 0, isPreview);
      addMesh(root, getCone(0.48, 1.48, 8), matOf(palette.slateMat), 0, 1.12, 0, isPreview, 0, 0, 0, 'slateMat');
      addMesh(root, getCyl(0.04, 0.04, 0.62, 8), matOf(palette.ironMat), 0, 2.02, 0, isPreview);
      addMesh(root, getBox(0.38, 0.18, 0.03), matOf(palette.bronzeMat), 0.18, 2.2, 0, isPreview);
      addMesh(root, getCyl(0.1, 0.1, 0.14, 8), matOf(palette.bronzeMat), 0, 1.84, 0, isPreview);
    } else if (pieceId === 'floor_cobble') {
      addMesh(root, getBox(CELL - 0.012, FL_H - 0.05, CELL - 0.012), matOf(palette.slateMat), 0, (FL_H - 0.05) * 0.5, 0, isPreview);
      for (let ix = -2; ix <= 2; ix++) {
        for (let iz = -2; iz <= 2; iz++) {
          const jitter = ((ix * 7 + iz * 13) & 1) === 0;
          addMesh(root, getBox(0.5, 0.06, 0.5), matOf(jitter ? palette.stoneMat : palette.plankAltMat), ix * 0.56, FL_H - 0.03, iz * 0.56, isPreview);
        }
      }
      addMesh(root, getBox(CELL - 0.012, 0.08, 0.18), matOf(palette.stoneMat), 0, FL_H - 0.04, -HALF + 0.096, isPreview);
    } else if (pieceId === 'floor_marble') {
      addMesh(root, getBox(CELL - 0.012, FL_H - 0.04, CELL - 0.012), matOf(palette.stoneMat), 0, (FL_H - 0.04) * 0.5, 0, isPreview);
      for (let ix = -1; ix <= 1; ix++) {
        for (let iz = -1; iz <= 1; iz++) {
          const dark = (ix + iz) % 2 === 0;
          addMesh(root, getBox(0.94, 0.05, 0.94), matOf(dark ? palette.slateMat : palette.plasterMat), ix * 0.96, FL_H - 0.025, iz * 0.96, isPreview);
        }
      }
      addMesh(root, getCyl(0.28, 0.28, 0.024, 12), matOf(palette.bronzeMat), 0, FL_H + 0.008, 0, isPreview);
    } else if (pieceId === 'floor_grate') {
      for (const sx of [-HALF + 0.106, HALF - 0.106]) {
        addMesh(root, getBox(0.2, FL_H, CELL - 0.012), matOf(palette.ironMat), sx, FL_H * 0.5, 0, isPreview);
      }
      for (const sz of [-HALF + 0.106, HALF - 0.106]) {
        addMesh(root, getBox(CELL - 0.42, FL_H, 0.2), matOf(palette.ironMat), 0, FL_H * 0.5, sz, isPreview);
      }
      for (let i = -2; i <= 2; i++) {
        addMesh(root, getBox(0.08, 0.08, CELL - 0.42), matOf(palette.ironMat), i * 0.52, FL_H - 0.08, 0, isPreview);
        addMesh(root, getBox(CELL - 0.42, 0.08, 0.08), matOf(palette.ironMat), 0, FL_H - 0.04, i * 0.52, isPreview);
      }
    } else if (pieceId === 'floor_octagonal') {
      const octR = BUILDING_OCTAGON_OUTER_RADIUS;
      addMesh(root, getCyl(octR * 0.985, octR * 0.985, FL_H * 0.5, 8), matOf(palette.stoneMat), 0, FL_H * 0.25, 0, isPreview, 0, Math.PI / 8, 0, 'stoneMat');
      addMesh(root, getCyl(octR * 0.996, octR * 0.996, FL_H * 0.5, 8), matOf(palette.plankMat), 0, FL_H * 0.75, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(octR * 0.72, octR * 0.72, 0.03, 8), matOf(palette.plankAltMat), 0, FL_H + 0.004, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(0.68, 0.68, 0.036, 8), matOf(palette.bronzeMat), 0, FL_H + 0.012, 0, isPreview, 0, Math.PI / 8, 0);
    } else if (pieceId === 'stair_spiral') {
      addMesh(root, getCyl(0.24, 0.28, H + 0.08, 12), matOf(palette.stoneMat), 0, H * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      const steps = 12;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const stepY = ((i + 0.5) / steps) * H;
        const cx = Math.sin(a) * 0.74;
        const cz = Math.cos(a) * 0.74;
        addMesh(root, getBox(0.56, 0.12, 1.02), matOf(palette.plankAltMat), cx, stepY, cz, isPreview, 0, a, 0);
        if (i % 2 === 0) {
          addMesh(root, getBox(0.06, 0.85, 0.06), matOf(palette.ironMat), Math.sin(a) * 1.18, stepY + 0.42, Math.cos(a) * 1.18, isPreview);
        }
      }
    } else if (pieceId === 'ramp_stone') {
      const RM_H = BUILDING_RAMP_HEIGHT;
      const steps = 10;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const z = HALF - t * CELL;
        const h = Math.max(0.14, t * RM_H);
        addMesh(root, getBox(CELL - 0.24, h, CELL / steps + 0.06), matOf(palette.stoneMat), 0, h * 0.5, z, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.16, h + 0.14, CELL / steps + 0.06), matOf(palette.plankAltMat), -(HALF - 0.086), (h + 0.14) * 0.5, z, isPreview);
        addMesh(root, getBox(0.16, h + 0.14, CELL / steps + 0.06), matOf(palette.plankAltMat), HALF - 0.086, (h + 0.14) * 0.5, z, isPreview);
      }
    } else if (pieceId === 'bridge_span') {
      addMesh(root, getBox(CELL - 0.012, FL_H, CELL - 0.012), matOf(palette.plankMat), 0, FL_H * 0.5, 0, isPreview);
      addMesh(root, getBox(CELL - 0.02, 0.14, 0.18), matOf(palette.timberMat), 0, -0.07, -HALF + 0.14, isPreview);
      addMesh(root, getBox(CELL - 0.02, 0.14, 0.18), matOf(palette.timberMat), 0, -0.07, HALF - 0.14, isPreview);
      for (const sx of [-1.05, 0, 1.05]) {
        const drop = 0.55 - Math.abs(sx) * 0.28;
        addMesh(root, getBox(0.55, 0.2, 0.22), matOf(palette.stoneMat), sx, -drop, -HALF + 0.16, isPreview);
        addMesh(root, getBox(0.55, 0.2, 0.22), matOf(palette.stoneMat), sx, -drop, HALF - 0.16, isPreview);
      }
      addMesh(root, getBox(CELL - 0.02, 0.12, 0.12), matOf(palette.timberMat), 0, 0.76, -HALF + 0.09, isPreview);
      addMesh(root, getBox(CELL - 0.02, 0.12, 0.12), matOf(palette.timberMat), 0, 0.76, HALF - 0.09, isPreview);
      for (const px of [-HALF + 0.12, 0, HALF - 0.12]) {
        addMesh(root, getBox(0.12, 0.72, 0.12), matOf(palette.timberMat), px, 0.4, -HALF + 0.09, isPreview);
        addMesh(root, getBox(0.12, 0.72, 0.12), matOf(palette.timberMat), px, 0.4, HALF - 0.09, isPreview);
      }
    } else if (pieceId === 'balcony_stone') {
      addMesh(root, getBox(CELL, FL_H, 1.5), matOf(palette.stoneMat), 0, FL_H * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (const cx of [-1.05, 0, 1.05]) {
        addMesh(root, getBox(0.24, 0.42, 0.9), matOf(palette.plankAltMat), cx, -0.21, 0.24, isPreview);
      }
      addMesh(root, getBox(CELL, 0.14, 0.2), matOf(palette.plankAltMat), 0, 1.06, -0.65, isPreview);
      for (let i = -3; i <= 3; i++) {
        addMesh(root, getCyl(0.065, 0.085, 0.78, 8), matOf(palette.stoneMat), i * 0.42, 0.61, -0.65, isPreview);
      }
      for (const sx of [-HALF + 0.1, HALF - 0.1]) {
        addMesh(root, getBox(0.2, 0.14, 1.46), matOf(palette.plankAltMat), sx, 1.06, 0, isPreview);
      }
    } else if (pieceId === 'gallery_overhang') {
      addMesh(root, getBox(CELL, FL_H, 1.35), matOf(palette.timberMat), 0, FL_H * 0.5, 0, isPreview);
      for (const sx of [-1.08, 0, 1.08]) {
        addMesh(root, getBox(0.16, 0.68, 0.16), matOf(palette.timberMat), sx, -0.26, 0.28, isPreview, 0.52, 0, 0);
      }
      addMesh(root, getBox(CELL, H - FL_H, 0.24), matOf(palette.plasterMat), 0, FL_H + (H - FL_H) * 0.5, -0.55, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(CELL + 0.04, 0.16, 0.3), matOf(palette.timberMat), 0, H - 0.08, -0.55, isPreview);
      addMesh(root, getBox(0.9, 0.78, 0.28), matOf(palette.glassMat), 0, 1.45, -0.55, isPreview, 0, 0, 0, 'glassMat');
      for (const sx of [-HALF + 0.1, 0, HALF - 0.1]) {
        addMesh(root, getBox(0.16, H, 1.35), matOf(palette.timberMat), sx, H * 0.5, 0, isPreview);
      }
    } else if (pieceId === 'parapet_crenellated') {
      addMesh(root, getBox(CELL, 0.54, 0.26), matOf(palette.stoneMat), 0, 0.27, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (const mx of [-1.02, 0, 1.02]) {
        addMesh(root, getBox(0.68, 0.56, 0.24), matOf(palette.stoneMat), mx, 0.82, 0, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.74, 0.09, 0.3), matOf(palette.plankAltMat), mx, 1.1, 0, isPreview);
      }
    } else if (pieceId === 'buttress') {
      addMesh(root, getBox(0.84, 0.95, 1.34), matOf(palette.stoneMat), 0, 0.475, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.74, 0.92, 0.94), matOf(palette.stoneMat), 0, 1.41, 0.2, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.64, 0.72, 0.58), matOf(palette.plankAltMat), 0, 2.22, 0.38, isPreview);
      addMesh(root, getCone(0.4, 0.46, 4), matOf(palette.plankAltMat), 0, 2.75, 0.38, isPreview, 0, Math.PI * 0.25, 0);
    } else if (pieceId === 'vault_rib') {
      const diagLen = Math.hypot(CELL, CELL);
      for (const ry of [Math.PI * 0.25, -Math.PI * 0.25]) {
        addMesh(root, getBox(0.24, 0.26, diagLen), matOf(palette.stoneMat), 0, 1.24, 0, isPreview, 0, ry, 0);
        addMesh(root, getBox(0.2, 0.65, 1.05), matOf(palette.stoneMat), Math.sin(ry) * 1.15, 0.62, Math.cos(ry) * 1.15, isPreview, 0.45, ry, 0);
        addMesh(root, getBox(0.2, 0.65, 1.05), matOf(palette.stoneMat), -Math.sin(ry) * 1.15, 0.62, -Math.cos(ry) * 1.15, isPreview, -0.45, ry, 0);
      }
      addMesh(root, getCyl(0.32, 0.32, 0.2, 8), matOf(palette.bronzeMat), 0, 1.24, 0, isPreview);
    } else if (pieceId === 'banner_standard') {
      addMesh(root, getCyl(0.24, 0.3, 0.14, 6), matOf(palette.stoneMat), 0, 0.07, 0, isPreview);
      addMesh(root, getCyl(0.055, 0.065, 2.28, 8), matOf(palette.timberMat), 0, 1.2, 0, isPreview);
      addMesh(root, getBox(0.76, 0.07, 0.07), matOf(palette.bronzeMat), 0, 2.16, 0.08, isPreview);
      addMesh(root, getBox(0.62, 1.45, 0.04), matOf(palette.clothMat), 0, 1.4, 0.1, isPreview, 0, 0, 0, 'clothMat');
      addMesh(root, getCyl(0.16, 0.12, 0.05, 6), matOf(palette.bronzeMat), 0, 1.56, 0.13, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'brazier_standing') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        addMesh(root, getBox(0.08, 0.95, 0.08), matOf(palette.ironMat), Math.sin(a) * 0.24, 0.45, Math.cos(a) * 0.24, isPreview, -Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16);
      }
      addMesh(root, getCyl(0.42, 0.22, 0.28, 10), matOf(palette.ironMat), 0, 0.94, 0, isPreview);
      addMesh(root, getCyl(0.34, 0.24, 0.12, 10), matOf(palette.emberMat), 0, 1.06, 0, isPreview, 0, 0, 0, 'emberMat');
      addMesh(root, getCone(0.18, 0.36, 6), matOf(palette.emberMat), 0, 1.24, 0, isPreview, 0, 0, 0, 'emberMat');
    } else if (pieceId === 'lantern_post') {
      addMesh(root, getBox(0.34, 0.24, 0.34), matOf(palette.stoneMat), 0, 0.12, 0, isPreview);
      addMesh(root, getCyl(0.075, 0.095, 2.5, 8), matOf(palette.ironMat), 0, 1.38, 0, isPreview);
      addMesh(root, getBox(0.08, 0.08, 0.46), matOf(palette.ironMat), 0, 2.58, -0.2, isPreview);
      addMesh(root, getCyl(0.14, 0.12, 0.28, 6), matOf(palette.glassMat), 0, 2.34, -0.38, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getCone(0.18, 0.16, 6), matOf(palette.ironMat), 0, 2.54, -0.38, isPreview);
    } else if (pieceId === 'gargoyle_corbel') {
      addMesh(root, getBox(0.46, 0.36, 0.64), matOf(palette.stoneMat), 0, 0.18, 0.16, isPreview);
      addMesh(root, getBox(0.38, 0.32, 0.56), matOf(palette.plankAltMat), 0, 0.48, -0.08, isPreview);
      addMesh(root, getBox(0.24, 0.26, 0.3), matOf(palette.stoneMat), 0, 0.62, -0.36, isPreview);
      addMesh(root, getBox(0.1, 0.38, 0.34), matOf(palette.stoneMat), -0.24, 0.68, 0.04, isPreview, -0.2, 0, 0.38);
      addMesh(root, getBox(0.1, 0.38, 0.34), matOf(palette.stoneMat), 0.24, 0.68, 0.04, isPreview, -0.2, 0, -0.38);
    } else if (pieceId === 'market_stall') {
      for (const sx of [-1.28, 1.28]) {
        for (const sz of [-0.9, 0.9]) {
          addMesh(root, getBox(0.14, 2.25, 0.14), matOf(palette.timberMat), sx, 1.12, sz, isPreview);
        }
      }
      // Front merchant counter & crates
      addMesh(root, getBox(2.68, 0.92, 0.72), matOf(palette.plankMat), 0, 0.46, -0.52, isPreview);
      addMesh(root, getBox(2.76, 0.1, 0.86), matOf(palette.plankAltMat), 0, 0.96, -0.52, isPreview);
      addMesh(root, getBox(0.48, 0.38, 0.44), matOf(palette.timberMat), -0.75, 1.18, -0.52, isPreview);
      addMesh(root, getCyl(0.18, 0.22, 0.42, 8), matOf(palette.clothMat), 0.75, 1.2, -0.52, isPreview, 0, 0, 0, 'clothMat');
      // Pitched fabric canopy overhead
      addMesh(root, getBox(2.86, 0.1, 1.28), matOf(palette.clothMat), 0, 2.34, -0.54, isPreview, 0.32, 0, 0, 'clothMat');
      addMesh(root, getBox(2.86, 0.1, 1.28), matOf(palette.plasterMat), 0, 2.34, 0.54, isPreview, -0.32, 0, 0, 'plasterMat');
    } else if (pieceId === 'market_counter') {
      addMesh(root, getBox(2.44, 0.92, 0.82), matOf(palette.plankMat), 0, 0.46, 0, isPreview);
      addMesh(root, getBox(2.54, 0.12, 0.96), matOf(palette.plankAltMat), 0, 0.98, 0, isPreview);
      addMesh(root, getBox(0.54, 0.08, 0.36), matOf(palette.plasterMat), -0.55, 1.08, 0, isPreview);
      addMesh(root, getCyl(0.08, 0.1, 0.24, 8), matOf(palette.crystalMat), 0.62, 1.14, 0, isPreview, 0, 0, 0, 'crystalMat');
      addMesh(root, getBox(0.32, 0.24, 0.06), matOf(palette.bronzeMat), 0.12, 1.14, 0, isPreview);
    } else if (pieceId === 'shop_awning') {
      addMesh(root, getBox(CELL, 0.14, 0.2), matOf(palette.timberMat), 0, 0.76, 0.56, isPreview);
      addMesh(root, getBox(CELL - 0.04, 0.08, 1.38), matOf(palette.clothMat), 0, 0.48, -0.02, isPreview, -0.42, 0, 0, 'clothMat');
      addMesh(root, getBox(CELL - 0.04, 0.16, 0.06), matOf(palette.clothMat), 0, 0.16, -0.66, isPreview, 0, 0, 0, 'clothMat');
      for (const sx of [-1.18, 1.18]) {
        addMesh(root, getBox(0.1, 0.12, 1.3), matOf(palette.timberMat), sx, 0.42, -0.02, isPreview, -0.42, 0, 0);
      }
    } else if (pieceId === 'fountain_basin') {
      addMesh(root, getCyl(1.48, 1.54, 0.22, 8), matOf(palette.stoneMat), 0, 0.11, 0, isPreview, 0, Math.PI / 8, 0, 'stoneMat');
      addMesh(root, getCyl(1.38, 1.44, 0.52, 8), matOf(palette.plankAltMat), 0, 0.46, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(1.16, 1.16, 0.42, 8), matOf(palette.crystalMat), 0, 0.44, 0, isPreview, 0, Math.PI / 8, 0, 'crystalMat');
      addMesh(root, getCyl(0.34, 0.46, 1.15, 8), matOf(palette.stoneMat), 0, 0.8, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(0.68, 0.42, 0.18, 8), matOf(palette.plankAltMat), 0, 1.36, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCone(0.24, 0.65, 8), matOf(palette.crystalMat), 0, 1.72, 0, isPreview, 0, 0, 0, 'crystalMat');
    } else if (pieceId === 'hearth_fireplace') {
      addMesh(root, getBox(2.12, 0.18, 0.94), matOf(palette.stoneMat), 0, 0.09, 0, isPreview);
      for (const sx of [-0.74, 0.74]) {
        addMesh(root, getBox(0.56, 1.28, 0.82), matOf(palette.stoneMat), sx, 0.82, 0.04, isPreview, 0, 0, 0, 'stoneMat');
      }
      addMesh(root, getBox(2.04, 1.22, 0.34), matOf(palette.slateMat), 0, 0.78, 0.28, isPreview);
      addMesh(root, getBox(2.18, 0.18, 0.92), matOf(palette.timberMat), 0, 1.54, 0, isPreview);
      addMesh(root, getBox(1.48, 0.94, 0.68), matOf(palette.stoneMat), 0, 2.08, 0.1, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.84, 0.2, 0.36), matOf(palette.emberMat), 0, 0.24, -0.06, isPreview, 0, 0, 0, 'emberMat');
      addMesh(root, getCone(0.22, 0.38, 6), matOf(palette.emberMat), 0, 0.48, -0.06, isPreview, 0, 0, 0, 'emberMat');
    } else if (pieceId === 'wall_timber_tudor') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, H, isPreview);
      // Ashlar stone dado plinth (0..0.68)
      addMesh(root, getBox(CELL - 0.24, 0.68, WT + 0.02), matOf(palette.stoneMat), 0, 0.34, 0, isPreview, 0, 0, 0, 'stoneMat');
      // Timber dado rail, mid rail & top plate
      addMesh(root, getBox(CELL - 0.24, 0.15, WT + 0.03), matOf(palette.timberMat), 0, 0.74, 0, isPreview);
      addMesh(root, getBox(CELL - 0.26, 0.14, WT - 0.01), matOf(palette.timberMat), 0, 1.66, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, WT - 0.01), matOf(palette.timberMat), 0, H - 0.1, 0, isPreview);
      // Warm plaster upper bays
      addMesh(root, getBox(CELL - 0.28, H - 0.96, WT * 0.64), matOf(palette.plasterMat), 0, 1.64, 0, isPreview, 0, 0, 0, 'plasterMat');
      // Center vertical mullion + Saint Andrew cross bracing
      addMesh(root, getBox(0.16, H - 0.96, WT - 0.02), matOf(palette.timberMat), 0, 1.64, 0, isPreview);
      for (const sx of [-0.66, 0.66]) {
        addMesh(root, getBox(0.11, 1.48, WT - 0.04), matOf(palette.plankAltMat), sx, 1.62, 0, isPreview, 0, 0, 0.62);
        addMesh(root, getBox(0.11, 1.48, WT - 0.04), matOf(palette.plankAltMat), sx, 1.62, 0, isPreview, 0, 0, -0.62);
      }
    } else if (pieceId === 'wall_arch_window') {
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.16, H, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.2, 0.3), matOf(palette.plankAltMat), 0, 0.1, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, 0.3), matOf(palette.plankAltMat), 0, H - 0.11, 0, isPreview);
      // Side stone piers leaving central arched window bay x in [-0.55, +0.55], y in [0.90, 2.02]
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.76, H - 0.4, 0.28), matOf(palette.stoneMat), side * 1.0, H * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.16, 1.24, 0.32), matOf(palette.plankAltMat), side * 0.6, 1.46, 0, isPreview);
      }
      addMesh(root, getBox(1.16, 0.72, 0.28), matOf(palette.stoneMat), 0, 0.54, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(1.34, 0.14, 0.34), matOf(palette.plankAltMat), 0, 0.9, 0, isPreview);
      // Arched stone lintel crown
      addMesh(root, getBox(1.24, 0.36, 0.3), matOf(palette.stoneMat), 0, 2.22, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.24, 0.28, 0.36), matOf(palette.plankAltMat), 0, 2.12, 0, isPreview);
    } else if (pieceId === 'door_iron_fortified') {
      const hinge = new THREE.Group();
      hinge.name = 'DoorHinge';
      hinge.position.set(-0.61, 0, 0);
      root.add(hinge);
      const leafW = 1.22;
      const leafH = 2.02;
      const leafD = 0.12;
      const cx = leafW * 0.5;
      addMesh(hinge, getBox(leafW, leafH, leafD), matOf(palette.timberMat), cx, leafH * 0.5, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.08, leafH - 0.08, leafD + 0.025), matOf(palette.ironMat), cx, leafH * 0.5, 0, isPreview, 0, 0, 0, 'ironMat');
      // Heavy iron perimeter & cross reinforcement
      addMesh(hinge, getBox(leafW - 0.04, 0.14, leafD + 0.045), matOf(palette.slateMat), cx, 0.28, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.04, 0.14, leafD + 0.045), matOf(palette.slateMat), cx, 1.01, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.04, 0.14, leafD + 0.045), matOf(palette.slateMat), cx, 1.76, 0, isPreview);
      addMesh(hinge, getBox(0.12, leafH - 0.14, leafD + 0.04), matOf(palette.ironMat), cx, leafH * 0.5, 0, isPreview);
      // Warm armored slit peephole + bronze rivets + ring handle
      addMesh(hinge, getBox(0.32, 0.22, leafD + 0.05), matOf(palette.glassMat), cx, 1.5, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(hinge, getBox(0.05, 0.24, leafD + 0.065), matOf(palette.ironMat), cx, 1.5, 0, isPreview);
      for (const ry of [0.28, 1.01, 1.76]) {
        for (const rx of [0.2, 0.61, 1.02]) {
          addMesh(hinge, getCyl(0.045, 0.045, leafD + 0.06, 8), matOf(palette.bronzeMat), rx, ry, 0, isPreview, Math.PI * 0.5, 0, 0);
        }
      }
      addMesh(hinge, getCyl(0.08, 0.08, leafD + 0.09, 10), matOf(palette.bronzeMat), leafW - 0.2, 0.98, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'window_shuttered') {
      addMesh(root, getBox(1.22, 0.11, 0.26), matOf(palette.timberMat), 0, 0.055, 0, isPreview);
      addMesh(root, getBox(1.14, 0.1, 0.18), matOf(palette.timberMat), 0, 1.05, 0, isPreview);
      addMesh(root, getBox(0.1, 1.08, 0.18), matOf(palette.timberMat), -0.5, 0.56, 0, isPreview);
      addMesh(root, getBox(0.1, 1.08, 0.18), matOf(palette.timberMat), 0.5, 0.56, 0, isPreview);
      addMesh(root, getBox(0.88, 0.88, 0.06), matOf(palette.glassMat), 0, 0.56, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getBox(0.05, 0.88, 0.09), matOf(palette.ironMat), 0, 0.56, 0, isPreview);
      addMesh(root, getBox(0.88, 0.05, 0.09), matOf(palette.ironMat), 0, 0.56, 0, isPreview);
      // Hinged slatted timber shutters splayed open
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.34, 0.94, 0.06), matOf(palette.plankAltMat), side * 0.72, 0.56, -0.14, isPreview, 0, -side * 0.34, 0);
        addMesh(root, getBox(0.28, 0.07, 0.08), matOf(palette.ironMat), side * 0.72, 0.86, -0.14, isPreview, 0, -side * 0.34, 0);
      }
    } else if (pieceId === 'roof_hip_inner') {
      const valleyGeo = buildHipInnerValleyRoofGeo();
      addMesh(root, valleyGeo, matOf(palette.shingleMat), 0, 0, 0, isPreview, 0, 0, 0, 'shingleMat');
      // Valley metal flashing ridge along x = z from (-HALF, R_H) down to (+HALF, 0)
      const diagSpan = Math.hypot(CELL, CELL);
      const valleyLen = Math.hypot(diagSpan, BUILDING_ROOF_HEIGHT);
      const valleyPitch = Math.atan2(BUILDING_ROOF_HEIGHT, diagSpan);
      const flashing = addMesh(
        root,
        getBox(0.18, 0.14, valleyLen),
        matOf(palette.ironMat),
        0.04,
        BUILDING_ROOF_HEIGHT * 0.5 + 0.1,
        0.04,
        isPreview,
      );
      flashing.rotation.order = 'YXZ';
      flashing.rotation.set(valleyPitch, Math.PI * 0.25, 0);
      // Interior eaves rafters along outer faces
      addMesh(root, getBox(CELL - 0.12, 0.14, 0.14), matOf(palette.timberMat), 0, BUILDING_ROOF_HEIGHT - 0.04, -HALF + 0.08, isPreview);
      addMesh(root, getBox(0.14, 0.14, CELL - 0.12), matOf(palette.timberMat), -HALF + 0.08, BUILDING_ROOF_HEIGHT - 0.04, 0, isPreview);
    } else if (pieceId === 'roof_octagonal') {
      const octR = BUILDING_OCTAGON_OUTER_RADIUS + 0.24;
      const OR_H = BUILDING_OCTAGON_ROOF_HEIGHT;
      addMesh(root, getCone(octR, OR_H, 8), matOf(palette.slateMat), 0, OR_H * 0.5 + 0.06, 0, isPreview, 0, Math.PI / 8, 0, 'slateMat');
      addMesh(root, getCyl(octR + 0.04, octR - 0.08, 0.16, 8), matOf(palette.timberMat), 0, 0.08, 0, isPreview, 0, Math.PI / 8, 0);
      // Upper stepped collar + bronze cupola cap
      addMesh(root, getCyl(1.42, 1.65, 0.22, 8), matOf(palette.plankAltMat), 0, OR_H * 0.68, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(0.42, 0.56, 0.26, 8), matOf(palette.bronzeMat), 0, OR_H - 0.06, 0, isPreview, 0, Math.PI / 8, 0);
      // 8 hip battens matching the 8 roof corner ridges
      const hipLen = Math.hypot(octR, OR_H);
      const hipTilt = Math.atan2(octR, OR_H);
      for (let k = 0; k < 8; k++) {
        const az = Math.PI / 8 + (k * Math.PI) / 4;
        const hip = addMesh(
          root,
          getBox(0.12, hipLen * 0.96, 0.12),
          matOf(palette.ironMat),
          Math.sin(az) * (octR * 0.48),
          OR_H * 0.52,
          Math.cos(az) * (octR * 0.48),
          isPreview,
        );
        hip.rotation.order = 'YXZ';
        hip.rotation.set(-hipTilt, az, 0);
      }
    } else if (pieceId === 'floor_trapdoor') {
      // Exposed under-joists around central 1.12m hatch
      addMesh(root, getBox(CELL - 0.012, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, -HALF + 0.096, isPreview);
      addMesh(root, getBox(CELL - 0.012, 0.1, 0.18), matOf(palette.timberMat), 0, 0.05, HALF - 0.096, isPreview);
      addMesh(root, getBox(0.18, 0.1, CELL - 0.38), matOf(palette.timberMat), -HALF + 0.096, 0.05, 0, isPreview);
      addMesh(root, getBox(0.18, 0.1, CELL - 0.38), matOf(palette.timberMat), HALF - 0.096, 0.05, 0, isPreview);
      // Side floor bays [-HALF+0.006..-0.56] & [0.56..HALF-0.006]
      const sideW = HALF - 0.56 - 0.006;
      addMesh(root, getBox(sideW, 0.1, CELL - 0.012), matOf(palette.plankMat), -(0.56 + sideW * 0.5), FL_H - 0.05, 0, isPreview);
      addMesh(root, getBox(sideW, 0.1, CELL - 0.012), matOf(palette.plankMat), 0.56 + sideW * 0.5, FL_H - 0.05, 0, isPreview);
      addMesh(root, getBox(1.12, 0.1, sideW), matOf(palette.plankAltMat), 0, FL_H - 0.05, -(0.56 + sideW * 0.5), isPreview);
      addMesh(root, getBox(1.12, 0.1, sideW), matOf(palette.plankAltMat), 0, FL_H - 0.05, 0.56 + sideW * 0.5, isPreview);
      // Iron hatch curb + hinged open wooden trapdoor lid resting at -X curb edge
      addMesh(root, getBox(1.2, 0.06, 0.08), matOf(palette.ironMat), 0, FL_H + 0.01, -0.58, isPreview);
      addMesh(root, getBox(1.2, 0.06, 0.08), matOf(palette.ironMat), 0, FL_H + 0.01, 0.58, isPreview);
      addMesh(root, getBox(0.08, 0.06, 1.08), matOf(palette.ironMat), -0.58, FL_H + 0.01, 0, isPreview);
      addMesh(root, getBox(0.08, 0.06, 1.08), matOf(palette.ironMat), 0.58, FL_H + 0.01, 0, isPreview);
      addMesh(root, getBox(0.09, 0.96, 1.06), matOf(palette.plankMat), -0.66, FL_H + 0.46, 0, isPreview, 0, 0, 0.16);
      addMesh(root, getCyl(0.07, 0.07, 0.06, 8), matOf(palette.bronzeMat), -0.74, FL_H + 0.62, 0, isPreview, 0, 0, Math.PI * 0.5);
    } else if (pieceId === 'stair_grand') {
      // Monumental flared stone staircase ascending +Z -> -Z
      addMesh(root, getBox(CELL - 0.12, 0.36, CELL - 0.12), matOf(palette.stoneMat), 0, 0.18, 0, isPreview, 0, 0, 0, 'stoneMat');
      const steps = 10;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sy = t * H;
        const sz = HALF - t * CELL;
        const w = i === 0 ? CELL : CELL - 0.18;
        addMesh(root, getBox(w, 0.15, CELL / steps + 0.08), matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat), 0, sy - 0.02, sz, isPreview);
        addMesh(root, getBox(CELL - 0.34, Math.max(0.12, sy - 0.06), CELL / steps), matOf(palette.stoneMat), 0, (sy - 0.06) * 0.5, sz, isPreview, 0, 0, 0, 'stoneMat');
      }
      const railLen = Math.hypot(CELL, H) + 0.12;
      const slopeAngle = Math.atan2(H, CELL);
      for (const side of [-1, 1]) {
        const rx = side * (HALF - 0.12);
        addMesh(root, getBox(0.22, 1.06, 0.22), matOf(palette.plankAltMat), rx, 0.53, HALF - 0.16, isPreview);
        addMesh(root, getCyl(0.1, 0.12, 0.14, 8), matOf(palette.bronzeMat), rx, 1.12, HALF - 0.16, isPreview);
        addMesh(root, getBox(0.22, 1.06, 0.22), matOf(palette.plankAltMat), rx, H + 0.53, -HALF + 0.16, isPreview);
        addMesh(root, getBox(0.16, 0.14, railLen), matOf(palette.stoneMat), rx, H * 0.5 + 0.94, 0, isPreview, slopeAngle, 0, 0);
      }
    } else if (pieceId === 'ladder_wood') {
      // Twin vertical oak rails + 9 cylindrical rungs + forged wall brackets
      for (const sx of [-0.34, 0.34]) {
        addMesh(root, getBox(0.09, H + 0.08, 0.1), matOf(palette.timberMat), sx, H * 0.5, 0, isPreview);
        addMesh(root, getBox(0.12, 0.08, 0.24), matOf(palette.ironMat), sx, 0.26, -0.09, isPreview);
        addMesh(root, getBox(0.12, 0.08, 0.24), matOf(palette.ironMat), sx, H - 0.22, -0.09, isPreview);
      }
      for (let i = 0; i < 9; i++) {
        const ry = 0.22 + i * 0.27;
        addMesh(root, getCyl(0.036, 0.036, 0.66, 8), matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat), 0, ry, 0, isPreview, 0, 0, Math.PI * 0.5);
        addMesh(root, getCyl(0.044, 0.044, 0.06, 8), matOf(palette.bronzeMat), -0.34, ry, 0, isPreview, 0, 0, Math.PI * 0.5);
        addMesh(root, getCyl(0.044, 0.044, 0.06, 8), matOf(palette.bronzeMat), 0.34, ry, 0, isPreview, 0, 0, Math.PI * 0.5);
      }
    } else if (pieceId === 'arch_pointed_gothic') {
      const gothicGeo = buildGothicArchWallGeo();
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.165, H, isPreview);
      addMesh(root, gothicGeo, matOf(palette.stoneMat), 0, 0, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.54, 0.22, 0.36), matOf(palette.plankAltMat), side * 1.12, 0.11, 0, isPreview);
        addMesh(root, getCyl(0.11, 0.12, 1.32, 8), matOf(palette.plankMat), side * 0.72, 0.72, 0.14, isPreview);
        addMesh(root, getBox(0.32, 0.12, 0.36), matOf(palette.plankAltMat), side * 0.76, 1.38, 0, isPreview);
      }
      addMesh(root, getBox(CELL - 0.24, 0.18, 0.34), matOf(palette.plankAltMat), 0, H - 0.09, 0, isPreview);
      addMesh(root, getBox(0.24, 0.3, 0.36), matOf(palette.bronzeMat), 0, 2.16, 0, isPreview);
    } else if (pieceId === 'column_marble') {
      // Attic stepped plinth base
      addMesh(root, getBox(0.52, 0.18, 0.52), matOf(palette.stoneMat), 0, 0.09, 0, isPreview);
      addMesh(root, getCyl(0.22, 0.25, 0.12, 12), matOf(palette.plasterMat), 0, 0.24, 0, isPreview, 0, 0, 0, 'plasterMat');
      // 12-sided tall fluted marble shaft + bronze collars
      addMesh(root, getCyl(0.16, 0.18, H - 0.58, 12), matOf(palette.plasterMat), 0, 0.3 + (H - 0.58) * 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getCyl(0.195, 0.195, 0.06, 12), matOf(palette.bronzeMat), 0, 0.36, 0, isPreview);
      addMesh(root, getCyl(0.185, 0.185, 0.06, 12), matOf(palette.bronzeMat), 0, H - 0.32, 0, isPreview);
      // Flared Corinthian-inspired capital + abacus plate
      addMesh(root, getCyl(0.27, 0.17, 0.18, 12), matOf(palette.plankAltMat), 0, H - 0.2, 0, isPreview);
      addMesh(root, getBox(0.5, 0.12, 0.5), matOf(palette.plasterMat), 0, H - 0.06, 0, isPreview, 0, 0, 0, 'plasterMat');
    } else if (pieceId === 'wall_tall_timber') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, TH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.72, WT + 0.02), matOf(palette.stoneMat), 0, 0.36, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.24, 0.16, WT + 0.03), matOf(palette.timberMat), 0, 0.78, 0, isPreview);
      addMesh(root, getBox(CELL - 0.26, 0.16, WT + 0.01), matOf(palette.timberMat), 0, 2.25, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, WT + 0.02), matOf(palette.timberMat), 0, TH - 0.11, 0, isPreview);
      addMesh(root, getBox(CELL - 0.28, TH - 1.0, WT * 0.66), matOf(palette.plankMat), 0, 2.16, 0, isPreview);
      addMesh(root, getBox(0.16, TH - 1.0, WT - 0.01), matOf(palette.timberMat), 0, 2.16, 0, isPreview);
      for (const sx of [-0.68, 0.68]) {
        addMesh(root, getBox(0.12, 1.45, WT - 0.03), matOf(palette.plankAltMat), sx, 1.52, 0, isPreview, 0, 0, 0.58);
        addMesh(root, getBox(0.12, 1.35, WT - 0.03), matOf(palette.plankAltMat), sx, 2.9, 0, isPreview, 0, 0, -0.62);
      }
    } else if (pieceId === 'wall_tall_plaster') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, TH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.74, WT + 0.02), matOf(palette.stoneMat), 0, 0.37, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.24, 0.16, WT + 0.03), matOf(palette.timberMat), 0, 0.8, 0, isPreview);
      addMesh(root, getBox(CELL - 0.26, 0.14, WT - 0.01), matOf(palette.timberMat), 0, 2.24, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, WT + 0.02), matOf(palette.timberMat), 0, TH - 0.11, 0, isPreview);
      addMesh(root, getBox(CELL - 0.28, TH - 1.02, WT * 0.64), matOf(palette.plasterMat), 0, 2.16, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(0.16, TH - 1.02, WT - 0.02), matOf(palette.timberMat), 0, 2.16, 0, isPreview);
      for (const sx of [-0.68, 0.68]) {
        addMesh(root, getBox(0.12, 1.36, WT - 0.04), matOf(palette.timberMat), sx, 2.86, 0, isPreview, 0, 0, sx < 0 ? 0.58 : -0.58);
      }
    } else if (pieceId === 'wall_tall_stone') {
      addWallCornerPosts(root, matOf(palette.plankAltMat), matOf(palette.plankAltMat), 0.172, TH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.28, 0.35), matOf(palette.plankAltMat), 0, 0.14, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.18, 0.36), matOf(palette.plankAltMat), 0, 1.85, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.24, 0.35), matOf(palette.plankAltMat), 0, TH - 0.12, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, TH - 0.48, 0.27), matOf(palette.stoneMat), 0, TH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (let row = 0; row < 6; row++) {
        const y = 0.52 + row * 0.52;
        const shift = (row % 2) * 0.34 - 0.17;
        for (let col = -1; col <= 1; col++) {
          const bx = col * 0.88 + shift;
          if (Math.abs(bx) > HALF - 0.5) continue;
          addMesh(root, getBox(0.76, 0.42, 0.32), matOf((row + col) % 2 === 0 ? palette.stoneMat : palette.plankAltMat), bx, y, 0, isPreview);
        }
      }
    } else if (pieceId === 'window_wall_tall') {
      addWallCornerPosts(root, matOf(palette.timberMat), matOf(palette.timberMat), WT * 0.5, TH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.22, WT + 0.02), matOf(palette.stoneMat), 0, 0.11, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.24, 0.22, WT + 0.02), matOf(palette.timberMat), 0, TH - 0.11, 0, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.64, TH - 0.44, WT * 0.68), matOf(palette.plasterMat), side * 1.06, TH * 0.5, 0, isPreview, 0, 0, 0, 'plasterMat');
        addMesh(root, getBox(0.16, 2.02, WT - 0.01), matOf(palette.timberMat), side * 0.74, 2.04, 0, isPreview);
      }
      addMesh(root, getBox(1.48, 0.86, WT * 0.68), matOf(palette.stoneMat), 0, 0.62, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(1.74, 0.14, WT + 0.08), matOf(palette.plankAltMat), 0, 1.04, 0, isPreview);
      addMesh(root, getBox(1.74, 0.16, WT + 0.05), matOf(palette.timberMat), 0, 3.04, 0, isPreview);
      addMesh(root, getBox(1.48, 0.42, WT * 0.68), matOf(palette.plasterMat), 0, 3.3, 0, isPreview, 0, 0, 0, 'plasterMat');
    } else if (pieceId === 'doorframe_tall') {
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.172, TH, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.56, TH - 0.24, 0.32), matOf(palette.stoneMat), side * 1.12, TH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.18, 2.58, 0.36), matOf(palette.plankAltMat), side * 0.83, 1.29, 0, isPreview);
        addMesh(root, getBox(0.62, 0.24, 0.38), matOf(palette.stoneMat), side * 1.09, 0.12, 0, isPreview);
      }
      addMesh(root, getBox(1.94, 0.26, 0.38), matOf(palette.timberMat), 0, 2.66, 0, isPreview);
      addMesh(root, getBox(0.36, 0.42, 0.42), matOf(palette.plankAltMat), 0, 2.86, 0, isPreview);
      addMesh(root, getBox(1.56, 0.64, 0.26), matOf(palette.plasterMat), 0, 3.08, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(CELL - 0.24, 0.24, 0.34), matOf(palette.stoneMat), 0, TH - 0.12, 0, isPreview);
    } else if (pieceId === 'wall_gable_wide') {
      const wideGableGeo = buildWideGablePanelGeo();
      const WR_H = BUILDING_WIDE_ROOF_HEIGHT;
      addMesh(root, wideGableGeo, matOf(palette.plasterMat), 0, 0, 0, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(CELL * 2, 0.18, WT + 0.04), matOf(palette.timberMat), 0, 0.09, 0, isPreview);
      addMesh(root, getBox(0.2, WR_H - 0.14, WT + 0.02), matOf(palette.timberMat), 0, WR_H * 0.5, 0, isPreview);
      addMesh(root, getBox(CELL * 0.9, 0.16, WT + 0.02), matOf(palette.timberMat), 0, WR_H * 0.52, 0, isPreview);
      const rLen = Math.hypot(CELL, WR_H);
      const rAng = Math.atan2(WR_H, CELL);
      addMesh(root, getBox(rLen + 0.16, 0.18, WT + 0.06), matOf(palette.timberMat), -HALF, WR_H * 0.5, 0, isPreview, 0, 0, rAng);
      addMesh(root, getBox(rLen + 0.16, 0.18, WT + 0.06), matOf(palette.timberMat), HALF, WR_H * 0.5, 0, isPreview, 0, 0, -rAng);
    } else if (pieceId === 'wall_fortress_tall') {
      const deckY = MH - 0.68;
      // Rotational corner-joint masonry piers close straight, 45° octagonal, and 90° joins smoothly
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.485, deckY + 0.02, isPreview);
      // Stepped battered escarpment footing
      addMesh(root, getBox(CELL - 0.04, 0.68, 1.12), matOf(palette.stoneMat), 0, 0.34, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.04, 0.34, 1.04), matOf(palette.stoneMat), 0, 0.85, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.02, 0.12, 1.08), matOf(palette.plankAltMat), 0, 1.06, 0, isPreview);
      // Massive solid fortress curtain body (no central gate arch or residential framing)
      addMesh(root, getBox(CELL - 0.06, deckY - 1.24, 0.94), matOf(palette.stoneMat), 0, 1.12 + (deckY - 1.24) * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(CELL - 0.02, 0.16, 1.04), matOf(palette.plankAltMat), 0, 2.74, 0, isPreview);
      // Outer corbel brackets carrying the heavy defensive parapet cornice (local -Z faces outward)
      for (const cx of [-1.05, -0.35, 0.35, 1.05]) {
        addMesh(root, getBox(0.24, 0.34, 0.22), matOf(palette.plankAltMat), cx, deckY - 0.32, -0.5, isPreview);
      }
      // Walkable roofless wall-walk (adarve) cornice slab
      addMesh(root, getBox(CELL - 0.02, 0.2, 1.1), matOf(palette.plankAltMat), 0, deckY - 0.08, -0.02, isPreview);
      // Continuous outer breastwork wall + integrated top battlements (ameias) reaching MH (5.2m)
      addMesh(root, getBox(CELL - 0.02, 0.24, 0.32), matOf(palette.stoneMat), 0, deckY + 0.12, -0.36, isPreview, 0, 0, 0, 'stoneMat');
      for (const mx of [-0.56, 0.56]) {
        addMesh(root, getBox(0.58, 0.36, 0.32), matOf(palette.stoneMat), mx, deckY + 0.42, -0.36, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.66, 0.09, 0.38), matOf(palette.plankAltMat), mx, MH - 0.045, -0.36, isPreview);
      }
      // Corner turret merlon piers along shared ±HALF vertices for seamless crenellated curve transitions
      for (const [side, hOff] of [[-1, -0.008], [1, 0]] as const) {
        const px = side * HALF;
        const capBodyH = 0.58 + hOff;
        addMesh(root, getCyl(0.25 + side * 0.003, 0.26 + side * 0.003, capBodyH, 12), matOf(palette.stoneMat), px, deckY + capBodyH * 0.5, -0.28, isPreview);
        addMesh(root, getCyl(0.29 + side * 0.003, 0.27 + side * 0.003, 0.09, 12), matOf(palette.plankAltMat), px, MH - 0.045 + hOff, -0.28, isPreview);
      }
      // Low rear curb along inner wall-walk edge
      addMesh(root, getBox(CELL - 0.06, 0.22, 0.16), matOf(palette.stoneMat), 0, deckY + 0.11, 0.4, isPreview, 0, 0, 0, 'stoneMat');
      // Twin narrow vertical arrow slits on the outward curtain face
      for (const sx of [-0.78, 0.78]) {
        addMesh(root, getBox(0.14, 1.08, 0.14), matOf(palette.slateMat), sx, 3.42, -0.44, isPreview);
        addMesh(root, getBox(0.42, 0.11, 0.14), matOf(palette.slateMat), sx, 3.62, -0.44, isPreview);
        addMesh(root, getBox(0.34, 0.1, 0.18), matOf(palette.plankAltMat), sx, 2.84, -0.46, isPreview);
      }
    } else if (pieceId === 'wall_hall_lancet') {
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.23, MH, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.32, 0.48), matOf(palette.stoneMat), 0, 0.16, 0, isPreview);
      addMesh(root, getBox(CELL - 0.24, 0.26, 0.48), matOf(palette.plankAltMat), 0, MH - 0.13, 0, isPreview);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.64, MH - 0.52, 0.44), matOf(palette.stoneMat), side * 1.08, MH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getCyl(0.12, 0.14, 2.75, 8), matOf(palette.plankAltMat), side * 0.72, 2.8, 0, isPreview);
      }
      addMesh(root, getBox(1.56, 1.28, 0.44), matOf(palette.stoneMat), 0, 0.82, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(1.82, 0.18, 0.52), matOf(palette.plankAltMat), 0, 1.5, 0, isPreview);
      addMesh(root, getBox(1.66, 0.98, 0.44), matOf(palette.stoneMat), 0, 4.54, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.34, 0.36, 0.5), matOf(palette.bronzeMat), 0, 4.18, 0, isPreview);
    } else if (pieceId === 'wall_storefront_wide') {
      addMesh(root, getCyl(0.2, 0.2, TH, 12), matOf(palette.timberMat), -CELL, TH * 0.5, 0, isPreview);
      addMesh(root, getCyl(0.2, 0.2, TH, 12), matOf(palette.timberMat), CELL, TH * 0.5, 0, isPreview);
      // Left portal pier + mid pier + right shop corner pier
      addMesh(root, getBox(0.66, TH, 0.38), matOf(palette.stoneMat), -2.65, TH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.72, TH, 0.38), matOf(palette.stoneMat), -0.1, TH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(0.64, TH, 0.38), matOf(palette.stoneMat), 2.68, TH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      // Over-door transom beam & upper plaster fascia
      addMesh(root, getBox(1.94, 0.24, 0.4), matOf(palette.timberMat), -1.42, 2.66, 0, isPreview);
      addMesh(root, getBox(1.94, 0.88, 0.3), matOf(palette.plasterMat), -1.42, 3.16, 0, isPreview, 0, 0, 0, 'plasterMat');
      // Right large glazed display bay + timber shop counter sill
      addMesh(root, getBox(2.14, 0.98, 0.36), matOf(palette.stoneMat), 1.32, 0.49, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getBox(2.26, 0.14, 0.56), matOf(palette.plankMat), 1.32, 1.02, -0.06, isPreview);
      addMesh(root, getBox(2.04, 1.48, 0.08), matOf(palette.glassMat), 1.32, 1.82, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(root, getBox(0.1, 1.48, 0.14), matOf(palette.timberMat), 0.92, 1.82, 0, isPreview);
      addMesh(root, getBox(0.1, 1.48, 0.14), matOf(palette.timberMat), 1.72, 1.82, 0, isPreview);
      addMesh(root, getBox(2.04, 0.1, 0.14), matOf(palette.timberMat), 1.32, 2.08, 0, isPreview);
      addMesh(root, getBox(2.14, 0.92, 0.3), matOf(palette.plasterMat), 1.32, 3.12, 0, isPreview, 0, 0, 0, 'plasterMat');
      // Continuous upper timber fascia + hanging guild crest sign
      addMesh(root, getBox(CELL * 2 + 0.08, 0.24, 0.42), matOf(palette.timberMat), 0, TH - 0.12, 0, isPreview);
      addMesh(root, getBox(1.2, 0.46, 0.1), matOf(palette.clothMat), 1.32, 3.1, -0.24, isPreview, 0, 0, 0, 'clothMat');
    } else if (pieceId === 'door_tall') {
      const hinge = new THREE.Group();
      hinge.name = 'DoorHinge';
      hinge.position.set(-0.73, 0, 0);
      root.add(hinge);
      const leafW = 1.46;
      const leafH = 2.52;
      const leafD = 0.14;
      const cx = leafW * 0.5;
      addMesh(hinge, getBox(leafW, leafH, leafD), matOf(palette.timberMat), cx, leafH * 0.5, 0, isPreview);
      addMesh(hinge, getBox(leafW - 0.22, leafH - 0.26, leafD + 0.025), matOf(palette.plankMat), cx, leafH * 0.5, 0, isPreview);
      addMesh(hinge, getBox(0.68, 0.42, leafD + 0.03), matOf(palette.glassMat), cx, 1.98, 0, isPreview, 0, 0, 0, 'glassMat');
      addMesh(hinge, getBox(0.06, 0.44, leafD + 0.05), matOf(palette.ironMat), cx, 1.98, 0, isPreview);
      for (const hy of [0.38, 1.18, 2.26]) {
        addMesh(hinge, getBox(1.18, 0.1, leafD + 0.05), matOf(palette.ironMat), 0.62, hy, 0, isPreview);
      }
      addMesh(hinge, getCyl(0.09, 0.09, leafD + 0.1, 10), matOf(palette.bronzeMat), leafW - 0.22, 1.14, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'gate_double_grand') {
      const leafW = 1.41;
      const leafH = 3.35;
      const leafD = 0.18;
      const hingeL = new THREE.Group();
      hingeL.name = 'DoorHingeLeft';
      hingeL.position.set(-1.42, 0, 0);
      root.add(hingeL);
      addMesh(hingeL, getBox(leafW, leafH, leafD), matOf(palette.timberMat), leafW * 0.5, leafH * 0.5, 0, isPreview);
      addMesh(hingeL, getBox(leafW - 0.24, leafH - 0.36, leafD + 0.03), matOf(palette.plankMat), leafW * 0.5, leafH * 0.5, 0, isPreview);
      for (const hy of [0.46, 1.48, 2.52, 3.05]) {
        addMesh(hingeL, getBox(1.12, 0.12, leafD + 0.06), matOf(palette.ironMat), 0.58, hy, 0, isPreview);
      }
      addMesh(hingeL, getCyl(0.11, 0.11, leafD + 0.1, 10), matOf(palette.bronzeMat), leafW - 0.22, 1.38, 0, isPreview, Math.PI * 0.5, 0, 0);

      const hingeR = new THREE.Group();
      hingeR.name = 'DoorHingeRight';
      hingeR.position.set(1.42, 0, 0);
      root.add(hingeR);
      addMesh(hingeR, getBox(leafW, leafH, leafD), matOf(palette.timberMat), -leafW * 0.5, leafH * 0.5, 0, isPreview);
      addMesh(hingeR, getBox(leafW - 0.24, leafH - 0.36, leafD + 0.03), matOf(palette.plankMat), -leafW * 0.5, leafH * 0.5, 0, isPreview);
      for (const hy of [0.46, 1.48, 2.52, 3.05]) {
        addMesh(hingeR, getBox(1.12, 0.12, leafD + 0.06), matOf(palette.ironMat), -0.58, hy, 0, isPreview);
      }
      addMesh(hingeR, getCyl(0.11, 0.11, leafD + 0.1, 10), matOf(palette.bronzeMat), -leafW + 0.22, 1.38, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'gate_portcullis_grand') {
      addMesh(root, getBox(3.86, 0.28, 0.34), matOf(palette.timberMat), 0, 3.92, 0, isPreview);
      addMesh(root, getBox(3.92, 0.16, 0.38), matOf(palette.ironMat), 0, 4.08, 0, isPreview);
      const lift = new THREE.Group();
      lift.name = 'DoorLift';
      root.add(lift);
      for (let bx = -1.5; bx <= 1.501; bx += 0.5) {
        addMesh(lift, getBox(0.11, 3.65, 0.11), matOf(palette.ironMat), bx, 1.98, 0, isPreview, 0, 0, 0, 'ironMat');
        addMesh(lift, getCone(0.075, 0.26, 6), matOf(palette.ironMat), bx, 0.12, 0, isPreview, Math.PI, 0, 0, 'ironMat');
      }
      for (const hy of [0.48, 1.35, 2.25, 3.15, 3.72]) {
        addMesh(lift, getBox(3.56, 0.11, 0.15), matOf(palette.ironMat), 0, hy, 0, isPreview, 0, 0, 0, 'ironMat');
        for (let bx = -1.5; bx <= 1.501; bx += 0.5) {
          addMesh(lift, getBox(0.15, 0.15, 0.18), matOf(palette.bronzeMat), bx, hy, 0, isPreview);
        }
      }
      root.userData.doorLiftHeight = 3.55;
    } else if (pieceId === 'window_tall_mullioned') {
      addMesh(root, getBox(1.52, 0.14, 0.28), matOf(palette.stoneMat), 0, 0.07, 0, isPreview);
      addMesh(root, getBox(1.48, 0.16, 0.24), matOf(palette.stoneMat), 0, 1.84, 0, isPreview);
      addMesh(root, getBox(0.14, 1.82, 0.22), matOf(palette.stoneMat), -0.64, 0.96, 0, isPreview);
      addMesh(root, getBox(0.14, 1.82, 0.22), matOf(palette.stoneMat), 0.64, 0.96, 0, isPreview);
      addMesh(root, getBox(0.12, 1.72, 0.22), matOf(palette.stoneMat), 0, 0.96, 0, isPreview);
      addMesh(root, getBox(1.24, 0.12, 0.2), matOf(palette.stoneMat), 0, 1.24, 0, isPreview);
      addMesh(root, getBox(1.18, 1.62, 0.06), matOf(palette.glassMat), 0, 0.96, 0, isPreview, 0, 0, 0, 'glassMat');
      for (const gx of [-0.32, 0.32]) {
        addMesh(root, getBox(0.04, 1.62, 0.09), matOf(palette.ironMat), gx, 0.96, 0, isPreview);
      }
      addMesh(root, getBox(1.18, 0.05, 0.09), matOf(palette.ironMat), 0, 0.64, 0, isPreview);
    } else if (pieceId === 'window_rose_grand') {
      const cy = 1.2;
      addMesh(root, getCyl(1.18, 1.18, 0.24, 24), matOf(palette.stoneMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0, 'stoneMat');
      addMesh(root, getCyl(0.98, 0.98, 0.08, 24), matOf(palette.glassMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0, 'glassMat');
      addMesh(root, getCyl(0.36, 0.36, 0.12, 16), matOf(palette.crystalMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0, 'crystalMat');
      for (let i = 0; i < 6; i++) {
        addMesh(root, getBox(1.94, 0.075, 0.16), matOf(palette.stoneMat), 0, cy, 0, isPreview, 0, 0, (i * Math.PI) / 6);
      }
      addMesh(root, getCyl(0.22, 0.22, 0.2, 16), matOf(palette.bronzeMat), 0, cy, 0, isPreview, Math.PI * 0.5, 0, 0);
    } else if (pieceId === 'roof_gable_wide') {
      const WR_H = BUILDING_WIDE_ROOF_HEIGHT;
      const slopeLen = Math.hypot(CELL + 0.24, WR_H);
      const slopeAngle = Math.atan2(WR_H, CELL + 0.24);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(slopeLen, 0.14, CELL + 0.22), matOf(palette.plankAltMat), side * (HALF + 0.06), WR_H * 0.5 + 0.05, 0, isPreview, 0, 0, -side * slopeAngle);
        const courses = 6;
        for (let i = 0; i < courses; i++) {
          const t = (i + 0.5) / courses;
          const cx = side * (CELL + 0.14 - t * (CELL + 0.12));
          const cy = t * WR_H + 0.14;
          addMesh(root, getBox((CELL + 0.28) / courses + 0.12, 0.09, CELL + 0.26), matOf(palette.shingleMat), cx, cy, 0, isPreview, 0, 0, -side * (slopeAngle + 0.04), 'shingleMat');
        }
      }
      addMesh(root, getBox(0.28, 0.28, CELL + 0.28), matOf(palette.timberMat), 0, WR_H + 0.14, 0, isPreview);
      addMesh(root, getBox(CELL * 2 - 0.14, 0.16, 0.18), matOf(palette.timberMat), 0, 0.14, -HALF + 0.1, isPreview);
      addMesh(root, getBox(CELL * 2 - 0.14, 0.16, 0.18), matOf(palette.timberMat), 0, 0.14, HALF - 0.1, isPreview);
    } else if (pieceId === 'roof_steep_wide') {
      const WSR_H = BUILDING_WIDE_STEEP_ROOF_HEIGHT;
      const slopeLen = Math.hypot(CELL + 0.26, WSR_H);
      const slopeAngle = Math.atan2(WSR_H, CELL + 0.26);
      for (const side of [-1, 1]) {
        addMesh(root, getBox(slopeLen, 0.14, CELL + 0.22), matOf(palette.plankAltMat), side * (HALF + 0.06), WSR_H * 0.5 + 0.05, 0, isPreview, 0, 0, -side * slopeAngle);
        const courses = 7;
        for (let i = 0; i < courses; i++) {
          const t = (i + 0.5) / courses;
          const cx = side * (CELL + 0.16 - t * (CELL + 0.14));
          const cy = t * WSR_H + 0.14;
          addMesh(root, getBox((CELL + 0.3) / courses + 0.14, 0.09, CELL + 0.26), matOf(palette.slateMat), cx, cy, 0, isPreview, 0, 0, -side * (slopeAngle + 0.04), 'slateMat');
        }
      }
      addMesh(root, getBox(0.3, 0.32, CELL + 0.28), matOf(palette.ironMat), 0, WSR_H + 0.14, 0, isPreview);
      for (const fz of [-HALF + 0.3, 0, HALF - 0.3]) {
        addMesh(root, getCyl(0.06, 0.12, 0.34, 8), matOf(palette.bronzeMat), 0, WSR_H + 0.42, fz, isPreview);
      }
    } else if (pieceId === 'roof_hip_tall') {
      const TR_H = BUILDING_TALL_ROOF_HEIGHT;
      const slopeLen = Math.hypot(CELL + 0.2, TR_H);
      const slopeAngle = Math.atan2(TR_H, CELL + 0.2);
      addMesh(root, getBox(CELL + 0.18, 0.14, slopeLen), matOf(palette.plankAltMat), 0, TR_H * 0.5 + 0.04, -0.04, isPreview, slopeAngle, 0, 0);
      const courses = 7;
      for (let i = 0; i < courses; i++) {
        const t = (i + 0.5) / courses;
        const cz = HALF + 0.08 - t * (CELL + 0.12);
        const cy = t * TR_H + 0.13;
        addMesh(root, getBox(CELL + 0.22, 0.09, (CELL + 0.22) / courses + 0.14), matOf(palette.slateMat), 0, cy, cz, isPreview, slopeAngle + 0.04, 0, 0, 'slateMat');
      }
      addMesh(root, getBox(CELL + 0.24, 0.16, 0.24), matOf(palette.ironMat), 0, TR_H + 0.12, -HALF + 0.02, isPreview);
    } else if (pieceId === 'roof_corner_tall') {
      const TR_H = BUILDING_TALL_ROOF_HEIGHT;
      const tallHipGeo = buildTallHipCornerRoofSlopeGeo();
      addMesh(root, tallHipGeo, matOf(palette.slateMat), 0, 0, 0, isPreview, 0, 0, 0, 'slateMat');
      addMesh(root, getBox(CELL, 0.14, 0.14), matOf(palette.timberMat), 0, 0.07, HALF - 0.08, isPreview);
      addMesh(root, getBox(0.14, 0.14, CELL), matOf(palette.timberMat), HALF - 0.08, 0.07, 0, isPreview);
      const hSpan = Math.hypot(CELL + 0.14, CELL + 0.14);
      const hipLen = Math.hypot(hSpan, TR_H);
      const hipPitch = Math.atan2(TR_H, hSpan);
      const hipCap = addMesh(root, getBox(0.18, 0.16, hipLen), matOf(palette.ironMat), 0.06, TR_H * 0.5 + 0.12, 0.06, isPreview);
      hipCap.rotation.order = 'YXZ';
      hipCap.rotation.set(hipPitch, Math.PI * 0.25, 0);
    } else if (pieceId === 'roof_conical_grand') {
      const octR = BUILDING_OCTAGON_OUTER_RADIUS + 0.42;
      const GCR_H = BUILDING_GRAND_CONICAL_ROOF_HEIGHT;
      addMesh(root, getCone(octR, GCR_H, 8), matOf(palette.slateMat), 0, GCR_H * 0.5 + 0.08, 0, isPreview, 0, Math.PI / 8, 0, 'slateMat');
      addMesh(root, getCyl(octR + 0.06, octR - 0.12, 0.24, 8), matOf(palette.plankAltMat), 0, 0.12, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(1.9, 2.25, 0.34, 8), matOf(palette.stoneMat), 0, GCR_H * 0.58, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(0.42, 0.62, 0.42, 8), matOf(palette.bronzeMat), 0, GCR_H - 0.14, 0, isPreview, 0, Math.PI / 8, 0);
      const hipLen = Math.hypot(octR, GCR_H);
      const hipTilt = Math.atan2(octR, GCR_H);
      for (let k = 0; k < 8; k++) {
        const az = Math.PI / 8 + (k * Math.PI) / 4;
        const hip = addMesh(root, getBox(0.14, hipLen * 0.96, 0.14), matOf(palette.ironMat), Math.sin(az) * (octR * 0.48), GCR_H * 0.52, Math.cos(az) * (octR * 0.48), isPreview);
        hip.rotation.order = 'YXZ';
        hip.rotation.set(-hipTilt, az, 0);
      }
    } else if (pieceId === 'roof_cupola_lantern') {
      const CUP_H = BUILDING_CUPOLA_ROOF_HEIGHT;
      addMesh(root, getCyl(1.18, 1.28, 0.32, 8), matOf(palette.stoneMat), 0, 0.16, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCyl(0.92, 0.92, 1.12, 8), matOf(palette.glassMat), 0, 0.88, 0, isPreview, 0, Math.PI / 8, 0, 'glassMat');
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        addMesh(root, getCyl(0.08, 0.09, 1.18, 6), matOf(palette.timberMat), Math.sin(a) * 1.02, 0.9, Math.cos(a) * 1.02, isPreview);
      }
      addMesh(root, getCyl(1.22, 1.12, 0.18, 8), matOf(palette.plankAltMat), 0, 1.52, 0, isPreview, 0, Math.PI / 8, 0);
      addMesh(root, getCone(1.26, CUP_H - 1.56, 8), matOf(palette.slateMat), 0, 1.58 + (CUP_H - 1.56) * 0.5, 0, isPreview, 0, Math.PI / 8, 0, 'slateMat');
      addMesh(root, getCyl(0.14, 0.2, 0.24, 8), matOf(palette.bronzeMat), 0, CUP_H - 0.08, 0, isPreview);
    } else if (pieceId === 'stair_tall_hall') {
      const steps = 12;
      const runD = 4.5;
      const halfD = runD * 0.5;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sy = t * TH;
        const sz = halfD - t * runD;
        addMesh(root, getBox(CELL - 0.18, 0.14, runD / steps + 0.08), matOf(i % 2 === 0 ? palette.plankMat : palette.plankAltMat), 0, sy, sz, isPreview);
        addMesh(root, getBox(CELL - 0.36, 0.12, runD / steps), matOf(palette.timberMat), 0, sy - 0.12, sz, isPreview);
      }
      const railLen = Math.hypot(runD, TH) + 0.16;
      const slopeAngle = Math.atan2(TH, runD);
      for (const side of [-1, 1]) {
        const rx = side * (HALF - 0.14);
        addMesh(root, getBox(0.16, 1.06, 0.16), matOf(palette.timberMat), rx, 0.53, halfD - 0.16, isPreview);
        addMesh(root, getBox(0.16, 1.06, 0.16), matOf(palette.timberMat), rx, TH + 0.53, -halfD + 0.16, isPreview);
        addMesh(root, getBox(0.12, 0.12, railLen), matOf(palette.plankAltMat), rx, TH * 0.5 + 0.94, 0, isPreview, slopeAngle, 0, 0);
        addMesh(root, getBox(0.14, 0.22, railLen), matOf(palette.timberMat), rx, TH * 0.5 - 0.04, 0, isPreview, slopeAngle, 0, 0);
      }
    } else if (pieceId === 'stair_ceremonial_wide') {
      const EF_H = BUILDING_ELEVATED_FOUNDATION_HEIGHT;
      const steps = 6;
      const runD = 2.4;
      const halfD = runD * 0.5;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sy = t * EF_H;
        const sz = halfD - t * runD;
        const w = CELL * 2 - 0.44 + (steps - 1 - i) * 0.08;
        addMesh(root, getBox(w, sy + 0.18, runD / steps + 0.06), matOf(i % 2 === 0 ? palette.stoneMat : palette.plankAltMat), 0, (sy - 0.14) * 0.5, sz, isPreview);
      }
      for (const side of [-1, 1]) {
        const rx = side * (CELL - 0.24);
        addMesh(root, getBox(0.46, EF_H + 0.55, 0.52), matOf(palette.stoneMat), rx, (EF_H + 0.55) * 0.5, -halfD + 0.28, isPreview);
        addMesh(root, getBox(0.46, 0.92, 0.52), matOf(palette.stoneMat), rx, 0.46, halfD - 0.26, isPreview);
        addMesh(root, getCyl(0.16, 0.2, 0.22, 8), matOf(palette.bronzeMat), rx, 1.02, halfD - 0.26, isPreview);
      }
    } else if (pieceId === 'stair_spiral_tall') {
      addMesh(root, getCyl(0.28, 0.34, MH + 0.1, 12), matOf(palette.stoneMat), 0, MH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      const steps = 24;
      for (let i = 0; i < steps; i++) {
        const a = (i / 12) * Math.PI * 2;
        const stepY = ((i + 0.5) / steps) * MH;
        const cx = Math.sin(a) * 0.86;
        const cz = Math.cos(a) * 0.86;
        addMesh(root, getBox(0.62, 0.14, 1.12), matOf(i % 2 === 0 ? palette.plankAltMat : palette.stoneMat), cx, stepY, cz, isPreview, 0, a, 0);
        if (i % 2 === 0) {
          addMesh(root, getBox(0.07, 0.92, 0.07), matOf(palette.ironMat), Math.sin(a) * 1.32, stepY + 0.44, Math.cos(a) * 1.32, isPreview);
        }
      }
    } else if (pieceId === 'machicolation_parapet') {
      const MACH_H = BUILDING_MACHICOLATION_HEIGHT;
      for (const cx of [-1.1, -0.36, 0.36, 1.1]) {
        addMesh(root, getBox(0.26, 0.42, 0.54), matOf(palette.plankAltMat), cx, 0.18, -0.06, isPreview);
      }
      addMesh(root, getBox(CELL, 0.48, 0.58), matOf(palette.stoneMat), 0, 0.58, -0.04, isPreview, 0, 0, 0, 'stoneMat');
      for (const mx of [-1.02, 0, 1.02]) {
        addMesh(root, getBox(0.68, 0.58, 0.34), matOf(palette.stoneMat), mx, 1.1, -0.14, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(root, getBox(0.74, 0.1, 0.4), matOf(palette.plankAltMat), mx, MACH_H - 0.05, -0.14, isPreview);
      }
    } else if (pieceId === 'gatehouse_arch_wide') {
      const wideArchGeo = buildGatehouseWideArchGeo();
      addMesh(root, wideArchGeo, matOf(palette.stoneMat), 0, 0, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (const side of [-1, 1]) {
        addMesh(root, getBox(1.16, 0.38, 1.14), matOf(palette.plankAltMat), side * 2.42, 0.19, 0, isPreview);
        addMesh(root, getCyl(0.18, 0.2, 2.25, 8), matOf(palette.plankAltMat), side * 1.88, 1.12, 0.46, isPreview);
        addMesh(root, getCyl(0.18, 0.2, 2.25, 8), matOf(palette.plankAltMat), side * 1.88, 1.12, -0.46, isPreview);
        addMesh(root, getBox(1.12, 0.24, 1.18), matOf(palette.plankAltMat), side * 2.42, 2.18, 0, isPreview);
      }
      addMesh(root, getBox(CELL * 2 + 0.04, 0.26, 1.18), matOf(palette.plankAltMat), 0, MH - 0.13, 0, isPreview);
      addMesh(root, getBox(0.42, 0.54, 1.14), matOf(palette.bronzeMat), 0, 4.18, 0, isPreview);
    } else if (pieceId === 'colonnade_arch_tall') {
      const archGeo = buildTallColonnadeArchGeo();
      addWallCornerPosts(root, matOf(palette.stoneMat), matOf(palette.stoneMat), 0.21, TH, isPreview);
      addMesh(root, archGeo, matOf(palette.stoneMat), 0, 0, 0, isPreview, 0, 0, 0, 'stoneMat');
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.36, 0.26, 0.48), matOf(palette.plankAltMat), side * 1.32, 0.13, 0, isPreview);
        addMesh(root, getBox(0.36, 0.18, 0.48), matOf(palette.plankAltMat), side * 1.32, 1.84, 0, isPreview);
      }
      addMesh(root, getBox(CELL, 0.2, 0.46), matOf(palette.plankAltMat), 0, TH - 0.1, 0, isPreview);
      addMesh(root, getBox(0.28, 0.32, 0.48), matOf(palette.bronzeMat), 0, 3.1, 0, isPreview);
    } else if (pieceId === 'pillar_monumental') {
      addMesh(root, getBox(0.76, 0.34, 0.76), matOf(palette.stoneMat), 0, 0.17, 0, isPreview);
      addMesh(root, getBox(0.64, 0.22, 0.64), matOf(palette.plankAltMat), 0, 0.45, 0, isPreview);
      addMesh(root, getCyl(0.26, 0.3, MH - 1.0, 8), matOf(palette.stoneMat), 0, 0.56 + (MH - 1.0) * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
      addMesh(root, getCyl(0.31, 0.31, 0.1, 8), matOf(palette.bronzeMat), 0, 2.6, 0, isPreview);
      addMesh(root, getCyl(0.38, 0.28, 0.24, 8), matOf(palette.plankAltMat), 0, MH - 0.34, 0, isPreview);
      addMesh(root, getBox(0.74, 0.22, 0.74), matOf(palette.stoneMat), 0, MH - 0.11, 0, isPreview);
    } else if (pieceId === 'vault_hammerbeam') {
      for (const side of [-1, 1]) {
        addMesh(root, getBox(0.26, 1.15, 0.34), matOf(palette.timberMat), side * (CELL - 0.22), 0.58, 0, isPreview);
        addMesh(root, getBox(1.25, 0.26, 0.34), matOf(palette.timberMat), side * (CELL - 0.78), 1.06, 0, isPreview);
        addMesh(root, getBox(0.2, 1.15, 0.28), matOf(palette.plankAltMat), side * (CELL - 0.85), 0.58, 0, isPreview, 0, 0, side * 0.62);
        addMesh(root, getBox(0.22, 1.1, 0.28), matOf(palette.timberMat), side * 1.15, 1.56, 0, isPreview);
        addMesh(root, getBox(0.24, 2.5, 0.32), matOf(palette.timberMat), side * 1.45, 1.65, 0, isPreview, 0, 0, side * 1.02);
      }
      addMesh(root, getBox(2.65, 0.24, 0.34), matOf(palette.timberMat), 0, 2.02, 0, isPreview);
      addMesh(root, getBox(0.26, 0.58, 0.38), matOf(palette.bronzeMat), 0, 1.72, 0, isPreview);
    } else if (pieceId === 'awning_wide') {
      addMesh(root, getBox(CELL * 2, 0.18, 0.24), matOf(palette.timberMat), 0, 0.94, 0.8, isPreview);
      addMesh(root, getBox(CELL * 2 - 0.06, 0.1, 1.85), matOf(palette.clothMat), 0, 0.56, -0.02, isPreview, -0.38, 0, 0, 'clothMat');
      addMesh(root, getBox(CELL * 2 - 0.06, 0.2, 0.07), matOf(palette.plasterMat), 0, 0.16, -0.88, isPreview, 0, 0, 0, 'plasterMat');
      for (const sx of [-2.6, -0.9, 0.9, 2.6]) {
        addMesh(root, getBox(0.12, 0.14, 1.75), matOf(palette.timberMat), sx, 0.5, -0.02, isPreview, -0.38, 0, 0);
      }
    } else if (pieceId === 'wall_connectable') {
      const state: ConnectableWallState = connectableWallState ?? {
        arms: [],
        topology: 'isolated',
        profile: 'normal',
        profileSpec: CONNECTABLE_WALL_PROFILE_SPECS.normal,
        perimeter: null,
        isFortifiedCorner: false,
        bastionLocalAngle: 0,
        inwardSignX: 1,
        inwardSignZ: 1,
        hasUpperWallTier: false,
        hasLowerWallTier: false,
        isFlushStraight: false,
        embeddedWallAngles: [],
        signature: 'isolated',
      };
      const stoneM = matOf(palette.stoneMat);
      const trimM = matOf(palette.plankAltMat);
      const slitM = matOf(palette.slateMat);
      const walkM = matOf(palette.walkwayStoneMat);
      const timberM = matOf(palette.timberMat);

      // Shared vertical datum so decks meet at exact y = 2.600m with zero step or Z-fighting
      const baseH = CONNECTABLE_WALL_BASE_HEIGHT; // 2.60m walkable wall-walk
      const topH = CONNECTABLE_WALL_TOTAL_HEIGHT; // 3.20m normal battlement crest
      const deckH = 0.12;
      const deckY = baseH - deckH * 0.5;
      const plinthH = 0.46;
      const dripH = 0.07;
      const stringY = 1.48;
      const corniceH = 0.14;
      const corniceY = baseH - deckH - corniceH * 0.5;

      const spec = state.profileSpec;
      const isFortified = state.profile !== 'normal';
      const isGrand3x3 = state.profile === 'fortified_3x3';
      const merlonLayout = state.perimeter
        ? getUniformSideMerlonLayout(state.perimeter.gridSize)
        : null;
      const nonPerimeterArms = state.arms.filter((a) => !a.isPerimeterArm);
      const hasSpurNearAngle = (localAng: number): boolean =>
        !shouldBuildPierSectorMerlon(localAng, nonPerimeterArms, state.embeddedWallAngles);

      // Recessed medieval crosslet arrow slit with beveled dressed-stone sill
      const addCrossletSlit = (
        parent: THREE.Object3D,
        x: number,
        y: number,
        faceZ: number,
        outSign: 1 | -1,
      ): void => {
        const slitZ = faceZ + outSign * 0.008;
        addMesh(parent, getBox(0.12, 0.72, 0.05), slitM, x, y, slitZ, isPreview, 0, 0, 0, 'slateMat');
        addMesh(parent, getBox(0.36, 0.1, 0.05), slitM, x, y + 0.09, slitZ, isPreview, 0, 0, 0, 'slateMat');
        addMesh(parent, getBox(0.34, 0.08, 0.12), trimM, x, y - 0.39, faceZ + outSign * 0.04, isPreview, 0, 0, 0, 'plankAltMat');
      };

      const addCrossletSlitX = (
        parent: THREE.Object3D,
        faceX: number,
        y: number,
        z: number,
        outSign: 1 | -1,
      ): void => {
        const slitX = faceX + outSign * 0.008;
        addMesh(parent, getBox(0.05, 0.72, 0.12), slitM, slitX, y, z, isPreview, 0, 0, 0, 'slateMat');
        addMesh(parent, getBox(0.05, 0.1, 0.36), slitM, slitX, y + 0.09, z, isPreview, 0, 0, 0, 'slateMat');
        addMesh(parent, getBox(0.12, 0.08, 0.34), trimM, faceX + outSign * 0.04, y - 0.39, z, isPreview, 0, 0, 0, 'plankAltMat');
      };

      // Normal-profile dimensions
      const thick = CONNECTABLE_WALL_ARM_THICKNESS; // 0.86m
      const pierFoot = CONNECTABLE_WALL_PIER_FOOTPRINT; // 0.98m
      const pierR = CONNECTABLE_WALL_PIER_RADIUS; // 0.54m
      const curbH = 0.22;
      const curbSillH = 0.05;
      const curbThick = 0.38;
      const merlonCapH = 0.08;
      const merlonBodyH = Math.max(0.18, topH - (baseH + curbH + curbSillH) - merlonCapH);
      const merlonBodyY = baseH + curbH + curbSillH + merlonBodyH * 0.5;
      const merlonCapY = baseH + curbH + curbSillH + merlonBodyH + merlonCapH * 0.5;

      if (isFortified && state.isFortifiedCorner && merlonLayout) {
        // Uniform flush 90° mitered medieval fortress corner (halfW === spec.wallThickness * 0.5)
        const halfW = spec.wallThickness * 0.5;
        const bSize = halfW * 2;
        const outT = spec.outerParapetThick;
        const inT = spec.innerParapetThick;
        const inSignX = state.inwardSignX;
        const inSignZ = state.inwardSignZ;
        const outSignX: 1 | -1 = inSignX === 1 ? -1 : 1;
        const outSignZ: 1 | -1 = inSignZ === 1 ? -1 : 1;
        const outBreastH = isGrand3x3 ? 0.54 : 0.48;
        const sillH = 0.06;
        const capH = 0.09;
        const outMerlonH = Math.max(0.24, spec.outerCrestHeight - (baseH + outBreastH + sillH) - capH);
        const inParapetH = spec.innerParapetHeight - baseH;
        const hasBasePlinth = !state.hasLowerWallTier;
        const coreH = baseH - deckH;
        const bodyH = hasBasePlinth ? coreH - plinthH : coreH;
        const bodyY = hasBasePlinth ? plinthH + bodyH * 0.5 : coreH * 0.5;

        const corner = new THREE.Group();
        corner.name = `FortifiedCorner_${state.profile}`;
        corner.rotation.y = state.bastionLocalAngle;

        const maxSkirt = state.arms.reduce((acc, arm) => Math.max(acc, arm.stepSkirtDepth), 0);
        if (maxSkirt > 0.02) {
          addMesh(corner, getBox(bSize + 0.24, maxSkirt, bSize + 0.24), stoneM, 0, -maxSkirt * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
        }

        // Unified solid stone corner shaft + flush stone flagstone wall-walk deck (exact y = 2.600)
        if (hasBasePlinth) {
          addMesh(corner, getBox(bSize, plinthH, bSize), stoneM, 0, plinthH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
        }
        addMesh(corner, getBox(bSize, bodyH, bSize), stoneM, 0, bodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
        addMesh(corner, getBox(bSize, deckH, bSize), walkM, 0, deckY, 0, isPreview, 0, 0, 0, 'walkwayStoneMat');

        // Helper for non-overlapping mitered exterior L-flanges (prevents coplanar overlap at shared corner)
        const addOuterLFlange = (
          proj: number,
          h: number,
          y: number,
          mat: THREE.Material,
          slot: keyof BuildingMaterialPalette,
        ): void => {
          const fullLen = bSize + proj;
          addMesh(corner, getBox(proj, h, fullLen), mat, outSignX * (halfW + proj * 0.5), y, outSignZ * (proj * 0.5), isPreview, 0, 0, 0, slot);
          addMesh(corner, getBox(bSize, h, proj), mat, 0, y, outSignZ * (halfW + proj * 0.5), isPreview, 0, 0, 0, slot);
        };

        if (hasBasePlinth) {
          const effPlinthH = state.hasUpperWallTier ? plinthH + 0.2 : plinthH;
          addOuterLFlange(0.16, effPlinthH, effPlinthH * 0.5, stoneM, 'stoneMat');
          addOuterLFlange(0.11, dripH, effPlinthH + dripH * 0.5, trimM, 'plankAltMat');
        }

        // Mid-height horizontal dressed-stone string course and cantilevered outer cornice
        addOuterLFlange(0.08, 0.12, stringY, trimM, 'plankAltMat');
        addOuterLFlange(0.13, corniceH, corniceY, trimM, 'plankAltMat');

        // Projecting outer cornice corbel brackets along both exterior corner faces
        const corbelOffsets = isGrand3x3
          ? [-halfW + 0.42, 0, halfW - 0.42]
          : [-halfW + 0.44, halfW - 0.44];
        for (const off of corbelOffsets) {
          addMesh(corner, getBox(0.16, 0.24, 0.17), trimM, outSignX * (halfW + 0.065), corniceY - corniceH * 0.5 - 0.11, off, isPreview, 0, 0, 0, 'plankAltMat');
          addMesh(corner, getBox(0.17, 0.24, 0.16), trimM, off, corniceY - corniceH * 0.5 - 0.11, outSignZ * (halfW + 0.065), isPreview, 0, 0, 0, 'plankAltMat');
        }

        // Subtle outer corner vertex dressed quoin column + alternating bossed ashlar quoins
        const qSize = 0.34;
        const qOff = halfW - qSize * 0.5 + 0.03;
        addMesh(corner, getBox(qSize, bodyH, qSize), trimM, outSignX * qOff, bodyY, outSignZ * qOff, isPreview, 0, 0, 0, 'plankAltMat');
        for (const qy of [0.76, 1.18, 1.8, 2.18]) {
          addMesh(corner, getBox(qSize + 0.06, 0.2, qSize + 0.06), trimM, outSignX * (qOff + 0.005), qy, outSignZ * (qOff + 0.005), isPreview, 0, 0, 0, 'plankAltMat');
        }

        // Subtle inner corner courtyard trim & warm timber ledger notch
        addMesh(corner, getBox(inT + 0.1, corniceH, inT + 0.1), trimM, inSignX * (halfW - inT * 0.5 + 0.02), corniceY, inSignZ * (halfW - inT * 0.5 + 0.02), isPreview, 0, 0, 0, 'plankAltMat');

        // Recessed medieval crosslet arrow slits on grand 3x3 exterior corner faces
        const outXAngle = state.bastionLocalAngle + (outSignX > 0 ? 0 : Math.PI);
        const outZAngle = state.bastionLocalAngle + (outSignZ > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
        const openOutX = hasSpurNearAngle(outXAngle);
        const openOutZ = hasSpurNearAngle(outZAngle);
        if (isGrand3x3) {
          if (!openOutX) addCrossletSlitX(corner, outSignX * halfW, 1.96, 0, outSignX);
          if (!openOutZ) addCrossletSlit(corner, 0, 1.96, outSignZ * halfW, outSignZ);
        }

        if (!state.hasUpperWallTier) {
          const outFaceX = outSignX * (halfW - outT * 0.5);
          const outFaceZ = outSignZ * (halfW - outT * 0.5);
          const gapHalf = 0.44;
          const sillY = baseH + outBreastH + sillH * 0.5;

          const addBreastSegmentX = (z0: number, z1: number): void => {
            const segLen = z1 - z0;
            if (segLen <= 0.04) return;
            const cz = (z0 + z1) * 0.5;
            addMesh(corner, getBox(outT, outBreastH, segLen), stoneM, outFaceX, baseH + outBreastH * 0.5, cz, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(corner, getBox(outT + 0.06, sillH, segLen), trimM, outFaceX, sillY, cz, isPreview, 0, 0, 0, 'plankAltMat');
          };
          const addBreastSegmentZ = (x0: number, x1: number): void => {
            const segLen = x1 - x0;
            if (segLen <= 0.04) return;
            const cx = (x0 + x1) * 0.5;
            addMesh(corner, getBox(segLen, outBreastH, outT), stoneM, cx, baseH + outBreastH * 0.5, outFaceZ, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(corner, getBox(segLen, sillH, outT + 0.06), trimM, cx, sillY, outFaceZ, isPreview, 0, 0, 0, 'plankAltMat');
          };

          // Outer X breastwork (full bSize span, split cleanly if a spur exits through it)
          if (openOutX) {
            addBreastSegmentX(-halfW, -gapHalf);
            addBreastSegmentX(gapHalf, halfW);
          } else {
            addBreastSegmentX(-halfW, halfW);
          }
          // Outer Z breastwork (trimmed by outT at the shared corner miter)
          const zMinX = outSignX < 0 ? -halfW + outT : -halfW;
          const zMaxX = outSignX > 0 ? halfW - outT : halfW;
          if (openOutZ) {
            addBreastSegmentZ(zMinX, Math.min(zMaxX, -gapHalf));
            addBreastSegmentZ(Math.max(zMinX, gapHalf), zMaxX);
          } else {
            addBreastSegmentZ(zMinX, zMaxX);
          }

          // Single authoritative wrap-around square corner merlon flush with both outer facades
          const mW = merlonLayout.merlonWidth;
          const cMerlonX = outSignX * (halfW - mW * 0.5);
          const cMerlonZ = outSignZ * (halfW - mW * 0.5);
          const mY = baseH + outBreastH + sillH + outMerlonH * 0.5;
          const cY = baseH + outBreastH + sillH + outMerlonH + capH * 0.5;
          addMesh(corner, getBox(mW, outMerlonH, mW), stoneM, cMerlonX, mY, cMerlonZ, isPreview, 0, 0, 0, 'stoneMat');
          addMesh(corner, getBox(mW + 0.08, capH, mW + 0.08), trimM, cMerlonX, cY, cMerlonZ, isPreview, 0, 0, 0, 'plankAltMat');

          // Flush inT × inT inner courtyard corner parapet miter with flat overhanging stone coping
          const inCornerX = inSignX * (halfW - inT * 0.5);
          const inCornerZ = inSignZ * (halfW - inT * 0.5);
          const inBodyH = Math.max(0.18, inParapetH - 0.07);
          addMesh(corner, getBox(inT, inBodyH, inT), stoneM, inCornerX, baseH + inBodyH * 0.5, inCornerZ, isPreview, 0, 0, 0, 'stoneMat');
          addMesh(corner, getBox(inT + 0.06, 0.07, inT + 0.06), trimM, inCornerX, baseH + inParapetH - 0.035, inCornerZ, isPreview, 0, 0, 0, 'plankAltMat');
        }

        root.add(corner);
      } else if (isFortified) {
        // Flush fortified straight/junction node: optional exterior/courtyard relieving pilasters for 3x3
        const permArm = state.arms.find((a) => a.isPerimeterArm);
        if (permArm) {
          const halfW = spec.wallThickness * 0.5;
          const outS = permArm.outwardSide;
          const inS: 1 | -1 = outS === 1 ? -1 : 1;
          const coreH = baseH - deckH;
          const bodyH = state.hasLowerWallTier ? coreH : coreH - plinthH;
          const bodyY = state.hasLowerWallTier ? coreH * 0.5 : plinthH + bodyH * 0.5;
          const alignGroup = new THREE.Group();
          alignGroup.name = `FortifiedStraightDetail_${state.profile}`;
          alignGroup.rotation.y = permArm.localAngle;
          if (!permArm.openOuterAtOrigin) {
            if (isGrand3x3) {
              addMesh(alignGroup, getBox(0.32, bodyH, 0.12), trimM, 0, bodyY, outS * (halfW + 0.05), isPreview, 0, 0, 0, 'plankAltMat');
            } else {
              addCrossletSlit(alignGroup, 0, 1.96, outS * halfW, outS);
            }
          }
          if (!permArm.openInnerAtOrigin && isGrand3x3) {
            addMesh(alignGroup, getBox(0.28, bodyH, 0.08), trimM, 0, bodyY, inS * (halfW + 0.03), isPreview, 0, 0, 0, 'plankAltMat');
          }
          root.add(alignGroup);
        }
      } else if (state.isFlushStraight && state.arms.length === 2) {
        // Seamless uninterrupted normal medieval curtain-wall node for flat 180° runs
        const alignGroup = new THREE.Group();
        alignGroup.name = 'ConnectableWallStraightCore';
        alignGroup.rotation.y = state.arms[0].localAngle;
        for (const side of [-1, 1] as const) {
          addCrossletSlit(alignGroup, 0, 1.96, side * (thick * 0.5), side);
        }
        if (!state.hasUpperWallTier) {
          addMesh(alignGroup, getBox(0.56, merlonBodyH, curbThick), stoneM, 0, merlonBodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
          addMesh(alignGroup, getBox(0.64, merlonCapH, curbThick + 0.08), trimM, 0, merlonCapY, 0, isPreview, 0, 0, 0, 'plankAltMat');
        }
        root.add(alignGroup);
      } else {
        // Dressed medieval stone pier: octagonal drum for angled/hub bends, chamfered square with quoins otherwise
        const isOctagonal = state.topology === 'angled' || state.topology === 'hub';
        const hasBasePlinth = !state.hasLowerWallTier;
        const effPlinthH = hasBasePlinth ? (state.hasUpperWallTier ? plinthH + 0.22 : plinthH) : 0;
        const coreH = baseH - deckH;
        const bodyH = coreH - effPlinthH;
        const bodyY = effPlinthH + bodyH * 0.5;
        const maxSkirt = state.arms.reduce((acc, arm) => Math.max(acc, arm.stepSkirtDepth), 0);

        if (isOctagonal) {
          const octRot = Math.PI / 8;
          if (maxSkirt > 0.02) {
            addMesh(root, getCyl(pierR + 0.08, pierR + 0.14, maxSkirt, 8), stoneM, 0, -maxSkirt * 0.5, 0, isPreview, 0, octRot, 0, 'stoneMat');
          }
          if (hasBasePlinth) {
            addMesh(root, getCyl(pierR + 0.04, pierR + 0.11, effPlinthH, 8), stoneM, 0, effPlinthH * 0.5, 0, isPreview, 0, octRot, 0, 'stoneMat');
            addMesh(root, getCyl(pierR + 0.07, pierR + 0.05, dripH, 8), trimM, 0, effPlinthH + dripH * 0.5, 0, isPreview, 0, octRot, 0, 'plankAltMat');
          }
          addMesh(root, getCyl(pierR, pierR + 0.015, bodyH, 8), stoneM, 0, bodyY, 0, isPreview, 0, octRot, 0, 'stoneMat');
          addMesh(root, getCyl(pierR + 0.055, pierR + 0.055, 0.12, 8), trimM, 0, stringY, 0, isPreview, 0, octRot, 0, 'plankAltMat');
          addMesh(root, getCyl(pierR + 0.1, pierR + 0.045, corniceH, 8), trimM, 0, corniceY, 0, isPreview, 0, octRot, 0, 'plankAltMat');
          addMesh(root, getCyl(pierR + 0.01, pierR + 0.01, deckH, 8), walkM, 0, deckY, 0, isPreview, 0, octRot, 0, 'walkwayStoneMat');

          if (!state.hasUpperWallTier) {
            const capR = 0.36;
            const baseCapH = curbH + curbSillH;
            addMesh(root, getCyl(capR + 0.08, capR + 0.1, baseCapH, 8), stoneM, 0, baseH + baseCapH * 0.5, 0, isPreview, 0, octRot, 0, 'stoneMat');
            addMesh(root, getCyl(capR, capR + 0.02, merlonBodyH, 8), stoneM, 0, merlonBodyY, 0, isPreview, 0, octRot, 0, 'stoneMat');
            addMesh(root, getCyl(capR + 0.07, capR + 0.03, merlonCapH, 8), trimM, 0, merlonCapY, 0, isPreview, 0, octRot, 0, 'plankAltMat');
          }
        } else {
          if (maxSkirt > 0.02) {
            addMesh(root, getBox(pierFoot + 0.22, maxSkirt, pierFoot + 0.22), stoneM, 0, -maxSkirt * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
          }
          if (hasBasePlinth) {
            addMesh(root, getBox(pierFoot + 0.2, effPlinthH, pierFoot + 0.2), stoneM, 0, effPlinthH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(root, getBox(pierFoot + 0.14, dripH, pierFoot + 0.14), trimM, 0, effPlinthH + dripH * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }
          addMesh(root, getBox(pierFoot, bodyH, pierFoot), stoneM, 0, bodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
          // Subtle dressed vertical corner quoins framing the pier edges
          const qOff = pierFoot * 0.5 - 0.08;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              addMesh(root, getBox(0.2, bodyH, 0.2), trimM, sx * qOff, bodyY, sz * qOff, isPreview, 0, 0, 0, 'plankAltMat');
            }
          }
          addMesh(root, getBox(pierFoot + 0.1, 0.12, pierFoot + 0.1), trimM, 0, stringY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          addMesh(root, getBox(pierFoot + 0.18, corniceH, pierFoot + 0.18), trimM, 0, corniceY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          // Small cardinal corbels beneath pier cornice collar
          const pCorbY = corniceY - corniceH * 0.5 - 0.1;
          for (const side of [-1, 1]) {
            addMesh(root, getBox(0.16, 0.2, 0.12), trimM, 0, pCorbY, side * (pierFoot * 0.5 + 0.045), isPreview, 0, 0, 0, 'plankAltMat');
            addMesh(root, getBox(0.12, 0.2, 0.16), trimM, side * (pierFoot * 0.5 + 0.045), pCorbY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }
          addMesh(root, getBox(pierFoot, deckH, pierFoot), walkM, 0, deckY, 0, isPreview, 0, 0, 0, 'walkwayStoneMat');

          if (!state.hasUpperWallTier) {
            const isTerminal = state.topology === 'isolated' || state.topology === 'end';
            const turretBase = isTerminal ? pierFoot * 0.72 : 0.6;
            const turretCapW = isTerminal ? pierFoot * 0.58 : 0.48;
            addMesh(root, getBox(turretBase, curbH, turretBase), stoneM, 0, baseH + curbH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(root, getBox(turretBase + 0.06, curbSillH, turretBase + 0.06), trimM, 0, baseH + curbH + curbSillH * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');
            addMesh(root, getBox(turretCapW, merlonBodyH, turretCapW), stoneM, 0, merlonBodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(root, getBox(turretCapW + 0.1, merlonCapH, turretCapW + 0.1), trimM, 0, merlonCapY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }
        }
      }

      // Dynamic directional masonry arms (wide fortified curtain for active 2x2/3x3 perimeter edges, normal otherwise)
      for (let i = 0; i < state.arms.length; i++) {
        const arm = state.arms[i];
        const isWideArm = arm.isPerimeterArm && isFortified;
        const armStartX = state.isFortifiedCorner
          ? spec.bastionHalf
          : isWideArm || state.isFlushStraight
            ? 0
            : 0.28;
        const len = arm.halfSpan - armStartX;
        if (len <= 0.03) continue;
        const midX = armStartX + len * 0.5;
        const armGroup = new THREE.Group();
        armGroup.name = isWideArm ? `FortifiedWallArm_${i}` : `ConnectableWallArm_${i}`;
        armGroup.rotation.y = arm.localAngle;

        if (isWideArm) {
          const wThick = spec.wallThickness;
          const halfW = wThick * 0.5;
          const outS = arm.outwardSide;
          const inS: 1 | -1 = outS === 1 ? -1 : 1;
          const outT = spec.outerParapetThick;
          const inT = spec.innerParapetThick;
          const outBreastH = isGrand3x3 ? 0.54 : 0.48;
          const sillH = 0.06;
          const capH = 0.09;
          const outMerlonH = Math.max(0.24, spec.outerCrestHeight - (baseH + outBreastH + sillH) - capH);
          const inParapetH = spec.innerParapetHeight - baseH;
          const hasBasePlinth = !state.hasLowerWallTier;
          const effPlinthH = hasBasePlinth ? (state.hasUpperWallTier ? plinthH + 0.2 : plinthH) : 0;
          const coreH = baseH - deckH;
          const bodyH = coreH - effPlinthH;
          const bodyY = effPlinthH + bodyH * 0.5;

          if (arm.stepSkirtDepth > 0.02) {
            addMesh(armGroup, getBox(len, arm.stepSkirtDepth, wThick + 0.24), stoneM, midX, -arm.stepSkirtDepth * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
          }

          // Unified solid stone curtain wall mass + exact flush flagstone wall-walk deck (y = 2.600)
          if (hasBasePlinth) {
            addMesh(armGroup, getBox(len, effPlinthH, wThick), stoneM, midX, effPlinthH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            // Outer battered plinth + drip belt
            addMesh(armGroup, getBox(len, effPlinthH, 0.16), stoneM, midX, effPlinthH * 0.5, outS * (halfW + 0.08), isPreview, 0, 0, 0, 'stoneMat');
            addMesh(armGroup, getBox(len, dripH, 0.11), trimM, midX, effPlinthH + dripH * 0.5, outS * (halfW + 0.055), isPreview, 0, 0, 0, 'plankAltMat');
            // Inner courtyard stone footing
            addMesh(armGroup, getBox(len, effPlinthH - 0.08, 0.08), stoneM, midX, (effPlinthH - 0.08) * 0.5, inS * (halfW + 0.04), isPreview, 0, 0, 0, 'stoneMat');
          }
          addMesh(armGroup, getBox(len, bodyH, wThick), stoneM, midX, bodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
          addMesh(armGroup, getBox(len, deckH, wThick), walkM, midX, deckY, 0, isPreview, 0, 0, 0, 'walkwayStoneMat');

          // Outer horizontal string course & cantilevered cornice
          addMesh(armGroup, getBox(len, 0.12, 0.08), trimM, midX, stringY, outS * (halfW + 0.04), isPreview, 0, 0, 0, 'plankAltMat');
          addMesh(armGroup, getBox(len, corniceH, 0.13), trimM, midX, corniceY, outS * (halfW + 0.065), isPreview, 0, 0, 0, 'plankAltMat');

          // Inner courtyard horizontal timber ledger beam, cornice, and grand 3x3 wooden knee braces
          const ledgerY = corniceY - corniceH * 0.5 - 0.07;
          addMesh(armGroup, getBox(len, 0.14, 0.11), timberM, midX, ledgerY, inS * (halfW + 0.045), isPreview, 0, 0, 0, 'timberMat');
          addMesh(armGroup, getBox(len, corniceH, 0.08), trimM, midX, corniceY, inS * (halfW + 0.04), isPreview, 0, 0, 0, 'plankAltMat');
          if (isGrand3x3 && len >= 0.9) {
            const braceX = midX;
            addMesh(armGroup, getBox(0.12, 0.54, 0.11), timberM, braceX, ledgerY - 0.24, inS * (halfW + 0.14), isPreview, -inS * 0.52, 0, 0, 'timberMat');
          }

          // Projecting outer corbel brackets beneath the cantilevered cornice
          if (len >= 0.42) {
            const corbelXs = len >= 1.1 ? [armStartX + 0.36, arm.halfSpan - 0.36] : [midX];
            for (const cx of corbelXs) {
              addMesh(armGroup, getBox(0.17, 0.24, 0.16), trimM, cx, corniceY - corniceH * 0.5 - 0.11, outS * (halfW + 0.065), isPreview, 0, 0, 0, 'plankAltMat');
            }
          }

          // Centered bay crosslet arrow slit on grand 3x3 wide straight arms
          if (isGrand3x3 && !state.isFortifiedCorner && len >= 1.1) {
            addCrossletSlit(armGroup, midX + 0.1, 1.96, outS * halfW, outS);
          }

          if (!state.hasUpperWallTier && merlonLayout) {
            const outParapetZ = outS * (halfW - outT * 0.5);
            const inParapetZ = inS * (halfW - inT * 0.5);
            const gapHalf = 0.44;

            // Outer defensive breastwork + beveled sill (respecting spur opening at origin)
            const outStart = arm.openOuterAtOrigin ? Math.max(armStartX, gapHalf) : armStartX;
            const outLen = arm.halfSpan - outStart;
            if (outLen > 0.04) {
              const outMid = outStart + outLen * 0.5;
              addMesh(armGroup, getBox(outLen, outBreastH, outT), stoneM, outMid, baseH + outBreastH * 0.5, outParapetZ, isPreview, 0, 0, 0, 'stoneMat');
              addMesh(armGroup, getBox(outLen, sillH, outT + 0.06), trimM, outMid, baseH + outBreastH + sillH * 0.5, outParapetZ, isPreview, 0, 0, 0, 'plankAltMat');
            }

            // Low inner courtyard safety parapet + overhanging flat stone coping
            const inStart = arm.openInnerAtOrigin ? Math.max(armStartX, gapHalf) : armStartX;
            const inLen = arm.halfSpan - inStart;
            if (inLen > 0.04) {
              const inMid = inStart + inLen * 0.5;
              const inBodyH = Math.max(0.18, inParapetH - 0.07);
              addMesh(armGroup, getBox(inLen, inBodyH, inT), stoneM, inMid, baseH + inBodyH * 0.5, inParapetZ, isPreview, 0, 0, 0, 'stoneMat');
              addMesh(armGroup, getBox(inLen, 0.07, inT + 0.06), trimM, inMid, baseH + inParapetH - 0.035, inParapetZ, isPreview, 0, 0, 0, 'plankAltMat');
            }

            // Uniformly spaced exterior merlons strictly owned by this arm half-span
            const mW = merlonLayout.merlonWidth;
            const mY = baseH + outBreastH + sillH + outMerlonH * 0.5;
            const cY = baseH + outBreastH + sillH + outMerlonH + capH * 0.5;
            for (const mX of arm.merlonLocalXs) {
              if (arm.openOuterAtOrigin && mX < gapHalf + mW * 0.5 - 0.02) continue;
              addMesh(armGroup, getBox(mW, outMerlonH, outT + 0.02), stoneM, mX, mY, outParapetZ, isPreview, 0, 0, 0, 'stoneMat');
              addMesh(armGroup, getBox(mW + 0.07, capH, outT + 0.08), trimM, mX, cY, outParapetZ, isPreview, 0, 0, 0, 'plankAltMat');
            }
          }
        } else {
          // Normal-thickness modular medieval curtain arm (also used for spurs, Burgo 2-tier runs, and conventional-wall transitions)
          const hasBasePlinth = !state.hasLowerWallTier;
          const effPlinthH = hasBasePlinth ? (state.hasUpperWallTier ? plinthH + 0.22 : plinthH) : 0;
          const coreH = baseH - deckH;
          const bodyH = coreH - effPlinthH;
          const bodyY = effPlinthH + bodyH * 0.5;
          const merlonStartX = state.isFlushStraight ? 0.52 : pierFoot * 0.5 + 0.08;

          if (arm.stepSkirtDepth > 0.02) {
            addMesh(armGroup, getBox(len, arm.stepSkirtDepth, thick + 0.2), stoneM, midX, -arm.stepSkirtDepth * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(armGroup, getBox(0.14, baseH, thick + 0.06), trimM, arm.halfSpan - 0.07, baseH * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }

          if (hasBasePlinth) {
            addMesh(armGroup, getBox(len, effPlinthH, thick + 0.2), stoneM, midX, effPlinthH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(armGroup, getBox(len, dripH, thick + 0.14), trimM, midX, effPlinthH + dripH * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }
          addMesh(armGroup, getBox(len, bodyH, thick), stoneM, midX, bodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
          addMesh(armGroup, getBox(len, 0.11, thick + 0.09), trimM, midX, stringY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          addMesh(armGroup, getBox(len, corniceH, thick + 0.16), trimM, midX, corniceY, 0, isPreview, 0, 0, 0, 'plankAltMat');
          addMesh(armGroup, getBox(len, deckH, thick), walkM, midX, deckY, 0, isPreview, 0, 0, 0, 'walkwayStoneMat');

          // Projecting corbel brackets supporting the cantilevered cornice on both faces
          const corbelStart = merlonStartX + 0.14;
          if (arm.halfSpan - corbelStart >= 0.22) {
            const corbelXs =
              arm.halfSpan - corbelStart >= 0.58
                ? [corbelStart, arm.halfSpan - 0.22]
                : [(corbelStart + arm.halfSpan) * 0.5];
            for (const cx of corbelXs) {
              for (const side of [-1, 1]) {
                addMesh(armGroup, getBox(0.15, 0.22, 0.13), trimM, cx, corniceY - corniceH * 0.5 - 0.1, side * (thick * 0.5 + 0.05), isPreview, 0, 0, 0, 'plankAltMat');
              }
            }
          }

          // Crosslet arrow slit on non-flush arms long enough to carry a recessed embrasure cleanly
          if (!state.isFlushStraight && arm.halfSpan - merlonStartX >= 0.62) {
            const slitX = (merlonStartX + arm.halfSpan) * 0.5;
            for (const side of [-1, 1] as const) {
              addCrossletSlit(armGroup, slitX, 1.96, side * (thick * 0.5), side);
            }
          }

          // End stone collar pilaster when abutting a conventional wall for crisp architectural transition
          if (arm.kind === 'conventional_wall') {
            addMesh(armGroup, getBox(0.22, baseH + (state.hasUpperWallTier ? 0 : curbH), thick + 0.1), trimM, arm.halfSpan - 0.11, (baseH + (state.hasUpperWallTier ? 0 : curbH)) * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');
          }

          // Single authoritative centered medieval battlement parapet (omitted on lower story of 2-tier stacks)
          if (!state.hasUpperWallTier) {
            addMesh(armGroup, getBox(len, curbH, curbThick), stoneM, midX, baseH + curbH * 0.5, 0, isPreview, 0, 0, 0, 'stoneMat');
            addMesh(armGroup, getBox(len, curbSillH, curbThick + 0.06), trimM, midX, baseH + curbH + curbSillH * 0.5, 0, isPreview, 0, 0, 0, 'plankAltMat');

            const availMerlonLen = arm.halfSpan - merlonStartX;
            if (availMerlonLen >= 0.44) {
              const merlonW = state.isFlushStraight ? 0.54 : Math.min(0.5, availMerlonLen - 0.14);
              const merlonX = state.isFlushStraight
                ? Math.min(1.06, arm.halfSpan - merlonW * 0.5 - 0.12)
                : merlonStartX + availMerlonLen * 0.52;
              addMesh(armGroup, getBox(merlonW, merlonBodyH, curbThick), stoneM, merlonX, merlonBodyY, 0, isPreview, 0, 0, 0, 'stoneMat');
              addMesh(armGroup, getBox(merlonW + 0.08, merlonCapH, curbThick + 0.08), trimM, merlonX, merlonCapY, 0, isPreview, 0, 0, 0, 'plankAltMat');
            }
          }
        }

        root.add(armGroup);
      }
      root.userData.connectableWallSignature = state.signature;
      root.userData.connectableWallProfile = state.profile;
    } else if (pieceId === 'chest_storage') {
      // Oak storage chest with arched lid, forged iron straps, corner plates & brass clasp
      addMesh(root, getBox(1.18, 0.48, 0.74), matOf(palette.plankMat), 0, 0.26, 0, isPreview, 0, 0, 0, 'plankMat');
      addMesh(root, getBox(1.22, 0.08, 0.78), matOf(palette.timberMat), 0, 0.04, 0, isPreview, 0, 0, 0, 'timberMat');
      // Curved arched lid built with cylinder half-profile + side caps
      addMesh(root, getCyl(0.37, 0.37, 1.18, 12), matOf(palette.plankAltMat), 0, 0.5, 0, isPreview, 0, 0, Math.PI * 0.5, 'plankAltMat');
      addMesh(root, getBox(1.2, 0.07, 0.76), matOf(palette.timberMat), 0, 0.5, 0, isPreview, 0, 0, 0, 'timberMat');
      for (const sx of [-0.44, 0, 0.44]) {
        addMesh(root, getBox(0.075, 0.52, 0.77), matOf(palette.ironMat), sx, 0.26, 0, isPreview, 0, 0, 0, 'ironMat');
        addMesh(root, getCyl(0.39, 0.39, 0.075, 12), matOf(palette.ironMat), sx, 0.5, 0, isPreview, 0, 0, Math.PI * 0.5, 'ironMat');
      }
      // Front brass lock plate
      addMesh(root, getBox(0.18, 0.2, 0.06), matOf(palette.bronzeMat), 0, 0.45, 0.39, isPreview, 0, 0, 0, 'bronzeMat');
    } else if (pieceId === 'bed_camp') {
      // Timber camp bed with headboard, slatted base, woven mattress, pillow & blanket
      for (const sx of [-0.56, 0.56]) {
        for (const sz of [-0.98, 0.98]) {
          const postH = sz < 0 ? 0.78 : 0.54;
          addMesh(root, getBox(0.11, postH, 0.11), matOf(palette.timberMat), sx, postH * 0.5, sz, isPreview, 0, 0, 0, 'timberMat');
        }
      }
      addMesh(root, getBox(1.18, 0.36, 0.1), matOf(palette.plankAltMat), 0, 0.54, -0.98, isPreview, 0, 0, 0, 'plankAltMat');
      addMesh(root, getBox(1.2, 0.14, 2.02), matOf(palette.timberMat), 0, 0.24, 0, isPreview, 0, 0, 0, 'timberMat');
      addMesh(root, getBox(1.06, 0.18, 1.84), matOf(palette.plasterMat), 0, 0.39, 0.02, isPreview, 0, 0, 0, 'plasterMat');
      addMesh(root, getBox(0.92, 0.11, 0.38), matOf(palette.plasterMat), 0, 0.53, -0.66, isPreview, 0.08, 0, 0, 'plasterMat');
      addMesh(root, getBox(1.1, 0.21, 1.24), matOf(palette.clothMat), 0, 0.41, 0.33, isPreview, 0, 0, 0, 'clothMat');
    } else if (STATION_PIECE_TO_TYPE[pieceId]) {
      const stationType = STATION_PIECE_TO_TYPE[pieceId]!;
      const stPalette = getOrCreateStationPalette(false);
      const built = buildCraftingStationStructureGroup(stationType, stPalette, trackGeo);
      const stationEntries = Object.entries(stPalette) as [keyof CraftingStationPalette, THREE.Material][];
      while (built.group.children.length > 0) {
        const ch = built.group.children[0];
        built.group.remove(ch);
        ch.traverse((sub) => {
          const mesh = sub as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (isPreview) {
            mesh.material = previewFreeMat;
          } else {
            const matched = stationEntries.find(([, mat]) => mat === mesh.material);
            if (matched) {
              mesh.userData.stationMatSlot = matched[0];
            }
          }
          mesh.castShadow = !isPreview;
          mesh.receiveShadow = !isPreview;
        });
        root.add(ch);
      }
      if (built.group.userData.flameMeshes) {
        root.userData.flameMeshes = built.group.userData.flameMeshes;
      }
      root.userData.isStationGroup = true;
    }

    // Store palette keys & material slot references for shared fast highlighting
    root.userData.buildingPalette = palette;
    root.userData.buildingTier = tier;
    root.userData.buildingAccentHex = culturalAccentHex;
    root.userData.isPreview = isPreview;
    if (isPreview) {
      const multiFp = BUILDING_PIECES[pieceId].multiAnchorFootprint;
      if (multiFp && multiFp.anchors.length >= 2) {
        const ringGeo = trackGeo(new THREE.RingGeometry(0.24, 0.36, 20));
        ringGeo.rotateX(-Math.PI * 0.5);
        const coreGeo = trackGeo(new THREE.SphereGeometry(0.14, 12, 10));
        multiFp.anchors.forEach((anchor, idx) => {
          const ring = new THREE.Mesh(ringGeo, previewAnchorInvalidMat);
          ring.position.set(anchor.x, anchor.y + 0.08, anchor.z);
          ring.renderOrder = 10;
          ring.userData.isAnchorMarker = true;
          ring.userData.anchorIndex = idx;
          root.add(ring);

          const orb = new THREE.Mesh(coreGeo, previewAnchorInvalidMat);
          orb.position.set(anchor.x, anchor.y + 0.22, anchor.z);
          orb.renderOrder = 10;
          orb.userData.isAnchorMarker = true;
          orb.userData.anchorIndex = idx;
          root.add(orb);
        });
      }
    }
    if (!isPreview && !isDynamicConnectableWall && !root.userData.isStationGroup) {
      bakeDirectMeshChildren(root, cachedPieceKey, palette, false);
      const hinge = root.getObjectByName('DoorHinge');
      if (hinge) {
        bakeDirectMeshChildren(hinge, `piece:${pieceId}:hinge`, palette, false);
      }
      const hingeL = root.getObjectByName('DoorHingeLeft');
      if (hingeL) {
        bakeDirectMeshChildren(hingeL, `piece:${pieceId}:hingeL`, palette, false);
      }
      const hingeR = root.getObjectByName('DoorHingeRight');
      if (hingeR) {
        bakeDirectMeshChildren(hingeR, `piece:${pieceId}:hingeR`, palette, false);
      }
      const lift = root.getObjectByName('DoorLift');
      if (lift) {
        bakeDirectMeshChildren(lift, `piece:${pieceId}:lift`, palette, false);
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
      // Modular cobbled street slab anchored down -1.1m with subtle flush masonry borders
      addMesh(root, getBox(2.58, 1.18, 3.16), p.stoneMat, 0, -0.52, 0, false);
      addMesh(root, getBox(0.2, 0.1, 3.14), p.stoneMat, -1.24, 0.05, 0, false);
      addMesh(root, getBox(0.2, 0.1, 3.14), p.stoneMat, 1.24, 0.05, 0, false);
      // Alternating stone pavers on surface
      for (let row = -1; row <= 1; row++) {
        addMesh(root, getBox(0.95, 0.06, 0.84), p.plankMat, -0.5, 0.08, row * 1.0, false);
        addMesh(root, getBox(0.95, 0.06, 0.84), p.stoneMat, 0.5, 0.08, row * 1.0 + 0.1, false);
      }
    } else if (kind === 'cobble_tile') {
      // Curb-free 3.12m x 3.12m seamless cobblestone plaza/pocket paver with deep skirt
      addMesh(root, getBox(3.12, 1.18, 3.12), p.stoneMat, 0, -0.52, 0, false);
      for (let rx = -1; rx <= 1; rx++) {
        for (let rz = -1; rz <= 1; rz++) {
          const mat = (rx + rz) % 2 === 0 ? p.plankMat : p.stoneMat;
          addMesh(root, getBox(0.94, 0.06, 0.94), mat, rx * 1.01, 0.08, rz * 1.01, false);
        }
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
    } else if (kind === 'city_stair_stone') {
      // Wide stone staircase ascending from +Z (y=0) to -Z (y=1.15m), deep skirt under slope
      addMesh(root, getBox(3.15, 2.8, 3.3), p.stoneMat, 0, -1.35, 0, false);
      const steps = 6;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const stepH = 0.2 + i * 0.19;
        const sz = 1.62 - t * 3.24;
        addMesh(
          root,
          getBox(2.92, stepH + 0.3, 0.62),
          i % 2 === 0 ? p.plankAltMat : p.plankMat,
          0,
          stepH * 0.5 - 0.1,
          sz,
          false,
        );
      }
      // Side stepped parapets + brass corner bollards
      addMesh(root, getBox(0.28, 0.68, 3.3), p.stoneMat, -1.56, 0.56, 0, false, 0.34, 0, 0);
      addMesh(root, getBox(0.28, 0.68, 3.3), p.stoneMat, 1.56, 0.56, 0, false, 0.34, 0, 0);
      addMesh(root, getCyl(0.14, 0.16, 0.55, 8), p.ironMat, -1.56, 0.55, 1.5, false);
      addMesh(root, getCyl(0.14, 0.16, 0.55, 8), p.ironMat, 1.56, 0.55, 1.5, false);
    } else if (kind === 'city_ramp_stone') {
      // Gentle cobbled hillside ramp ascending from +Z (y=0) to -Z (y=0.95m)
      addMesh(root, getBox(3.1, 2.0, 3.35), p.stoneMat, 0, -0.98, 0, false);
      addMesh(root, getBox(2.85, 0.28, 3.45), p.plankAltMat, 0, 0.42, 0, false, 0.285, 0, 0);
      addMesh(root, getBox(0.26, 0.54, 3.42), p.stoneMat, -1.52, 0.56, 0, false, 0.285, 0, 0);
      addMesh(root, getBox(0.26, 0.54, 3.42), p.stoneMat, 1.52, 0.56, 0, false, 0.285, 0, 0);
      for (let i = -2; i <= 2; i++) {
        addMesh(root, getBox(2.7, 0.07, 0.18), p.timberMat, 0, 0.56 - i * 0.16, i * 0.62, false);
      }
    } else if (kind === 'stone_bridge_arch') {
      // Stone single-span arch viaduct bridge over water/ravine (length 6.4m along Z, deck at y=+0.55)
      addMesh(root, getBox(1.35, 11.2, 1.25), p.stoneMat, -1.35, -5.4, -2.55, false);
      addMesh(root, getBox(1.35, 11.2, 1.25), p.stoneMat, 1.35, -5.4, -2.55, false);
      addMesh(root, getBox(1.35, 11.2, 1.25), p.stoneMat, -1.35, -5.4, 2.55, false);
      addMesh(root, getBox(1.35, 11.2, 1.25), p.stoneMat, 1.35, -5.4, 2.55, false);
      addMesh(root, getBox(3.5, 1.4, 1.35), p.stoneMat, 0, -0.5, -2.55, false);
      addMesh(root, getBox(3.5, 1.4, 1.35), p.stoneMat, 0, -0.5, 2.55, false);
      addMesh(root, getBox(3.6, 0.34, 6.4), p.plankAltMat, 0, 0.44, 0, false);
      addMesh(root, getBox(3.4, 0.44, 2.2), p.stoneMat, 0, 0.1, -2.1, false);
      addMesh(root, getBox(3.4, 0.44, 2.2), p.stoneMat, 0, 0.1, 2.1, false);
      // Curved parapets + lantern stanchions
      addMesh(root, getBox(0.32, 0.85, 6.3), p.stoneMat, -1.7, 0.96, 0, false);
      addMesh(root, getBox(0.32, 0.85, 6.3), p.stoneMat, 1.7, 0.96, 0, false);
      for (const sx of [-1.7, 1.7]) {
        for (const sz of [-2.4, 0, 2.4]) {
          addMesh(root, getBox(0.42, 1.05, 0.42), p.plankMat, sx, 1.02, sz, false);
        }
      }
      addMesh(root, getCyl(0.12, 0.12, 0.25, 6), p.emberMat, -1.7, 1.68, 0, false);
      addMesh(root, getCyl(0.12, 0.12, 0.25, 6), p.emberMat, 1.7, 1.68, 0, false);
    } else if (kind === 'hydronic_conduit') {
      // Discreet stone aqueduct channel + bronze nozzle pipes + gentle glowing aqua flow
      addMesh(root, getBox(0.85, 1.3, 3.2), p.stoneMat, 0, -0.5, 0, false);
      addMesh(root, getBox(0.18, 0.48, 3.2), p.plankAltMat, -0.34, 0.36, 0, false);
      addMesh(root, getBox(0.18, 0.48, 3.2), p.plankAltMat, 0.34, 0.36, 0, false);
      addMesh(root, getBox(0.48, 0.18, 3.2), p.crystalMat, 0, 0.28, 0, false);
      addMesh(root, getCyl(0.09, 0.09, 0.82, 8), p.ironMat, 0, 0.56, 0, false, 0, 0, Math.PI * 0.5);
    } else if (kind === 'terrace_plinth') {
      // Deep stepped stone terrace platform (6.4m x 6.4m, top at y=+0.16)
      addMesh(root, getBox(6.4, 3.8, 6.4), p.stoneMat, 0, -1.78, 0, false);
      addMesh(root, getBox(6.6, 0.24, 6.6), p.plankAltMat, 0, 0.06, 0, false);
      addMesh(root, getBox(6.1, 0.08, 6.1), p.plankMat, 0, 0.16, 0, false);
    } else if (kind === 'fountain_plaza') {
      // Grand octagonal hydronic limestone plaza fountain with glowing basin + bronze spire
      addMesh(root, getCyl(2.45, 2.75, 1.6, 8), p.stoneMat, 0, -0.65, 0, false);
      addMesh(root, getCyl(2.3, 2.38, 0.55, 8), p.plankMat, 0, 0.35, 0, false);
      addMesh(root, getCyl(1.92, 1.92, 0.18, 8), p.crystalMat, 0, 0.54, 0, false);
      addMesh(root, getCyl(0.48, 0.72, 1.25, 8), p.stoneMat, 0, 1.05, 0, false);
      addMesh(root, getCyl(1.05, 0.78, 0.22, 8), p.plankAltMat, 0, 1.62, 0, false);
      addMesh(root, getCyl(0.24, 0.34, 0.88, 8), p.ironMat, 0, 2.08, 0, false);
      addMesh(root, getCyl(0.18, 0.18, 0.34, 8), p.crystalMat, 0, 2.62, 0, false);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        addMesh(root, getBox(0.32, 0.65, 0.36), p.stoneMat, Math.cos(a) * 2.25, 0.48, Math.sin(a) * 2.25, false, 0, -a, 0);
        addMesh(root, getCyl(0.08, 0.08, 0.22, 6), p.emberMat, Math.cos(a) * 2.25, 0.9, Math.sin(a) * 2.25, false);
      }
    } else if (kind === 'house_l_wing') {
      // Asymmetric L-shaped medieval townhouse: deep plinth + plaster upper floor + timber bracing + stone chimney
      addMesh(root, getBox(6.8, 3.0, 6.6), p.stoneMat, -0.2, -1.35, -0.2, false);
      // Main wing (left/back)
      addMesh(root, getBox(4.0, 2.8, 5.8), p.plankAltMat, -1.2, 1.4, -0.3, false);
      addMesh(root, getBox(4.3, 3.0, 6.1), p.plankMat, -1.2, 4.3, -0.3, false);
      // Side L-wing (right/front)
      addMesh(root, getBox(3.4, 2.8, 3.6), p.stoneMat, 1.4, 1.4, 1.0, false);
      addMesh(root, getBox(3.6, 2.5, 3.8), p.plankMat, 1.4, 4.05, 1.0, false);
      // Pitched roofs (distinct ridges + accent shingles)
      addMesh(root, getBox(4.75, 1.45, 3.6), p.shingleMat, -1.2, 6.25, -1.65, false, 0.55, 0, 0);
      addMesh(root, getBox(4.75, 1.45, 3.6), p.shingleMat, -1.2, 6.25, 1.05, false, -0.55, 0, 0);
      addMesh(root, getBox(2.2, 1.25, 4.2), p.shingleMat, 0.65, 5.7, 1.0, false, 0, 0, 0.56);
      addMesh(root, getBox(2.2, 1.25, 4.2), p.shingleMat, 2.15, 5.7, 1.0, false, 0, 0, -0.56);
      // Timber framing, porch overhang, door, warm windows & chimney
      addMesh(root, getBox(4.45, 0.22, 6.25), p.timberMat, -1.2, 2.85, -0.3, false);
      addMesh(root, getBox(1.5, 2.1, 0.22), p.timberMat, 1.4, 1.05, 2.85, false);
      addMesh(root, getBox(1.9, 0.2, 1.15), p.shingleMat, 1.4, 2.38, 3.15, false, 0.28, 0, 0);
      addMesh(root, getBox(0.75, 0.9, 0.14), p.emberMat, -1.2, 4.2, 2.78, false);
      addMesh(root, getBox(0.75, 0.9, 0.14), p.emberMat, 1.4, 4.1, 2.94, false);
      addMesh(root, getBox(0.82, 3.8, 0.82), p.stoneMat, -2.9, 5.3, -2.4, false);
    } else if (kind === 'townhouse_cantilever') {
      // Narrow tall 3-level urban townhouse with overhanging upper timber bays & side dormer
      addMesh(root, getBox(5.1, 2.8, 5.7), p.stoneMat, 0, -1.25, 0, false);
      addMesh(root, getBox(4.4, 2.75, 5.0), p.stoneMat, 0, 1.38, 0, false);
      addMesh(root, getBox(4.95, 2.85, 5.6), p.plankMat, 0, 4.15, 0.22, false);
      addMesh(root, getBox(5.15, 0.24, 5.75), p.timberMat, 0, 2.8, 0.2, false);
      for (const sx of [-2.15, 0, 2.15]) {
        addMesh(root, getBox(0.2, 2.85, 0.2), p.timberMat, sx, 4.15, 2.98, false);
      }
      // Steep gable roof + side dormer window
      addMesh(root, getBox(3.15, 1.75, 6.0), p.shingleMat, -1.28, 6.25, 0.2, false, 0, 0, 0.65);
      addMesh(root, getBox(3.15, 1.75, 6.0), p.shingleMat, 1.28, 6.25, 0.2, false, 0, 0, -0.65);
      addMesh(root, getBox(1.5, 1.35, 1.8), p.plankMat, 1.55, 5.95, 1.4, false);
      addMesh(root, getBox(1.75, 0.42, 2.0), p.shingleMat, 1.55, 6.72, 1.4, false);
      // Warm arched door + upper glowing bay window
      addMesh(root, getBox(1.25, 2.05, 0.2), p.timberMat, 0, 1.02, 2.55, false);
      addMesh(root, getBox(1.15, 1.05, 0.16), p.emberMat, 0, 4.25, 3.04, false);
      addMesh(root, getBox(0.7, 2.8, 0.7), p.stoneMat, -1.8, 6.1, -1.6, false);
    } else if (kind === 'house_courtyard_villa') {
      // Wide courtyard house with two projecting side wings + covered colonnade veranda
      addMesh(root, getBox(7.2, 2.9, 5.6), p.stoneMat, 0, -1.3, -0.3, false);
      // Central hall + twin side pavilions
      addMesh(root, getBox(6.6, 2.8, 3.2), p.plankAltMat, 0, 1.4, -1.1, false);
      addMesh(root, getBox(6.8, 2.4, 3.4), p.plankMat, 0, 4.0, -1.1, false);
      addMesh(root, getBox(2.2, 2.6, 2.4), p.stoneMat, -2.2, 1.3, 1.2, false);
      addMesh(root, getBox(2.2, 2.6, 2.4), p.stoneMat, 2.2, 1.3, 1.2, false);
      // Pitched roofs
      addMesh(root, getBox(7.3, 1.4, 2.35), p.shingleMat, 0, 5.75, -1.95, false, 0.56, 0, 0);
      addMesh(root, getBox(7.3, 1.4, 2.35), p.shingleMat, 0, 5.75, -0.25, false, -0.56, 0, 0);
      addMesh(root, getBox(2.55, 0.9, 2.8), p.shingleMat, -2.2, 3.05, 1.2, false, 0.25, 0, 0);
      addMesh(root, getBox(2.55, 0.9, 2.8), p.shingleMat, 2.2, 3.05, 1.2, false, 0.25, 0, 0);
      // Veranda beam + pillars + warm arched windows
      addMesh(root, getBox(2.4, 0.22, 1.6), p.timberMat, 0, 2.35, 1.15, false);
      addMesh(root, getBox(1.25, 1.95, 0.18), p.timberMat, 0, 1.0, 0.52, false);
      addMesh(root, getBox(0.85, 0.9, 0.14), p.emberMat, -1.4, 4.0, 0.62, false);
      addMesh(root, getBox(0.85, 0.9, 0.14), p.emberMat, 1.4, 4.0, 0.62, false);
    } else if (kind === 'house_timber_cottage') {
      // Cozy gabled stone-and-oak cottage with dormer porch and flower planter box
      addMesh(root, getBox(5.6, 2.8, 4.5), p.stoneMat, 0, -1.25, 0, false);
      addMesh(root, getBox(5.1, 2.6, 3.9), p.plankMat, 0, 1.3, 0, false);
      addMesh(root, getBox(5.35, 0.22, 4.15), p.timberMat, 0, 2.58, 0, false);
      addMesh(root, getBox(5.55, 1.35, 2.55), p.shingleMat, 0, 3.32, -1.05, false, 0.56, 0, 0);
      addMesh(root, getBox(5.55, 1.35, 2.55), p.shingleMat, 0, 3.32, 1.05, false, -0.56, 0, 0);
      addMesh(root, getBox(1.2, 1.95, 0.2), p.timberMat, -0.4, 0.98, 2.0, false);
      addMesh(root, getBox(0.85, 0.78, 0.14), p.emberMat, 1.25, 1.38, 2.0, false);
      addMesh(root, getBox(1.05, 0.34, 0.38), p.clothMat, 1.25, 0.75, 2.15, false);
      addMesh(root, getBox(0.75, 2.75, 0.75), p.stoneMat, -2.15, 3.2, -1.2, false);
    } else if (kind === 'artisan_loft_house') {
      // Stone workshop ground level + overhanging loft + external pulley jib & crane beam
      addMesh(root, getBox(5.4, 2.9, 5.2), p.stoneMat, 0, -1.3, 0, false);
      addMesh(root, getBox(4.9, 2.8, 4.6), p.stoneMat, 0, 1.4, 0, false);
      addMesh(root, getBox(5.2, 2.4, 4.9), p.plankAltMat, 0, 4.0, 0.12, false);
      addMesh(root, getBox(5.6, 1.35, 2.95), p.shingleMat, 0, 5.72, -1.08, false, 0.52, 0, 0);
      addMesh(root, getBox(5.6, 1.35, 2.95), p.shingleMat, 0, 5.72, 1.32, false, -0.52, 0, 0);
      // Hoist beam + hanging crate + side forge vent
      addMesh(root, getBox(0.24, 0.24, 1.65), p.timberMat, 1.35, 4.95, 2.85, false);
      addMesh(root, getBox(0.78, 0.72, 0.78), p.plankMat, 1.35, 3.65, 3.45, false);
      addMesh(root, getBox(1.6, 2.15, 0.22), p.timberMat, -0.5, 1.08, 2.35, false);
      addMesh(root, getBox(0.95, 0.85, 0.14), p.emberMat, 1.25, 1.45, 2.35, false);
    } else if (kind === 'market_stall_awning') {
      // Colorful striped merchant pavilion with counter, crates & hanging lantern
      addMesh(root, getBox(3.6, 1.2, 2.3), p.stoneMat, 0, -0.46, 0, false);
      addMesh(root, getBox(3.45, 0.16, 2.16), p.timberMat, 0, 0.1, 0, false);
      addMesh(root, getBox(3.2, 0.85, 0.88), p.plankMat, 0, 0.45, 0.35, false);
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-0.95, 0.95]) {
          addMesh(root, getCyl(0.09, 0.11, 2.55, 6), p.timberMat, sx, 1.28, sz, false);
        }
      }
      // Sloped awning roof in accent cultural cloth
      addMesh(root, getBox(3.65, 0.14, 2.5), p.clothMat, 0, 2.65, 0.08, false, 0.26, 0, 0);
      addMesh(root, getBox(3.65, 0.32, 0.12), p.plankAltMat, 0, 2.32, 1.28, false);
      // Goods & lantern
      addMesh(root, getBox(0.65, 0.42, 0.55), p.plankAltMat, -0.82, 1.05, 0.35, false);
      addMesh(root, getCyl(0.24, 0.22, 0.52, 8), p.clothMat, 0.78, 1.08, 0.35, false);
      addMesh(root, getCyl(0.11, 0.09, 0.24, 6), p.emberMat, 1.38, 2.12, 1.02, false);
    } else if (kind === 'guildhall_tavern') {
      // Grand asymmetric Guildhall & Tavern with stone tower stair turret, porch balcony & steep slate roof
      addMesh(root, getBox(8.8, 3.2, 6.2), p.stoneMat, 0, -1.45, -0.2, false);
      // Main hall (2 levels)
      addMesh(root, getBox(8.0, 3.1, 5.2), p.stoneMat, -0.2, 1.55, -0.3, false);
      addMesh(root, getBox(8.4, 2.75, 5.6), p.plankMat, -0.2, 4.45, -0.3, false);
      addMesh(root, getBox(8.9, 1.75, 3.4), p.shingleMat, -0.2, 6.55, -1.55, false, 0.58, 0, 0);
      addMesh(root, getBox(8.9, 1.75, 3.4), p.shingleMat, -0.2, 6.55, 0.95, false, -0.58, 0, 0);
      // Corner cylindrical stair turret
      addMesh(root, getCyl(1.45, 1.6, 6.4, 10), p.stoneMat, 3.7, 3.2, 1.6, false);
      addMesh(root, getCyl(0.15, 1.78, 2.1, 10), p.shingleMat, 3.7, 7.35, 1.6, false);
      // Front arcade porch + hanging guild sign + warm glowing tavern windows
      addMesh(root, getBox(4.2, 0.24, 1.8), p.timberMat, -0.6, 2.65, 2.85, false);
      addMesh(root, getBox(4.4, 0.9, 1.9), p.shingleMat, -0.6, 3.1, 2.85, false, 0.32, 0, 0);
      for (const px of [-2.4, -0.6, 1.2]) {
        addMesh(root, getCyl(0.14, 0.16, 2.65, 8), p.timberMat, px, 1.32, 3.55, false);
      }
      addMesh(root, getBox(1.5, 2.2, 0.2), p.timberMat, -0.6, 1.1, 2.35, false);
      addMesh(root, getBox(1.0, 0.72, 0.14), p.clothMat, -3.2, 2.4, 2.75, false);
      addMesh(root, getBox(1.1, 1.0, 0.16), p.emberMat, -2.5, 4.45, 2.52, false);
      addMesh(root, getBox(1.1, 1.0, 0.16), p.emberMat, 1.1, 4.45, 2.52, false);
    } else if (kind === 'artisan_windmill_forge') {
      // Artisan Workshop + Hydronic Wheel / Windmill Tower & Bronze Conduit
      addMesh(root, getBox(7.4, 3.0, 5.4), p.stoneMat, -0.2, -1.35, 0, false);
      // Workshop block
      addMesh(root, getBox(5.2, 3.1, 4.6), p.stoneMat, -1.1, 1.55, 0, false);
      addMesh(root, getBox(5.6, 1.35, 2.75), p.shingleMat, -1.1, 3.65, -1.1, false, 0.5, 0, 0);
      addMesh(root, getBox(5.6, 1.35, 2.75), p.shingleMat, -1.1, 3.65, 1.1, false, -0.5, 0, 0);
      // Adjacent Mill Tower
      addMesh(root, getCyl(1.75, 2.05, 6.8, 10), p.stoneMat, 2.1, 3.4, -0.2, false);
      addMesh(root, getCyl(0.2, 2.1, 2.15, 10), p.shingleMat, 2.1, 7.8, -0.2, false);
      // Bronze rotor wheel + timber sails on +Z face
      addMesh(root, getCyl(0.22, 0.22, 0.9, 8), p.ironMat, 2.1, 5.7, 1.85, false, Math.PI * 0.5, 0, 0);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + 0.35;
        addMesh(root, getBox(0.26, 3.8, 0.12), p.timberMat, 2.1, 5.7, 2.15, false, 0, 0, ang);
        addMesh(root, getBox(0.68, 1.45, 0.06), p.clothMat, 2.1 + Math.cos(ang + Math.PI * 0.5) * 1.1, 5.7 + Math.sin(ang + Math.PI * 0.5) * 1.1, 2.22, false, 0, 0, ang);
      }
      // Glowing hearth chimney + hydronic copper tank
      addMesh(root, getBox(0.95, 4.4, 0.95), p.stoneMat, -3.1, 3.4, -1.6, false);
      addMesh(root, getBox(0.85, 0.45, 0.65), p.emberMat, -2.5, 0.9, 2.2, false);
      addMesh(root, getCyl(0.65, 0.72, 1.9, 10), p.ironMat, 0.6, 1.15, 2.2, false);
    } else if (kind === 'archive_observatory') {
      // Civic Archive & Astronomic Rotunda: octagonal limestone drum + bronze dome + armillary crown
      addMesh(root, getCyl(3.85, 4.2, 3.0, 8), p.stoneMat, 0, -1.35, 0, false);
      addMesh(root, getCyl(3.35, 3.65, 4.2, 8), p.plankAltMat, 0, 2.1, 0, false);
      addMesh(root, getCyl(3.5, 3.5, 0.34, 8), p.stoneMat, 0, 4.28, 0, false);
      // Stepped conical dome in copper/slate + bronze armillary rings
      addMesh(root, getCyl(2.25, 3.35, 1.65, 12), p.shingleMat, 0, 5.2, 0, false);
      addMesh(root, getCyl(0.65, 2.25, 1.35, 12), p.shingleMat, 0, 6.65, 0, false);
      addMesh(root, getCyl(1.15, 1.15, 0.14, 16), p.ironMat, 0, 7.65, 0, false, 0.45, 0.25, 0.35);
      addMesh(root, getCyl(0.28, 0.28, 0.52, 8), p.crystalMat, 0, 7.65, 0, false);
      // Entrance portico facing +Z
      addMesh(root, getBox(2.5, 2.6, 1.5), p.stoneMat, 0, 1.3, 3.45, false);
      addMesh(root, getBox(2.8, 0.65, 1.7), p.shingleMat, 0, 2.85, 3.45, false, 0.22, 0, 0);
      addMesh(root, getBox(1.3, 2.1, 0.2), p.timberMat, 0, 1.05, 4.22, false);
    } else if (kind === 'garden_pergola') {
      // Shaded civic timber pergola + carved stone planter benches + flowering hedges
      addMesh(root, getBox(4.8, 1.2, 3.4), p.stoneMat, 0, -0.5, 0, false);
      for (const sx of [-1.85, 1.85]) {
        for (const sz of [-1.25, 1.25]) {
          addMesh(root, getCyl(0.14, 0.16, 2.75, 8), p.stoneMat, sx, 1.38, sz, false);
        }
      }
      addMesh(root, getBox(4.3, 0.18, 0.22), p.timberMat, 0, 2.8, -1.25, false);
      addMesh(root, getBox(4.3, 0.18, 0.22), p.timberMat, 0, 2.8, 1.25, false);
      for (let i = -2; i <= 2; i++) {
        addMesh(root, getBox(0.16, 0.18, 3.0), p.plankAltMat, i * 0.85, 2.95, 0, false);
      }
      // Stone garden benches & lush greenery troughs
      addMesh(root, getBox(0.95, 0.52, 2.3), p.stoneMat, -1.75, 0.36, 0, false);
      addMesh(root, getBox(0.95, 0.52, 2.3), p.stoneMat, 1.75, 0.36, 0, false);
      addMesh(root, getBox(0.75, 0.42, 2.1), p.clothMat, -1.75, 0.78, 0, false);
      addMesh(root, getBox(0.75, 0.42, 2.1), p.clothMat, 1.75, 0.78, 0, false);
    } else if (kind === 'castle_keep_hall') {
      // Grand Castelo do Conselho Keep: battered limestone base + main council hall + twin corner towers + slate spire
      addMesh(root, getBox(11.6, 4.4, 9.2), p.stoneMat, 0, -2.05, -0.2, false);
      addMesh(root, getBox(10.6, 7.2, 8.2), p.stoneMat, 0, 3.6, -0.2, false);
      // Upper stepped limestone hall + steeped roof
      addMesh(root, getBox(8.6, 3.4, 6.2), p.plankAltMat, 0, 8.7, -0.2, false);
      addMesh(root, getBox(9.2, 2.2, 3.8), p.shingleMat, 0, 11.2, -1.65, false, 0.55, 0, 0);
      addMesh(root, getBox(9.2, 2.2, 3.8), p.shingleMat, 0, 11.2, 1.25, false, -0.55, 0, 0);
      // Four corner towers (rear tall spire tower + front flanking turrets)
      for (const [tx, tz, th] of [
        [-4.9, -3.6, 11.8],
        [4.9, -3.6, 10.6],
        [-4.9, 3.4, 9.2],
        [4.9, 3.4, 9.2],
      ] as const) {
        addMesh(root, getCyl(1.45, 1.65, th, 10), p.stoneMat, tx, th * 0.5, tz, false);
        addMesh(root, getCyl(0.16, 1.82, 2.6, 10), p.shingleMat, tx, th + 1.25, tz, false);
      }
      // Ceremonial portal + council banners + glowing tall arched hall windows
      addMesh(root, getBox(3.4, 4.2, 1.4), p.plankMat, 0, 2.1, 4.15, false);
      addMesh(root, getBox(2.2, 3.2, 0.25), p.timberMat, 0, 1.6, 4.82, false);
      addMesh(root, getBox(0.9, 2.4, 0.12), p.clothMat, -2.6, 4.5, 4.02, false);
      addMesh(root, getBox(0.9, 2.4, 0.12), p.clothMat, 2.6, 4.5, 4.02, false);
      addMesh(root, getBox(0.95, 2.1, 0.16), p.emberMat, -2.6, 8.6, 2.98, false);
      addMesh(root, getBox(0.95, 2.1, 0.16), p.emberMat, 0, 8.6, 2.98, false);
      addMesh(root, getBox(0.95, 2.1, 0.16), p.emberMat, 2.6, 8.6, 2.98, false);
      // Roof bronze armillary beacon
      addMesh(root, getCyl(0.65, 0.65, 0.12, 12), p.ironMat, 0, 12.6, -0.2, false, 0.4, 0.2, 0.3);
      addMesh(root, getCyl(0.24, 0.24, 0.42, 8), p.crystalMat, 0, 12.6, -0.2, false);
    } else if (kind === 'castle_gallery_wing') {
      // Flanking council gallery wing with vaulted ground colonnade & upper slate gallery
      addMesh(root, getBox(9.2, 3.6, 5.2), p.stoneMat, 0, -1.65, 0, false);
      addMesh(root, getBox(8.6, 3.2, 4.4), p.stoneMat, 0, 1.6, -0.3, false);
      addMesh(root, getBox(8.8, 2.8, 4.8), p.plankAltMat, 0, 4.5, 0, false);
      addMesh(root, getBox(9.4, 1.6, 2.95), p.shingleMat, 0, 6.45, -1.1, false, 0.52, 0, 0);
      addMesh(root, getBox(9.4, 1.6, 2.95), p.shingleMat, 0, 6.45, 1.1, false, -0.52, 0, 0);
      // Front colonnade pillars
      for (let i = -3; i <= 3; i += 2) {
        addMesh(root, getCyl(0.22, 0.26, 3.1, 8), p.plankMat, i * 1.2, 1.55, 2.1, false);
      }
      addMesh(root, getBox(1.1, 1.2, 0.16), p.emberMat, -2.2, 4.5, 2.42, false);
      addMesh(root, getBox(1.1, 1.2, 0.16), p.emberMat, 0, 4.5, 2.42, false);
      addMesh(root, getBox(1.1, 1.2, 0.16), p.emberMat, 2.2, 4.5, 2.42, false);
    } else if (kind === 'castle_gate_portico') {
      // Ceremonial open entrance arch framing the arrival into Castelo do Conselho (4.0m open central passage!)
      addMesh(root, getBox(8.4, 2.6, 3.2), p.stoneMat, 0, -1.25, 0, false);
      for (const side of [-1, 1]) {
        // Heavy flanking gate piers leaving x in [-2.0, +2.0] completely open!
        addMesh(root, getBox(1.95, 5.8, 2.9), p.stoneMat, side * 3.05, 2.9, 0, false);
        addMesh(root, getBox(2.15, 0.42, 3.1), p.plankAltMat, side * 3.05, 5.95, 0, false);
        addMesh(root, getCyl(0.18, 1.25, 1.85, 8), p.shingleMat, side * 3.05, 7.05, 0, false);
        addMesh(root, getBox(0.75, 2.0, 0.12), p.clothMat, side * 3.05, 3.5, 1.52, false);
        addMesh(root, getCyl(0.14, 0.12, 0.34, 6), p.emberMat, side * 2.1, 2.8, 1.38, false);
      }
      // High stone lintel bridge over the open 4m archway (clearance > 4.2m!)
      addMesh(root, getBox(8.4, 1.25, 2.6), p.stoneMat, 0, 5.05, 0, false);
      addMesh(root, getBox(1.8, 0.72, 0.24), p.ironMat, 0, 5.1, 1.38, false);
      addMesh(root, getCyl(0.28, 0.28, 0.42, 8), p.crystalMat, 0, 5.95, 0, false);
    } else if (kind === 'castle_overlook_terrace') {
      // Scenic Mirante balcony platform with carved balustrade on -Z & flanks, open entry on +Z
      addMesh(root, getBox(8.4, 4.8, 6.6), p.stoneMat, 0, -2.28, 0, false);
      addMesh(root, getBox(8.6, 0.26, 6.8), p.plankAltMat, 0, 0.08, 0, false);
      // Carved stone rail & spaced balusters on outer vista edge (-Z) & sides (+/-X)
      addMesh(root, getBox(8.4, 0.22, 0.34), p.plankMat, 0, 1.05, -3.15, false);
      addMesh(root, getBox(0.34, 0.22, 6.4), p.plankMat, -4.05, 1.05, 0, false);
      addMesh(root, getBox(0.34, 0.22, 6.4), p.plankMat, 4.05, 1.05, 0, false);
      for (let i = -4; i <= 4; i++) {
        addMesh(root, getCyl(0.11, 0.13, 0.92, 6), p.stoneMat, i * 0.96, 0.54, -3.15, false);
      }
      for (let i = -2; i <= 2; i++) {
        addMesh(root, getCyl(0.11, 0.13, 0.92, 6), p.stoneMat, -4.05, 0.54, i * 1.15, false);
        addMesh(root, getCyl(0.11, 0.13, 0.92, 6), p.stoneMat, 4.05, 0.54, i * 1.15, false);
      }
      // Corner lantern pillars
      addMesh(root, getBox(0.55, 1.45, 0.55), p.stoneMat, -4.05, 0.8, -3.15, false);
      addMesh(root, getBox(0.55, 1.45, 0.55), p.stoneMat, 4.05, 0.8, -3.15, false);
      addMesh(root, getCyl(0.15, 0.12, 0.32, 6), p.emberMat, -4.05, 1.68, -3.15, false);
      addMesh(root, getCyl(0.15, 0.12, 0.32, 6), p.emberMat, 4.05, 1.68, -3.15, false);
      // Brass viewing armillary pedestal at overlook center-edge
      addMesh(root, getCyl(0.24, 0.32, 1.05, 8), p.stoneMat, 0, 0.62, -2.35, false);
      addMesh(root, getCyl(0.38, 0.38, 0.08, 12), p.ironMat, 0, 1.32, -2.35, false, 0.55, 0, 0);
    } else if (kind === 'castle_courtyard_fountain') {
      // Monumental Council Courtyard Fountain + astrolabe spire
      addMesh(root, getCyl(2.2, 2.5, 1.8, 8), p.stoneMat, 0, -0.75, 0, false);
      addMesh(root, getCyl(2.05, 2.15, 0.52, 8), p.plankAltMat, 0, 0.34, 0, false);
      addMesh(root, getCyl(1.7, 1.7, 0.18, 8), p.crystalMat, 0, 0.54, 0, false);
      addMesh(root, getCyl(0.42, 0.62, 1.6, 8), p.stoneMat, 0, 1.25, 0, false);
      addMesh(root, getCyl(0.95, 0.95, 0.12, 16), p.ironMat, 0, 2.45, 0, false, 0.45, 0.3, 0.35);
      addMesh(root, getCyl(0.24, 0.24, 0.45, 8), p.crystalMat, 0, 2.45, 0, false);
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
    anchorEvaluation?: SnapAnchorEvaluation,
  ): void {
    const targetMat = !valid ? previewInvalidMat : snapped ? previewSnapMat : previewFreeMat;
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.userData.isAnchorMarker) {
        const idx = typeof mesh.userData.anchorIndex === 'number' ? mesh.userData.anchorIndex : 0;
        const anchorState = anchorEvaluation?.anchors[idx];
        mesh.visible = Boolean(anchorEvaluation);
        const matched = anchorState ? anchorState.matched : valid;
        mesh.material = matched ? previewAnchorValidMat : previewAnchorInvalidMat;
        return;
      }
      mesh.material = targetMat;
    });
  }

  function setTargetHighlight(group: THREE.Group, highlighted: boolean): void {
    const tier = (group.userData.buildingTier as BuildingMaterialTier | undefined) ?? 'wood';
    const accentHex = (group.userData.buildingAccentHex as string | undefined) ?? '#c27d38';
    const targetPalette = getOrCreatePalette(tier, accentHex, highlighted);
    const stationPalette = group.userData.isStationGroup
      ? getOrCreateStationPalette(highlighted)
      : null;
    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const stationSlot = mesh.userData.stationMatSlot as keyof CraftingStationPalette | undefined;
      if (stationPalette && stationSlot && stationPalette[stationSlot]) {
        mesh.material = stationPalette[stationSlot];
        return;
      }
      const slot = mesh.userData.paletteSlot as keyof BuildingMaterialPalette | undefined;
      if (slot && targetPalette[slot]) {
        mesh.material = targetPalette[slot];
      }
    });
  }

  function setDoorOpenVisual(group: THREE.Group, isOpen: boolean, dt = 1): void {
    const lift = group.getObjectByName('DoorLift');
    if (lift) {
      const openLiftY = (group.userData.doorLiftHeight as number | undefined) ?? 2.05;
      const targetY = isOpen ? openLiftY : 0;
      if (dt >= 0.99) {
        lift.position.y = targetY;
      } else {
        lift.position.y += (targetY - lift.position.y) * (1 - Math.exp(-10 * dt));
      }
      return;
    }
    const hinge = group.getObjectByName('DoorHinge');
    if (hinge) {
      const targetRot = isOpen ? -Math.PI * 0.48 : 0;
      if (dt >= 0.99) {
        hinge.rotation.y = targetRot;
      } else {
        hinge.rotation.y += (targetRot - hinge.rotation.y) * (1 - Math.exp(-12 * dt));
      }
      return;
    }
    const hingeL = group.getObjectByName('DoorHingeLeft');
    const hingeR = group.getObjectByName('DoorHingeRight');
    if (hingeL && hingeR) {
      const targetL = isOpen ? -Math.PI * 0.46 : 0;
      const targetR = isOpen ? Math.PI * 0.46 : 0;
      if (dt >= 0.99) {
        hingeL.rotation.y = targetL;
        hingeR.rotation.y = targetR;
      } else {
        const k = 1 - Math.exp(-12 * dt);
        hingeL.rotation.y += (targetL - hingeL.rotation.y) * k;
        hingeR.rotation.y += (targetR - hingeR.rotation.y) * k;
      }
    }
  }

  function dispose(): void {
    paletteCache.clear();
    highlightPaletteCache.clear();
    stationPaletteCache.clear();
    mergedPartsCache.clear();
    trackedGeometries.forEach((g) => g.dispose());
    trackedMaterials.forEach((m) => m.dispose());
    woodAlbedo.dispose();
    woodBump.dispose();
    shingleAlbedo.dispose();
    plasterAlbedo.dispose();
  }

  // Warm piece catalog dimensions reference to keep static check happy
  void BUILDING_PIECES;

  return {
    woodAlbedo,
    woodBump,
    shingleAlbedo,
    plasterAlbedo,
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
