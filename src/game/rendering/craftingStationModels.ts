import * as THREE from 'three';
import { CraftingStationType } from '../crafting/craftingStations';

export const STATION_TABLETOP_Y = 0.905;
export const STATION_ANVIL_LOCAL = { x: 0.50, y: 0.92, z: -0.15 } as const;
export const STATION_OUTPUT_LOCAL = { x: 0.50, y: 0.92, z: 0.18 } as const;

export interface CraftingStationPalette {
  woodMat: THREE.MeshStandardMaterial;
  darkWoodMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
  bronzeMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  coalMat: THREE.MeshStandardMaterial;
  crystalMat: THREE.MeshStandardMaterial;
  copperMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  silverMat: THREE.MeshStandardMaterial;
  herbMat: THREE.MeshStandardMaterial;
  leatherMat: THREE.MeshStandardMaterial;
  emberMat: THREE.MeshStandardMaterial;
  pineWoodMat: THREE.MeshStandardMaterial;
  brickMat: THREE.MeshStandardMaterial;
  slateMat: THREE.MeshStandardMaterial;
  clothIndigoMat: THREE.MeshStandardMaterial;
  clothCrimsonMat: THREE.MeshStandardMaterial;
  linenMat: THREE.MeshStandardMaterial;
  glassCyanMat: THREE.MeshStandardMaterial;
  glassEmeraldMat: THREE.MeshStandardMaterial;
  glassAmberMat: THREE.MeshStandardMaterial;
  flameOuterMat: THREE.MeshStandardMaterial;
  flameInnerMat: THREE.MeshStandardMaterial;
  waterMat: THREE.MeshStandardMaterial;
}

export interface CraftingStationAnimHandles {
  flames?: THREE.Mesh[];
  bellows?: THREE.Group;
  gears?: THREE.Mesh[];
  shuttle?: THREE.Group;
  crystalGlow?: THREE.Mesh;
}

export interface BuiltCraftingStationStructure {
  group: THREE.Group;
  anim: CraftingStationAnimHandles;
}

export function createStationExtendedPalette(
  base: {
    woodMat: THREE.MeshStandardMaterial;
    darkWoodMat: THREE.MeshStandardMaterial;
    ironMat: THREE.MeshStandardMaterial;
    bronzeMat: THREE.MeshStandardMaterial;
    stoneMat: THREE.MeshStandardMaterial;
    coalMat: THREE.MeshStandardMaterial;
    crystalMat: THREE.MeshStandardMaterial;
    copperMat: THREE.MeshStandardMaterial;
    goldMat: THREE.MeshStandardMaterial;
    silverMat: THREE.MeshStandardMaterial;
    herbMat: THREE.MeshStandardMaterial;
    leatherMat: THREE.MeshStandardMaterial;
    emberMat: THREE.MeshStandardMaterial;
  },
  trackMat: <T extends THREE.Material>(m: T) => T,
): CraftingStationPalette {
  const std = (params: THREE.MeshStandardMaterialParameters) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        envMapIntensity: 0.34,
        ...params,
      }),
    );

  return {
    ...base,
    pineWoodMat: std({ color: 0xb9854c, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.28 }),
    brickMat: std({ color: 0x8b3a2b, roughness: 0.91, metalness: 0.03, envMapIntensity: 0.22, flatShading: true }),
    slateMat: std({ color: 0x333c48, roughness: 0.82, metalness: 0.14, envMapIntensity: 0.30 }),
    clothIndigoMat: std({ color: 0x26416b, roughness: 0.92, metalness: 0.01, envMapIntensity: 0.20 }),
    clothCrimsonMat: std({ color: 0x7f1d1d, roughness: 0.92, metalness: 0.01, envMapIntensity: 0.20 }),
    linenMat: std({ color: 0xe6dcc8, roughness: 0.90, metalness: 0.01, envMapIntensity: 0.22 }),
    glassCyanMat: std({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.32,
      roughness: 0.24,
      metalness: 0.15,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 0.45,
    }),
    glassEmeraldMat: std({
      color: 0x34d399,
      emissive: 0x047857,
      emissiveIntensity: 0.26,
      roughness: 0.26,
      metalness: 0.12,
      transparent: true,
      opacity: 0.78,
      envMapIntensity: 0.42,
    }),
    glassAmberMat: std({
      color: 0xfbbf24,
      emissive: 0xb45309,
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.12,
      transparent: true,
      opacity: 0.80,
      envMapIntensity: 0.42,
    }),
    flameOuterMat: std({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.78,
      roughness: 0.45,
      metalness: 0.0,
      envMapIntensity: 0.20,
      flatShading: true,
    }),
    flameInnerMat: std({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.92,
      roughness: 0.35,
      metalness: 0.0,
      envMapIntensity: 0.20,
      flatShading: true,
    }),
    waterMat: std({
      color: 0x1e607a,
      roughness: 0.24,
      metalness: 0.22,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 0.48,
    }),
  };
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts?: {
    rx?: number;
    ry?: number;
    rz?: number;
    sx?: number;
    sy?: number;
    sz?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    name?: string;
  },
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts?.rx) m.rotation.x = opts.rx;
  if (opts?.ry) m.rotation.y = opts.ry;
  if (opts?.rz) m.rotation.z = opts.rz;
  if (opts?.sx !== undefined || opts?.sy !== undefined || opts?.sz !== undefined) {
    m.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  }
  m.castShadow = opts?.castShadow ?? true;
  m.receiveShadow = opts?.receiveShadow ?? true;
  if (opts?.name) m.name = opts.name;
  parent.add(m);
  return m;
}

function addGridInlayBars(
  parent: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  mat: THREE.Material,
  plateMat: THREE.Material | null,
  topY: number,
  barHeight = 0.008,
): void {
  if (plateMat) {
    addMesh(
      parent,
      trackGeo(new THREE.BoxGeometry(0.56, 0.006, 0.52)),
      plateMat,
      0,
      topY + 0.002,
      0,
      { castShadow: false },
    );
  }
  const barXGeo = trackGeo(new THREE.BoxGeometry(0.54, barHeight, 0.011));
  const barZGeo = trackGeo(new THREE.BoxGeometry(0.011, barHeight, 0.50));
  for (const bz of [-0.082, 0.082]) {
    addMesh(parent, barXGeo, mat, 0, topY + barHeight * 0.6, bz, { castShadow: false });
  }
  for (const bx of [-0.088, 0.088]) {
    addMesh(parent, barZGeo, mat, bx, topY + barHeight * 0.6, 0, { castShadow: false });
  }
}

function addOutputPad(
  parent: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  padMat: THREE.Material,
  rimMat: THREE.Material | null,
): void {
  addMesh(
    parent,
    trackGeo(new THREE.CylinderGeometry(0.115, 0.13, 0.022, 16)),
    padMat,
    STATION_OUTPUT_LOCAL.x,
    STATION_TABLETOP_Y + 0.011,
    STATION_OUTPUT_LOCAL.z,
    { castShadow: false },
  );
  if (rimMat) {
    addMesh(
      parent,
      trackGeo(new THREE.TorusGeometry(0.12, 0.01, 6, 18)),
      rimMat,
      STATION_OUTPUT_LOCAL.x,
      STATION_TABLETOP_Y + 0.022,
      STATION_OUTPUT_LOCAL.z,
      { rx: Math.PI / 2, castShadow: false },
    );
  }
}

function buildWorkbenchStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_workbench_3x3';

  // 4 heavy oak posts + corner knee braces
  const legGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.84, 0.12));
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.28, 0.07));
  for (const [lx, lz] of [
    [-0.66, -0.31],
    [0.66, -0.31],
    [-0.66, 0.31],
    [0.66, 0.31],
  ]) {
    addMesh(group, legGeo, p.darkWoodMat, lx, 0.42, lz);
    const sx = lx < 0 ? 1 : -1;
    addMesh(group, braceGeo, p.darkWoodMat, lx + sx * 0.11, 0.72, lz, { rz: sx * 0.68 });
  }

  // Lower slatted storage shelf + wooden supply crate
  const slatGeo = trackGeo(new THREE.BoxGeometry(1.30, 0.028, 0.12));
  for (const sz of [-0.20, 0, 0.20]) {
    addMesh(group, slatGeo, p.darkWoodMat, 0, 0.22, sz, { castShadow: false });
  }
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.32, 0.22, 0.26)), p.woodMat, -0.34, 0.35, 0.02);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.34, 0.03, 0.28)), p.bronzeMat, -0.34, 0.25, 0.02);

  // Heavy oak tabletop slab (top flush at STATION_TABLETOP_Y = 0.905)
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.58, 0.08, 0.86)), p.woodMat, 0, STATION_TABLETOP_Y - 0.04, 0);

  // Riveted bronze corner straps
  const bracketGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.09, 0.11));
  for (const [bx, bz] of [
    [-0.75, -0.39],
    [0.75, -0.39],
    [-0.75, 0.39],
    [0.75, 0.39],
  ]) {
    addMesh(group, bracketGeo, p.bronzeMat, bx, STATION_TABLETOP_Y - 0.04, bz);
  }

  // Front woodworker vise on right apron (clear of open book & center stance)
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.24, 0.09, 0.06)), p.darkWoodMat, 0.48, STATION_TABLETOP_Y - 0.06, 0.46);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 8)), p.ironMat, 0.48, STATION_TABLETOP_Y - 0.06, 0.49, {
    rz: Math.PI / 2,
  });

  // Low rear tool rail with wooden mallet
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.95, 0.06, 0.04)), p.darkWoodMat, 0.05, STATION_TABLETOP_Y + 0.03, -0.40);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8)), p.woodMat, -0.18, STATION_TABLETOP_Y + 0.09, -0.40);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.09, 0.05, 0.05)), p.darkWoodMat, -0.18, STATION_TABLETOP_Y + 0.17, -0.40);

  // 3x3 inlaid crafting board
  addGridInlayBars(group, trackGeo, p.bronzeMat, p.darkWoodMat, STATION_TABLETOP_Y);

  // Horned iron blacksmith anvil on stone base at ANVIL_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.24, 0.035, 0.18)),
    p.stoneMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.016,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.14, 0.045, 0.10)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.05,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.22, 0.038, 0.11)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.082,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.ConeGeometry(0.042, 0.10, 6)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x - 0.13,
    STATION_TABLETOP_Y + 0.082,
    STATION_ANVIL_LOCAL.z,
    { rz: Math.PI / 2 },
  );

  addOutputPad(group, trackGeo, p.stoneMat, p.bronzeMat);
  return { group, anim: {} };
}

function buildCampfireStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_campfire';

  // NO wooden table! Stone firepit masonry basin + ground fieldstone boulder collar
  const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(0.11, 0));
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const r = 0.44 + (i % 2) * 0.05;
    addMesh(group, boulderGeo, p.stoneMat, Math.cos(ang) * r, 0.09, Math.sin(ang) * r, {
      ry: ang * 1.7,
      sx: 1.25,
      sy: 0.95 + (i % 3) * 0.15,
      sz: 1.15,
    });
  }

  // Raised stone fire-ring wall supporting the cooking hearth
  const wallStoneGeo = trackGeo(new THREE.BoxGeometry(0.20, 0.24, 0.13));
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + 0.15;
    addMesh(group, wallStoneGeo, p.stoneMat, Math.cos(ang) * 0.36, 0.22, Math.sin(ang) * 0.34, {
      ry: -ang + Math.PI / 2,
      sy: 0.9 + (i % 2) * 0.2,
    });
  }

  // Glowing ash & charcoal bed inside pit
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.30, 0.34, 0.10, 14)), p.coalMat, 0, 0.06, 0, {
    castShadow: false,
  });
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.24, 0.27, 0.06, 12)), p.emberMat, 0, 0.12, 0, {
    castShadow: false,
  });

  // Crossed charred firewood logs in the hearth
  const burnLogGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.055, 0.50, 7));
  for (let i = 0; i < 4; i++) {
    const ang = i * (Math.PI / 4) + 0.2;
    addMesh(
      group,
      burnLogGeo,
      p.darkWoodMat,
      Math.cos(ang) * 0.04,
      0.19 + (i % 2) * 0.03,
      Math.sin(ang) * 0.04,
      { rx: Math.PI / 2 - 0.12, rz: ang },
    );
  }

  // Animated 3D flame tongues rising under the 3x3 cooking grate
  const flames: THREE.Mesh[] = [];
  const outerFlameGeo = trackGeo(new THREE.ConeGeometry(0.09, 0.36, 6));
  const innerFlameGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.26, 5));
  const flameOffsets: Array<[number, number, number]> = [
    [0, 0.36, 0],
    [-0.10, 0.32, 0.07],
    [0.10, 0.33, -0.06],
    [-0.07, 0.30, -0.09],
    [0.08, 0.31, 0.08],
  ];
  flameOffsets.forEach(([fx, fy, fz], idx) => {
    const fOut = addMesh(group, outerFlameGeo, p.flameOuterMat, fx, fy, fz, {
      ry: idx * 0.9,
      castShadow: false,
    });
    const fIn = addMesh(group, innerFlameGeo, p.flameInnerMat, fx, fy - 0.03, fz, {
      ry: -idx * 0.7,
      castShadow: false,
    });
    flames.push(fOut, fIn);
  });

  // 4 forged wrought-iron stakes lifting the 3x3 cooking grate cleanly at STATION_TABLETOP_Y
  const stakeGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.020, STATION_TABLETOP_Y, 6));
  for (const [sx, sz] of [
    [-0.27, -0.25],
    [0.27, -0.25],
    [-0.27, 0.25],
    [0.27, 0.25],
  ]) {
    addMesh(group, stakeGeo, p.ironMat, sx, STATION_TABLETOP_Y * 0.5, sz);
  }

  // Iron grate frame + 3x3 wrought-iron grill bars (OPEN underneath so fire shines through!)
  const rimHGeo = trackGeo(new THREE.BoxGeometry(0.58, 0.022, 0.022));
  const rimVGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.54));
  addMesh(group, rimHGeo, p.ironMat, 0, STATION_TABLETOP_Y - 0.005, -0.25);
  addMesh(group, rimHGeo, p.ironMat, 0, STATION_TABLETOP_Y - 0.005, 0.25);
  addMesh(group, rimVGeo, p.ironMat, -0.27, STATION_TABLETOP_Y - 0.005, 0);
  addMesh(group, rimVGeo, p.ironMat, 0.27, STATION_TABLETOP_Y - 0.005, 0);
  addGridInlayBars(group, trackGeo, p.ironMat, null, STATION_TABLETOP_Y - 0.006, 0.012);

  // Rear forged iron tripod converging at (0, 1.44, -0.28) with suspended iron cauldron
  const tripodApex = new THREE.Vector3(0, 1.44, -0.28);
  const tripodLegs: Array<[number, number]> = [
    [-0.44, -0.44],
    [0.44, -0.44],
    [0.0, 0.08],
  ];
  for (const [lx, lz] of tripodLegs) {
    const start = new THREE.Vector3(lx, 0.08, lz);
    // Keep front-most tripod pole back behind the grate edge if needed
    if (lz > 0) start.set(0.32, 0.14, -0.02);
    const dir = tripodApex.clone().sub(start);
    const len = dir.length();
    const mid = start.clone().addScaledVector(dir, 0.5);
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.020, len, 6)), p.ironMat);
    pole.position.copy(mid);
    pole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    pole.castShadow = true;
    group.add(pole);
  }
  addMesh(group, trackGeo(new THREE.TorusGeometry(0.045, 0.012, 6, 12)), p.ironMat, 0, 1.43, -0.28, {
    rx: Math.PI / 2,
  });
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 6)), p.ironMat, 0, 1.29, -0.28);
  // Hanging iron kettle behind/above rear firepit edge
  addMesh(group, trackGeo(new THREE.SphereGeometry(0.11, 10, 8)), p.ironMat, 0, 1.09, -0.28, {
    sy: 0.85,
  });
  addMesh(group, trackGeo(new THREE.TorusGeometry(0.09, 0.012, 6, 12)), p.ironMat, 0, 1.15, -0.28, {
    rx: Math.PI / 2,
  });

  // Left mossy fieldstone monolith cradling the closed Recipe Book (x = -0.50, z = +0.04)
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.18, 0.25, 0.86, 7)), p.stoneMat, -0.50, 0.43, 0.04);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.21, 0.19, 0.08, 7)), p.slateMat, -0.50, STATION_TABLETOP_Y - 0.04, 0.04);

  // Right-rear iron spit-fork & cooking skillet stand at ANVIL_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.022, 0.03, STATION_TABLETOP_Y + 0.06, 7)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x,
    (STATION_TABLETOP_Y + 0.06) * 0.5,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.12, 0.10, 0.032, 12)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.02,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.16, 0.016, 0.024)),
    p.woodMat,
    STATION_ANVIL_LOCAL.x + 0.14,
    STATION_TABLETOP_Y + 0.03,
    STATION_ANVIL_LOCAL.z,
    { rz: 0.18 },
  );

  // Right-front natural stone pillar serving as rustic food slate at OUTPUT_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.15, 0.20, STATION_TABLETOP_Y - 0.02, 7)),
    p.stoneMat,
    STATION_OUTPUT_LOCAL.x,
    (STATION_TABLETOP_Y - 0.02) * 0.5,
    STATION_OUTPUT_LOCAL.z,
  );
  addOutputPad(group, trackGeo, p.slateMat, null);

  // Split firewood stack beside left firepit
  const splitLogGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 0.36, 7));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3 - r; c++) {
      addMesh(
        group,
        splitLogGeo,
        p.woodMat,
        -0.78 + c * 0.08 + r * 0.04,
        0.05 + r * 0.075,
        -0.25,
        { rx: Math.PI / 2, ry: 0.25 },
      );
    }
  }

  group.userData.flameMeshes = flames;
  return { group, anim: { flames } };
}

function buildForgeHearthStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_forge_hearth';

  // Solid basalt & refractory brick masonry plinth (NO wood legs!)
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.56, 0.14, 0.90)), p.stoneMat, 0, 0.07, 0);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.42, 0.72, 0.78)), p.brickMat, 0, 0.49, 0);

  // Recessed stone arch opening at bottom front of plinth
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.46, 0.34, 0.08)), p.coalMat, 0, 0.31, 0.37, { castShadow: false });
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.36, 0.12, 0.10)), p.emberMat, 0, 0.22, 0.37, { castShadow: false });

  // Side water quench trough on far left (x = -0.79)
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.28, 0.64, 0.62)), p.stoneMat, -0.79, 0.32, 0.02);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.20, 0.04, 0.52)), p.waterMat, -0.79, 0.63, 0.02, {
    castShadow: false,
  });

  // Heavy dark-slate & iron top foundry deck (top flush at STATION_TABLETOP_Y)
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.54, 0.07, 0.84)), p.slateMat, 0, STATION_TABLETOP_Y - 0.035, 0);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.58, 0.035, 0.88)), p.ironMat, 0, STATION_TABLETOP_Y - 0.06, 0);

  // Cast-iron 3x3 ingot-mold channels
  addGridInlayBars(group, trackGeo, p.ironMat, p.coalMat, STATION_TABLETOP_Y);

  // Tall arched stone/brick furnace & tapered iron chimney at rear-right (behind ANVIL_LOCAL)
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.38, 0.44, 0.26)), p.stoneMat, 0.50, STATION_TABLETOP_Y + 0.22, -0.32);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.26, 0.22, 0.14)), p.brickMat, 0.50, STATION_TABLETOP_Y + 0.12, -0.22);
  // Glowing furnace hearth mouth + crucible pot
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.20, 0.08, 0.15)), p.emberMat, 0.50, STATION_TABLETOP_Y + 0.05, -0.17, {
    castShadow: false,
  });
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.065, 0.05, 0.09, 10)), p.ironMat, 0.50, STATION_TABLETOP_Y + 0.09, -0.15);

  // Tapered iron flue & chimney rising to y = 1.62m
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.11, 0.22, 0.26, 4)), p.ironMat, 0.50, 1.44, -0.32, {
    ry: Math.PI / 4,
  });
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.085, 0.10, 0.22, 8)), p.ironMat, 0.50, 1.59, -0.32);

  // Animated leather-and-oak bellows mounted on far-right side of furnace
  const bellows = new THREE.Group();
  bellows.position.set(0.76, STATION_TABLETOP_Y - 0.08, -0.22);
  addMesh(bellows, trackGeo(new THREE.BoxGeometry(0.26, 0.04, 0.22)), p.darkWoodMat, 0.08, 0.14, 0, { rz: -0.22 });
  addMesh(bellows, trackGeo(new THREE.BoxGeometry(0.22, 0.14, 0.18)), p.leatherMat, 0.07, 0.06, 0);
  addMesh(bellows, trackGeo(new THREE.BoxGeometry(0.26, 0.04, 0.22)), p.darkWoodMat, 0.08, -0.02, 0, { rz: 0.10 });
  addMesh(bellows, trackGeo(new THREE.CylinderGeometry(0.02, 0.035, 0.14, 8)), p.ironMat, -0.08, 0.04, 0, {
    rz: Math.PI / 2,
  });
  group.add(bellows);

  // Iron smithing hammer & tongs beside crucible
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.18, 0.02, 0.04)), p.ironMat, 0.38, STATION_TABLETOP_Y + 0.02, -0.12, {
    ry: 0.42,
  });

  addOutputPad(group, trackGeo, p.ironMat, p.copperMat);
  return { group, anim: { bellows } };
}

function buildAlchemyTableStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_alchemy_table';

  // Slender crossed dark-walnut & copper X-trestle legs (no heavy carpenter legs!)
  const trestleGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.98, 0.07));
  for (const sx of [-0.58, 0.58]) {
    addMesh(group, trestleGeo, p.darkWoodMat, sx, 0.43, 0, { rx: 0.62 });
    addMesh(group, trestleGeo, p.darkWoodMat, sx, 0.43, 0, { rx: -0.62 });
    addMesh(group, trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.09, 10)), p.copperMat, sx, 0.43, 0, {
      rz: Math.PI / 2,
    });
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.11, 0.05, 0.64)), p.darkWoodMat, sx, 0.025, 0);
  }
  // Stretcher bar + floor glass carboy
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.16, 0.05, 0.06)), p.darkWoodMat, 0, 0.43, 0);
  addMesh(group, trackGeo(new THREE.SphereGeometry(0.11, 10, 8)), p.glassEmeraldMat, -0.24, 0.12, -0.05, {
    castShadow: false,
  });

  // Dark-slate apothecary top trimmed in copper
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.50, 0.055, 0.80)), p.slateMat, 0, STATION_TABLETOP_Y - 0.0275, 0);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.54, 0.022, 0.84)), p.copperMat, 0, STATION_TABLETOP_Y - 0.05, 0);

  // Rear apothecary reagent shelf/arch (z = -0.35, clear of camera & open book)
  for (const px of [-0.36, 0.36]) {
    addMesh(group, trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.42, 8)), p.copperMat, px, STATION_TABLETOP_Y + 0.21, -0.35);
  }
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.84, 0.032, 0.14)), p.darkWoodMat, 0, STATION_TABLETOP_Y + 0.34, -0.35);

  // Colored glass phials lined along the upper apothecary shelf
  const phialSpecs: Array<[number, THREE.Material, number]> = [
    [-0.25, p.glassEmeraldMat, 0.10],
    [-0.12, p.glassAmberMat, 0.12],
    [0.0, p.glassCyanMat, 0.11],
    [0.13, p.glassEmeraldMat, 0.09],
    [0.25, p.glassAmberMat, 0.11],
  ];
  for (const [vx, vMat, vh] of phialSpecs) {
    addMesh(group, trackGeo(new THREE.CylinderGeometry(0.024, 0.032, vh, 8)), vMat, vx, STATION_TABLETOP_Y + 0.355 + vh * 0.5, -0.35, {
      castShadow: false,
    });
  }

  // 3x3 inlaid copper sigil plate
  addGridInlayBars(group, trackGeo, p.copperMat, p.slateMat, STATION_TABLETOP_Y);

  // Copper alembic & condenser coil at ANVIL_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 0.04, 12)),
    p.copperMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.02,
    STATION_ANVIL_LOCAL.z,
  );
  const crystalGlow = addMesh(
    group,
    trackGeo(new THREE.SphereGeometry(0.072, 12, 10)),
    p.glassCyanMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.095,
    STATION_ANVIL_LOCAL.z,
    { castShadow: false },
  );
  addMesh(
    group,
    trackGeo(new THREE.ConeGeometry(0.068, 0.11, 10)),
    p.copperMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.18,
    STATION_ANVIL_LOCAL.z,
  );
  // Angled condenser tube + mortar & pestle
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8)),
    p.copperMat,
    STATION_ANVIL_LOCAL.x - 0.09,
    STATION_TABLETOP_Y + 0.13,
    STATION_ANVIL_LOCAL.z + 0.04,
    { rz: 0.92, ry: 0.4 },
  );
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.048, 0.035, 0.055, 10)),
    p.stoneMat,
    STATION_ANVIL_LOCAL.x - 0.14,
    STATION_TABLETOP_Y + 0.028,
    STATION_ANVIL_LOCAL.z + 0.07,
  );

  addOutputPad(group, trackGeo, p.slateMat, p.copperMat);
  return { group, anim: { crystalGlow } };
}

function buildCarpentryBenchStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_carpentry_bench';

  // Twin splayed A-frame timber sawhorse trestles (x = ±0.54)
  const sawhorseLegGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.90, 0.08));
  for (const sx of [-0.54, 0.54]) {
    addMesh(group, sawhorseLegGeo, p.woodMat, sx, 0.43, -0.18, { rx: 0.25 });
    addMesh(group, sawhorseLegGeo, p.woodMat, sx, 0.43, 0.18, { rx: -0.25 });
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.11, 0.07, 0.72)), p.darkWoodMat, sx, 0.83, 0);
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.07, 0.05, 0.46)), p.woodMat, sx, 0.26, 0);
  }

  // Long wedged cross-beam holding stacked rough-hewn lumber beneath bench
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.42, 0.06, 0.10)), p.darkWoodMat, 0, 0.28, 0);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.24, 0.045, 0.16)), p.pineWoodMat, 0, 0.335, -0.06);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.18, 0.045, 0.14)), p.pineWoodMat, 0.03, 0.38, 0.04);

  // Light-pine planked tabletop with overhang
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.66, 0.062, 0.78)), p.pineWoodMat, 0, STATION_TABLETOP_Y - 0.031, 0);
  // Front bench-dog pegs
  for (const dx of [-0.46, -0.24, 0.28]) {
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.026, 0.03, 0.026)), p.darkWoodMat, dx, STATION_TABLETOP_Y + 0.012, 0.34);
  }

  // Rear steam-bending bow stave jig (z = -0.32)
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.68, 0.04, 0.10)), p.darkWoodMat, 0.02, STATION_TABLETOP_Y + 0.02, -0.33);
  for (const px of [-0.22, 0, 0.22]) {
    addMesh(group, trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 8)), p.woodMat, px, STATION_TABLETOP_Y + 0.09, -0.33);
  }
  addMesh(group, trackGeo(new THREE.TorusGeometry(0.24, 0.016, 6, 16, Math.PI * 0.68)), p.pineWoodMat, 0.02, STATION_TABLETOP_Y + 0.06, -0.33, {
    rx: 0.16,
    rz: 0.48,
  });

  // 3x3 inlaid joinery grid
  addGridInlayBars(group, trackGeo, p.darkWoodMat, p.pineWoodMat, STATION_TABLETOP_Y);

  // Timber block + steel tooth saw + wood hand-plane at ANVIL_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.24, 0.045, 0.12)),
    p.woodMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.024,
    STATION_ANVIL_LOCAL.z,
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.26, 0.009, 0.055)),
    p.silverMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.055,
    STATION_ANVIL_LOCAL.z,
    { ry: -0.35 },
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.06, 0.036, 0.05)),
    p.darkWoodMat,
    STATION_ANVIL_LOCAL.x + 0.11,
    STATION_TABLETOP_Y + 0.062,
    STATION_ANVIL_LOCAL.z + 0.04,
    { ry: -0.35 },
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.11, 0.04, 0.05)),
    p.pineWoodMat,
    STATION_ANVIL_LOCAL.x - 0.10,
    STATION_TABLETOP_Y + 0.022,
    STATION_ANVIL_LOCAL.z + 0.10,
    { ry: 0.22 },
  );

  addOutputPad(group, trackGeo, p.pineWoodMat, p.darkWoodMat);
  return { group, anim: {} };
}

function buildTailoringLoomStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_tailoring_loom';

  // Tall upright noble-wood loom arch posts rising cleanly at the rear (z = -0.34, y = 0..1.60)
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.09, 0.06, 0.78)), p.darkWoodMat, -0.58, 0.03, -0.02);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.09, 0.06, 0.78)), p.darkWoodMat, 0.64, 0.03, -0.02);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.08, 1.60, 0.09)), p.darkWoodMat, -0.38, 0.80, -0.34);
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.08, 1.60, 0.09)), p.darkWoodMat, 0.64, 0.80, -0.34);

  // Upper loom cloth beam, middle heddle bar & lower warp beam
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.18, 0.075, 0.08)), p.woodMat, 0.13, 1.56, -0.34);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.96, 10)), p.clothIndigoMat, 0.13, 1.47, -0.34, {
    rz: Math.PI / 2,
  });
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.06, 0.045, 0.05)), p.woodMat, 0.13, 1.24, -0.34);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.06, 0.055, 0.07)), p.darkWoodMat, 0.13, 0.36, -0.34);

  // Vertical fanned linen warp threads & partially woven tapestry band
  const threadGeo = trackGeo(new THREE.CylinderGeometry(0.004, 0.004, 1.10, 5));
  for (let i = 0; i < 11; i++) {
    const tx = -0.26 + i * 0.078;
    addMesh(group, threadGeo, p.linenMat, tx, 0.92, -0.34, { castShadow: false });
  }
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.82, 0.24, 0.014)), p.clothCrimsonMat, 0.13, 1.07, -0.34, {
    castShadow: false,
  });

  // Animated weaving shuttle resting along the heddle bar
  const shuttle = new THREE.Group();
  shuttle.position.set(0.13, 1.23, -0.31);
  addMesh(shuttle, trackGeo(new THREE.BoxGeometry(0.18, 0.026, 0.036)), p.pineWoodMat, 0, 0, 0);
  addMesh(shuttle, trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 6)), p.clothIndigoMat, 0, 0, 0, {
    rz: Math.PI / 2,
  });
  group.add(shuttle);

  // Front slender sewing-bench trestle legs + padded cutting table deck (y = 0.905)
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.038, 0.045, 0.84, 8)), p.darkWoodMat, -0.60, 0.42, 0.28);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.038, 0.045, 0.84, 8)), p.darkWoodMat, 0.62, 0.42, 0.28);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.48, 0.055, 0.72)), p.woodMat, 0.01, STATION_TABLETOP_Y - 0.0275, 0.04);

  // Cushioned indigo cutting mat + stitched 3x3 grid
  addGridInlayBars(group, trackGeo, p.goldMat, p.clothIndigoMat, STATION_TABLETOP_Y);

  // Side floor basket of rolled fabric bolts (x = -0.78)
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.30, 10)), p.woodMat, -0.78, 0.15, 0.04);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.34, 8)), p.clothCrimsonMat, -0.82, 0.26, 0.02, {
    rx: 0.16,
    rz: -0.22,
  });
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 8)), p.linenMat, -0.73, 0.24, 0.07, {
    rx: -0.14,
    rz: 0.18,
  });

  // Leather swatch, thread spools & tailoring shears at ANVIL_LOCAL
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.18, 0.016, 0.14)),
    p.leatherMat,
    STATION_ANVIL_LOCAL.x,
    STATION_TABLETOP_Y + 0.008,
    STATION_ANVIL_LOCAL.z + 0.02,
  );
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.055, 8)),
    p.clothCrimsonMat,
    STATION_ANVIL_LOCAL.x - 0.11,
    STATION_TABLETOP_Y + 0.028,
    STATION_ANVIL_LOCAL.z - 0.04,
  );
  addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.020, 0.020, 0.05, 8)),
    p.clothIndigoMat,
    STATION_ANVIL_LOCAL.x - 0.06,
    STATION_TABLETOP_Y + 0.025,
    STATION_ANVIL_LOCAL.z - 0.06,
  );
  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.14, 0.008, 0.018)),
    p.silverMat,
    STATION_ANVIL_LOCAL.x + 0.05,
    STATION_TABLETOP_Y + 0.022,
    STATION_ANVIL_LOCAL.z + 0.03,
    { ry: 0.55 },
  );

  addOutputPad(group, trackGeo, p.clothCrimsonMat, p.goldMat);
  return { group, anim: { shuttle } };
}

function buildEngineeringBenchStructure(
  p: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  const group = new THREE.Group();
  group.name = 'StationStructure_engineering_bench';

  // Riveted iron angle legs + diagonal steel X-braces
  const steelLegGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.84, 0.075));
  for (const [lx, lz] of [
    [-0.68, -0.32],
    [0.68, -0.32],
    [-0.68, 0.32],
    [0.68, 0.32],
  ]) {
    addMesh(group, steelLegGeo, p.ironMat, lx, 0.42, lz);
  }
  const backBraceGeo = trackGeo(new THREE.BoxGeometry(0.035, 1.44, 0.035));
  addMesh(group, backBraceGeo, p.ironMat, 0, 0.44, -0.32, { rz: 1.05 });
  addMesh(group, backBraceGeo, p.ironMat, 0, 0.44, -0.32, { rz: -1.05 });

  // Under-bench riveted 3-drawer metal tool cabinet on right side
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.46, 0.54, 0.58)), p.slateMat, 0.42, 0.54, 0);
  for (let d = 0; d < 3; d++) {
    const dy = 0.37 + d * 0.16;
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.40, 0.12, 0.03)), p.ironMat, 0.42, dy, 0.295);
    addMesh(group, trackGeo(new THREE.BoxGeometry(0.11, 0.018, 0.025)), p.goldMat, 0.42, dy, 0.315);
  }

  // Brushed technical slate drafting top framed in steel rails
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.56, 0.06, 0.84)), p.slateMat, 0, STATION_TABLETOP_Y - 0.03, 0);
  addMesh(group, trackGeo(new THREE.BoxGeometry(1.60, 0.035, 0.88)), p.ironMat, 0, STATION_TABLETOP_Y - 0.05, 0);

  // Brass parallel drafting bar along rear of work grid
  addMesh(group, trackGeo(new THREE.BoxGeometry(0.70, 0.012, 0.032)), p.goldMat, 0, STATION_TABLETOP_Y + 0.008, -0.30);

  // 3x3 precision steel & brass hex plate
  addGridInlayBars(group, trackGeo, p.goldMat, p.ironMat, STATION_TABLETOP_Y);

  // Interlocked animated brass gears + cast-iron screw vise at ANVIL_LOCAL
  const gears: THREE.Mesh[] = [];
  const mainGear = addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.018, 12)),
    p.goldMat,
    STATION_ANVIL_LOCAL.x - 0.03,
    STATION_TABLETOP_Y + 0.014,
    STATION_ANVIL_LOCAL.z + 0.02,
  );
  const subGear = addMesh(
    group,
    trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.018, 8)),
    p.copperMat,
    STATION_ANVIL_LOCAL.x + 0.08,
    STATION_TABLETOP_Y + 0.014,
    STATION_ANVIL_LOCAL.z + 0.04,
  );
  gears.push(mainGear, subGear);

  addMesh(
    group,
    trackGeo(new THREE.BoxGeometry(0.11, 0.075, 0.09)),
    p.ironMat,
    STATION_ANVIL_LOCAL.x + 0.06,
    STATION_TABLETOP_Y + 0.038,
    STATION_ANVIL_LOCAL.z - 0.06,
  );

  // Articulated brass magnifying lamp on rear-right corner (z = -0.34, y up to 1.38m)
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 0.03, 10)), p.ironMat, 0.68, STATION_TABLETOP_Y + 0.015, -0.34);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.34, 8)), p.goldMat, 0.68, STATION_TABLETOP_Y + 0.18, -0.34);
  addMesh(group, trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8)), p.goldMat, 0.61, STATION_TABLETOP_Y + 0.39, -0.28, {
    rz: 0.72,
    rx: 0.42,
  });
  addMesh(group, trackGeo(new THREE.ConeGeometry(0.065, 0.08, 10)), p.bronzeMat, 0.54, STATION_TABLETOP_Y + 0.43, -0.23, {
    rx: 0.35,
  });
  addMesh(group, trackGeo(new THREE.SphereGeometry(0.035, 8, 6)), p.glassAmberMat, 0.54, STATION_TABLETOP_Y + 0.40, -0.22, {
    castShadow: false,
  });

  addOutputPad(group, trackGeo, p.ironMat, p.goldMat);
  return { group, anim: { gears } };
}

export function buildCraftingStationStructureGroup(
  stationType: CraftingStationType,
  palette: CraftingStationPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): BuiltCraftingStationStructure {
  switch (stationType) {
    case 'campfire':
      return buildCampfireStructure(palette, trackGeo);
    case 'forge_hearth':
      return buildForgeHearthStructure(palette, trackGeo);
    case 'alchemy_table':
      return buildAlchemyTableStructure(palette, trackGeo);
    case 'carpentry_bench':
      return buildCarpentryBenchStructure(palette, trackGeo);
    case 'tailoring_loom':
      return buildTailoringLoomStructure(palette, trackGeo);
    case 'engineering_bench':
      return buildEngineeringBenchStructure(palette, trackGeo);
    case 'workbench_3x3':
    default:
      return buildWorkbenchStructure(palette, trackGeo);
  }
}

export function animateCraftingStationStructure(
  anim: CraftingStationAnimHandles | undefined,
  elapsed: number,
  seedOffset = 0,
  lit = true,
): void {
  if (!anim) return;
  const t = elapsed + seedOffset;
  if (anim.flames) {
    for (let i = 0; i < anim.flames.length; i++) {
      const f = anim.flames[i];
      f.visible = lit;
      if (!lit) continue;
      const phase = t * (6.2 + (i % 3) * 1.1) + i * 1.37;
      f.scale.set(
        0.94 + Math.sin(phase * 1.3) * 0.08,
        0.90 + Math.sin(phase) * 0.16,
        0.94 + Math.cos(phase * 1.1) * 0.08,
      );
      f.rotation.y = i * 0.8 + Math.sin(phase * 0.5) * 0.18;
    }
  }
  if (anim.bellows) {
    const breathe = 0.88 + Math.sin(t * 2.1) * 0.12;
    anim.bellows.scale.y = breathe;
  }
  if (anim.gears) {
    if (anim.gears[0]) anim.gears[0].rotation.y = t * 0.65;
    if (anim.gears[1]) anim.gears[1].rotation.y = -t * 1.05;
  }
  if (anim.shuttle) {
    anim.shuttle.position.x = 0.13 + Math.sin(t * 1.45) * 0.24;
  }
  if (anim.crystalGlow) {
    const pulse = 1.0 + Math.sin(t * 2.4) * 0.05;
    anim.crystalGlow.scale.setScalar(pulse);
  }
}
