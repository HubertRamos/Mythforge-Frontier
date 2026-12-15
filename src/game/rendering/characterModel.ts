import * as THREE from 'three';
import {
  disposeExternalAssetInstance,
  externalAssetLoader,
} from '../assets/externalAssetLoader';
import { CharacterArmorVisualState } from '../equipment/equipmentSystem';
import { getItemDefinition } from '../inventory/itemRegistry';
import {
  buildAllVoxelAdventurerGeometries,
  VOXEL_UNIT_M,
} from './voxelAdventurerSculpt';

export interface CharacterVoxelStats {
  totalVoxels: number;
  exposedFaces: number;
  triangleCount: number;
  baseMeshCount: number;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  headGroup: THREE.Group;
  torsoMesh: THREE.Mesh;
  pelvisMesh: THREE.Mesh;
  buckleMesh: THREE.Mesh;
  cloak: THREE.Mesh;
  pauldronMeshes: THREE.Mesh[];
  shoulderL: THREE.Group;
  elbowL: THREE.Group;
  shoulderR: THREE.Group;
  elbowR: THREE.Group;
  swordPivot: THREE.Group;
  swordBladeMat: THREE.MeshStandardMaterial;
  swordRuneMat: THREE.MeshStandardMaterial;
  shovelPivot: THREE.Group;
  shovelBladeMat: THREE.MeshStandardMaterial;
  pickaxePivot: THREE.Group;
  pickaxeHeadMat: THREE.MeshStandardMaterial;
  axePivot: THREE.Group;
  levelerPivot: THREE.Group;
  explosivePivot: THREE.Group;
  heldExternalItemPivot: THREE.Group;
  bowPivot: THREE.Group;
  bowString: THREE.Mesh;
  bowStaveMat: THREE.MeshStandardMaterial;
  bowChargeGlowMat: THREE.MeshStandardMaterial;
  nockedArrow: THREE.Group;
  nockedArrowLeft: THREE.Group;
  nockedArrowRight: THREE.Group;
  hipL: THREE.Group;
  kneeL: THREE.Group;
  ankleL: THREE.Group;
  hipR: THREE.Group;
  kneeR: THREE.Group;
  ankleR: THREE.Group;
  // Modular Equipment Visual Groups
  headArmorGroup: THREE.Group;
  chestArmorGroup: THREE.Group;
  glovesArmorGroups: THREE.Group[];
  legsArmorGroups: THREE.Group[];
  bootsArmorGroups: THREE.Group[];
  offHandShieldGroup: THREE.Group;
  offHandQuiverGroup: THREE.Group;
  contactShadow: THREE.Mesh;
  firstPersonBodyParts: THREE.Object3D[];
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
  voxelStats: CharacterVoxelStats;
  dispose: () => void;
}

/**
 * Builds the articulated Real-3D Voxel Adventurer rig with face-culled cubic geometry,
 * hierarchical rigid joints (hips, spine, head, shoulders, elbows, thighs, knees, ankles),
 * empty bare hands, cream V-neck laced shirt, dark belt with brass buckle, and cuffed boots.
 * Root origin sits flush at bottom-center (y = 0.000m).
 */
export function buildCharacterRig(
  contactShadowTexture: THREE.Texture,
  metalBump: THREE.Texture,
): CharacterRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Voxel PBR materials (distinct roughness & metalness contrast across cloth/skin vs leather vs brass)
  const voxelMatteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.44,
    }),
  );
  const voxelLeatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.66,
      metalness: 0.08,
      envMapIntensity: 0.54,
    }),
  );
  const voxelBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.84,
      bumpMap: metalBump,
      bumpScale: 0.008,
      envMapIntensity: 0.82,
    }),
  );
  const voxelMaterials: THREE.MeshStandardMaterial[] = [
    voxelMatteMat,
    voxelLeatherMat,
    voxelBrassMat,
  ];

  // Equipment & weapon materials (used only when player equips weapons/tools/armor)
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      roughness: 0.72,
      metalness: 0.06,
      envMapIntensity: 0.5,
    }),
  );
  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2ccd6,
      roughness: 0.28,
      metalness: 0.86,
      bumpMap: metalBump,
      bumpScale: 0.015,
    }),
  );
  const bronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc79248,
      roughness: 0.34,
      metalness: 0.82,
    }),
  );
  const runeGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    }),
  );
  const bowStaveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6e472c,
      roughness: 0.68,
      metalness: 0.08,
    }),
  );

  const hitFlashMaterials = [
    voxelMatteMat,
    voxelLeatherMat,
    voxelBrassMat,
    leatherMat,
    steelMat,
    bronzeMat,
    bowStaveMat,
  ];
  const baseEmissives = hitFlashMaterials.map((m) => m.emissive.clone());

  const sculpted = buildAllVoxelAdventurerGeometries();
  const trackCompiled = (res: { geometry: THREE.BufferGeometry }) => trackGeo(res.geometry);

  const baseParts = [
    sculpted.head,
    sculpted.torso,
    sculpted.pelvis,
    sculpted.buckle,
    sculpted.upperArmL,
    sculpted.upperArmR,
    sculpted.forearmL,
    sculpted.forearmR,
    sculpted.thighL,
    sculpted.thighR,
    sculpted.calfBootUpperL,
    sculpted.calfBootUpperR,
    sculpted.footBootLowerL,
    sculpted.footBootLowerR,
  ];
  const voxelStats: CharacterVoxelStats = {
    totalVoxels: baseParts.reduce((acc, p) => acc + p.stats.voxelCount, 0),
    exposedFaces: baseParts.reduce((acc, p) => acc + p.stats.exposedFaceCount, 0),
    triangleCount: baseParts.reduce((acc, p) => acc + p.stats.triangleCount, 0),
    baseMeshCount: baseParts.length,
  };

  const root = new THREE.Group();
  root.name = 'HeroRoot';
  root.userData.cameraIgnore = true;
  root.userData.voxelUnitM = VOXEL_UNIT_M;
  root.userData.voxelStats = voxelStats;

  // Soft radial contact shadow flush at y = 0.02
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.3, 1.3));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.02;
  contactShadow.renderOrder = 2;
  root.add(contactShadow);

  // Body pivot for overall dodge roll rotation / jump squash-stretch
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0, 0);
  root.add(bodyPivot);

  // Hips at pelvis height (0.90m)
  const hips = new THREE.Group();
  hips.position.set(0, 0.9, 0);
  bodyPivot.add(hips);

  const pelvisMesh = new THREE.Mesh(trackCompiled(sculpted.pelvis), voxelMaterials);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  hips.add(pelvisMesh);

  const buckle = new THREE.Mesh(trackCompiled(sculpted.buckle), voxelMaterials);
  buckle.castShadow = true;
  buckle.receiveShadow = true;
  hips.add(buckle);

  // Spine -> Voxel Torso (y = 1.00m)
  const spine = new THREE.Group();
  spine.position.set(0, 0.1, 0);
  hips.add(spine);

  const torsoMesh = new THREE.Mesh(trackCompiled(sculpted.torso), voxelMaterials);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  spine.add(torsoMesh);

  // Empty non-rendering cape anchor preserved for 1P/3P visibility test compatibility
  // (adventurer prototype has NO cape by default).
  const cloakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      roughness: 0.85,
      metalness: 0.02,
      visible: false,
    }),
  );
  const cloak = new THREE.Mesh(trackGeo(new THREE.BufferGeometry()), cloakMat);
  cloak.position.set(0, 0.5, -0.18);
  spine.add(cloak);

  // Optional Voxel Chest Armor Group (hidden by default unless chestplate equipped)
  const chestArmorGroup = new THREE.Group();
  chestArmorGroup.visible = false;
  spine.add(chestArmorGroup);

  const chestPlate = new THREE.Mesh(trackCompiled(sculpted.chestArmor), voxelMaterials);
  chestPlate.castShadow = true;
  chestPlate.receiveShadow = true;
  chestArmorGroup.add(chestPlate);

  // Back Quiver (hidden unless hunter_quiver equipped in offHand)
  const offHandQuiverGroup = new THREE.Group();
  offHandQuiverGroup.position.set(-0.18, 0.42, -0.2);
  offHandQuiverGroup.rotation.set(0.18, 0, 0.38);
  offHandQuiverGroup.visible = false;
  spine.add(offHandQuiverGroup);

  const quiverBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.12, 0.44, 0.12)),
    leatherMat,
  );
  quiverBody.castShadow = true;
  offHandQuiverGroup.add(quiverBody);

  const quiverRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.14)),
    bronzeMat,
  );
  quiverRim.position.y = 0.21;
  offHandQuiverGroup.add(quiverRim);

  for (let q = -1; q <= 1; q++) {
    const qShaft = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022, 0.16, 0.022)),
      bronzeMat,
    );
    qShaft.position.set(q * 0.032, 0.28, q * 0.012);
    offHandQuiverGroup.add(qShaft);
  }

  // Head Group (neck base at y = 1.45m, sitting snugly in torso collar)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.45, 0);
  spine.add(headGroup);

  const headMesh = new THREE.Mesh(trackCompiled(sculpted.head), voxelMaterials);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headGroup.add(headMesh);

  // Optional Head Armor Group (hidden unless iron_helm equipped)
  const headArmorGroup = new THREE.Group();
  headArmorGroup.visible = false;
  headArmorGroup.userData.hoodParts = [];
  headGroup.add(headArmorGroup);

  const helmMesh = new THREE.Mesh(trackCompiled(sculpted.helm), voxelMaterials);
  helmMesh.castShadow = true;
  helmMesh.receiveShadow = true;
  headArmorGroup.add(helmMesh);

  const glovesArmorGroups: THREE.Group[] = [];

  // Articulated Voxel Arms (shoulder at +-0.32m, elbow at -0.30m, wrist center at -0.27m)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.32, 0.47, 0);
    spine.add(shoulder);

    // Optional Pauldron (hidden unless chest armor equipped)
    const pauldron = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.pauldronL : sculpted.pauldronR),
      voxelMaterials,
    );
    pauldron.castShadow = true;
    pauldron.visible = false;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.upperArmL : sculpted.upperArmR),
      voxelMaterials,
    );
    upperArm.castShadow = true;
    upperArm.receiveShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.3, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.forearmL : sculpted.forearmR),
      voxelMaterials,
    );
    forearm.castShadow = true;
    forearm.receiveShadow = true;
    elbow.add(forearm);

    const gloveGrp = new THREE.Group();
    gloveGrp.visible = false;
    elbow.add(gloveGrp);
    glovesArmorGroups.push(gloveGrp);

    const gloveMesh = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.gloveArmorL : sculpted.gloveArmorR),
      voxelMaterials,
    );
    gloveMesh.castShadow = true;
    gloveGrp.add(gloveMesh);

    return { shoulder, elbow, pauldron };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Off-hand Vanguard Shield (hidden unless shield equipped)
  const offHandShieldGroup = new THREE.Group();
  offHandShieldGroup.position.set(-0.09, -0.15, 0.04);
  offHandShieldGroup.rotation.set(0.08, -Math.PI * 0.45, 0.1);
  offHandShieldGroup.visible = false;
  leftArm.elbow.add(offHandShieldGroup);

  const shieldRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.42, 0.045)),
    steelMat,
  );
  shieldRim.castShadow = true;
  offHandShieldGroup.add(shieldRim);

  const shieldBoss = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.075)),
    bronzeMat,
  );
  shieldBoss.position.z = 0.025;
  offHandShieldGroup.add(shieldBoss);

  chestArmorGroup.userData.pauldrons = [leftArm.pauldron, rightArm.pauldron];

  // Weapon & Tool Pivots (ALL hidden by default for empty-handed explorer prototype)
  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.27, 0.03);
  swordPivot.rotation.set(Math.PI * 0.45, 0, 0);
  swordPivot.visible = false;
  rightArm.elbow.add(swordPivot);

  const grip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.028, 0.22, 8)),
    leatherMat,
  );
  grip.position.y = 0.02;
  swordPivot.add(grip);

  const pommel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.07, 0.08)), bronzeMat);
  pommel.position.y = -0.11;
  swordPivot.add(pommel);

  const crossguard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.045, 0.065)),
    bronzeMat,
  );
  crossguard.position.y = 0.14;
  crossguard.castShadow = true;
  swordPivot.add(crossguard);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.055, 0);
  bladeShape.lineTo(0.055, 0);
  bladeShape.lineTo(0.042, 0.88);
  bladeShape.lineTo(0, 1.08);
  bladeShape.lineTo(-0.042, 0.88);
  bladeShape.closePath();

  const bladeGeo = trackGeo(
    new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    }),
  );
  bladeGeo.center();
  const swordBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe5ef,
      roughness: 0.16,
      metalness: 0.94,
      bumpMap: metalBump,
      bumpScale: 0.01,
    }),
  );
  const bladeMesh = new THREE.Mesh(bladeGeo, swordBladeMat);
  bladeMesh.position.set(0, 0.7, 0);
  bladeMesh.castShadow = true;
  swordPivot.add(bladeMesh);

  const runeStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.024, 0.62, 0.048)),
    runeGlowMat,
  );
  runeStrip.position.set(0, 0.56, 0);
  swordPivot.add(runeStrip);

  const shovelPivot = new THREE.Group();
  shovelPivot.position.set(0, -0.27, 0.03);
  shovelPivot.rotation.set(Math.PI * 0.45, 0, 0);
  shovelPivot.visible = false;
  rightArm.elbow.add(shovelPivot);

  const shovelShaft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.044, 0.92, 0.044)),
    bowStaveMat,
  );
  shovelShaft.position.y = 0.28;
  shovelShaft.castShadow = true;
  shovelPivot.add(shovelShaft);

  const shovelHandle = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 0.04, 0.04)),
    leatherMat,
  );
  shovelHandle.position.y = -0.18;
  shovelPivot.add(shovelHandle);

  const shovelBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb6c2ce,
      roughness: 0.34,
      metalness: 0.84,
      bumpMap: metalBump,
      bumpScale: 0.012,
    }),
  );
  const shovelBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.32, 0.03)),
    shovelBladeMat,
  );
  shovelBlade.position.set(0, 0.86, 0.025);
  shovelBlade.rotation.x = 0.18;
  shovelBlade.castShadow = true;
  shovelPivot.add(shovelBlade);

  const pickaxePivot = new THREE.Group();
  pickaxePivot.position.set(0, -0.27, 0.03);
  pickaxePivot.rotation.set(Math.PI * 0.45, 0, 0);
  pickaxePivot.visible = false;
  rightArm.elbow.add(pickaxePivot);

  const pickShaft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.046, 0.86, 0.046)),
    bowStaveMat,
  );
  pickShaft.position.y = 0.32;
  pickShaft.castShadow = true;
  pickaxePivot.add(pickShaft);

  const pickaxeHeadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2ccd6,
      roughness: 0.28,
      metalness: 0.88,
      bumpMap: metalBump,
      bumpScale: 0.014,
    }),
  );
  const pickHeadHub = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.12, 0.11, 0.11)),
    bronzeMat,
  );
  pickHeadHub.position.y = 0.72;
  pickaxePivot.add(pickHeadHub);

  const pickSpikeFwd = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.075, 0.075, 0.32)),
    pickaxeHeadMat,
  );
  pickSpikeFwd.position.set(0, 0.71, 0.18);
  pickSpikeFwd.castShadow = true;
  pickaxePivot.add(pickSpikeFwd);

  const pickSpikeBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.09, 0.055, 0.22)),
    pickaxeHeadMat,
  );
  pickSpikeBack.position.set(0, 0.72, -0.14);
  pickSpikeBack.rotation.x = -0.14;
  pickaxePivot.add(pickSpikeBack);

  const axePivot = new THREE.Group();
  axePivot.position.set(0, -0.27, 0.03);
  axePivot.rotation.set(Math.PI * 0.45, 0, 0);
  axePivot.visible = false;
  rightArm.elbow.add(axePivot);

  const axeShaft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.046, 0.92, 0.046)),
    bowStaveMat,
  );
  axeShaft.position.y = 0.34;
  axeShaft.castShadow = true;
  axePivot.add(axeShaft);

  const axePommel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.06, 0.06)),
    bronzeMat,
  );
  axePommel.position.y = -0.12;
  axePivot.add(axePommel);

  const axeCollar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.085, 0.11, 0.095)),
    bronzeMat,
  );
  axeCollar.position.set(0, 0.74, 0.01);
  axePivot.add(axeCollar);

  const axePoll = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.065, 0.095, 0.08)),
    pickaxeHeadMat,
  );
  axePoll.position.set(0, 0.74, -0.055);
  axePivot.add(axePoll);

  const axeHead = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.04, 0.22, 0.22)),
    pickaxeHeadMat,
  );
  axeHead.position.set(0, 0.73, 0.14);
  axeHead.castShadow = true;
  axePivot.add(axeHead);

  const levelerPivot = new THREE.Group();
  levelerPivot.position.set(0, -0.27, 0.03);
  levelerPivot.rotation.set(Math.PI * 0.45, 0, 0);
  levelerPivot.visible = false;
  rightArm.elbow.add(levelerPivot);

  const levelerShaft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.046, 0.94, 0.046)),
    bowStaveMat,
  );
  levelerShaft.position.y = 0.24;
  levelerShaft.castShadow = true;
  levelerPivot.add(levelerShaft);

  const levelerPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.08, 0.28)),
    bronzeMat,
  );
  levelerPlate.position.set(0, 0.74, 0);
  levelerPlate.castShadow = true;
  levelerPivot.add(levelerPlate);

  const levelerRuneRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.38, 0.025, 0.3)),
    runeGlowMat,
  );
  levelerRuneRim.position.set(0, 0.76, 0);
  levelerPivot.add(levelerRuneRim);

  const explosivePivot = new THREE.Group();
  explosivePivot.position.set(0, -0.28, 0.05);
  explosivePivot.visible = false;
  rightArm.elbow.add(explosivePivot);

  const explosiveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2a26,
      roughness: 0.65,
      metalness: 0.3,
    }),
  );
  const explosiveBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.22, 0.22, 0.22)),
    explosiveMat,
  );
  explosiveBody.castShadow = true;
  explosivePivot.add(explosiveBody);

  const explosiveSparkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xf97316,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    }),
  );
  const explosiveFuse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.03, 0.1, 0.03)),
    explosiveSparkMat,
  );
  explosiveFuse.position.set(0, 0.14, 0);
  explosivePivot.add(explosiveFuse);

  // External 3D Asset Pivot in Right Hand (hidden by default unless an item with externalAssetId is active)
  const heldExternalItemPivot = new THREE.Group();
  heldExternalItemPivot.name = 'HeldExternalItemPivot';
  heldExternalItemPivot.position.set(0, -0.265, 0.085);
  heldExternalItemPivot.rotation.set(1.32, 0, 0);
  heldExternalItemPivot.visible = false;
  rightArm.elbow.add(heldExternalItemPivot);

  // Bow Pivot attached to Left Hand (hidden unless bow equipped)
  const bowPivot = new THREE.Group();
  bowPivot.position.set(0, -0.27, 0.04);
  bowPivot.rotation.set(Math.PI * 0.5, 0, 0);
  bowPivot.visible = false;
  leftArm.elbow.add(bowPivot);

  const bowGrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.052, 0.24, 0.052)),
    leatherMat,
  );
  bowPivot.add(bowGrip);

  const bowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.66, -0.18),
    new THREE.Vector3(0, -0.44, -0.02),
    new THREE.Vector3(0, -0.14, 0.05),
    new THREE.Vector3(0, 0.14, 0.05),
    new THREE.Vector3(0, 0.44, -0.02),
    new THREE.Vector3(0, 0.66, -0.18),
  ]);
  const bowStaveGeo = trackGeo(new THREE.TubeGeometry(bowCurve, 14, 0.022, 4, false));
  const bowStave = new THREE.Mesh(bowStaveGeo, bowStaveMat);
  bowStave.castShadow = true;
  bowPivot.add(bowStave);

  const bowChargeGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0,
      roughness: 0.25,
      metalness: 0.4,
    }),
  );

  for (const tipY of [-0.66, 0.66]) {
    const tipCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.08, 0.05)), bronzeMat);
    tipCap.position.set(0, tipY, -0.18);
    bowPivot.add(tipCap);

    const tipRune = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.056, 0.04, 0.056)),
      bowChargeGlowMat,
    );
    tipRune.position.set(0, tipY * 0.82, -0.09);
    bowPivot.add(tipRune);
  }

  const stringMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
  const bowString = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 1.32, 0.012)),
    stringMat,
  );
  bowString.position.set(0, 0, -0.18);
  bowPivot.add(bowString);

  const arrowShaftGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.88));
  const arrowTipGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.055, 0.1));
  const arrowFletchGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.016, 0.12));

  const createNockedArrow = () => {
    const arrowGrp = new THREE.Group();
    arrowGrp.add(new THREE.Mesh(arrowShaftGeo, leatherMat));
    const tip = new THREE.Mesh(arrowTipGeo, steelMat);
    tip.position.z = 0.46;
    arrowGrp.add(tip);
    const fletch = new THREE.Mesh(arrowFletchGeo, runeGlowMat);
    fletch.position.z = -0.38;
    arrowGrp.add(fletch);
    return arrowGrp;
  };

  const nockedArrow = createNockedArrow();
  nockedArrow.position.set(0, 0.04, 0.06);
  bowPivot.add(nockedArrow);

  const nockedArrowLeft = createNockedArrow();
  nockedArrowLeft.position.set(-0.045, 0.04, 0.06);
  nockedArrowLeft.rotation.y = -0.18;
  nockedArrowLeft.visible = false;
  bowPivot.add(nockedArrowLeft);

  const nockedArrowRight = createNockedArrow();
  nockedArrowRight.position.set(0.045, 0.04, 0.06);
  nockedArrowRight.rotation.y = 0.18;
  nockedArrowRight.visible = false;
  bowPivot.add(nockedArrowRight);

  const legsArmorGroups: THREE.Group[] = [];
  const bootsArmorGroups: THREE.Group[] = [];

  // Articulated Voxel Legs (hip at +-0.135m, knee at -0.37m -> 0.48m, ankle at -0.352m -> 0.128m, sole at y=0.000m)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.135, -0.05, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.thighL : sculpted.thighR),
      voxelMaterials,
    );
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const legArmorGrp = new THREE.Group();
    legArmorGrp.visible = false;
    hip.add(legArmorGrp);
    legsArmorGroups.push(legArmorGrp);

    const thighArmor = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.legArmorL : sculpted.legArmorR),
      voxelMaterials,
    );
    thighArmor.castShadow = true;
    legArmorGrp.add(thighArmor);

    const knee = new THREE.Group();
    knee.position.set(0, -0.37, 0);
    hip.add(knee);

    const calfBootUpper = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.calfBootUpperL : sculpted.calfBootUpperR),
      voxelMaterials,
    );
    calfBootUpper.castShadow = true;
    calfBootUpper.receiveShadow = true;
    knee.add(calfBootUpper);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.352, 0);
    knee.add(ankle);

    const footBootLower = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.footBootLowerL : sculpted.footBootLowerR),
      voxelMaterials,
    );
    footBootLower.castShadow = true;
    footBootLower.receiveShadow = true;
    ankle.add(footBootLower);

    const bootArmorGrp = new THREE.Group();
    bootArmorGrp.visible = false;
    knee.add(bootArmorGrp);
    bootsArmorGroups.push(bootArmorGrp);

    const bootArmorUpper = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.bootArmorUpperL : sculpted.bootArmorUpperR),
      voxelMaterials,
    );
    bootArmorUpper.castShadow = true;
    bootArmorGrp.add(bootArmorUpper);

    const bootArmorLower = new THREE.Mesh(
      trackCompiled(side < 0 ? sculpted.bootArmorLowerL : sculpted.bootArmorLowerR),
      voxelMaterials,
    );
    bootArmorLower.position.set(0, -0.352, 0);
    bootArmorLower.castShadow = true;
    bootArmorGrp.add(bootArmorLower);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  const pauldronMeshes = [leftArm.pauldron, rightArm.pauldron];

  return {
    root,
    bodyPivot,
    hips,
    spine,
    headGroup,
    torsoMesh,
    pelvisMesh,
    buckleMesh: buckle,
    cloak,
    pauldronMeshes,
    shoulderL: leftArm.shoulder,
    elbowL: leftArm.elbow,
    shoulderR: rightArm.shoulder,
    elbowR: rightArm.elbow,
    swordPivot,
    swordBladeMat,
    swordRuneMat: runeGlowMat,
    shovelPivot,
    shovelBladeMat,
    pickaxePivot,
    pickaxeHeadMat,
    axePivot,
    levelerPivot,
    explosivePivot,
    heldExternalItemPivot,
    bowPivot,
    bowString,
    bowStaveMat,
    bowChargeGlowMat,
    nockedArrow,
    nockedArrowLeft,
    nockedArrowRight,
    hipL: leftLeg.hip,
    kneeL: leftLeg.knee,
    ankleL: leftLeg.ankle,
    hipR: rightLeg.hip,
    kneeR: rightLeg.knee,
    ankleR: rightLeg.ankle,
    headArmorGroup,
    chestArmorGroup,
    glovesArmorGroups,
    legsArmorGroups,
    bootsArmorGroups,
    offHandShieldGroup,
    offHandQuiverGroup,
    contactShadow,
    firstPersonBodyParts: [
      pelvisMesh,
      buckle,
      torsoMesh,
      chestArmorGroup,
      leftArm.pauldron,
      rightArm.pauldron,
      leftLeg.hip,
      rightLeg.hip,
      cloak,
      headGroup,
      offHandQuiverGroup,
    ],
    hitFlashMaterials,
    baseEmissives,
    voxelStats,
    dispose: () => {
      disposeHeldExternalPivotChildren(heldExternalItemPivot);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

function disposeHeldExternalPivotChildren(pivot: THREE.Group): void {
  while (pivot.children.length > 0) {
    const child = pivot.children[0];
    pivot.remove(child);
    disposeExternalAssetInstance(child);
  }
  pivot.userData.loadedAssetId = null;
  pivot.userData.pendingAssetId = null;
}

export function syncRigHeldExternalItem(
  rig: CharacterRig,
  activeItemId: string | null | undefined,
  onLoaded?: () => void,
): boolean {
  const pivot = rig.heldExternalItemPivot;
  const def = getItemDefinition(activeItemId);
  const externalId = def?.externalAssetId ?? null;

  if (!externalId) {
    pivot.visible = false;
    return false;
  }

  pivot.visible = true;
  if (pivot.userData.loadedAssetId === externalId && pivot.children.length > 0) {
    return true;
  }

  const syncInstance = externalAssetLoader.instantiateSync(externalId, 'hand');
  if (syncInstance) {
    disposeHeldExternalPivotChildren(pivot);
    pivot.add(syncInstance);
    pivot.userData.loadedAssetId = externalId;
    pivot.userData.pendingAssetId = null;
    onLoaded?.();
    return true;
  }

  if (pivot.userData.pendingAssetId !== externalId) {
    pivot.userData.pendingAssetId = externalId;
    void externalAssetLoader.loadTemplate(externalId).then(() => {
      if (pivot.userData.pendingAssetId !== externalId) return;
      const asyncInstance = externalAssetLoader.instantiateSync(externalId, 'hand');
      if (asyncInstance) {
        disposeHeldExternalPivotChildren(pivot);
        pivot.add(asyncInstance);
        pivot.userData.loadedAssetId = externalId;
        pivot.userData.pendingAssetId = null;
        onLoaded?.();
      }
    });
  }
  return true;
}

export function applyArmorVisualState(
  rig: CharacterRig,
  visual: CharacterArmorVisualState,
  bowEquipped = false,
  equippedItemId?: string | null,
): void {
  rig.headArmorGroup.visible = visual.hasHeadArmor;
  const hoodParts = rig.headArmorGroup.userData.hoodParts as THREE.Mesh[] | undefined;
  if (hoodParts) {
    for (let i = 0; i < hoodParts.length; i++) {
      hoodParts[i].visible = !visual.hasHeadArmor;
    }
  }
  rig.chestArmorGroup.visible = visual.hasChestArmor;
  const pauldrons = rig.chestArmorGroup.userData.pauldrons as THREE.Mesh[] | undefined;
  if (pauldrons) {
    for (let i = 0; i < pauldrons.length; i++) {
      pauldrons[i].visible = visual.hasChestArmor;
    }
  }
  for (let i = 0; i < rig.glovesArmorGroups.length; i++) {
    rig.glovesArmorGroups[i].visible = visual.hasGlovesArmor;
  }
  for (let i = 0; i < rig.legsArmorGroups.length; i++) {
    rig.legsArmorGroups[i].visible = visual.hasLegsArmor;
  }
  for (let i = 0; i < rig.bootsArmorGroups.length; i++) {
    rig.bootsArmorGroups[i].visible = visual.hasBootsArmor;
  }
  rig.offHandShieldGroup.visible = visual.hasOffHandShield && !bowEquipped;
  rig.offHandQuiverGroup.visible = visual.hasOffHandQuiver;

  rig.root.userData.lastArmorVisual = visual;
  rig.root.userData.lastBowEquipped = bowEquipped;

  if (visual.equippedWeaponId === 'runesteel_sword') {
    rig.swordBladeMat.color.setHex(0xbbe8ff);
  } else {
    rig.swordBladeMat.color.setHex(0xdbe5ef);
  }
  if (visual.equippedWeaponId === 'ashwood_bow') {
    rig.bowStaveMat.color.setHex(0xb5864c);
  } else {
    rig.bowStaveMat.color.setHex(0x6e472c);
  }
  rig.shovelBladeMat.color.setHex(equippedItemId === 'reinforced_shovel' ? 0xd8ecff : 0x9aa8b8);
  rig.pickaxeHeadMat.color.setHex(equippedItemId === 'runesteel_pickaxe' ? 0x9ee8ff : 0xc2ccd6);
}

export type CharacterFirstPersonMode =
  | 'third_person'
  | 'first_person_interior'
  | 'first_person_workbench';

/**
 * Selectively toggles hero body parts for 1P interior exploration and 1P workbench crafting:
 * - Always hides head/helm, torso, chestplate, cloak, quiver, pauldrons, pelvis, and legs when active
 * - Keeps arms, forearms, bracers, bare hands, held materials, and tools visible (`shoulderL/R`, `elbowL/R`)
 */
export function setCharacterFirstPersonVisibility(
  rig: CharacterRig,
  mode: CharacterFirstPersonMode,
  fpBlend = 0,
): void {
  const savedArmor = rig.root.userData.lastArmorVisual as CharacterArmorVisualState | undefined;
  const savedBow = Boolean(rig.root.userData.lastBowEquipped);

  const hideForWorkbench = mode === 'first_person_workbench' && fpBlend >= 0.08;
  const hideForInterior = mode === 'first_person_interior' && fpBlend >= 0.28;
  const hideObstructions = hideForWorkbench || hideForInterior;

  // Never hide bodyPivot/hips/spine/shoulder/elbow so forearms, hands, tools, and held items remain visible
  rig.bodyPivot.visible = true;
  rig.headGroup.visible = !hideObstructions;
  rig.cloak.visible = !hideObstructions;
  rig.torsoMesh.visible = !hideObstructions;
  rig.pelvisMesh.visible = !hideObstructions;
  rig.buckleMesh.visible = !hideObstructions;
  rig.hipL.visible = !hideObstructions;
  rig.hipR.visible = !hideObstructions;
  rig.contactShadow.visible = hideObstructions ? false : fpBlend < 0.72;

  if (hideObstructions) {
    rig.chestArmorGroup.visible = false;
    rig.offHandQuiverGroup.visible = false;
    if (hideForWorkbench) {
      rig.offHandShieldGroup.visible = false;
    } else if (savedArmor) {
      rig.offHandShieldGroup.visible = savedArmor.hasOffHandShield && !savedBow;
    }
    for (let i = 0; i < rig.pauldronMeshes.length; i++) {
      rig.pauldronMeshes[i].visible = false;
    }
  } else if (savedArmor) {
    rig.chestArmorGroup.visible = savedArmor.hasChestArmor;
    rig.offHandQuiverGroup.visible = savedArmor.hasOffHandQuiver;
    rig.offHandShieldGroup.visible = savedArmor.hasOffHandShield && !savedBow;
    for (let i = 0; i < rig.pauldronMeshes.length; i++) {
      rig.pauldronMeshes[i].visible = savedArmor.hasChestArmor;
    }
  }
}
