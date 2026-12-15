import * as THREE from 'three';
import { CharacterArmorVisualState } from '../equipment/equipmentSystem';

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
  bowPivot: THREE.Group;
  bowString: THREE.Mesh;
  bowStaveMat: THREE.MeshStandardMaterial;
  bowChargeGlowMat: THREE.MeshStandardMaterial;
  nockedArrow: THREE.Group;
  nockedArrowLeft: THREE.Group;
  nockedArrowRight: THREE.Group;
  hipL: THREE.Group;
  kneeL: THREE.Group;
  hipR: THREE.Group;
  kneeR: THREE.Group;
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
  dispose: () => void;
}

/**
 * Builds an organic, articulated 3D adventurer rig (NOT voxel) with hierarchical skeletal joints,
 * layered armor & tunic, flowing cloak, and Runed Broadsword.
 * Root origin sits flush at bottom-center (y = 0).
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

  // Distinct PBR materials (varied roughness & metalness >= 0.25 across adjacent parts)
  const tunicMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c4a6b,
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.52,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.50,
    }),
  );
  const cloakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f2d2d,
      roughness: 0.85,
      metalness: 0.02,
      side: THREE.DoubleSide,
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
  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9a88a,
      roughness: 0.78,
      metalness: 0.01,
      envMapIntensity: 0.42,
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

  const hitFlashMaterials = [tunicMat, leatherMat, cloakMat, steelMat, bronzeMat, skinMat, bowStaveMat];
  const baseEmissives = hitFlashMaterials.map((m) => m.emissive.clone());

  const root = new THREE.Group();
  root.name = 'HeroRoot';
  root.userData.cameraIgnore = true;

  // Soft radial contact shadow flush at y = 0.02
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.35, 1.35));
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

  // Body pivot for overall dodge roll rotation / squash-stretch
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0, 0);
  root.add(bodyPivot);

  // Hips at pelvis height (~0.90m)
  const hips = new THREE.Group();
  hips.position.set(0, 0.9, 0);
  bodyPivot.add(hips);

  const pelvisMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.22, 0.2, 0.2, 12)),
    leatherMat,
  );
  pelvisMesh.castShadow = true;
  hips.add(pelvisMesh);

  // Belt buckle accent
  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.1, 0.08)), bronzeMat);
  buckle.position.set(0, 0.02, 0.19);
  hips.add(buckle);

  // Spine -> Torso
  const spine = new THREE.Group();
  spine.position.set(0, 0.1, 0);
  hips.add(spine);

  // Tapered organic torso via LatheGeometry
  const torsoProfile = [
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.21, 0.18),
    new THREE.Vector2(0.27, 0.42),
    new THREE.Vector2(0.24, 0.54),
    new THREE.Vector2(0.11, 0.58),
  ];
  const torsoGeo = trackGeo(new THREE.LatheGeometry(torsoProfile, 14));
  const torsoMesh = new THREE.Mesh(torsoGeo, tunicMat);
  torsoMesh.scale.set(1.08, 1, 0.82);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  spine.add(torsoMesh);

  // Chest armor group (breastplate + rune crest + shoulder pauldrons)
  const chestArmorGroup = new THREE.Group();
  spine.add(chestArmorGroup);

  const chestPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.275, 0.225, 0.35, 12)),
    steelMat,
  );
  chestPlate.position.set(0, 0.34, 0.02);
  chestPlate.scale.set(1.06, 1, 0.85);
  chestPlate.castShadow = true;
  chestArmorGroup.add(chestPlate);

  const chestCrest = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.068, 0)),
    runeGlowMat,
  );
  chestCrest.position.set(0, 0.38, 0.245);
  chestCrest.scale.set(0.8, 1.3, 0.45);
  chestArmorGroup.add(chestCrest);

  // Flowing Cloak attached behind upper shoulders
  const cloakShape = new THREE.Shape();
  cloakShape.moveTo(-0.22, 0);
  cloakShape.lineTo(0.22, 0);
  cloakShape.lineTo(0.32, -0.82);
  cloakShape.quadraticCurveTo(0, -0.92, -0.32, -0.82);
  cloakShape.closePath();
  const cloakGeo = trackGeo(
    new THREE.ExtrudeGeometry(cloakShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    }),
  );
  const cloak = new THREE.Mesh(cloakGeo, cloakMat);
  cloak.position.set(0, 0.52, -0.2);
  cloak.rotation.x = 0.14;
  cloak.castShadow = true;
  spine.add(cloak);

  // Back Quiver (toggled when hunter_quiver is equipped in offHand)
  const offHandQuiverGroup = new THREE.Group();
  offHandQuiverGroup.position.set(-0.18, 0.44, -0.23);
  offHandQuiverGroup.rotation.set(0.18, 0, 0.38);
  offHandQuiverGroup.visible = false;
  spine.add(offHandQuiverGroup);

  const quiverBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.068, 0.052, 0.48, 8)),
    leatherMat,
  );
  quiverBody.castShadow = true;
  offHandQuiverGroup.add(quiverBody);

  const quiverRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.068, 0.014, 6, 12)),
    bronzeMat,
  );
  quiverRim.rotation.x = Math.PI / 2;
  quiverRim.position.y = 0.23;
  offHandQuiverGroup.add(quiverRim);

  for (let q = -1; q <= 1; q++) {
    const qShaft = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 5)),
      bronzeMat,
    );
    qShaft.position.set(q * 0.02, 0.29, q * 0.01);
    offHandQuiverGroup.add(qShaft);
  }

  // Head & Hood / Optional Steel Vanguard Helm
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.6, 0);
  spine.add(headGroup);

  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.12, 10)), skinMat);
  neck.position.y = 0.04;
  headGroup.add(neck);

  const headSphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 14, 12)), skinMat);
  headSphere.position.y = 0.2;
  headSphere.scale.set(0.92, 1.05, 0.96);
  headSphere.castShadow = true;
  headGroup.add(headSphere);

  // Hood crown wrapping back & top of head
  const hoodGeo = trackGeo(
    new THREE.SphereGeometry(0.215, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.68),
  );
  const hoodMesh = new THREE.Mesh(hoodGeo, cloakMat);
  hoodMesh.position.set(0, 0.22, -0.02);
  hoodMesh.rotation.x = -0.3;
  hoodMesh.castShadow = true;
  headGroup.add(hoodMesh);

  const hoodBrim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.195, 0.026, 6, 16)),
    leatherMat,
  );
  hoodBrim.position.set(0, 0.2, 0.02);
  hoodBrim.rotation.x = Math.PI * 0.42;
  headGroup.add(hoodBrim);

  // Head Armor Group (iron_helm: steel dome + bronze crest + brow visor)
  const headArmorGroup = new THREE.Group();
  headArmorGroup.userData.hoodParts = [hoodMesh, hoodBrim];
  headGroup.add(headArmorGroup);

  const helmShell = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.225, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.64)),
    steelMat,
  );
  helmShell.position.set(0, 0.225, -0.01);
  helmShell.rotation.x = -0.2;
  helmShell.castShadow = true;
  headArmorGroup.add(helmShell);

  const helmCrest = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.052, 0.095, 0.25)),
    bronzeMat,
  );
  helmCrest.position.set(0, 0.43, -0.02);
  headArmorGroup.add(helmCrest);

  const visor = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.192, 0.03, 6, 14, Math.PI * 0.85)),
    steelMat,
  );
  visor.position.set(0, 0.255, 0.035);
  visor.rotation.set(Math.PI * 0.42, 0, Math.PI * 0.075);
  headArmorGroup.add(visor);

  const glovesArmorGroups: THREE.Group[] = [];

  // Helper to build articulated arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.33, 0.47, 0);
    spine.add(shoulder);

    // Pauldron armor dome attached to chestArmorGroup visual toggle
    const pauldron = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.138, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      steelMat,
    );
    pauldron.rotation.z = -side * 0.35;
    pauldron.position.y = 0.03;
    pauldron.castShadow = true;
    // Track pauldron visibility alongside chestArmorGroup via ref stored below
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.075, 0.22, 6, 10)),
      tunicMat,
    );
    upperArm.position.y = -0.15;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.3, 0);
    shoulder.add(elbow);

    const forearmBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.062, 0.052, 0.24, 10)),
      tunicMat,
    );
    forearmBase.position.y = -0.12;
    forearmBase.castShadow = true;
    elbow.add(forearmBase);

    const gloveGrp = new THREE.Group();
    elbow.add(gloveGrp);
    glovesArmorGroups.push(gloveGrp);

    const bracer = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.072, 0.06, 0.23, 10)),
      leatherMat,
    );
    bracer.position.y = -0.12;
    bracer.castShadow = true;
    gloveGrp.add(bracer);

    const gauntletCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.078, 0.074, 0.078, 10)),
      bronzeMat,
    );
    gauntletCuff.position.y = -0.22;
    gloveGrp.add(gauntletCuff);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 8, 8)), skinMat);
    hand.position.y = -0.27;
    elbow.add(hand);

    return { shoulder, elbow, pauldron };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Off-hand Vanguard Buckler Shield mounted cleanly on Left Forearm
  const offHandShieldGroup = new THREE.Group();
  offHandShieldGroup.position.set(-0.085, -0.15, 0.055);
  offHandShieldGroup.rotation.set(0.1, -Math.PI * 0.45, 0.12);
  offHandShieldGroup.visible = false;
  leftArm.elbow.add(offHandShieldGroup);

  const shieldRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 14)),
    steelMat,
  );
  shieldRim.rotation.x = Math.PI / 2;
  shieldRim.castShadow = true;
  offHandShieldGroup.add(shieldRim);

  const shieldBoss = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.085, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    bronzeMat,
  );
  shieldBoss.rotation.x = Math.PI / 2;
  shieldBoss.position.z = 0.02;
  offHandShieldGroup.add(shieldBoss);

  // Store pauldron refs on chestArmorGroup userData so both toggle together
  chestArmorGroup.userData.pauldrons = [leftArm.pauldron, rightArm.pauldron];

  // Build Runed Broadsword attached to Right Hand
  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.27, 0.03);
  swordPivot.rotation.set(Math.PI * 0.45, 0, 0);
  rightArm.elbow.add(swordPivot);

  const grip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.028, 0.22, 8)),
    leatherMat,
  );
  grip.position.y = 0.02;
  swordPivot.add(grip);

  const pommel = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.048, 0)), bronzeMat);
  pommel.position.y = -0.11;
  swordPivot.add(pommel);

  const crossguard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.045, 0.065)),
    bronzeMat,
  );
  crossguard.position.y = 0.14;
  crossguard.castShadow = true;
  swordPivot.add(crossguard);

  // Tapered beveled blade via ExtrudeGeometry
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

  // Glowing fuller rune strip along center of blade
  const runeStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.024, 0.62, 0.048)),
    runeGlowMat,
  );
  runeStrip.position.set(0, 0.56, 0);
  swordPivot.add(runeStrip);

  // Terraforming Tools attached to Right Hand (hidden unless equipped)
  const shovelPivot = new THREE.Group();
  shovelPivot.position.set(0, -0.27, 0.03);
  shovelPivot.rotation.set(Math.PI * 0.45, 0, 0);
  shovelPivot.visible = false;
  rightArm.elbow.add(shovelPivot);

  const shovelShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.021, 0.023, 0.92, 8)),
    bowStaveMat,
  );
  shovelShaft.position.y = 0.28;
  shovelShaft.castShadow = true;
  shovelPivot.add(shovelShaft);

  const shovelHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8)),
    leatherMat,
  );
  shovelHandle.rotation.z = Math.PI * 0.5;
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
    trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.86, 8)),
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
    trackGeo(new THREE.ConeGeometry(0.044, 0.34, 6)),
    pickaxeHeadMat,
  );
  pickSpikeFwd.rotation.x = Math.PI * 0.58;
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

  // Composite Woodcutter's Axe (haft, bronze collar & pommel, beveled extruded bearded head, honed edge, poll)
  const axePivot = new THREE.Group();
  axePivot.position.set(0, -0.27, 0.03);
  axePivot.rotation.set(Math.PI * 0.45, 0, 0);
  axePivot.visible = false;
  rightArm.elbow.add(axePivot);

  const axeShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.027, 0.92, 8)),
    bowStaveMat,
  );
  axeShaft.position.y = 0.34;
  axeShaft.castShadow = true;
  axePivot.add(axeShaft);

  const axePommel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.031, 0.025, 0.06, 8)),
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

  const axeBladeShape = new THREE.Shape();
  axeBladeShape.moveTo(0, -0.05);
  axeBladeShape.lineTo(0.22, -0.14);
  axeBladeShape.quadraticCurveTo(0.28, -0.02, 0.23, 0.11);
  axeBladeShape.lineTo(0, 0.06);
  axeBladeShape.closePath();
  const axeBladeGeo = trackGeo(
    new THREE.ExtrudeGeometry(axeBladeShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.007,
      bevelSegments: 2,
    }),
  );
  axeBladeGeo.center();
  const axeBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f9aa6,
      roughness: 0.42,
      metalness: 0.8,
      bumpMap: metalBump,
      bumpScale: 0.014,
    }),
  );
  const axeHead = new THREE.Mesh(axeBladeGeo, axeBladeMat);
  axeHead.rotation.y = Math.PI * 0.5;
  axeHead.position.set(0, 0.73, 0.14);
  axeHead.castShadow = true;
  axePivot.add(axeHead);

  const axeEdgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.92,
    }),
  );
  const axeEdge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.014, 0.23, 0.03)),
    axeEdgeMat,
  );
  axeEdge.position.set(0, 0.725, 0.255);
  axeEdge.rotation.x = 0.06;
  axePivot.add(axeEdge);

  const levelerPivot = new THREE.Group();
  levelerPivot.position.set(0, -0.27, 0.03);
  levelerPivot.rotation.set(Math.PI * 0.45, 0, 0);
  levelerPivot.visible = false;
  rightArm.elbow.add(levelerPivot);

  const levelerShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.94, 8)),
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
    trackGeo(new THREE.SphereGeometry(0.125, 10, 8)),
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
    trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 6)),
    explosiveSparkMat,
  );
  explosiveFuse.position.set(0, 0.14, 0);
  explosivePivot.add(explosiveFuse);

  // Build Curved Oak & Bronze Longbow attached to Left Hand
  const bowPivot = new THREE.Group();
  bowPivot.position.set(0, -0.27, 0.04);
  bowPivot.rotation.set(Math.PI * 0.5, 0, 0);
  bowPivot.visible = false;
  leftArm.elbow.add(bowPivot);

  const bowGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 8)),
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
  const bowStaveGeo = trackGeo(new THREE.TubeGeometry(bowCurve, 18, 0.022, 8, false));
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
    const tipCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.03, 0.09, 6)), bronzeMat);
    tipCap.position.set(0, tipY, -0.18);
    tipCap.rotation.x = tipY > 0 ? -0.45 : Math.PI + 0.45;
    bowPivot.add(tipCap);

    const tipRune = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.024, 0.008, 6, 10)), bowChargeGlowMat);
    tipRune.position.set(0, tipY * 0.82, -0.09);
    tipRune.rotation.x = Math.PI * 0.5;
    bowPivot.add(tipRune);
  }

  const stringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
    }),
  );
  const bowString = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 1.32, 6)),
    stringMat,
  );
  bowString.position.set(0, 0, -0.18);
  bowPivot.add(bowString);

  const arrowShaftGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.88, 6));
  const arrowTipGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.11, 6));
  const arrowFletchGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.01, 0.12));

  const createNockedArrow = () => {
    const arrowGrp = new THREE.Group();
    const shaft = new THREE.Mesh(arrowShaftGeo, leatherMat);
    shaft.rotation.x = Math.PI * 0.5;
    arrowGrp.add(shaft);

    const tip = new THREE.Mesh(arrowTipGeo, steelMat);
    tip.rotation.x = Math.PI * 0.5;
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

  // Helper to build articulated legs
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, -0.05, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.09, 0.24, 6, 10)),
      tunicMat,
    );
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    hip.add(thigh);

    // Optional Leg Armor (iron_greaves: thigh plate + knee guard)
    const legArmorGrp = new THREE.Group();
    hip.add(legArmorGrp);
    legsArmorGroups.push(legArmorGrp);

    const thighPlate = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.088, 0.2, 8)),
      steelMat,
    );
    thighPlate.position.set(0, -0.17, 0.015);
    thighPlate.castShadow = true;
    legArmorGrp.add(thighPlate);

    const knee = new THREE.Group();
    knee.position.set(0, -0.36, 0);
    hip.add(knee);

    const kneePad = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.086, 8, 8)), steelMat);
    kneePad.position.set(0, 0.02, 0.035);
    legArmorGrp.add(kneePad);
    // Keep kneePad synchronized in local hip space near knee joint
    kneePad.position.set(0, -0.34, 0.035);

    const calf = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.075, 0.062, 0.3, 10)),
      leatherMat,
    );
    calf.position.y = -0.17;
    calf.castShadow = true;
    knee.add(calf);

    const bootBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.145, 0.1, 0.24)),
      leatherMat,
    );
    bootBase.position.set(0, -0.37, 0.045);
    bootBase.castShadow = true;
    knee.add(bootBase);

    // Optional Armored Boots (scout_boots: bronze-trimmed cuffed greaves + reinforced toe)
    const bootArmorGrp = new THREE.Group();
    knee.add(bootArmorGrp);
    bootsArmorGroups.push(bootArmorGrp);

    const bootCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.084, 0.072, 0.24, 10)),
      bronzeMat,
    );
    bootCuff.position.y = -0.2;
    bootCuff.castShadow = true;
    bootArmorGrp.add(bootCuff);

    const bootReinforced = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.115, 0.27)),
      steelMat,
    );
    bootReinforced.position.set(0, -0.375, 0.05);
    bootArmorGrp.add(bootReinforced);

    return { hip, knee };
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
    bowPivot,
    bowString,
    bowStaveMat,
    bowChargeGlowMat,
    nockedArrow,
    nockedArrowLeft,
    nockedArrowRight,
    hipL: leftLeg.hip,
    kneeL: leftLeg.knee,
    hipR: rightLeg.hip,
    kneeR: rightLeg.knee,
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
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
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
 * - Always hides head/hood/helm, torso, chestplate, cloak, quiver, pauldrons, pelvis, and legs when active
 * - Keeps arms, forearms, gloves, hands, held materials, and tools visible (`shoulderL/R`, `elbowL/R`)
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

