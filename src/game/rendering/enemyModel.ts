import * as THREE from 'three';

export interface EnemyRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  eyeSlitMat: THREE.MeshStandardMaterial;
  shoulderL: THREE.Group;
  elbowL: THREE.Group;
  shoulderR: THREE.Group;
  elbowR: THREE.Group;
  weaponPivot: THREE.Group;
  hipL: THREE.Group;
  kneeL: THREE.Group;
  hipR: THREE.Group;
  kneeR: THREE.Group;
  contactShadow: THREE.Mesh;
  telegraphRing: THREE.Mesh;
  telegraphMat: THREE.MeshBasicMaterial;
  hitProxy: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
  dispose: () => void;
}

/**
 * Builds the "Forgebane Sentinel" organic armored guardian rig (NOT voxel).
 * Includes articulated limbs, heavy iron cleaver, glowing ember eye visor,
 * windup telegraph ring, and simplified raycast proxy mesh.
 */
export function buildEnemyRig(
  enemyId: string,
  contactShadowTexture: THREE.Texture,
  stoneBump: THREE.Texture,
  metalBump: THREE.Texture,
): EnemyRig {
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

  const darkStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3f48,
      roughness: 0.82,
      metalness: 0.14,
      bumpMap: stoneBump,
      bumpScale: 0.03,
    }),
  );
  const forgedIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c5350,
      roughness: 0.36,
      metalness: 0.82,
      bumpMap: metalBump,
      bumpScale: 0.02,
    }),
  );
  const rustBronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f5334,
      roughness: 0.45,
      metalness: 0.68,
    }),
  );
  const eyeSlitMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff6b35,
      emissive: 0xff4500,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.2,
    }),
  );

  const hitFlashMaterials = [darkStoneMat, forgedIronMat, rustBronzeMat];
  const baseEmissives = hitFlashMaterials.map((m) => m.emissive.clone());

  const root = new THREE.Group();
  root.name = `Enemy_${enemyId}`;
  root.userData.cameraIgnore = true;

  // Contact shadow
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.9, 1.9));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    }),
  );
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.02;
  contactShadow.renderOrder = 2;
  root.add(contactShadow);

  // Ground telegraph ring (visible during windup / attack), aligned forward along +Z
  const telegraphGeo = trackGeo(new THREE.RingGeometry(1.05, 2.35, 36, 1, -Math.PI * 0.35, Math.PI * 0.7));
  telegraphGeo.rotateX(-Math.PI / 2);
  telegraphGeo.rotateY(-Math.PI * 0.5);
  const telegraphMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff4d2e,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const telegraphRing = new THREE.Mesh(telegraphGeo, telegraphMat);
  telegraphRing.position.y = 0.04;
  telegraphRing.renderOrder = 3;
  root.add(telegraphRing);

  // Raycast proxy cylinder (Layer 1) for crisp clicking anywhere on the enemy
  const proxyGeo = trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 2.3, 10));
  const proxyMat = trackMat(
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  const hitProxy = new THREE.Mesh(proxyGeo, proxyMat);
  hitProxy.position.y = 1.15;
  hitProxy.userData = { targetKind: 'enemy', enemyId, label: 'Forgebane Sentinel' };
  root.add(hitProxy);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const hips = new THREE.Group();
  hips.position.set(0, 1.0, 0);
  bodyPivot.add(hips);

  const waist = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.24, 0.24, 12)),
    darkStoneMat,
  );
  waist.castShadow = true;
  hips.add(waist);

  const torso = new THREE.Group();
  torso.position.set(0, 0.14, 0);
  hips.add(torso);

  // Broad hunched sentinel chest via LatheGeometry
  const chestProfile = [
    new THREE.Vector2(0.24, 0),
    new THREE.Vector2(0.36, 0.24),
    new THREE.Vector2(0.42, 0.52),
    new THREE.Vector2(0.32, 0.72),
    new THREE.Vector2(0.15, 0.78),
  ];
  const chestMesh = new THREE.Mesh(
    trackGeo(new THREE.LatheGeometry(chestProfile, 14)),
    darkStoneMat,
  );
  chestMesh.scale.set(1.18, 1, 0.9);
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  torso.add(chestMesh);

  // Iron chest armor & ember core
  const armorPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.41, 0.33, 0.42, 10)),
    forgedIronMat,
  );
  armorPlate.position.set(0, 0.44, 0.04);
  armorPlate.scale.set(1.12, 1, 0.85);
  armorPlate.castShadow = true;
  torso.add(armorPlate);

  const coreGem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.1, 0)), eyeSlitMat);
  coreGem.position.set(0, 0.44, 0.38);
  coreGem.scale.set(0.9, 1.2, 0.5);
  torso.add(coreGem);

  // Head & Horned Iron Helm
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0.12);
  torso.add(headGroup);

  const helmDome = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.23, 1)), forgedIronMat);
  helmDome.position.y = 0.18;
  helmDome.scale.set(0.95, 1.05, 1.02);
  helmDome.castShadow = true;
  headGroup.add(helmDome);

  const eyeVisor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.048, 0.14)), eyeSlitMat);
  eyeVisor.position.set(0, 0.18, 0.18);
  headGroup.add(eyeVisor);

  // Curved iron horns
  for (const side of [-1, 1] as const) {
    const horn = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.055, 0.28, 7)),
      rustBronzeMat,
    );
    horn.position.set(side * 0.2, 0.34, -0.02);
    horn.rotation.z = -side * 0.55;
    horn.rotation.x = 0.25;
    horn.castShadow = true;
    headGroup.add(horn);
  }

  // Heavy articulated arms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.5, 0.62, 0);
    torso.add(shoulder);

    const pauldron = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62)),
      forgedIronMat,
    );
    pauldron.rotation.z = -side * 0.42;
    pauldron.position.y = 0.05;
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.105, 0.28, 6, 10)),
      darkStoneMat,
    );
    upperArm.position.y = -0.18;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.36, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.085, 0.3, 10)),
      forgedIronMat,
    );
    forearm.position.y = -0.15;
    forearm.castShadow = true;
    elbow.add(forearm);

    const fist = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.105, 0)), darkStoneMat);
    fist.position.y = -0.32;
    elbow.add(fist);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Heavy Forgebane Cleaver in Right Hand
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, -0.32, 0.04);
  weaponPivot.rotation.set(Math.PI * 0.45, 0, 0);
  rightArm.elbow.add(weaponPivot);

  const haft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.72, 8)),
    rustBronzeMat,
  );
  haft.position.y = 0.24;
  haft.castShadow = true;
  weaponPivot.add(haft);

  const cleaverShape = new THREE.Shape();
  cleaverShape.moveTo(-0.04, 0);
  cleaverShape.lineTo(0.18, 0.08);
  cleaverShape.lineTo(0.26, 0.62);
  cleaverShape.lineTo(0.06, 0.85);
  cleaverShape.lineTo(-0.04, 0.78);
  cleaverShape.closePath();

  const cleaverGeo = trackGeo(
    new THREE.ExtrudeGeometry(cleaverShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  cleaverGeo.center();
  const cleaverMesh = new THREE.Mesh(cleaverGeo, forgedIronMat);
  cleaverMesh.position.set(0, 0.82, 0.06);
  cleaverMesh.rotation.y = Math.PI / 2;
  cleaverMesh.castShadow = true;
  weaponPivot.add(cleaverMesh);

  // Heavy articulated legs
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.2, -0.06, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.115, 0.26, 6, 10)),
      darkStoneMat,
    );
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.4, 0);
    hip.add(knee);

    const greave = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.105, 0.09, 0.34, 10)),
      forgedIronMat,
    );
    greave.position.y = -0.19;
    greave.castShadow = true;
    knee.add(greave);

    const foot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.2, 0.13, 0.3)),
      forgedIronMat,
    );
    foot.position.set(0, -0.41, 0.05);
    foot.castShadow = true;
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    bodyPivot,
    hips,
    torso,
    headGroup,
    eyeSlitMat,
    shoulderL: leftArm.shoulder,
    elbowL: leftArm.elbow,
    shoulderR: rightArm.shoulder,
    elbowR: rightArm.elbow,
    weaponPivot,
    hipL: leftLeg.hip,
    kneeL: leftLeg.knee,
    hipR: rightLeg.hip,
    kneeR: rightLeg.knee,
    contactShadow,
    telegraphRing,
    telegraphMat,
    hitProxy,
    hitFlashMaterials,
    baseEmissives,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

interface SharedPracticeAssets {
  shadowGeo: THREE.PlaneGeometry;
  telegraphGeo: THREE.RingGeometry;
  proxyGeo: THREE.CylinderGeometry;
  baseGeo: THREE.CylinderGeometry;
  postGeo: THREE.CylinderGeometry;
  barrelGeo: THREE.CylinderGeometry;
  ironBandGeo: THREE.CylinderGeometry;
  crossBarGeo: THREE.BoxGeometry;
  helmGeo: THREE.SphereGeometry;
  crestGeo: THREE.BoxGeometry;
  boardBackGeo: THREE.CylinderGeometry;
  boardFaceGeo: THREE.CylinderGeometry;
  outerRingGeo: THREE.TorusGeometry;
  bullseyeGeo: THREE.CylinderGeometry;
  proxyMat: THREE.MeshBasicMaterial;
  telegraphHiddenMat: THREE.MeshBasicMaterial;
  shadowMats: WeakMap<THREE.Texture, THREE.MeshBasicMaterial>;
}

let _sharedPracticeAssets: SharedPracticeAssets | null = null;

function getSharedPracticeAssets(): SharedPracticeAssets {
  if (_sharedPracticeAssets) return _sharedPracticeAssets;
  const shadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
  shadowGeo.rotateX(-Math.PI / 2);
  _sharedPracticeAssets = {
    shadowGeo,
    telegraphGeo: new THREE.RingGeometry(0.6, 0.8, 12),
    proxyGeo: new THREE.CylinderGeometry(0.75, 0.75, 2.2, 10),
    baseGeo: new THREE.CylinderGeometry(0.45, 0.55, 0.18, 10),
    postGeo: new THREE.CylinderGeometry(0.09, 0.11, 1.55, 8),
    barrelGeo: new THREE.CylinderGeometry(0.32, 0.28, 0.78, 12),
    ironBandGeo: new THREE.CylinderGeometry(0.335, 0.335, 0.12, 12),
    crossBarGeo: new THREE.BoxGeometry(1.12, 0.11, 0.11),
    helmGeo: new THREE.SphereGeometry(0.22, 10, 8),
    crestGeo: new THREE.BoxGeometry(0.08, 0.16, 0.28),
    boardBackGeo: new THREE.CylinderGeometry(0.66, 0.66, 0.12, 20),
    boardFaceGeo: new THREE.CylinderGeometry(0.58, 0.58, 0.06, 20),
    outerRingGeo: new THREE.TorusGeometry(0.38, 0.055, 8, 20),
    bullseyeGeo: new THREE.CylinderGeometry(0.15, 0.15, 0.04, 16),
    proxyMat: new THREE.MeshBasicMaterial({ visible: false }),
    telegraphHiddenMat: new THREE.MeshBasicMaterial({ visible: false, opacity: 0, transparent: true }),
    shadowMats: new WeakMap<THREE.Texture, THREE.MeshBasicMaterial>(),
  };
  return _sharedPracticeAssets;
}

/**
 * Builds distinct visual rigs for Área A (Combat Training Dummy) and Área B (Archery Bullseye Target).
 * Reuses static BufferGeometries & proxy materials across all target instances.
 */
export function buildPracticeTargetRig(
  enemyId: string,
  kind: 'combat_dummy' | 'archery_target',
  label: string,
  contactShadowTexture: THREE.Texture,
): EnemyRig {
  const shared = getSharedPracticeAssets();
  const materials: THREE.Material[] = [];
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.86, metalness: 0.06 }),
  );
  const ironMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.42, metalness: 0.72 }),
  );
  const targetFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: kind === 'archery_target' ? 0xf4efe6 : 0xb58958,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: kind === 'archery_target' ? 0xdc2626 : 0xd97706,
      emissive: kind === 'archery_target' ? 0x7f1d1d : 0x78350f,
      emissiveIntensity: 0.35,
      roughness: 0.5,
      metalness: 0.15,
    }),
  );

  const hitFlashMaterials = [woodMat, ironMat, targetFaceMat, accentMat];
  const baseEmissives = hitFlashMaterials.map((m) => m.emissive.clone());

  const root = new THREE.Group();
  root.name = `Target_${enemyId}`;
  root.userData.cameraIgnore = true;

  let shadowMat = shared.shadowMats.get(contactShadowTexture);
  if (!shadowMat) {
    shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    shared.shadowMats.set(contactShadowTexture, shadowMat);
  }
  const contactShadow = new THREE.Mesh(shared.shadowGeo, shadowMat);
  contactShadow.position.y = 0.02;
  contactShadow.renderOrder = 2;
  root.add(contactShadow);

  const telegraphRing = new THREE.Mesh(shared.telegraphGeo, shared.telegraphHiddenMat);
  root.add(telegraphRing);

  const hitProxy = new THREE.Mesh(shared.proxyGeo, shared.proxyMat);
  hitProxy.position.y = 1.1;
  hitProxy.userData = { targetKind: 'enemy', enemyId, label };
  root.add(hitProxy);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);
  const hips = new THREE.Group();
  bodyPivot.add(hips);
  const torso = new THREE.Group();
  hips.add(torso);
  const headGroup = new THREE.Group();
  torso.add(headGroup);

  const shoulderL = new THREE.Group();
  const elbowL = new THREE.Group();
  const shoulderR = new THREE.Group();
  const elbowR = new THREE.Group();
  const weaponPivot = new THREE.Group();
  const hipL = new THREE.Group();
  const kneeL = new THREE.Group();
  const hipR = new THREE.Group();
  const kneeR = new THREE.Group();

  // Base pedestal & timber post
  const base = new THREE.Mesh(shared.baseGeo, ironMat);
  base.position.y = 0.09;
  base.castShadow = true;
  base.receiveShadow = true;
  torso.add(base);

  const post = new THREE.Mesh(shared.postGeo, woodMat);
  post.position.y = 0.82;
  post.castShadow = true;
  torso.add(post);

  if (kind === 'combat_dummy') {
    const barrel = new THREE.Mesh(shared.barrelGeo, targetFaceMat);
    barrel.position.y = 1.18;
    barrel.castShadow = true;
    torso.add(barrel);

    const ironBand = new THREE.Mesh(shared.ironBandGeo, ironMat);
    ironBand.position.y = 1.18;
    torso.add(ironBand);

    const crossBar = new THREE.Mesh(shared.crossBarGeo, woodMat);
    crossBar.position.y = 1.36;
    crossBar.castShadow = true;
    torso.add(crossBar);

    const helm = new THREE.Mesh(shared.helmGeo, ironMat);
    helm.position.y = 1.78;
    helm.castShadow = true;
    headGroup.add(helm);

    const crest = new THREE.Mesh(shared.crestGeo, accentMat);
    crest.position.y = 1.98;
    headGroup.add(crest);
  } else {
    // Circular layered archery bullseye board facing +Z
    const boardBack = new THREE.Mesh(shared.boardBackGeo, woodMat);
    boardBack.rotation.x = Math.PI / 2;
    boardBack.position.set(0, 1.42, -0.02);
    boardBack.castShadow = true;
    torso.add(boardBack);

    const boardFace = new THREE.Mesh(shared.boardFaceGeo, targetFaceMat);
    boardFace.rotation.x = Math.PI / 2;
    boardFace.position.set(0, 1.42, 0.05);
    torso.add(boardFace);

    const outerRing = new THREE.Mesh(shared.outerRingGeo, accentMat);
    outerRing.position.set(0, 1.42, 0.085);
    torso.add(outerRing);

    const bullseye = new THREE.Mesh(shared.bullseyeGeo, accentMat);
    bullseye.rotation.x = Math.PI / 2;
    bullseye.position.set(0, 1.42, 0.085);
    torso.add(bullseye);
  }

  return {
    root,
    bodyPivot,
    hips,
    torso,
    headGroup,
    eyeSlitMat: accentMat,
    shoulderL,
    elbowL,
    shoulderR,
    elbowR,
    weaponPivot,
    hipL,
    kneeL,
    hipR,
    kneeR,
    contactShadow,
    telegraphRing,
    telegraphMat: shared.telegraphHiddenMat,
    hitProxy,
    hitFlashMaterials,
    baseEmissives,
    dispose: () => {
      materials.forEach((m) => m.dispose());
    },
  };
}

