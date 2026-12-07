import * as THREE from 'three';

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  headGroup: THREE.Group;
  cloak: THREE.Mesh;
  shoulderL: THREE.Group;
  elbowL: THREE.Group;
  shoulderR: THREE.Group;
  elbowR: THREE.Group;
  swordPivot: THREE.Group;
  swordBladeMat: THREE.MeshStandardMaterial;
  bowPivot: THREE.Group;
  bowString: THREE.Mesh;
  bowChargeGlowMat: THREE.MeshStandardMaterial;
  nockedArrow: THREE.Group;
  nockedArrowLeft: THREE.Group;
  nockedArrowRight: THREE.Group;
  hipL: THREE.Group;
  kneeL: THREE.Group;
  hipR: THREE.Group;
  kneeR: THREE.Group;
  contactShadow: THREE.Mesh;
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
      roughness: 0.82,
      metalness: 0.04,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      roughness: 0.72,
      metalness: 0.08,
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
      roughness: 0.68,
      metalness: 0.02,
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

  const hitFlashMaterials = [tunicMat, leatherMat, cloakMat, steelMat, bronzeMat, skinMat];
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

  // Sculpted breastplate front & back
  const chestPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.27, 0.22, 0.34, 12)),
    steelMat,
  );
  chestPlate.position.set(0, 0.34, 0.02);
  chestPlate.scale.set(1.05, 1, 0.84);
  chestPlate.castShadow = true;
  spine.add(chestPlate);

  // Chest crest accent
  const chestCrest = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.065, 0)),
    runeGlowMat,
  );
  chestCrest.position.set(0, 0.38, 0.24);
  chestCrest.scale.set(0.8, 1.3, 0.45);
  spine.add(chestCrest);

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

  // Head & Hooded Helm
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

  // Hood / Helm crown wrapping back & top of head
  const hoodGeo = trackGeo(
    new THREE.SphereGeometry(0.215, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.68),
  );
  const hoodMesh = new THREE.Mesh(hoodGeo, cloakMat);
  hoodMesh.position.set(0, 0.22, -0.02);
  hoodMesh.rotation.x = -0.3;
  hoodMesh.castShadow = true;
  headGroup.add(hoodMesh);

  // Hood stitched leather brim & bronze crest
  const hoodBrim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.195, 0.026, 6, 16)),
    leatherMat,
  );
  hoodBrim.position.set(0, 0.2, 0.02);
  hoodBrim.rotation.x = Math.PI * 0.42;
  headGroup.add(hoodBrim);

  const helmCrest = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.045, 0.08, 0.22)),
    bronzeMat,
  );
  helmCrest.position.set(0, 0.41, -0.02);
  headGroup.add(helmCrest);

  // Steel browguard visor
  const visor = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.185, 0.028, 6, 14, Math.PI * 0.85)),
    steelMat,
  );
  visor.position.set(0, 0.25, 0.03);
  visor.rotation.set(Math.PI * 0.42, 0, Math.PI * 0.075);
  headGroup.add(visor);

  // Helper to build articulated arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.33, 0.47, 0);
    spine.add(shoulder);

    // Pauldron armor dome
    const pauldron = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.135, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      steelMat,
    );
    pauldron.rotation.z = -side * 0.35;
    pauldron.position.y = 0.03;
    pauldron.castShadow = true;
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

    const bracer = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.068, 0.056, 0.24, 10)),
      leatherMat,
    );
    bracer.position.y = -0.12;
    bracer.castShadow = true;
    elbow.add(bracer);

    const gauntletCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.074, 0.07, 0.07, 10)),
      bronzeMat,
    );
    gauntletCuff.position.y = -0.22;
    elbow.add(gauntletCuff);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 8, 8)), skinMat);
    hand.position.y = -0.27;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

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
  const bowStave = new THREE.Mesh(bowStaveGeo, leatherMat);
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

    const knee = new THREE.Group();
    knee.position.set(0, -0.36, 0);
    hip.add(knee);

    const kneePad = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 8, 8)), steelMat);
    kneePad.position.set(0, 0.02, 0.03);
    knee.add(kneePad);

    const calf = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.075, 0.062, 0.3, 10)),
      leatherMat,
    );
    calf.position.y = -0.17;
    calf.castShadow = true;
    knee.add(calf);

    const boot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.15, 0.11, 0.25)),
      leatherMat,
    );
    boot.position.set(0, -0.37, 0.045);
    boot.castShadow = true;
    knee.add(boot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    bodyPivot,
    hips,
    spine,
    headGroup,
    cloak,
    shoulderL: leftArm.shoulder,
    elbowL: leftArm.elbow,
    shoulderR: rightArm.shoulder,
    elbowR: rightArm.elbow,
    swordPivot,
    swordBladeMat,
    bowPivot,
    bowString,
    bowChargeGlowMat,
    nockedArrow,
    nockedArrowLeft,
    nockedArrowRight,
    hipL: leftLeg.hip,
    kneeL: leftLeg.knee,
    hipR: rightLeg.hip,
    kneeR: rightLeg.knee,
    contactShadow,
    hitFlashMaterials,
    baseEmissives,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
