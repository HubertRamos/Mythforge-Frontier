import * as THREE from 'three';
import {
  PedralvaProgressionPlacements,
  STARTER_MERCHANT_ID,
  STARTER_PARCEL_ID,
  STARTER_QUEST_GIVER_ID,
  StarterQuestStatus,
} from '../progression/starterProgression';

function buildMessengerNpcGroup(): {
  group: THREE.Group;
  head: THREE.Object3D;
  beacon: THREE.Mesh;
  beaconMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  group.name = STARTER_QUEST_GIVER_ID;

  const cloakMat = new THREE.MeshStandardMaterial({
    color: 0x264b6e,
    roughness: 0.78,
    metalness: 0.08,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x6b4226,
    roughness: 0.72,
    metalness: 0.08,
  });
  const tunicMat = new THREE.MeshStandardMaterial({
    color: 0x9b8262,
    roughness: 0.8,
    metalness: 0.05,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd9ad88,
    roughness: 0.65,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a145,
    roughness: 0.35,
    metalness: 0.72,
  });
  const parchmentMat = new THREE.MeshStandardMaterial({
    color: 0xf1e1be,
    roughness: 0.85,
    metalness: 0.02,
  });

  // Boots
  for (const sx of [-0.13, 0.13]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 0.22), leatherMat);
    boot.position.set(sx, 0.22, 0.02);
    boot.castShadow = true;
    group.add(boot);
  }

  // Trousers + coat skirt
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.52, 8), tunicMat);
  legs.position.set(0, 0.64, 0);
  legs.castShadow = true;
  group.add(legs);

  // Torso tunic
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.62, 10), cloakMat);
  torso.position.set(0, 1.16, 0);
  torso.castShadow = true;
  group.add(torso);

  // Messenger satchel + shoulder strap
  const satchel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.32), leatherMat);
  satchel.position.set(-0.27, 0.94, -0.02);
  satchel.rotation.z = 0.08;
  satchel.castShadow = true;
  group.add(satchel);

  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.34), leatherMat);
  strap.position.set(0, 1.18, 0);
  strap.rotation.z = -0.52;
  group.add(strap);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), brassMat);
  buckle.position.set(0, 0.92, 0.21);
  group.add(buckle);

  // Arms + scroll in right hand
  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.36, 4, 8), cloakMat);
  leftArm.position.set(-0.28, 1.14, 0.04);
  leftArm.rotation.z = 0.14;
  group.add(leftArm);

  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.36, 4, 8), cloakMat);
  rightArm.position.set(0.28, 1.16, 0.14);
  rightArm.rotation.x = -0.55;
  rightArm.rotation.z = -0.14;
  group.add(rightArm);

  const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.26, 8), parchmentMat);
  scroll.position.set(0.29, 0.99, 0.29);
  scroll.rotation.x = 0.9;
  scroll.rotation.z = 0.3;
  group.add(scroll);

  // Traveler cape behind shoulders
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.84, 0.08), cloakMat);
  cape.position.set(0, 1.06, -0.2);
  cape.rotation.x = 0.12;
  cape.castShadow = true;
  group.add(cape);

  // Head + hood collar
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skinMat);
  head.position.set(0, 0.12, 0);
  head.castShadow = true;
  headGroup.add(head);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.185, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65), cloakMat);
  hood.position.set(0, 0.14, -0.02);
  hood.rotation.x = -0.24;
  headGroup.add(hood);
  group.add(headGroup);

  // Floating subtle quest diamond above head
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.1,
    roughness: 0.3,
    metalness: 0.25,
  });
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), beaconMat);
  beacon.position.set(0, 2.25, 0);
  group.add(beacon);

  return { group, head: headGroup, beacon, beaconMat };
}

function buildMerchantNpcGroup(): {
  group: THREE.Group;
  head: THREE.Object3D;
  beacon: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.name = STARTER_MERCHANT_ID;

  const coatMat = new THREE.MeshStandardMaterial({
    color: 0x6f3224,
    roughness: 0.78,
    metalness: 0.06,
  });
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x3b2d22,
    roughness: 0.72,
    metalness: 0.08,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0xc9b48f,
    roughness: 0.82,
    metalness: 0.04,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd2a17b,
    roughness: 0.65,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c5330,
    roughness: 0.82,
    metalness: 0.05,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    roughness: 0.38,
    metalness: 0.68,
  });
  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.1,
  });

  // Boots
  for (const sx of [-0.14, 0.14]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.44, 0.23), apronMat);
    boot.position.set(sx, 0.22, 0.02);
    boot.castShadow = true;
    group.add(boot);
  }

  // Sturdy merchant body + apron
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.76, 10), coatMat);
  body.position.set(0, 0.94, 0);
  body.castShadow = true;
  group.add(body);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.72, 0.08), apronMat);
  apron.position.set(0, 0.84, 0.21);
  group.add(apron);

  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.12), shirtMat);
  pouch.position.set(0.22, 0.78, 0.18);
  group.add(pouch);

  // Arms
  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.36, 4, 8), shirtMat);
  leftArm.position.set(-0.31, 1.12, 0.05);
  leftArm.rotation.z = 0.18;
  group.add(leftArm);

  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.36, 4, 8), shirtMat);
  rightArm.position.set(0.31, 1.12, 0.06);
  rightArm.rotation.z = -0.18;
  group.add(rightArm);

  // Merchant wooden trade crate beside Torben + display pickaxe head/lantern
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.48), woodMat);
  crate.position.set(-0.62, 0.29, 0.26);
  crate.rotation.y = 0.22;
  crate.castShadow = true;
  crate.receiveShadow = true;
  group.add(crate);

  const lanternFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.22, 6), metalMat);
  lanternFrame.position.set(-0.72, 0.69, 0.3);
  group.add(lanternFrame);

  const lanternCore = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), lanternGlowMat);
  lanternCore.position.set(-0.72, 0.68, 0.3);
  group.add(lanternCore);

  // Head + merchant cap
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.54, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), skinMat);
  head.position.set(0, 0.12, 0);
  head.castShadow = true;
  headGroup.add(head);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.12, 10), coatMat);
  cap.position.set(0, 0.24, -0.01);
  cap.rotation.x = -0.14;
  headGroup.add(cap);
  group.add(headGroup);

  // Coin/trade beacon above merchant
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    roughness: 0.28,
    metalness: 0.7,
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 14), beaconMat);
  beacon.position.set(0, 2.22, 0);
  beacon.rotation.x = Math.PI * 0.5;
  group.add(beacon);

  return { group, head: headGroup, beacon };
}

function buildLostParcelGroup(): {
  group: THREE.Group;
  beacon: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.name = STARTER_PARCEL_ID;

  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x8a5b32,
    roughness: 0.78,
    metalness: 0.06,
  });
  const leatherStrapMat = new THREE.MeshStandardMaterial({
    color: 0x4b2e1b,
    roughness: 0.7,
    metalness: 0.1,
  });
  const waxSealMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.35,
    roughness: 0.45,
    metalness: 0.12,
  });
  const brassCornerMat = new THREE.MeshStandardMaterial({
    color: 0xd9a145,
    roughness: 0.35,
    metalness: 0.75,
  });

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.56), crateMat);
  box.position.set(0, 0.24, 0);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  for (const sx of [-0.2, 0.2]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.58), leatherStrapMat);
    strap.position.set(sx, 0.24, 0);
    group.add(strap);
  }

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.16), brassCornerMat);
  buckle.position.set(0, 0.49, 0.04);
  group.add(buckle);

  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12), waxSealMat);
  seal.position.set(0, 0.5, 0.04);
  group.add(seal);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
    roughness: 0.25,
    metalness: 0.2,
  });
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), beaconMat);
  beacon.position.set(0, 1.05, 0);
  group.add(beacon);

  return { group, beacon };
}

export class StarterProgressionRenderer {
  private readonly root = new THREE.Group();
  private readonly messenger: ReturnType<typeof buildMessengerNpcGroup>;
  private readonly merchant: ReturnType<typeof buildMerchantNpcGroup>;
  private readonly parcel: ReturnType<typeof buildLostParcelGroup>;
  private readonly targets = new Map<string, THREE.Object3D>();
  private placements: PedralvaProgressionPlacements | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.root.name = 'starter_progression_world_actors';
    this.messenger = buildMessengerNpcGroup();
    this.merchant = buildMerchantNpcGroup();
    this.parcel = buildLostParcelGroup();

    this.root.add(this.messenger.group);
    this.root.add(this.merchant.group);
    this.root.add(this.parcel.group);

    this.targets.set(STARTER_QUEST_GIVER_ID, this.messenger.group);
    this.targets.set(STARTER_MERCHANT_ID, this.merchant.group);
    this.targets.set(STARTER_PARCEL_ID, this.parcel.group);

    this.root.visible = false;
    this.scene.add(this.root);
  }

  public sync(
    placements: PedralvaProgressionPlacements | null,
    questStatus: StarterQuestStatus,
    elapsed: number,
    playerPos?: { x: number; z: number } | null,
  ): void {
    this.placements = placements;
    if (!placements) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const q = placements.questGiver;
    this.messenger.group.position.set(q.x, q.y, q.z);
    if (playerPos && Math.hypot(playerPos.x - q.x, playerPos.z - q.z) < 7.5) {
      this.messenger.group.rotation.y = Math.atan2(playerPos.x - q.x, playerPos.z - q.z);
    } else {
      this.messenger.group.rotation.y = q.yaw;
    }
    this.messenger.head.position.y = 1.56 + Math.sin(elapsed * 2.1) * 0.014;
    const showQuestBeacon = questStatus === 'not_started' || questStatus === 'parcel_collected';
    this.messenger.beacon.visible = showQuestBeacon;
    if (showQuestBeacon) {
      this.messenger.beacon.position.y = 2.25 + Math.sin(elapsed * 2.8) * 0.06;
      this.messenger.beacon.rotation.y = elapsed * 1.4;
      this.messenger.beaconMat.color.setHex(
        questStatus === 'parcel_collected' ? 0x34d399 : 0xfbbf24,
      );
      this.messenger.beaconMat.emissive.setHex(
        questStatus === 'parcel_collected' ? 0x10b981 : 0xf59e0b,
      );
    }

    const m = placements.merchant;
    this.merchant.group.position.set(m.x, m.y, m.z);
    if (playerPos && Math.hypot(playerPos.x - m.x, playerPos.z - m.z) < 7.5) {
      this.merchant.group.rotation.y = Math.atan2(playerPos.x - m.x, playerPos.z - m.z);
    } else {
      this.merchant.group.rotation.y = m.yaw;
    }
    this.merchant.head.position.y = 1.54 + Math.sin(elapsed * 1.85 + 1.1) * 0.012;
    this.merchant.beacon.position.y = 2.22 + Math.sin(elapsed * 2.4 + 0.7) * 0.04;
    this.merchant.beacon.rotation.y = elapsed * 1.25;

    const p = placements.parcel;
    const showParcel = questStatus === 'active';
    this.parcel.group.visible = showParcel;
    if (showParcel) {
      this.parcel.group.position.set(p.x, p.y, p.z);
      this.parcel.group.rotation.y = p.yaw;
      this.parcel.beacon.position.y = 1.05 + Math.sin(elapsed * 3.1) * 0.08;
      this.parcel.beacon.rotation.y = elapsed * 1.9;
    }
  }

  public getTargetObject(id: string): THREE.Object3D | null {
    if (!this.placements || !this.root.visible) return null;
    if (id === STARTER_PARCEL_ID && !this.parcel.group.visible) return null;
    return this.targets.get(id) ?? null;
  }

  public dispose(): void {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          mat?.dispose();
        }
      }
    });
    this.targets.clear();
  }
}
