import { compileVoxelGridToGeometry, CompiledVoxelResult, VoxelGrid } from './voxelCharacterBuilder';

export const VOXEL_UNIT_M = 0.032;

/**
 * Material slot indices emitted into voxel BufferGeometry groups:
 * 0 = Matte skin / hair / linen cloth
 * 1 = Oiled leather (belt, wrist bracers, cuffed boots, tunic lacing)
 * 2 = Metallic brass / gold (belt buckle)
 */
export const VOXEL_MAT_MATTE = 0;
export const VOXEL_MAT_LEATHER = 1;
export const VOXEL_MAT_BRASS = 2;

export const ADVENTURER_PALETTE = {
  // Skin & Face
  skinLight: 0xf0c7a0,
  skinMain: 0xe4b48a,
  skinShadow: 0xd49d72,
  skinDeep: 0xc58d63,
  mouth: 0xb57754,
  eyeSclera: 0xf7f3ec,
  eyePupil: 0x1e1511,

  // Hair (stepped multi-tone chestnut brown)
  hairLight: 0x7b4f31,
  hairMain: 0x5e3a23,
  hairMid: 0x4d2e1b,
  hairDark: 0x3b2113,

  // Cream/Beige Linen Tunic & Chest Lacing
  shirtLight: 0xe5d6bd,
  shirtMain: 0xd8c7ac,
  shirtShadow: 0xc4b296,
  laceLeather: 0x6b4328,

  // Belt, Bracers & Boots
  leatherMain: 0x5b3923,
  leatherDark: 0x462a19,
  bootCuff: 0x8c5c35,
  bootMain: 0x744929,
  bootShadow: 0x5c381f,
  bootSole: 0x3b2517,

  // Brass Buckle
  brassHighlight: 0xdfb04c,
  brassMain: 0xc68e32,

  // Trousers
  pantsMain: 0x4d392e,
  pantsShadow: 0x3d2c23,

  // Optional Modular Voxel Armor Overlays (hidden by default)
  steelLight: 0xd3dde6,
  steelMain: 0xb9c5d1,
  steelDark: 0x8d9aa8,
  bronzeMain: 0xc79248,
  runeGlow: 0x5eead4,
} as const;

export interface VoxelAdventurerGeometries {
  head: CompiledVoxelResult;
  torso: CompiledVoxelResult;
  pelvis: CompiledVoxelResult;
  buckle: CompiledVoxelResult;
  upperArmL: CompiledVoxelResult;
  upperArmR: CompiledVoxelResult;
  forearmL: CompiledVoxelResult;
  forearmR: CompiledVoxelResult;
  thighL: CompiledVoxelResult;
  thighR: CompiledVoxelResult;
  calfBootUpperL: CompiledVoxelResult;
  calfBootUpperR: CompiledVoxelResult;
  footBootLowerL: CompiledVoxelResult;
  footBootLowerR: CompiledVoxelResult;
  // Optional voxel armor overlays
  helm: CompiledVoxelResult;
  chestArmor: CompiledVoxelResult;
  pauldronL: CompiledVoxelResult;
  pauldronR: CompiledVoxelResult;
  gloveArmorL: CompiledVoxelResult;
  gloveArmorR: CompiledVoxelResult;
  legArmorL: CompiledVoxelResult;
  legArmorR: CompiledVoxelResult;
  bootArmorUpperL: CompiledVoxelResult;
  bootArmorUpperR: CompiledVoxelResult;
  bootArmorLowerL: CompiledVoxelResult;
  bootArmorLowerR: CompiledVoxelResult;
}

/**
 * Sculpts the young adventurer head with neck, expressive voxel eyes/mouth, ears,
 * and rich volumetric tousled hair (bangs, sideburns, crown tufts, nape locks).
 * Pivot sits at bottom of neck base `(0, 0, 0)` in `headGroup` space (`y = 1.50m`).
 */
export function buildVoxelHead(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Neck bridging cleanly into torso collar
  g.fillBox(-2, -1, -2, 1, 1, 1, P.skinShadow, VOXEL_MAT_MATTE);

  // Core head block: 12 wide (-6..+5) x 11 tall (2..12) x 11 deep (-5..+5)
  g.fillBox(-6, 2, -5, 5, 12, 5, P.skinMain, VOXEL_MAT_MATTE);

  // Subtle jaw bevel on outer lower corners + cheek/chin shading
  g.clearBox(-6, 2, 5, -6, 2, 5);
  g.clearBox(5, 2, 5, 5, 2, 5);
  g.clearBox(-6, 2, -5, -6, 2, -4);
  g.clearBox(5, 2, -5, 5, 2, -4);
  g.fillBox(-6, 3, -4, -6, 6, 4, P.skinShadow, VOXEL_MAT_MATTE);
  g.fillBox(5, 3, -4, 5, 6, 4, P.skinShadow, VOXEL_MAT_MATTE);
  g.fillBox(-5, 2, 5, 4, 2, 5, P.skinShadow, VOXEL_MAT_MATTE);
  g.fillBox(-5, 4, 5, -4, 4, 5, P.skinLight, VOXEL_MAT_MATTE);
  g.fillBox(3, 4, 5, 4, 4, 5, P.skinLight, VOXEL_MAT_MATTE);
  g.fillBox(-1, 5, 5, 0, 6, 5, P.skinLight, VOXEL_MAT_MATTE);

  // Ears (1 voxel proud on left/right sides)
  g.fillBox(-7, 5, 0, -7, 6, 1, P.skinShadow, VOXEL_MAT_MATTE);
  g.fillBox(6, 5, 0, 6, 6, 1, P.skinShadow, VOXEL_MAT_MATTE);

  // Expressive 2x2 voxel eyes (outer white sclera + inner dark pupil)
  g.fillBox(-3, 6, 5, -3, 7, 5, P.eyeSclera, VOXEL_MAT_MATTE);
  g.fillBox(-2, 6, 5, -2, 7, 5, P.eyePupil, VOXEL_MAT_MATTE);
  g.fillBox(1, 6, 5, 1, 7, 5, P.eyePupil, VOXEL_MAT_MATTE);
  g.fillBox(2, 6, 5, 2, 7, 5, P.eyeSclera, VOXEL_MAT_MATTE);

  // Dark brow line directly above eyes
  g.fillBox(-3, 8, 5, -2, 8, 5, P.hairDark, VOXEL_MAT_MATTE);
  g.fillBox(1, 8, 5, 2, 8, 5, P.hairDark, VOXEL_MAT_MATTE);

  // Calm adventure mouth
  g.fillBox(-1, 3, 5, 0, 3, 5, P.mouth, VOXEL_MAT_MATTE);

  // --- Rich Volumetric Stepped Tousled Hair (matching reference sheet) ---
  // Main top hair dome (y = 11..14)
  g.fillBox(-6, 11, -5, 5, 13, 5, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-6, 14, -5, 5, 14, 4, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-5, 15, -4, 4, 15, 3, P.hairMid, VOXEL_MAT_MATTE);

  // Back hair curtain & thick staggered sculptural locks (z = -7..-5)
  g.fillBox(-6, 3, -6, 5, 14, -5, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-5, 2, -6, 4, 2, -6, P.hairDark, VOXEL_MAT_MATTE);
  // Sculpted back clusters (z = -7 and z = -8 tufts)
  g.fillBox(-6, 6, -7, -3, 13, -7, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-2, 4, -7, 1, 14, -7, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(2, 6, -7, 5, 13, -7, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-4, 9, -8, -2, 12, -8, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(0, 7, -8, 2, 11, -8, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(-1, 12, -8, 3, 14, -8, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-5, 4, -7, -4, 6, -7, P.hairDark, VOXEL_MAT_MATTE);
  g.fillBox(3, 4, -7, 4, 6, -7, P.hairDark, VOXEL_MAT_MATTE);

  // Side hair mass, temple tufts & sculpted sideburns
  g.fillBox(-7, 7, -5, -7, 13, 3, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(6, 7, -5, 6, 13, 3, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-7, 5, -5, -7, 6, -1, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(6, 5, -5, 6, 6, -1, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-7, 6, 2, -7, 10, 4, P.hairDark, VOXEL_MAT_MATTE); // left sideburn
  g.fillBox(6, 6, 2, 6, 10, 4, P.hairDark, VOXEL_MAT_MATTE); // right sideburn
  // Outer side tousled tufts (x = -8 and +7)
  g.fillBox(-8, 9, -4, -8, 13, 2, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(7, 9, -4, 7, 13, 2, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-8, 11, -2, -8, 14, 1, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(7, 11, -2, 7, 14, 1, P.hairLight, VOXEL_MAT_MATTE);

  // Front forehead hair & asymmetric stepped overhanging bangs (z = +5..+7)
  g.fillBox(-6, 10, 5, 5, 13, 5, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-6, 8, 5, -4, 9, 5, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(3, 8, 5, 5, 9, 5, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-1, 9, 5, 0, 9, 5, P.hairDark, VOXEL_MAT_MATTE);
  // Thick sculpted brow locks (z = +6)
  g.fillBox(-6, 9, 6, -4, 13, 6, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-3, 10, 6, 2, 14, 6, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(-1, 8, 6, 0, 10, 6, P.hairMain, VOXEL_MAT_MATTE); // asymmetric central bang lock
  g.fillBox(-4, 9, 6, -3, 9, 6, P.hairDark, VOXEL_MAT_MATTE);
  g.fillBox(3, 9, 6, 5, 13, 6, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(4, 8, 6, 5, 8, 6, P.hairDark, VOXEL_MAT_MATTE);
  // Extra forward crown tufts (z = +7)
  g.fillBox(-4, 11, 7, -2, 13, 7, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(1, 11, 7, 3, 13, 7, P.hairMain, VOXEL_MAT_MATTE);

  // Lofted crown spiky/tousled voxel clusters (y = 15..17) matching reference profile
  g.fillBox(-6, 14, -4, -4, 15, 2, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(3, 14, -4, 5, 15, 2, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(-5, 16, -3, -2, 16, 1, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(1, 16, -2, 4, 16, 2, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-2, 16, 1, 1, 17, 3, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(-3, 16, -5, 0, 16, -2, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(0, 17, -4, 2, 17, -1, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(-4, 15, -6, -1, 15, -4, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(1, 15, -6, 4, 15, -4, P.hairLight, VOXEL_MAT_MATTE);

  // Additional stepped fringe locks give the hair a more layered, sculpted silhouette.
  g.fillBox(-5, 8, 7, -4, 10, 7, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(-3, 9, 7, -2, 11, 7, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(2, 8, 7, 3, 10, 7, P.hairMid, VOXEL_MAT_MATTE);
  g.fillBox(4, 9, 7, 5, 11, 7, P.hairMain, VOXEL_MAT_MATTE);
  g.fillBox(-7, 12, 4, -7, 14, 5, P.hairLight, VOXEL_MAT_MATTE);
  g.fillBox(6, 12, 4, 6, 14, 5, P.hairLight, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0.5],
  });
}

export const PROCEDURAL_HEAD_BOUNDS_LOCAL = {
  minX: -6 * VOXEL_UNIT_M,
  maxX: 6 * VOXEL_UNIT_M,
  minY: 2 * VOXEL_UNIT_M,
  maxY: 13 * VOXEL_UNIT_M,
  minZ: (-5 - 0.5) * VOXEL_UNIT_M,
  maxZ: (6 - 0.5) * VOXEL_UNIT_M,
  centerX: 0,
  centerY: 7.5 * VOXEL_UNIT_M,
  centerZ: 0,
};

/**
 * Bare customizable head base (neck + cranium + ears) without baked hair, eyes, or mouth,
 * used when CharacterAppearanceConfig customizes a procedural_fallback rig.
 */
export function buildBareVoxelHead(
  skinBaseHex: number = ADVENTURER_PALETTE.skinMain,
  skinShadowHex: number = ADVENTURER_PALETTE.skinShadow,
  skinHighlightHex: number = ADVENTURER_PALETTE.skinLight,
): CompiledVoxelResult {
  const g = new VoxelGrid();

  // Neck bridging cleanly into torso collar
  g.fillBox(-2, -1, -2, 1, 1, 1, skinShadowHex, VOXEL_MAT_MATTE);

  // Core head block: 12 wide (-6..+5) x 11 tall (2..12) x 11 deep (-5..+5)
  g.fillBox(-6, 2, -5, 5, 12, 5, skinBaseHex, VOXEL_MAT_MATTE);

  // Subtle jaw bevel + cheek/brow highlights
  g.fillBox(-6, 3, -4, -6, 6, 4, skinShadowHex, VOXEL_MAT_MATTE);
  g.fillBox(5, 3, -4, 5, 6, 4, skinShadowHex, VOXEL_MAT_MATTE);
  g.fillBox(-5, 2, 5, 4, 2, 5, skinShadowHex, VOXEL_MAT_MATTE);
  g.fillBox(-5, 4, 5, -4, 4, 5, skinHighlightHex, VOXEL_MAT_MATTE);
  g.fillBox(3, 4, 5, 4, 4, 5, skinHighlightHex, VOXEL_MAT_MATTE);

  // Ears
  g.fillBox(-7, 5, 0, -7, 6, 1, skinShadowHex, VOXEL_MAT_MATTE);
  g.fillBox(6, 5, 0, 6, 6, 1, skinShadowHex, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0.5],
  });
}

/**
 * Sculpts the light beige/cream V-neck linen shirt torso with chest lacing and collar folds.
 * Pivot sits at waist top `(0, 0, 0)` in `spine` space (`y = 1.00m`).
 */
export function buildVoxelTorso(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Main chest block: 14 wide (-7..+6) x 15 tall (0..14) x 8 deep (-4..+3)
  g.fillBox(-7, 0, -4, 6, 14, 3, P.shirtMain, VOXEL_MAT_MATTE);

  // Subtle front lighting & side/back linen fold shading
  g.fillBox(-5, 1, 3, 4, 13, 3, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(-7, 0, -4, -7, 13, -2, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(6, 0, -4, 6, 13, -2, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-4, 1, -4, -3, 12, -4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(2, 1, -4, 3, 12, -4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-1, 2, -4, 0, 13, -4, P.shirtShadow, VOXEL_MAT_MATTE);

  // Taper outer shoulder corners by 1 voxel for cleaner sloped arm silhouette
  g.clearBox(-7, 14, -4, -7, 14, 3);
  g.clearBox(6, 14, -4, 6, 14, 3);
  g.clearBox(-7, 13, -4, -7, 13, -4);
  g.clearBox(6, 13, -4, 6, 13, -4);
  g.clearBox(-7, 13, 3, -7, 13, 3);
  g.clearBox(6, 13, 3, 6, 13, 3);

  // Raised linen collar rim around neck
  g.fillBox(-3, 15, -3, 2, 15, 2, P.shirtLight, VOXEL_MAT_MATTE);
  g.clearBox(-2, 15, -2, 1, 15, 2); // open neck cavity in front/top

  // Recessed V-neck opening revealing bare chest skin
  g.fillBox(-2, 11, 2, 1, 14, 2, P.skinMain, VOXEL_MAT_MATTE);
  g.fillBox(-1, 10, 2, 0, 10, 2, P.skinShadow, VOXEL_MAT_MATTE);
  g.clearBox(-2, 13, 3, 1, 14, 3);
  g.clearBox(-1, 11, 3, 0, 12, 3);

  // Criss-cross leather chest lacing (proud/inset 3D voxels matching reference image)
  g.set(-2, 13, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(1, 13, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(-1, 12, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(0, 12, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(-2, 11, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(1, 11, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(-1, 10, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(0, 10, 3, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(-1, 9, 4, P.laceLeather, VOXEL_MAT_LEATHER);
  g.set(0, 9, 4, P.laceLeather, VOXEL_MAT_LEATHER);

  // Small raised linen folds, edge stitching and side seams add cloth definition.
  g.fillBox(-6, 2, 4, -6, 4, 4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(5, 2, 4, 5, 4, 4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-4, 1, 4, -3, 1, 4, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(2, 2, 4, 3, 2, 4, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(-5, 5, 4, -4, 5, 4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(3, 7, 4, 4, 8, 4, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-6, 12, 4, -4, 12, 4, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(3, 12, 4, 5, 12, 4, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(-8, 2, -2, -8, 10, 0, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(7, 2, -2, 7, 10, 0, P.shirtShadow, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts pelvis trousers, overhanging tunic hem tails, and dark brown leather belt.
 * Pivot sits at `hips` `(0, 0, 0)` (`y = 0.90m`).
 */
export function buildVoxelPelvis(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Trouser hip core (-3..0 -> 0.804..0.932m)
  g.fillBox(-7, -3, -4, 6, 0, 3, P.pantsMain, VOXEL_MAT_MATTE);
  g.fillBox(-2, -3, -4, 1, -2, 3, P.pantsShadow, VOXEL_MAT_MATTE);

  // Peeking beige shirt tails below belt (sides, back, and split front flanks)
  g.fillBox(-7, -1, -4, -3, 0, 3, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(2, -1, -4, 6, 0, 3, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-7, -1, -4, 6, 0, -3, P.shirtShadow, VOXEL_MAT_MATTE);
  g.fillBox(-6, -1, 3, -3, 0, 3, P.shirtMain, VOXEL_MAT_MATTE);
  g.fillBox(2, -1, 3, 5, 0, 3, P.shirtMain, VOXEL_MAT_MATTE);

  // Dark brown leather belt wrapping 1 voxel proud around waist (y = +1..+3 -> 0.932..1.028m)
  g.fillBox(-8, 1, -5, 7, 3, 4, P.leatherMain, VOXEL_MAT_LEATHER);
  g.fillBox(-8, 1, -5, 7, 1, 4, P.leatherDark, VOXEL_MAT_LEATHER);
  g.fillBox(-2, 1, 4, 1, 3, 4, P.leatherDark, VOXEL_MAT_LEATHER); // recessed leather behind buckle

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts the hollow 4x4 voxel golden/brass square belt buckle in `hips` space.
 */
export function buildVoxelBuckle(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  g.fillBox(-2, 0, 5, 1, 3, 5, P.brassMain, VOXEL_MAT_BRASS);
  g.fillBox(-2, 3, 5, 1, 3, 5, P.brassHighlight, VOXEL_MAT_BRASS);
  g.clearBox(-1, 1, 5, 0, 2, 5); // true hollow square center

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts upper arm: sloped short cuffed linen sleeve + bare upper-elbow skin.
 * Pivot sits at `shoulder` `(0, 0, 0)` (`y = 1.47m`).
 */
export function buildVoxelUpperArm(side: -1 | 1): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Sloped short-sleeve shoulder cap (y = -3 .. +1) with rounded outer bevel
  const innerX = side < 0 ? 2 : -3;
  const outerX = side < 0 ? -3 : 2;
  g.fillBox(-2, 1, -2, 1, 1, 1, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(-3, -3, -3, 2, 0, 2, P.shirtMain, VOXEL_MAT_MATTE);
  g.clearBox(outerX, 0, -3, outerX, 0, 2); // sloped outer shoulder step!
  g.set(innerX, 1, -1, P.shirtMain, VOXEL_MAT_MATTE);
  g.set(innerX, 1, 0, P.shirtMain, VOXEL_MAT_MATTE);

  // Rolled short-sleeve cuff (y = -5 .. -4)
  g.fillBox(-3, -5, -3, 2, -4, 2, P.shirtLight, VOXEL_MAT_MATTE);
  g.fillBox(-3, -5, -3, 2, -5, -3, P.shirtShadow, VOXEL_MAT_MATTE);

  // Bare skin upper arm down to elbow (y = -10 .. -6)
  g.fillBox(-2, -10, -2, 1, -6, 1, P.skinMain, VOXEL_MAT_MATTE);
  g.fillBox(-2, -6, -2, 1, -6, 1, P.skinShadow, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts forearm + dark leather wrist bracer + sturdy empty bare voxel hand with sculpted thumb.
 * Pivot sits at `elbow` `(0, 0, 0)` (`y = 1.17m`), palm centered around `y = -0.272m`.
 */
export function buildVoxelForearm(side: -1 | 1): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Bare upper forearm (y = -2 .. 0)
  g.fillBox(-2, -2, -2, 1, 0, 1, P.skinMain, VOXEL_MAT_MATTE);

  // Dark brown leather wrist bracer (y = -6 .. -3)
  g.fillBox(-3, -6, -3, 2, -3, 2, P.leatherMain, VOXEL_MAT_LEATHER);
  g.fillBox(-3, -6, -3, 2, -6, 2, P.leatherDark, VOXEL_MAT_LEATHER);
  g.fillBox(-3, -3, -3, 2, -3, 2, P.leatherDark, VOXEL_MAT_LEATHER);

  // Sturdy empty bare voxel hand (5 wide x 4 tall x 4 deep, centered at y = -0.272m)
  const palmLeft = side < 0 ? -3 : -2;
  const palmRight = side < 0 ? 1 : 2;
  g.fillBox(palmLeft, -10, -2, palmRight, -7, 1, P.skinMain, VOXEL_MAT_MATTE);
  g.fillBox(palmLeft, -10, -1, palmRight, -10, 1, P.skinShadow, VOXEL_MAT_MATTE);
  // Sculpted thumb on inner-forward palm
  const thumbX = side < 0 ? 1 : -2;
  g.fillBox(thumbX, -9, 2, thumbX, -7, 2, P.skinLight, VOXEL_MAT_MATTE);
  // Subtle finger/knuckle segmentation makes the empty hands read less like mittens.
  const fingerStart = side < 0 ? -3 : -2;
  for (let finger = 0; finger < 4; finger++) {
    const fx = fingerStart + finger;
    g.set(fx, -8, 2, P.skinLight, VOXEL_MAT_MATTE);
    g.set(fx, -9, 2, P.skinMain, VOXEL_MAT_MATTE);
  }
  g.fillBox(palmLeft, -10, 0, palmRight, -10, 1, P.skinDeep, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts upper thigh trousers.
 * Pivot sits at `hip` `(0, 0, 0)` (`y = 0.85m`), reaching down to knee (`-0.37m`).
 */
export function buildVoxelThigh(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  g.fillBox(-3, -11, -3, 2, 1, 2, P.pantsMain, VOXEL_MAT_MATTE);
  g.fillBox(-2, -12, -2, 1, -12, 1, P.pantsShadow, VOXEL_MAT_MATTE); // knee cap joint overlap
  g.fillBox(-3, -11, -3, 2, -1, -3, P.pantsShadow, VOXEL_MAT_MATTE);
  // Tailored trouser seams and restrained knee folds in the same brown fabric palette.
  g.fillBox(-3, -7, 3, -3, -5, 3, P.pantsShadow, VOXEL_MAT_MATTE);
  g.fillBox(2, -6, 3, 2, -4, 3, P.pantsShadow, VOXEL_MAT_MATTE);
  g.fillBox(-2, -10, 3, 1, -10, 3, P.pantsShadow, VOXEL_MAT_MATTE);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts lower calf trousers + cuffed brown leather boot upper shaft.
 * Pivot sits at `knee` `(0, 0, 0)` (`y = 0.48m`), reaching down to ankle (`-0.352m`).
 */
export function buildVoxelCalfBootUpper(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Knee overlap & trouser calf (y = -4 .. +1)
  g.fillBox(-2, 1, -2, 1, 1, 1, P.pantsShadow, VOXEL_MAT_MATTE);
  g.fillBox(-3, -4, -3, 2, 0, 2, P.pantsMain, VOXEL_MAT_MATTE);
  g.fillBox(-3, -4, -3, 2, -1, -3, P.pantsShadow, VOXEL_MAT_MATTE);

  // Iconic thick rolled boot cuff (y = -7 .. -5, 1 voxel proud all around)
  g.fillBox(-4, -7, -4, 3, -5, 3, P.bootCuff, VOXEL_MAT_LEATHER);
  g.fillBox(-4, -7, -4, 3, -7, 3, P.bootMain, VOXEL_MAT_LEATHER);
  g.fillBox(-4, -5, -4, 3, -5, -4, P.bootShadow, VOXEL_MAT_LEATHER);

  // Lower boot shaft down to ankle pivot (y = -11 .. -8)
  g.fillBox(-3, -11, -3, 2, -8, 2, P.bootMain, VOXEL_MAT_LEATHER);
  g.fillBox(-3, -11, -3, 2, -10, -3, P.bootShadow, VOXEL_MAT_LEATHER);
  // Layered boot stitching and side panels add definition without looking like armor.
  g.fillBox(-4, -6, 3, 3, -6, 3, P.bootShadow, VOXEL_MAT_LEATHER);
  g.fillBox(-4, -5, 2, -4, -3, 2, P.bootCuff, VOXEL_MAT_LEATHER);
  g.fillBox(3, -5, 2, 3, -3, 2, P.bootCuff, VOXEL_MAT_LEATHER);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Sculpts lower cuffed leather boot foot & flat sole flush at `y = 0.000m` in `idle`.
 * Pivot sits at `ankle` `(0, -0.352, 0)` (`y = 0.128m` world -> `y = -4` reaches exact `y = 0`).
 */
export function buildVoxelFootBootLower(): CompiledVoxelResult {
  const g = new VoxelGrid();
  const P = ADVENTURER_PALETTE;

  // Ankle joint overlap & upper foot vamp (y = -2 .. 0)
  g.fillBox(-3, -2, -3, 2, 0, 4, P.bootMain, VOXEL_MAT_LEATHER);
  // Sturdy forward boot toe box (z = +5..+6)
  g.fillBox(-3, -2, 5, 2, -1, 6, P.bootMain, VOXEL_MAT_LEATHER);
  g.fillBox(-2, -1, 4, 1, 0, 5, P.bootCuff, VOXEL_MAT_LEATHER);
  g.fillBox(-2, -1, 6, 1, -1, 6, P.bootCuff, VOXEL_MAT_LEATHER);

  // Dark espresso leather tread sole (y = -4 .. -3 -> bottom at exact y = 0.000m)
  g.fillBox(-3, -4, -4, 2, -3, 6, P.bootSole, VOXEL_MAT_LEATHER);

  return compileVoxelGridToGeometry(g, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });
}

/**
 * Optional modular voxel armor overlays (only visible when player actually equips armor).
 */
function buildOptionalArmorOverlays(): Pick<
  VoxelAdventurerGeometries,
  | 'helm'
  | 'chestArmor'
  | 'pauldronL'
  | 'pauldronR'
  | 'gloveArmorL'
  | 'gloveArmorR'
  | 'legArmorL'
  | 'legArmorR'
  | 'bootArmorUpperL'
  | 'bootArmorUpperR'
  | 'bootArmorLowerL'
  | 'bootArmorLowerR'
> {
  const P = ADVENTURER_PALETTE;

  // Voxel Steel Helm
  const helmGrid = new VoxelGrid();
  helmGrid.fillBox(-7, 7, -6, 6, 14, 6, P.steelMain, VOXEL_MAT_BRASS);
  helmGrid.clearBox(-5, 7, 6, 4, 9, 6); // open face visor
  helmGrid.fillBox(-1, 11, -6, 0, 15, 6, P.bronzeMain, VOXEL_MAT_BRASS); // bronze crest
  helmGrid.fillBox(-6, 4, -6, 5, 7, -5, P.steelDark, VOXEL_MAT_BRASS); // neck guard
  const helm = compileVoxelGridToGeometry(helmGrid, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0.5],
  });

  // Voxel Breastplate
  const chestGrid = new VoxelGrid();
  chestGrid.fillBox(-8, 3, -5, 7, 13, 4, P.steelMain, VOXEL_MAT_BRASS);
  chestGrid.clearBox(-6, 3, -3, 5, 13, 2); // hollow shell around torso
  chestGrid.fillBox(-2, 7, 4, 1, 10, 4, P.runeGlow, VOXEL_MAT_MATTE);
  const chestArmor = compileVoxelGridToGeometry(chestGrid, {
    voxelSize: VOXEL_UNIT_M,
    pivotVoxel: [0, 0, 0],
  });

  // Voxel Pauldrons
  const buildPauldron = (side: -1 | 1) => {
    const pg = new VoxelGrid();
    pg.fillBox(-4, -3, -4, 3, 2, 3, P.steelLight, VOXEL_MAT_BRASS);
    pg.fillBox(side < 0 ? -4 : 3, -3, -3, side < 0 ? -4 : 3, 1, 2, P.bronzeMain, VOXEL_MAT_BRASS);
    return compileVoxelGridToGeometry(pg, { voxelSize: VOXEL_UNIT_M, pivotVoxel: [0, 0, 0] });
  };

  // Voxel Gauntlets
  const buildGloveArmor = () => {
    const gg = new VoxelGrid();
    gg.fillBox(-3, -7, -3, 2, -2, 2, P.steelMain, VOXEL_MAT_BRASS);
    gg.fillBox(-3, -7, -3, 2, -7, 2, P.bronzeMain, VOXEL_MAT_BRASS);
    return compileVoxelGridToGeometry(gg, { voxelSize: VOXEL_UNIT_M, pivotVoxel: [0, 0, 0] });
  };

  // Voxel Greaves
  const buildLegArmor = () => {
    const lg = new VoxelGrid();
    lg.fillBox(-3, -12, -3, 2, -1, 3, P.steelMain, VOXEL_MAT_BRASS);
    lg.fillBox(-2, -12, 3, 1, -9, 3, P.steelLight, VOXEL_MAT_BRASS);
    return compileVoxelGridToGeometry(lg, { voxelSize: VOXEL_UNIT_M, pivotVoxel: [0, 0, 0] });
  };

  // Voxel Armored Boot Upper + Lower
  const buildBootArmorUpper = () => {
    const bg = new VoxelGrid();
    bg.fillBox(-4, -9, -4, 3, -4, 3, P.bronzeMain, VOXEL_MAT_BRASS);
    return compileVoxelGridToGeometry(bg, { voxelSize: VOXEL_UNIT_M, pivotVoxel: [0, 0, 0] });
  };
  const buildBootArmorLower = () => {
    const bg = new VoxelGrid();
    bg.fillBox(-4, -4, -3, 3, 0, 6, P.steelDark, VOXEL_MAT_BRASS);
    bg.fillBox(-3, -2, 4, 2, 0, 6, P.steelLight, VOXEL_MAT_BRASS);
    return compileVoxelGridToGeometry(bg, { voxelSize: VOXEL_UNIT_M, pivotVoxel: [0, 0, 0] });
  };

  return {
    helm,
    chestArmor,
    pauldronL: buildPauldron(-1),
    pauldronR: buildPauldron(1),
    gloveArmorL: buildGloveArmor(),
    gloveArmorR: buildGloveArmor(),
    legArmorL: buildLegArmor(),
    legArmorR: buildLegArmor(),
    bootArmorUpperL: buildBootArmorUpper(),
    bootArmorUpperR: buildBootArmorUpper(),
    bootArmorLowerL: buildBootArmorLower(),
    bootArmorLowerR: buildBootArmorLower(),
  };
}

export function buildAllVoxelAdventurerGeometries(): VoxelAdventurerGeometries {
  const overlays = buildOptionalArmorOverlays();
  return {
    head: buildVoxelHead(),
    torso: buildVoxelTorso(),
    pelvis: buildVoxelPelvis(),
    buckle: buildVoxelBuckle(),
    upperArmL: buildVoxelUpperArm(-1),
    upperArmR: buildVoxelUpperArm(1),
    forearmL: buildVoxelForearm(-1),
    forearmR: buildVoxelForearm(1),
    thighL: buildVoxelThigh(),
    thighR: buildVoxelThigh(),
    calfBootUpperL: buildVoxelCalfBootUpper(),
    calfBootUpperR: buildVoxelCalfBootUpper(),
    footBootLowerL: buildVoxelFootBootLower(),
    footBootLowerR: buildVoxelFootBootLower(),
    ...overlays,
  };
}
