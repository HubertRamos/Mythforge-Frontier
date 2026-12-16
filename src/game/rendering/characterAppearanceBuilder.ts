import * as THREE from 'three';
import {
  disposeExternalAssetInstance,
  externalAssetLoader,
} from '../assets/externalAssetLoader';
import { parseCssHexColor } from '../assets/mfsParser';
import {
  CharacterAppearanceConfig,
  CharacterFaceConfig,
  CharacterHairConfig,
  CharacterSkinToneId,
  getHairStyleSpec,
  getSkinToneSpec,
} from '../character/characterAppearance';
import { compileVoxelGridToGeometry, VoxelGrid } from './voxelCharacterBuilder';

export interface HeadBoundsLocal {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
}

export const MFS_DEFAULT_HEAD_BOUNDS_LOCAL: HeadBoundsLocal = {
  minX: -0.21,
  maxX: 0.21,
  minY: 0,
  maxY: 0.42,
  minZ: -0.175,
  maxZ: 0.105,
  centerX: 0,
  centerY: 0.21,
  centerZ: -0.035,
};

function shadeHex(baseHex: number, factor: number): number {
  const c = new THREE.Color(baseHex);
  c.multiplyScalar(factor);
  return c.getHex();
}

function mixHex(hexA: number, hexB: number, t: number): number {
  const a = new THREE.Color(hexA);
  const b = new THREE.Color(hexB);
  a.lerp(b, t);
  return a.getHex();
}

/**
 * Compiles a modular 3D voxel hairstyle anchored at `hairSocket` (top-center of head skull).
 * Returns `null` when styleId === 'none' (Sem Cabelo).
 * Uses `compileVoxelGridToGeometry` so every triangle preserves strict cardinal cubic normals.
 */
export function buildHairVoxelMesh(
  hair: CharacterHairConfig,
  headBounds: HeadBoundsLocal,
  material: THREE.Material,
): THREE.Mesh | null {
  if (hair.styleId === 'none') {
    return null;
  }

  const baseHex = parseCssHexColor(hair.colorHex, 0x5c3a23);
  const lightHex = mixHex(baseHex, 0xffffff, 0.16);
  const midHex = baseHex;
  const darkHex = shadeHex(baseHex, 0.72);
  const deepHex = shadeHex(baseHex, 0.56);
  const claspGoldHex = 0xc79248;

  const headWidth = Math.max(0.28, headBounds.maxX - headBounds.minX);
  const headHeight = Math.max(0.28, headBounds.maxY - headBounds.minY);
  const unit = headWidth / 12; // 0.035m on MFS 0.42m head (exact half-voxel alignment)

  const halfW = 6; // [-6..+5] -> 12 voxels = headWidth
  const frontZ = Math.max(3, Math.round((headBounds.maxZ - headBounds.centerZ) / unit));
  const backZ = Math.max(3, Math.round((headBounds.centerZ - headBounds.minZ) / unit));
  const skullBottomY = -Math.max(6, Math.round(headHeight / unit));

  const g = new VoxelGrid();

  if (hair.styleId === 'short_swept') {
    // Classic layered cap + diagonal swept fringe + sideburns + clean nape
    g.fillBox(-halfW, 0, -backZ, halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(-halfW + 1, 2, -backZ + 1, halfW - 2, 2, frontZ - 2, lightHex);

    // Sides wrapping skull above ears
    g.fillBox(-halfW - 1, -4, -backZ, -halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(halfW, -4, -backZ, halfW, 1, frontZ - 1, midHex);
    // Tapered sideburns
    g.fillBox(-halfW - 1, -7, frontZ - 2, -halfW - 1, -5, frontZ - 1, darkHex);
    g.fillBox(halfW, -7, frontZ - 2, halfW, -5, frontZ - 1, darkHex);

    // Back occipital coverage & nape taper
    g.fillBox(-halfW, -7, -backZ - 1, halfW - 1, 1, -backZ - 1, darkHex);
    g.fillBox(-halfW + 1, -9, -backZ - 1, halfW - 2, -8, -backZ - 1, deepHex);
    g.fillBox(-3, -5, -backZ - 2, 2, 0, -backZ - 2, midHex);

    // Diagonal swept front bangs
    g.fillBox(-halfW, -1, frontZ, halfW - 1, 1, frontZ, midHex);
    g.fillBox(-halfW, -2, frontZ, -1, 0, frontZ, lightHex);
    g.fillBox(-halfW + 1, -3, frontZ, -3, -2, frontZ, darkHex);
    g.fillBox(1, -1, frontZ + 1, 4, 1, frontZ + 1, lightHex);
    g.fillBox(-4, 0, frontZ + 1, 0, 2, frontZ + 1, midHex);
  } else if (hair.styleId === 'spiky_wanderer') {
    // High-energy sculpted spikes & bold adventurer tufts
    g.fillBox(-halfW, 0, -backZ, halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(-halfW - 1, -4, -backZ, -halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(halfW, -4, -backZ, halfW, 1, frontZ - 1, midHex);
    g.fillBox(-halfW - 2, -1, -backZ + 1, -halfW - 2, 2, 1, lightHex);
    g.fillBox(halfW + 1, -1, -backZ + 1, halfW + 1, 2, 1, lightHex);
    // Sideburns
    g.fillBox(-halfW - 1, -7, frontZ - 2, -halfW - 1, -4, frontZ - 1, darkHex);
    g.fillBox(halfW, -7, frontZ - 2, halfW, -4, frontZ - 1, darkHex);

    // Back spikes
    g.fillBox(-halfW, -8, -backZ - 1, halfW - 1, 1, -backZ - 1, darkHex);
    g.fillBox(-5, -5, -backZ - 2, -3, 0, -backZ - 2, midHex);
    g.fillBox(-1, -7, -backZ - 2, 1, 1, -backZ - 2, lightHex);
    g.fillBox(3, -5, -backZ - 2, 4, 0, -backZ - 2, midHex);
    g.fillBox(-2, -3, -backZ - 3, 0, 1, -backZ - 3, lightHex);

    // Lofted crown spikes
    g.fillBox(-5, 2, -3, -2, 3, 0, lightHex);
    g.fillBox(-4, 4, -2, -3, 4, -1, lightHex);
    g.fillBox(1, 2, -2, 4, 3, 1, lightHex);
    g.fillBox(2, 4, -1, 3, 5, 0, lightHex);
    g.fillBox(-2, 2, 0, 1, 4, 2, midHex);
    g.fillBox(-1, 5, 1, 0, 5, 1, lightHex);

    // Jagged forehead locks
    g.fillBox(-5, -2, frontZ, -3, 1, frontZ + 1, midHex);
    g.fillBox(-1, -3, frontZ, 0, 0, frontZ + 1, lightHex);
    g.fillBox(2, -2, frontZ, 4, 1, frontZ + 1, midHex);
  } else if (hair.styleId === 'long_flowing') {
    // Full crown + parted temple frames + flowing back curtain down past shoulders
    g.fillBox(-halfW, 0, -backZ, halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(-halfW + 1, 2, -backZ + 1, halfW - 2, 2, frontZ - 2, lightHex);

    // Side locks framing temples and flowing down flanks
    g.fillBox(-halfW - 1, -11, -backZ, -halfW - 1, 1, frontZ - 1, midHex);
    g.fillBox(halfW, -11, -backZ, halfW, 1, frontZ - 1, midHex);
    g.fillBox(-halfW - 1, -13, -backZ, -halfW - 1, -12, -1, darkHex);
    g.fillBox(halfW, -13, -backZ, halfW, -12, -1, darkHex);
    // Slight front side-part locks
    g.fillBox(-halfW, -3, frontZ, -halfW + 2, 1, frontZ, lightHex);
    g.fillBox(halfW - 3, -3, frontZ, halfW - 1, 1, frontZ, lightHex);
    g.fillBox(-halfW + 1, -1, frontZ, halfW - 2, 1, frontZ, midHex);

    // Long cascading rear mane (safely behind skull & torso collar at z = -backZ-1..-backZ-2)
    g.fillBox(-halfW, skullBottomY - 4, -backZ - 1, halfW - 1, 1, -backZ - 1, darkHex);
    g.fillBox(-halfW + 1, skullBottomY - 5, -backZ - 2, halfW - 2, 0, -backZ - 2, midHex);
    g.fillBox(-3, skullBottomY - 6, -backZ - 2, 2, skullBottomY - 5, -backZ - 2, deepHex);
    g.fillBox(-4, -10, -backZ - 3, -2, -2, -backZ - 3, lightHex);
    g.fillBox(1, -12, -backZ - 3, 3, -1, -backZ - 3, lightHex);
  } else if (hair.styleId === 'braided_crown') {
    // Braided Nordic crown ridge + clean sides + thick back warrior braid with gold clasp
    g.fillBox(-halfW, 0, -backZ, halfW - 1, 1, frontZ - 1, midHex);
    // Woven crown ring around upper perimeter
    g.fillBox(-halfW - 1, -1, -backZ - 1, halfW, 1, frontZ, lightHex);
    g.clearBox(-halfW + 2, 1, -backZ + 1, halfW - 3, 1, frontZ - 1);
    g.fillBox(-halfW + 2, 0, -backZ + 1, halfW - 3, 0, frontZ - 1, darkHex);

    // Tight braided side strips
    g.fillBox(-halfW - 1, -5, -backZ, -halfW - 1, -2, frontZ - 2, darkHex);
    g.fillBox(halfW, -5, -backZ, halfW, -2, frontZ - 2, darkHex);
    g.fillBox(-halfW, -1, frontZ, halfW - 1, 0, frontZ, midHex);

    // Back gathered hair + central hanging braid
    g.fillBox(-halfW, -6, -backZ - 1, halfW - 1, 0, -backZ - 1, darkHex);
    g.fillBox(-2, -14, -backZ - 2, 1, -1, -backZ - 2, midHex);
    // Woven alternating braid highlights
    for (let by = -13; by <= -3; by += 2) {
      g.set(-2, by, -backZ - 2, lightHex);
      g.set(1, by + 1, -backZ - 2, lightHex);
    }
    // Bronze hair tie clasp + tassel tip
    g.fillBox(-2, -15, -backZ - 2, 1, -15, -backZ - 2, claspGoldHex);
    g.fillBox(-1, -17, -backZ - 2, 0, -16, -backZ - 2, deepHex);
  } else if (hair.styleId === 'cropped_crest') {
    // Shaved/close-cropped temple stubble + elevated central warrior crest
    g.fillBox(-halfW, 0, -backZ, halfW - 1, 0, frontZ - 1, deepHex);
    g.fillBox(-halfW, -3, -backZ - 1, halfW - 1, 0, -backZ - 1, deepHex);
    // Bold raised central crest running front-to-back
    g.fillBox(-2, 1, -backZ - 1, 1, 3, frontZ, midHex);
    g.fillBox(-1, 4, -backZ + 1, 0, 4, frontZ - 1, lightHex);
    g.fillBox(-1, -5, -backZ - 2, 0, 2, -backZ - 2, darkHex);
    // Sharp front crest tip
    g.fillBox(-1, 0, frontZ + 1, 0, 3, frontZ + 1, lightHex);
  }

  const compiled = compileVoxelGridToGeometry(g, {
    voxelSize: unit,
    pivotVoxel: [0, 0, 0],
    aoStrength: 0.22,
  });

  const mesh = new THREE.Mesh(compiled.geometry, material);
  mesh.name = `HeroHairMesh_${hair.styleId}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Compiles 3D voxel facial anatomy (face shape contour, eyes + iris, eyebrows, nose, mouth,
 * optional ears, and facial details) mounted flush against `faceSocket` with zero z-fighting.
 */
export function buildFaceVoxelMesh(
  face: CharacterFaceConfig,
  hairColorHex: string,
  skinToneId: CharacterSkinToneId,
  headBounds: HeadBoundsLocal,
  material: THREE.Material,
  includeEars: boolean,
): THREE.Mesh {
  const skinSpec = getSkinToneSpec(skinToneId);
  const skinBase = parseCssHexColor(skinSpec.baseHex, 0xd6b394);
  const skinShadow = parseCssHexColor(skinSpec.shadowHex, 0xc49d7d);
  const skinDeep = shadeHex(skinShadow, 0.86);
  const skinHighlight = parseCssHexColor(skinSpec.highlightHex, 0xe4c3a4);

  const eyeColor = parseCssHexColor(face.eyeColorHex, 0x2b6cb0);
  const eyeSclera = 0xf5f1e8;
  const eyePupil = 0x161214;
  const eyeSpec = 0xffffff;
  const browColor = shadeHex(parseCssHexColor(hairColorHex, 0x5c3a23), 0.78);
  const mouthBase = mixHex(skinShadow, 0x7c3e32, 0.52);
  const mouthDark = shadeHex(mouthBase, 0.76);
  const freckleHex = mixHex(skinShadow, 0x7a482b, 0.55);
  const scarHex = mixHex(skinHighlight, 0xcfa59d, 0.58);
  const paintHex = 0x3b6e8c;
  const paintDark = 0x26485e;

  const headWidth = Math.max(0.28, headBounds.maxX - headBounds.minX);
  const uv = headWidth / 24; // 0.0175m micro-voxel on MFS 0.42m head (24x24 grid across face!)
  const headDepthCells = Math.max(8, Math.round((headBounds.maxZ - headBounds.minZ) / uv));

  const g = new VoxelGrid();

  // --- 1. Sculpted Ears on Left/Right Skull Flanks ---
  if (includeEars) {
    const earZ = -Math.round(headDepthCells * 0.46);
    g.fillBox(-13, 10, earZ - 1, -13, 14, earZ + 1, skinShadow);
    g.set(-13, 12, earZ, skinDeep);
    g.fillBox(12, 10, earZ - 1, 12, 14, earZ + 1, skinShadow);
    g.set(12, 12, earZ, skinDeep);
  }

  // --- 2. Face Shape (3D Cheekbone, Brow, & Jaw Contours) ---
  if (face.faceShape === 'balanced') {
    g.fillBox(-10, 8, 0, -9, 9, 0, skinHighlight);
    g.fillBox(8, 8, 0, 9, 9, 0, skinHighlight);
    g.fillBox(-4, 1, 0, 3, 2, 0, skinHighlight);
  } else if (face.faceShape === 'square_jaw') {
    // Broad sculpted jaw flanks & chiseled chin plate
    g.fillBox(-12, 1, -2, -10, 6, 0, skinBase);
    g.fillBox(9, 1, -2, 11, 6, 0, skinBase);
    g.fillBox(-5, 0, 0, 4, 2, 0, skinShadow);
    g.fillBox(-4, 1, 1, 3, 2, 1, skinHighlight);
    g.fillBox(-10, 9, 0, -8, 10, 0, skinHighlight);
    g.fillBox(7, 9, 0, 9, 10, 0, skinHighlight);
  } else if (face.faceShape === 'soft_oval') {
    // Rounded warm cheeks & softer tapered chin
    g.fillBox(-10, 7, 0, -8, 10, 0, skinHighlight);
    g.fillBox(7, 7, 0, 9, 10, 0, skinHighlight);
    g.fillBox(-9, 8, 1, -8, 9, 1, skinHighlight);
    g.fillBox(7, 8, 1, 8, 9, 1, skinHighlight);
    g.fillBox(-3, 1, 0, 2, 2, 0, skinBase);
  } else if (face.faceShape === 'angular_warden') {
    // High sharp cheekbones + defined brow bone + tapered chin
    g.fillBox(-11, 9, 0, -7, 10, 1, skinHighlight);
    g.fillBox(6, 9, 0, 10, 10, 1, skinHighlight);
    g.fillBox(-9, 16, 0, 8, 17, 1, skinBase);
    g.fillBox(-3, 0, 0, 2, 3, 1, skinShadow);
    g.fillBox(-2, 1, 1, 1, 2, 1, skinHighlight);
  }

  // --- 3. Eyes (4x3 Micro-voxel anatomy: Sclera + Iris + Pupil) ---
  // Left eye x: [-8..-5], Right eye x: [4..7] (strictly symmetric around X = 0)
  const paintEye = (lx: number, rx: number) => {
    const paintSingle = (x0: number, outerLeft: boolean) => {
      const outerX = outerLeft ? x0 : x0 + 3;
      const innerX = outerLeft ? x0 + 3 : x0;
      const irisOuterX = outerLeft ? x0 + 1 : x0 + 2;
      const pupilX = outerLeft ? x0 + 2 : x0 + 1;

      if (face.eyeStyle === 'calm') {
        g.fillBox(x0, 11, 0, x0 + 3, 12, 0, eyeSclera);
        g.fillBox(irisOuterX, 11, 0, pupilX, 12, 0, eyeColor);
        g.set(pupilX, 12, 0, eyePupil);
        g.fillBox(x0, 13, 0, x0 + 3, 13, 0, skinShadow); // relaxed upper lid
      } else if (face.eyeStyle === 'sharp') {
        g.fillBox(x0, 11, 0, x0 + 3, 12, 0, eyeSclera);
        g.fillBox(irisOuterX, 11, 0, pupilX, 12, 0, eyeColor);
        g.set(pupilX, 12, 0, eyePupil);
        g.set(outerX, 13, 0, skinShadow);
        g.set(irisOuterX, 13, 0, eyeColor);
        g.set(innerX, 13, 0, skinDeep); // angled sharp inner corner
      } else if (face.eyeStyle === 'bright') {
        g.fillBox(x0, 11, 0, x0 + 3, 13, 0, eyeSclera);
        g.fillBox(irisOuterX, 11, 0, pupilX, 13, 0, eyeColor);
        g.set(pupilX, 12, 0, eyePupil);
        g.set(irisOuterX, 13, 0, eyeSpec); // lively catchlight
      } else {
        // 'determined'
        g.fillBox(x0, 11, 0, x0 + 3, 13, 0, eyeSclera);
        g.fillBox(irisOuterX, 11, 0, pupilX, 13, 0, eyeColor);
        g.set(pupilX, 12, 0, eyePupil);
        g.set(outerX, 13, 0, eyeSclera);
        g.set(innerX, 13, 0, eyeSclera);
        g.set(irisOuterX, 13, 0, eyeColor);
      }
    };
    paintSingle(lx, true);
    paintSingle(rx, false);
  };
  paintEye(-8, 4);

  // --- 4. Eyebrows ---
  if (face.eyebrowStyle === 'arched') {
    g.set(-9, 15, 0, browColor);
    g.fillBox(-8, 16, 0, -6, 16, 0, browColor);
    g.set(-5, 15, 0, browColor);
    g.set(8, 15, 0, browColor);
    g.fillBox(5, 16, 0, 7, 16, 0, browColor);
    g.set(4, 15, 0, browColor);
  } else if (face.eyebrowStyle === 'thick') {
    g.fillBox(-9, 15, 0, -5, 16, 1, browColor);
    g.fillBox(4, 15, 0, 8, 16, 1, browColor);
  } else if (face.eyebrowStyle === 'stern') {
    g.fillBox(-9, 16, 0, -7, 16, 1, browColor);
    g.fillBox(-6, 15, 0, -4, 15, 1, browColor);
    g.fillBox(6, 16, 0, 8, 16, 1, browColor);
    g.fillBox(3, 15, 0, 5, 15, 1, browColor);
  } else {
    // 'subtle'
    g.fillBox(-8, 16, 0, -5, 16, 0, browColor);
    g.fillBox(4, 16, 0, 7, 16, 0, browColor);
  }

  // --- 5. Protruding 3D Nose (centered at x = -1..0) ---
  if (face.noseStyle === 'button') {
    g.fillBox(-1, 9, 0, 0, 10, 1, skinHighlight);
    g.fillBox(-1, 8, 0, 0, 8, 0, skinShadow);
  } else if (face.noseStyle === 'aquiline') {
    g.fillBox(-1, 8, 0, 0, 13, 1, skinBase);
    g.fillBox(-1, 9, 2, 0, 12, 2, skinHighlight);
    g.fillBox(-1, 8, 1, 0, 8, 1, skinShadow);
    g.set(-2, 8, 0, skinShadow);
    g.set(1, 8, 0, skinShadow);
  } else {
    // 'classic'
    g.fillBox(-1, 8, 0, 0, 11, 1, skinBase);
    g.fillBox(-1, 9, 1, 0, 10, 1, skinHighlight);
    g.set(-2, 8, 0, skinShadow);
    g.set(1, 8, 0, skinShadow);
  }

  // --- 6. Mouth (centered at x = -3..2, y = 4..5) ---
  if (face.mouthStyle === 'confident_smirk') {
    g.fillBox(-2, 4, 0, 1, 4, 0, mouthBase);
    g.set(2, 5, 0, mouthDark);
    g.set(-2, 3, 0, skinShadow);
  } else if (face.mouthStyle === 'serious') {
    g.fillBox(-3, 4, 0, 2, 4, 0, mouthDark);
    g.fillBox(-1, 3, 0, 0, 3, 0, skinDeep);
  } else if (face.mouthStyle === 'warm_smile') {
    g.fillBox(-2, 4, 0, 1, 4, 0, mouthBase);
    g.set(-3, 5, 0, mouthDark);
    g.set(2, 5, 0, mouthDark);
  } else {
    // 'neutral'
    g.fillBox(-2, 4, 0, 1, 4, 0, mouthBase);
    g.fillBox(-1, 3, 0, 0, 3, 0, skinShadow);
  }

  // --- 7. Facial Details (Freckles / Scar / War Paint) ---
  if (face.facialDetail === 'freckles') {
    const spots: readonly [number, number][] = [
      [-8, 9],
      [-6, 10],
      [-4, 9],
      [-2, 10],
      [1, 10],
      [3, 9],
      [5, 10],
      [7, 9],
    ];
    for (let i = 0; i < spots.length; i++) {
      g.set(spots[i][0], spots[i][1], 0, freckleHex);
    }
  } else if (face.facialDetail === 'scar') {
    g.set(-7, 17, 0, scarHex);
    g.set(-6, 15, 0, scarHex);
    g.set(-6, 14, 0, scarHex);
    g.set(-5, 10, 0, scarHex);
    g.set(-5, 9, 0, scarHex);
    g.set(-4, 8, 0, scarHex);
  } else if (face.facialDetail === 'war_paint') {
    g.fillBox(-9, 9, 0, -5, 10, 0, paintHex);
    g.fillBox(-9, 8, 0, -6, 8, 0, paintDark);
    g.fillBox(4, 9, 0, 8, 10, 0, paintHex);
    g.fillBox(5, 8, 0, 8, 8, 0, paintDark);
    g.fillBox(-1, 18, 0, 0, 20, 0, paintHex);
  }

  const compiled = compileVoxelGridToGeometry(g, {
    voxelSize: uv,
    pivotVoxel: [0, 0, 0],
    aoStrength: 0.16,
  });

  const mesh = new THREE.Mesh(compiled.geometry, material);
  mesh.name = 'HeroFaceMesh';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Updates skin-tagged vertices (`skinMask > 0`) in-place on compiled MFS character parts
 * so changing skin tone preserves clothing, armor, boots, and vertex face-shading.
 */
export function applySkinToneToGeometries(
  geometries: readonly THREE.BufferGeometry[],
  skinToneId: CharacterSkinToneId,
): void {
  const spec = getSkinToneSpec(skinToneId);
  const baseColor = new THREE.Color(parseCssHexColor(spec.baseHex, 0xd6b394));
  const shadowColor = new THREE.Color(parseCssHexColor(spec.shadowHex, 0xc49d7d));

  for (let g = 0; g < geometries.length; g++) {
    const geo = geometries[g];
    const skinMask = geo.userData.skinMask as Uint8Array | undefined;
    const faceShade = geo.userData.faceShade as Float32Array | undefined;
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!skinMask || !faceShade || !colorAttr) continue;

    let changed = false;
    for (let i = 0; i < skinMask.length; i++) {
      const kind = skinMask[i];
      if (kind === 0) continue;
      const src = kind === 2 ? shadowColor : baseColor;
      const shade = faceShade[i] ?? 1;
      colorAttr.setXYZ(
        i,
        Math.min(1, src.r * shade),
        Math.min(1, src.g * shade),
        Math.min(1, src.b * shade),
      );
      changed = true;
    }
    if (changed) {
      colorAttr.needsUpdate = true;
    }
  }
}

export function disposeGroupChildren(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    if (child.userData?.isExternalHairInstance) {
      disposeExternalAssetInstance(child);
      continue;
    }
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
    });
  }
}

/**
 * Mounts either a built-in modular voxel hairstyle OR a future external `.mfs` hair asset
 * exported from MYTHFORGE VOXEL STUDIO onto `hairSocket`.
 */
export function mountHairToSocket(
  hairSocket: THREE.Group,
  hair: CharacterHairConfig,
  headBounds: HeadBoundsLocal,
  hairMaterial: THREE.Material,
  onExternalLoaded?: () => void,
): void {
  disposeGroupChildren(hairSocket);
  hairSocket.userData.pendingHairAssetId = null;

  if (hair.styleId === 'none') {
    return;
  }

  const spec = getHairStyleSpec(hair.styleId);
  if (spec.externalAssetId) {
    const assetId = spec.externalAssetId;
    const syncInst = externalAssetLoader.instantiateSync(assetId, 'native');
    if (syncInst) {
      syncInst.userData.isExternalHairInstance = true;
      hairSocket.add(syncInst);
      return;
    }
    hairSocket.userData.pendingHairAssetId = assetId;
    void externalAssetLoader.loadTemplate(assetId).then(() => {
      if (hairSocket.userData.pendingHairAssetId !== assetId) return;
      const asyncInst = externalAssetLoader.instantiateSync(assetId, 'native');
      if (asyncInst) {
        disposeGroupChildren(hairSocket);
        asyncInst.userData.isExternalHairInstance = true;
        hairSocket.add(asyncInst);
        hairSocket.userData.pendingHairAssetId = null;
        onExternalLoaded?.();
      }
    });
    return;
  }

  const mesh = buildHairVoxelMesh(hair, headBounds, hairMaterial);
  if (mesh) {
    hairSocket.add(mesh);
  }
}

export function rebuildAppearanceHeadAttachments(
  rigParts: {
    hairSocket: THREE.Group;
    faceSocket: THREE.Group;
    headBoundsLocal: HeadBoundsLocal;
    hairMaterial: THREE.Material;
    faceMaterial: THREE.Material;
    hasHeadArmor: boolean;
    includeEarsOnFace: boolean;
  },
  appearance: CharacterAppearanceConfig,
  onAsyncHairLoaded?: () => void,
): void {
  const {
    hairSocket,
    faceSocket,
    headBoundsLocal,
    hairMaterial,
    faceMaterial,
    hasHeadArmor,
    includeEarsOnFace,
  } = rigParts;

  hairSocket.position.set(
    headBoundsLocal.centerX,
    headBoundsLocal.maxY,
    headBoundsLocal.centerZ,
  );
  faceSocket.position.set(
    headBoundsLocal.centerX,
    headBoundsLocal.minY,
    headBoundsLocal.maxZ,
  );

  disposeGroupChildren(faceSocket);
  const faceMesh = buildFaceVoxelMesh(
    appearance.face,
    appearance.hair.colorHex,
    appearance.skinToneId,
    headBoundsLocal,
    faceMaterial,
    includeEarsOnFace,
  );
  faceSocket.add(faceMesh);
  faceSocket.visible = true;

  mountHairToSocket(
    hairSocket,
    appearance.hair,
    headBoundsLocal,
    hairMaterial,
    onAsyncHairLoaded,
  );
  hairSocket.visible = appearance.hair.styleId !== 'none' && !hasHeadArmor;
}
